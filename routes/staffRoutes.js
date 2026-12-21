const express = require("express");
const router = express.Router();

// NOTE: apne project ke auth middleware ka sahi path/naam yahan lagayein
const { protect, authorize } = require("../middleware/authMiddleware");

const {
  getTeachersOverview,
  getTeacherDetail,
  removeTeacher,
} = require("../controllers/teacherManagementController");

// Aap ka existing attendance controller (naam/path check kar lein)
const {
  markTeacherAttendance,
  getTeacherAttendance,
  getTeacherReport,
} = require("../controllers/teacherAttendanceController");

router.use(protect, authorize("schooladmin", "principal"));

// Teachers
router.get("/teachers", getTeachersOverview);
router.get("/teachers/:id", getTeacherDetail);
router.delete("/teachers/:id", removeTeacher);

// Teacher attendance
router.get("/attendance", getTeacherAttendance); // ?date=YYYY-MM-DD
router.post("/attendance", markTeacherAttendance);
router.get("/attendance/report", getTeacherReport); // ?month=YYYY-MM

module.exports = router;