const express = require("express");
const router = express.Router();
const { getAllSchoolsOverview, getSchoolDetails } = require("../controllers/superAdminAllController");
const { protect, authorize } = require("../middleware/authMiddleware"); // apne middleware ke naam lagayen
const { getReportsOverview, getSchoolReport } = require("../controllers/superAdminReportsController");
const { getSystemHealth } = require("../controllers/superAdminSystemController");

router.get("/system-health", protect, authorize("superadmin"), getSystemHealth);
router.get("/schools-overview", protect, authorize("superadmin"), getAllSchoolsOverview);
router.get("/schools/:schoolId/details", protect, authorize("superadmin"), getSchoolDetails);

router.get("/reports/overview", protect, authorize("superadmin"), getReportsOverview);
router.get("/reports/schools/:schoolId", protect, authorize("superadmin"), getSchoolReport);
module.exports = router;