const express = require("express");
const router = express.Router();

const {
  markTeacherAttendance,
  getTeacherAttendance,
  getTeacherReport,
  getClassesReport,
} = require("../controllers/teacherAttendanceController");

const { protect, authorize } = require("../middleware/authMiddleware");

router.use(protect, authorize("schooladmin", "principal"));

router.post("/mark", markTeacherAttendance);
router.get("/", getTeacherAttendance);
router.get("/report", getTeacherReport);
router.get("/classes-report", getClassesReport);

module.exports = router;