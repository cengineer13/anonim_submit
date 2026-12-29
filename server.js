require('dotenv').config();

const path = require('path');
const express = require('express');
const { pool, initDB } = require('./src/config/db');
const { loadRateLimitSettings } = require('./src/middlewares/rateLimiter');
const { loadAdminPath, getAdminPath } = require('./src/services/adminPathService');
const {
  refreshTelegramActions,
  stopTelegramActions,
} = require('./src/services/telegramActionsService');
const { startAutoArchive } = require('./src/services/feedbackService');
const publicRoutes = require('./src/routes/publicRoutes');
const adminRoutes = require('./src/routes/adminRoutes');
const botRoutes = require('./src/routes/botRoutes');

const app = express();
const PORT = parseInt(process.env.PORT, 10) || 4005;
// Only the local nginx proxy may connect; a direct client could fake X-Forwarded-For
const HOST = process.env.HOST || '127.0.0.1';
const ADMIN_PAGE = path.join(__dirname, 'views', 'admin.html');

app.set('trust proxy', 1);
app.disable('x-powered-by');

// Security headers (frontend and API are same-origin, so CORS is intentionally not enabled)
app.use((_req, res, next) => {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
      "img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1d', index: 'index.html' }));

app.use('/api', publicRoutes);
app.use('/api/bot', botRoutes);
app.use('/api/admin', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use('/api/admin', adminRoutes);

// Admin panel is served only at the secret path stored in settings.admin_path
app.get('/:slug', (req, res, next) => {
  if (req.params.slug !== getAdminPath()) return next();
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  return res.sendFile(ADMIN_PAGE);
});

app.use('/api', (_req, res) => {
  res.status(404).json({
    success: false,
    message: 'API manzili topilmadi.',
  });
});

app.use((_req, res) => {
  res.status(404).sendFile(path.join(__dirname, '404.html'));
});

app.use((err, _req, res, _next) => {
  // 22021: PostgreSQL cannot store the text (e.g. it contains a null character)
  if (
    err.type === 'entity.parse.failed' ||
    err.type === 'entity.too.large' ||
    err.code === '22021'
  ) {
    return res.status(400).json({
      success: false,
      message: 'So‘rov ma’lumotlari noto‘g‘ri.',
    });
  }
  console.error('Server xatosi:', err);
  return res.status(500).json({
    success: false,
    message: 'Ichki server xatosi yuz berdi.',
  });
});

async function startServer() {
  try {
    if (!process.env.JWT_SECRET) {
      throw new Error('JWT_SECRET muhit o‘zgaruvchisi .env faylida ko‘rsatilmagan.');
    }
    await initDB();
    await loadRateLimitSettings();
    await loadAdminPath();
    await startAutoArchive();
    await refreshTelegramActions();
    const server = app.listen(PORT, HOST, () => {
      console.log(`KIUF Anonim Portal serveri http://localhost:${PORT} portida ishga tushdi.`);
      console.log(`Admin panel manzili: /${getAdminPath()}`);
    });

    const shutdown = () => {
      stopTelegramActions();
      server.close(() => {
        pool.end().finally(() => process.exit(0));
      });
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  } catch (err) {
    // Connection errors (e.g. ECONNREFUSED) arrive as AggregateError with an empty message
    const details =
      err.message ||
      (err.errors || []).map((e) => e.message).join('; ') ||
      err.code ||
      String(err);
    console.error('Serverni ishga tushirishda xatolik:', details);
    if (err.code === 'ECONNREFUSED') {
      console.error('PostgreSQL bazasiga ulanib bo‘lmadi. Baza ishlayotganini va .env dagi DATABASE_URL to‘g‘riligini tekshiring.');
    }
    process.exit(1);
  }
}

startServer();
