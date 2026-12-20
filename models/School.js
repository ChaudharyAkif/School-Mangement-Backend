
const mongoose = require("mongoose");

const schoolSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true
    },
    phone: {
      type: String,
      default: ""
    },
    address: {
      type: String,
      default: ""
    },
    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active"
    },
    studentLimit: {
      type: Number,
      default: 200
    }
  },
  {  versionKey: false,
    timestamps: true
   }
);

schoolSchema.index({ email: 1 }, { unique: true });

module.exports = mongoose.model("School", schoolSchema);
