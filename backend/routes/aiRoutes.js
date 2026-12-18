const express = require("express");
const mongoose = require("mongoose");
const Session = require("../models/session");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

const DEFAULT_CF_MODEL = "@cf/meta/llama-3.1-8b-instruct-fp8-fast";
const DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b";

function extractJsonObject(rawText = "") {
  const cleaned = String(rawText)
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}

async function callOpenAICompatible({ url, apiKey, model, messages, maxTokens = 180 }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: maxTokens,
        temperature: 0.4,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status}: ${errBody.slice(0, 180)}`);
    }

    const data = await res.json();
    const text =
      data?.choices?.[0]?.message?.content ||
      data?.result?.response ||
      "";
    if (!text.trim()) {
      throw new Error("Empty model response");
    }
    return text.trim();
  } finally {
    clearTimeout(timeout);
  }
}

// Shared helper: tries Cloudflare Workers AI first, then Groq, then returns null
async function callFreeLLM(messages, maxTokens = 180) {
  const cfAccount = process.env.CLOUDFLARE_ACCOUNT_ID;
  const cfToken = process.env.CLOUDFLARE_API_TOKEN;
  if (cfAccount && cfToken && cfToken !== "your_cloudflare_api_token") {
    try {
      const text = await callOpenAICompatible({
        url: `https://api.cloudflare.com/client/v4/accounts/${cfAccount}/ai/v1/chat/completions`,
        apiKey: cfToken,
        model: process.env.CLOUDFLARE_MODEL || DEFAULT_CF_MODEL,
        messages,
        maxTokens,
      });
      return { text, source: "cloudflare" };
    } catch (err) {
      console.warn("Cloudflare Workers AI failed, trying backup:", err.message);
    }
  }

  const groqKey = process.env.GROQ_API_KEY;
  if (groqKey) {
    try {
      const text = await callOpenAICompatible({
        url: "https://api.groq.com/openai/v1/chat/completions",
        apiKey: groqKey,
        model: process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL,
        messages,
        maxTokens,
      });
      return { text, source: "groq" };
    } catch (err) {
      console.warn("Groq fallback failed:", err.message);
    }
  }

  return null;
}

function buildFallbackCue(utterance, targetLanguage) {
  const lang = String(targetLanguage || "German").toLowerCase();
  if (lang.includes("german")) {
    return {
      category: "Phrase Hint",
      original: utterance || "(3s speaking pause)",
      improved: "Einen Moment bitte — ich überlege kurz, wie ich das sage.",
      notes: "Buys thinking time naturally in German (\"One moment, I'm thinking how to say this\").",
    };
  }
  if (lang.includes("spanish")) {
    return {
      category: "Phrase Hint",
      original: utterance || "(3s speaking pause)",
      improved: "Un momento por favor, estoy buscando la palabra exacta.",
      notes: "Natural filler in Spanish while finding the right word.",
    };
  }
  if (lang.includes("french")) {
    return {
      category: "Phrase Hint",
      original: utterance || "(3s speaking pause)",
      improved: "Un instant s'il vous plaît, je cherche le bon mot.",
      notes: "Natural filler in French while finding the right word.",
    };
  }
  return {
    category: "Conversation Starter",
    original: utterance || "(3s speaking pause)",
    improved: "Let me phrase that another way — could we slow down for a second?",
    notes: "Keeps the conversation flowing smoothly.",
  };
}

// POST /api/ai/whisper — Generates a private hint and saves it to session.aiCues
router.post("/whisper", protect, async (req, res) => {
  try {
    const { sessionId, utterance = "", mode = "pause", targetLanguage = "" } = req.body || {};

    if (!sessionId || !mongoose.Types.ObjectId.isValid(sessionId)) {
      return res.status(400).json({ message: "Valid sessionId is required." });
    }

    const session = await Session.findById(sessionId);
    if (!session) {
      return res.status(404).json({ message: "Session not found." });
    }

    const isParticipant = session.participants.some(
      (p) => String(p) === String(req.user._id)
    );
    if (!isParticipant) {
      return res.status(403).json({ message: "Access denied for this session." });
    }

    const whisperCap = Math.max(1, Number(process.env.MAX_WHISPERS_PER_USER_SESSION) || 25);
    const ownCueCount = (session.aiCues || []).filter((cue) => String(cue.user) === String(req.user._id)).length;
    if (ownCueCount >= whisperCap) return res.status(429).json({ message: "You reached the AI hint limit for this session.", code: "WHISPER_CAP_REACHED", limitReached: true });

    const cleanUtterance = String(utterance).trim().slice(0, 500);
    const activeTarget = String(targetLanguage || session.targetLanguage).trim();
    const phaseStart = new Date(session.timeline?.warmupStartAt || session.utcStart).getTime();
    const phaseElapsed = Math.max(0, Date.now() - phaseStart);
    const phaseDuration = Number(session.timeline?.phaseDurationSeconds || 900) * 1000;
    const round2At = new Date(session.timeline?.round2StartAt || phaseStart + phaseDuration * 2).getTime();
    const phase = phaseElapsed < phaseDuration ? "warmup" : Date.now() < round2At ? "round1" : Date.now() < new Date(session.timeline?.goodbyeStartAt || round2At + phaseDuration).getTime() ? "round2" : "goodbye";
    const permittedTarget = phase === "round2" && session.mode === "exchange" ? req.user.knownLanguage : session.targetLanguage;
    if (activeTarget.split("(")[0].trim().toLowerCase() !== String(permittedTarget || "").split("(")[0].trim().toLowerCase()) return res.status(400).json({ message: "Hints are available for the language assigned to this session phase." });
    const userKnown = String(req.user.knownLanguage || "English").trim();

    const userPrompt =
      mode === "manual"
        ? `You (fluent in ${userKnown}, practicing ${activeTarget}) asked for help with: "${cleanUtterance}". Give one concise, natural ${activeTarget} phrase or correction.`
        : `You (fluent in ${userKnown}, practicing ${activeTarget}) paused for 3 seconds mid-conversation right after saying: "${cleanUtterance || "(silence at start of turn)"}". Suggest one short, natural continuation, phrase fix, or recovery expression in ${activeTarget}.`;

    const llmResult = await callFreeLLM(
      [
        {
          role: "system",
          content:
            'You are VoxBridge\'s silent real-time language coach. Address the learner as you, never say "the learner". Reply ONLY valid JSON: {"category":"Phrase Hint|Grammar Fix|Idiom|Conversation Starter","improved":"only the target/requested phrase in target language","notes":"one brief explanatory sentence in the learner\'s known language"}. Put no explanation or alternative phrase in improved.',
        },
        { role: "user", content: userPrompt },
      ],
      180
    );

    let cue = null;
    let source = "fallback";

    if (llmResult) {
      const parsed = extractJsonObject(llmResult.text);
      if (parsed && parsed.improved) {
        const validCategories = ["Phrase Hint", "Grammar Fix", "Idiom", "Conversation Starter"];
        cue = {
          category: validCategories.includes(parsed.category) ? parsed.category : "Phrase Hint",
          original: cleanUtterance || "(3s pause)",
          improved: String(parsed.improved).trim().slice(0, 260),
          notes: String(parsed.notes || "").trim().slice(0, 300),
        };
        source = llmResult.source;
      }
    }

    if (!cue) {
      cue = buildFallbackCue(cleanUtterance, activeTarget);
    }

    session.aiCues.push({
      category: cue.category,
      original: cue.original,
      improved: cue.improved,
      notes: cue.notes,
      user: req.user._id,
    });
    await session.save();

    const savedCue = session.aiCues[session.aiCues.length - 1];
    res.status(201).json({ cue: savedCue, source });
  } catch (err) {
    console.error("AI whisper error:", err);
    res.status(500).json({ message: "Failed to generate whisper cue." });
  }
});

module.exports = router;
module.exports.callFreeLLM = callFreeLLM;
