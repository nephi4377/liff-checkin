/**
 * 依賴本機相容層（案號隔離）。
 *
 * 專案進度表目前固定欄位無「前置任務」；updateSchedule 不可寫入未知欄以免破壞既有列。
 * 因此依賴邊改存 localStorage：`gantt_deps_v1_<案號>`。
 * 列對應用「階段＋工種＋任務名＋同名序」指紋，不含日期（日期會因連動改變）。
 *
 * ID 規則（P1）：
 * - 重載後**保留** fromLegacy 產生的唯一 live ID，不覆寫成上次存的 ID。
 * - 另建「saved-ID → live-ID」對照（依指紋匹配），只用來改寫 predecessorIds。
 * - 避免列序改變時 saved／fresh 命名空間混用導致撞 ID／自依賴。
 *
 * 清楚註記：這是暫時前端相容方案；後端正式加欄後可改寫入試算表並移除此層。
 */

import { rowMatchKey, cloneRows } from '../gantt-engine/src/scheduleModel.js';

const PREFIX = 'gantt_deps_v1_';

/**
 * @param {string} projectId
 * @returns {string}
 */
export function depStorageKey(projectId) {
  return `${PREFIX}${String(projectId || '').trim() || '_unknown'}`;
}

/**
 * @param {import('../gantt-engine/src/scheduleModel.js').GanttRow[]} rows
 * @returns {Map<string, number>}
 */
function occurrenceIndexByRow(rows) {
  const counts = new Map();
  const indexOf = new Map();
  for (const r of rows || []) {
    const base = `${r.phase || ''}\u0001${r.trade || ''}\u0001${r.name || ''}`;
    const n = counts.get(base) || 0;
    counts.set(base, n + 1);
    indexOf.set(r.id, n);
  }
  return indexOf;
}

/**
 * 從本機層把前置邊套回剛載入的列（保留 live ID）。
 * @param {string} projectId
 * @param {import('../gantt-engine/src/scheduleModel.js').GanttRow[]} rows
 * @param {{ storage?: Storage }} [opts]
 */
export function applyLocalDeps(projectId, rows, opts = {}) {
  const list = cloneRows(rows || []);
  if (!projectId || projectId === '0') return list;
  const storage = opts.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!storage) return list;

  let payload = null;
  try {
    const raw = storage.getItem(depStorageKey(projectId));
    if (raw) payload = JSON.parse(raw);
  } catch (_) {
    return list;
  }
  if (!payload || !Array.isArray(payload.entries)) return list;

  const byMatch = new Map();
  for (const e of payload.entries) {
    if (e && e.matchKey) byMatch.set(e.matchKey, e);
  }

  const occ = occurrenceIndexByRow(list);
  /** @type {Map<string, string>} savedId → liveId（僅指紋對得上的列） */
  const savedToLive = new Map();
  /** @type {Map<string, string[]>} liveId → saved predecessorIds（尚未 remap） */
  const pendingPreds = new Map();

  for (const r of list) {
    const matchKey = rowMatchKey(r, occ.get(r.id) || 0);
    const saved = byMatch.get(matchKey);
    if (!saved) continue;
    // 保留 r.id（live）；只記錄 saved → live
    if (saved.id) savedToLive.set(String(saved.id), r.id);
    pendingPreds.set(
      r.id,
      Array.isArray(saved.predecessorIds) ? [...saved.predecessorIds] : []
    );
  }

  const liveIds = new Set(list.map((r) => r.id));

  return list.map((r) => {
    if (!pendingPreds.has(r.id)) {
      return { ...r, predecessorIds: Array.isArray(r.predecessorIds) ? [...r.predecessorIds] : [] };
    }
    const remapped = pendingPreds
      .get(r.id)
      .map((pid) => savedToLive.get(String(pid)) || null)
      .filter((pid) => pid && liveIds.has(pid) && pid !== r.id);
    return {
      ...r,
      // id 維持 live，不覆寫
      predecessorIds: [...new Set(remapped)],
    };
  });
}

/**
 * 把目前列的依賴寫回本機層（不碰 updateSchedule payload）。
 * 存的是當下 live ID；下次重載會再對回新的 live ID。
 * @param {string} projectId
 * @param {import('../gantt-engine/src/scheduleModel.js').GanttRow[]} rows
 * @param {{ storage?: Storage }} [opts]
 */
export function saveLocalDeps(projectId, rows, opts = {}) {
  if (!projectId || projectId === '0') return;
  const storage = opts.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!storage) return;

  const list = rows || [];
  const occ = occurrenceIndexByRow(list);
  const entries = list.map((r) => ({
    matchKey: rowMatchKey(r, occ.get(r.id) || 0),
    id: r.id,
    predecessorIds: Array.isArray(r.predecessorIds) ? [...r.predecessorIds] : [],
    trade: r.trade || '',
    name: r.name || '',
  }));

  try {
    storage.setItem(
      depStorageKey(projectId),
      JSON.stringify({
        version: 1,
        projectId: String(projectId),
        updatedAt: new Date().toISOString(),
        note: '前端本機相容層：後端專案進度表尚無前置任務欄；updateSchedule 不寫入依賴；重載保留 live ID，saved→live 只改寫前置邊',
        entries,
      })
    );
  } catch (_) {
    /* quota / private mode */
  }
}

/**
 * 清除某一案的本機依賴（測試用）。
 */
export function clearLocalDeps(projectId, opts = {}) {
  const storage = opts.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!storage || !projectId) return;
  try {
    storage.removeItem(depStorageKey(projectId));
  } catch (_) {
    /* ignore */
  }
}
