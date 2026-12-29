const express = require('express');
const botAuthMiddleware = require('../middlewares/botAuth');
const { botRateLimiter } = require('../middlewares/rateLimiter');
const { submitFeedback } = require('../controllers/publicController');

const router = express.Router();

router.use(botRateLimiter, botAuthMiddleware);

// Lets the bot developer verify the connection without creating a feedback
router.get('/status', (_req, res) => {
  res.json({ success: true, message: 'Bot ulangan.' });
});
router.post(
  '/feedback',
  (_req, res, next) => {
    res.locals.feedbackSource = 'bot';
    next();
  },
  submitFeedback
);

module.exports = router;
