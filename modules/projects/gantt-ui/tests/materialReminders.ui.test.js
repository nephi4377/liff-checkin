import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createGanttController } from '../ganttController.js';
import { renderGanttView } from '../ganttView.js';
import { getDemoSchedule, getDemoOverview, getDemoHolidays } from '../demoData.js';
import {
  fromLegacySchedule,
  buildHolidaySet,
  computeTimelineRange,
  buildMaterialReminders,
} from '../../gantt-engine/src/index.js';

describe('階段4 UI：叫料／進場前提醒', () => {
  let mount;

  beforeEach(() => {
    document.body.innerHTML = '<div id="m"></div>';
    mount = document.getElementById('m');
  });

  it('示範排程渲染提醒面板與木作／系統櫃／盧師傅節點', () => {
    const rows = fromLegacySchedule(getDemoSchedule());
    const holidays = buildHolidaySet(getDemoHolidays());
    const reminders = buildMaterialReminders(rows, holidays);
    expect(reminders.length).toBeGreaterThan(0);

    renderGanttView(
      mount,
      {
        rows,
        range: computeTimelineRange(rows, { padDays: 7 }),
        holidays,
        zoom: 'day',
        cascadeMode: 'cascade',
        materialReminders: reminders,
        overview: getDemoOverview(),
      },
      {}
    );

    expect(mount.querySelector('[data-testid="gantt-reminder-panel"]')).toBeTruthy();
    expect(mount.textContent).toContain('木作叫料');
    expect(mount.textContent).toContain('系統櫃');
    expect(mount.textContent).toContain('盧師傅組裝');
    expect(mount.textContent).toContain('不自動發 LINE');
    expect(mount.querySelectorAll('[data-testid="gantt-reminder-copy"]').length).toBeGreaterThan(0);
  });

  it('複製草稿只寫剪貼簿、不發 LINE；狀態提示成功', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const c = createGanttController(mount, {
      demoMode: true,
      overview: getDemoOverview(),
      schedule: getDemoSchedule(),
      holidays: getDemoHolidays(),
    });

    const items = c.getMaterialRemindersForTest();
    expect(items.length).toBeGreaterThan(0);
    await c.copyReminderDraftForTest(items[0].id);
    expect(writeText).toHaveBeenCalledTimes(1);
    const pasted = writeText.mock.calls[0][0];
    expect(pasted).toContain('不會自動發 LINE');
    expect(mount.querySelector('[data-testid="gantt-status"]')?.textContent).toMatch(/已複製/);
  });

  it('依師傅檢視不顯示提醒面板（避免跨案雜訊）', async () => {
    const c = createGanttController(mount, {
      demoMode: true,
      overview: getDemoOverview(),
      schedule: getDemoSchedule(),
      holidays: getDemoHolidays(),
    });
    expect(mount.querySelector('[data-testid="gantt-reminder-panel"]')).toBeTruthy();
    await c.setViewModeForTest('assignee');
    expect(mount.querySelector('[data-testid="gantt-root"]')?.getAttribute('data-view-mode')).toBe(
      'assignee'
    );
    expect(mount.querySelector('[data-testid="gantt-reminder-panel"]')).toBeNull();
  });

  it('複製草稿重畫時保留 pendingPreview（Codex P2）', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const c = createGanttController(mount, {
      demoMode: true,
      overview: getDemoOverview(),
      schedule: getDemoSchedule(),
      holidays: getDemoHolidays(),
    });

    c.simulateBackgroundCrossLoadPaintForTest({ withFakePreview: true });
    expect(mount.querySelector('[data-testid="gantt-preview"]')).toBeTruthy();

    const items = c.getMaterialRemindersForTest();
    await c.copyReminderDraftForTest(items[0].id);

    expect(writeText).toHaveBeenCalled();
    expect(mount.querySelector('[data-testid="gantt-preview"]')).toBeTruthy();
    expect(mount.textContent).toContain('放開後預覽');
    expect(mount.querySelector('[data-testid="gantt-status"]')?.textContent).toMatch(/已複製/);
  });
});
