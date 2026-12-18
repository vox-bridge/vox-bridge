const express = require("express");
const crypto = require("crypto");
const Slot = require("../models/slot");
const Session = require("../models/session");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();
const LEVEL_RANK = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6 };
function acceptsPartnerLevel(myRank, allowHigher, allowLower, partnerRank) {
  return partnerRank === myRank || (partnerRank > myRank && allowHigher) || (partnerRank < myRank && allowLower);
}
function areLevelsMutuallyCompatible(a, b) {
  return acceptsPartnerLevel(a.levelRank, a.allowHigherLevel, a.allowLowerLevel, b.levelRank) && acceptsPartnerLevel(b.levelRank, b.allowHigherLevel, b.allowLowerLevel, a.levelRank);
}
function generateSessionTopics(language, level) {
  return [`Share a recent experience in ${language} (${level})`, `Discuss a goal you have for the next year in ${language} (${level})`];
}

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
    const { mode, knownLanguage, targetLanguage, timezone, slot, slotStartAt } = req.body;
    const targetLevel = req.body.targetLevel || req.user.targetLevel || "B1";
    const levelRank = LEVEL_RANK[targetLevel];
    const allowHigherLevel = typeof req.body.allowHigherLevel === "boolean" ? req.body.allowHigherLevel : req.user.allowHigherLevel === true;
    const allowLowerLevel = typeof req.body.allowLowerLevel === "boolean" ? req.body.allowLowerLevel : req.user.allowLowerLevel === true;
    if (!levelRank) return res.status(400).json({ message: "Choose a valid CEFR level." });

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
    const utcStart = slotStartAt ? new Date(slotStartAt) : parseSlotToUtc(cleanSlot, cleanTz);
    if (!Number.isFinite(utcStart.getTime()) || utcStart.getTime() < Date.now() + 15 * 60 * 1000 || utcStart.getUTCMinutes() % 30 !== 0 || utcStart.getUTCSeconds() !== 0) {
      return res.status(400).json({ message: "Choose a 30-minute start at least 15 minutes from now so the warm-up can begin on time." });
    }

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
    const candidates = await Slot.find(matchFilter).populate("user", "name timezone");
    const requesterLevel = { levelRank, allowHigherLevel, allowLowerLevel };
    const compatible = candidates.filter((candidate) => areLevelsMutuallyCompatible(requesterLevel, candidate));
    compatible.sort((a, b) => Math.abs(a.levelRank - levelRank) - Math.abs(b.levelRank - levelRank) || a.createdAt - b.createdAt);
    let partnerSlot = null;
    for (const candidate of compatible) {
      const claimed = await Slot.findOneAndUpdate({ _id: candidate._id, status: "open" }, { $set: { status: "matched" } }, { new: true });
      if (claimed) { partnerSlot = candidate; partnerSlot.status = "matched"; break; }
    }

    // 1. If a partner is found, create the Session first
    let session = null;
    if (partnerSlot) {
      const roomCode = "VB-" + crypto.randomBytes(3).toString("hex").toUpperCase();
      const pairLanguage = mode === "peer" ? cleanTarget : cleanTarget;
      const sharedLevel = Math.min(levelRank, partnerSlot.levelRank);
      const durations = process.env.BYPASS_ROOM_TIME_GATE === "true" && Number(process.env.DEV_PHASE_DURATION_SECONDS) > 0 ? Number(process.env.DEV_PHASE_DURATION_SECONDS) : 900;
      const startAt = new Date(utcStart.getTime() - 15 * 60 * 1000);
      const [round1Topic, round2Topic] = generateSessionTopics(pairLanguage, Object.keys(LEVEL_RANK).find((key) => LEVEL_RANK[key] === sharedLevel));
      session = await Session.create({
        roomCode,
        mode,
        targetLanguage: cleanTarget,
        levelSummary: `${partnerSlot.levelRank === levelRank ? targetLevel : Object.keys(LEVEL_RANK).find((key) => LEVEL_RANK[key] === partnerSlot.levelRank)} ↔ ${targetLevel}${partnerSlot.levelRank === levelRank ? "" : " (Stretch)"}`,
        round1Topic,
        round2Topic,
        timeline: { warmupStartAt: startAt, round1StartAt: utcStart, round2StartAt: new Date(utcStart.getTime() + durations * 1000), goodbyeStartAt: new Date(utcStart.getTime() + durations * 2000), endAt: new Date(utcStart.getTime() + durations * 2000 + 5 * 60 * 1000), phaseDurationSeconds: durations },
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
        targetLevel, levelRank, allowHigherLevel, allowLowerLevel,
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
      await Slot.updateOne({ _id: partnerSlot._id, status: "matched" }, { $set: { sessionId: session._id } });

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
