/**
 * 主控台橋接：正式站在「工程排程」放卡片／甘特（新版）切換；預設卡片。
 * 緊急關閉（?ganttNew=0）時完全不介入。
 */

import {
  isGanttConsoleEntryEnabled,
  isGanttTestEnabled,
  getScheduleViewMode,
  setScheduleViewMode,
  buildGanttTestUrl,
} from './ganttFlag.js';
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
  if (!isGanttConsoleEntryEnabled() || !scheduleContainer) return null;
  ensureGanttStyles();

  let bar = document.getElementById('gantt-test-toolbar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'gantt-test-toolbar';
    bar.className = 'gantt-test-toolbar';
    bar.dataset.testid = 'gantt-test-toolbar';
    scheduleContainer.parentElement?.insertBefore(bar, scheduleContainer);
  }

  const mode = getScheduleViewMode();
  const testUrl = buildGanttTestUrl({
    origin: window.location.origin,
    projectId: new URLSearchParams(window.location.search).get('id') || '',
    demo: true,
  });

  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', '排程視圖切換');
  // 切換列掛在 #main-content，非排程分頁時先藏，避免蓋到日誌；導覽切到排程再開
  const scheduleActive =
    document.querySelector('.main-nav .nav-button.active')?.dataset?.view === 'schedule';
  bar.style.display = scheduleActive ? '' : 'none';
  bar.innerHTML = `
    <span class="gantt-test-badge">排程視圖</span>
    <button type="button" class="gantt-mode-btn ${mode === 'cards' ? 'is-active' : ''}" data-mode="cards" data-testid="gantt-mode-cards" aria-pressed="${mode === 'cards' ? 'true' : 'false'}" aria-label="切換到卡片排程">卡片排程</button>
    <button type="button" class="gantt-mode-btn ${mode === 'gantt' ? 'is-active' : ''}" data-mode="gantt" data-testid="gantt-mode-new" aria-pressed="${mode === 'gantt' ? 'true' : 'false'}" aria-label="切換到甘特圖">甘特圖（新版）</button>
    <a href="${testUrl}" data-testid="gantt-demo-link" style="font-size:0.8rem;margin-left:0.25rem">示範測試頁</a>
  `;

  bar.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.getAttribute('data-mode');
      setScheduleViewMode(m);
      handlers.onModeChange?.(m);
    });
  });

  return bar;
}

export function unmountViewSwitcher() {
  document.getElementById('gantt-test-toolbar')?.remove();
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
