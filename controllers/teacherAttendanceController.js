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

// Teachers this user is allowed to manage.
// Principal: own teachers + teachers created by school admin (principalId null)
const getTeacherScope = (req) => {
  const filter = {
    schoolId: req.user.schoolId,
    role: "teacher",
  };

  if (req.user.role === "principal") {
    filter.$or = [{ principalId: req.user.id }, { principalId: null }];
  }

  return filter;
};

const percent = (value, total) =>
  total > 0 ? Number(((value / total) * 100).toFixed(2)) : 0;

// ---------- MARK TEACHER ATTENDANCE ----------

const markTeacherAttendance = async (req, res) => {
  try {
    const { date, records } = req.body;

    if (!date || !Array.isArray(records) || !records.length) {
      return res.status(400).json({
        success: false,
        message: "Date and attendance records are required.",
      });
    }

    const attendanceDate = parseDate(date);

    if (!attendanceDate) {
      return res.status(400).json({
        success: false,
        message: "Date must be valid YYYY-MM-DD.",
      });
    }

    if (date > todayString()) {
      return res.status(400).json({
        success: false,
        message: "Attendance cannot be marked for a future date.",
      });
    }

    // Teachers off on this day? (students-only off events do NOT block this)
    const holiday = await getHoliday(
      req.user.schoolId,
      attendanceDate,
      "teachers",
    );

    if (holiday) {
      return res.status(400).json({
        success: false,
        isSchoolOff: true,
        message: `${holiday.title}. Teachers are off. Attendance cannot be marked.`,
      });
    }

    const teacherIds = records.map((r) => String(r.teacherId));

    if (teacherIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
      return res.status(400).json({
        success: false,
        message: "Invalid teacher ID.",
      });
    }

    if (new Set(teacherIds).size !== teacherIds.length) {
      return res.status(400).json({
        success: false,
        message: "Duplicate teachers found.",
      });
    }

    if (records.some((r) => !ALLOWED_STATUSES.includes(r.status))) {
      return res.status(400).json({
        success: false,
        message: "Invalid attendance status.",
      });
    }

    // All teachers must be active and inside this user's scope
    const teachers = await User.find({
      ...getTeacherScope(req),
      _id: { $in: teacherIds },
      isActive: true,
    }).select("_id");

    if (teachers.length !== teacherIds.length) {
      return res.status(400).json({
        success: false,
        message: "Some teachers are not allowed or not active.",
      });
    }

    const operations = records.map((record) => ({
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
    }));

    await TeacherAttendance.bulkWrite(operations);

   const alertResults = await Promise.allSettled(
  records
    .filter((r) => r.status === "absent")
    .map((r) => checkTeacherAbsence(r.teacherId, req.user.schoolId)),
);
if (alertResults.some((r) => r.status === "rejected")) {
  console.error("Teacher alert errors:", alertResults);
}

return res.status(200).json({ success: true, message: "Teacher attendance saved successfully.", total: records.length })
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ---------- GET DAILY TEACHER ATTENDANCE ----------
// Returns active teachers + already marked status for the date

const getTeacherAttendance = async (req, res) => {
  try {
    const { date } = req.query;

    const attendanceDate = parseDate(date);

    if (!attendanceDate) {
      return res.status(400).json({
        success: false,
        message: "Valid date (YYYY-MM-DD) is required.",
      });
    }

    const [holiday, events] = await Promise.all([
      getHoliday(req.user.schoolId, attendanceDate, "teachers"),
      getEventsOnDate(req.user.schoolId, attendanceDate),
    ]);

    const teachers = await User.find({
      ...getTeacherScope(req),
      isActive: true,
    })
      .select("name email")
      .sort({ name: 1 })
      .lean();

    const teacherIds = teachers.map((t) => t._id);

    const [records, classes] = await Promise.all([
      TeacherAttendance.find({
        schoolId: req.user.schoolId,
        date: attendanceDate,
        teacherId: { $in: teacherIds },
      }).lean(),
      Class.find({
        schoolId: req.user.schoolId,
        isActive: true,
        teacherId: { $in: teacherIds },
      })
        .select("name section teacherId")
        .lean(),
    ]);

    const statusMap = new Map(
      records.map((r) => [String(r.teacherId), r.status]),
    );
    const classMap = new Map(
      classes.map((c) => [String(c.teacherId), `${c.name} - ${c.section}`]),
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
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ---------- MONTHLY TEACHER REPORT ----------

const getTeacherReport = async (req, res) => {
  try {
    const { month } = req.query;

    const info = await getMonthInfo(req.user.schoolId, month, "teachers");

    if (!info) {
      return res.status(400).json({
        success: false,
        message: "Valid month (YYYY-MM) is required.",
      });
    }

    const teachers = await User.find(getTeacherScope(req))
      .select("name email isActive")
      .sort({ name: 1 })
      .lean();

    const teacherIds = teachers.map((t) => t._id);

    const [records, classes] = await Promise.all([
      TeacherAttendance.find({
        schoolId: req.user.schoolId,
        teacherId: { $in: teacherIds },
        date: { $gte: info.startDate, $lt: info.endDate },
      }).lean(),
      Class.find({
        schoolId: req.user.schoolId,
        isActive: true,
        teacherId: { $in: teacherIds },
      })
        .select("name section teacherId")
        .lean(),
    ]);

    const classMap = new Map(
      classes.map((c) => [String(c.teacherId), `${c.name} - ${c.section}`]),
    );

    const counts = new Map();

    for (const r of records) {
      // Holiday par pehle se lagi hui attendance count nahi hogi
      if (isOffRecord(info, r.date)) continue;

      const key = String(r.teacherId);
      if (!counts.has(key)) {
        counts.set(key, { present: 0, absent: 0, leave: 0 });
      }
      counts.get(key)[r.status] += 1;
    }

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
        present: c.present,
        absent: c.absent,
        leave: c.leave,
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
      report,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ---------- MONTHLY CLASSES REPORT ----------
// One row per class: teacher, students, student attendance summary
// Student holidays use the STUDENTS calendar

const getClassesReport = async (req, res) => {
  try {
    const { month } = req.query;

    const info = await getMonthInfo(req.user.schoolId, month, "students");

    if (!info) {
      return res.status(400).json({
        success: false,
        message: "Valid month (YYYY-MM) is required.",
      });
    }

    const classes = await Class.find({
      schoolId: req.user.schoolId,
      isActive: true,
    })
      .populate("teacherId", "name email")
      .sort({ name: 1, section: 1 })
      .lean();

    const classIds = classes.map((c) => c._id);

    const [students, attendance] = await Promise.all([
      Student.find({
        schoolId: req.user.schoolId,
        isActive: true,
        classId: { $in: classIds },
      })
        .select("classId")
        .lean(),
      Attendance.find({
        schoolId: req.user.schoolId,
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
        present: t.present,
        absent: t.absent,
        leave: t.leave,
        // present marks / (students x working days)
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
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  markTeacherAttendance,
  getTeacherAttendance,
  getTeacherReport,
  getClassesReport,
};
