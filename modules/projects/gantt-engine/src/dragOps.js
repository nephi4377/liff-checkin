/**
 * 拖拉純運算：只改預排（planned）；最短 1 天；允許落在假日（不攔）。
 */

import { addCalendarDays, calendarDaysInclusive, parseDate } from './dateUtils.js';
import { clampRowDates } from './scheduleModel.js';

/**
 * @typedef {'move'|'resize-left'|'resize-right'} DragMode
 */

/**
 * 拖整條：開始／結束一起平移，日曆天數不變。
 * @param {import('./scheduleModel.js').GanttRow} row
 * @param {number} deltaDays 日曆天位移（可負）
 */
export function moveBar(row, deltaDays) {
  const delta = Number(deltaDays) || 0;
  if (!row.plannedStart || !row.plannedEnd || delta === 0) {
    return clampRowDates({ ...row });
  }
  return clampRowDates({
    ...row,
    plannedStart: addCalendarDays(row.plannedStart, delta),
    plannedEnd: addCalendarDays(row.plannedEnd, delta),
  });
}

/**
 * 拖左端：只改開始日；結束日不動；最短 1 天。
 * @param {import('./scheduleModel.js').GanttRow} row
 * @param {string} newStart YYYY-MM-DD
 */
export function resizeLeft(row, newStart) {
  if (!parseDate(newStart) || !row.plannedEnd) return clampRowDates({ ...row });
  let start = newStart;
  if (start > row.plannedEnd) start = row.plannedEnd;
  return clampRowDates({ ...row, plannedStart: start });
}

/**
 * 拖右端：只改結束日；開始日不動；最短 1 天。
 * @param {import('./scheduleModel.js').GanttRow} row
 * @param {string} newEnd YYYY-MM-DD
 */
export function resizeRight(row, newEnd) {
  if (!parseDate(newEnd) || !row.plannedStart) return clampRowDates({ ...row });
  let end = newEnd;
  if (end < row.plannedStart) end = row.plannedStart;
  return clampRowDates({ ...row, plannedEnd: end });
}

/**
 * 依拖拉模式套用新日期（像素／格數轉成日期後呼叫）。
 * @param {import('./scheduleModel.js').GanttRow} row
 * @param {DragMode} mode
 * @param {{ deltaDays?: number, newStart?: string, newEnd?: string }} payload
 */
export function applyDrag(row, mode, payload = {}) {
  if (mode === 'move') return moveBar(row, payload.deltaDays || 0);
  if (mode === 'resize-left') return resizeLeft(row, payload.newStart || row.plannedStart);
  if (mode === 'resize-right') return resizeRight(row, payload.newEnd || row.plannedEnd);
  return clampRowDates({ ...row });
}

/**
 * 結束日是否改變（決定要不要連動）。
 * 拖左端只改開始 → 不連動。
 */
export function didEndChange(before, after) {
  return (before?.plannedEnd || '') !== (after?.plannedEnd || '');
}

/**
 * 直接輸入預排起迄（拖不順時的保底）；最短 1 天。
 * @param {import('./scheduleModel.js').GanttRow} row
 * @param {string} start
 * @param {string} end
 */
export function setPlannedDates(row, start, end) {
  let s = start;
  let e = end;
  if (!parseDate(s) && parseDate(e)) s = e;
  if (!parseDate(e) && parseDate(s)) e = s;
  if (!parseDate(s) || !parseDate(e)) return clampRowDates({ ...row });
  if (s > e) e = s;
  return clampRowDates({ ...row, plannedStart: s, plannedEnd: e });
}

/**
 * 結束日的日曆天位移（after.end - before.end）。
 */
export function endDateDeltaDays(before, after) {
  if (!before?.plannedEnd || !after?.plannedEnd) return 0;
  const days = calendarDaysInclusive(
    before.plannedEnd < after.plannedEnd ? before.plannedEnd : after.plannedEnd,
    before.plannedEnd < after.plannedEnd ? after.plannedEnd : before.plannedEnd
  );
  if (days == null) return 0;
  const signed = after.plannedEnd >= before.plannedEnd ? days - 1 : -(days - 1);
  return signed;
}
