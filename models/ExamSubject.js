const mongoose = require("mongoose");

// Which subjects (and total marks) an exam has for a class
const examSubjectSchema = new mongoose.Schema(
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
    totalMarks: { type: Number, required: true, min: 1 },
    order: { type: Number, default: 0 },
  },
  { timestamps: true }
);

examSubjectSchema.index(
  { examId: 1, classId: 1, subjectId: 1 },
  { unique: true }
);

module.exports = mongoose.model("ExamSubject", examSubjectSchema);