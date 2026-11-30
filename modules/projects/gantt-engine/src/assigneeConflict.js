/**
 * 跨案師傅／工班撞期：同人同日被其他案排到 → 提示用。
 * 純函式；不讀網路。
 */

import { eachDateInclusive, isValidDateStr } from './dateUtils.js';

/**
 * @param {unknown} name
 * @returns {string}
 */
export function normalizeAssignee(name) {
  return String(name ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * 兩段日期（含頭含尾）是否有重疊。
 * @param {string} aStart
 * @param {string} aEnd
 * @param {string} bStart
 * @param {string} bEnd
 */
export function datesOverlap(aStart, aEnd, bStart, bEnd) {
  if (!isValidDateStr(aStart) || !isValidDateStr(aEnd) || !isValidDateStr(bStart) || !isValidDateStr(bEnd)) {
    return false;
  }
  return aStart <= bEnd && bStart <= aEnd;
}

/**
 * 兩段區間的重疊日（YYYY-MM-DD[]）。
 * @param {string} aStart
 * @param {string} aEnd
 * @param {string} bStart
 * @param {string} bEnd
 * @returns {string[]}
 */
export function overlapDates(aStart, aEnd, bStart, bEnd) {
  if (!datesOverlap(aStart, aEnd, bStart, bEnd)) return [];
  const start = aStart > bStart ? aStart : bStart;
  const end = aEnd < bEnd ? aEnd : bEnd;
  return eachDateInclusive(start, end);
}

/**
 * @typedef {{ projectId: string, projectName?: string, dates: string[], assignee: string, trade?: string, name?: string }} AssigneeConflictHit
 * @typedef {{ hasConflict: boolean, hits: AssigneeConflictHit[], tooltip: string }} RowConflictInfo
 */

/**
 * 把多段日期壓成白話區間字串，例如「11/26～12/02、12/10」。
 * @param {string[]} dates
 */
export function formatConflictDateRanges(dates) {
  const sorted = [...new Set((dates || []).filter(isValidDateStr))].sort();
  if (!sorted.length) return '';
  /** @type {string[][]} */
  const runs = [];
  let run = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    const prevT = Date.parse(prev + 'T00:00:00');
    const curT = Date.parse(cur + 'T00:00:00');
    if (curT - prevT === 86400000) {
      run.push(cur);
    } else {
      runs.push(run);
      run = [cur];
    }
  }
  runs.push(run);
  return runs
    .map((r) => {
      const a = `${Number(r[0].slice(5, 7))}/${Number(r[0].slice(8))}`;
      if (r.length === 1) return a;
      const b = `${Number(r[r.length - 1].slice(5, 7))}/${Number(r[r.length - 1].slice(8))}`;
      return `${a}～${b}`;
    })
    .join('、');
}

/**
 * @param {string} assignee
 * @param {AssigneeConflictHit[]} hits
 */
export function buildConflictTooltip(assignee, hits) {
  if (!hits?.length) return '';
  const who = String(assignee || '').trim() || '這位師傅／工班';
  const parts = hits.map((h) => {
    const caseLabel = h.projectName
      ? `案 ${h.projectId}（${h.projectName}）`
      : `案 ${h.projectId}`;
    const days = formatConflictDateRanges(h.dates);
    return `${caseLabel}${days ? `：${days}` : ''}`;
  });
  return `同師傅／工班「${who}」在其他案也有排：${parts.join('；')}`;
}

/**
 * @param {object} task
 * @returns {{ projectId: string, projectName: string, assignee: string, plannedStart: string, plannedEnd: string, trade: string, name: string }|null}
 */
function normalizeForeignTask(task) {
  if (!task || typeof task !== 'object') return null;
  const plannedStart = String(task.plannedStart ?? task['預計開始日'] ?? '').slice(0, 10);
  const plannedEnd = String(task.plannedEnd ?? task['預計完成日'] ?? '').slice(0, 10);
  const assignee = String(task.assignee ?? task['負責人/工班'] ?? '').trim();
  if (!assignee || !isValidDateStr(plannedStart) || !isValidDateStr(plannedEnd)) return null;
  return {
    projectId: String(task.projectId ?? task['案號'] ?? '').trim(),
    projectName: String(task.projectName ?? task['案場名稱'] ?? task.siteName ?? '').trim(),
    assignee,
    plannedStart,
    plannedEnd,
    trade: String(task.trade ?? task['工種'] ?? '').trim(),
    name: String(task.name ?? task['任務項目'] ?? '').trim(),
  };
}

/**
 * 針對「本案列」對照其他案任務，標出撞期。
 * @param {import('./scheduleModel.js').GanttRow[]} currentRows
 * @param {object[]} otherTasks 其他案任務（legacy 或內部欄位皆可）
 * @param {{ currentProjectId?: string }} [opts]
 * @returns {Map<string, RowConflictInfo>} rowId → info
 */
export function detectAssigneeConflicts(currentRows, otherTasks, opts = {}) {
  const currentProjectId = String(opts.currentProjectId || '').trim();
  /** @type {Map<string, RowConflictInfo>} */
  const out = new Map();
  const foreign = (otherTasks || [])
    .map(normalizeForeignTask)
    .filter(Boolean)
    .filter((t) => !currentProjectId || t.projectId !== currentProjectId);

  for (const row of currentRows || []) {
    const key = normalizeAssignee(row.assignee);
    if (!key || !row.plannedStart || !row.plannedEnd) {
      out.set(row.id, { hasConflict: false, hits: [], tooltip: '' });
      continue;
    }
    /** @type {Map<string, AssigneeConflictHit>} */
    const byProject = new Map();
    for (const t of foreign) {
      if (normalizeAssignee(t.assignee) !== key) continue;
      const days = overlapDates(row.plannedStart, row.plannedEnd, t.plannedStart, t.plannedEnd);
      if (!days.length) continue;
      const pid = t.projectId || '（未知案號）';
      const prev = byProject.get(pid);
      if (prev) {
        prev.dates = [...new Set([...prev.dates, ...days])].sort();
      } else {
        byProject.set(pid, {
          projectId: pid,
          projectName: t.projectName || '',
          dates: days,
          assignee: row.assignee,
          trade: t.trade,
          name: t.name,
        });
      }
    }
    const hits = [...byProject.values()].sort((a, b) => String(a.projectId).localeCompare(String(b.projectId), 'zh-Hant'));
    out.set(row.id, {
      hasConflict: hits.length > 0,
      hits,
      tooltip: buildConflictTooltip(row.assignee, hits),
    });
  }
  return out;
}
