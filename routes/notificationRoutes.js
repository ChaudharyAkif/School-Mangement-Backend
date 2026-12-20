
const express = require("express");
const router = express.Router();

const {
  protect,
  authorize,
} = require("../middleware/authMiddleware");

const {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
} = require("../controllers/notificationController");

// TEACHER AUTHENTICATION
router.use(protect);
router.use(authorize("teacher"));

// GET ALL NOTIFICATIONS
router.get("/", getNotifications);

// GET UNREAD NOTIFICATIONS COUNT
router.get("/unread-count", getUnreadCount);

// MARK ALL NOTIFICATIONS AS READ
router.patch("/read-all", markAllAsRead);

// MARK SINGLE NOTIFICATION AS READ
router.patch("/:id/read", markAsRead);

module.exports = router;
