const express = require("express");
const Session = require("../models/session");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

// GET /api/sessions/upcoming — Fetch all matched sessions for the logged-in user
router.get("/upcoming", protect, async (req, res) => {
  try {
    const sessions = await Session.find({
      participants: req.user._id,
      status: { $in: ["scheduled", "active"] },
    })
      .populate("participants", "name timezone")
      .sort({ utcStart: 1 });

    const formatted = sessions.map((s) => {
      const partner = s.participants.find((p) => String(p._id) !== String(req.user._id));
      return {
        id: s._id,
        roomCode: s.roomCode,
        mode: s.mode === "peer" ? "Same-Language Duo" : "Tandem Exchange",
        targetLanguage: s.targetLanguage,
        slotLabel: s.slotLabel,
        utcStart: s.utcStart,
        partnerName: partner ? partner.name : "Matched Partner",
        partnerTimezone: partner ? partner.timezone : "UTC",
      };
    });

    res.json({ sessions: formatted });
  } catch (error) {
    res.status(500).json({ message: "Failed to load upcoming sessions." });
  }
});

// GET /api/sessions/:id/authorize — Verify the user is 1 of the 2 participants in this room
router.get("/:id/authorize", protect, async (req, res) => {
  try {
    const session = await Session.findById(req.params.id).populate("participants", "name timezone");
    if (!session) {
      return res.status(404).json({ message: "Room session not found." });
    }

    const isParticipant = session.participants.some(
      (p) => String(p._id) === String(req.user._id)
    );
    if (!isParticipant) {
      return res.status(403).json({ message: "Access denied: You are not assigned to this room." });
    }

    res.json({ authorized: true, session });
  } catch (error) {
    res.status(400).json({ message: "Invalid room ID." });
  }
});

module.exports = router;