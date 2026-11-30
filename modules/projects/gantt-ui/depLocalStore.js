/**
 * 依賴本機相容層（案號隔離）。
 *
 * 專案進度表目前固定欄位無「前置任務」；updateSchedule 不可寫入未知欄以免破壞既有列。
 * 因此依賴邊改存 localStorage：`gantt_deps_v1_<案號>`。
 * 列對應用「階段＋工種＋任務名＋同名序」指紋，不含日期（日期會因連動改變）。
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
 * 從本機層把 id／前置邊套回剛載入的列。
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
  const idRemap = new Map(); // oldSavedId → liveId（若指紋對得上）

  const next = list.map((r) => {
    const matchKey = rowMatchKey(r, occ.get(r.id) || 0);
    const saved = byMatch.get(matchKey);
    if (!saved) return r;
    const liveId = saved.id || r.id;
    if (saved.id && saved.id !== r.id) idRemap.set(saved.id, liveId);
    idRemap.set(r.id, liveId);
    return {
      ...r,
      id: liveId,
      predecessorIds: Array.isArray(saved.predecessorIds) ? [...saved.predecessorIds] : [],
    };
  });

  // 把 predecessorIds 裡的舊 id 對到 live id
  return next.map((r) => ({
    ...r,
    predecessorIds: (r.predecessorIds || [])
      .map((pid) => idRemap.get(pid) || pid)
      .filter((pid) => next.some((x) => x.id === pid)),
  }));
}

/**
 * 把目前列的依賴寫回本機層（不碰 updateSchedule payload）。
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
        note: '前端本機相容層：後端專案進度表尚無前置任務欄；updateSchedule 不寫入依賴',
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
