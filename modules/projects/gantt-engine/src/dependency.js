/**
 * 任務依賴（Finish-to-Start）與循環偵測、連動順延（純函式）。
 *
 * FS：後續任務須在前置「完成日之後」才開始；連動時依工作天平移。
 * 未設前置的任務不受影響（向後相容）。
 */

import { addCalendarDays } from './dateUtils.js';
import { addWorkdays, workdayDeltaBetween } from './workdays.js';
import { cloneRows } from './scheduleModel.js';
import { didEndChange } from './dragOps.js';

/**
 * @param {import('./scheduleModel.js').GanttRow[]} rows
 * @returns {Map<string, string[]>} successorId → predecessorIds
 */
export function buildPredMap(rows) {
  const map = new Map();
  for (const r of rows || []) {
    const preds = normalizePredIds(r.predecessorIds);
    if (preds.length) map.set(r.id, preds);
  }
  return map;
}

/** @param {unknown} v @returns {string[]} */
export function normalizePredIds(v) {
  if (!v) return [];
  if (Array.isArray(v)) {
    return [...new Set(v.map((x) => String(x || '').trim()).filter(Boolean))];
  }
  const s = String(v).trim();
  if (!s) return [];
  return [...new Set(s.split(/[,;|]/).map((x) => x.trim()).filter(Boolean))];
}

/**
 * 若把 predecessorId 設到 rowId，會不會形成循環？
 * @returns {{ ok: true } | { ok: false, message: string, path: string[] }}
 */
export function wouldCreateCycle(rows, rowId, predecessorId) {
  if (!rowId || !predecessorId) return { ok: true };
  if (rowId === predecessorId) {
    return {
      ok: false,
      message: '不能把自己設成自己的前置任務',
      path: [rowId],
    };
  }
  const byId = new Map((rows || []).map((r) => [r.id, r]));
  if (!byId.has(rowId) || !byId.has(predecessorId)) {
    return { ok: true };
  }

  // 從「即將成為前置」往它的前置鏈走；若碰到 rowId → 循環
  // （等同：rowId 已是 predecessorId 的祖先／間接後續）
  const seen = new Set();
  const stack = [{ id: predecessorId, trail: [predecessorId] }];
  while (stack.length) {
    const { id, trail } = stack.pop();
    if (id === rowId) {
      return {
        ok: false,
        message: '這樣會形成循環依賴（A 依賴 B、B 又繞回 A），請改選其他前置',
        path: trail,
      };
    }
    if (seen.has(id)) continue;
    seen.add(id);
    for (const p of normalizePredIds(byId.get(id)?.predecessorIds)) {
      stack.push({ id: p, trail: [...trail, p] });
    }
  }
  return { ok: true };
}

/**
 * 設定單一前置（FS）。空字串／null 清除。
 * @returns {{ ok: true, rows: import('./scheduleModel.js').GanttRow[] } | { ok: false, message: string, rows: import('./scheduleModel.js').GanttRow[] }}
 */
export function setPredecessor(rows, rowId, predecessorId) {
  const list = cloneRows(rows || []);
  const pred = predecessorId ? String(predecessorId).trim() : '';
  if (pred) {
    const cycle = wouldCreateCycle(list, rowId, pred);
    if (!cycle.ok) {
      return { ok: false, message: cycle.message, rows: list };
    }
  }
  return {
    ok: true,
    rows: list.map((r) =>
      r.id === rowId ? { ...r, predecessorIds: pred ? [pred] : [] } : r
    ),
  };
}

/**
 * 直接後續：誰把 fromId 列在 predecessorIds
 * @param {import('./scheduleModel.js').GanttRow[]} rows
 * @param {string} fromId
 */
export function directSuccessors(rows, fromId) {
  return (rows || []).filter((r) => normalizePredIds(r.predecessorIds).includes(fromId));
}

/**
 * 遞迴後續（含間接），拓樸順序（先近後遠）
 * @param {import('./scheduleModel.js').GanttRow[]} rows
 * @param {string} fromId
 */
export function transitiveSuccessors(rows, fromId) {
  const result = [];
  const seen = new Set();
  const queue = [fromId];
  while (queue.length) {
    const cur = queue.shift();
    for (const s of directSuccessors(rows, cur)) {
      if (seen.has(s.id) || s.id === fromId) continue;
      seen.add(s.id);
      result.push(s);
      queue.push(s.id);
    }
  }
  return result;
}

/**
 * 依賴邊清單（畫連線用）
 * @returns {{ fromId: string, toId: string }[]}
 */
export function listDependencyEdges(rows) {
  const edges = [];
  for (const r of rows || []) {
    for (const p of normalizePredIds(r.predecessorIds)) {
      edges.push({ fromId: p, toId: r.id });
    }
  }
  return edges;
}

/**
 * 依 FS 依賴連動：前置結束日變動時，整批順延後續（工作天）。
 * @param {import('./scheduleModel.js').GanttRow} before
 * @param {import('./scheduleModel.js').GanttRow} after
 * @param {import('./scheduleModel.js').GanttRow[]} allRows
 * @param {{ holidays?: Set<string>|null, enabled?: boolean }} [opts]
 * @returns {{
 *   endChanged: boolean,
 *   workDelta: number,
 *   changes: object[],
 *   overlapCandidates: object[],
 *   draggedId: string,
 * }}
 */
export function buildDependencyCascadePreview(before, after, allRows, opts = {}) {
  const enabled = opts.enabled !== false;
  const holidays = opts.holidays || null;
  const endChanged = didEndChange(before, after);
  const workDelta = endChanged
    ? workdayDeltaBetween(before.plannedEnd, after.plannedEnd, holidays) || 0
    : 0;

  /** @type {object[]} */
  const changes = [
    {
      id: before.id,
      kind: 'dragged',
      before: { plannedStart: before.plannedStart, plannedEnd: before.plannedEnd },
      after: { plannedStart: after.plannedStart, plannedEnd: after.plannedEnd },
      selected: true,
    },
  ];

  if (!enabled || !endChanged || workDelta === 0) {
    return {
      endChanged,
      workDelta,
      changes,
      overlapCandidates: [],
      draggedId: before.id,
      kind: 'dependency',
    };
  }

  // 先把被拖那條套進暫存列，再依依賴鏈順延
  let working = cloneRows(allRows).map((r) =>
    r.id === after.id
      ? { ...r, plannedStart: after.plannedStart, plannedEnd: after.plannedEnd }
      : r
  );

  const successors = transitiveSuccessors(working, before.id);
  for (const succ of successors) {
    const shifted = shiftRowByWorkdays(succ, workDelta, holidays);
    const enforced = enforceFinishToStart(working, { ...succ, ...shifted }, holidays);
    changes.push({
      id: succ.id,
      kind: 'cascade',
      before: { plannedStart: succ.plannedStart, plannedEnd: succ.plannedEnd },
      after: {
        plannedStart: enforced.plannedStart,
        plannedEnd: enforced.plannedEnd,
      },
      selected: true,
    });
    working = working.map((r) =>
      r.id === succ.id
        ? { ...r, plannedStart: enforced.plannedStart, plannedEnd: enforced.plannedEnd }
        : r
    );
  }

  return {
    endChanged,
    workDelta,
    changes,
    overlapCandidates: [],
    draggedId: before.id,
    kind: 'dependency',
  };
}

/**
 * 僅改日期欄位時：若該列是別人的前置且連動開，順延後續。
 */
export function cascadeAfterDateEdit(rowId, rowsBefore, rowsAfterEdit, opts = {}) {
  const before = (rowsBefore || []).find((r) => r.id === rowId);
  const after = (rowsAfterEdit || []).find((r) => r.id === rowId);
  if (!before || !after) return cloneRows(rowsAfterEdit || []);
  const preview = buildDependencyCascadePreview(before, after, rowsBefore, opts);
  return applyDependencyCascadePreview(rowsAfterEdit, preview);
}

/**
 * @param {import('./scheduleModel.js').GanttRow[]} rows
 * @param {ReturnType<typeof buildDependencyCascadePreview>} preview
 */
export function applyDependencyCascadePreview(rows, preview) {
  const byId = new Map();
  for (const c of preview.changes || []) {
    if (c.selected !== false) byId.set(c.id, c.after);
  }
  return cloneRows(rows || []).map((r) => {
    const after = byId.get(r.id);
    if (!after) return r;
    return { ...r, plannedStart: after.plannedStart, plannedEnd: after.plannedEnd };
  });
}

/**
 * 設好前置後，若連動開：把本列推到前置完成日之後（FS）。
 */
export function enforceFsAgainstPredecessors(row, allRows, holidays = null) {
  const preds = normalizePredIds(row.predecessorIds);
  if (!preds.length) return row;
  const byId = new Map((allRows || []).map((r) => [r.id, r]));
  let latestPredEnd = null;
  for (const pid of preds) {
    const p = byId.get(pid);
    if (p?.plannedEnd && (!latestPredEnd || p.plannedEnd > latestPredEnd)) {
      latestPredEnd = p.plannedEnd;
    }
  }
  if (!latestPredEnd || !row.plannedStart || !row.plannedEnd) return row;
  const minStart = addWorkdays(latestPredEnd, 1, holidays);
  if (!minStart || row.plannedStart >= minStart) return row;
  const calLen =
    Math.round(
      (Date.parse(row.plannedEnd + 'T00:00:00') - Date.parse(row.plannedStart + 'T00:00:00')) /
        86400000
    ) + 1;
  return {
    ...row,
    plannedStart: minStart,
    plannedEnd: addCalendarDays(minStart, Math.max(0, calLen - 1)),
  };
}

/**
 * 設定前置＋（可選）FS 校正＋連動後續。整批結果可當 Undo 單一步。
 * @param {import('./scheduleModel.js').GanttRow[]} rows
 * @param {string} rowId
 * @param {string} predecessorId
 * @param {{ holidays?: Set<string>|null, enabled?: boolean }} [opts]
 * @returns {{ ok: true, rows: import('./scheduleModel.js').GanttRow[] } | { ok: false, message: string, rows: import('./scheduleModel.js').GanttRow[] }}
 */
export function applyPredecessorWithCascade(rows, rowId, predecessorId, opts = {}) {
  const setResult = setPredecessor(rows, rowId, predecessorId || '');
  if (!setResult.ok) return setResult;

  const enabled = opts.enabled !== false;
  const holidays = opts.holidays || null;
  const pred = predecessorId ? String(predecessorId).trim() : '';

  if (!enabled || !pred) {
    return { ok: true, rows: setResult.rows };
  }

  // beforeRows：已寫入前置、日期尚未因 FS 推擠
  const beforeRows = setResult.rows;
  const row = beforeRows.find((r) => r.id === rowId);
  if (!row) return { ok: true, rows: beforeRows };

  const enforced = enforceFsAgainstPredecessors(row, beforeRows, holidays);
  let next = beforeRows.map((r) => (r.id === rowId ? enforced : r));

  // 若本列日期因設前置而變，像拖曳／改日一樣傳播到後續
  if (
    enforced.plannedStart !== row.plannedStart ||
    enforced.plannedEnd !== row.plannedEnd
  ) {
    next = cascadeAfterDateEdit(rowId, beforeRows, next, {
      enabled: true,
      holidays,
    });
  }

  return { ok: true, rows: next };
}

function enforceFinishToStart(allRows, row, holidays) {
  return enforceFsAgainstPredecessors(row, allRows, holidays);
}

function shiftRowByWorkdays(row, workDelta, holidays) {
  if (!workDelta || !row.plannedStart || !row.plannedEnd) {
    return { plannedStart: row.plannedStart, plannedEnd: row.plannedEnd };
  }
  const calLen =
    Math.round(
      (Date.parse(row.plannedEnd + 'T00:00:00') - Date.parse(row.plannedStart + 'T00:00:00')) /
        86400000
    ) + 1;
  const newStart = addWorkdays(row.plannedStart, workDelta, holidays);
  const newEnd = addCalendarDays(newStart, Math.max(0, calLen - 1));
  return { plannedStart: newStart, plannedEnd: newEnd };
}
