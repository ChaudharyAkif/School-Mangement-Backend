const mongoose = require("mongoose");

const classSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    section: {
      type: String,
      default: "A",
      trim: true,
    },

    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "School",
      required: true,
    },

    // One class = One teacher
    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true },
);

// One teacher can be assigned to only ONE class in a school
classSchema.index(
  { schoolId: 1, teacherId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      teacherId: { $type: "objectId" },
    },
  },
);

// Same class name + section cannot exist twice (active classes only)
classSchema.index(
  { schoolId: 1, name: 1, section: 1 },
  {
    unique: true,
    partialFilterExpression: { isActive: true },
  },
);

module.exports = mongoose.model("Class", classSchema);