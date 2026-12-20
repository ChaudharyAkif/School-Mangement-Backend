const express = require("express");
const router = express.Router();

const { protect, authorize } = require("../middleware/authMiddleware");

const {
  markTeacherAttendance,
  getTeacherAttendance,
  getTeacherReport,
  getClassesReport,
} = require("../controllers/teacherAttendanceController");

// Only School Admin and Principal (teachers cannot see or mark this)
router.use(protect, authorize("schooladmin", "principal"));

router.post("/mark", markTeacherAttendance);
router.get("/", getTeacherAttendance);
router.get("/report", getTeacherReport);
router.get("/classes-report", getClassesReport);

module.exports = router;