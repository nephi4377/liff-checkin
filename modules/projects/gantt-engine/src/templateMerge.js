/**
 * 套範本保護：已有排程時只「加入缺少的工種」，不蓋既有日期。
 */

import { fromLegacyTask, cloneRows } from './scheduleModel.js';

/**
 * 以「工種 + 任務項目」當鍵判斷是否已存在。
 * @param {import('./scheduleModel.js').GanttRow} row
 */
export function rowKey(row) {
  return `${row.trade || ''}||${row.name || ''}`;
}

/**
 * 是否「確定尚無排程」——只有此時才允許整包套範本。
 * @param {import('./scheduleModel.js').GanttRow[]|null|undefined} existing
 * @param {{ loadFailed?: boolean }} [opts]
 */
export function canApplyFullTemplate(existing, opts = {}) {
  if (opts.loadFailed) return false;
  return !Array.isArray(existing) || existing.length === 0;
}

/**
 * @param {import('./scheduleModel.js').GanttRow[]} existing
 * @param {object[]|import('./scheduleModel.js').GanttRow[]} templateRows 範本列（legacy 或內部）
 * @returns {{ merged: import('./scheduleModel.js').GanttRow[], added: import('./scheduleModel.js').GanttRow[], skippedKeys: string[] }}
 */
export function mergeMissingTrades(existing, templateRows) {
  const base = cloneRows(existing || []);
  const have = new Set(base.map(rowKey));
  const added = [];
  const skippedKeys = [];

  for (const raw of templateRows || []) {
    const row =
      raw.plannedStart !== undefined || raw['預計開始日'] !== undefined
        ? fromLegacyTask(raw)
        : fromLegacyTask(raw);
    const key = rowKey(row);
    if (have.has(key)) {
      skippedKeys.push(key);
      continue;
    }
    have.add(key);
    added.push(row);
    base.push(row);
  }

  return { merged: base, added, skippedKeys };
}

/**
 * 預覽：不真的合併，只回傳會新增／會跳過。
 */
export function previewMergeMissing(existing, templateRows) {
  return mergeMissingTrades(existing, templateRows);
}
