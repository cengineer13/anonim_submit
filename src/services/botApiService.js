const crypto = require('crypto');

const BOT_TOKEN_REGEX = /^\d{5,20}:[A-Za-z0-9_-]{30,100}$/;

function isValidBotToken(value) {
  return typeof value === 'string' && BOT_TOKEN_REGEX.test(value);
}

/**
 * Only the SHA-256 hash is stored: the token is used to verify the caller, never to call Telegram.
 */
function hashBotToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Builds a display hint from the public bot ID and the last 4 characters.
 */
function getBotTokenHint(token) {
  return `${token.split(':')[0]}:••••••${token.slice(-4)}`;
}

function matchesBotToken(token, storedHash) {
  if (!token || !storedHash) return false;
  const actual = Buffer.from(hashBotToken(token), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

module.exports = {
  isValidBotToken,
  hashBotToken,
  getBotTokenHint,
  matchesBotToken,
};
