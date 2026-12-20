
const express = require("express");
const router = express.Router();

const {
  protect,
  authorize,
} = require("../middleware/authMiddleware");

const {
  createEvent,
  getEvents,
  updateEvent,
  deleteEvent,
} = require("../controllers/schoolEventController");

// CREATE EVENT - SCHOOL ADMIN ONLY
router.post(
  "/",
  protect,
  authorize("schooladmin"),
  createEvent
);

// GET CALENDAR - ALL ROLES
router.get(
  "/",
  protect,
  authorize("schooladmin", "principal", "teacher"),
  getEvents
);

// UPDATE EVENT - SCHOOL ADMIN ONLY
router.put(
  "/:id",
  protect,
  authorize("schooladmin"),
  updateEvent
);

// DELETE EVENT - SCHOOL ADMIN ONLY
router.delete(
  "/:id",
  protect,
  authorize("schooladmin"),
  deleteEvent
);

module.exports = router;
    