const mongoose = require("mongoose");
const Exam = require("../models/Exam");
const ExamSubject = require("../models/ExamSubject");
const Subject = require("../models/Subject");
const Mark = require("../models/Mark");
const { getAllowedClass } = require("../utils/classAccess");
const { parseDate } = require("../utils/schoolCalendar");

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);
const EXAM_TYPES = ["monthly", "midterm", "final", "other"];

// Optional date field: "" / null clears it, otherwise must be YYYY-MM-DD
const readOptionalDate = (value) => {
  if (value === undefined) return { skip: true };
  if (value === null || value === "") return { value: null };

  const parsed = parseDate(value);
  return parsed ? { value: parsed } : { error: true };
};

const readPassPercentage = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 1 && number <= 100
    ? number
    : null;
};

// ---------- EXAM CRUD ----------

const createExam = async (req, res) => {
  try {
    const { name, type, passPercentage, startDate, endDate } = req.body;

    if (typeof name !== "string" || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Exam name is required.",
      });
    }

    if (type && !EXAM_TYPES.includes(type)) {
      return res.status(400).json({
        success: false,
        message: "Exam type must be monthly, midterm, final or other.",
      });
    }

    let pass = 33;
    if (passPercentage !== undefined && passPercentage !== "") {
      pass = readPassPercentage(passPercentage);
      if (pass === null) {
        return res.status(400).json({
          success: false,
          message: "Pass percentage must be between 1 and 100.",
        });
      }
    }

    const start = readOptionalDate(startDate);
    const end = readOptionalDate(endDate);

    if (start.error || end.error) {
      return res.status(400).json({
        success: false,
        message: "Invalid date. Use YYYY-MM-DD.",
      });
    }

    if (start.value && end.value && end.value < start.value) {
      return res.status(400).json({
        success: false,
        message: "End date cannot be before start date.",
      });
    }

    const exam = await Exam.create({
      name: name.trim(),
      type: type || "monthly",
      passPercentage: pass,
      startDate: start.value ?? null,
      endDate: end.value ?? null,
      schoolId: req.user.schoolId,
      createdBy: req.user.id,
    });

    return res.status(201).json({
      success: true,
      message: "Exam created successfully.",
      exam,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An exam with this name already exists.",
      });
    }

    return res.status(500).json({ success: false, message: error.message });
  }
};

const getExams = async (req, res) => {
  try {
    const filter = { schoolId: req.user.schoolId };

    if (req.query.type && EXAM_TYPES.includes(req.query.type)) {
      filter.type = req.query.type;
    }

    const exams = await Exam.find(filter).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      total: exams.length,
      exams,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
const updateExam = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid exam ID.",
      });
    }

    const exam = await Exam.findOne({ _id: id, schoolId: req.user.schoolId });

    if (!exam) {
      return res.status(404).json({
        success: false,
        message: "Exam not found.",
      });
    }

    const { name, type, passPercentage, startDate, endDate, isActive } =
      req.body;

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({
          success: false,
          message: "Exam name cannot be empty.",
        });
      }
      exam.name = name.trim();
    }

    if (type !== undefined) {
      if (!EXAM_TYPES.includes(type)) {
        return res.status(400).json({
          success: false,
          message: "Invalid exam type.",
        });
      }
      exam.type = type;
    }

    if (passPercentage !== undefined) {
      const pass = readPassPercentage(passPercentage);
      if (pass === null) {
        return res.status(400).json({
          success: false,
          message: "Pass percentage must be between 1 and 100.",
        });
      }
      exam.passPercentage = pass;
    }

    const start = readOptionalDate(startDate);
    const end = readOptionalDate(endDate);

    if (start.error || end.error) {
      return res.status(400).json({
        success: false,
        message: "Invalid date. Use YYYY-MM-DD.",
      });
    }

    if (!start.skip) exam.startDate = start.value;
    if (!end.skip) exam.endDate = end.value;

    if (exam.startDate && exam.endDate && exam.endDate < exam.startDate) {
      return res.status(400).json({
        success: false,
        message: "End date cannot be before start date.",
      });
    }

    if (isActive !== undefined) {
      if (typeof isActive !== "boolean") {
        return res.status(400).json({
          success: false,
          message: "isActive must be true or false.",
        });
      }
      exam.isActive = isActive;
    }

    await exam.save();

    return res.status(200).json({
      success: true,
      message: "Exam updated successfully.",
      exam,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An exam with this name already exists.",
      });
    }

    return res.status(500).json({ success: false, message: error.message });
  }
};

// Delete only when no marks exist (otherwise deactivate)
const deleteExam = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid exam ID.",
      });
    }

    const exam = await Exam.findOne({ _id: id, schoolId: req.user.schoolId });

    if (!exam) {
      return res.status(404).json({
        success: false,
        message: "Exam not found.",
      });
    }

    const hasMarks = await Mark.exists({ examId: exam._id });

    if (hasMarks) {
      return res.status(409).json({
        success: false,
        message: "Marks are already entered. Deactivate the exam instead.",
      });
    }

    await ExamSubject.deleteMany({ examId: exam._id });
    await Exam.deleteOne({ _id: exam._id });

    return res.status(200).json({
      success: true,
      message: "Exam deleted successfully.",
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ---------- EXAM SUBJECTS + TOTAL MARKS (per class) ----------

const loadExamAndClass = async (req, res) => {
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

const getExamSubjects = async (req, res) => {
  try {
    const context = await loadExamAndClass(req, res);
    if (!context) return;

    const rows = await ExamSubject.find({
      examId: context.exam._id,
      classId: context.classData._id,
    })
      .populate("subjectId", "name code")
      .sort({ order: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      subjects: rows
        .filter((row) => row.subjectId)
        .map((row) => ({
          subjectId: row.subjectId._id,
          name: row.subjectId.name,
          code: row.subjectId.code,
          totalMarks: row.totalMarks,
        })),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// Replace the subject list of (exam + class)
// body: { subjects: [{ subjectId, totalMarks }] }
const setExamSubjects = async (req, res) => {
  try {
    const context = await loadExamAndClass(req, res);
    if (!context) return;

    const { exam, classData } = context;
    const { subjects } = req.body;

    if (!Array.isArray(subjects) || !subjects.length) {
      return res.status(400).json({
        success: false,
        message: "Select at least one subject.",
      });
    }

    const ids = subjects.map((s) => String(s.subjectId));

    if (ids.some((id) => !isValidId(id))) {
      return res.status(400).json({
        success: false,
        message: "Invalid subject ID.",
      });
    }

    if (new Set(ids).size !== ids.length) {
      return res.status(400).json({
        success: false,
        message: "Duplicate subjects found.",
      });
    }

    for (const item of subjects) {
      const total = Number(item.totalMarks);

      if (!Number.isFinite(total) || total <= 0 || total > 1000) {
        return res.status(400).json({
          success: false,
          message: "Total marks must be a number between 1 and 1000.",
        });
      }
    }

    const validSubjects = await Subject.find({
      _id: { $in: ids },
      schoolId: req.user.schoolId,
      isActive: true,
    }).select("_id name");

    if (validSubjects.length !== ids.length) {
      return res.status(400).json({
        success: false,
        message: "Some subjects are invalid or inactive.",
      });
    }

    const nameMap = new Map(validSubjects.map((s) => [String(s._id), s.name]));

    // Protect marks that are already entered
    const existing = await ExamSubject.find({
      examId: exam._id,
      classId: classData._id,
    });

    for (const old of existing) {
      const oldId = String(old.subjectId);
      const incoming = subjects.find((s) => String(s.subjectId) === oldId);

      const highest = await Mark.findOne({
        examId: exam._id,
        classId: classData._id,
        subjectId: old.subjectId,
      })
        .sort({ marksObtained: -1 })
        .select("marksObtained");

      const hasMarks = Boolean(
        await Mark.exists({
          examId: exam._id,
          classId: classData._id,
          subjectId: old.subjectId,
        })
      );

      if (!incoming && hasMarks) {
        return res.status(409).json({
          success: false,
          message: `Cannot remove a subject that already has marks.`,
        });
      }

      if (
        incoming &&
        highest &&
        typeof highest.marksObtained === "number" &&
        Number(incoming.totalMarks) < highest.marksObtained
      ) {
        return res.status(400).json({
          success: false,
          message: `Total marks of ${nameMap.get(oldId)} cannot be less than already entered marks (${highest.marksObtained}).`,
        });
      }
    }

    const operations = subjects.map((item, index) => ({
      updateOne: {
        filter: {
          examId: exam._id,
          classId: classData._id,
          subjectId: item.subjectId,
        },
        update: {
          $set: {
            examId: exam._id,
            classId: classData._id,
            subjectId: item.subjectId,
            schoolId: req.user.schoolId,
            totalMarks: Number(item.totalMarks),
            order: index,
          },
        },
        upsert: true,
      },
    }));

    operations.push({
      deleteMany: {
        filter: {
          examId: exam._id,
          classId: classData._id,
          subjectId: { $nin: ids },
        },
      },
    });

    await ExamSubject.bulkWrite(operations);

    return res.status(200).json({
      success: true,
      message: "Exam subjects saved successfully.",
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  createExam,
  getExams,
  updateExam,
  deleteExam,
  getExamSubjects,
  setExamSubjects,
};