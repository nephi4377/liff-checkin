/**
 * 時間軸範圍：不以專案起迄綁死；最早開始往前、最晚結束往後各留 padDays。
 */

import { addCalendarDays, parseDate, todayStr } from './dateUtils.js';

/**
 * @param {Array<{ plannedStart?: string, plannedEnd?: string, actualStart?: string|null, actualEnd?: string|null }>} rows
 * @param {{ padDays?: number, now?: Date }} [opts]
 * @returns {{ start: string, end: string }}
 */
export function computeTimelineRange(rows, opts = {}) {
  const padDays = opts.padDays ?? 14;
  const today = todayStr(opts.now);
  let min = null;
  let max = null;

  for (const r of rows || []) {
    for (const key of ['plannedStart', 'plannedEnd', 'actualStart', 'actualEnd']) {
      const v = r[key];
      if (!v || !parseDate(v)) continue;
      if (min === null || v < min) min = v;
      if (max === null || v > max) max = v;
    }
  }

  if (min === null) min = today;
  if (max === null) max = today;
  if (max < min) max = min;

  return {
    start: addCalendarDays(min, -padDays),
    end: addCalendarDays(max, padDays),
  };
}

/**
 * 拖到邊緣時延長時間軸。
 * @param {{ start: string, end: string }} range
 * @param {string} focusDate
 * @param {{ edgePadDays?: number, extendBy?: number }} [opts]
 */
export function extendTimelineIfNeeded(range, focusDate, opts = {}) {
  const edgePadDays = opts.edgePadDays ?? 3;
  const extendBy = opts.extendBy ?? 14;
  if (!parseDate(focusDate)) return { ...range, extended: false };

  let { start, end } = range;
  let extended = false;

  const nearStart = addCalendarDays(start, edgePadDays);
  const nearEnd = addCalendarDays(end, -edgePadDays);

  if (focusDate <= nearStart) {
    start = addCalendarDays(start, -extendBy);
    extended = true;
  }
  if (focusDate >= nearEnd) {
    end = addCalendarDays(end, extendBy);
    extended = true;
  }
  return { start, end, extended };
}

/**
 * 日／週／月格寬建議（px）。
 * @param {'day'|'week'|'month'} zoom
 */
export function dayWidthForZoom(zoom) {
  if (zoom === 'week') return 18;
  if (zoom === 'month') return 6;
  return 40; // day
}
