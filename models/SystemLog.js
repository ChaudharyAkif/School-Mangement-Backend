// models/SystemLog.js
// Har masla (error, crash, db problem) yahan save hota hai.
// Same masla bar bar aaye to naya row nahi banta, "count" barhta hai.
// 30 din baad purane rows apne aap delete ho jate hain.
const mongoose = require("mongoose");

const systemLogSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    level: { type: String, enum: ["error", "warning", "info"], required: true },
    type: {
      type: String,
      enum: ["backend", "database", "frontend", "server"],
      required: true,
    },
    source: { type: String, default: "" },
    message: { type: String, required: true },
    count: { type: Number, default: 1 },
    firstSeen: { type: Date, default: Date.now },
    lastSeen: { type: Date, default: Date.now },
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 30 },
  },
  { versionKey: false }
);

systemLogSchema.index({ lastSeen: -1 });

module.exports = mongoose.model("SystemLog", systemLogSchema);