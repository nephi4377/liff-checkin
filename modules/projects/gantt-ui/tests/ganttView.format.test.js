import { describe, it, expect, beforeEach } from 'vitest';
import { formatShortRange, renderGanttView, syncVerticalAlignment } from '../ganttView.js';
import { getDemoSchedule, getDemoOverview, getDemoHolidays } from '../demoData.js';
import { fromLegacySchedule, buildHolidaySet, computeTimelineRange } from '../../gantt-engine/src/index.js';

describe('formatShortRange', () => {
  it('把 YYYY-MM-DD 縮成 11/23–12/12', () => {
    expect(formatShortRange('2026-11-23', '2026-12-12')).toBe('11/23–12/12');
  });

  it('缺值顯示 —', () => {
    expect(formatShortRange(null, '2026-12-12')).toBe('—');
    expect(formatShortRange('2026-11-23', '')).toBe('—');
  });
});

describe('renderGanttView 第四輪', () => {
  let root;

  beforeEach(() => {
    document.body.innerHTML = '<div id="g"></div>';
    root = document.getElementById('g');
  });

  it('不渲染 date 輸入與編日期；有狀態膠囊與兩段切換', () => {
    const rows = fromLegacySchedule(getDemoSchedule());
    const holidays = buildHolidaySet(getDemoHolidays());
    renderGanttView(
      root,
      {
        rows,
        range: computeTimelineRange(rows, { padDays: 7 }),
        holidays,
        zoom: 'day',
        cascadeMode: 'none',
        overview: getDemoOverview(),
      },
      {}
    );
    expect(root.querySelectorAll('input[type="date"]').length).toBe(0);
    expect(root.textContent).not.toContain('編日期');
    expect(root.querySelectorAll('[data-testid="gantt-status-badge"]').length).toBeGreaterThan(0);
    expect(root.querySelector('[data-testid="gantt-cascade-toggle"]')).toBeTruthy();
    expect(root.querySelector('[data-testid="gantt-date-range"]')?.textContent).toMatch(/\d+\/\d+/);
    expect(root.querySelector('.gantt-bar-label')).toBeTruthy();
  });

  it('syncVerticalAlignment 會寫入右側列高並回傳列數', () => {
    const rows = fromLegacySchedule(getDemoSchedule());
    const holidays = buildHolidaySet(getDemoHolidays());
    renderGanttView(
      root,
      {
        rows,
        range: computeTimelineRange(rows, { padDays: 7 }),
        holidays,
        zoom: 'day',
        cascadeMode: 'none',
      },
      {}
    );
    const result = syncVerticalAlignment(root);
    expect(result.rowCount).toBe(rows.length);
    const gantt = root.querySelector('.gantt-row');
    expect(gantt?.style.height || gantt?.style.minHeight).toBeTruthy();
  });

  it('國定假日顯示名稱；週末底色；撞期列紅框；避開假日開關', () => {
    const rows = fromLegacySchedule(getDemoSchedule());
    const holidays = buildHolidaySet(['2026-10-10', '2026-01-01']);
    const conflictByRowId = new Map([
      [
        rows[2].id,
        {
          hasConflict: true,
          tooltip: '同師傅／工班「示範木作」在其他案也有排：案 658：11/28～12/01',
        },
      ],
    ]);
    renderGanttView(
      root,
      {
        rows,
        range: { start: '2026-10-05', end: '2026-10-12' },
        holidays,
        zoom: 'day',
        cascadeMode: 'none',
        conflictByRowId,
        viewMode: 'project',
        canEditDates: true,
      },
      {}
    );
    expect(root.querySelector('[data-testid="gantt-holiday-name"]')?.textContent).toMatch(/國慶/);
    expect(root.querySelector('.gantt-day.is-holiday')).toBeTruthy();
    expect(root.querySelector('.gantt-day.is-weekend')).toBeTruthy();
    expect(root.querySelector('[data-testid="gantt-conflict-row"]')).toBeTruthy();
    expect(root.querySelector('.gantt-bar-planned.is-conflict')).toBeTruthy();
    expect(root.querySelector('[data-testid="gantt-conflict-tip"]')?.textContent).toContain('案 658');
    expect(root.querySelector('[data-testid="gantt-view-assignee"]')).toBeTruthy();
    expect(root.querySelector('[data-testid="gantt-avoid-holidays-toggle"]')).toBeTruthy();
  });

  it('本案空排程仍顯示依師傅切換', () => {
    renderGanttView(
      root,
      {
        rows: [],
        range: { start: '2026-11-01', end: '2026-11-30' },
        holidays: buildHolidaySet([]),
        zoom: 'day',
        empty: true,
        emptyKind: 'project',
        viewMode: 'project',
        canTemplate: true,
      },
      {}
    );
    expect(root.querySelector('[data-testid="gantt-empty"]')).toBeTruthy();
    expect(root.querySelector('[data-testid="gantt-view-assignee"]')).toBeTruthy();
  });

  it('依師傅模式顯示只讀徽章且無拖拉把手', () => {
    const rows = fromLegacySchedule(getDemoSchedule()).map((r) => ({
      ...r,
      projectName: '示範',
      readOnly: true,
    }));
    renderGanttView(
      root,
      {
        rows,
        range: computeTimelineRange(rows, { padDays: 7 }),
        holidays: buildHolidaySet(getDemoHolidays()),
        zoom: 'day',
        viewMode: 'assignee',
        canEditDates: false,
        assigneeGroupHeaders: new Map([[rows[0].id, rows[0].assignee]]),
      },
      {}
    );
    expect(root.querySelector('[data-testid="gantt-readonly-badge"]')).toBeTruthy();
    expect(root.querySelectorAll('.gantt-handle').length).toBe(0);
    expect(root.querySelector('[data-testid="gantt-save"]')).toBeNull();
    expect(root.querySelector('[data-testid="gantt-assignee-group"]')?.textContent).toBeTruthy();
  });
});
