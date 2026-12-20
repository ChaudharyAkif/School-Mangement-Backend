// controllers/superAdminReportController.js
const mongoose = require("mongoose");
const School = require("../models/School");
const User = require("../models/User");
const Student = require("../models/Student");
const Class = require("../models/Class");
const Subject = require("../models/Subject");
const Exam = require("../models/Exam");
const Attendance = require("../models/Attendance");
const TeacherAttendance = require("../models/TeacherAttendance");
const Mark = require("../models/Mark");

const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

const getSince = (daysParam) => {
  const days = [7, 30, 90, 365].includes(Number(daysParam))
    ? Number(daysParam)
    : 30;
  const since = new Date();
  since.setDate(since.getDate() - days);
  since.setHours(0, 0, 0, 0);
  return { days, since };
};

// { schoolId: total }
const countBySchool = async (Model, match = {}) => {
  const rows = await Model.aggregate([
    { $match: { schoolId: { $ne: null }, ...match } },
    { $group: { _id: "$schoolId", total: { $sum: 1 } } },
  ]);
  const map = {};
  rows.forEach((r) => (map[String(r._id)] = r.total));
  return map;
};

// { schoolId: { total, present } }  (present / total records in the date range)
const attendanceBySchool = async (Model, since) => {
  const rows = await Model.aggregate([
    { $match: { date: { $gte: since } } },
    {
      $group: {
        _id: "$schoolId",
        total: { $sum: 1 },
        present: { $sum: { $cond: [{ $eq: ["$status", "present"] }, 1, 0] } },
      },
    },
  ]);
  const map = {};
  rows.forEach((r) => (map[String(r._id)] = r));
  return map;
};

// { schoolId: { obtained, total, entries, passed } }  (all exams, all time)
const resultsBySchool = async () => {
  const rows = await Mark.aggregate([
    { $match: { isAbsent: false, marksObtained: { $ne: null } } },
    {
      $lookup: {
        from: "examsubjects",
        let: { e: "$examId", c: "$classId", s: "$subjectId" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$examId", "$$e"] },
                  { $eq: ["$classId", "$$c"] },
                  { $eq: ["$subjectId", "$$s"] },
                ],
              },
            },
          },
        ],
        as: "es",
      },
    },
    { $unwind: "$es" },
    {
      $lookup: {
        from: "exams",
        localField: "examId",
        foreignField: "_id",
        as: "exam",
      },
    },
    { $unwind: "$exam" },
    {
      $group: {
        _id: "$schoolId",
        obtained: { $sum: "$marksObtained" },
        total: { $sum: "$es.totalMarks" },
        entries: { $sum: 1 },
        passed: {
          $sum: {
            $cond: [
              {
                $gte: [
                  { $multiply: [{ $divide: ["$marksObtained", "$es.totalMarks"] }, 100] },
                  "$exam.passPercentage",
                ],
              },
              1,
              0,
            ],
          },
        },
      },
    },
  ]);
  const map = {};
  rows.forEach((r) => (map[String(r._id)] = r));
  return map;
};

// GET /api/superadmin/reports/overview?days=30
exports.getReportsOverview = async (req, res) => {
  try {
    const { days, since } = getSince(req.query.days);

    const [
      schools,
      teacherMap,
      studentMap,
      classMap,
      studentAtt,
      teacherAtt,
      results,
      totalSubjects,
      totalExams,
    ] = await Promise.all([
      School.find().sort({ createdAt: -1 }).lean(),
      countBySchool(User, { role: "teacher", isActive: true }),
      countBySchool(Student, { isActive: true }),
      countBySchool(Class, { isActive: true }),
      attendanceBySchool(Attendance, since),
      attendanceBySchool(TeacherAttendance, since),
      resultsBySchool(),
      Subject.countDocuments({ isActive: true }),
      Exam.countDocuments(),
    ]);

    const rows = schools.map((s) => {
      const id = String(s._id);
      const sa = studentAtt[id];
      const ta = teacherAtt[id];
      const r = results[id];
      return {
        schoolId: s._id,
        name: s.name,
        email: s.email,
        status: s.status,
        createdAt: s.createdAt,
        totalTeachers: teacherMap[id] || 0,
        totalStudents: studentMap[id] || 0,
        totalClasses: classMap[id] || 0,
        studentAttendance: sa ? pct(sa.present, sa.total) : null,
        teacherAttendance: ta ? pct(ta.present, ta.total) : null,
        avgResult: r ? pct(r.obtained, r.total) : null,
        passRate: r ? pct(r.passed, r.entries) : null,
      };
    });

    const sum = (key) => rows.reduce((t, r) => t + r[key], 0);
    const sumMap = (map, key) =>
      Object.values(map).reduce((t, r) => t + r[key], 0);

    res.status(200).json({
      success: true,
      days,
      totals: {
        schools: rows.length,
        activeSchools: rows.filter((r) => r.status === "active").length,
        inactiveSchools: rows.filter((r) => r.status === "inactive").length,
        teachers: sum("totalTeachers"),
        students: sum("totalStudents"),
        classes: sum("totalClasses"),
        subjects: totalSubjects,
        exams: totalExams,
        studentAttendance: pct(sumMap(studentAtt, "present"), sumMap(studentAtt, "total")),
        teacherAttendance: pct(sumMap(teacherAtt, "present"), sumMap(teacherAtt, "total")),
        avgResult: pct(sumMap(results, "obtained"), sumMap(results, "total")),
        passRate: pct(sumMap(results, "passed"), sumMap(results, "entries")),
      },
      schools: rows,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/superadmin/reports/schools/:schoolId?days=30
exports.getSchoolReport = async (req, res) => {
  try {
    const { schoolId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(schoolId)) {
      return res.status(400).json({ success: false, message: "Invalid school id" });
    }
    const sid = new mongoose.Types.ObjectId(schoolId); // aggregate needs real ObjectId
    const { days, since } = getSince(req.query.days);

    const school = await School.findById(sid).lean();
    if (!school) {
      return res.status(404).json({ success: false, message: "School not found" });
    }

    const [classes, teachers, studentCounts, classAtt, teacherAtt] =
      await Promise.all([
        Class.find({ schoolId: sid, isActive: true })
          .populate("teacherId", "name")
          .sort({ name: 1, section: 1 })
          .lean(),
        User.find({ schoolId: sid, role: "teacher", isActive: true })
          .select("name email")
          .lean(),
        Student.aggregate([
          { $match: { schoolId: sid, isActive: true } },
          { $group: { _id: "$classId", total: { $sum: 1 } } },
        ]),
        Attendance.aggregate([
          { $match: { schoolId: sid, date: { $gte: since } } },
          {
            $group: {
              _id: "$classId",
              total: { $sum: 1 },
              present: { $sum: { $cond: [{ $eq: ["$status", "present"] }, 1, 0] } },
            },
          },
        ]),
        TeacherAttendance.aggregate([
          { $match: { schoolId: sid, date: { $gte: since } } },
          {
            $group: {
              _id: "$teacherId",
              total: { $sum: 1 },
              present: { $sum: { $cond: [{ $eq: ["$status", "present"] }, 1, 0] } },
            },
          },
        ]),
      ]);

    const toMap = (rows) => {
      const m = {};
      rows.forEach((r) => (m[String(r._id)] = r));
      return m;
    };
    const scMap = toMap(studentCounts);
    const caMap = toMap(classAtt);
    const taMap = toMap(teacherAtt);

    res.status(200).json({
      success: true,
      days,
      school: { _id: school._id, name: school.name },
      classes: classes.map((c) => {
        const id = String(c._id);
        const a = caMap[id];
        return {
          classId: c._id,
          name: c.name,
          section: c.section,
          teacher: c.teacherId?.name || null,
          totalStudents: scMap[id]?.total || 0,
          attendance: a ? pct(a.present, a.total) : null,
        };
      }),
      teachers: teachers.map((t) => {
        const a = taMap[String(t._id)];
        return {
          teacherId: t._id,
          name: t.name,
          email: t.email,
          presentDays: a?.present || 0,
          markedDays: a?.total || 0,
          attendance: a ? pct(a.present, a.total) : null,
        };
      }),
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};