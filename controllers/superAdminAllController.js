// controllers/superAdminAllController.js
const mongoose = require("mongoose");
const School = require("../models/School");
const User = require("../models/User");
const Student = require("../models/Student");
const Class = require("../models/Class");

// Har school ke hisaab se count nikalta hai: { schoolId: total }
const countBySchool = async (Model, match = {}) => {
  const rows = await Model.aggregate([
    { $match: { schoolId: { $ne: null }, ...match } },
    { $group: { _id: "$schoolId", total: { $sum: 1 } } },
  ]);

  const map = {};
  rows.forEach((r) => {
    map[String(r._id)] = r.total;
  });
  return map;
};

// GET /api/superadmin/schools-overview
exports.getAllSchoolsOverview = async (req, res) => {
  try {
    const [schools, teacherMap, studentMap, classMap] = await Promise.all([
      School.find().sort({ createdAt: -1 }).lean(),
      countBySchool(User, { role: "teacher", isActive: true }),
      countBySchool(Student, { isActive: true }),
      countBySchool(Class, { isActive: true }),
    ]);

    const data = schools.map((s) => ({
      schoolId: s._id,
      name: s.name,
      status: s.status,
      totalTeachers: teacherMap[String(s._id)] || 0,
      totalStudents: studentMap[String(s._id)] || 0,
      totalClasses: classMap[String(s._id)] || 0,
    }));

    res.status(200).json({
      success: true,
      totalSchools: data.length,
      schools: data,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/superadmin/schools/:schoolId/details
exports.getSchoolDetails = async (req, res) => {
  try {
    const { schoolId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(schoolId)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid school id" });
    }

    const school = await School.findById(schoolId).lean();
    if (!school) {
      return res
        .status(404)
        .json({ success: false, message: "School not found" });
    }

    const [classes, totalTeachers, totalStudents] = await Promise.all([
      Class.find({ schoolId, isActive: true })
        .sort({ name: 1, section: 1 })
        .lean(),
      User.countDocuments({ schoolId, role: "teacher", isActive: true }),
      Student.countDocuments({ schoolId, isActive: true }),
    ]);

    res.status(200).json({
      success: true,
      school,
      totalTeachers,
      totalStudents,
      totalClasses: classes.length,
      classes,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};