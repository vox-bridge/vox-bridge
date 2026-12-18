const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      maxlength: 80,
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: [true, "Password is required"],
      minlength: 6,
      select: false,
    },
    knownLanguage: {
      type: String,
      default: "English",
    },
    targetLanguage: {
      type: String,
      default: "German (Deutsch)",
    },
    targetLevel: { type: String, enum: ["A1", "A2", "B1", "B2", "C1", "C2"], default: "B1" },
    allowHigherLevel: { type: Boolean, default: false },
    allowLowerLevel: { type: Boolean, default: false },
    timezone: {
      type: String,
      default: "Europe/Berlin (CET)",
    },
    privacyAcceptedAt: { type: Date, default: null },
    whisperEnabled: {
      type: Boolean,
      default: true,
    },
    autoRecapEnabled: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.models.User || mongoose.model("User", userSchema);
