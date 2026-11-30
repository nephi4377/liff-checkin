/**
 * 純日期工具（本地日曆日，不含時區漂移）。
 * 一律用 YYYY-MM-DD 字串當對外格式。
 */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** @param {string} s */
export function isValidDateStr(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = parseDate(s);
  return d !== null && formatDate(d) === s;
}

/**
 * @param {string} s YYYY-MM-DD
 * @returns {Date|null} 本地午夜
 */
export function parseDate(s) {
  if (typeof s !== 'string') return null;
  const m = DATE_RE.exec(s.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const day = Number(m[3]);
  const d = new Date(y, mo, day);
  if (d.getFullYear() !== y || d.getMonth() !== mo || d.getDate() !== day) return null;
  d.setHours(0, 0, 0, 0);
  return d;
}

/** @param {Date} d */
export function formatDate(d) {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** @param {string|Date} a @param {string|Date} b */
export function compareDates(a, b) {
  const da = typeof a === 'string' ? parseDate(a) : a;
  const db = typeof b === 'string' ? parseDate(b) : b;
  if (!da || !db) return NaN;
  return da.getTime() - db.getTime();
}

/**
 * 含頭含尾的日曆天數（假日也算）。例：11/25～12/27 = 33。
 * @param {string} start
 * @param {string} end
 */
export function calendarDaysInclusive(start, end) {
  const a = parseDate(start);
  const b = parseDate(end);
  if (!a || !b) return null;
  if (b < a) return null;
  return Math.round((b - a) / 86400000) + 1;
}

/**
 * @param {string} dateStr
 * @param {number} deltaDays 可為負
 */
export function addCalendarDays(dateStr, deltaDays) {
  const d = parseDate(dateStr);
  if (!d) return null;
  d.setDate(d.getDate() + Number(deltaDays));
  return formatDate(d);
}

/** @param {string} dateStr */
export function dayOfWeek(dateStr) {
  const d = parseDate(dateStr);
  return d ? d.getDay() : null; // 0=日 … 6=六
}

/**
 * 產生 [start, end] 之間每一天（含頭含尾）。
 * @param {string} start
 * @param {string} end
 * @returns {string[]}
 */
export function eachDateInclusive(start, end) {
  const a = parseDate(start);
  const b = parseDate(end);
  if (!a || !b || b < a) return [];
  const out = [];
  const cur = new Date(a);
  while (cur <= b) {
    out.push(formatDate(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

/** 今天（本地）YYYY-MM-DD */
export function todayStr(now = new Date()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return formatDate(d);
}
