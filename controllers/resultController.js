const mongoose = require("mongoose");
const Exam = require("../models/Exam");
const ExamSubject = require("../models/ExamSubject");
const Mark = require("../models/Mark");
const Student = require("../models/Student");
const School = require("../models/School");
const { getAllowedClass } = require("../utils/classAccess");
const {
  buildStudentResult,
  assignRanks,
  summarize,
} = require("../utils/resultCalculator");
const { checkClassResult } = require("../services/resultAlertService");
const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

// ---------- HELPERS ----------

const loadContext = async (req, res) => {
  const { examId, classId } = req.params;

  if (!isValidId(examId) || !isValidId(classId)) {
    res.status(400).json({
      success: false,
      message: "Invalid exam or class ID.",
    });
    return null;
  }

  const exam = await Exam.findOne({
    _id: examId,
    schoolId: req.user.schoolId,
  });

  if (!exam) {
    res.status(404).json({ success: false, message: "Exam not found." });
    return null;
  }

  const classData = await getAllowedClass(req, classId);

  if (!classData) {
    res.status(403).json({
      success: false,
      message: "You cannot access this class.",
    });
    return null;
  }

  return { exam, classData };
};

const loadSubjects = async (examId, classId) => {
  const rows = await ExamSubject.find({ examId, classId })
    .populate("subjectId", "name code")
    .sort({ order: 1 })
    .lean();

  return rows
    .filter((row) => row.subjectId)
    .map((row) => ({
      subjectId: row.subjectId._id,
      name: row.subjectId.name,
      code: row.subjectId.code,
      totalMarks: row.totalMarks,
    }));
};

const loadStudents = (classData, schoolId) =>
  Student.find({ classId: classData._id, schoolId, isActive: true })
    .select("name rollNumber fatherName")
    .collation({ locale: "en", numericOrdering: true })
    .sort({ rollNumber: 1 })
    .lean();

const examInfo = (exam) => ({
  _id: exam._id,
  name: exam.name,
  type: exam.type,
  passPercentage: exam.passPercentage,
  startDate: exam.startDate,
  endDate: exam.endDate,
  isActive: exam.isActive,
});

// Full result of every student in the class
const buildClassResults = async (req, exam, classData) => {
  const [subjects, students, marks] = await Promise.all([
    loadSubjects(exam._id, classData._id),
    loadStudents(classData, req.user.schoolId),
    Mark.find({ examId: exam._id, classId: classData._id }).lean(),
  ]);

  const marksMap = new Map(
    marks.map((m) => [`${m.studentId}_${m.subjectId}`, m]),
  );

  const results = students.map((student) => ({
    student: {
      _id: student._id,
      name: student.name,
      rollNumber: student.rollNumber,
      fatherName: student.fatherName,
    },
    ...buildStudentResult(student, subjects, marksMap, exam.passPercentage),
  }));

  assignRanks(results);

  return { subjects, results, summary: summarize(results) };
};

const getSchoolInfo = (schoolId) =>
  School.findById(schoolId).select("name address phone email").lean();

// ---------- MARKS SHEET (for entry screen) ----------

const getMarksSheet = async (req, res) => {
  try {
    const context = await loadContext(req, res);
    if (!context) return;

    const { exam, classData } = context;

    const [subjects, students, marks] = await Promise.all([
      loadSubjects(exam._id, classData._id),
      loadStudents(classData, req.user.schoolId),
      Mark.find({ examId: exam._id, classId: classData._id }).lean(),
    ]);

    const byStudent = new Map();

    for (const m of marks) {
      const key = String(m.studentId);
      if (!byStudent.has(key)) byStudent.set(key, {});
      byStudent.get(key)[String(m.subjectId)] = {
        marksObtained: m.marksObtained,
        isAbsent: m.isAbsent,
      };
    }

    return res.status(200).json({
      success: true,
      exam: examInfo(exam),
      class: {
        _id: classData._id,
        name: classData.name,
        section: classData.section,
      },
      subjects,
      students: students.map((s) => ({
        _id: s._id,
        name: s.name,
        rollNumber: s.rollNumber,
        marks: byStudent.get(String(s._id)) || {},
      })),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ---------- SAVE MARKS ----------
// body: { records: [{ studentId, subjectId, marksObtained, isAbsent }] }
// marksObtained null/"" with isAbsent false = clear that mark

const saveMarks = async (req, res) => {
  try {
    const context = await loadContext(req, res);
    if (!context) return;

    const { exam, classData } = context;

    if (!exam.isActive) {
      return res.status(400).json({
        success: false,
        message: "This exam is closed. Marks cannot be changed.",
      });
    }

    const { records } = req.body;

    if (!Array.isArray(records) || !records.length) {
      return res.status(400).json({
        success: false,
        message: "Marks records are required.",
      });
    }

    const subjects = await loadSubjects(exam._id, classData._id);

    if (!subjects.length) {
      return res.status(400).json({
        success: false,
        message: "Subjects are not set for this exam and class yet.",
      });
    }

    const subjectMap = new Map(subjects.map((s) => [String(s.subjectId), s]));

    const studentIds = [...new Set(records.map((r) => String(r.studentId)))];

    if (studentIds.some((id) => !isValidId(id))) {
      return res.status(400).json({
        success: false,
        message: "Invalid student ID.",
      });
    }

    const students = await Student.find({
      _id: { $in: studentIds },
      classId: classData._id,
      schoolId: req.user.schoolId,
      isActive: true,
    }).select("name");

    if (students.length !== studentIds.length) {
      return res.status(400).json({
        success: false,
        message: "Some students do not belong to this class.",
      });
    }

    const studentNames = new Map(students.map((s) => [String(s._id), s.name]));
    const seen = new Set();
    const operations = [];

    for (const record of records) {
      const studentId = String(record.studentId);
      const subjectId = String(record.subjectId);
      const subject = subjectMap.get(subjectId);

      if (!subject) {
        return res.status(400).json({
          success: false,
          message: "A subject is not part of this exam.",
        });
      }

      const key = `${studentId}_${subjectId}`;

      if (seen.has(key)) {
        return res.status(400).json({
          success: false,
          message: "Duplicate marks entry found.",
        });
      }
      seen.add(key);

      const filter = {
        examId: exam._id,
        studentId: record.studentId,
        subjectId: record.subjectId,
      };

      const isAbsent = record.isAbsent === true;
      const empty =
        record.marksObtained === null ||
        record.marksObtained === undefined ||
        record.marksObtained === "";

      // Nothing entered: remove old mark
      if (!isAbsent && empty) {
        operations.push({ deleteOne: { filter } });
        continue;
      }

      let marksObtained = null;

      if (!isAbsent) {
        marksObtained = Number(record.marksObtained);

        if (
          !Number.isFinite(marksObtained) ||
          marksObtained < 0 ||
          marksObtained > subject.totalMarks
        ) {
          return res.status(400).json({
            success: false,
            message: `${studentNames.get(studentId)}: ${subject.name} marks must be between 0 and ${subject.totalMarks}.`,
          });
        }
      }

      operations.push({
        updateOne: {
          filter,
          update: {
            $set: {
              examId: exam._id,
              classId: classData._id,
              studentId: record.studentId,
              subjectId: record.subjectId,
              schoolId: req.user.schoolId,
              marksObtained,
              isAbsent,
              enteredBy: req.user.id,
            },
          },
          upsert: true,
        },
      });
    }

    await Mark.bulkWrite(operations);
try {
  await checkClassResult(exam._id, classData._id, req.user.schoolId);
} catch (e) {
  console.error("Result alert error:", e);
}

return res.status(200).json({
  success: true,
  message: "Marks saved successfully.",
});
   
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ---------- CLASS RESULT REPORT ----------

const getClassReport = async (req, res) => {
  try {
    const context = await loadContext(req, res);
    if (!context) return;

    const { exam, classData } = context;

    const [data, school] = await Promise.all([
      buildClassResults(req, exam, classData),
      getSchoolInfo(req.user.schoolId),
    ]);

    return res.status(200).json({
      success: true,
      school,
      exam: examInfo(exam),
      class: {
        _id: classData._id,
        name: classData.name,
        section: classData.section,
      },
      ...data,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ---------- SINGLE STUDENT RESULT CARD ----------

const getStudentResult = async (req, res) => {
  try {
    const { examId, studentId } = req.params;

    if (!isValidId(examId) || !isValidId(studentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid exam or student ID.",
      });
    }

    const [exam, student] = await Promise.all([
      Exam.findOne({ _id: examId, schoolId: req.user.schoolId }),
      Student.findOne({
        _id: studentId,
        schoolId: req.user.schoolId,
        isActive: true,
      }),
    ]);

    if (!exam) {
      return res.status(404).json({
        success: false,
        message: "Exam not found.",
      });
    }

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found.",
      });
    }

    // Teacher can open cards of his own class only
    const classData = await getAllowedClass(req, student.classId);

    if (!classData) {
      return res.status(403).json({
        success: false,
        message: "You cannot access this student.",
      });
    }

    const [data, school] = await Promise.all([
      buildClassResults(req, exam, classData),
      getSchoolInfo(req.user.schoolId),
    ]);

    const result = data.results.find(
      (r) => String(r.student._id) === String(student._id),
    );

    return res.status(200).json({
      success: true,
      school,
      exam: examInfo(exam),
      class: {
        _id: classData._id,
        name: classData.name,
        section: classData.section,
      },
      classStrength: data.results.length,
      result,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getMarksSheet,
  saveMarks,
  getClassReport,
  getStudentResult,
};
