const { rateLimit, MemoryStore } = require('express-rate-limit');
const { pool } = require('../config/db');

const CACHE_TTL_MS = 5000;
const cached = { max: 5, windowMinutes: 15 };
let lastFetchedAt = 0;
let store = null;
let limiter = null;

/**
 * Creates the website form limiter (in memory, no IP persistence to DB).
 * The library fixes the window at creation, so a new window needs a new limiter.
 */
function createFeedbackLimiter() {
  if (store) store.shutdown();
  store = new MemoryStore();
  limiter = rateLimit({
    windowMs: cached.windowMinutes * 60 * 1000,
    limit: async () => {
      await loadRateLimitSettings();
      return cached.max;
    },
    store,
    standardHeaders: true,
    legacyHeaders: false,
    // Recreated from the settings request on purpose
    validate: { creationStack: false },
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        message: `Juda ko‘p murojaat yuborildi. Iltimos, ${cached.windowMinutes} daqiqadan so‘ng qayta urinib ko‘ring.`,
      });
    },
  });
}

/**
 * Applies the limit immediately. Changing the window restarts the counters.
 */
function applyRateLimitSettings({ max, windowMinutes }) {
  lastFetchedAt = Date.now();
  cached.max = max;
  if (windowMinutes !== cached.windowMinutes) {
    cached.windowMinutes = windowMinutes;
    createFeedbackLimiter();
  }
}

/**
 * Reads the limit from settings with a short RAM cache so rate limiting remains fast.
 */
async function loadRateLimitSettings() {
  if (Date.now() - lastFetchedAt < CACHE_TTL_MS) return;
  try {
    const { rows } = await pool.query(
      'SELECT rate_limit_max, rate_limit_window_minutes FROM settings WHERE id = 1'
    );
    if (rows.length > 0) {
      applyRateLimitSettings({
        max: rows[0].rate_limit_max,
        windowMinutes: rows[0].rate_limit_window_minutes,
      });
    }
  } catch (err) {
    // Keep last known valid limit on transient DB errors
  }
}

createFeedbackLimiter();
const feedbackRateLimiter = (req, res, next) => limiter(req, res, next);

/**
 * Brute-force protection for admin login: 10 failed attempts per IP per 15 minutes.
 */
const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      message: 'Juda ko‘p noto‘g‘ri urinish. Iltimos, 15 daqiqadan so‘ng qayta urinib ko‘ring.',
    });
  },
});

/**
 * External bot API limit. All bot users share the bot server's IP, so the
 * per-visitor limit above must not apply here.
 */
const botRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: 'Juda ko‘p so‘rov yuborildi. Iltimos, 1 daqiqadan so‘ng qayta urinib ko‘ring.',
    });
  },
});

module.exports = {
  feedbackRateLimiter,
  loginRateLimiter,
  botRateLimiter,
  applyRateLimitSettings,
  loadRateLimitSettings,
};
