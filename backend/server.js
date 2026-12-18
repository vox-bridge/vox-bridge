require("dotenv").config();
const http = require("http");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const { Server } = require("socket.io");

const connectDB = require("./config/db");
const User = require("./models/user");
const Session = require("./models/session");
const Slot = require("./models/slot");
const authRoutes = require("./routes/authRoutes");
const slotRoutes = require("./routes/slotRoutes");
const sessionRoutes = require("./routes/sessionRoutes");
const aiRoutes = require("./routes/aiRoutes");
const profileRoutes = require("./routes/profileRoutes");
const rtcRoutes = require("./routes/rtcRoutes");

connectDB();

const app = express();
app.set("trust proxy", 1);
const server = http.createServer(app);

// Allow both localhost and 127.0.0.1 from VS Code Live Server
const allowedOrigins = ["http://localhost:5500", "http://127.0.0.1:5500", ...(process.env.CLIENT_ORIGIN || "").split(",").map((origin) => origin.trim()).filter(Boolean)];

const corsOriginCheck = function (origin, callback) {
  if (!origin || allowedOrigins.includes(origin)) {
    callback(null, true);
  } else {
    callback(new Error("Not allowed by CORS"));
  }
};

// Security & Parsing Middleware
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net"], scriptSrcAttr: ["'unsafe-inline'"], styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"], fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"], imgSrc: ["'self'", "data:", "blob:"], mediaSrc: ["'self'", "blob:"], connectSrc: ["'self'", "wss:", "ws:", "https://cdn.jsdelivr.net", "http://localhost:5000", "http://127.0.0.1:5000"], objectSrc: ["'none'"], frameAncestors: ["'self'"]
    }},
  })
);
app.use(
  cors({
    origin: corsOriginCheck,
    credentials: true,
  })
);
app.use(express.json({ limit: "10kb" }));
app.use(cookieParser());

// Health Check
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", service: "VoxBridge API" });
});

// REST Routes
app.use("/api/auth", authRoutes);
app.use("/api/slots", slotRoutes);
app.use("/api/sessions", sessionRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/rtc", rtcRoutes);
app.use("/api", (req, res) => res.status(404).json({ message: "API route not found." }));
app.use(express.static(require("path").join(__dirname, "../frontend"), { dotfiles: "ignore", index: "index.html" }));
app.use((req, res) => res.status(404).json({ message: "Not found." }));
// =========================================================
// SOCKET.IO SIGNALING SERVER (Phase 3 WebRTC)
// =========================================================
const io = new Server(server, {
  cors: {
    origin: corsOriginCheck,
    credentials: true,
  },
});
const pendingPresenceTimers = new Map();
const presenceKey = (roomId, userId) => `${roomId}:${userId}`;

function parseCookies(cookieHeader = "") {
  return cookieHeader.split(";").reduce((acc, part) => {
    const idx = part.indexOf("=");
    if (idx === -1) return acc;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        acc[key] = decodeURIComponent(val);
      } catch {
        acc[key] = val;
      }
    }
    return acc;
  }, {});
}

// Authenticate Socket.io connections using the HttpOnly vb_token cookie
io.use(async (socket, next) => {
  try {
    const cookies = parseCookies(socket.handshake.headers.cookie || "");
    const token = cookies.vb_token;
    if (!token) {
      return next(new Error("Unauthorized: Please log in first."));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const userId = decoded.id || decoded.userId || decoded._id;
    if (!userId) {
      return next(new Error("Unauthorized: Invalid token payload."));
    }

    const user = await User.findById(userId).select("name email timezone");
    if (!user) {
      return next(new Error("Unauthorized: User not found."));
    }

    socket.user = user;
    next();
  } catch (err) {
    next(new Error("Unauthorized: Invalid or expired session."));
  }
});

io.on("connection", (socket) => {
  socket.data.sessionId = null;
  socket.data.userId = String(socket.user._id);

  const isInRoom = (sessionId) =>
    Boolean(sessionId) && socket.data.sessionId === String(sessionId);

  socket.on("join-room", async ({ sessionId } = {}) => {
    try {
      if (!sessionId || !mongoose.Types.ObjectId.isValid(sessionId)) {
        socket.emit("room-error", { message: "Invalid room session ID." });
        return;
      }

      const session = await Session.findById(sessionId);
      if (!session) {
        socket.emit("room-error", { message: "Room session not found." });
        return;
      }

      const isParticipant = session.participants.some(
        (p) => String(p) === socket.data.userId
      );
      if (!isParticipant) {
        socket.emit("room-error", {
          message: "Access denied: You are not assigned to this room.",
        });
        return;
      }

      if (session.status === "completed") {
        socket.emit("room-error", {
          message: "This speaking session has already ended.",
        });
        return;
      }

      const bypassGate = process.env.BYPASS_ROOM_TIME_GATE === "true";
      const gateAt = new Date(new Date(session.utcStart).getTime() - 15 * 60 * 1000);
      if (!bypassGate && session.status !== "active" && Date.now() < gateAt.getTime()) {
        socket.emit("room-error", { message: `Your room opens in ${Math.ceil((gateAt.getTime() - Date.now()) / 60000)} minutes.` });
        return;
      }

      if (session.status === "scheduled" && Date.now() >= new Date(session.timeline?.warmupStartAt || session.utcStart).getTime()) {
        session.status = "active";
        await session.save();
      }

      const currentSockets = await io.in(String(session._id)).fetchSockets();
      const otherUsers = new Set(currentSockets.filter((item) => item.data.userId !== socket.data.userId).map((item) => item.data.userId));
      if (otherUsers.size >= 1 && session.status === "scheduled") { session.status = "active"; await session.save(); }
      const timelineNow = Date.now();
      if (timelineNow >= new Date(session.timeline?.endAt || Infinity).getTime()) { socket.emit("room-error", { message: "This speaking session has ended." }); return; }

      const roomId = String(session._id);
      const returnKey = presenceKey(roomId, socket.data.userId);
      const pendingLeave = pendingPresenceTimers.get(returnKey);
      if (pendingLeave) { clearTimeout(pendingLeave); pendingPresenceTimers.delete(returnKey); }

      // Clean up any stale tab belonging to the same user in this room
      const existingSockets = await io.in(roomId).fetchSockets();
      for (const s of existingSockets) {
        if (s.id !== socket.id && s.data.userId === socket.data.userId) {
          s.emit("room-error", {
            message: "This room was opened in another tab.",
          });
          s.leave(roomId);
          s.data.sessionId = null;
        }
      }

      const activePeers = (await io.in(roomId).fetchSockets()).filter(
        (s) => s.id !== socket.id && s.data.userId !== socket.data.userId
      );

      await socket.join(roomId);
      socket.data.sessionId = roomId;

      if (activePeers.length >= 1 && session.status === "scheduled") {
        session.status = "active";
        await session.save();
      }

      socket.emit("room-joined", {
        sessionId: roomId,
        roomCode: session.roomCode,
        peerCount: activePeers.length,
      });

      socket.to(roomId).emit("peer-joined", { userId: socket.data.userId, name: socket.user.name });
    } catch (err) {
      console.error("Socket join-room error:", err);
      socket.emit("room-error", { message: "Could not join room." });
    }
  });

  socket.on("webrtc-offer", ({ sessionId, offer } = {}) => {
    if (!isInRoom(sessionId) || !offer) return;
    socket.to(String(sessionId)).emit("webrtc-offer", {
      offer,
      fromUserId: socket.data.userId,
    });
  });

  socket.on("webrtc-answer", ({ sessionId, answer } = {}) => {
    if (!isInRoom(sessionId) || !answer) return;
    socket.to(String(sessionId)).emit("webrtc-answer", {
      answer,
      fromUserId: socket.data.userId,
    });
  });

  socket.on("webrtc-ice-candidate", ({ sessionId, candidate } = {}) => {
    if (!isInRoom(sessionId) || !candidate) return;
    socket.to(String(sessionId)).emit("webrtc-ice-candidate", {
      candidate,
      fromUserId: socket.data.userId,
    });
  });

  socket.on("mute-status", ({ sessionId, muted } = {}) => {
    if (!isInRoom(sessionId)) return;
    socket.to(String(sessionId)).emit("mute-status", {
      muted: Boolean(muted),
      fromUserId: socket.data.userId,
    });
  });

  socket.on("end-call", async ({ sessionId, durationSeconds } = {}, acknowledge = () => {}) => {
    if (!isInRoom(sessionId)) { acknowledge({ ok: false, message: "You are not connected to this room." }); return; }
    const roomId = String(sessionId);
    try {
      const currentSession = await Session.findById(roomId);
      if (!currentSession || currentSession.status === "completed") {
        socket.emit("room-error", { message: "This session has already ended." });
        acknowledge({ ok: true, alreadyEnded: true });
        return;
      }
      const update = {
        status: "completed",
        endedAt: new Date(),
        durationSeconds: Math.min(1800, Math.max(0, Math.floor((Date.now() - new Date(currentSession.utcStart).getTime()) / 1000))),
      };
      if (
        Number.isFinite(Number(durationSeconds)) &&
        Number(durationSeconds) >= 0
      ) {
        update.durationSeconds = Math.min(
          14400,
          Math.round(Number(durationSeconds))
        );
      }
            const session = await Session.findOneAndUpdate(
        { _id: roomId, status: { $ne: "completed" } },
        { $set: update },
        { new: true }
      );
      if (session) {
        await Slot.updateMany(
          {
            user: { $in: session.participants },
            utcStart: session.utcStart,
            status: "matched",
          },
          { $set: { status: "completed" } }
        );
      }
    } catch (err) {
      console.error("Failed to mark session completed:", err);
      acknowledge({ ok: false, message: "Could not end the session." });
      return;
    }
    socket.to(roomId).emit("call-ended", { byName: socket.user.name });
    acknowledge({ ok: true });
    socket.leave(roomId);
    socket.data.sessionId = null;
  });

  socket.on("leave-room", ({ sessionId } = {}) => {
    if (!isInRoom(sessionId)) return;
    const roomId = String(sessionId);
    socket.to(roomId).emit("peer-left", {
      userId: socket.data.userId,
      name: socket.user.name,
      temporary: true,
    });
    socket.leave(roomId);
    socket.data.sessionId = null;
  });

  socket.on("disconnect", () => {
    if (socket.data.sessionId) {
      const roomId = socket.data.sessionId;
      const userId = socket.data.userId;
      const key = presenceKey(roomId, userId);
      const timer = setTimeout(async () => {
        pendingPresenceTimers.delete(key);
        try {
          const remaining = await io.in(roomId).fetchSockets();
          const currentSession = await Session.findById(roomId).select("status");
          if (currentSession?.status !== "completed" && !remaining.some((item) => item.data.userId === userId)) {
            io.to(roomId).emit("peer-left", { userId, name: socket.user.name, temporary: true });
          }
        } catch (error) { console.warn("Could not reconcile room presence:", error.message); }
      }, 5000);
      pendingPresenceTimers.set(key, timer);
    }
  });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`VoxBridge backend + Socket.io running on http://localhost:${PORT}`);
});
