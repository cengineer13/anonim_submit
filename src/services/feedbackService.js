const { pool } = require('../config/db');

const ARCHIVE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * Changes a feedback status. Returns the updated row, or null when it does not exist.
 * Repeating the same status keeps status_changed_at, so the archive countdown is not restarted.
 */
async function setFeedbackStatus(id, status) {
  const { rows } = await pool.query(
    `UPDATE feedbacks
     SET status = $1::text,
         status_changed_at = CASE WHEN status = $1::text THEN status_changed_at ELSE NOW() END
     WHERE id = $2
     RETURNING id, type, message, status, source, created_at`,
    [status, id]
  );
  return rows[0] || null;
}

/**
 * Moves feedbacks reviewed at least six months ago to the archive.
 */
async function archiveExpiredFeedbacks() {
  const { rowCount } = await pool.query(
    `UPDATE feedbacks
     SET status = 'Arxivlandi', status_changed_at = NOW()
     WHERE status = 'Ko‘rib chiqildi' AND status_changed_at <= NOW() - INTERVAL '6 months'`
  );
  return rowCount;
}

/**
 * Runs the archive check on startup and then every 24 hours.
 */
async function startAutoArchive() {
  const run = async () => {
    try {
      const count = await archiveExpiredFeedbacks();
      if (count > 0) console.log(`Avtomatik arxivlandi: ${count} ta murojaat.`);
    } catch (err) {
      console.error('Avtomatik arxivlashda xatolik:', err.message);
    }
  };
  await run();
  setInterval(run, ARCHIVE_CHECK_INTERVAL_MS).unref();
}

module.exports = { setFeedbackStatus, archiveExpiredFeedbacks, startAutoArchive };
