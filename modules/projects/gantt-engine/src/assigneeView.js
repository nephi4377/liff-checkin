/**
 * 「依師傅看全部案件」：把多案任務壓成只讀列（按師傅分組）。
 */

import { fromLegacyTask } from './scheduleModel.js';
import { normalizeAssignee } from './assigneeConflict.js';
import { isValidDateStr } from './dateUtils.js';

/**
 * @typedef {{
 *   id: string,
 *   projectId: string,
 *   projectName: string,
 *   phase: string,
 *   trade: string,
 *   name: string,
 *   description: string,
 *   assignee: string,
 *   plannedStart: string,
 *   plannedEnd: string,
 *   actualStart: string|null,
 *   actualEnd: string|null,
 *   status: string,
 *   note: string,
 *   predecessorIds: string[],
 *   readOnly: true,
 *   assigneeGroup: string,
 * }} AssigneeViewRow
 */

/**
 * @param {{ projectId: string, projectName?: string, schedule: object[] }[]} projects
 * @returns {AssigneeViewRow[]}
 */
export function buildAssigneeViewRows(projects) {
  /** @type {AssigneeViewRow[]} */
  const rows = [];
  let seq = 0;
  for (const proj of projects || []) {
    const projectId = String(proj.projectId || '').trim();
    const projectName = String(proj.projectName || '').trim();
    for (const raw of proj.schedule || []) {
      const base = fromLegacyTask({
        ...raw,
        案號: raw['案號'] || raw.projectId || projectId,
        projectId: raw.projectId || raw['案號'] || projectId,
      });
      if (!normalizeAssignee(base.assignee)) continue;
      if (!isValidDateStr(base.plannedStart) || !isValidDateStr(base.plannedEnd)) continue;
      seq += 1;
      rows.push({
        ...base,
        id: `assignee-view-${seq}`,
        projectId: base.projectId || projectId,
        projectName,
        predecessorIds: [],
        readOnly: true,
        assigneeGroup: normalizeAssignee(base.assignee),
      });
    }
  }

  rows.sort((a, b) => {
    const byName = a.assignee.localeCompare(b.assignee, 'zh-Hant');
    if (byName) return byName;
    if (a.plannedStart !== b.plannedStart) return a.plannedStart < b.plannedStart ? -1 : 1;
    return String(a.projectId).localeCompare(String(b.projectId), 'zh-Hant');
  });
  return rows;
}

/**
 * 側欄分組標籤：同一師傅連續列只在第一列顯示。
 * @param {AssigneeViewRow[]} rows
 * @returns {Map<string, string>} rowId → 分組標題（無則不顯示）
 */
export function assigneeGroupHeaders(rows) {
  /** @type {Map<string, string>} */
  const map = new Map();
  let prev = '';
  for (const row of rows || []) {
    const g = row.assigneeGroup || normalizeAssignee(row.assignee);
    if (g && g !== prev) {
      map.set(row.id, row.assignee || '（未命名）');
      prev = g;
    }
  }
  return map;
}
