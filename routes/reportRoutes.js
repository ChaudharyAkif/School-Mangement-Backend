const express = require("express");
const router = express.Router();

const { protect, authorize } = require("../middleware/authMiddleware"); // apne middleware ke naam
const { getSchoolOverview } = require("../controllers/reportController");

router.get(
  "/overview",
  protect,
  authorize("schooladmin", "principal"),
  getSchoolOverview
);

module.exports = router;