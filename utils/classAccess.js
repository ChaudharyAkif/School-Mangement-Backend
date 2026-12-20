const mongoose = require("mongoose");
const Class = require("../models/Class");

const getUserId = (req) => req.user?._id || req.user?.id;
const getUserRole = (req) => String(req.user?.role || "").toLowerCase();

// School admin / principal: any active class of the school
// Teacher: only the class assigned to him
const getAllowedClass = async (req, classId) => {
  if (!mongoose.Types.ObjectId.isValid(classId)) return null;

  const filter = {
    _id: classId,
    schoolId: req.user.schoolId?._id || req.user.schoolId,
    isActive: true,
  };

  if (getUserRole(req) === "teacher") {
    const userId = getUserId(req);
    if (!userId) return null; // never match classes with no teacher
    filter.teacherId = userId;
  }

  return Class.findOne(filter);
};

module.exports = { getAllowedClass, getUserId, getUserRole };