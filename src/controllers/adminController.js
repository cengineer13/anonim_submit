const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const {
  pool,
  FEEDBACK_TYPES,
  FEEDBACK_STATUSES,
  MANUAL_STATUSES,
  SECTION_STATUSES,
  DELETABLE_SECTIONS,
  normalizeStatus,
} = require('../config/db');
const {
  formatTashkentDateTime,
  getTashkentDateParts,
  isValidIsoDate,
  toTashkentStartOfDay,
  toTashkentEndOfDay,
  getPeriodBounds,
} = require('../services/timeService');
const {
  sendTestTelegramMessage,
  canUseActions,
  assertBotCanPoll,
} = require('../services/telegramService');
const { generateFeedbackExcelBuffer } = require('../services/excelService');
const { applyRateLimitSettings } = require('../middlewares/rateLimiter');
const { isValidAdminPath, setCachedAdminPath } = require('../services/adminPathService');
const {
  isValidBotToken,
  hashBotToken,
  getBotTokenHint,
} = require('../services/botApiService');
const { setFeedbackStatus } = require('../services/feedbackService');
const { parseAdminIds, refreshTelegramActions } = require('../services/telegramActionsService');

const USERNAME_REGEX = /^[A-Za-z0-9._@-]{3,50}$/;
const MAX_ID = 2147483647; // PostgreSQL INTEGER
const MAX_PAGE = 1000000;
const MIN_PASSWORD_LENGTH = 8;
const REPORT_PREVIEW_LIMIT = 500;

function signAdminToken(tokenVersion) {
  return jwt.sign({ role: 'admin', tv: tokenVersion }, process.env.JWT_SECRET, {
    expiresIn: '12h',
  });
}

/**
 * Masks a Telegram bot token so the full secret never leaves the server.
 */
function maskToken(token) {
  const value = String(token || '');
  if (!value) return '';
  if (value.length <= 10) return '••••••';
  return `${value.slice(0, 4)}••••••${value.slice(-4)}`;
}

function toPublicSettings(row) {
  return {
    telegram_enabled: row.telegram_enabled,
    telegram_bot_token_masked: maskToken(row.telegram_bot_token),
    telegram_chat_id: row.telegram_chat_id,
    rate_limit_max: row.rate_limit_max,
    rate_limit_window_minutes: row.rate_limit_window_minutes,
    admin_username: row.admin_username,
    admin_path: row.admin_path,
    bot_api_enabled: row.bot_api_enabled,
    bot_api_token_hint: row.bot_api_token_hint,
    telegram_admin_ids: row.telegram_admin_ids,
  };
}

/**
 * POST /api/admin/login
 */
async function login(req, res, next) {
  try {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: 'Login va parolni kiriting.',
      });
    }

    const { rows } = await pool.query(
      'SELECT admin_username, admin_password_hash, token_version FROM settings WHERE id = 1'
    );
    if (rows.length === 0) {
      return res.status(500).json({
        success: false,
        message: 'Tizim sozlamalari topilmadi.',
      });
    }

    // Password is always checked so response time does not reveal whether the login exists
    const passwordMatch = await bcrypt.compare(password, rows[0].admin_password_hash);
    const usernameMatch = username.toLowerCase() === rows[0].admin_username.toLowerCase();
    if (!usernameMatch || !passwordMatch) {
      return res.status(401).json({
        success: false,
        message: 'Login yoki parol noto‘g‘ri.',
      });
    }

    const token = signAdminToken(rows[0].token_version);

    return res.json({
      success: true,
      token,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Builds the WHERE clause for a panel menu and its filters.
 * Shared by the list and "delete all", so exactly the listed feedbacks are deleted.
 */
function buildListFilter(query) {
  const { section, type, search, year, month, date, startDate, endDate } = query;
  const conditions = [];
  const params = [];
  const addParam = (val) => {
    params.push(val);
    return `$${params.length}`;
  };

  if (Object.hasOwn(SECTION_STATUSES, section)) {
    conditions.push(`status = ${addParam(SECTION_STATUSES[section])}`);
  }

  if (typeof type === 'string' && FEEDBACK_TYPES.includes(type.trim())) {
    conditions.push(`type = ${addParam(type.trim())}`);
  }

  if (typeof search === 'string' && search.trim()) {
    // % and _ are searched literally, not as wildcards
    const pattern = `%${search.trim().replace(/[\\%_]/g, '\\$&')}%`;
    conditions.push(`message ILIKE ${addParam(pattern)}`);
  }

  const validStart = isValidIsoDate(startDate) ? startDate : null;
  const validEnd = isValidIsoDate(endDate) ? endDate : null;

  if (validStart || validEnd) {
    let rangeStart = validStart;
    let rangeEnd = validEnd;
    if (rangeStart && rangeEnd && rangeStart > rangeEnd) {
      [rangeStart, rangeEnd] = [rangeEnd, rangeStart];
    }
    if (rangeStart) {
      conditions.push(`created_at >= ${addParam(toTashkentStartOfDay(rangeStart))}::timestamptz`);
    }
    if (rangeEnd) {
      conditions.push(`created_at <= ${addParam(toTashkentEndOfDay(rangeEnd))}::timestamptz`);
    }
  } else if (isValidIsoDate(date)) {
    conditions.push(`(created_at AT TIME ZONE 'Asia/Tashkent')::date = ${addParam(date)}::date`);
  } else {
    const parsedYear = parseInt(year, 10);
    const parsedMonth = parseInt(month, 10);
    if (Number.isInteger(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100) {
      conditions.push(
        `EXTRACT(YEAR FROM created_at AT TIME ZONE 'Asia/Tashkent') = ${addParam(parsedYear)}`
      );
    }
    if (Number.isInteger(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12) {
      conditions.push(
        `EXTRACT(MONTH FROM created_at AT TIME ZONE 'Asia/Tashkent') = ${addParam(parsedMonth)}`
      );
    }
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return { whereClause, params, addParam };
}

/**
 * GET /api/admin/feedbacks
 */
async function getFeedbacks(req, res, next) {
  try {
    const { page: rawPage = '1', limit: rawLimit = '20' } = req.query;

    const page = Math.min(MAX_PAGE, Math.max(1, parseInt(rawPage, 10) || 1));
    const limit = Math.min(100, Math.max(1, parseInt(rawLimit, 10) || 20));
    const offset = (page - 1) * limit;

    const { whereClause, params, addParam } = buildListFilter(req.query);
    const countParams = [...params];
    const limitParam = addParam(limit);
    const offsetParam = addParam(offset);

    const [countResult, dataResult, yearsResult] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS total FROM feedbacks ${whereClause}`, countParams),
      pool.query(
        `SELECT id, type, message, status, source, created_at
         FROM feedbacks
         ${whereClause}
         ORDER BY created_at DESC, id DESC
         LIMIT ${limitParam} OFFSET ${offsetParam}`,
        params
      ),
      pool.query(
        `SELECT DISTINCT EXTRACT(YEAR FROM created_at AT TIME ZONE 'Asia/Tashkent')::int AS year
         FROM feedbacks
         ORDER BY year DESC`
      ),
    ]);

    const total = countResult.rows[0]?.total || 0;
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const currentYear = getTashkentDateParts(new Date()).year;
    const yearSet = new Set([currentYear]);
    for (const row of yearsResult.rows) {
      if (Number.isInteger(row.year)) yearSet.add(row.year);
    }
    const availableYears = Array.from(yearSet).sort((a, b) => b - a);

    const items = dataResult.rows.map((row) => ({
      ...row,
      formatted_date: formatTashkentDateTime(row.created_at),
    }));

    return res.json({
      items,
      total,
      page,
      totalPages,
      currentYear,
      availableYears,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/admin/feedbacks/:id/status
 */
async function updateFeedbackStatus(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0 || id > MAX_ID) {
      return res.status(400).json({
        success: false,
        message: 'Murojaat ID si noto‘g‘ri.',
      });
    }

    const status = normalizeStatus(req.body?.status);
    if (!MANUAL_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Holat qiymati noto‘g‘ri.',
      });
    }

    const feedback = await setFeedbackStatus(id, status);
    if (!feedback) {
      return res.status(404).json({
        success: false,
        message: 'Murojaat topilmadi.',
      });
    }

    return res.json({
      success: true,
      item: {
        ...feedback,
        formatted_date: formatTashkentDateTime(feedback.created_at),
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/admin/feedbacks/delete
 * Permanently deletes feedbacks from the archive or useless menu:
 *   { section, ids: [1, 2] } or { section, all: true, filter: {...}, expectedTotal: 12 }
 */
async function deleteFeedbacks(req, res, next) {
  try {
    const { section, ids, all, filter, expectedTotal } = req.body || {};
    const fail = (code, message) => res.status(code).json({ success: false, message });

    if (!DELETABLE_SECTIONS.includes(section)) {
      return fail(400, 'Faqat Arxiv va Foydasiz bo‘limidagi murojaatlarni o‘chirish mumkin.');
    }

    if (all !== true) {
      const validIds =
        Array.isArray(ids) &&
        ids.length > 0 &&
        ids.length <= 100 &&
        ids.every((id) => Number.isInteger(id) && id > 0 && id <= MAX_ID);
      if (!validIds) return fail(400, 'O‘chirish uchun murojaatlarni tanlang.');
      const { rowCount } = await pool.query(
        'DELETE FROM feedbacks WHERE id = ANY($1::int[]) AND status = $2',
        [ids, SECTION_STATUSES[section]]
      );
      return res.json({ success: true, deleted: rowCount });
    }

    const { whereClause, params } = buildListFilter({ ...filter, section });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rowCount } = await client.query(`DELETE FROM feedbacks ${whereClause}`, params);
      // The admin confirmed a specific number; never delete feedbacks they have not seen
      if (rowCount !== expectedTotal) {
        await client.query('ROLLBACK');
        return fail(409, 'Ro‘yxat o‘zgargan, hech narsa o‘chirilmadi. Yangilangan ro‘yxatni tekshirib, qayta urinib ko‘ring.');
      }
      await client.query('COMMIT');
      return res.json({ success: true, deleted: rowCount });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/admin/stats
 */
async function getStats(_req, res, next) {
  try {
    const [summaryRes, yearlyRes, monthlyRes] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE type = 'Shikoyat')::int AS shikoyat,
          COUNT(*) FILTER (WHERE type = 'Taklif')::int AS taklif,
          COUNT(*) FILTER (WHERE type = 'Boshqa')::int AS boshqa,
          COUNT(*) FILTER (WHERE status = 'Yangi')::int AS status_yangi,
          COUNT(*) FILTER (WHERE status = 'Ko‘rib chiqildi')::int AS status_korib_chiqildi,
          COUNT(*) FILTER (WHERE status = 'Arxivlandi')::int AS status_arxivlandi,
          COUNT(*) FILTER (WHERE status = 'Foydasiz')::int AS status_foydasiz
        FROM feedbacks
      `),
      pool.query(`
        SELECT
          EXTRACT(YEAR FROM created_at AT TIME ZONE 'Asia/Tashkent')::int AS year,
          COUNT(*) FILTER (WHERE type = 'Shikoyat')::int AS shikoyat,
          COUNT(*) FILTER (WHERE type = 'Taklif')::int AS taklif,
          COUNT(*) FILTER (WHERE type = 'Boshqa')::int AS boshqa,
          COUNT(*)::int AS total
        FROM feedbacks
        GROUP BY year
        ORDER BY year DESC
      `),
      pool.query(`
        SELECT
          EXTRACT(YEAR FROM created_at AT TIME ZONE 'Asia/Tashkent')::int AS year,
          EXTRACT(MONTH FROM created_at AT TIME ZONE 'Asia/Tashkent')::int AS month,
          COUNT(*) FILTER (WHERE type = 'Shikoyat')::int AS shikoyat,
          COUNT(*) FILTER (WHERE type = 'Taklif')::int AS taklif,
          COUNT(*) FILTER (WHERE type = 'Boshqa')::int AS boshqa,
          COUNT(*)::int AS total
        FROM feedbacks
        GROUP BY year, month
        ORDER BY year DESC, month DESC
      `),
    ]);

    return res.json({
      summary: summaryRes.rows[0],
      byYear: yearlyRes.rows,
      byMonth: monthlyRes.rows,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Shared query builder for report preview and Excel export.
 */
async function queryReportRows(query, { limit } = {}) {
  const { period = 'all', startDate, endDate, types, statuses } = query;
  const bounds = getPeriodBounds({ period, startDate, endDate });

  const conditions = [];
  const params = [];
  const addParam = (val) => {
    params.push(val);
    return `$${params.length}`;
  };

  if (bounds.start) {
    conditions.push(`created_at >= ${addParam(bounds.start)}::timestamptz`);
  }
  if (bounds.end) {
    conditions.push(`created_at <= ${addParam(bounds.end)}::timestamptz`);
  }

  if (typeof types === 'string') {
    const selectedTypes = types
      .split(',')
      .map((t) => t.trim())
      .filter((t) => FEEDBACK_TYPES.includes(t));
    if (selectedTypes.length === 0) {
      return { items: [], total: 0, periodLabel: bounds.label };
    }
    conditions.push(`type = ANY(${addParam(selectedTypes)}::text[])`);
  }

  if (typeof statuses === 'string') {
    const selectedStatuses = statuses
      .split(',')
      .map((s) => normalizeStatus(s))
      .filter((s) => FEEDBACK_STATUSES.includes(s));
    if (selectedStatuses.length === 0) {
      return { items: [], total: 0, periodLabel: bounds.label };
    }
    conditions.push(`status = ANY(${addParam(selectedStatuses)}::text[])`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countParams = [...params];
  const limitClause = limit ? `LIMIT ${addParam(limit)}` : '';

  const [dataResult, countResult] = await Promise.all([
    pool.query(
      `SELECT id, type, message, status, source, created_at
       FROM feedbacks
       ${whereClause}
       ORDER BY created_at DESC, id DESC
       ${limitClause}`,
      params
    ),
    limit
      ? pool.query(`SELECT COUNT(*)::int AS total FROM feedbacks ${whereClause}`, countParams)
      : null,
  ]);

  const items = dataResult.rows.map((row) => ({
    ...row,
    formatted_date: formatTashkentDateTime(row.created_at),
  }));
  const total = countResult ? countResult.rows[0]?.total || 0 : items.length;

  return { items, total, periodLabel: bounds.label };
}

/**
 * GET /api/admin/report-preview
 */
async function getReportPreview(req, res, next) {
  try {
    const { items, total, periodLabel } = await queryReportRows(req.query, {
      limit: REPORT_PREVIEW_LIMIT,
    });
    return res.json({
      items,
      total,
      shown: items.length,
      periodLabel,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/admin/export-excel
 */
async function exportExcel(req, res, next) {
  try {
    const { items, periodLabel } = await queryReportRows(req.query);
    const buffer = await generateFeedbackExcelBuffer({ items, periodLabel });
    const { isoDate } = getTashkentDateParts(new Date());
    const filename = `KIUF_Hisobot_${isoDate}.xlsx`;

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(buffer);
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/admin/settings
 */
async function getSettings(_req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT telegram_enabled, telegram_bot_token, telegram_chat_id, rate_limit_max,
              admin_username, admin_path, bot_api_enabled, bot_api_token_hint,
              telegram_admin_ids, rate_limit_window_minutes
       FROM settings
       WHERE id = 1`
    );
    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Sozlamalar topilmadi.',
      });
    }
    return res.json({
      success: true,
      settings: toPublicSettings(rows[0]),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PUT /api/admin/settings
 * Login, password and panel URL changes require the current password.
 * An empty telegram_bot_token or bot_api_token keeps the stored token unchanged.
 */
async function updateSettings(req, res, next) {
  try {
    const {
      oldPassword,
      newUsername,
      newPassword,
      newAdminPath,
      telegram_enabled,
      telegram_bot_token,
      telegram_chat_id,
      rate_limit_max,
      rate_limit_window_minutes,
      bot_api_enabled,
      bot_api_token,
      telegram_admin_ids,
    } = req.body || {};

    const { rows: currentRows } = await pool.query('SELECT * FROM settings WHERE id = 1');
    if (currentRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Sozlamalar topilmadi.',
      });
    }
    const current = currentRows[0];
    const fail = (message) => res.status(400).json({ success: false, message });

    const wantsUsername =
      typeof newUsername === 'string' &&
      newUsername.trim() !== '' &&
      newUsername.trim() !== current.admin_username;
    const wantsPassword = typeof newPassword === 'string' && newPassword.length > 0;
    const wantsAdminPath =
      typeof newAdminPath === 'string' &&
      newAdminPath.trim() !== '' &&
      newAdminPath.trim().toLowerCase() !== current.admin_path;

    let nextUsername = current.admin_username;
    let nextPasswordHash = current.admin_password_hash;
    let nextAdminPath = current.admin_path;

    if (wantsUsername || wantsPassword || wantsAdminPath) {
      if (typeof oldPassword !== 'string' || !oldPassword) {
        return fail('Login, parol yoki panel manzilini o‘zgartirish uchun joriy parolni kiriting.');
      }
      const matches = await bcrypt.compare(oldPassword, current.admin_password_hash);
      if (!matches) {
        return fail('Joriy parol noto‘g‘ri.');
      }
    }

    if (wantsUsername) {
      const candidate = newUsername.trim();
      if (!USERNAME_REGEX.test(candidate)) {
        return fail(
          'Login 3–50 ta belgidan iborat bo‘lishi va faqat lotin harflari, raqamlar hamda . _ @ - belgilaridan tashkil topishi kerak.'
        );
      }
      nextUsername = candidate;
    }

    if (wantsPassword) {
      if (newPassword.length < MIN_PASSWORD_LENGTH || newPassword.length > 128) {
        return fail(`Yangi parol ${MIN_PASSWORD_LENGTH} tadan 128 tagacha belgidan iborat bo‘lishi kerak.`);
      }
      if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
        return fail('Yangi parolda kamida bitta harf va bitta raqam bo‘lishi kerak.');
      }
      nextPasswordHash = await bcrypt.hash(newPassword, 12);
    }

    if (wantsAdminPath) {
      const candidate = newAdminPath.trim().toLowerCase();
      if (!isValidAdminPath(candidate)) {
        return fail(
          'Panel manzili 8–64 ta belgidan iborat bo‘lishi va faqat kichik lotin harflari, raqamlar hamda “-” belgisidan tashkil topishi kerak.'
        );
      }
      nextAdminPath = candidate;
    }

    const nextTelegramEnabled =
      typeof telegram_enabled === 'boolean' ? telegram_enabled : current.telegram_enabled;
    const nextTelegramToken =
      typeof telegram_bot_token === 'string' && telegram_bot_token.trim()
        ? telegram_bot_token.trim()
        : current.telegram_bot_token;
    const nextTelegramChatId =
      typeof telegram_chat_id === 'string' ? telegram_chat_id.trim() : current.telegram_chat_id;

    let nextRateLimit = current.rate_limit_max;
    if (rate_limit_max !== undefined && rate_limit_max !== null && rate_limit_max !== '') {
      const parsed = Number(rate_limit_max);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000) {
        return fail('Spam cheklovi 1 dan 1000 gacha butun son bo‘lishi kerak.');
      }
      nextRateLimit = parsed;
    }
    let nextRateWindow = current.rate_limit_window_minutes;
    if (
      rate_limit_window_minutes !== undefined &&
      rate_limit_window_minutes !== null &&
      rate_limit_window_minutes !== ''
    ) {
      const parsed = Number(rate_limit_window_minutes);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1440) {
        return fail('Spam cheklovi vaqti 1 dan 1440 daqiqagacha (24 soat) butun son bo‘lishi kerak.');
      }
      nextRateWindow = parsed;
    }

    let nextBotTokenHash = current.bot_api_token_hash;
    let nextBotTokenHint = current.bot_api_token_hint;
    if (typeof bot_api_token === 'string' && bot_api_token.trim()) {
      const candidate = bot_api_token.trim();
      if (!isValidBotToken(candidate)) {
        return fail('Murojaat boti tokeni noto‘g‘ri formatda. Uni @BotFather bergan ko‘rinishda kiriting.');
      }
      nextBotTokenHash = hashBotToken(candidate);
      nextBotTokenHint = getBotTokenHint(candidate);
    }
    const nextBotApiEnabled =
      typeof bot_api_enabled === 'boolean' ? bot_api_enabled : current.bot_api_enabled;
    if (nextBotApiEnabled && !nextBotTokenHash) {
      return fail('Bot orqali murojaat qabul qilishni yoqish uchun bot tokenini kiriting.');
    }

    let nextAdminIds = current.telegram_admin_ids;
    if (typeof telegram_admin_ids === 'string') {
      const ids = parseAdminIds(telegram_admin_ids);
      if (!ids) {
        return fail('Telegram ID faqat raqamlardan iborat bo‘lishi kerak. Bir nechta ID ni vergul bilan ajrating (20 tagacha).');
      }
      nextAdminIds = ids.join(', ');
    }
    if (nextTelegramEnabled && nextTelegramToken) {
      if (!canUseActions(nextTelegramToken, nextBotTokenHash)) {
        return fail('Guruhga xabar yuboruvchi bot va murojaat qabul qiluvchi bot har xil bo‘lishi kerak.');
      }
      if (!current.telegram_enabled || nextTelegramToken !== current.telegram_bot_token) {
        try {
          await assertBotCanPoll(nextTelegramToken);
        } catch (err) {
          return fail(`Telegram xabarnomalarini yoqib bo‘lmadi: ${err.message}`);
        }
      }
    }

    // Changing credentials invalidates every previously issued session token
    const credentialsChanged = wantsUsername || wantsPassword;
    const nextTokenVersion = credentialsChanged ? current.token_version + 1 : current.token_version;

    const { rows: updatedRows } = await pool.query(
      `UPDATE settings
       SET admin_username = $1,
           admin_password_hash = $2,
           admin_path = $3,
           token_version = $4,
           telegram_enabled = $5,
           telegram_bot_token = $6,
           telegram_chat_id = $7,
           rate_limit_max = $8,
           bot_api_enabled = $9,
           bot_api_token_hash = $10,
           bot_api_token_hint = $11,
           telegram_admin_ids = $12,
           rate_limit_window_minutes = $13
       WHERE id = 1
       RETURNING telegram_enabled, telegram_bot_token, telegram_chat_id, rate_limit_max,
                 admin_username, admin_path, bot_api_enabled, bot_api_token_hint,
                 telegram_admin_ids, rate_limit_window_minutes`,
      [
        nextUsername,
        nextPasswordHash,
        nextAdminPath,
        nextTokenVersion,
        nextTelegramEnabled,
        nextTelegramToken,
        nextTelegramChatId,
        nextRateLimit,
        nextBotApiEnabled,
        nextBotTokenHash,
        nextBotTokenHint,
        nextAdminIds,
        nextRateWindow,
      ]
    );

    applyRateLimitSettings({ max: nextRateLimit, windowMinutes: nextRateWindow });
    setCachedAdminPath(nextAdminPath);
    await refreshTelegramActions();

    const changes = [];
    if (wantsUsername) changes.push('login');
    if (wantsPassword) changes.push('parol');
    if (wantsAdminPath) changes.push('panel manzili');

    return res.json({
      success: true,
      message: changes.length
        ? `Sozlamalar saqlandi. O‘zgartirildi: ${changes.join(', ')}.`
        : 'Sozlamalar muvaffaqiyatli yangilandi!',
      settings: toPublicSettings(updatedRows[0]),
      token: credentialsChanged ? signAdminToken(nextTokenVersion) : undefined,
      adminPathChanged: wantsAdminPath,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/admin/settings/test-telegram
 */
async function testTelegram(req, res) {
  try {
    const token = req.body?.telegram_bot_token;
    const chatId = req.body?.telegram_chat_id;
    await sendTestTelegramMessage({ token, chatId });
    return res.json({
      success: true,
      message: 'Test xabarnoma Telegramga muvaffaqiyatli yuborildi!',
    });
  } catch (err) {
    return res.status(400).json({
      success: false,
      message: `Telegram xatosi: ${err.message}`,
    });
  }
}

module.exports = {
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
};
