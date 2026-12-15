require("dotenv").config();
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const connectDB = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const slotRoutes = require("./routes/slotRoutes");
const sessionRoutes = require("./routes/sessionRoutes");

connectDB();

const app = express();

// Allow both localhost and 127.0.0.1 from VS Code Live Server
const allowedOrigins = [
  process.env.CLIENT_ORIGIN || "http://localhost:5500",
  "http://127.0.0.1:5500",
];

// Security & Parsing Middleware
app.use(helmet());
app.use(
  cors({
    origin: function (origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    credentials: true,
  })
);
app.use(express.json({ limit: "10kb" }));
app.use(cookieParser());

// Health Check
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", service: "VoxBridge API" });
});

// Auth routes
app.use("/api/auth", authRoutes);
app.use("/api/slots", slotRoutes);
app.use("/api/sessions", sessionRoutes);

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`VoxBridge backend running on http://localhost:${PORT}`);
});