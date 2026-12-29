const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const FEEDBACK_TYPES = ['Shikoyat', 'Taklif', 'Boshqa'];
const FEEDBACK_STATUSES = ['Yangi', 'Ko‘rib chiqildi', 'Arxivlandi', 'Foydasiz'];
// 'Arxivlandi' is set only by the six-month auto-archive, never by hand
const MANUAL_STATUSES = ['Yangi', 'Ko‘rib chiqildi', 'Foydasiz'];
// Admin panel menu -> status shown in it
const SECTION_STATUSES = {
  active: 'Yangi',
  reviewed: 'Ko‘rib chiqildi',
  archive: 'Arxivlandi',
  useless: 'Foydasiz',
};
const DELETABLE_SECTIONS = ['archive', 'useless'];
const DEFAULT_ADMIN_USERNAME = 'admin';
const DEFAULT_ADMIN_PATH = 'boshqaruv-82eb7c9980';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

pool.on('error', (err) => {
  console.error('PostgreSQL pool xatosi:', err.message);
});

/**
 * Normalizes apostrophe variants for "Ko‘rib chiqildi" while preserving exact valid values.
 */
function normalizeStatus(status) {
  if (typeof status !== 'string') return '';
  const trimmed = status.trim();
  if (
    trimmed === "Ko'rib chiqildi" ||
    trimmed === 'Ko`rib chiqildi' ||
    trimmed === 'Ko’rib chiqildi' ||
    trimmed === 'Koʻrib chiqildi'
  ) {
    return 'Ko‘rib chiqildi';
  }
  return trimmed;
}

/**
 * Initializes PostgreSQL tables, indexes, and seeds the singleton settings row if absent.
 */
async function initDB() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS feedbacks (
        id SERIAL PRIMARY KEY,
        type VARCHAR(20) NOT NULL CHECK (type IN ('Shikoyat', 'Taklif', 'Boshqa')),
        message TEXT NOT NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'Yangi' CHECK (status IN ('Yangi', 'Ko‘rib chiqildi', 'Arxivlandi', 'Foydasiz')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // Where the feedback came from: website form or the external Telegram bot
    await client.query(`
      ALTER TABLE feedbacks
        ADD COLUMN IF NOT EXISTS source VARCHAR(10) NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'bot'));
    `);

    // Start of the six-month countdown to the archive; older rows fall back to their creation time
    await client.query(`
      ALTER TABLE feedbacks ADD COLUMN IF NOT EXISTS status_changed_at TIMESTAMPTZ;
    `);
    await client.query(`
      UPDATE feedbacks SET status_changed_at = created_at WHERE status_changed_at IS NULL;
    `);
    await client.query(`
      ALTER TABLE feedbacks
        ALTER COLUMN status_changed_at SET DEFAULT NOW(),
        ALTER COLUMN status_changed_at SET NOT NULL;
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_feedbacks_status ON feedbacks (status);
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_feedbacks_type ON feedbacks (type);
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_feedbacks_created_at_desc ON feedbacks (created_at DESC);
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS settings (
        id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        admin_password_hash TEXT NOT NULL,
        telegram_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        telegram_bot_token TEXT NOT NULL DEFAULT '',
        telegram_chat_id TEXT NOT NULL DEFAULT '',
        rate_limit_max INTEGER NOT NULL DEFAULT 5
      );
    `);

    // Migrations for installations created before login/username support
    await client.query(`
      ALTER TABLE settings ADD COLUMN IF NOT EXISTS admin_username TEXT NOT NULL DEFAULT '${DEFAULT_ADMIN_USERNAME}';
    `);
    await client.query(`
      ALTER TABLE settings ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;
    `);
    await client.query(`
      ALTER TABLE settings ADD COLUMN IF NOT EXISTS admin_path TEXT NOT NULL DEFAULT '${DEFAULT_ADMIN_PATH}';
    `);

    // External Telegram bot that submits feedback through /api/bot
    await client.query(`
      ALTER TABLE settings
        ADD COLUMN IF NOT EXISTS bot_api_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS bot_api_token_hash TEXT NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS bot_api_token_hint TEXT NOT NULL DEFAULT '';
    `);

    // Telegram users allowed to press the status buttons under group notifications
    await client.query(`
      ALTER TABLE settings
        ADD COLUMN IF NOT EXISTS telegram_admin_ids TEXT NOT NULL DEFAULT '';
    `);

    // Period in which one visitor may send rate_limit_max feedbacks
    await client.query(`
      ALTER TABLE settings
        ADD COLUMN IF NOT EXISTS rate_limit_window_minutes INTEGER NOT NULL DEFAULT 15;
    `);

    const existing = await client.query('SELECT id FROM settings WHERE id = 1');
    if (existing.rows.length === 0) {
      const initialPassword = process.env.INITIAL_ADMIN_PASSWORD;
      if (!initialPassword || !initialPassword.trim()) {
        throw new Error('INITIAL_ADMIN_PASSWORD muhit o‘zgaruvchisi .env faylida ko‘rsatilmagan.');
      }
      const passwordHash = await bcrypt.hash(initialPassword, 10);
      await client.query(
        `INSERT INTO settings (id, admin_password_hash, telegram_enabled, telegram_bot_token, telegram_chat_id, rate_limit_max)
         VALUES (1, $1, FALSE, '', '', 5)
         ON CONFLICT (id) DO NOTHING`,
        [passwordHash]
      );
    }
  } finally {
    client.release();
  }
}

module.exports = {
  pool,
  initDB,
  FEEDBACK_TYPES,
  FEEDBACK_STATUSES,
  MANUAL_STATUSES,
  SECTION_STATUSES,
  DELETABLE_SECTIONS,
  DEFAULT_ADMIN_PATH,
  normalizeStatus,
};
