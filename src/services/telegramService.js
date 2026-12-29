const https = require('https');
const { pool, ARCHIVE_STATUSES } = require('../config/db');
const { formatTashkentDateTime } = require('./timeService');

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getHeaderByType(type) {
  switch (type) {
    case 'Shikoyat':
      return '⚠️ Yangi Shikoyat';
    case 'Taklif':
      return '💡 Yangi Taklif';
    case 'Boshqa':
    default:
      return '💬 Boshqa murojaat';
  }
}

/**
 * Calls a Telegram Bot API method using Node's native https module.
 */
function callTelegram(token, method, payload, { timeout = 8000, signal } = {}) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = https.request(
      {
        hostname: 'api.telegram.org',
        path: `/bot${encodeURIComponent(token)}/${method}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
        timeout,
        signal,
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data || '{}');
            if (res.statusCode >= 200 && res.statusCode < 300 && parsed.ok) {
              resolve(parsed);
            } else {
              reject(new Error(parsed.description || `Telegram API xatosi (${res.statusCode})`));
            }
          } catch (parseErr) {
            reject(new Error(`Telegram javobini o‘qishda xatolik (${res.statusCode})`));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Telegram API so‘rovi vaqti tugadi'));
    });

    req.on('error', (err) => {
      reject(err);
    });

    req.write(body);
    req.end();
  });
}

// Button codes used in callback_data ("fb:<id>:<code>")
const ACTION_STATUSES = {
  r: 'Ko‘rib chiqildi',
  a: 'Arxivlandi',
  u: 'Foydasiz',
  n: 'Yangi',
};

/**
 * Offers the same status actions as the admin panel cards.
 */
function buildActionKeyboard({ id, status }) {
  const button = (text, code) => ({ text, callback_data: `fb:${id}:${code}` });
  if (ARCHIVE_STATUSES.includes(status)) {
    return { inline_keyboard: [[button('↩ Faolga qaytarish', 'n')]] };
  }
  const rows = [[button('📦 Arxivlash', 'a'), button('🚫 Foydasiz', 'u')]];
  if (status === 'Yangi') rows.unshift([button('✓ Ko‘rib chiqildi', 'r')]);
  return { inline_keyboard: rows };
}

/**
 * Builds the group message for a feedback, optionally with status buttons.
 */
function buildFeedbackMessage(feedback, withActions) {
  const lines = [
    `<b>${escapeHtml(getHeaderByType(feedback.type))}</b>`,
    `🕒 <b>Vaqt (GMT+5):</b> ${escapeHtml(formatTashkentDateTime(feedback.created_at))}`,
    `📍 <b>Manba:</b> ${feedback.source === 'bot' ? '🤖 Bot' : '🌐 Sayt'}`,
  ];
  if (feedback.status !== 'Yangi') {
    lines.push(`📌 <b>Holati:</b> ${escapeHtml(feedback.status)}`);
  }
  lines.push('', '📝 <b>Murojaat matni:</b>', escapeHtml(feedback.message));

  const payload = {
    text: lines.join('\n'),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  };
  if (withActions) payload.reply_markup = buildActionKeyboard(feedback);
  return payload;
}

/**
 * Sends an asynchronous Telegram notification when a new feedback is created.
 * Errors are caught and logged internally so the main HTTP flow never fails.
 */
async function sendTelegramNotification(feedback) {
  try {
    const { rows } = await pool.query(
      'SELECT telegram_enabled, telegram_bot_token, telegram_chat_id, telegram_actions_enabled FROM settings WHERE id = 1'
    );
    if (rows.length === 0) return;

    const { telegram_enabled, telegram_bot_token, telegram_chat_id } = rows[0];
    const token = (telegram_bot_token || '').trim();
    const chatId = (telegram_chat_id || '').trim();

    if (telegram_enabled !== true || !token || !chatId) {
      return;
    }

    await callTelegram(token, 'sendMessage', {
      chat_id: chatId,
      ...buildFeedbackMessage(feedback, rows[0].telegram_actions_enabled),
    });
  } catch (err) {
    console.error('Telegram xabarnoma yuborishda xatolik:', err.message);
  }
}

/**
 * Sends a test message using provided credentials (or saved DB settings as fallback).
 */
async function sendTestTelegramMessage({ token, chatId } = {}) {
  let effectiveToken = typeof token === 'string' ? token.trim() : '';
  let effectiveChatId = typeof chatId === 'string' ? chatId.trim() : '';

  if (!effectiveToken || !effectiveChatId) {
    const { rows } = await pool.query(
      'SELECT telegram_bot_token, telegram_chat_id FROM settings WHERE id = 1'
    );
    if (rows.length > 0) {
      effectiveToken = effectiveToken || (rows[0].telegram_bot_token || '').trim();
      effectiveChatId = effectiveChatId || (rows[0].telegram_chat_id || '').trim();
    }
  }

  if (!effectiveToken || !effectiveChatId) {
    throw new Error('Telegram Bot Token va Chat ID kiritilishi shart.');
  }

  const nowStr = formatTashkentDateTime(new Date());
  const text = [
    '✅ <b>KIUF Anonim Portal — Test xabarnoma</b>',
    `🕒 <b>Vaqt (GMT+5):</b> ${escapeHtml(nowStr)}`,
    '',
    'Telegram bot integratsiyasi muvaffaqiyatli sozlandi!',
  ].join('\n');

  return callTelegram(effectiveToken, 'sendMessage', {
    chat_id: effectiveChatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  });
}

module.exports = {
  ACTION_STATUSES,
  callTelegram,
  buildFeedbackMessage,
  sendTelegramNotification,
  sendTestTelegramMessage,
};
