const mongoose = require("mongoose");
const Student = require("../models/Student");
const Class = require("../models/Class");
const User = require("../models/User");
const Attendance = require("../models/Attendance");
const TeacherAttendance = require("../models/TeacherAttendance");
const Exam = require("../models/Exam");
const ExamSubject = require("../models/ExamSubject");
const Mark = require("../models/Mark");
const Notification = require("../models/Notification");
const { getMonthInfo, isOffRecord } = require("../utils/schoolCalendar");

// ---------- SETTINGS ----------
const STUDENT_ABSENT_LIMIT = 10; // is se ziyada absent = alert
const TEACHER_ABSENT_LIMIT = 4; // is se ziyada absent = alert
const TOPPERS_PER_CLASS = 3;

// ---------- HELPERS ----------
const round2 = (n) => Number(n.toFixed(2));
const percent = (value, total) => (total > 0 ? round2((value / total) * 100) : 0);

// Result quality of a class
const resultStatus = (avg, passRate) => {
  if (avg < 40 || passRate < 50) return "poor";
  if (avg >= 60 && passRate >= 75) return "good";
  return "average";
};

// Same score = same rank (1,2,2,4)
const addRanks = (list) => {
  list.forEach((item, i) => {
    item.rank =
      i > 0 && item.percentage === list[i - 1].percentage
        ? list[i - 1].rank
        : i + 1;
  });
};

const bestAndWorst = (rows, field) => {
  if (!rows.length) return { best: null, weakest: null };
  const sorted = [...rows].sort((a, b) => b[field] - a[field]);
  return { best: sorted[0], weakest: sorted[sorted.length - 1] };
};

// ---------- ATTENDANCE DATA ----------
// Count present/absent/leave per key (studentId / classId / teacherId)
const tally = (records, info, keyOf) => {
  const map = new Map();
  for (const r of records) {
    if (isOffRecord(info, r.date)) continue; // holiday ki attendance ginti nahi hogi
    const key = keyOf(r);
    if (!map.has(key)) map.set(key, { present: 0, absent: 0, leave: 0 });
    const c = map.get(key);
    if (r.status in c) c[r.status] += 1;
  }
  return map;
};

const emptyCount = { present: 0, absent: 0, leave: 0 };

// ---------- RESULT DATA ----------
const buildResults = async (schoolId, exam, classes, students) => {
  const [examSubjects, marks] = await Promise.all([
    ExamSubject.find({ examId: exam._id, schoolId }).lean(),
    Mark.find({ examId: exam._id, schoolId }).lean(),
  ]);

  // Total marks of each class (sum of all subjects)
  const classTotal = new Map();
  for (const row of examSubjects) {
    const key = String(row.classId);
    classTotal.set(key, (classTotal.get(key) || 0) + row.totalMarks);
  }

  // Obtained marks of each student (absent in subject = 0)
  const studentMarks = new Map();
  for (const m of marks) {
    const key = String(m.studentId);
    if (!studentMarks.has(key)) studentMarks.set(key, { obtained: 0, entries: 0 });
    const s = studentMarks.get(key);
    s.entries += 1;
    if (!m.isAbsent && typeof m.marksObtained === "number") {
      s.obtained += m.marksObtained;
    }
  }

  const byClass = new Map();

  for (const cls of classes) {
    const classKey = String(cls._id);
    const total = classTotal.get(classKey) || 0;

    const rows = students
      .filter((s) => String(s.classId) === classKey)
      .filter((s) => studentMarks.has(String(s._id))) // marks enter ho chuke
      .map((s) => {
        const sm = studentMarks.get(String(s._id));
        const pct = percent(sm.obtained, total);
        return {
          studentId: s._id,
          name: s.name,
          rollNumber: s.rollNumber,
          obtained: sm.obtained,
          total,
          percentage: pct,
          passed: pct >= exam.passPercentage,
        };
      })
      .sort((a, b) => b.percentage - a.percentage);

    addRanks(rows);

    if (!total || !rows.length) {
      byClass.set(classKey, { status: "not_entered", students: [] });
      continue;
    }

    const passed = rows.filter((r) => r.passed).length;
    const avg = round2(rows.reduce((sum, r) => sum + r.percentage, 0) / rows.length);
    const passRate = percent(passed, rows.length);

    byClass.set(classKey, {
      status: resultStatus(avg, passRate),
      totalMarks: total,
      appeared: rows.length,
      passed,
      failed: rows.length - passed,
      passRate,
      averagePercentage: avg,
      highestPercentage: rows[0].percentage,
      lowestPercentage: rows[rows.length - 1].percentage,
      toppers: rows.slice(0, TOPPERS_PER_CLASS),
      students: rows, // full topper-wise list
    });
  }

  return byClass;
};

// ---------- GENERAL SCHOOL REPORT ----------
// GET /api/reports/overview?month=YYYY-MM&examId=<optional>
const getSchoolOverview = async (req, res) => {
  try {
    const schoolId = req.user.schoolId;
    const { month, examId } = req.query;

    const [studentInfo, teacherInfo] = await Promise.all([
      getMonthInfo(schoolId, month, "students"),
      getMonthInfo(schoolId, month, "teachers"),
    ]);

    if (!studentInfo || !teacherInfo) {
      return res.status(400).json({
        success: false,
        message: "Valid month (YYYY-MM) is required.",
      });
    }

    // Exam: given one, otherwise the latest exam of the school
    let exam = null;
    if (examId) {
      if (!mongoose.Types.ObjectId.isValid(examId)) {
        return res.status(400).json({ success: false, message: "Invalid exam ID." });
      }
      exam = await Exam.findOne({ _id: examId, schoolId });
      if (!exam) {
        return res.status(404).json({ success: false, message: "Exam not found." });
      }
    } else {
      exam = await Exam.findOne({ schoolId }).sort({ createdAt: -1 });
    }

    const [classes, students, teachers, studentRecords, teacherRecords] =
      await Promise.all([
        Class.find({ schoolId, isActive: true })
          .populate("teacherId", "name email")
          .sort({ name: 1, section: 1 })
          .lean(),
        Student.find({ schoolId, isActive: true })
          .select("name rollNumber classId")
          .lean(),
        User.find({ schoolId, role: "teacher", isActive: true })
          .select("name email")
          .lean(),
        Attendance.find({
          schoolId,
          date: { $gte: studentInfo.startDate, $lt: studentInfo.endDate },
        })
          .select("studentId classId status date")
          .lean(),
        TeacherAttendance.find({
          schoolId,
          date: { $gte: teacherInfo.startDate, $lt: teacherInfo.endDate },
        })
          .select("teacherId status date")
          .lean(),
      ]);

    const classNameOf = new Map(
      classes.map((c) => [String(c._id), `${c.name} - ${c.section}`]),
    );
    const classOfTeacher = new Map(
      classes
        .filter((c) => c.teacherId)
        .map((c) => [String(c.teacherId._id), `${c.name} - ${c.section}`]),
    );

    // ----- attendance numbers -----
    const perStudent = tally(studentRecords, studentInfo, (r) => String(r.studentId));
    const perClass = tally(studentRecords, studentInfo, (r) => String(r.classId));
    const perTeacher = tally(teacherRecords, teacherInfo, (r) => String(r.teacherId));

    // ----- ALERTS -----
    const studentAlerts = students
      .filter((s) => (perStudent.get(String(s._id))?.absent || 0) > STUDENT_ABSENT_LIMIT)
      .map((s) => ({
        studentId: s._id,
        name: s.name,
        rollNumber: s.rollNumber,
        className: classNameOf.get(String(s.classId)) || "-",
        absentDays: perStudent.get(String(s._id)).absent,
      }))
      .sort((a, b) => b.absentDays - a.absentDays);

    const teacherAlerts = teachers
      .filter((t) => (perTeacher.get(String(t._id))?.absent || 0) > TEACHER_ABSENT_LIMIT)
      .map((t) => ({
        teacherId: t._id,
        name: t.name,
        email: t.email,
        className: classOfTeacher.get(String(t._id)) || "Not assigned",
        absentDays: perTeacher.get(String(t._id)).absent,
      }))
      .sort((a, b) => b.absentDays - a.absentDays);

    // ----- results -----
    const resultMap = exam
      ? await buildResults(schoolId, exam, classes, students)
      : new Map();

    // ----- one row per class -----
    const classRows = classes.map((c) => {
      const key = String(c._id);
      const studentCount = students.filter((s) => String(s.classId) === key).length;
      const att = perClass.get(key) || emptyCount;
      const teacherAtt = c.teacherId
        ? perTeacher.get(String(c.teacherId._id)) || emptyCount
        : emptyCount;
      const result = resultMap.get(key) || { status: "no_exam" };

      return {
        classId: c._id,
        className: classNameOf.get(key),
        teacher: c.teacherId
          ? {
              id: c.teacherId._id,
              name: c.teacherId.name,
              email: c.teacherId.email,
              present: teacherAtt.present,
              absent: teacherAtt.absent,
              leave: teacherAtt.leave,
              attendancePercentage: percent(teacherAtt.present, teacherInfo.workingDays),
            }
          : null,
        totalStudents: studentCount,
        studentAttendance: {
          present: att.present,
          absent: att.absent,
          leave: att.leave,
          percentage: percent(att.present, studentCount * studentInfo.workingDays),
        },
        result: { ...result, students: undefined }, // list chhoti rakhi, full list neeche
      };
    });

    // ----- highlights: kis teacher ki class acha / bura -----
    const withResult = classRows.filter((r) =>
      ["good", "average", "poor"].includes(r.result.status),
    );
    const resultFlat = withResult.map((r) => ({
      ...r,
      avg: r.result.averagePercentage,
    }));
    const attFlat = classRows
      .filter((r) => r.totalStudents > 0)
      .map((r) => ({ ...r, att: r.studentAttendance.percentage }));

    const resultPick = bestAndWorst(resultFlat, "avg");
    const attPick = bestAndWorst(attFlat, "att");

    const brief = (r, extra) =>
      r && {
        className: r.className,
        teacherName: r.teacher?.name || "Not assigned",
        ...extra(r),
      };

    const highlights = {
      bestResultClass: brief(resultPick.best, (r) => ({
        averagePercentage: r.result.averagePercentage,
        passRate: r.result.passRate,
      })),
      weakestResultClass: brief(resultPick.weakest, (r) => ({
        averagePercentage: r.result.averagePercentage,
        passRate: r.result.passRate,
      })),
      bestAttendanceClass: brief(attPick.best, (r) => ({
        percentage: r.studentAttendance.percentage,
      })),
      weakestAttendanceClass: brief(attPick.weakest, (r) => ({
        percentage: r.studentAttendance.percentage,
      })),
      // Bura result wali classes (teacher ke naam ke saath)
      poorResultClasses: withResult
        .filter((r) => r.result.status === "poor")
        .map((r) =>
          brief(r, (x) => ({
            averagePercentage: x.result.averagePercentage,
            passRate: x.result.passRate,
            failed: x.result.failed,
          })),
        ),
    };

    // ----- topper wise results (class by class) -----
    const toppersByClass = classes.map((c) => {
      const r = resultMap.get(String(c._id));
      return {
        classId: c._id,
        className: classNameOf.get(String(c._id)),
        teacherName: c.teacherId?.name || "Not assigned",
        students: r?.students || [], // rank 1 se last tak
      };
    });

    // ----- overall numbers -----
    const sum = (map, field) => [...map.values()].reduce((t, v) => t + v[field], 0);

    const summary = {
      totalClasses: classes.length,
      totalStudents: students.length,
      totalTeachers: teachers.length,
      workingDaysStudents: studentInfo.workingDays,
      workingDaysTeachers: teacherInfo.workingDays,
      studentAttendancePercentage: percent(
        sum(perClass, "present"),
        students.length * studentInfo.workingDays,
      ),
      teacherAttendancePercentage: percent(
        sum(perTeacher, "present"),
        teachers.length * teacherInfo.workingDays,
      ),
    };

    // ----- saved notifications of this user -----
    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ schoolId, recipientId: req.user.id })
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      Notification.countDocuments({
        schoolId,
        recipientId: req.user.id,
        isRead: false,
      }),
    ]);

    return res.status(200).json({
      success: true,
      month,
      exam: exam
        ? { _id: exam._id, name: exam.name, passPercentage: exam.passPercentage }
        : null,
      summary,
      alerts: {
        studentAbsence: {
          limit: STUDENT_ABSENT_LIMIT,
          total: studentAlerts.length,
          list: studentAlerts,
        },
        teacherAbsence: {
          limit: TEACHER_ABSENT_LIMIT,
          total: teacherAlerts.length,
          list: teacherAlerts,
        },
      },
      highlights,
      classes: classRows,
      toppersByClass,
      notifications: { unreadCount, list: notifications },
    });
  } catch (error) {
    console.error("School Overview Error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ---------- NOTIFICATIONS ----------
// GET /api/reports/notifications
const getNotifications = async (req, res) => {
  try {
    const filter = { schoolId: req.user.schoolId, recipientId: req.user.id };
    if (req.query.unread === "true") filter.isRead = false;

    const list = await Notification.find(filter).sort({ createdAt: -1 }).limit(50).lean();

    return res.status(200).json({ success: true, total: list.length, notifications: list });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/reports/notifications/read   body: { id } ya khali = sab read
const markNotificationsRead = async (req, res) => {
  try {
    const filter = {
      schoolId: req.user.schoolId,
      recipientId: req.user.id,
      isRead: false,
    };

    if (req.body.id) {
      if (!mongoose.Types.ObjectId.isValid(req.body.id)) {
        return res.status(400).json({ success: false, message: "Invalid notification ID." });
      }
      filter._id = req.body.id;
    }

    await Notification.updateMany(filter, { $set: { isRead: true } });

    return res.status(200).json({ success: true, message: "Notifications marked as read." });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = { getSchoolOverview, getNotifications, markNotificationsRead };