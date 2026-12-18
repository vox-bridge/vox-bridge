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
    levelSummary: { type: String, default: "" },
    round1Topic: { type: String, default: "" },
    round2Topic: { type: String, default: "" },
    timeline: {
      warmupStartAt: Date,
      round1StartAt: Date,
      round2StartAt: Date,
      goodbyeStartAt: Date,
      endAt: Date,
      phaseDurationSeconds: { type: Number, default: 900 },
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
    durationSeconds: {
      type: Number,
      default: 0,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    recapSummary: {
      type: String,
      default: "",
    },
    aiCues: [
      {
        category: String,
        original: String,
        improved: String,
        notes: String,
        user: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          default: null,
        },
        createdAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    transcript: [
      {
        speaker: String,
        user: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          default: null,
        },
        text: String,
        createdAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
  },
  { timestamps: true }
);

module.exports =
  mongoose.models.Session || mongoose.model("Session", sessionSchema);
