const express = require('express');
const authMiddleware = require('../middlewares/auth');
const { loginRateLimiter } = require('../middlewares/rateLimiter');
const {
  login,
  getFeedbacks,
  updateFeedbackStatus,
  deleteFeedbacks,
  getStats,
  getReportPreview,
  exportExcel,
  getSettings,
  updateSettings,
  testTelegram,
} = require('../controllers/adminController');

const router = express.Router();

router.post('/login', loginRateLimiter, login);

router.use(authMiddleware);

router.get('/feedbacks', getFeedbacks);
router.patch('/feedbacks/:id/status', updateFeedbackStatus);
router.post('/feedbacks/delete', deleteFeedbacks);
router.get('/stats', getStats);
router.get('/report-preview', getReportPreview);
router.get('/export-excel', exportExcel);
router.get('/settings', getSettings);
router.put('/settings', updateSettings);
router.post('/settings/test-telegram', testTelegram);

module.exports = router;
