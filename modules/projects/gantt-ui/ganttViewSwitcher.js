/**
 * 輕量「卡片／甘特」切換列：只依賴 ganttFlag，不拉 ganttController／demoData。
 * 卡片預設首屏用此模組；真正甘特畫面仍由 ganttBridge 延後載入。
 */

import {
  isGanttConsoleEntryEnabled,
  getScheduleViewMode,
  setScheduleViewMode,
  buildGanttTestUrl,
} from './ganttFlag.js';

const TOOLBAR_STYLE_ID = 'gantt-view-switcher-css';

const TOOLBAR_CSS = `
.gantt-test-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
  margin-bottom: 0.75rem;
  padding: 0.65rem 0.85rem;
  background: linear-gradient(180deg, #faf8f5 0%, #f3f1ed 100%);
  border: 1px solid #e8e4de;
  border-radius: 12px;
  font-size: 0.875rem;
  box-shadow: 0 1px 2px rgba(28, 25, 23, 0.04);
}
.gantt-test-toolbar .gantt-mode-btn {
  border: 1px solid #d6d3d1;
  background: #fffefb;
  color: #1c1917;
  border-radius: 8px;
  padding: 0.35rem 0.7rem;
  cursor: pointer;
  font-weight: 600;
  min-height: 44px;
  min-width: 44px;
  touch-action: manipulation;
}
.gantt-test-toolbar .gantt-mode-btn:hover { background: #f5f2ed; border-color: #a8a29e; }
.gantt-test-toolbar .gantt-mode-btn:active { background: #ebe7e1; }
.gantt-test-toolbar .gantt-mode-btn.is-active {
  background: #0f766e; color: #fff; border-color: #0f766e;
}
.gantt-test-toolbar .gantt-mode-btn.is-active:hover { background: #115e59; color: #fff; }
.gantt-test-toolbar a { color: #0f766e; font-weight: 600; }
.gantt-test-badge {
  color: #b45309; background: #fffbeb; border: 1px solid #fcd34d;
  border-radius: 6px; padding: 0.15rem 0.45rem; font-size: 0.75rem;
}
`;

export function ensureSwitcherStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(TOOLBAR_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = TOOLBAR_STYLE_ID;
  style.textContent = TOOLBAR_CSS;
  document.head.appendChild(style);
}

/**
 * @param {HTMLElement} scheduleContainer
 * @param {{ onModeChange?: (mode: 'cards'|'gantt') => void }} [handlers]
 */
export function mountViewSwitcher(scheduleContainer, handlers = {}) {
  if (!isGanttConsoleEntryEnabled() || !scheduleContainer) return null;
  ensureSwitcherStyles();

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
}

export {
  isGanttConsoleEntryEnabled,
  getScheduleViewMode,
  setScheduleViewMode,
  buildGanttTestUrl,
};
