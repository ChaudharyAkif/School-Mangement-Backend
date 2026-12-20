// controllers/notificationController.js
const mongoose = require("mongoose");
const Notification = require("../models/Notification");

const mine = (req) => ({
  schoolId: req.user.schoolId,
  recipientId: req.user.id,
});

// GET /api/notifications
const getNotifications = async (req, res) => {
  try {
    const notifications = await Notification.find(mine(req))
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    return res.status(200).json({ success: true, notifications });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/notifications/unread-count
const getUnreadCount = async (req, res) => {
  try {
    const count = await Notification.countDocuments({
      ...mine(req),
      isRead: false,
    });

    return res.status(200).json({ success: true, count });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/notifications/:id/read
const markAsRead = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid notification ID." });
    }

    const updated = await Notification.findOneAndUpdate(
      { _id: req.params.id, ...mine(req) },
      { $set: { isRead: true } },
      { new: true },
    );

    if (!updated) {
      return res
        .status(404)
        .json({ success: false, message: "Notification not found." });
    }

    return res.status(200).json({ success: true });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/notifications/read-all
const markAllAsRead = async (req, res) => {
  try {
    await Notification.updateMany(
      { ...mine(req), isRead: false },
      { $set: { isRead: true } },
    );

    return res.status(200).json({ success: true });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = { getNotifications, getUnreadCount, markAsRead, markAllAsRead };