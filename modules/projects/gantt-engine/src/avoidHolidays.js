/**
 * 「避開假日」選項（不強制）：把起迄往後推到工作日。
 * 週日＋國定假日視為非工作日；週六仍算上班。
 */

import { parseDate, calendarDaysInclusive, addCalendarDays } from './dateUtils.js';
import { isNonWorkingDay, addWorkdays, isWorkingDay } from './workdays.js';
import { clampRowDates } from './scheduleModel.js';

/**
 * 若 date 是非工作日，往後推到下一個工作日（當天已是工作日則不動）。
 * @param {string} dateStr
 * @param {Set<string>|Iterable<string>|null} [holidays]
 */
export function nextWorkingDayOnOrAfter(dateStr, holidays = null) {
  if (!parseDate(dateStr)) return dateStr;
  if (isWorkingDay(dateStr, holidays)) return dateStr;
  return addWorkdays(dateStr, 1, holidays);
}

/**
 * 套用「避開假日」：起日若落假日／週日則往後推；保留原日曆天數再校正結束日。
 * @param {import('./scheduleModel.js').GanttRow} row
 * @param {Set<string>|Iterable<string>|null} [holidays]
 * @param {{ enabled?: boolean }} [opts]
 */
export function applyAvoidHolidaysToRow(row, holidays = null, opts = {}) {
  if (!opts.enabled) return clampRowDates({ ...row });
  if (!row?.plannedStart || !row?.plannedEnd) return clampRowDates({ ...row });
  const cal = calendarDaysInclusive(row.plannedStart, row.plannedEnd) || 1;
  const start = nextWorkingDayOnOrAfter(row.plannedStart, holidays);
  let end = addCalendarDays(start, cal - 1);
  if (isNonWorkingDay(end, holidays)) {
    end = nextWorkingDayOnOrAfter(end, holidays);
  }
  if (end < start) end = start;
  return clampRowDates({ ...row, plannedStart: start, plannedEnd: end });
}

/**
 * 對 preview.changes 裡每筆 after 套用避開假日（enabled 時）。
 * @param {object} preview
 * @param {Set<string>|Iterable<string>|null} holidays
 * @param {{ enabled?: boolean }} [opts]
 */
export function applyAvoidHolidaysToPreview(preview, holidays = null, opts = {}) {
  if (!opts.enabled || !preview?.changes?.length) return preview;
  return {
    ...preview,
    changes: preview.changes.map((c) => ({
      ...c,
      after: applyAvoidHolidaysToRow(c.after, holidays, { enabled: true }),
    })),
  };
}
