const mongoose = require("mongoose");
const Subject = require("../models/Subject");
const ExamSubject = require("../models/ExamSubject");

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

// CREATE SUBJECT
const createSubject = async (req, res) => {
  try {
    const { name, code } = req.body;

    if (typeof name !== "string" || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Subject name is required.",
      });
    }

    const subject = await Subject.create({
      name: name.trim(),
      code: typeof code === "string" ? code.trim() : "",
      schoolId: req.user.schoolId,
      createdBy: req.user.id,
    });

    return res.status(201).json({
      success: true,
      message: "Subject created successfully.",
      subject,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This subject already exists.",
      });
    }

    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET SUBJECTS
const getSubjects = async (req, res) => {
  try {
    const filter = { schoolId: req.user.schoolId };

    // Teachers only need active subjects
    if (req.user.role === "teacher") filter.isActive = true;

    const subjects = await Subject.find(filter)
      .sort({ name: 1 })
      .collation({ locale: "en", strength: 2 });

    return res.status(200).json({
      success: true,
      total: subjects.length,
      subjects,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// UPDATE SUBJECT
const updateSubject = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid subject ID.",
      });
    }

    const subject = await Subject.findOne({
      _id: id,
      schoolId: req.user.schoolId,
    });

    if (!subject) {
      return res.status(404).json({
        success: false,
        message: "Subject not found.",
      });
    }

    const { name, code, isActive } = req.body;

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({
          success: false,
          message: "Subject name cannot be empty.",
        });
      }
      subject.name = name.trim();
    }

    if (code !== undefined) {
      subject.code = typeof code === "string" ? code.trim() : "";
    }

    if (isActive !== undefined) {
      if (typeof isActive !== "boolean") {
        return res.status(400).json({
          success: false,
          message: "isActive must be true or false.",
        });
      }
      subject.isActive = isActive;
    }

    await subject.save();

    return res.status(200).json({
      success: true,
      message: "Subject updated successfully.",
      subject,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This subject already exists.",
      });
    }

    return res.status(500).json({ success: false, message: error.message });
  }
};

// DELETE SUBJECT (only if not used in any exam)
const deleteSubject = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid subject ID.",
      });
    }

    const subject = await Subject.findOne({
      _id: id,
      schoolId: req.user.schoolId,
    });

    if (!subject) {
      return res.status(404).json({
        success: false,
        message: "Subject not found.",
      });
    }

    const used = await ExamSubject.exists({ subjectId: subject._id });

    if (used) {
      return res.status(409).json({
        success: false,
        message:
          "This subject is used in exams. Deactivate it instead of deleting.",
      });
    }

    await Subject.deleteOne({ _id: subject._id });

    return res.status(200).json({
      success: true,
      message: "Subject deleted successfully.",
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  createSubject,
  getSubjects,
  updateSubject,
  deleteSubject,
};