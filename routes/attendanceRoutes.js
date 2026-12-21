// FILE: routes/attendanceRoutes.js  (STUDENTS ki attendance)
const express = require("express");
const router = express.Router();

const {
  markAttendance,
  getAttendance,
  getAttendanceReport,
  markTodayAttendance,
  getTodaySummary,
  getMyClasses,
  getClassStudents,
} = require("../controllers/attendanceController");

const { protect, authorize } = require("../middleware/authMiddleware");

console.log("NEW attendance routes loaded");

router.use(protect);

const staff = authorize("principal", "teacher");

router.get("/my-classes", staff, getMyClasses);
router.get("/students", staff, getClassStudents);
router.post("/mark", staff, markAttendance);
router.get("/report", staff, getAttendanceReport);
router.get("/today-summary", authorize("principal", "schooladmin"), getTodaySummary);
router.post("/mark-today", authorize("principal"), markTodayAttendance);
router.get("/", staff, getAttendance);

module.exports = router;