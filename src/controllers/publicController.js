const { pool, FEEDBACK_TYPES } = require('../config/db');
const { sendTelegramNotification } = require('../services/telegramService');

/**
 * POST /api/feedback (website) and POST /api/bot/feedback (external Telegram bot)
 * Accepts an anonymous feedback submission without storing any sender metadata.
 */
async function submitFeedback(req, res, next) {
  try {
    const type = typeof req.body?.type === 'string' ? req.body.type.trim() : '';
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';

    if (!FEEDBACK_TYPES.includes(type)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_TYPE',
        message: 'Murojaat turi noto‘g‘ri. Ruxsat etilgan turlar: Shikoyat, Taklif, Boshqa.',
      });
    }

    if (message.includes('\0')) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_MESSAGE',
        message: 'Murojaat matnida ruxsat etilmagan belgi bor.',
      });
    }

    if (message.length < 5 || message.length > 3000) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_MESSAGE',
        message: 'Murojaat matni 5 dan 3000 tagacha belgidan iborat bo‘lishi kerak.',
      });
    }

    // Set by the bot route after token verification, never taken from the request body
    const source = res.locals.feedbackSource === 'bot' ? 'bot' : 'web';

    const { rows } = await pool.query(
      `INSERT INTO feedbacks (type, message, source)
       VALUES ($1, $2, $3)
       RETURNING id, type, message, status, source, created_at`,
      [type, message, source]
    );

    // Fire-and-forget asynchronous Telegram notification
    sendTelegramNotification(rows[0]).catch(() => {});

    return res.status(201).json({
      success: true,
      message: 'Murojaatingiz anonim tarzda qabul qilindi!',
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  submitFeedback,
};
