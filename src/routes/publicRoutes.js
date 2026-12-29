const express = require('express');
const { feedbackRateLimiter } = require('../middlewares/rateLimiter');
const { submitFeedback } = require('../controllers/publicController');

const router = express.Router();

router.post('/feedback', feedbackRateLimiter, submitFeedback);

module.exports = router;
