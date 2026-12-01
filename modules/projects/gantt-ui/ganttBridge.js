/**
 * 主控台橋接：正式站在「工程排程」放卡片／甘特（新版）切換；預設卡片。
 * 緊急關閉（?ganttNew=0）時完全不介入。
 * 切換列本體在 ganttViewSwitcher（輕量）；本檔只在真正開甘特時載入。
 */

import {
  isGanttConsoleEntryEnabled,
  isGanttTestEnabled,
  getScheduleViewMode,
  setScheduleViewMode,
  buildGanttTestUrl,
} from './ganttFlag.js';
import {
  mountViewSwitcher as mountLightweightSwitcher,
  unmountViewSwitcher as unmountLightweightSwitcher,
} from './ganttViewSwitcher.js';
import { createGanttController } from './ganttController.js';
import { getDemoOverview, getDemoSchedule, getDemoHolidays, DEMO_PROJECT_ID } from './demoData.js';

let stylesInjected = false;
let controller = null;

export function ensureGanttStyles() {
  if (stylesInjected) return;
  if (typeof document === 'undefined') return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./ganttStyles.css', import.meta.url).href;
  link.dataset.ganttTestCss = '1';
  document.head.appendChild(link);
  stylesInjected = true;
}

/**
 * 在排程容器上方放切換鈕（入口開啟時）。
 * @param {HTMLElement} scheduleContainer
 * @param {{ onModeChange: (mode: 'cards'|'gantt') => void }} handlers
 */
export function mountViewSwitcher(scheduleContainer, handlers = {}) {
  // 無障礙／分頁顯示邏輯在 ganttViewSwitcher（#382）；此處只委派輕量模組
  return mountLightweightSwitcher(scheduleContainer, handlers);
}

export function unmountViewSwitcher() {
  unmountLightweightSwitcher();
  controller?.destroy();
  controller = null;
}

/**
 * 渲染甘特到 #schedule-container（或指定 mount）。
 */
export function renderGanttSchedule(mountEl, ctx = {}) {
  ensureGanttStyles();
  if (controller) {
    controller.destroy();
    controller = null;
  }

  const demoMode = !!ctx.demoMode || ctx.projectId === DEMO_PROJECT_ID;
  const schedule = demoMode && (!ctx.schedule || ctx.schedule.length === 0)
    ? getDemoSchedule()
    : ctx.schedule || [];
  const overview = demoMode && !ctx.overview ? getDemoOverview() : ctx.overview || {};
  const holidays = ctx.holidays || (demoMode ? getDemoHolidays() : []);

  controller = createGanttController(mountEl, {
    overview,
    schedule,
    holidays,
    projectId: ctx.projectId,
    loadFailed: !!ctx.loadFailed,
    demoMode,
    canEdit: ctx.canEdit !== false,
    baselineCount: ctx.baselineCount || 0,
    saveFn: ctx.saveFn,
    reloadFn: ctx.reloadFn,
    templateFn: ctx.templateFn,
    templateRows: ctx.templateRows,
    crossProjectSchedules: ctx.crossProjectSchedules,
    listOtherProjectIdsFn: ctx.listOtherProjectIdsFn,
    fetchProjectScheduleFn: ctx.fetchProjectScheduleFn,
  });

  mountEl.style.display = '';
  return controller;
}

export function getActiveGanttController() {
  return controller;
}

export {
  isGanttConsoleEntryEnabled,
  isGanttTestEnabled,
  getScheduleViewMode,
  setScheduleViewMode,
  buildGanttTestUrl,
  getDemoOverview,
  getDemoSchedule,
  DEMO_PROJECT_ID,
};
