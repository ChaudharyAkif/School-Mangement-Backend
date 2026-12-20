const User = require("../models/User");
const Class = require("../models/Class");

// REUSABLE TEACHER FILTER
const getTeacherFilter = (req, teacherId = null) => {
  const filter = {
    schoolId: req.user.schoolId,
    role: "teacher",
  };

  if (teacherId) filter._id = teacherId;

  return filter;
};
// CREATE TEACHER
const createTeacher = async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name?.trim() || !email?.trim() || !password) {
      return res.status(400).json({
        success: false,
        message: "All fields are required.",
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters.",
      });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const existingUser = await User.findOne({ email: normalizedEmail });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email already exists.",
      });
    }

    let principalId = null;

    if (req.user.role === "principal") {
      principalId = req.user.id;

      const teacherCount = await User.countDocuments({
        principalId,
        schoolId: req.user.schoolId,
        role: "teacher",
      });

      if (teacherCount >= 20) {
        return res.status(400).json({
          success: false,
          message: "Maximum 20 teachers allowed per principal.",
        });
      }
    }

    const teacher = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
      role: "teacher",
      schoolId: req.user.schoolId,
      principalId,
      createdBy: req.user.id,
      isActive: true,
    });

    return res.status(201).json({
      success: true,
      message: "Teacher created successfully.",
      teacher: {
        _id: teacher._id,
        name: teacher.name,
        email: teacher.email,
        role: teacher.role,
        isActive: teacher.isActive,
        principalId: teacher.principalId,
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Email already exists.",
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// GET ALL TEACHERS (active + inactive; frontend filters by isActive)
const getAllTeachers = async (req, res) => {
  try {
    const teachers = await User.find(getTeacherFilter(req))
      .select("-password")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: teachers.length,
      teachers,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// UPDATE TEACHER
const updateTeacher = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email } = req.body;

    const teacher = await User.findOne(getTeacherFilter(req, id));

    if (!teacher) {
      return res.status(404).json({
        success: false,
        message: "Teacher not found.",
      });
    }

    if (name !== undefined) {
      if (!name.trim()) {
        return res.status(400).json({
          success: false,
          message: "Name cannot be empty.",
        });
      }

      teacher.name = name.trim();
    }

    if (email !== undefined) {
      if (!email.trim()) {
        return res.status(400).json({
          success: false,
          message: "Email cannot be empty.",
        });
      }

      const normalizedEmail = email.toLowerCase().trim();

      const existingUser = await User.findOne({
        email: normalizedEmail,
        _id: { $ne: teacher._id },
      });

      if (existingUser) {
        return res.status(409).json({
          success: false,
          message: "Email already exists.",
        });
      }

      teacher.email = normalizedEmail;
    }

    await teacher.save();

    return res.status(200).json({
      success: true,
      message: "Teacher updated successfully.",
      teacher: {
        _id: teacher._id,
        name: teacher.name,
        email: teacher.email,
        isActive: teacher.isActive,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// DELETE TEACHER
const deleteTeacher = async (req, res) => {
  try {
    const teacher = await User.findOne(getTeacherFilter(req, req.params.id));

    if (!teacher) {
      return res.status(404).json({
        success: false,
        message: "Teacher not found.",
      });
    }

    // Free the class
    await Class.updateMany(
      { teacherId: teacher._id, schoolId: req.user.schoolId },
      { $set: { teacherId: null } },
    );

    await User.deleteOne({ _id: teacher._id });

    return res.status(200).json({
      success: true,
      message: "Teacher deleted successfully.",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// ACTIVATE TEACHER
const activateTeacher = async (req, res) => {
  try {
    const teacher = await User.findOne(getTeacherFilter(req, req.params.id));

    if (!teacher) {
      return res.status(404).json({
        success: false,
        message: "Teacher not found.",
      });
    }

    teacher.isActive = true;
    await teacher.save();

    return res.status(200).json({
      success: true,
      message: "Teacher activated successfully.",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// DEACTIVATE TEACHER
const deactivateTeacher = async (req, res) => {
  try {
    const teacher = await User.findOne(getTeacherFilter(req, req.params.id));

    if (!teacher) {
      return res.status(404).json({
        success: false,
        message: "Teacher not found.",
      });
    }

    teacher.isActive = false;
    teacher.classId = null;
    await teacher.save();

    // Free the class so another teacher can be assigned
    await Class.updateMany(
      { teacherId: teacher._id, schoolId: req.user.schoolId },
      { $set: { teacherId: null } },
    );

    return res.status(200).json({
      success: true,
      message: "Teacher deactivated successfully.",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// CHANGE TEACHER PASSWORD
const changeTeacherPassword = async (req, res) => {
  try {
    const { password } = req.body;

    if (!password || password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters.",
      });
    }

    const teacher = await User.findOne(getTeacherFilter(req, req.params.id));

    if (!teacher) {
      return res.status(404).json({
        success: false,
        message: "Teacher not found.",
      });
    }

    // Plain password: User model pre-save hook hashes it
    teacher.password = password;
    await teacher.save();

    return res.status(200).json({
      success: true,
      message: "Teacher password changed successfully.",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

module.exports = {
  createTeacher,
  getAllTeachers,
  updateTeacher,
  deleteTeacher,
  activateTeacher,
  deactivateTeacher,
  changeTeacherPassword,
};