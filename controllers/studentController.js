
const Student = require("../models/Student");
const Class = require("../models/Class");

// HELPER: CHECK CLASS ACCESS
const getClassFilter = (req, classId) => {
  const filter = {
    _id: classId,
    schoolId: req.user.schoolId,
    isActive: true,
  };

  // Teacher can access only their assigned classes
  if (req.user.role?.toLowerCase() === "teacher") {
    filter.teacherId = req.user.id;
  }

  return filter;
};

// ADD STUDENT
const addStudent = async (req, res) => {
  try {
    const { name, rollNumber, fatherName, phone } = req.body;
    let { classId } = req.body;

    if (!name || !rollNumber || !fatherName) {
      return res.status(400).json({
        success: false,
        message: "Name, roll number and father name are required.",
      });
    }

    const isTeacher = req.user.role?.toLowerCase() === "teacher";

    // Teacher: apni assigned class auto-select
    if (isTeacher && !classId) {
      const assigned = await Class.find({
        schoolId: req.user.schoolId,
        teacherId: req.user.id,
        isActive: true,
      });

      if (assigned.length === 0) {
        return res.status(403).json({
          success: false,
          message: "No class is assigned to you.",
        });
      }

      if (assigned.length > 1) {
        return res.status(400).json({
          success: false,
          message: "You have multiple classes. Please select a class.",
        });
      }

      classId = assigned[0]._id;
    }

    if (!classId) {
      return res.status(400).json({
        success: false,
        message: "Class is required.",
      });
    }

    const classData = await Class.findOne(getClassFilter(req, classId));

    if (!classData) {
      return res.status(403).json({
        success: false,
        message: "You cannot add students to this class.",
      });
    }

    const student = await Student.create({
      name,
      rollNumber,
      fatherName,
      phone: phone || "",
      classId: classData._id,
      schoolId: req.user.schoolId,
      createdBy: req.user.id,
    });

    const populatedStudent = await Student.findById(student._id)
      .populate("classId", "name section");

    return res.status(201).json({
      success: true,
      message: "Student added successfully.",
      student: populatedStudent,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Roll number already exists.",
      });
    }
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET STUDENTS
const getStudents = async (req, res) => {
  try {
    const filter = {
      schoolId: req.user.schoolId,
      isActive: true,
    };

    if (req.user.role?.toLowerCase() === "teacher") {
      const assignedClasses = await Class.find({
        schoolId: req.user.schoolId,
        teacherId: req.user.id,
        isActive: true,
      }).select("_id");

      filter.classId = {
        $in: assignedClasses.map((c) => c._id),
      };
    }

    if (req.query.classId) {
      if (req.user.role?.toLowerCase() === "teacher") {
        const allowedClass = await Class.findOne(
          getClassFilter(req, req.query.classId)
        );

        if (!allowedClass) {
          return res.status(403).json({
            success: false,
            message: "You cannot access this class.",
          });
        }
      }

      filter.classId = req.query.classId;
    }

    const students = await Student.find(filter)
      .populate("classId", "name section")
      .sort({ name: 1 });

    return res.status(200).json({
      success: true,
      total: students.length,
      students,
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// UPDATE STUDENT
const updateStudent = async (req, res) => {
  try {
    const student = await Student.findOne({
      _id: req.params.id,
      schoolId: req.user.schoolId,
      isActive: true,
    });

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found.",
      });
    }

    // CHECK CURRENT CLASS ACCESS
    const currentClass = await Class.findOne(
      getClassFilter(req, student.classId)
    );

    if (!currentClass) {
      return res.status(403).json({
        success: false,
        message: "You cannot edit this student.",
      });
    }

    const {
      name,
      fatherName,
      phone,
      rollNumber,
      classId,
    } = req.body;

    // CHANGE CLASS IF PROVIDED
    if (classId && classId !== student.classId.toString()) {
      const newClass = await Class.findOne(
        getClassFilter(req, classId)
      );

      if (!newClass) {
        return res.status(403).json({
          success: false,
          message: "You cannot move student to this class.",
        });
      }

      student.classId = newClass._id;
    }

    if (name !== undefined) student.name = name;
    if (fatherName !== undefined) student.fatherName = fatherName;
    if (phone !== undefined) student.phone = phone;
    if (rollNumber !== undefined) student.rollNumber = rollNumber;

    await student.save();

    const updatedStudent = await Student.findById(student._id)
      .populate("classId", "name section");

    return res.status(200).json({
      success: true,
      message: "Student updated successfully.",
      student: updatedStudent,
    });

  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Roll number already exists.",
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

module.exports = {
  addStudent,
  getStudents,
  updateStudent,
};
