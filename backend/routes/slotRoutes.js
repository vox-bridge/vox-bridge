const express = require("express");
const crypto = require("crypto");
const Slot = require("../models/slot");
const Session = require("../models/session");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

function parseSlotToUtc(slotLabel, timezoneStr) {
  const startPart = (slotLabel || "15:00").split("-")[0].trim();
  const [hourStr, minStr] = startPart.split(":");
  const hour = parseInt(hourStr, 10) || 15;
  const minute = parseInt(minStr, 10) || 0;

  let offsetHours = 1; // Europe/Berlin (CET)
  if (timezoneStr?.includes("New_York") || timezoneStr?.includes("EST")) offsetHours = -5;
  if (timezoneStr?.includes("Tokyo") || timezoneStr?.includes("JST")) offsetHours = 9;

  const now = new Date();
  const utcDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour - offsetHours, minute, 0, 0)
  );

  if (utcDate <= now) {
    utcDate.setUTCDate(utcDate.getUTCDate() + 1);
  }
  return utcDate;
}

function baseLangRegex(lang) {
  const base = String(lang || "").split("(")[0].trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("^" + base, "i");
}

// POST /api/slots
router.post("/", protect, async (req, res) => {
  try {
    const { mode, knownLanguage, targetLanguage, timezone, slot } = req.body;

    if (!mode || !targetLanguage || !slot) {
      return res.status(400).json({ message: "Mode, target language, and time slot are required." });
    }
    if (!["exchange", "peer"].includes(mode)) {
      return res.status(400).json({ message: "Invalid session mode." });
    }

    const cleanKnown = String(knownLanguage || "English").trim();
    const cleanTarget = String(targetLanguage).trim();
    const cleanTz = String(timezone || "Europe/Berlin (CET)").trim();
    const cleanSlot = String(slot).trim();
    const utcStart = parseSlotToUtc(cleanSlot, cleanTz);

    // Check active bookings and auto-release any stale matched slots from completed calls
    const activeOwnSlots = await Slot.find({
      user: req.user._id,
      utcStart,
      status: { $in: ["open", "matched"] },
    });

    for (const existingOwn of activeOwnSlots) {
      if (existingOwn.status === "open") {
        return res.status(409).json({
          message: "You already have an active booking for this time slot.",
        });
      }

      const activeSession = existingOwn.sessionId
        ? await Session.findOne({
            _id: existingOwn.sessionId,
            status: { $in: ["scheduled", "active"] },
          })
        : await Session.findOne({
            participants: req.user._id,
            utcStart,
            status: { $in: ["scheduled", "active"] },
          });

      if (activeSession) {
        return res.status(409).json({
          message: "You already have an active booking for this time slot.",
        });
      }

      // Linked session already ended or was removed — free the slot automatically
      await Slot.updateOne(
        { _id: existingOwn._id },
        { $set: { status: "completed" } }
      );
    }

    const matchFilter = {
      user: { $ne: req.user._id },
      mode,
      utcStart,
      status: "open",
    };

    if (mode === "exchange") {
      matchFilter.knownLanguage = baseLangRegex(cleanTarget);
      matchFilter.targetLanguage = baseLangRegex(cleanKnown);
    } else {
      matchFilter.targetLanguage = baseLangRegex(cleanTarget);
    }

    const partnerSlot = await Slot.findOne(matchFilter).populate("user", "name timezone");

    // 1. If a partner is found, create the Session first
    let session = null;
    if (partnerSlot) {
      const roomCode = "VB-" + crypto.randomBytes(3).toString("hex").toUpperCase();
      session = await Session.create({
        roomCode,
        mode,
        targetLanguage: cleanTarget,
        utcStart,
        slotLabel: cleanSlot,
        participants: [partnerSlot.user._id, req.user._id],
        status: "scheduled",
      });
    }

    // 2. Create the current user's slot (roll back the session if creation fails)
    let newSlot;
    try {
      newSlot = await Slot.create({
        user: req.user._id,
        mode,
        knownLanguage: cleanKnown,
        targetLanguage: cleanTarget,
        timezone: cleanTz,
        slotLabel: cleanSlot,
        utcStart,
        status: session ? "matched" : "open",
        sessionId: session ? session._id : null,
      });
    } catch (slotErr) {
      if (session) {
        await Session.findByIdAndDelete(session._id).catch(() => {});
      }
      throw slotErr;
    }

    // 3. Update partner's slot to matched
    if (partnerSlot && session) {
      partnerSlot.status = "matched";
      partnerSlot.sessionId = session._id;
      await partnerSlot.save();

      return res.status(201).json({
        matched: true,
        slot: newSlot,
        session,
        partner: {
          name: partnerSlot.user.name,
          timezone: partnerSlot.user.timezone,
        },
      });
    }

    return res.status(201).json({
      matched: false,
      slot: newSlot,
      message: "Slot saved! Waiting for a matching partner.",
    });
  } catch (error) {
    console.error("Slot booking error:", error);
    if (error.code === 11000) {
      return res.status(409).json({ message: "You already booked this time slot." });
    }
    res.status(500).json({ message: error.message || "Server error while booking slot." });
  }
});

// GET /api/slots/my
router.get("/my", protect, async (req, res) => {
  try {
    const slots = await Slot.find({ user: req.user._id, status: "open" }).sort({ utcStart: 1 });
    res.json({ slots });
  } catch (error) {
    res.status(500).json({ message: "Failed to load open slots." });
  }
});

// DELETE /api/slots/:id
router.delete("/:id", protect, async (req, res) => {
  try {
    const slot = await Slot.findOneAndDelete({
      _id: req.params.id,
      user: req.user._id,
      status: "open",
    });
    if (!slot) {
      return res.status(404).json({ message: "Open slot not found." });
    }
    res.json({ message: "Slot cancelled." });
  } catch (error) {
    res.status(500).json({ message: "Failed to cancel slot." });
  }
});

module.exports = router;