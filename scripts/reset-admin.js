/**
 * Resets the admin login and password directly in the database.
 * Usage (from the project root):
 *   read -s -p "Yangi parol: " NEW_ADMIN_PASSWORD; echo; export NEW_ADMIN_PASSWORD
 *   NEW_ADMIN_USERNAME=admin node scripts/reset-admin.js
 *   unset NEW_ADMIN_PASSWORD
 * All existing admin sessions are invalidated.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const USERNAME_REGEX = /^[A-Za-z0-9._@-]{3,50}$/;

async function main() {
  const username = (process.env.NEW_ADMIN_USERNAME || 'admin').trim();
  const password = process.env.NEW_ADMIN_PASSWORD || '';

  if (!USERNAME_REGEX.test(username)) {
    throw new Error('Login 3–50 ta belgi: lotin harflari, raqamlar va . _ @ - bo‘lishi kerak.');
  }
  if (password.length < 8 || password.length > 128 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new Error('Parol kamida 8 ta belgi bo‘lishi va harf hamda raqamni o‘z ichiga olishi kerak.');
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const hash = await bcrypt.hash(password, 12);
    const { rowCount } = await pool.query(
      `UPDATE settings
       SET admin_username = $1,
           admin_password_hash = $2,
           token_version = token_version + 1
       WHERE id = 1`,
      [username, hash]
    );
    if (rowCount === 0) {
      throw new Error('Sozlamalar topilmadi. Avval serverni bir marta ishga tushiring.');
    }
    console.log(`Admin ma’lumotlari yangilandi. Login: ${username}`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Xatolik:', err.message);
  process.exit(1);
});
