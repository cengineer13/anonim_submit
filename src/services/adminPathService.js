const { pool, DEFAULT_ADMIN_PATH } = require('../config/db');

const ADMIN_PATH_REGEX = /^[a-z0-9][a-z0-9-]{7,63}$/;
const RESERVED_PATHS = ['api', 'admin', 'index', 'public'];

let cachedAdminPath = DEFAULT_ADMIN_PATH;

/**
 * Validates a secret admin panel slug (lowercase letters, digits, hyphens; 8–64 chars).
 */
function isValidAdminPath(value) {
  return (
    typeof value === 'string' &&
    ADMIN_PATH_REGEX.test(value) &&
    !RESERVED_PATHS.includes(value)
  );
}

/**
 * Loads the admin panel slug from settings into memory.
 */
async function loadAdminPath() {
  const { rows } = await pool.query('SELECT admin_path FROM settings WHERE id = 1');
  if (rows.length > 0 && isValidAdminPath(rows[0].admin_path)) {
    cachedAdminPath = rows[0].admin_path;
  }
  return cachedAdminPath;
}

function getAdminPath() {
  return cachedAdminPath;
}

function setCachedAdminPath(value) {
  if (isValidAdminPath(value)) cachedAdminPath = value;
}

module.exports = {
  isValidAdminPath,
  loadAdminPath,
  getAdminPath,
  setCachedAdminPath,
};
