const mongoose = require("mongoose");
const Class = require("../models/Class");
const User = require("../models/User");

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

// CREATE CLASS
const createClass = async (req, res) => {
  try {
    const { name, section } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Class name is required.",
      });
    }

    const newClass = await Class.create({
      name: name.trim(),
      section: section?.trim() || "A",
      schoolId: req.user.schoolId,
      createdBy: req.user.id,
    });

    return res.status(201).json({
      success: true,
      message: "Class created successfully.",
      class: newClass,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This class and section already exists.",
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// GET CLASSES
const getClasses = async (req, res) => {
  try {
    const filter = {
      schoolId: req.user.schoolId,
      isActive: true,
    };

    // Teacher sees only his own class
    if (req.user.role === "teacher") {
      filter.teacherId = req.user.id;
    }

    const classes = await Class.find(filter)
      .populate("teacherId", "name email")
      .sort({ name: 1, section: 1 });

    return res.status(200).json({
      success: true,
      total: classes.length,
      classes,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// ASSIGN TEACHER TO CLASS
// Used by BOTH "Manage Classes" and "Manage Teachers" pages
const assignTeacher = async (req, res) => {
  try {
    const { classId, teacherId } = req.body;

    if (!isValidId(classId) || !isValidId(teacherId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid class or teacher ID.",
      });
    }

    // 1. Find class
    const classData = await Class.findOne({
      _id: classId,
      schoolId: req.user.schoolId,
      isActive: true,
    });

    if (!classData) {
      return res.status(404).json({
        success: false,
        message: "Class not found.",
      });
    }

    // 2. Find teacher
    const teacherQuery = {
      _id: teacherId,
      schoolId: req.user.schoolId,
      role: "teacher",
      isActive: true,
    };

    // Principal: apne banaye hue + school admin ke banaye hue teachers
    if (req.user.role === "principal") {
      teacherQuery.$or = [
        { principalId: req.user.id },
        { principalId: null },
      ];
    }

    const teacher = await User.findOne(teacherQuery);

    if (!teacher) {
      return res.status(404).json({
        success: false,
        message: "Active teacher not found.",
      });
    }

    // 3. Class already has a teacher?
    if (classData.teacherId) {
      return res.status(409).json({
        success: false,
        message: "This class already has a teacher.",
      });
    }

    // Cleanup: old deactivated classes must not hold this teacher
    await Class.updateMany(
      { teacherId: teacher._id, schoolId: req.user.schoolId, isActive: false },
      { $set: { teacherId: null } },
    );

    // 4. Teacher already assigned to another class?
    const existingAssignment = await Class.findOne({
      teacherId: teacher._id,
      schoolId: req.user.schoolId,
    });

    if (existingAssignment) {
      return res.status(409).json({
        success: false,
        message: `Teacher is already assigned to ${existingAssignment.name} - Section ${existingAssignment.section}.`,
      });
    }

    // 5. Assign (atomic: only if class still has no teacher)
    const updatedClass = await Class.findOneAndUpdate(
      {
        _id: classData._id,
        schoolId: req.user.schoolId,
        isActive: true,
        teacherId: null,
      },
      { $set: { teacherId: teacher._id } },
      { new: true },
    ).populate("teacherId", "name email");

    if (!updatedClass) {
      return res.status(409).json({
        success: false,
        message: "This class already has a teacher.",
      });
    }

    // Keep User.classId in sync
    await User.updateOne(
      { _id: teacher._id },
      { $set: { classId: classData._id } },
    );

    return res.status(200).json({
      success: true,
      message: "Teacher assigned successfully.",
      class: updatedClass,
    });
  } catch (error) {
    console.error("ASSIGN TEACHER ERROR:", error);

    // Unique index {schoolId, teacherId} violation
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This teacher is already assigned to another class.",
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// REMOVE TEACHER FROM CLASS
const removeTeacher = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid class ID.",
      });
    }

    const classData = await Class.findOne({
      _id: id,
      schoolId: req.user.schoolId,
    });

    if (!classData) {
      return res.status(404).json({
        success: false,
        message: "Class not found.",
      });
    }

    if (!classData.teacherId) {
      return res.status(400).json({
        success: false,
        message: "No teacher is assigned to this class.",
      });
    }

    const oldTeacherId = classData.teacherId;

    classData.teacherId = null;
    await classData.save();

    // Keep User.classId in sync
    await User.updateOne({ _id: oldTeacherId }, { $set: { classId: null } });

    return res.status(200).json({
      success: true,
      message: "Teacher removed from class successfully.",
      class: classData,
    });
  } catch (error) {
    console.error("REMOVE TEACHER ERROR:", error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// DEACTIVATE CLASS
const deactivateClass = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid class ID.",
      });
    }

    const classData = await Class.findOne({
      _id: id,
      schoolId: req.user.schoolId,
    });

    if (!classData) {
      return res.status(404).json({
        success: false,
        message: "Class not found.",
      });
    }

    const oldTeacherId = classData.teacherId;

    classData.isActive = false;
    classData.teacherId = null; // free the teacher
    await classData.save();

    if (oldTeacherId) {
      await User.updateOne({ _id: oldTeacherId }, { $set: { classId: null } });
    }

    return res.status(200).json({
      success: true,
      message: "Class deactivated successfully.",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

module.exports = {
  createClass,
  getClasses,
  assignTeacher,
  removeTeacher,
  deactivateClass,
};