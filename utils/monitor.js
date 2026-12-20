// utils/monitor.js
// Lightweight in-memory monitoring: request counts, latency, errors, active users.
// NOTE: data resets when the server restarts, and each server instance keeps its own copy.

const mongoose = require("mongoose");
const SystemLog = require("../models/SystemLog");

const MAX_LIST = 50;
const SAMPLE_SIZE = 500;
const ACTIVE_WINDOW_MS = 5 * 60 * 1000;

// Requests to these paths are not counted (so the monitor does not measure itself)
const SKIP = ["/api/superadmin/system-health", "/api/system/client-error"];

const state = {
  total: 0,
  status: { s2xx: 0, s3xx: 0, s4xx: 0, s5xx: 0 },
  totalMs: 0,
  samples: [],
  perMinute: {},
  routes: {},
  recentErrors: [],
  clientErrors: [],
  totalClientErrors: 0,
  clientRate: {},
  active: new Map(),
};

const r1 = (n) => Math.round(n * 10) / 10;
// Masla database mein save karta hai. Same masla ek ghante mein dobara aaye to count barhta hai.
const logIncident = ({ level, type, source = "", message }) => {
  try {
    if (mongoose.connection.readyState !== 1) return Promise.resolve();
    const now = new Date();
    const msg = String(message || "Unknown problem").slice(0, 300);
    const src = String(source).slice(0, 120);
    const key = `${type}|${src}|${msg}|${Math.floor(now.getTime() / 3600000)}`;
    return SystemLog.findOneAndUpdate(
      { key },
      {
        $inc: { count: 1 },
        $set: { lastSeen: now },
        $setOnInsert: { level, type, source: src, message: msg, firstSeen: now, createdAt: now },
      },
      { upsert: true }
    ).catch(() => {});
  } catch (e) {
    return Promise.resolve();
  }
};

const push = (list, item) => {
  list.unshift(item);
  if (list.length > MAX_LIST) list.pop();
};

exports.requestMonitor = (req, res, next) => {
  if (SKIP.some((p) => req.originalUrl.startsWith(p))) return next();

  const start = process.hrtime.bigint();

  // Capture the error message when a controller answers with a 5xx
  const origJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 500 && body && body.message) {
      res.locals.errMessage = String(body.message).slice(0, 200);
    }
    return origJson(body);
  };

  res.on("finish", () => {
    const ms = r1(Number(process.hrtime.bigint() - start) / 1e6);
    const code = res.statusCode;
    const key = `s${Math.floor(code / 100)}xx`;

    state.total++;
    state.totalMs += ms;
    state.samples.push(ms);
    if (state.samples.length > SAMPLE_SIZE) state.samples.shift();
    if (key in state.status) state.status[key]++;

    const minute = Math.floor(Date.now() / 60000);
    state.perMinute[minute] = (state.perMinute[minute] || 0) + 1;

    // Route key uses the route pattern (not the real URL) so ids do not create new rows
    const route = req.route
      ? `${req.method} ${req.baseUrl}${req.route.path}`
      : `${req.method} (unmatched)`;
    const r = (state.routes[route] ||= { count: 0, totalMs: 0, maxMs: 0, errors: 0 });
    r.count++;
    r.totalMs += ms;
    r.maxMs = Math.max(r.maxMs, ms);
    if (code >= 500) {
      r.errors++;
      push(state.recentErrors, {
        time: new Date().toISOString(),
        route,
        status: code,
        ms,
        message: res.locals.errMessage || "",
      });
      logIncident({
        level: "error",
        type: "backend",
        source: route,
        message: `${code}: ${res.locals.errMessage || "Server error"}`,
      });
    } else if (ms > 3000) {
      logIncident({
        level: "warning",
        type: "backend",
        source: route,
        message: "Slow response (over 3 seconds)",
      });
    }

    // Set by the auth middleware on authenticated requests
    if (req.user && req.user._id) {
      state.active.set(String(req.user._id), {
        role: req.user.role,
        schoolId: req.user.schoolId ? String(req.user.schoolId) : null,
        lastSeen: Date.now(),
      });
    }
  });

  next();
};

// Errors reported by the browser (window.onerror etc). Max 10 per IP per minute.
exports.recordClientError = (ip, { message, source, page, userAgent }) => {
  const minute = Math.floor(Date.now() / 60000);
  const rate = state.clientRate[ip];
  if (rate && rate.minute === minute) {
    if (rate.count >= 10) return;
    rate.count++;
  } else {
    state.clientRate[ip] = { minute, count: 1 };
  }

  state.totalClientErrors++;
  push(state.clientErrors, {
    time: new Date().toISOString(),
    message: String(message).slice(0, 300),
    source: source ? String(source).slice(0, 200) : "",
    page: page ? String(page).slice(0, 120) : "",
    userAgent: userAgent ? String(userAgent).slice(0, 160) : "",
  });
  logIncident({
    level: "error",
    type: "frontend",
    source: page || "",
    message: message,
  });
};

exports.getSnapshot = () => {
  const now = Date.now();
  const nowMin = Math.floor(now / 60000);

  const perMinute = [];
  for (let i = 14; i >= 0; i--) perMinute.push(state.perMinute[nowMin - i] || 0);
  Object.keys(state.perMinute).forEach((k) => {
    if (Number(k) < nowMin - 30) delete state.perMinute[k];
  });

  const sorted = [...state.samples].sort((a, b) => a - b);
  const p95Ms = sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
    : null;

  const routes = Object.entries(state.routes).map(([route, r]) => ({
    route,
    count: r.count,
    avgMs: r1(r.totalMs / r.count),
    maxMs: r.maxMs,
    errors: r.errors,
  }));

  const activeByRole = {};
  const activeSchools = new Set();
  let activeTotal = 0;
  for (const [id, u] of state.active) {
    if (now - u.lastSeen > ACTIVE_WINDOW_MS) {
      state.active.delete(id);
      continue;
    }
    activeTotal++;
    activeByRole[u.role] = (activeByRole[u.role] || 0) + 1;
    if (u.schoolId) activeSchools.add(u.schoolId);
  }

  return {
    requests: {
      total: state.total,
      status: { ...state.status },
      avgMs: state.total ? r1(state.totalMs / state.total) : null,
      p95Ms,
      errorRate: state.total ? r1((state.status.s5xx / state.total) * 100) : 0,
      perMinute,
    },
    slowestRoutes: routes.filter((r) => r.count >= 2).sort((a, b) => b.avgMs - a.avgMs).slice(0, 5),
    busiestRoutes: [...routes].sort((a, b) => b.count - a.count).slice(0, 5),
    recentErrors: state.recentErrors.slice(0, 10),
    active: {
      windowMinutes: ACTIVE_WINDOW_MS / 60000,
      total: activeTotal,
      byRole: activeByRole,
      schools: activeSchools.size,
    },
    clientErrors: {
      total: state.totalClientErrors,
      recent: state.clientErrors.slice(0, 10),
    },
  };
};

// server.js mein ek baar call karein. Crash, restart aur database ke masle pakadta hai.
exports.initMonitoring = () => {
  const conn = mongoose.connection;

  conn.once("open", () =>
    logIncident({
      level: "info",
      type: "server",
      source: "startup",
      message: "Server started and connected to the database",
    })
  );
  conn.on("reconnected", () =>
    logIncident({
      level: "warning",
      type: "database",
      source: "connection",
      message: "Database connection was lost and then restored",
    })
  );
  conn.on("error", (err) =>
    logIncident({
      level: "error",
      type: "database",
      source: "connection",
      message: err.message,
    })
  );

  process.on("unhandledRejection", (reason) =>
    logIncident({
      level: "error",
      type: "server",
      source: "unhandledRejection",
      message: String((reason && reason.message) || reason),
    })
  );

  // Crash: pehle masla save karo, phir band karo (Docker restart policy dobara chala degi)
  process.on("uncaughtException", (err) => {
    console.error(err);
    const done = () => process.exit(1);
    logIncident({
      level: "error",
      type: "server",
      source: "uncaughtException",
      message: err.message,
    }).finally(done);
    setTimeout(done, 2000);
  });
};