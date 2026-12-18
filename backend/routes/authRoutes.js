const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/user");
const { protect } = require("../middleware/authMiddleware");
const { authLimiter } = require("../middleware/rateLimiter");

const router = express.Router();
const getAuthCookieOptions = () => ({ httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: process.env.COOKIE_SAMESITE || "lax", path: "/" });

const sendTokenCookie = (res, userId) => {
  const token = jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    expiresIn: "7d",
  });

  res.cookie("vb_token", token, {
    ...getAuthCookieOptions(),
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
};

// POST /api/auth/register
router.post("/register", authLimiter, async (req, res) => {
  try {
    const { name, email, password, knownLanguage, targetLanguage, timezone, privacyAccepted } = req.body;

    if (privacyAccepted !== true) return res.status(400).json({ message: "Please accept the Beta Privacy Notice to create an account." });

    if (!name || !email || !password) {
      return res.status(400).json({ message: "Name, email, and password are required." });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters." });
    }

    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res.status(409).json({ message: "An account with this email already exists." });
    }

    const salt = await bcrypt.genSalt(12);
    const hashedPassword = await bcrypt.hash(password, salt);

    const user = await User.create({
      name,
      email,
      password: hashedPassword,
      knownLanguage,
      targetLanguage,
      timezone,
      privacyAcceptedAt: new Date(),
    });

    sendTokenCookie(res, user._id);

    res.status(201).json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        knownLanguage: user.knownLanguage,
        targetLanguage: user.targetLanguage,
        timezone: user.timezone,
      },
    });
  } catch (error) {
    res.status(500).json({ message: "Server error during registration." });
  }
});

// POST /api/auth/login
router.post("/login", authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required." });
    }

    const user = await User.findOne({ email: email.toLowerCase() }).select("+password");
    if (!user) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    sendTokenCookie(res, user._id);

    res.json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        knownLanguage: user.knownLanguage,
        targetLanguage: user.targetLanguage,
        timezone: user.timezone,
      },
    });
  } catch (error) {
    res.status(500).json({ message: "Server error during login." });
  }
});

router.post("/logout", (req, res) => {
  res.clearCookie("vb_token", getAuthCookieOptions());
  res.json({ message: "Logged out successfully." });
});


// GET /api/auth/me (Used to hydrate dashboard/account and guard room.html)
router.get("/me", protect, (req, res) => {
  res.json({
    user: {
      id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      knownLanguage: req.user.knownLanguage,
      targetLanguage: req.user.targetLanguage,
      timezone: req.user.timezone,
    },
  });
});

module.exports = router;
