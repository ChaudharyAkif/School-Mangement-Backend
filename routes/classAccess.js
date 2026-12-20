const mongoose = require("mongoose");
const Class = require("../models/Class");

// School admin / principal: any active class of the school
// Teacher: only the class assigned to him
const getAllowedClass = async (req, classId) => {
  if (!mongoose.Types.ObjectId.isValid(classId)) return null;

  return Class.findOne({
    _id: classId,
    schoolId: req.user.schoolId,
    isActive: true,
    ...(req.user.role === "teacher" ? { teacherId: req.user.id } : {}),
  });
};

module.exports = { getAllowedClass };