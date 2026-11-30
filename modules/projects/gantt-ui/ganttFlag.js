/**
 * 甘特圖（新版）入口開關。
 *
 * 正式主控台：預設開啟「卡片／甘特（新版）」切換（預設仍停在卡片）。
 * 緊急關閉：URL ?ganttNew=0 或 ?ganttTest=0，或 localStorage gantt_new_enabled=0。
 * 獨立測試頁：路徑本身視為開啟；demo 連結仍用 ?ganttTest=1&demo=1。
 */

export const FLAG_STORAGE_KEY = 'gantt_test_enabled'; // 舊鍵；仍可當備援強制開
export const NEW_FLAG_STORAGE_KEY = 'gantt_new_enabled'; // '1' 開／'0' 關
export const VIEW_MODE_KEY = 'gantt_schedule_view_mode'; // 'cards' | 'gantt'

export function isGanttTestPage() {
  if (typeof window === 'undefined' || !window.location) return false;
  const path = window.location.pathname || '';
  return /gantt-test\.html?$/i.test(path) || /\/gantt-test\/?$/i.test(path);
}

/**
 * 正式主控台是否顯示「甘特圖（新版）」切換入口。
 * 預設 true；可用 URL／localStorage 緊急關閉。
 */
export function isGanttConsoleEntryEnabled() {
  if (typeof window === 'undefined') return true;
  if (isGanttTestPage()) return true;
  try {
    const params = new URLSearchParams(window.location.search || '');
    if (
      params.get('ganttNew') === '0' ||
      params.get('ganttNew') === 'false' ||
      params.get('ganttTest') === '0' ||
      params.get('ganttTest') === 'false'
    ) {
      return false;
    }
    if (
      params.get('ganttNew') === '1' ||
      params.get('ganttNew') === 'true' ||
      params.get('ganttTest') === '1' ||
      params.get('ganttTest') === 'true'
    ) {
      return true;
    }
  } catch (_) {
    /* ignore */
  }
  try {
    const v = window.localStorage.getItem(NEW_FLAG_STORAGE_KEY);
    if (v === '0') return false;
    if (v === '1') return true;
    // 舊測試鍵仍可強制開啟（相容第五輪前習慣）
    if (window.localStorage.getItem(FLAG_STORAGE_KEY) === '1') return true;
  } catch (_) {
    /* ignore */
  }
  return true; // 階段 1：正式主控台預設有入口
}

/** @deprecated 請改用 isGanttConsoleEntryEnabled；保留別名避免舊呼叫炸掉 */
export function isGanttTestEnabled() {
  return isGanttConsoleEntryEnabled();
}

/** @param {boolean} on */
export function setGanttTestEnabled(on) {
  try {
    if (on) {
      window.localStorage.setItem(NEW_FLAG_STORAGE_KEY, '1');
      window.localStorage.setItem(FLAG_STORAGE_KEY, '1');
    } else {
      window.localStorage.setItem(NEW_FLAG_STORAGE_KEY, '0');
      window.localStorage.removeItem(FLAG_STORAGE_KEY);
    }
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
  return 'cards'; // 正式期預設仍是卡片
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
 * 獨立測試頁連結。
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
