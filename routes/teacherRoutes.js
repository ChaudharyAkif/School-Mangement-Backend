const express = require("express");
const router = express.Router();

const { protect, authorize } = require("../middleware/authMiddleware");

const {
  createTeacher,
  getAllTeachers,
  updateTeacher,
  deleteTeacher,
  activateTeacher,
  deactivateTeacher,
  changeTeacherPassword,
} = require("../controllers/teacherController");
// Both School Admin and Principal
const teacherAccess = [protect, authorize("schooladmin", "principal")];

router.get("/", ...teacherAccess, getAllTeachers);
router.post("/", ...teacherAccess, createTeacher);
router.put("/:id", ...teacherAccess, updateTeacher);
router.delete("/:id", ...teacherAccess, deleteTeacher);
router.patch("/:id/activate", ...teacherAccess, activateTeacher);
router.patch("/:id/deactivate", ...teacherAccess, deactivateTeacher);
router.patch("/:id/password", ...teacherAccess, changeTeacherPassword);

module.exports = router;