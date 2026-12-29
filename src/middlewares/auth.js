const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');

/**
 * Verifies the Bearer JWT token for admin routes.
 * Tokens issued before the last login/password change are rejected via token_version.
 */
async function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Avtorizatsiya talab qilinadi. Iltimos, tizimga kiring.',
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Token topilmadi.',
    });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: 'Sessiya muddati tugagan yoki token yaroqsiz.',
    });
  }

  try {
    const { rows } = await pool.query('SELECT token_version FROM settings WHERE id = 1');
    if (rows.length === 0 || decoded.role !== 'admin' || decoded.tv !== rows[0].token_version) {
      return res.status(401).json({
        success: false,
        message: 'Sessiya muddati tugagan yoki token yaroqsiz.',
      });
    }
    req.admin = decoded;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = authMiddleware;
