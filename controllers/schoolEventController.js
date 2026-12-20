const mongoose = require("mongoose");
const SchoolEvent = require("../models/SchoolEvent");
const { parseDate } = require("../utils/schoolCalendar");

const ALLOWED_TYPES = ["holiday", "event", "exam", "other"];

// Effective flags (legacy isSchoolOff counts as both off)
const normalizeEvent = (event) => ({
  ...event,
  studentsOff: Boolean(event.studentsOff || event.isSchoolOff),
  teachersOff: Boolean(event.teachersOff || event.isSchoolOff),
});

// Create ke waqt flags decide karta hai
const resolveOffFlags = (body, type) => {
  const { studentsOff, teachersOff, isSchoolOff } = body;

  for (const value of [studentsOff, teachersOff, isSchoolOff]) {
    if (value !== undefined && typeof value !== "boolean") {
      return { error: "studentsOff and teachersOff must be true or false." };
    }
  }

  // Koi flag nahi diya
  if (studentsOff === undefined && teachersOff === undefined) {
    // Purana frontend: isSchoolOff = dono
    if (isSchoolOff !== undefined) {
      return { studentsOff: isSchoolOff, teachersOff: isSchoolOff };
    }

    // Default: holiday type = dono off, baqi kuch off nahi
    const isHoliday = type === "holiday";
    return { studentsOff: isHoliday, teachersOff: isHoliday };
  }

  return {
    studentsOff: studentsOff === true,
    teachersOff: teachersOff === true,
  };
};

// CREATE EVENT
const createEvent = async (req, res) => {
  try {
    const { title, description, startDate, endDate, type } = req.body;

    if (!title?.trim() || !startDate || !endDate) {
      return res.status(400).json({
        success: false,
        message: "Title, start date and end date are required.",
      });
    }

    const start = parseDate(startDate);
    const end = parseDate(endDate);

    if (!start || !end) {
      return res.status(400).json({
        success: false,
        message: "Invalid date. Use YYYY-MM-DD.",
      });
    }

    if (end < start) {
      return res.status(400).json({
        success: false,
        message: "End date cannot be before start date.",
      });
    }

    if (type && !ALLOWED_TYPES.includes(type)) {
      return res.status(400).json({
        success: false,
        message: "Invalid event type.",
      });
    }

    const flags = resolveOffFlags(req.body, type || "event");

    if (flags.error) {
      return res.status(400).json({ success: false, message: flags.error });
    }

    const event = await SchoolEvent.create({
      title: title.trim(),
      description: description || "",
      startDate: start,
      endDate: end,
      type: type || "event",
      studentsOff: flags.studentsOff,
      teachersOff: flags.teachersOff,
      isSchoolOff: flags.studentsOff && flags.teachersOff,
      schoolId: req.user.schoolId,
      createdBy: req.user.id,
    });

    return res.status(201).json({
      success: true,
      message: "Event created successfully.",
      event: normalizeEvent(event.toObject()),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET EVENTS / CALENDAR
const getEvents = async (req, res) => {
  try {
    const filter = { schoolId: req.user.schoolId };

    const { startDate, endDate } = req.query;

    if (startDate || endDate) {
      const start = parseDate(startDate);
      const end = parseDate(endDate);

      if (!start || !end || end < start) {
        return res.status(400).json({
          success: false,
          message: "Valid startDate and endDate are required.",
        });
      }

      filter.startDate = { $lte: end };
      filter.endDate = { $gte: start };
    }

    const events = await SchoolEvent.find(filter)
      .populate("createdBy", "name role")
      .sort({ startDate: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      total: events.length,
      events: events.map(normalizeEvent),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// UPDATE EVENT
const updateEvent = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid event ID.",
      });
    }

    const event = await SchoolEvent.findOne({
      _id: id,
      schoolId: req.user.schoolId,
    });

    if (!event) {
      return res.status(404).json({
        success: false,
        message: "Event not found.",
      });
    }

    const {
      title,
      description,
      startDate,
      endDate,
      type,
      studentsOff,
      teachersOff,
      isSchoolOff,
    } = req.body;

    if (title !== undefined) {
      if (typeof title !== "string" || !title.trim()) {
        return res.status(400).json({
          success: false,
          message: "Title cannot be empty.",
        });
      }

      event.title = title.trim();
    }

    if (description !== undefined) {
      event.description = description;
    }

    if (startDate !== undefined) {
      const start = parseDate(startDate);

      if (!start) {
        return res.status(400).json({
          success: false,
          message: "Invalid start date.",
        });
      }

      event.startDate = start;
    }

    if (endDate !== undefined) {
      const end = parseDate(endDate);

      if (!end) {
        return res.status(400).json({
          success: false,
          message: "Invalid end date.",
        });
      }

      event.endDate = end;
    }

    if (event.endDate < event.startDate) {
      return res.status(400).json({
        success: false,
        message: "End date cannot be before start date.",
      });
    }

    if (type !== undefined) {
      if (!ALLOWED_TYPES.includes(type)) {
        return res.status(400).json({
          success: false,
          message: "Invalid event type.",
        });
      }

      event.type = type;
    }

    // Purana event (sirf isSchoolOff true) = dono off
    if (event.isSchoolOff && !event.studentsOff && !event.teachersOff) {
      event.studentsOff = true;
      event.teachersOff = true;
    }

    for (const value of [studentsOff, teachersOff, isSchoolOff]) {
      if (value !== undefined && typeof value !== "boolean") {
        return res.status(400).json({
          success: false,
          message: "studentsOff and teachersOff must be true or false.",
        });
      }
    }

    if (
      isSchoolOff !== undefined &&
      studentsOff === undefined &&
      teachersOff === undefined
    ) {
      event.studentsOff = isSchoolOff;
      event.teachersOff = isSchoolOff;
    }

    if (studentsOff !== undefined) event.studentsOff = studentsOff;
    if (teachersOff !== undefined) event.teachersOff = teachersOff;

    event.isSchoolOff = event.studentsOff && event.teachersOff;

    await event.save();

    return res.status(200).json({
      success: true,
      message: "Event updated successfully.",
      event: normalizeEvent(event.toObject()),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// DELETE EVENT
const deleteEvent = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid event ID.",
      });
    }

    const event = await SchoolEvent.findOneAndDelete({
      _id: req.params.id,
      schoolId: req.user.schoolId,
    });

    if (!event) {
      return res.status(404).json({
        success: false,
        message: "Event not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Event deleted successfully.",
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  createEvent,
  getEvents,
  updateEvent,
  deleteEvent,
};