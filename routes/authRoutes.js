
const express = require("express");
const router = express.Router();

const {
  login,
  createSchool,
  getAllSchools,
  updateSchoolStatus,
  updateSchool,
   forgotPassword,
  resetPassword,
} = require("../controllers/authController");

const {
  protect,
  authorize
} = require("../middleware/authMiddleware");

// Public Login
router.post("/login", login);

// Get Logged In User
router.get("/me", protect, (req, res) => {
  res.json({
    success: true,
    user: req.user
  });
});

// Create School
router.post(
  "/create-school",
  protect,
  authorize("superadmin"),
  createSchool
);

// Get All Schools
router.get(
  "/schools",
  protect,
  authorize("superadmin"),
  getAllSchools
);

// Activate / Deactivate School
router.patch(
  "/schools/:id/status",
  protect,
  authorize("superadmin"),
  updateSchoolStatus
);

// Update School + Admin
router.put(
  "/schools/:id",
  protect,
  authorize("superadmin"),
  updateSchool
);

// Forgot Password
router.post("/forgot-password", forgotPassword);

// Reset Password
router.post("/reset-password/:token", resetPassword);


module.exports = router;
