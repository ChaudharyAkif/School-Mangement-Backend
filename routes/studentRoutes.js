
const express = require("express");
const router = express.Router();

const { protect, authorize } = require("../middleware/authMiddleware");

const {
  addStudent,
  getStudents,
  updateStudent
} = require("../controllers/studentController");

router.post(
  "/",
  protect,
  authorize("schooladmin", "principal", "teacher"),
  addStudent
);

router.get(
  "/",
  protect,
  authorize("schooladmin", "principal", "teacher"),
  getStudents
);

router.put(
  "/:id",
  protect,
  authorize("schooladmin", "principal", "teacher"),
  updateStudent
);

module.exports = router;
