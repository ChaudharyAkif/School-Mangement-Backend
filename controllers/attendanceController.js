const mongoose = require("mongoose");

const Attendance = require("../models/Attendance");
const Student = require("../models/Student");
const Class = require("../models/Class");

const {
  parseDate,
  todayString,
  getHoliday,
  getEventsOnDate,
  getMonthInfo,
  isOffRecord,
} = require("../utils/schoolCalendar");

const { checkStudentAbsence } = require("../services/attendanceAlertService");

const ALLOWED_STATUSES = ["present", "absent", "leave"];

const percent = (value, total) =>
  total > 0 ? Number(((value / total) * 100).toFixed(2)) : 0;

// Class jo is user ko access karne ki ijazat hai
const getAllowedClass = async (req, classId) => {
  if (!mongoose.Types.ObjectId.isValid(classId)) return null;

  return Class.findOne({
    _id: classId,
    schoolId: req.user.schoolId,
    isActive: true,
    ...(req.user.role === "teacher" ? { teacherId: req.user.id } : {}),
  });
};
// ---------- MARK STUDENT ATTENDANCE ----------
const markAttendance = async (req, res) => {
  try {
    const { classId, date, records } = req.body;

    if (!classId || !date || !Array.isArray(records) || records.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Class, date and attendance records are required.",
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
        message: "Future attendance cannot be marked.",
      });
    }

    const classData = await getAllowedClass(req, classId);

    if (!classData) {
      return res.status(403).json({
        success: false,
        message: "You cannot mark attendance for this class.",
      });
    }

    const holiday = await getHoliday(
      req.user.schoolId,
      attendanceDate,
      "students",
    );

    if (holiday) {
      return res.status(400).json({
        success: false,
        isSchoolOff: true,
        message: `${holiday.title}. Students are off.`,
      });
    }

    const studentIds = records.map((r) => String(r.studentId));

    if (studentIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
      return res.status(400).json({
        success: false,
        message: "Invalid student ID.",
      });
    }

    if (new Set(studentIds).size !== studentIds.length) {
      return res.status(400).json({
        success: false,
        message: "Duplicate students found.",
      });
    }

    if (records.some((r) => !ALLOWED_STATUSES.includes(r.status))) {
      return res.status(400).json({
        success: false,
        message: "Invalid attendance status.",
      });
    }

    const students = await Student.find({
      _id: { $in: studentIds },
      classId,
      schoolId: req.user.schoolId,
      isActive: true,
    }).select("_id");

    if (students.length !== studentIds.length) {
      return res.status(400).json({
        success: false,
        message: "Some students do not belong to this class.",
      });
    }

    const operations = records.map((record) => ({
      updateOne: {
        filter: {
          studentId: record.studentId,
          schoolId: req.user.schoolId,
          date: attendanceDate,
        },
        update: {
          $set: {
            studentId: record.studentId,
            classId: classData._id,
            schoolId: req.user.schoolId,
            teacherId: classData.teacherId || null,
            markedBy: req.user.id,
            date: attendanceDate,
            status: record.status,
          },
        },
        upsert: true,
      },
    }));

    await Attendance.bulkWrite(operations);
 
    // Alert fail ho to attendance undo nahi hogi
    
const alertResults = await Promise.allSettled(
  records
    .filter((record) => record.status === "absent")
    .map((record) =>
      checkStudentAbsence(
        record.studentId,
        req.user.schoolId,
        attendanceDate,
      ),
    ),
);

    const failedAlerts = alertResults.filter((r) => r.status === "rejected");
    if (failedAlerts.length) {
      console.error("Student attendance notification errors:", failedAlerts);
    }

    return res.status(200).json({
      success: true,
      message: "Student attendance saved successfully.",
      total: records.length,
    });
  } catch (error) {
    console.error("Mark Attendance Error:", error);
    return res.status(500).json({
      success: false,
      message: "Server error while saving attendance.",
    });
  }
};

// ---------- GET CLASS ATTENDANCE ----------
const getAttendance = async (req, res) => {
  try {
    const { classId, date } = req.query;

    if (!classId || !date) {
      return res.status(400).json({
        success: false,
        message: "Class ID and date are required.",
      });
    }

    const attendanceDate = parseDate(date);

    if (!attendanceDate) {
      return res.status(400).json({
        success: false,
        message: "Invalid date format.",
      });
    }

    const classData = await getAllowedClass(req, classId);

    if (!classData) {
      return res.status(403).json({
        success: false,
        message: "You cannot access this class.",
      });
    }

    const [holiday, events, attendance] = await Promise.all([
      getHoliday(req.user.schoolId, attendanceDate, "students"),
      getEventsOnDate(req.user.schoolId, attendanceDate),
      Attendance.find({
        classId,
        schoolId: req.user.schoolId,
        date: attendanceDate,
      })
        .populate("studentId", "name rollNumber fatherName")
        .populate("markedBy", "name role")
        .sort({ createdAt: 1 }),
    ]);

    return res.status(200).json({
      success: true,
      isSchoolOff: Boolean(holiday),
      holiday: holiday || null,
      events,
      attendance,
    });
  } catch (error) {
    console.error("Get Attendance Error:", error);
    return res.status(500).json({
      success: false,
      message: "Server error while loading attendance.",
    });
  }
};

// ---------- MONTHLY STUDENT REPORT ----------
const getAttendanceReport = async (req, res) => {
  try {
    const { classId, month } = req.query;

    if (!classId || !month) {
      return res.status(400).json({
        success: false,
        message: "Class ID and month (YYYY-MM) are required.",
      });
    }

    const classData = await getAllowedClass(req, classId);

    if (!classData) {
      return res.status(403).json({
        success: false,
        message: "You cannot access this class.",
      });
    }

    const info = await getMonthInfo(req.user.schoolId, month, "students");

    if (!info) {
      return res.status(400).json({
        success: false,
        message: "Valid month (YYYY-MM) is required.",
      });
    }

    const [students, records] = await Promise.all([
      Student.find({
        classId,
        schoolId: req.user.schoolId,
        isActive: true,
      })
        .select("name rollNumber")
        .sort({ rollNumber: 1 })
        .lean(),
      Attendance.find({
        classId,
        schoolId: req.user.schoolId,
        date: { $gte: info.startDate, $lt: info.endDate },
      })
        .select("studentId status date")
        .lean(),
    ]);

    const counts = new Map();

    for (const r of records) {
      if (isOffRecord(info, r.date)) continue; // holiday ki attendance ginti nahi hogi

      const key = String(r.studentId);
      if (!counts.has(key))
        counts.set(key, { present: 0, absent: 0, leave: 0 });

      const c = counts.get(key);
      if (r.status in c) c[r.status] += 1;
    }

    const report = students.map((s) => {
      const c = counts.get(String(s._id)) || {
        present: 0,
        absent: 0,
        leave: 0,
      };

      return {
        studentId: s._id,
        name: s.name,
        rollNumber: s.rollNumber,
        present: c.present,
        absent: c.absent,
        leave: c.leave,
        percentage: percent(c.present, info.workingDays),
      };
    });

    return res.status(200).json({
      success: true,
      month,
      totalStudents: students.length,
      totalCalendarDays: info.totalCalendarDays,
      totalHolidays: info.totalHolidays,
      workingDays: info.workingDays,
      report,
    });
  } catch (error) {
    console.error("Attendance Report Error:", error);
    return res.status(500).json({
      success: false,
      message: "Server error while loading report.",
    });
  }
};

// ---------- TEST ONLY: MARK ALL STUDENTS PRESENT TODAY ----------
const markTodayAttendance = async (req, res) => {
  try {
    const schoolId = req.user.schoolId;
    const date = todayString();
    const attendanceDate = parseDate(date);

    const holiday = await getHoliday(schoolId, attendanceDate, "students");
    if (holiday) {
      return res.status(400).json({ success: false, message: `${holiday.title}. Students are off.` });
    }

    const classes = await Class.find({ schoolId, isActive: true }).lean();
    const teacherOf = new Map(classes.map((c) => [String(c._id), c.teacherId]));
    const students = await Student.find({
      schoolId,
      isActive: true,
      classId: { $in: classes.map((c) => c._id) },
    })
      .select("_id classId")
      .lean();

    if (!students.length) {
      return res.status(400).json({ success: false, message: "No active students found." });
    }

    // $setOnInsert: pehle se lagi attendance change nahi hogi
    const result = await Attendance.bulkWrite(
      students.map((s) => ({
        updateOne: {
          filter: { studentId: s._id, schoolId, date: attendanceDate },
          update: {
            $setOnInsert: {
              classId: s.classId,
              teacherId: teacherOf.get(String(s.classId)) || null,
              markedBy: req.user.id,
              status: "present",
            },
          },
          upsert: true,
        },
      })),
    );

    return res.status(200).json({
      success: true,
      date,
      totalStudents: students.length,
      newlyMarked: result.upsertedCount,
    });
  } catch (error) {
    console.error("Mark Today Error:", error);
    return res.status(500).json({ success: false, message: "Server error while saving attendance." });
  }
};

const getTodaySummary = async (req, res) => {
  try {
    const schoolId = req.user.schoolId;
    const date = todayString();
    const attendanceDate = parseDate(date);

    const classes = await Class.find({ schoolId, isActive: true }).select("_id").lean();
    const [holiday, records] = await Promise.all([
      getHoliday(schoolId, attendanceDate, "students"),
      Attendance.find({
        schoolId,
        date: attendanceDate,
        classId: { $in: classes.map((c) => c._id) },
      }).select("classId status").lean(),
    ]);

    const students = { marked: 0, present: 0, absent: 0, leave: 0 };
    const absentByClass = {};
    records.forEach((r) => {
      students.marked += 1;
      students[r.status] += 1;
      if (r.status === "absent") {
        absentByClass[r.classId] = (absentByClass[r.classId] || 0) + 1;
      }
    });

    return res.json({ success: true, date, studentsOff: Boolean(holiday), students, absentByClass });
  } catch (error) {
    console.error("Today Summary Error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};
const getMyClasses = async (req, res) => {
  try {
    const classes = await Class.find({
      schoolId: req.user.schoolId,
      isActive: true,
      ...(req.user.role === "teacher" ? { teacherId: req.user.id } : {}),
    }).lean();

    return res.json({ success: true, classes });
  } catch (error) {
    console.error("My Classes Error:", error);
    return res.status(500).json({ success: false, message: "Server error while loading classes." });
  }
};

const getClassStudents = async (req, res) => {
  try {
    const classData = await getAllowedClass(req, req.query.classId);

    if (!classData) {
      return res.status(403).json({ success: false, message: "You cannot access this class." });
    }

    const students = await Student.find({
      classId: classData._id,
      schoolId: req.user.schoolId,
      isActive: true,
    })
      .select("name rollNumber fatherName")
      .sort({ rollNumber: 1 })
      .lean();

    return res.json({ success: true, students });
  } catch (error) {
    console.error("Class Students Error:", error);
    return res.status(500).json({ success: false, message: "Server error while loading students." });
  }
};

module.exports = {
  markTodayAttendance,
  markAttendance,
  getAttendance,
  getAttendanceReport,
  getTodaySummary,
  getClassStudents,
  getMyClasses

};