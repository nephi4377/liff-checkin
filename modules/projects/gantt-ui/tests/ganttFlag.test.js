import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

describe('ganttFlag 預設關閉', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    // jsdom location
    window.history.pushState({}, '', '/modules/projects/managementconsole.html');
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('預設不啟用', async () => {
    const { isGanttTestEnabled, getScheduleViewMode } = await import('../ganttFlag.js');
    expect(isGanttTestEnabled()).toBe(false);
    expect(getScheduleViewMode()).toBe('cards');
  });

  it('URL ganttTest=1 啟用', async () => {
    window.history.pushState({}, '', '/modules/projects/managementconsole.html?ganttTest=1');
    const { isGanttTestEnabled } = await import('../ganttFlag.js');
    expect(isGanttTestEnabled()).toBe(true);
  });

  it('測試頁路徑視為啟用且不需 localStorage', async () => {
    window.history.pushState({}, '', '/modules/projects/gantt-test.html');
    const { isGanttTestEnabled } = await import('../ganttFlag.js');
    expect(isGanttTestEnabled()).toBe(true);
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
});
