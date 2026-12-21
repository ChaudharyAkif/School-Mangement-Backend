const mongoose = require("mongoose");
const TeacherAttendance = require("../models/TeacherAttendance");
const User = require("../models/User");
const Class = require("../models/Class");
const Student = require("../models/Student");
const Attendance = require("../models/Attendance");
const {
  parseDate,
  todayString,
  getHoliday,
  getEventsOnDate,
  getMonthInfo,
  isOffRecord,
} = require("../utils/schoolCalendar");
const { checkTeacherAbsence } = require("../services/attendanceAlertService");

const ALLOWED_STATUSES = ["present", "absent", "leave"];

// ---------- HELPERS ----------

// Principal: own teachers + teachers created by school admin (principalId null)
// School admin: all teachers of the school
const getTeacherScope = (req) => {
  const filter = { schoolId: req.user.schoolId, role: "teacher" };

  if (req.user.role === "principal") {
    filter.$or = [{ principalId: req.user.id }, { principalId: null }];
  }

  return filter;
};

const percent = (value, total) =>
  total > 0 ? Number(((value / total) * 100).toFixed(2)) : 0;

const fail = (res, status, message, extra = {}) =>
  res.status(status).json({ success: false, message, ...extra });

// teacherId -> "Class 1 - A, Class 2 - B"
const getClassNameMap = async (schoolId, teacherIds) => {
  const classes = await Class.find({
    schoolId,
    isActive: true,
    teacherId: { $in: teacherIds },
  })
    .select("name section teacherId")
    .lean();

  const map = new Map();
  for (const c of classes) {
    const key = String(c.teacherId);
    const label = `${c.name} - ${c.section}`;
    map.set(key, map.has(key) ? `${map.get(key)}, ${label}` : label);
  }
  return map;
};

// ---------- MARK TEACHER ATTENDANCE ----------

const markTeacherAttendance = async (req, res) => {
  try {
    const { date, records } = req.body;

    if (!date || !Array.isArray(records) || !records.length) {
      return fail(res, 400, "Date and attendance records are required.");
    }

    const attendanceDate = parseDate(date);
    if (!attendanceDate) {
      return fail(res, 400, "Date must be valid YYYY-MM-DD.");
    }

    if (date > todayString()) {
      return fail(res, 400, "Attendance cannot be marked for a future date.");
    }

    const holiday = await getHoliday(
      req.user.schoolId,
      attendanceDate,
      "teachers",
    );
    if (holiday) {
      return fail(
        res,
        400,
        `${holiday.title}. Teachers are off. Attendance cannot be marked.`,
        { isSchoolOff: true },
      );
    }

    const teacherIds = records.map((r) => String(r?.teacherId));

    if (teacherIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
      return fail(res, 400, "Invalid teacher ID.");
    }

    if (new Set(teacherIds).size !== teacherIds.length) {
      return fail(res, 400, "Duplicate teachers found.");
    }

    if (records.some((r) => !ALLOWED_STATUSES.includes(r.status))) {
      return fail(res, 400, "Invalid attendance status.");
    }

    const teachers = await User.find({
      ...getTeacherScope(req),
      _id: { $in: teacherIds },
      isActive: true,
    }).select("_id");

    if (teachers.length !== teacherIds.length) {
      return fail(res, 400, "Some teachers are not allowed or not active.");
    }

    await TeacherAttendance.bulkWrite(
      records.map((record) => ({
        updateOne: {
          filter: { teacherId: record.teacherId, date: attendanceDate },
          update: {
            $set: {
              teacherId: record.teacherId,
              schoolId: req.user.schoolId,
              date: attendanceDate,
              status: record.status,
              markedBy: req.user.id,
            },
          },
          upsert: true,
        },
      })),
    );

    const alertResults = await Promise.allSettled(
      records
        .filter((r) => r.status === "absent")
        .map((r) => checkTeacherAbsence(r.teacherId, req.user.schoolId)),
    );
    const failed = alertResults.filter((r) => r.status === "rejected");
    if (failed.length) console.error("Teacher alert errors:", failed);

    return res.status(200).json({
      success: true,
      message: "Teacher attendance saved successfully.",
      total: records.length,
    });
  } catch (error) {
    return fail(res, 500, error.message);
  }
};

// ---------- GET DAILY TEACHER ATTENDANCE ----------

const getTeacherAttendance = async (req, res) => {
  try {
    const attendanceDate = parseDate(req.query.date);
    if (!attendanceDate) {
      return fail(res, 400, "Valid date (YYYY-MM-DD) is required.");
    }

    const { schoolId } = req.user;

    const [holiday, events, teachers] = await Promise.all([
      getHoliday(schoolId, attendanceDate, "teachers"),
      getEventsOnDate(schoolId, attendanceDate),
      User.find({ ...getTeacherScope(req), isActive: true })
        .select("name email")
        .sort({ name: 1 })
        .lean(),
    ]);

    const teacherIds = teachers.map((t) => t._id);

    const [records, classMap] = await Promise.all([
      TeacherAttendance.find({
        schoolId,
        date: attendanceDate,
        teacherId: { $in: teacherIds },
      }).lean(),
      getClassNameMap(schoolId, teacherIds),
    ]);

    const statusMap = new Map(
      records.map((r) => [String(r.teacherId), r.status]),
    );

    return res.status(200).json({
      success: true,
      isSchoolOff: Boolean(holiday),
      holiday: holiday || null,
      events,
      teachers: teachers.map((t) => ({
        _id: t._id,
        name: t.name,
        email: t.email,
        className: classMap.get(String(t._id)) || "Not assigned",
        status: statusMap.get(String(t._id)) || null,
      })),
    });
  } catch (error) {
    return fail(res, 500, error.message);
  }
};

// ---------- MONTHLY TEACHER REPORT ----------

const getTeacherReport = async (req, res) => {
  try {
    const { month } = req.query;
    const { schoolId } = req.user;

    const info = await getMonthInfo(schoolId, month, "teachers");
    if (!info) return fail(res, 400, "Valid month (YYYY-MM) is required.");

    const teachers = await User.find(getTeacherScope(req))
      .select("name email isActive")
      .sort({ name: 1 })
      .lean();

    const teacherIds = teachers.map((t) => t._id);

    const [records, classMap] = await Promise.all([
      TeacherAttendance.find({
        schoolId,
        teacherId: { $in: teacherIds },
        date: { $gte: info.startDate, $lt: info.endDate },
      }).lean(),
      getClassNameMap(schoolId, teacherIds),
    ]);

    const counts = new Map();
    for (const r of records) {
      if (isOffRecord(info, r.date)) continue;

      const key = String(r.teacherId);
      if (!counts.has(key)) {
        counts.set(key, { present: 0, absent: 0, leave: 0 });
      }
      counts.get(key)[r.status] += 1;
    }

    // Day-wise totals for the line graph
    const dayMap = new Map();
    for (const r of records) {
      if (isOffRecord(info, r.date)) continue;

      const date = r.date.toISOString().slice(0, 10);
      if (!dayMap.has(date)) {
        dayMap.set(date, { date, present: 0, absent: 0, leave: 0 });
      }
      dayMap.get(date)[r.status] += 1;
    }
    const daily = [...dayMap.values()].sort((a, b) =>
      a.date.localeCompare(b.date),
    );

    const report = teachers.map((t) => {
      const c = counts.get(String(t._id)) || {
        present: 0,
        absent: 0,
        leave: 0,
      };

      return {
        teacherId: t._id,
        name: t.name,
        email: t.email,
        isActive: t.isActive,
        className: classMap.get(String(t._id)) || "Not assigned",
        ...c,
        percentage: percent(c.present, info.workingDays),
      };
    });

    return res.status(200).json({
      success: true,
      month,
      totalTeachers: teachers.length,
      totalCalendarDays: info.totalCalendarDays,
      totalHolidays: info.totalHolidays,
      workingDays: info.workingDays,
      daily,
      report,
    });
  } catch (error) {
    return fail(res, 500, error.message);
  }
};

// ---------- MONTHLY CLASSES REPORT ----------

const getClassesReport = async (req, res) => {
  try {
    const { month } = req.query;
    const { schoolId } = req.user;

    const info = await getMonthInfo(schoolId, month, "students");
    if (!info) return fail(res, 400, "Valid month (YYYY-MM) is required.");

    const classes = await Class.find({ schoolId, isActive: true })
      .populate("teacherId", "name email")
      .sort({ name: 1, section: 1 })
      .lean();

    const classIds = classes.map((c) => c._id);

    const [students, attendance] = await Promise.all([
      Student.find({ schoolId, isActive: true, classId: { $in: classIds } })
        .select("classId")
        .lean(),
      Attendance.find({
        schoolId,
        classId: { $in: classIds },
        date: { $gte: info.startDate, $lt: info.endDate },
      })
        .select("classId status date")
        .lean(),
    ]);

    const studentCount = new Map();
    for (const s of students) {
      const key = String(s.classId);
      studentCount.set(key, (studentCount.get(key) || 0) + 1);
    }

    const totals = new Map();
    for (const a of attendance) {
      if (isOffRecord(info, a.date)) continue;

      const key = String(a.classId);
      if (!totals.has(key)) {
        totals.set(key, { present: 0, absent: 0, leave: 0 });
      }
      totals.get(key)[a.status] += 1;
    }

    const report = classes.map((c) => {
      const key = String(c._id);
      const total = studentCount.get(key) || 0;
      const t = totals.get(key) || { present: 0, absent: 0, leave: 0 };

      return {
        classId: c._id,
        className: `${c.name} - ${c.section}`,
        teacherName: c.teacherId?.name || "Not assigned",
        teacherEmail: c.teacherId?.email || "",
        totalStudents: total,
        ...t,
        percentage: percent(t.present, total * info.workingDays),
      };
    });

    return res.status(200).json({
      success: true,
      month,
      totalClasses: classes.length,
      totalCalendarDays: info.totalCalendarDays,
      totalHolidays: info.totalHolidays,
      workingDays: info.workingDays,
      report,
    });
  } catch (error) {
    return fail(res, 500, error.message);
  }
};

module.exports = {
  markTeacherAttendance,
  getTeacherAttendance,
  getTeacherReport,
  getClassesReport,
};