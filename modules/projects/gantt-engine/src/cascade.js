/**
 * 連動與重疊預覽（純函式）。
 *
 * 預設連動：被拖那條「舊結束日之後才開始」的工種，整條平移相同工作天數。
 * 在被拖期間內才開始的重疊項：預設不連動，預覽可勾選。
 * 只改開始日（拖左端）→ 不連動。
 */

import { addCalendarDays } from './dateUtils.js';
import { addWorkdays, workdayDeltaBetween } from './workdays.js';
import { moveBar, didEndChange } from './dragOps.js';
import { cloneRows } from './scheduleModel.js';

/** @typedef {'cascade'|'none'|'same-trade'} CascadeMode */

/**
 * @param {import('./scheduleModel.js').GanttRow} draggedBefore
 * @param {import('./scheduleModel.js').GanttRow} draggedAfter
 * @param {import('./scheduleModel.js').GanttRow[]} allRows
 * @param {{
 *   cascadeMode?: CascadeMode,
 *   holidays?: Set<string>|null,
 *   includeOverlapIds?: string[],
 * }} [opts]
 */
export function buildCascadePreview(draggedBefore, draggedAfter, allRows, opts = {}) {
  const cascadeMode = opts.cascadeMode || 'cascade';
  const holidays = opts.holidays || null;
  const includeOverlapIds = new Set(opts.includeOverlapIds || []);

  const endChanged = didEndChange(draggedBefore, draggedAfter);
  const workDelta = endChanged
    ? workdayDeltaBetween(draggedBefore.plannedEnd, draggedAfter.plannedEnd, holidays) || 0
    : 0;

  /** @type {object[]} */
  const changes = [];
  /** @type {object[]} */
  const overlapCandidates = [];

  const periodStart = draggedBefore.plannedStart;
  const periodEnd = draggedBefore.plannedEnd;

  for (const row of allRows) {
    if (row.id === draggedBefore.id) {
      changes.push({
        id: row.id,
        kind: 'dragged',
        before: { plannedStart: draggedBefore.plannedStart, plannedEnd: draggedBefore.plannedEnd },
        after: { plannedStart: draggedAfter.plannedStart, plannedEnd: draggedAfter.plannedEnd },
        selected: true,
      });
      continue;
    }
    if (!row.plannedStart || !row.plannedEnd) continue;

    const startsAfterDraggedEnd = row.plannedStart > periodEnd;
    const startsInsidePeriod =
      row.plannedStart >= periodStart && row.plannedStart <= periodEnd;

    if (startsInsidePeriod && !startsAfterDraggedEnd) {
      // 重疊項：預設列出供勾選，不自動連動
      const selected = includeOverlapIds.has(row.id);
      const willMove = endChanged && workDelta !== 0 && selected;
      overlapCandidates.push({
        id: row.id,
        trade: row.trade,
        name: row.name,
        before: { plannedStart: row.plannedStart, plannedEnd: row.plannedEnd },
        after: willMove
          ? shiftRowByWorkdays(row, workDelta, holidays)
          : { plannedStart: row.plannedStart, plannedEnd: row.plannedEnd },
        selected,
        kind: 'overlap',
      });
      continue;
    }

    if (!endChanged || workDelta === 0 || cascadeMode === 'none') continue;

    let shouldCascade = false;
    if (cascadeMode === 'cascade' && startsAfterDraggedEnd) shouldCascade = true;
    if (
      cascadeMode === 'same-trade' &&
      startsAfterDraggedEnd &&
      row.trade === draggedBefore.trade
    ) {
      shouldCascade = true;
    }

    if (shouldCascade) {
      const after = shiftRowByWorkdays(row, workDelta, holidays);
      changes.push({
        id: row.id,
        kind: 'cascade',
        before: { plannedStart: row.plannedStart, plannedEnd: row.plannedEnd },
        after,
        selected: true,
      });
    }
  }

  return {
    endChanged,
    workDelta,
    changes,
    overlapCandidates,
    draggedId: draggedBefore.id,
  };
}

function shiftRowByWorkdays(row, workDelta, holidays) {
  if (!workDelta) {
    return { plannedStart: row.plannedStart, plannedEnd: row.plannedEnd };
  }
  // 用工作天位移起點，再以相同日曆天數還原結束日
  const calLen =
    Math.round(
      (Date.parse(row.plannedEnd + 'T00:00:00') - Date.parse(row.plannedStart + 'T00:00:00')) /
        86400000
    ) + 1;
  const newStart = addWorkdays(row.plannedStart, workDelta, holidays);
  const newEnd = addCalendarDays(newStart, calLen - 1);
  return { plannedStart: newStart, plannedEnd: newEnd };
}

/**
 * 套用預覽結果到列陣列。
 * @param {import('./scheduleModel.js').GanttRow[]} rows
 * @param {ReturnType<typeof buildCascadePreview>} preview
 * @param {{ includeOverlapIds?: string[] }} [opts]
 */
export function applyCascadePreview(rows, preview, opts = {}) {
  const includeOverlapIds = new Set(opts.includeOverlapIds || []);
  const holidays = opts.holidays || null;
  const byId = new Map();
  for (const c of preview.changes) {
    if (c.selected) byId.set(c.id, c.after);
  }
  for (const o of preview.overlapCandidates) {
    if (includeOverlapIds.has(o.id) || o.selected) {
      const src = rows.find((r) => r.id === o.id);
      if (src && preview.workDelta) {
        byId.set(o.id, shiftRowByWorkdays(src, preview.workDelta, holidays));
      } else if (o.after) {
        byId.set(o.id, o.after);
      }
    }
  }

  return cloneRows(rows).map((r) => {
    const after = byId.get(r.id);
    if (!after) return r;
    return { ...r, plannedStart: after.plannedStart, plannedEnd: after.plannedEnd };
  });
}

/**
 * 便捷：拖完一條後直接算完整結果（含預設連動、不含重疊勾選）。
 */
export function cascadeAfterDrag(draggedBefore, draggedAfter, allRows, opts = {}) {
  const preview = buildCascadePreview(draggedBefore, draggedAfter, allRows, opts);
  const next = applyCascadePreview(allRows, preview, {
    includeOverlapIds: opts.includeOverlapIds || [],
    holidays: opts.holidays || null,
  });
  // 確保被拖那一條用 draggedAfter
  return next.map((r) =>
    r.id === draggedAfter.id
      ? {
          ...r,
          plannedStart: draggedAfter.plannedStart,
          plannedEnd: draggedAfter.plannedEnd,
        }
      : r
  );
}

/**
 * 全案預計完工日是否被超過：只警告，不自動改。
 * @param {import('./scheduleModel.js').GanttRow[]} rows
 * @param {string|null|undefined} projectEndDate
 * @returns {{ exceeded: boolean, latestEnd: string|null, projectEnd: string|null }}
 */
export function checkProjectEndWarning(rows, projectEndDate) {
  const projectEnd = projectEndDate && String(projectEndDate).split('T')[0];
  let latestEnd = null;
  for (const r of rows || []) {
    const e = r.plannedEnd;
    if (!e) continue;
    if (latestEnd === null || e > latestEnd) latestEnd = e;
  }
  if (!projectEnd || !latestEnd) {
    return { exceeded: false, latestEnd, projectEnd: projectEnd || null };
  }
  return { exceeded: latestEnd > projectEnd, latestEnd, projectEnd };
}

export { moveBar };
