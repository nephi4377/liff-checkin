import { describe, it, expect } from 'vitest';
import { buildHolidaySet } from '../src/holidays.js';
import {
  nextWorkingDayOnOrAfter,
  applyAvoidHolidaysToRow,
  applyAvoidHolidaysToPreview,
} from '../src/avoidHolidays.js';

describe('避開假日（不強制）', () => {
  const holidays = buildHolidaySet(['2026-10-10']);

  it('工作日不動；週日／假日往後推', () => {
    expect(nextWorkingDayOnOrAfter('2026-11-27', holidays)).toBe('2026-11-27'); // 五
    expect(nextWorkingDayOnOrAfter('2026-11-29', holidays)).toBe('2026-11-30'); // 日→一
    expect(nextWorkingDayOnOrAfter('2026-10-10', holidays)).toBe('2026-10-12'); // 六國慶→下週一（10/11 日）
  });

  it('enabled=false 不改', () => {
    const row = {
      id: '1',
      plannedStart: '2026-11-29',
      plannedEnd: '2026-11-30',
    };
    const out = applyAvoidHolidaysToRow(row, holidays, { enabled: false });
    expect(out.plannedStart).toBe('2026-11-29');
  });

  it('enabled=true：起日避開週日並保留日曆天數', () => {
    const row = {
      id: '1',
      plannedStart: '2026-11-29', // 日
      plannedEnd: '2026-11-30', // 1 天跨到一 → 日曆 2 天
    };
    const out = applyAvoidHolidaysToRow(row, holidays, { enabled: true });
    expect(out.plannedStart).toBe('2026-11-30');
    expect(out.plannedEnd).toBe('2026-12-01');
  });

  it('preview changes 可整批套用', () => {
    const preview = {
      changes: [
        {
          kind: 'dragged',
          id: 'a',
          before: { plannedStart: '2026-11-28', plannedEnd: '2026-11-28' },
          after: { plannedStart: '2026-11-29', plannedEnd: '2026-11-29' },
        },
      ],
    };
    const out = applyAvoidHolidaysToPreview(preview, holidays, { enabled: true });
    expect(out.changes[0].after.plannedStart).toBe('2026-11-30');
  });
});
