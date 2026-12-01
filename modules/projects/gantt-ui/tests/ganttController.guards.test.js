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
    expect(mount.textContent).toContain('讀取排程失敗，不是沒有排程');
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

  it('空排程仍可切依師傅看全部案件', () => {
    createGanttController(mount, {
      loadFailed: false,
      overview: getDemoOverview(),
      schedule: [],
      demoMode: true,
    });
    expect(mount.querySelector('[data-testid="gantt-empty"]')).toBeTruthy();
    expect(mount.querySelector('[data-testid="gantt-view-assignee"]')).toBeTruthy();
  });

  it('Undo／Redo 後重算撞期標示', async () => {
    const c = createGanttController(mount, {
      demoMode: true,
      overview: getDemoOverview(),
      schedule: getDemoSchedule(),
      holidays: getDemoHolidays(),
    });
    const wood = c.getRows().find((r) => r.trade === '木作工程');
    expect(wood).toBeTruthy();
    expect(c.getConflictInfo(wood.id)?.hasConflict).toBe(true);

    // 把木作挪到不與他案撞的區間
    c.applyFieldChangeForTest(wood.id, 'plannedStart', '2026-12-20');
    c.applyFieldChangeForTest(wood.id, 'plannedEnd', '2026-12-22');
    const woodAfter = c.getRows().find((r) => r.id === wood.id);
    expect(c.getConflictInfo(woodAfter.id)?.hasConflict).toBe(false);

    await c.undoForTest();
    await c.undoForTest();
    const woodUndo = c.getRows().find((r) => r.id === wood.id);
    expect(woodUndo.plannedStart).toBe('2026-11-23');
    expect(c.getConflictInfo(woodUndo.id)?.hasConflict).toBe(true);

    await c.redoForTest();
    await c.redoForTest();
    const woodRedo = c.getRows().find((r) => r.id === wood.id);
    expect(c.getConflictInfo(woodRedo.id)?.hasConflict).toBe(false);
  });

  it('背景跨案載入重畫：拖拉中延後；有預覽則還原', () => {
    const c = createGanttController(mount, {
      demoMode: true,
      overview: getDemoOverview(),
      schedule: getDemoSchedule(),
      holidays: getDemoHolidays(),
    });
    expect(mount.querySelector('[data-testid="gantt-preview"]')).toBeNull();

    c.simulateBackgroundCrossLoadPaintForTest({ withFakePreview: true });
    expect(mount.querySelector('[data-testid="gantt-preview"]')).toBeTruthy();
    expect(mount.textContent).toContain('放開後預覽');

    // 拖拉中：不應清掉既有畫面結構到無法還原（此路徑不呼叫完整 paint）
    const beforeHtml = mount.innerHTML;
    c.simulateBackgroundCrossLoadPaintForTest({ simulateDrag: true });
    expect(mount.innerHTML).toBe(beforeHtml);
  });
});
