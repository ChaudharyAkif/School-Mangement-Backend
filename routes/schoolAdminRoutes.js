const express = require("express");
const router = express.Router();

const { protect, authorize } = require("../middleware/authMiddleware");
const {
  getDashboardStats,
  getMySchool,
  updateMySchool,
  changeMyPassword,
} = require("../controllers/schoolAdminController");

router.use(protect, authorize("schooladmin"));

router.get("/dashboard", getDashboardStats);
router.get("/school", getMySchool);
router.put("/school", updateMySchool);
router.patch("/change-password", changeMyPassword);

module.exports = router;