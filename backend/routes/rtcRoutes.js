const express = require("express");
const { protect } = require("../middleware/authMiddleware");
const { rateLimit } = require("express-rate-limit");

const router = express.Router();
const googleStun = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];
const rtcLimiter = rateLimit({ windowMs: 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
let cached = null;

router.get("/ice-servers", protect, rtcLimiter, async (req, res) => {
  const credentialsUrl = process.env.METERED_TURN_CREDENTIALS_URL;
  if (!credentialsUrl) return res.json({ iceServers: googleStun, turnEnabled: false });
  if (cached && cached.expiresAt > Date.now()) return res.json(cached.data);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const url = new URL(credentialsUrl);
    if (process.env.METERED_API_KEY && !url.searchParams.has("apiKey")) url.searchParams.set("apiKey", process.env.METERED_API_KEY);
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`Metered HTTP ${response.status}`);
    const payload = await response.json();
    const iceServers = Array.isArray(payload) ? payload : payload.iceServers || payload.ice_servers;
    if (!Array.isArray(iceServers) || !iceServers.some((server) => String(server.urls || "").includes("turn:"))) throw new Error("Metered response had no TURN server");
    const data = { iceServers: [...iceServers, ...googleStun], turnEnabled: true };
    cached = { data, expiresAt: Date.now() + 8 * 60 * 1000 };
    return res.json(data);
  } catch (error) {
    console.warn(`Metered TURN unavailable; using Google STUN (${error.name === "AbortError" ? "timeout" : error.message})`);
    return res.json({ iceServers: googleStun, turnEnabled: false });
  } finally {
    clearTimeout(timeout);
  }
});

module.exports = router;
