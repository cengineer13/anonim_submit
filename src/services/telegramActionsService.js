const { pool } = require('../config/db');
const { setFeedbackStatus } = require('./feedbackService');
const { callTelegram, buildFeedbackMessage, ACTION_STATUSES } = require('./telegramService');

const POLL_TIMEOUT_SECONDS = 50;
const RETRY_DELAY_MS = 5000;

let current = null;

/**
 * Parses a comma/space separated list of Telegram user IDs. Returns null when any entry is invalid.
 */
function parseAdminIds(value) {
  const ids = String(value || '').split(/[\s,;]+/).filter(Boolean);
  if (ids.length > 20 || ids.some((id) => !/^[1-9]\d{4,15}$/.test(id))) return null;
  return [...new Set(ids)];
}

/**
 * Handles a press of a status button under a group notification.
 */
async function handleCallback(token, query) {
  const answer = (text, showAlert = false) =>
    callTelegram(token, 'answerCallbackQuery', {
      callback_query_id: query.id,
      text,
      show_alert: showAlert,
    });

  const match = /^fb:(\d{1,10}):([a-z])$/.exec(query.data || '');
  const status = match && ACTION_STATUSES[match[2]];
  if (!status) return answer('Noma’lum tugma.');

  const { rows } = await pool.query('SELECT telegram_admin_ids FROM settings WHERE id = 1');
  const allowedIds = parseAdminIds(rows[0]?.telegram_admin_ids) || [];
  if (!allowedIds.includes(String(query.from.id))) {
    return answer(`Sizda ruxsat yo‘q.\nTelegram ID’ingiz: ${query.from.id}`, true);
  }

  let feedback;
  try {
    feedback = await setFeedbackStatus(Number(match[1]), status);
  } catch (err) {
    await answer('Xatolik yuz berdi. Qayta urinib ko‘ring.', true);
    throw err;
  }
  if (!feedback) return answer('Murojaat topilmadi.', true);

  // A failed popup must not prevent the group message from being updated
  await answer(`Holati: ${status}`).catch(() => {});
  if (!query.message) return undefined;
  try {
    await callTelegram(token, 'editMessageText', {
      chat_id: query.message.chat.id,
      message_id: query.message.message_id,
      ...buildFeedbackMessage(feedback, true),
    });
  } catch (err) {
    if (!/message is not modified/i.test(err.message)) throw err;
  }
  return undefined;
}

async function poll(session) {
  const { token, controller } = session;
  const { signal } = controller;
  let offset = 0;
  let lastError = '';

  while (!signal.aborted) {
    try {
      const { result } = await callTelegram(
        token,
        'getUpdates',
        { offset, timeout: POLL_TIMEOUT_SECONDS, allowed_updates: ['callback_query'] },
        { timeout: (POLL_TIMEOUT_SECONDS + 10) * 1000, signal }
      );
      lastError = '';
      for (const update of result) {
        offset = update.update_id + 1;
        if (update.callback_query) {
          await handleCallback(token, update.callback_query).catch((err) => {
            console.error('Telegram tugmasini bajarishda xatolik:', err.message);
          });
        }
      }
    } catch (err) {
      if (signal.aborted) return;
      if (err.message !== lastError) {
        lastError = err.message;
        console.error('Telegram tugmalarini tinglashda xatolik:', err.message);
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }
}

function stopTelegramActions() {
  if (current) current.controller.abort();
  current = null;
}

/**
 * Starts, restarts or stops listening for button presses according to the saved settings.
 */
async function refreshTelegramActions() {
  const { rows } = await pool.query(
    'SELECT telegram_actions_enabled, telegram_bot_token FROM settings WHERE id = 1'
  );
  const token = rows[0]?.telegram_actions_enabled ? rows[0].telegram_bot_token.trim() : '';
  if (current && current.token === token) return;
  stopTelegramActions();
  if (!token) return;
  current = { token, controller: new AbortController() };
  poll(current);
}

/**
 * Button presses are read with getUpdates, which Telegram refuses while a webhook is set.
 */
async function assertBotCanPoll(token) {
  const { result } = await callTelegram(token, 'getWebhookInfo', {});
  if (result.url) {
    throw new Error('bu bot boshqa dasturga (webhook) ulangan. Guruh uchun alohida bot ishlating.');
  }
}

module.exports = {
  parseAdminIds,
  refreshTelegramActions,
  stopTelegramActions,
  assertBotCanPoll,
};
