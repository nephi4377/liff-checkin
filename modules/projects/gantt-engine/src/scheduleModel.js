/**
 * 排程資料模型：內部正規化 ↔ 既有主控台欄位雙向相容。
 *
 * 內部欄位：plannedStart/End、actualStart/End、status
 * 既有欄位：預計開始日／預計完成日／狀態；實際欄位後端可能尚無。
 */

import { isValidDateStr, calendarDaysInclusive } from './dateUtils.js';
import { workdaysInclusive } from './workdays.js';

let _idSeq = 0;

/** @param {unknown} v @returns {string[]} */
function parsePredecessorIds(v) {
  if (!v) return [];
  if (Array.isArray(v)) {
    return [...new Set(v.map((x) => String(x || '').trim()).filter(Boolean))];
  }
  const s = String(v).trim();
  if (!s) return [];
  // 後端若日後加欄，或本機相容層寫入 JSON／逗號分隔
  if (s.startsWith('[')) {
    try {
      const arr = JSON.parse(s);
      if (Array.isArray(arr)) {
        return [...new Set(arr.map((x) => String(x || '').trim()).filter(Boolean))];
      }
    } catch (_) {
      /* fall through */
    }
  }
  return [...new Set(s.split(/[,;|]/).map((x) => x.trim()).filter(Boolean))];
}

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
 * @property {string[]} predecessorIds 前置任務 id（Finish-to-Start；可空）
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

  const id = opts.id || raw.id || raw.ganttId || raw['甘特列id'] || nextId();
  const predecessorIds = parsePredecessorIds(
    raw.predecessorIds ?? raw['前置任務'] ?? raw.predecessors ?? []
  );

  return {
    id: String(id),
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
    predecessorIds,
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
  // 依賴欄：試算表目前無此欄；存檔路徑預設不寫入，改由案號隔離本機相容層保存。
  // 若呼叫端顯式要求（opts.includeDeps）才帶出，避免污染 updateSchedule 固定欄。
  return out;
}

/**
 * 內部列 → 既有存檔格式；可選擇是否附帶依賴／列 id（僅本機或未來後端擴欄用）。
 * @param {GanttRow} row
 * @param {{ includeDeps?: boolean }} [opts]
 */
export function toLegacyTaskWithMeta(row, opts = {}) {
  const out = toLegacyTask(row);
  if (opts.includeDeps) {
    out.id = row.id;
    if (row.predecessorIds?.length) {
      out['前置任務'] = row.predecessorIds.join(',');
      out.predecessorIds = [...row.predecessorIds];
    }
  }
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
  return rows.map((r) => ({
    ...r,
    predecessorIds: Array.isArray(r.predecessorIds) ? [...r.predecessorIds] : [],
  }));
}

/**
 * 任務內容指紋（不含 id／依賴），供本機相容層對回同一列。
 * @param {Pick<GanttRow,'trade'|'name'|'phase'>} row
 * @param {number} [occurrenceIndex] 同工種＋任務名第幾筆（0-based）
 */
export function rowMatchKey(row, occurrenceIndex = 0) {
  return [
    String(row.phase || ''),
    String(row.trade || ''),
    String(row.name || ''),
    String(occurrenceIndex),
  ].join('\u0001');
}
