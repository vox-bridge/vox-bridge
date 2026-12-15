const mongoose = require("mongoose");

const sessionSchema = new mongoose.Schema(
  {
    roomCode: {
      type: String,
      required: true,
      unique: true,
    },
    mode: {
      type: String,
      enum: ["exchange", "peer"],
      required: true,
    },
    targetLanguage: {
      type: String,
      required: true,
    },
    utcStart: {
      type: Date,
      required: true,
    },
    slotLabel: {
      type: String,
      required: true,
    },
    participants: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },
    ],
    status: {
      type: String,
      enum: ["scheduled", "active", "completed"],
      default: "scheduled",
    },
    aiCues: [
      {
        category: String,
        original: String,
        improved: String,
        notes: String,
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.models.Session || mongoose.model("Session", sessionSchema);