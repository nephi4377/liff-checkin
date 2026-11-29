/**
 * 排程資料模型：內部正規化 ↔ 既有主控台欄位雙向相容。
 *
 * 內部欄位：plannedStart/End、actualStart/End、status
 * 既有欄位：預計開始日／預計完成日／狀態；實際欄位後端可能尚無。
 */

import { isValidDateStr, calendarDaysInclusive } from './dateUtils.js';
import { workdaysInclusive } from './workdays.js';

let _idSeq = 0;

export function resetIdSeq(n = 0) {
  _idSeq = n;
}

function nextId() {
  _idSeq += 1;
  return `gantt-row-${_idSeq}`;
}

/**
 * @typedef {object} GanttRow
 * @property {string} id
 * @property {string} projectId
 * @property {string} phase
 * @property {string} trade
 * @property {string} name
 * @property {string} description
 * @property {string} assignee
 * @property {string} plannedStart
 * @property {string} plannedEnd
 * @property {string|null} actualStart
 * @property {string|null} actualEnd
 * @property {string} status
 * @property {string} note
 */

/**
 * 既有卡片／後端列 → 內部列
 * @param {object} raw
 * @param {{ id?: string }} [opts]
 * @returns {GanttRow}
 */
export function fromLegacyTask(raw, opts = {}) {
  const plannedStart = normalizeDateField(
    raw.plannedStart ?? raw['預計開始日'] ?? raw.expectedStart
  );
  const plannedEnd = normalizeDateField(
    raw.plannedEnd ?? raw['預計完成日'] ?? raw.expectedEnd
  );
  const actualStart = normalizeDateField(
    raw.actualStart ?? raw['實際開始日'] ?? raw['實際進場日'] ?? null
  );
  const actualEnd = normalizeDateField(
    raw.actualEnd ?? raw['實際結束日'] ?? raw['實際完成日'] ?? null
  );

  return {
    id: opts.id || raw.id || nextId(),
    projectId: String(raw.projectId ?? raw['案號'] ?? ''),
    phase: String(raw.phase ?? raw['階段'] ?? '未分類'),
    trade: String(raw.trade ?? raw['工種'] ?? ''),
    name: String(raw.name ?? raw['任務項目'] ?? ''),
    description: String(raw.description ?? raw['任務說明'] ?? ''),
    assignee: String(raw.assignee ?? raw['負責人/工班'] ?? ''),
    plannedStart: plannedStart || '',
    plannedEnd: plannedEnd || '',
    actualStart: actualStart || null,
    actualEnd: actualEnd || null,
    status: String(raw.status ?? raw['狀態'] ?? '未完成'),
    note: String(raw.note ?? raw['備註'] ?? ''),
  };
}

/**
 * 內部列 → 既有存檔格式（向後相容；實際欄位有值才帶出）
 * @param {GanttRow} row
 * @returns {object}
 */
export function toLegacyTask(row) {
  const out = {
    案號: row.projectId || '',
    階段: row.phase || '未分類',
    工種: row.trade || '',
    任務項目: row.name || '',
    任務說明: row.description || '',
    '負責人/工班': row.assignee || '',
    預計開始日: row.plannedStart || '',
    預計完成日: row.plannedEnd || '',
    狀態: row.status || '未完成',
    備註: row.note || '',
  };
  // 後端缺欄時前端仍可帶；後端忽略不破壞既有 API
  if (row.actualStart) out['實際開始日'] = row.actualStart;
  if (row.actualEnd) out['實際結束日'] = row.actualEnd;
  return out;
}

/** @param {object[]} list */
export function fromLegacySchedule(list) {
  if (!Array.isArray(list)) return [];
  return list.map((t) => fromLegacyTask(t));
}

/** @param {GanttRow[]} rows */
export function toLegacySchedule(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map(toLegacyTask);
}

function normalizeDateField(v) {
  if (v == null || v === '') return null;
  if (typeof v !== 'string') return null;
  const s = v.trim().split('T')[0];
  return isValidDateStr(s) ? s : null;
}

/**
 * 校正一列：最短 1 天、開始 ≤ 結束。
 * @param {GanttRow} row
 * @returns {GanttRow}
 */
export function clampRowDates(row) {
  const next = { ...row };
  if (!next.plannedStart && next.plannedEnd) next.plannedStart = next.plannedEnd;
  if (!next.plannedEnd && next.plannedStart) next.plannedEnd = next.plannedStart;
  if (next.plannedStart && next.plannedEnd && next.plannedStart > next.plannedEnd) {
    next.plannedEnd = next.plannedStart;
  }
  if (next.actualStart && next.actualEnd && next.actualStart > next.actualEnd) {
    next.actualEnd = next.actualStart;
  }
  return next;
}

/**
 * 日曆天數（含頭含尾）＋工作天數標註。
 * @param {GanttRow} row
 * @param {Set<string>|null} [holidays]
 */
export function rowDurationInfo(row, holidays = null) {
  const calendarDays = calendarDaysInclusive(row.plannedStart, row.plannedEnd);
  const workDays =
    calendarDays == null ? null : workdaysInclusive(row.plannedStart, row.plannedEnd, holidays);
  return { calendarDays, workDays };
}

/**
 * 淺拷貝列陣列（快照用）。
 * @param {GanttRow[]} rows
 */
export function cloneRows(rows) {
  return rows.map((r) => ({ ...r }));
}
