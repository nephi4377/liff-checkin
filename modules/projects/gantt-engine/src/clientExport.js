/**
 * 客人版施工進度匯出：純資料淨化（無 DOM）。
 * 隱藏師傅／工班、成本、內部備註；不上傳、不發訊。
 */

import { calendarDaysInclusive } from './dateUtils.js';

/** 禁止出現在客人版的欄位鍵（中英） */
export const CLIENT_FORBIDDEN_KEYS = Object.freeze([
  'assignee',
  '負責人/工班',
  '負責人',
  '工班',
  '師傅',
  'note',
  '備註',
  '內部備註',
  'internal_note',
  'internalNote',
  'cost',
  'cost_unit',
  'cost_price',
  'cost_total',
  'internal_cost',
  '成本',
  '成本單價',
  '成本合計',
  '廠商價',
  'vendor_price',
  'supplier_price',
  'margin',
  'profit',
  '單價',
  'unit_price',
]);

const FORBIDDEN_KEY_SET = new Set(
  CLIENT_FORBIDDEN_KEYS.map((k) => String(k).toLowerCase())
);

/**
 * @param {unknown} key
 * @returns {boolean}
 */
export function isClientForbiddenKey(key) {
  const k = String(key || '').trim();
  if (!k) return false;
  return FORBIDDEN_KEY_SET.has(k.toLowerCase());
}

/**
 * @typedef {object} ClientProgressRow
 * @property {string} id
 * @property {string} phase
 * @property {string} trade
 * @property {string} name
 * @property {string} plannedStart
 * @property {string} plannedEnd
 * @property {string|null} actualStart
 * @property {string|null} actualEnd
 * @property {string} status
 * @property {number|null} calendarDays
 */

/**
 * 內部列／任意物件 → 客人版乾淨進度列（只留對客可見欄）。
 * @param {object} row
 * @returns {ClientProgressRow}
 */
export function toClientProgressRow(row) {
  const src = row && typeof row === 'object' ? row : {};
  const plannedStart = String(
    src.plannedStart ?? src['預計開始日'] ?? ''
  ).trim();
  const plannedEnd = String(src.plannedEnd ?? src['預計完成日'] ?? '').trim();
  const actualStartRaw = src.actualStart ?? src['實際開始日'] ?? null;
  const actualEndRaw = src.actualEnd ?? src['實際結束日'] ?? null;
  const actualStart = actualStartRaw ? String(actualStartRaw).trim() : null;
  const actualEnd = actualEndRaw ? String(actualEndRaw).trim() : null;
  const days =
    plannedStart && plannedEnd
      ? calendarDaysInclusive(plannedStart, plannedEnd)
      : null;

  return {
    id: String(src.id || ''),
    phase: String(src.phase ?? src['階段'] ?? '').trim() || '未分類',
    trade: String(src.trade ?? src['工種'] ?? '').trim(),
    name: String(src.name ?? src['任務項目'] ?? '').trim(),
    plannedStart,
    plannedEnd,
    actualStart: actualStart || null,
    actualEnd: actualEnd || null,
    status: String(src.status ?? src['狀態'] ?? '未完成').trim() || '未完成',
    calendarDays: days,
  };
}

/**
 * @param {object[]} rows
 * @returns {ClientProgressRow[]}
 */
export function toClientProgressRows(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => toClientProgressRow(r));
}

/**
 * 遞迴去掉禁止鍵（防漏網之魚）。
 * @param {unknown} value
 * @returns {unknown}
 */
export function stripClientForbiddenDeep(value) {
  if (value == null) return value;
  if (Array.isArray(value)) return value.map((v) => stripClientForbiddenDeep(v));
  if (typeof value === 'object') {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (isClientForbiddenKey(k)) continue;
      out[k] = stripClientForbiddenDeep(v);
    }
    return out;
  }
  return value;
}

/**
 * 組裝客人版匯出 payload（已淨化）。
 * @param {object[]} rows
 * @param {{ projectId?: string, projectName?: string, exportedAt?: string }} [meta]
 */
export function buildClientProgressExport(rows, meta = {}) {
  const clientRows = toClientProgressRows(rows);
  const payload = stripClientForbiddenDeep({
    title: '施工進度表（客人版）',
    projectId: String(meta.projectId || '').trim(),
    projectName: String(meta.projectName || '').trim(),
    exportedAt: meta.exportedAt || new Date().toISOString().slice(0, 10),
    rows: clientRows,
    notice: '本表不含師傅／工班、成本與內部備註；僅供列印／存圖／分享，不會自動上傳或發送。',
  });
  return /** @type {{ title: string, projectId: string, projectName: string, exportedAt: string, rows: ClientProgressRow[], notice: string }} */ (
    payload
  );
}

/**
 * 檢查物件序列化後是否仍含禁止欄位鍵（單元測／防呆）。
 * @param {unknown} payload
 * @returns {string} 找到的 token；無則空字串
 */
export function clientPayloadForbiddenToken(payload) {
  let text = '';
  try {
    text = JSON.stringify(payload);
  } catch (_) {
    text = String(payload);
  }
  const needles = [
    '"assignee"',
    '"負責人/工班"',
    '"負責人"',
    '"note"',
    '"備註"',
    '"內部備註"',
    '"internal_note"',
    '"cost"',
    '"成本"',
    '"cost_price"',
    '"cost_total"',
    '"vendor_price"',
    '"unit_price"',
    '"單價"',
  ];
  for (const n of needles) {
    if (text.includes(n)) return n;
  }
  return '';
}

/**
 * 純文字版進度表（分享／剪貼簿）。
 * @param {ReturnType<typeof buildClientProgressExport>} exportPayload
 */
export function formatClientProgressText(exportPayload) {
  const p = exportPayload || buildClientProgressExport([]);
  /** @type {string[]} */
  const lines = [p.title || '施工進度表（客人版）'];
  if (p.projectName || p.projectId) {
    lines.push(
      `案件：${p.projectName || ''}${p.projectId ? `（${p.projectId}）` : ''}`
    );
  }
  if (p.exportedAt) lines.push(`匯出日：${p.exportedAt}`);
  lines.push('', '階段｜工種｜項目｜預排｜狀態｜天數');

  for (const r of p.rows || []) {
    const range =
      r.plannedStart && r.plannedEnd
        ? `${r.plannedStart}～${r.plannedEnd}`
        : '（未排）';
    const days = r.calendarDays != null ? `${r.calendarDays}` : '—';
    lines.push(
      `${r.phase || '未分類'}｜${r.trade || '—'}｜${r.name || '—'}｜${range}｜${r.status || '未完成'}｜${days}`
    );
  }
  lines.push('');
  if (p.notice) lines.push(p.notice);
  return lines.join('\n');
}
