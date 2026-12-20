const mongoose = require("mongoose");

const schoolEventSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },

    description: {
      type: String,
      default: "",
    },

    startDate: {
      type: Date,
      required: true,
    },

    endDate: {
      type: Date,
      required: true,
    },

    type: {
      type: String,
      enum: ["holiday", "event", "exam", "other"],
      default: "event",
    },

    // Students ki chutti (attendance block)
    studentsOff: {
      type: Boolean,
      default: false,
    },

    // Teachers ki chutti (attendance block)
    teachersOff: {
      type: Boolean,
      default: false,
    },

    // LEGACY: purane events ke liye (true = students + teachers dono off).
    // Naye events mein yeh automatically studentsOff && teachersOff set hota hai.
    isSchoolOff: {
      type: Boolean,
      default: false,
    },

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

schoolEventSchema.index({
  schoolId: 1,
  startDate: 1,
  endDate: 1,
});

module.exports = mongoose.model("SchoolEvent", schoolEventSchema);