const { pool } = require('../config/db');

/**
 * Changes a feedback status. Returns the updated row, or null when it does not exist.
 */
async function setFeedbackStatus(id, status) {
  const { rows } = await pool.query(
    `UPDATE feedbacks
     SET status = $1
     WHERE id = $2
     RETURNING id, type, message, status, source, created_at`,
    [status, id]
  );
  return rows[0] || null;
}

module.exports = { setFeedbackStatus };
