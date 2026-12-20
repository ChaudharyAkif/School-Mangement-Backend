const mongoose = require("mongoose");

// One student's marks in one subject of one exam.
// Totals / percentage / pass-fail are NOT stored: they are calculated live.
const markSchema = new mongoose.Schema(
  {
    examId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Exam",
      required: true,
    },
    classId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Class",
      required: true,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },
    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Subject",
      required: true,
    },
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "School",
      required: true,
    },
    marksObtained: { type: Number, default: null, min: 0 },
    isAbsent: { type: Boolean, default: false },
    enteredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true }
);

markSchema.index(
  { examId: 1, studentId: 1, subjectId: 1 },
  { unique: true }
);
markSchema.index({ examId: 1, classId: 1 });

module.exports = mongoose.model("Mark", markSchema);