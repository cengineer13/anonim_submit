const TIMEZONE = 'Asia/Tashkent';

const dateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIMEZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const dateOnlyFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIMEZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/**
 * Formats a Date/timestamp in Asia/Tashkent (GMT+5) as "DD.MM.YYYY, HH:mm".
 */
function formatTashkentDateTime(dateInput) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '';

  const parts = dateTimeFormatter.formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${map.day}.${map.month}.${map.year}, ${hour}:${map.minute}`;
}

/**
 * Returns { year, month, day, isoDate } in Asia/Tashkent for a given Date.
 */
function getTashkentDateParts(dateInput = new Date()) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const parts = dateOnlyFormatter.formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    yearStr: map.year,
    monthStr: map.month,
    dayStr: map.day,
    isoDate: `${map.year}-${map.month}-${map.day}`,
    formattedDate: `${map.day}.${map.month}.${map.year}`,
  };
}

/**
 * Validates whether a string is a real calendar date in YYYY-MM-DD format.
 */
function isValidIsoDate(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() + 1 === m &&
    check.getUTCDate() === d
  );
}

/**
 * Converts a YYYY-MM-DD date string to start-of-day TIMESTAMPTZ in GMT+5.
 */
function toTashkentStartOfDay(isoDate) {
  if (!isValidIsoDate(isoDate)) return null;
  return `${isoDate}T00:00:00.000+05:00`;
}

/**
 * Converts a YYYY-MM-DD date string to end-of-day TIMESTAMPTZ in GMT+5.
 */
function toTashkentEndOfDay(isoDate) {
  if (!isValidIsoDate(isoDate)) return null;
  return `${isoDate}T23:59:59.999+05:00`;
}

/**
 * Computes PostgreSQL TIMESTAMPTZ boundaries for daily, monthly, yearly, custom, or all periods in Asia/Tashkent.
 */
function getPeriodBounds({ period = 'all', startDate, endDate } = {}) {
  const nowParts = getTashkentDateParts(new Date());

  switch (period) {
    case 'daily': {
      return {
        start: toTashkentStartOfDay(nowParts.isoDate),
        end: toTashkentEndOfDay(nowParts.isoDate),
        label: `Kunlik (${nowParts.formattedDate})`,
      };
    }
    case 'monthly': {
      const lastDay = new Date(Date.UTC(nowParts.year, nowParts.month, 0)).getUTCDate();
      const firstIso = `${nowParts.yearStr}-${nowParts.monthStr}-01`;
      const lastIso = `${nowParts.yearStr}-${nowParts.monthStr}-${String(lastDay).padStart(2, '0')}`;
      return {
        start: toTashkentStartOfDay(firstIso),
        end: toTashkentEndOfDay(lastIso),
        label: `Oylik (${nowParts.monthStr}.${nowParts.yearStr})`,
      };
    }
    case 'yearly': {
      return {
        start: toTashkentStartOfDay(`${nowParts.yearStr}-01-01`),
        end: toTashkentEndOfDay(`${nowParts.yearStr}-12-31`),
        label: `Yillik (${nowParts.yearStr}-yil)`,
      };
    }
    case 'custom': {
      const validStart = isValidIsoDate(startDate) ? startDate : null;
      const validEnd = isValidIsoDate(endDate) ? endDate : null;
      if (!validStart && !validEnd) {
        return { start: null, end: null, label: 'Barcha davr' };
      }
      const effectiveStart = validStart || validEnd;
      const effectiveEnd = validEnd || validStart;
      const [s, e] =
        effectiveStart <= effectiveEnd
          ? [effectiveStart, effectiveEnd]
          : [effectiveEnd, effectiveStart];
      return {
        start: toTashkentStartOfDay(s),
        end: toTashkentEndOfDay(e),
        label: `Tanlangan davr (${s.split('-').reverse().join('.')} – ${e.split('-').reverse().join('.')})`,
      };
    }
    case 'all':
    default: {
      return {
        start: null,
        end: null,
        label: 'Barcha davr',
      };
    }
  }
}

module.exports = {
  TIMEZONE,
  formatTashkentDateTime,
  getTashkentDateParts,
  isValidIsoDate,
  toTashkentStartOfDay,
  toTashkentEndOfDay,
  getPeriodBounds,
};
