const mongoose = require("mongoose");

const examSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },

    type: {
      type: String,
      enum: ["monthly", "midterm", "final", "other"],
      default: "monthly",
    },

    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },

    // Minimum percentage needed to pass a subject (default 33%)
    passPercentage: { type: Number, default: 33, min: 1, max: 100 },

    // Inactive exam = marks entry closed
    isActive: { type: Boolean, default: true },

    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "School",
      required: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true }
);

examSchema.index(
  { schoolId: 1, name: 1 },
  { unique: true, collation: { locale: "en", strength: 2 } }
);

module.exports = mongoose.model("Exam", examSchema);