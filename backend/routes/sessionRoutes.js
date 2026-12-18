const express = require("express");
const mongoose = require("mongoose");
const Session = require("../models/session");
const Slot = require("../models/slot");
const { protect } = require("../middleware/authMiddleware");
const { callFreeLLM } = require("./aiRoutes");

const router = express.Router();

function isParticipant(session, userId) {
  return session.participants.some(
    (p) => String(p._id || p) === String(userId)
  );
}

function formatRecap(session, userId) {
  const partner = session.participants.find(
    (p) => String(p._id || p) !== String(userId)
  );
  // Keep each user's AI whisper cues private to them
      const privateCues = (session.aiCues || []).filter(
    (c) => String(c.user) === String(userId)
  );

  return {
    id: session._id,
    roomCode: session.roomCode,
    mode: session.mode === "peer" ? "Same-Language Duo" : "Tandem Exchange",
    targetLanguage: session.targetLanguage,
    levelSummary: session.levelSummary || "",
    round1Topic: session.round1Topic || "",
    round2Topic: session.round2Topic || "",
    slotLabel: session.slotLabel,
    levelSummary: session.levelSummary || "",
    round1Topic: session.round1Topic || "",
    round2Topic: session.round2Topic || "",
    status: session.status,
    partnerName: partner?.name || "Matched Partner",
    partnerTimezone: partner?.timezone || "UTC",
    durationSeconds: session.durationSeconds || 0,
    endedAt: session.endedAt || session.updatedAt,
    recapSummary: session.recapSummary || "",
    cueCount: privateCues.length,
    aiCues: privateCues,
    transcriptCount: (session.transcript || []).length,
    transcript: session.transcript || [],
  };
}

async function generateRecapSummary(session) {
  const cues = session.aiCues || [];
  const transcript = session.transcript || [];
  if (cues.length === 0 && transcript.length === 0) return "";

  const cueLines = cues
    .slice(-15)
    .map((c) => `- [${c.category}] ${c.improved} (${c.notes || ""})`)
    .join("\n");
  const transcriptLines = transcript
    .slice(-20)
    .map((t) => `${t.speaker}: ${t.text}`)
    .join("\n");

  const result = await callFreeLLM(
    [
      {
        role: "user",
        content: `Write 2 concise, encouraging sentences directly to you using the word you. No introduction or preamble (never say Here's a summary or Summary:). Highlight what you should review next.\n\nCues:\n${cueLines}\n\nTranscript snippet:\n${transcriptLines}`,
      },
    ],
    180
  );

  return result ? result.text.replace(/^\s*(?:(?:here(?:'|’)s\s+(?:a\s+)?summary|summary|recap)\s*[:—-].*?(?:\r?\n|$)\s*)+/i, "").replace(/^\s+/, "").slice(0, 600) : "";
}

// GET /api/sessions/upcoming — Fetch matched upcoming/active sessions
router.get("/upcoming", protect, async (req, res) => {
  try {
    const sessions = await Session.find({
      participants: req.user._id,
      status: { $in: ["scheduled", "active"] },
    })
      .populate("participants", "name timezone")
      .sort({ utcStart: 1 });

    const formatted = sessions.map((s) => {
      const partner = s.participants.find(
        (p) => String(p._id) !== String(req.user._id)
      );
      return {
        id: s._id,
        roomCode: s.roomCode,
        mode: s.mode === "peer" ? "Same-Language Duo" : "Tandem Exchange",
        targetLanguage: s.targetLanguage,
        slotLabel: s.slotLabel,
        levelSummary: s.levelSummary || "",
        round1Topic: s.round1Topic || "",
        round2Topic: s.round2Topic || "",
        timeline: s.timeline,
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

// GET /api/sessions/recaps — Fetch completed sessions & real dashboard stats
router.get("/recaps", protect, async (req, res) => {
  try {
    const sessions = await Session.find({
      participants: req.user._id,
      status: "completed",
    })
      .populate("participants", "name timezone")
      .sort({ endedAt: -1, updatedAt: -1 })
      .limit(25);

    const recaps = sessions.map((s) => formatRecap(s, req.user._id));
    const totalSeconds = recaps.reduce((sum, r) => sum + r.durationSeconds, 0);
    const totalCues = recaps.reduce((sum, r) => sum + r.cueCount, 0);

    res.json({
      recaps,
      stats: {
        totalSessions: recaps.length,
        totalMinutes: Math.round(totalSeconds / 60),
        totalCues,
      },
    });
  } catch (error) {
    console.error("Load recaps error:", error);
    res.status(500).json({ message: "Failed to load session recaps." });
  }
});

// GET /api/sessions/:id/authorize — Verify the user is 1 of the 2 participants
router.get("/:id/authorize", protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid room ID." });
    }

    const session = await Session.findById(req.params.id).populate(
      "participants",
      "name timezone"
    );
    if (!session) {
      return res.status(404).json({ message: "Room session not found." });
    }

    if (!isParticipant(session, req.user._id)) {
      return res.status(403).json({
        message: "Access denied: You are not assigned to this room.",
      });
    }

    const bypassGate = process.env.BYPASS_ROOM_TIME_GATE === "true";
    const opensAt = new Date(new Date(session.utcStart).getTime() - 15 * 60 * 1000);
    if (!bypassGate && session.status !== "active" && Date.now() < opensAt.getTime()) {
      return res.status(403).json({ message: "Your room opens 15 minutes before the scheduled start.", opensAt });
    }
    if (session.status === "scheduled" && Date.now() >= new Date(session.timeline?.warmupStartAt || session.utcStart).getTime()) { session.status = "active"; await session.save(); }
    res.json({ authorized: true, session });
  } catch (error) {
    res.status(400).json({ message: "Invalid room ID." });
  }
});

// GET /api/sessions/:id/recap — Fetch a single session recap for export
router.get("/:id/recap", protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid room ID." });
    }

    const session = await Session.findById(req.params.id).populate(
      "participants",
      "name timezone"
    );
    if (!session) {
      return res.status(404).json({ message: "Session not found." });
    }
    if (!isParticipant(session, req.user._id)) {
      return res.status(403).json({ message: "Access denied." });
    }

    res.json({ recap: formatRecap(session, req.user._id) });
  } catch (error) {
    res.status(500).json({ message: "Failed to load session recap." });
  }
});

router.post("/:id/phase", protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ message: "Invalid room ID." });
    const session = await Session.findById(req.params.id);
    if (!session) return res.status(404).json({ message: "Session not found." });
    if (!isParticipant(session, req.user._id)) return res.status(403).json({ message: "Access denied." });
    const now = Date.now();
    const start = new Date(session.timeline?.warmupStartAt || session.utcStart).getTime();
    const duration = Number(session.timeline?.phaseDurationSeconds || 900) * 1000;
    if (now < start) return res.status(403).json({ message: "The room is not open yet." });
    const round1 = new Date(session.timeline?.round1StartAt || start + duration).getTime();
    const round2 = new Date(session.timeline?.round2StartAt || round1 + duration).getTime();
    const goodbye = new Date(session.timeline?.goodbyeStartAt || round2 + duration).getTime();
    const end = new Date(session.timeline?.endAt || goodbye + 5 * 60 * 1000).getTime();
    const phase = now < round1 ? "warmup" : now < round2 ? "round1" : now < goodbye ? "round2" : now < end ? "goodbye" : "complete";
    if (phase === "complete" && session.status !== "completed") {
      session.status = "completed"; session.endedAt = new Date(); session.durationSeconds = 30 * 60;
      await Slot.updateMany({ user: { $in: session.participants }, utcStart: session.utcStart, status: { $in: ["open", "matched"] } }, { $set: { status: "completed" } });
      if (!session.recapSummary) session.recapSummary = await generateRecapSummary(session);
      await session.save();
    } else if (session.status === "scheduled") { session.status = "active"; await session.save(); }
    const phaseEndsAt = { warmup: round1, round1: round2, round2: goodbye, goodbye: end, complete: end }[phase];
    res.json({ phase, phaseEndsAt: new Date(phaseEndsAt), language: phase === "round2" && session.mode === "exchange" ? "partner" : session.targetLanguage, topic: phase === "round2" ? session.round2Topic : session.round1Topic, sessionStatus: session.status });
  } catch (error) { console.error("Session phase error:", error); res.status(500).json({ message: "Could not load session phase." }); }
});

// POST /api/sessions/:id/transcript — Save a spoken transcript snippet
router.post("/:id/transcript", protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid room ID." });
    }

    const cleanText = String(req.body?.text || "").trim().slice(0, 500);
    if (!cleanText) {
      return res.status(400).json({ message: "Transcript text is required." });
    }

    const session = await Session.findById(req.params.id);
    if (!session) {
      return res.status(404).json({ message: "Session not found." });
    }
    if (!isParticipant(session, req.user._id)) {
      return res.status(403).json({ message: "Access denied." });
    }

    if (session.transcript.length < 300) {
      session.transcript.push({
        speaker: req.user.name || "Speaker",
        user: req.user._id,
        text: cleanText,
        round: Date.now() >= new Date(session.timeline?.round2StartAt || Infinity).getTime() ? 2 : 1,
      });
      await session.save();
    }

    res.status(201).json({ saved: true, count: session.transcript.length });
  } catch (error) {
    console.error("Save transcript error:", error);
    res.status(500).json({ message: "Failed to save transcript snippet." });
  }
});

// POST /api/sessions/:id/complete — Save duration, generate AI summary, mark completed
router.post("/:id/complete", protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid room ID." });
    }

    const session = await Session.findById(req.params.id).populate(
      "participants",
      "name timezone"
    );
    if (!session) {
      return res.status(404).json({ message: "Session not found." });
    }
    if (!isParticipant(session, req.user._id)) {
      return res.status(403).json({ message: "Access denied." });
    }

    const reportedDuration = Math.max(
      0,
      Math.min(14400, Math.round(Number(req.body?.durationSeconds) || 0))
    );
    const plannedDuration = Number(session.timeline?.phaseDurationSeconds || 900) * 3;
    session.durationSeconds = Math.max(session.durationSeconds || 0, Math.min(reportedDuration, plannedDuration));

    if (session.status !== "completed") {
      session.status = "completed";
      session.endedAt = new Date();
    }
    session.durationSeconds = Math.max(session.durationSeconds || 0, Math.min(Number(session.timeline?.phaseDurationSeconds || 900) * 3, Math.floor((Date.now() - new Date(session.timeline?.warmupStartAt || session.utcStart).getTime()) / 1000)));
    // Release both participants' slots so the time window can be booked again
    await Slot.updateMany(
      {
        user: { $in: session.participants.map((p) => p._id || p) },
        utcStart: session.utcStart,
        status: { $in: ["open", "matched"] },
      },
      { $set: { status: "completed" } }
    );

    if (!session.recapSummary) {
      session.recapSummary = await generateRecapSummary(session);
    }

    await session.save();
    res.json({ recap: formatRecap(session, req.user._id) });
  } catch (error) {
    console.error("Complete session error:", error);
    res.status(500).json({ message: "Failed to finalize session recap." });
  }
});

module.exports = router;
