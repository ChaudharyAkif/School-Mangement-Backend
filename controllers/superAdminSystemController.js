// controllers/superAdminSystemController.js
const os = require("os");
const mongoose = require("mongoose");
const SystemLog = require("../models/SystemLog");
const { getSnapshot, recordClientError } = require("../utils/monitor");

const MB = (b) => Math.round((b / 1024 / 1024) * 10) / 10;

// POST /api/system/client-error  (called by the frontend error reporter)
exports.reportClientError = (req, res) => {
  const { message, source, page } = req.body || {};
  if (message) {
    recordClientError(req.ip, {
      message,
      source,
      page,
      userAgent: req.get("user-agent"),
    });
  }
  res.status(204).end();
};

const getDatabaseInfo = async () => {
  const conn = mongoose.connection;
  const names = ["disconnected", "connected", "connecting", "disconnecting"];
  const info = {
    status: names[conn.readyState] || "unknown",
    name: conn.name,
    host: conn.host,
  };
  if (conn.readyState !== 1) return info;

  const db = conn.db;

  const t0 = Date.now();
  await db.command({ ping: 1 });
  info.pingMs = Date.now() - t0;

  // Some hosted plans (e.g. Atlas free tier) block a few of these commands,
  // so each one is optional and the page shows whatever is available.
  try {
    const s = await db.command({ dbStats: 1 });
    info.dataSizeMB = MB(s.dataSize);
    info.storageSizeMB = MB(s.storageSize);
    info.indexSizeMB = MB(s.indexSize);
    info.collections = s.collections;
    info.objects = s.objects;
  } catch (e) {}

  try {
    const ss = await db.admin().serverStatus();
    info.version = ss.version;
    info.connections = {
      current: ss.connections.current,
      available: ss.connections.available,
    };
  } catch (e) {
    info.serverStatusAvailable = false;
  }

  // Optional: set DB_STORAGE_LIMIT_MB in .env (e.g. 512 for Atlas M0) to see % used
  const limit = Number(process.env.DB_STORAGE_LIMIT_MB);
  if (limit && info.storageSizeMB !== undefined) {
    info.storageLimitMB = limit;
    info.storageUsedPercent =
      Math.round(((info.storageSizeMB + info.indexSizeMB) / limit) * 1000) / 10;
  }

  const cols = (await db.listCollections({}, { nameOnly: true }).toArray()).filter(
    (c) => !c.name.startsWith("system.")
  );
  info.collectionStats = (
    await Promise.all(
      cols.map(async (c) => {
        const col = db.collection(c.name);
        const docs = await col.estimatedDocumentCount();
        let sizeMB = null;
        let indexMB = null;
        try {
          const [st] = await col
            .aggregate([{ $collStats: { storageStats: {} } }])
            .toArray();
          sizeMB = MB(st.storageStats.storageSize);
          indexMB = MB(st.storageStats.totalIndexSize);
        } catch (e) {}
        return { name: c.name, docs, sizeMB, indexMB };
      })
    )
  ).sort((a, b) => b.docs - a.docs);

  return info;
};

const getBackendInfo = () => {
  const mem = process.memoryUsage();
  const total = os.totalmem();
  const free = os.freemem();
  const cpus = os.cpus().length || 1;
  return {
    uptimeSec: Math.round(process.uptime()),
    nodeVersion: process.version,
    environment: process.env.NODE_ENV || "development",
    platform: `${os.platform()} ${os.arch()}`,
    memory: {
      rssMB: MB(mem.rss),
      heapUsedMB: MB(mem.heapUsed),
      heapTotalMB: MB(mem.heapTotal),
      systemTotalMB: MB(total),
      systemUsedPercent: Math.round(((total - free) / total) * 1000) / 10,
    },
    cpu: {
      cores: cpus,
      load1m: Math.round(os.loadavg()[0] * 100) / 100,
    },
  };
};

// GET /api/superadmin/system-health
exports.getSystemHealth = async (req, res) => {
  try {
    const alerts = [];
    const add = (level, message) => alerts.push({ level, message });

    let database;
    try {
      database = await getDatabaseInfo();
    } catch (err) {
      database = { status: "error", error: err.message };
    }
    const backend = getBackendInfo();
    const snap = getSnapshot();

    // Saved problems (restart ke baad bhi rehte hain)
    let incidents = [];
    const incidentSummary = { errorsLastHour: 0, errorsLast24h: 0, warningsLast24h: 0 };
    try {
      const now = Date.now();
      incidents = await SystemLog.find({
        lastSeen: { $gte: new Date(now - 7 * 864e5) },
      })
        .sort({ lastSeen: -1 })
        .limit(100)
        .lean();
      incidents.forEach((i) => {
        const age = now - new Date(i.lastSeen).getTime();
        if (age > 864e5) return;
        if (i.level === "error") {
          incidentSummary.errorsLast24h++;
          if (age <= 36e5) incidentSummary.errorsLastHour++;
        } else if (i.level === "warning") {
          incidentSummary.warningsLast24h++;
        }
      });
    } catch (e) {}

    // ----- alerts -----
    if (database.status !== "connected") {
      add("critical", `Database is ${database.status}${database.error ? `: ${database.error}` : ""}.`);
    } else {
      if (database.pingMs > 500) add("critical", `Database response is very slow (${database.pingMs} ms).`);
      else if (database.pingMs > 150) add("warning", `Database response is slow (${database.pingMs} ms).`);

      if (database.connections) {
        const { current, available } = database.connections;
        const used = (current / (current + available)) * 100;
        if (used > 80) add("warning", `Database connections are ${Math.round(used)}% used.`);
      }
      if (database.storageUsedPercent >= 90) add("critical", `Database storage is ${database.storageUsedPercent}% full.`);
      else if (database.storageUsedPercent >= 75) add("warning", `Database storage is ${database.storageUsedPercent}% full.`);
    }

    if (backend.memory.systemUsedPercent > 90) {
      add("warning", `Server memory is ${backend.memory.systemUsedPercent}% used.`);
    }
    if (backend.cpu.load1m / backend.cpu.cores > 1) {
      add("warning", `Server CPU load is high (${backend.cpu.load1m} on ${backend.cpu.cores} cores).`);
    }

    const rq = snap.requests;
    if (rq.total >= 20) {
      if (rq.errorRate > 5) add("critical", `${rq.errorRate}% of requests are failing with server errors.`);
      else if (rq.errorRate > 1) add("warning", `${rq.errorRate}% of requests are failing with server errors.`);
    }
    if (rq.p95Ms > 1500) add("critical", `Slowest 5% of requests take over ${rq.p95Ms} ms.`);
    else if (rq.p95Ms > 800) add("warning", `Slowest 5% of requests take over ${rq.p95Ms} ms.`);

    if (snap.clientErrors.total > 0) {
      add("warning", `${snap.clientErrors.total} frontend error(s) reported since the server started.`);
    }

    if (incidentSummary.errorsLastHour >= 10) {
      add("critical", `${incidentSummary.errorsLastHour} different problems were logged in the last hour.`);
    } else if (incidentSummary.errorsLastHour >= 1) {
      add("warning", `${incidentSummary.errorsLastHour} problem(s) logged in the last hour. See Problems below.`);
    }
    if (backend.uptimeSec < 600) {
      add("warning", `Server restarted ${Math.max(1, Math.round(backend.uptimeSec / 60))} minute(s) ago.`);
    }

    const overall = alerts.some((a) => a.level === "critical")
      ? "critical"
      : alerts.length
      ? "warning"
      : "healthy";

    res.status(200).json({
      success: true,
      generatedAt: new Date().toISOString(),
      overall,
      alerts,
      database,
      backend: { ...backend, requests: rq, slowestRoutes: snap.slowestRoutes, busiestRoutes: snap.busiestRoutes, recentErrors: snap.recentErrors },
      incidents,
      incidentSummary,
      active: snap.active,
      frontend: snap.clientErrors,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};