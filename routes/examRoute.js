const express = require("express");
const router = express.Router();

const { protect, authorize } = require("../middleware/authMiddleware");

const {
  createExam,
  getExams,
  updateExam,
  deleteExam,
  getExamSubjects,
  setExamSubjects,
} = require("../controllers/examController");

const {
  getMarksSheet,
  saveMarks,
  getClassReport,
  getStudentResult,
} = require("../controllers/resultController");

const adminAccess = authorize("schooladmin", "principal");
const allRoles = authorize("schooladmin", "principal", "teacher");

router.use(protect);

router.get("/", allRoles, getExams);
router.post("/", adminAccess, createExam);
router.put("/:id", adminAccess, updateExam);
router.delete("/:id", adminAccess, deleteExam);

router.get("/:examId/classes/:classId/subjects", allRoles, getExamSubjects);
router.put("/:examId/classes/:classId/subjects", adminAccess, setExamSubjects);

router.get("/:examId/classes/:classId/marks", allRoles, getMarksSheet);
router.post("/:examId/classes/:classId/marks", allRoles, saveMarks);

router.get("/:examId/classes/:classId/report", allRoles, getClassReport);
router.get("/:examId/students/:studentId/result", allRoles, getStudentResult);

module.exports = router;