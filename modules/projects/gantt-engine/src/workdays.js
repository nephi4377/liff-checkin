/**
 * 工作天：週六算上班；週日＋國定假日跳過。
 */

import { parseDate, formatDate, addCalendarDays, dayOfWeek, calendarDaysInclusive } from './dateUtils.js';
import { buildHolidaySet } from './holidays.js';

/**
 * @param {string} dateStr
 * @param {Set<string>|Iterable<string>|null} [holidays]
 */
export function isNonWorkingDay(dateStr, holidays = null) {
  const dow = dayOfWeek(dateStr);
  if (dow === null) return false;
  if (dow === 0) return true; // 週日
  const set = holidays instanceof Set ? holidays : buildHolidaySet(holidays);
  return set.has(dateStr);
}

/**
 * @param {string} dateStr
 * @param {Set<string>|Iterable<string>|null} [holidays]
 */
export function isWorkingDay(dateStr, holidays = null) {
  return !isNonWorkingDay(dateStr, holidays);
}

/**
 * 從 dateStr 往前／往後移動 workdayDelta 個工作天（可為負）。
 * 起點當天若不是工作天，仍從該日曆日開始數。
 * @param {string} dateStr
 * @param {number} workdayDelta
 * @param {Set<string>|Iterable<string>|null} [holidays]
 */
export function addWorkdays(dateStr, workdayDelta, holidays = null) {
  if (!parseDate(dateStr)) return null;
  const delta = Number(workdayDelta);
  if (!Number.isFinite(delta) || delta === 0) return dateStr;
  const set = holidays instanceof Set ? holidays : buildHolidaySet(holidays);
  const step = delta > 0 ? 1 : -1;
  let remaining = Math.abs(delta);
  let cur = dateStr;
  while (remaining > 0) {
    cur = addCalendarDays(cur, step);
    if (isWorkingDay(cur, set)) remaining -= 1;
  }
  return cur;
}

/**
 * 兩日之間的工作天數（不含起點、含終點？）——連動時用「平移相同工作天數」。
 * 這裡定義：從 start 走到 end 需要經過幾個工作天（end 相對 start 的工作天位移）。
 * 例：週五→下週一 = +1（若中間週日假日被跳過，實際日曆差可能更大）。
 * @param {string} start
 * @param {string} end
 * @param {Set<string>|Iterable<string>|null} [holidays]
 */
export function workdayDeltaBetween(start, end, holidays = null) {
  const a = parseDate(start);
  const b = parseDate(end);
  if (!a || !b) return null;
  if (a.getTime() === b.getTime()) return 0;
  const set = holidays instanceof Set ? holidays : buildHolidaySet(holidays);
  const forward = b > a;
  const step = forward ? 1 : -1;
  let count = 0;
  let cur = start;
  while (cur !== end) {
    cur = addCalendarDays(cur, step);
    if (isWorkingDay(cur, set)) count += 1;
  }
  return forward ? count : -count;
}

/**
 * 區間內工作天數（含頭含尾，只計工作日）。
 * @param {string} start
 * @param {string} end
 * @param {Set<string>|Iterable<string>|null} [holidays]
 */
export function workdaysInclusive(start, end, holidays = null) {
  const cal = calendarDaysInclusive(start, end);
  if (cal === null) return null;
  const set = holidays instanceof Set ? holidays : buildHolidaySet(holidays);
  let n = 0;
  let cur = start;
  for (let i = 0; i < cal; i++) {
    if (isWorkingDay(cur, set)) n += 1;
    if (i < cal - 1) cur = addCalendarDays(cur, 1);
  }
  return n;
}

export { formatDate, parseDate };
