const rateLimit = require('express-rate-limit');
const { pool } = require('../config/db');

let cachedMax = 5;
let lastFetchedAt = 0;
const CACHE_TTL_MS = 5000;

/**
 * Updates the in-memory cached rate limit immediately when admin settings change.
 */
function setCachedRateLimitMax(value) {
  const parsed = Number(value);
  if (Number.isInteger(parsed) && parsed > 0) {
    cachedMax = parsed;
    lastFetchedAt = Date.now();
  }
}

/**
 * Reads settings.rate_limit_max with a short RAM cache so rate limiting remains fast.
 */
async function getDynamicRateLimitMax() {
  const now = Date.now();
  if (now - lastFetchedAt < CACHE_TTL_MS) {
    return cachedMax;
  }
  try {
    const { rows } = await pool.query('SELECT rate_limit_max FROM settings WHERE id = 1');
    if (rows.length > 0 && Number.isInteger(rows[0].rate_limit_max) && rows[0].rate_limit_max > 0) {
      cachedMax = rows[0].rate_limit_max;
    }
    lastFetchedAt = now;
  } catch (err) {
    // Keep last known valid limit on transient DB errors
  }
  return cachedMax;
}

/**
 * Dynamic in-memory rate limiter (15-minute window, no IP persistence to DB).
 */
const feedbackRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: async () => getDynamicRateLimitMax(),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      message: 'Juda ko‘p murojaat yuborildi. Iltimos, 15 daqiqadan so‘ng qayta urinib ko‘ring.',
    });
  },
});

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
  setCachedRateLimitMax,
  getDynamicRateLimitMax,
};
