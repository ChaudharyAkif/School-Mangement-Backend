const express = require("express");
const router = express.Router();

const { protect, authorize } = require("../middleware/authMiddleware");

const {
  createSubject,
  getSubjects,
  updateSubject,
  deleteSubject,
} = require("../controllers/subjectController");

const adminAccess = authorize("schooladmin", "principal");

router.use(protect);

router.get("/", authorize("schooladmin", "principal", "teacher"), getSubjects);
router.post("/", adminAccess, createSubject);
router.put("/:id", adminAccess, updateSubject);
router.delete("/:id", adminAccess, deleteSubject);

module.exports = router;