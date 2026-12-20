const SchoolEvent = require("../models/SchoolEvent");

// audience: "students" | "teachers"
// Old events (isSchoolOff: true) are treated as off for both audiences.

// Weekly off days (0 = Sunday ... 6 = Saturday). Example: [0, 6] for Sat + Sun.
const WEEKLY_OFF_DAYS = [0];

const WEEKDAY_NAMES = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
];

const DAY_MS = 86400000;

// Strict YYYY-MM-DD, and must be a real calendar date (rejects 2026-02-31)
const parseDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;

  return date.toISOString().slice(0, 10) === value ? date : null;
};

// Today's date (YYYY-MM-DD) in Pakistan time
const todayString = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });

// Reads date from query or body. Falls back to today when it is missing.
// Returns { dateString, date } where date is null if the format is invalid.
const getDateFromRequest = (req) => {
  const raw = req.query?.date ?? req.body?.date;
  const dateString =
    typeof raw === "string" && raw.trim() ? raw.trim() : todayString();

  return { dateString, date: parseDate(dateString) };
};

const isWeeklyOff = (date) => WEEKLY_OFF_DAYS.includes(date.getUTCDay());

const offCondition = (audience) => {
  const field = audience === "teachers" ? "teachersOff" : "studentsOff";
  return { $or: [{ [field]: true }, { isSchoolOff: true }] };
};

// Is this date off for this audience? Returns the event / weekly-off object or null
const getHoliday = async (schoolId, date, audience) => {
  if (isWeeklyOff(date)) {
    return {
      title: WEEKDAY_NAMES[date.getUTCDay()],
      type: "weekly-off",
      isWeeklyOff: true,
    };
  }

  return SchoolEvent.findOne({
    schoolId,
    startDate: { $lte: date },
    endDate: { $gte: date },
    ...offCondition(audience),
  });
};

// All events (off or not) covering a date, with effective flags
const getEventsOnDate = async (schoolId, date) => {
  const events = await SchoolEvent.find({
    schoolId,
    startDate: { $lte: date },
    endDate: { $gte: date },
  })
    .select("title type description studentsOff teachersOff isSchoolOff")
    .lean();

  return events.map((e) => ({
    _id: e._id,
    title: e.title,
    type: e.type,
    description: e.description,
    studentsOff: Boolean(e.studentsOff || e.isSchoolOff),
    teachersOff: Boolean(e.teachersOff || e.isSchoolOff),
  }));
};

// Month range + working days for one audience
const getMonthInfo = async (schoolId, month, audience) => {
  if (typeof month !== "string" || !/^\d{4}-\d{2}$/.test(month)) return null;

  const [year, monthNumber] = month.split("-").map(Number);

  if (monthNumber < 1 || monthNumber > 12) return null;

  const startDate = new Date(Date.UTC(year, monthNumber - 1, 1));
  const endDate = new Date(Date.UTC(year, monthNumber, 1));
  const totalCalendarDays = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();

  const holidayDates = new Set();

  // 1. Weekly offs (Sundays etc.)
  for (let day = 1; day <= totalCalendarDays; day++) {
    const current = new Date(Date.UTC(year, monthNumber - 1, day));
    if (isWeeklyOff(current)) {
      holidayDates.add(current.toISOString().slice(0, 10));
    }
  }

  // 2. School events marked as off (a Set avoids double counting)
  const holidays = await SchoolEvent.find({
    schoolId,
    startDate: { $lt: endDate },
    endDate: { $gte: startDate },
    ...offCondition(audience),
  });

  for (const holiday of holidays) {
    const current = new Date(
      Math.max(holiday.startDate.getTime(), startDate.getTime())
    );
    current.setUTCHours(0, 0, 0, 0);

    const last = new Date(
      Math.min(holiday.endDate.getTime(), endDate.getTime() - DAY_MS)
    );
    last.setUTCHours(0, 0, 0, 0);

    while (current <= last) {
      holidayDates.add(current.toISOString().slice(0, 10));
      current.setUTCDate(current.getUTCDate() + 1);
    }
  }

  return {
    startDate,
    endDate,
    holidayDates,
    totalCalendarDays,
    totalHolidays: holidayDates.size,
    workingDays: totalCalendarDays - holidayDates.size,
  };
};

// Attendance saved on a day that later became a holiday must not be counted
const isOffRecord = (info, date) => {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return false;
  return info.holidayDates.has(d.toISOString().slice(0, 10));
};

module.exports = {
  WEEKLY_OFF_DAYS,
  parseDate,
  todayString,
  getDateFromRequest,
  isWeeklyOff,
  getHoliday,
  getEventsOnDate,
  getMonthInfo,
  isOffRecord,
};