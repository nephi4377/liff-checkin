import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

describe('ganttFlag 正式入口', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    window.history.pushState({}, '', '/modules/projects/managementconsole.html');
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('正式主控台預設開啟入口，視圖仍預設卡片', async () => {
    const { isGanttConsoleEntryEnabled, getScheduleViewMode } = await import('../ganttFlag.js');
    expect(isGanttConsoleEntryEnabled()).toBe(true);
    expect(getScheduleViewMode()).toBe('cards');
  });

  it('URL ganttNew=0 可緊急關閉', async () => {
    window.history.pushState({}, '', '/modules/projects/managementconsole.html?ganttNew=0');
    const { isGanttConsoleEntryEnabled } = await import('../ganttFlag.js');
    expect(isGanttConsoleEntryEnabled()).toBe(false);
  });

  it('URL ganttTest=0 亦可緊急關閉（相容舊參數）', async () => {
    window.history.pushState({}, '', '/modules/projects/managementconsole.html?ganttTest=0');
    const { isGanttConsoleEntryEnabled } = await import('../ganttFlag.js');
    expect(isGanttConsoleEntryEnabled()).toBe(false);
  });

  it('測試頁路徑視為開啟且不需 localStorage', async () => {
    window.history.pushState({}, '', '/modules/projects/gantt-test.html');
    const { isGanttConsoleEntryEnabled } = await import('../ganttFlag.js');
    expect(isGanttConsoleEntryEnabled()).toBe(true);
    expect(localStorage.getItem('gantt_test_enabled')).toBe(null);
  });

  it('測試連結格式：有案號走真實、無案號走示範', async () => {
    const { buildGanttTestUrl } = await import('../ganttFlag.js');
    const real = buildGanttTestUrl({ origin: 'https://example.com', projectId: '752' });
    expect(real).toContain('/modules/projects/gantt-test.html?ganttTest=1');
    expect(real).toContain('demo=0');
    expect(real).toContain('id=752');
    const demo = buildGanttTestUrl({ origin: 'https://example.com' });
    expect(demo).toContain('demo=1');
  });

  it('isGanttTestEnabled 與正式入口別名一致', async () => {
    const { isGanttTestEnabled, isGanttConsoleEntryEnabled } = await import('../ganttFlag.js');
    expect(isGanttTestEnabled()).toBe(isGanttConsoleEntryEnabled());
  });
});
