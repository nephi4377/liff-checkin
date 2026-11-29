/**
 * 甘特圖測試開關（預設關閉）。
 * 開啟方式（任一）：
 * - URL：?ganttTest=1
 * - localStorage：gantt_test_enabled=1
 * - 獨立測試頁本身視為開啟
 *
 * 關閉時主控台行為與改前完全相同（無切換鈕、不載入甘特）。
 */

export const FLAG_STORAGE_KEY = 'gantt_test_enabled';
export const VIEW_MODE_KEY = 'gantt_schedule_view_mode'; // 'cards' | 'gantt'

export function isGanttTestPage() {
  if (typeof window === 'undefined' || !window.location) return false;
  const path = window.location.pathname || '';
  return /gantt-test\.html?$/i.test(path) || /\/gantt-test\/?$/i.test(path);
}

export function isGanttTestEnabled() {
  if (typeof window === 'undefined') return false;
  if (isGanttTestPage()) return true;
  try {
    const params = new URLSearchParams(window.location.search || '');
    if (params.get('ganttTest') === '1' || params.get('ganttTest') === 'true') return true;
    if (params.get('ganttTest') === '0' || params.get('ganttTest') === 'false') return false;
  } catch (_) {
    /* ignore */
  }
  try {
    return window.localStorage.getItem(FLAG_STORAGE_KEY) === '1';
  } catch (_) {
    return false;
  }
}

/** @param {boolean} on */
export function setGanttTestEnabled(on) {
  try {
    if (on) window.localStorage.setItem(FLAG_STORAGE_KEY, '1');
    else window.localStorage.removeItem(FLAG_STORAGE_KEY);
  } catch (_) {
    /* ignore */
  }
}

/** @returns {'cards'|'gantt'} */
export function getScheduleViewMode() {
  if (isGanttTestPage()) return 'gantt';
  try {
    const v = window.localStorage.getItem(VIEW_MODE_KEY);
    if (v === 'gantt' || v === 'cards') return v;
  } catch (_) {
    /* ignore */
  }
  return 'cards'; // 測試期預設仍是卡片
}

/** @param {'cards'|'gantt'} mode */
export function setScheduleViewMode(mode) {
  try {
    window.localStorage.setItem(VIEW_MODE_KEY, mode === 'gantt' ? 'gantt' : 'cards');
  } catch (_) {
    /* ignore */
  }
}

/**
 * 測試連結格式（給豪哥試用）。
 * 有案號時預設開真實排程（demo=0）；無案號才開示範。
 * @param {{ origin?: string, projectId?: string, demo?: boolean }} [opts]
 */
export function buildGanttTestUrl(opts = {}) {
  const origin = opts.origin || (typeof window !== 'undefined' ? window.location.origin : '');
  const hasId = !!(opts.projectId && String(opts.projectId).trim());
  const demo = opts.demo != null ? !!opts.demo : !hasId;
  const id = hasId ? `&id=${encodeURIComponent(String(opts.projectId).trim())}` : '';
  return `${origin}/modules/projects/gantt-test.html?ganttTest=1${id}&demo=${demo ? '1' : '0'}`;
}
