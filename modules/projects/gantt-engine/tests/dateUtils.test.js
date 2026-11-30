import { describe, it, expect } from 'vitest';
import {
  isValidDateStr,
  parseDate,
  formatDate,
  calendarDaysInclusive,
  addCalendarDays,
  dayOfWeek,
  eachDateInclusive,
} from '../src/dateUtils.js';

describe('dateUtils', () => {
  it('validates YYYY-MM-DD', () => {
    expect(isValidDateStr('2025-11-25')).toBe(true);
    expect(isValidDateStr('2025-02-30')).toBe(false);
    expect(isValidDateStr('11/25/2025')).toBe(false);
  });

  it('案 658 木作 11/25～12/27 = 33 日曆天', () => {
    expect(calendarDaysInclusive('2025-11-25', '2025-12-27')).toBe(33);
  });

  it('1 天小項目開始＝結束', () => {
    expect(calendarDaysInclusive('2026-03-01', '2026-03-01')).toBe(1);
  });

  it('結束早於開始回 null', () => {
    expect(calendarDaysInclusive('2026-03-05', '2026-03-01')).toBe(null);
  });

  it('addCalendarDays 跨月', () => {
    expect(addCalendarDays('2026-01-30', 3)).toBe('2026-02-02');
    expect(addCalendarDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('dayOfWeek：週六=6 週日=0', () => {
    expect(dayOfWeek('2026-11-28')).toBe(6); // 週六
    expect(dayOfWeek('2026-11-29')).toBe(0); // 週日
  });

  it('eachDateInclusive', () => {
    expect(eachDateInclusive('2026-03-01', '2026-03-03')).toEqual([
      '2026-03-01',
      '2026-03-02',
      '2026-03-03',
    ]);
  });

  it('parse/format roundtrip', () => {
    const d = parseDate('2026-06-15');
    expect(formatDate(d)).toBe('2026-06-15');
  });
});
