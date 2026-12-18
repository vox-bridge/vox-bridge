const express = require("express");
const User = require("../models/user");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

function formatUserProfile(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    knownLanguage: user.knownLanguage || "English",
    targetLanguage: user.targetLanguage || "German (Deutsch)",
    timezone: user.timezone || "Europe/Berlin (CET)",
    whisperEnabled: user.whisperEnabled !== false,
    autoRecapEnabled: user.autoRecapEnabled !== false,
    targetLevel: user.targetLevel || "B1",
    allowHigherLevel: user.allowHigherLevel === true,
    allowLowerLevel: user.allowLowerLevel === true,
  };
}

// GET /api/profile — Load fresh user profile & AI preferences
router.get("/", protect, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select(
      "name email knownLanguage targetLanguage timezone whisperEnabled autoRecapEnabled targetLevel allowHigherLevel allowLowerLevel"
    );
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }
    res.json({ user: formatUserProfile(user) });
  } catch (error) {
    console.error("Load profile error:", error);
    res.status(500).json({ message: "Failed to load profile settings." });
  }
});

// PATCH /api/profile — Persist name, languages, timezone, and AI toggles
router.patch("/", protect, async (req, res) => {
  try {
    const updates = {};
    const {
      name,
      knownLanguage,
      targetLanguage,
      timezone,
      whisperEnabled,
      autoRecapEnabled,
      targetLevel,
      allowHigherLevel,
      allowLowerLevel,
    } = req.body || {};

    if (typeof name === "string") {
      const cleanName = name.trim();
      if (!cleanName || cleanName.length > 80) {
        return res
          .status(400)
          .json({ message: "Name must be between 1 and 80 characters." });
      }
      updates.name = cleanName;
    }

    if (typeof knownLanguage === "string" && knownLanguage.trim()) {
      updates.knownLanguage = knownLanguage.trim().slice(0, 60);
    }

    if (typeof targetLanguage === "string" && targetLanguage.trim()) {
      updates.targetLanguage = targetLanguage.trim().slice(0, 60);
    }

    if (typeof timezone === "string" && timezone.trim()) {
      updates.timezone = timezone.trim().slice(0, 60);
    }

    if (typeof whisperEnabled === "boolean") {
      updates.whisperEnabled = whisperEnabled;
    }

    if (typeof autoRecapEnabled === "boolean") {
      updates.autoRecapEnabled = autoRecapEnabled;
    }
    if (targetLevel !== undefined) {
      if (!["A1", "A2", "B1", "B2", "C1", "C2"].includes(targetLevel)) return res.status(400).json({ message: "Choose a valid CEFR level." });
      updates.targetLevel = targetLevel;
    }
    if (typeof allowHigherLevel === "boolean") updates.allowHigherLevel = allowHigherLevel;
    if (typeof allowLowerLevel === "boolean") updates.allowLowerLevel = allowLowerLevel;

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: "No valid settings provided." });
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { $set: updates },
      { new: true, runValidators: true }
    ).select(
      "name email knownLanguage targetLanguage timezone whisperEnabled autoRecapEnabled targetLevel allowHigherLevel allowLowerLevel"
    );

    res.json({
      message: "Settings saved.",
      user: formatUserProfile(updatedUser),
    });
  } catch (error) {
    console.error("Update profile error:", error);
    res.status(500).json({ message: "Failed to save profile settings." });
  }
});

module.exports = router;
