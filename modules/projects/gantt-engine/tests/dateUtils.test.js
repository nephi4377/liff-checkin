import { describe, it, expect } from 'vitest';
import {
  isValidDateStr,
  parseDate,
  formatDate,
  compareDates,
  calendarDaysInclusive,
  addCalendarDays,
  dayOfWeek,
  eachDateInclusive,
  todayStr,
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

  it('compareDates 可比較字串與 Date', () => {
    expect(compareDates('2026-03-01', '2026-03-05')).toBeLessThan(0);
    expect(compareDates('2026-03-05', '2026-03-05')).toBe(0);
    expect(compareDates('2026-03-10', '2026-03-01')).toBeGreaterThan(0);
    expect(Number.isNaN(compareDates('bad', '2026-03-01'))).toBe(true);
    const d = parseDate('2026-04-01');
    expect(compareDates(d, '2026-04-02')).toBeLessThan(0);
  });

  it('todayStr 取本地午夜 YYYY-MM-DD', () => {
    expect(todayStr(new Date(2026, 2, 15, 23, 59, 59))).toBe('2026-03-15');
    expect(todayStr(new Date(2026, 0, 1, 0, 0, 0))).toBe('2026-01-01');
  });

  it('非法日期／空字串不通過', () => {
    expect(parseDate('')).toBe(null);
    expect(parseDate('2026-13-01')).toBe(null);
    expect(addCalendarDays('nope', 1)).toBe(null);
    expect(eachDateInclusive('2026-03-05', '2026-03-01')).toEqual([]);
  });
});
