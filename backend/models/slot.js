const mongoose = require("mongoose");

const slotSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    mode: {
      type: String,
      enum: ["exchange", "peer"],
      required: true,
    },
    knownLanguage: {
      type: String,
      required: true,
      trim: true,
    },
    targetLanguage: {
      type: String,
      required: true,
      trim: true,
    },
    timezone: {
      type: String,
      default: "Europe/Berlin (CET)",
    },
    slotLabel: {
      type: String,
      required: true,
    },
    utcStart: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ["open", "matched", "completed", "cancelled"],
      default: "open",
    },

    sessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Session",
      default: null,
    },
  },
  { timestamps: true }
);

slotSchema.index(
  { user: 1, utcStart: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ["open", "matched"] } },
  }
);

module.exports = mongoose.models.Slot || mongoose.model("Slot", slotSchema);