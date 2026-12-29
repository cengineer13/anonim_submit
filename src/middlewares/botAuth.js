const { pool } = require('../config/db');
const { matchesBotToken } = require('../services/botApiService');

/**
 * Verifies that the request comes from the external Telegram bot connected in admin settings.
 * The bot authenticates with its own token: "Authorization: Bearer <bot token>".
 */
async function botAuthMiddleware(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';

    const { rows } = await pool.query(
      'SELECT bot_api_enabled, bot_api_token_hash FROM settings WHERE id = 1'
    );
    if (rows.length === 0 || !matchesBotToken(token, rows[0].bot_api_token_hash)) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_TOKEN',
        message: 'Bot tokeni noto‘g‘ri yoki ulanmagan.',
      });
    }
    if (rows[0].bot_api_enabled !== true) {
      return res.status(403).json({
        success: false,
        code: 'BOT_DISABLED',
        message: 'Bot orqali murojaat qabul qilish o‘chirilgan.',
      });
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = botAuthMiddleware;
