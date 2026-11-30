/**
 * 跨案排程只讀載入：用既有 page=project 通道；失敗靜默略過。
 */

const DEFAULT_CONCURRENCY = 3;
const DEFAULT_MAX_PROJECTS = 24;

/**
 * 從 Hub 快取／window 取出可見案號列表（不含本案）。
 * @param {string} currentProjectId
 * @returns {string[]}
 */
export function listCachedOtherProjectIds(currentProjectId = '') {
  const cur = String(currentProjectId || '').trim();
  /** @type {unknown[]} */
  let list = [];
  try {
    if (typeof window !== 'undefined') {
      if (Array.isArray(window.spaAllProjects)) list = window.spaAllProjects;
      else if (Array.isArray(window.__tanxinRef?.projects)) list = window.__tanxinRef.projects;
    }
  } catch (_) {
    /* ignore */
  }
  if (!list.length && typeof localStorage !== 'undefined') {
    list = readLocalProjectCache();
  }
  const ids = [];
  const seen = new Set();
  for (const p of list) {
    const id = String(
      (p && (p.id || p['案號'] || p.projectId || p.案號)) || ''
    ).trim();
    if (!id || id === cur || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

function readLocalProjectCache() {
  const keys = ['tanxin_ref_v1:projects', 'spa_hub_projects'];
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && Array.isArray(parsed.data)) return parsed.data;
    } catch (_) {
      /* ignore */
    }
  }
  return [];
}

/**
 * @param {string[]} projectIds
 * @param {(projectId: string) => Promise<{ schedule?: object[], overview?: object }|null|undefined>} fetchFn
 * @param {{ concurrency?: number, maxProjects?: number, onProgress?: (done: number, total: number) => void }} [opts]
 * @returns {Promise<{ projectId: string, projectName: string, schedule: object[] }[]>}
 */
export async function loadOtherProjectSchedules(projectIds, fetchFn, opts = {}) {
  if (typeof fetchFn !== 'function') return [];
  const concurrency = Math.max(1, opts.concurrency || DEFAULT_CONCURRENCY);
  const maxProjects = Math.max(0, opts.maxProjects ?? DEFAULT_MAX_PROJECTS);
  const ids = [...new Set((projectIds || []).map((x) => String(x || '').trim()).filter(Boolean))].slice(
    0,
    maxProjects
  );
  /** @type {{ projectId: string, projectName: string, schedule: object[] }[]} */
  const out = [];
  let cursor = 0;
  let done = 0;

  async function worker() {
    while (cursor < ids.length) {
      const idx = cursor;
      cursor += 1;
      const projectId = ids[idx];
      try {
        const data = await fetchFn(projectId);
        const schedule = Array.isArray(data?.schedule) ? data.schedule : [];
        if (!schedule.length) {
          done += 1;
          opts.onProgress?.(done, ids.length);
          continue;
        }
        const overview = data?.overview || {};
        const projectName = String(
          overview['案場名稱'] || overview.siteName || overview.name || ''
        ).trim();
        out.push({
          projectId,
          projectName,
          schedule: schedule.map((row) => ({
            ...row,
            案號: row['案號'] || projectId,
            projectId: row.projectId || row['案號'] || projectId,
            案場名稱: row['案場名稱'] || projectName,
            projectName: row.projectName || projectName,
          })),
        });
      } catch (_) {
        // 讀不到靜默略過
      }
      done += 1;
      opts.onProgress?.(done, ids.length);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, ids.length || 1) }, () => worker());
  await Promise.all(workers);
  return out;
}

/**
 * 把多案結果攤平成任務陣列（給撞期偵測用）。
 * @param {{ projectId: string, projectName: string, schedule: object[] }[]} projects
 */
export function flattenProjectSchedules(projects) {
  /** @type {object[]} */
  const tasks = [];
  for (const p of projects || []) {
    for (const row of p.schedule || []) {
      tasks.push({
        ...row,
        projectId: row.projectId || row['案號'] || p.projectId,
        案號: row['案號'] || p.projectId,
        projectName: row.projectName || row['案場名稱'] || p.projectName,
        案場名稱: row['案場名稱'] || p.projectName,
      });
    }
  }
  return tasks;
}
