const express = require("express");
const router = express.Router();

const { protect, authorize } = require("../middleware/authMiddleware");

const {
  createClass,
  getClasses,
  assignTeacher,
  removeTeacher,
  deactivateClass,
} = require("../controllers/classController");

const adminAccess = [protect, authorize("schooladmin", "principal")];

// CREATE CLASS
router.post("/", ...adminAccess, createClass);

// GET CLASSES
router.get("/", protect, authorize("schooladmin", "principal", "teacher"), getClasses);

// ASSIGN TEACHER TO CLASS
router.patch("/assign-teacher", ...adminAccess, assignTeacher);

// REMOVE TEACHER FROM CLASS
router.patch("/:id/remove-teacher", ...adminAccess, removeTeacher);

// DEACTIVATE CLASS
router.patch("/:id/deactivate", ...adminAccess, deactivateClass);

module.exports = router;