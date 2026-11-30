import { describe, it, expect, beforeEach } from 'vitest';
import { createGanttController } from '../ganttController.js';
import { getDemoSchedule, getDemoOverview, getDemoHolidays } from '../demoData.js';

describe('ganttController 防呆', () => {
  let mount;

  beforeEach(() => {
    document.body.innerHTML = '<div id="m"></div>';
    mount = document.getElementById('m');
  });

  it('讀取失敗顯示錯誤文案且鎖存檔', () => {
    createGanttController(mount, {
      loadFailed: true,
      overview: getDemoOverview(),
      schedule: getDemoSchedule(),
      holidays: getDemoHolidays(),
    });
    expect(mount.textContent).toContain('讀取失敗，不是沒有排程');
    expect(mount.textContent).not.toContain('這一案還沒有排程');
    const save = mount.querySelector('[data-testid="gantt-save"]');
    expect(save).toBeNull(); // 錯誤畫面無存檔鈕
  });

  it('空排程才顯示尚未有排程', () => {
    createGanttController(mount, {
      loadFailed: false,
      overview: getDemoOverview(),
      schedule: [],
      demoMode: true,
    });
    expect(mount.textContent).toContain('這一案還沒有排程');
  });

  it('存檔失敗不得顯示已儲存', async () => {
    const c = createGanttController(mount, {
      demoMode: false,
      overview: getDemoOverview(),
      schedule: getDemoSchedule(),
      holidays: getDemoHolidays(),
      saveFn: async () => ({ success: false, message: 'boom' }),
    });
    await c.simulateSaveFailure();
    expect(mount.textContent).toContain('沒有存成功');
    expect(mount.textContent).not.toMatch(/已儲存(?![\s\S]*沒有)/);
    const status = mount.querySelector('[data-testid="gantt-status"]');
    expect(status.textContent).toContain('沒有存成功');
    expect(status.className).toContain('is-error');
  });

  it('示範模式可渲染橫條', () => {
    createGanttController(mount, {
      demoMode: true,
      overview: getDemoOverview(),
      schedule: getDemoSchedule(),
      holidays: getDemoHolidays(),
    });
    expect(mount.querySelectorAll('[data-testid="gantt-bar"]').length).toBeGreaterThan(0);
    expect(mount.querySelector('[data-testid="gantt-root"]')).toBeTruthy();
  });
});
