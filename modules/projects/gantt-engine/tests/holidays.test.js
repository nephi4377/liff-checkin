import { describe, it, expect } from 'vitest';
import {
  TW_HOLIDAYS_2025_2027,
  TW_HOLIDAY_NAMES,
  holidayName,
  holidayShortName,
  buildHolidaySet,
} from '../src/holidays.js';

describe('台灣國定假日設定檔', () => {
  it('含 2026、2027 主要假日', () => {
    expect(TW_HOLIDAYS_2025_2027.has('2026-01-01')).toBe(true);
    expect(TW_HOLIDAYS_2025_2027.has('2026-10-10')).toBe(true);
    expect(TW_HOLIDAYS_2025_2027.has('2027-01-01')).toBe(true);
    expect(TW_HOLIDAYS_2025_2027.has('2027-10-10')).toBe(true);
  });

  it('名稱對照完整', () => {
    expect(holidayName('2026-01-01')).toBe('開國紀念日');
    expect(holidayName('2026-10-10')).toBe('國慶日');
    expect(holidayName('2027-05-01')).toBe('勞動節');
    expect(holidayName('2099-01-01')).toBeNull();
    expect(Object.keys(TW_HOLIDAY_NAMES).length).toBe(TW_HOLIDAYS_2025_2027.size);
  });

  it('短名適合表頭', () => {
    expect(holidayShortName('2026-01-01')).toBe('元旦');
    expect(holidayShortName('2026-10-10')).toBe('國慶');
  });

  it('buildHolidaySet 聯集內建；preferBackendOnly 只用後端', () => {
    const merged = buildHolidaySet(['2099-12-31']);
    expect(merged.has('2026-01-01')).toBe(true);
    expect(merged.has('2099-12-31')).toBe(true);
    const backendOnly = buildHolidaySet(['2099-12-31'], { preferBackendOnly: true });
    expect(backendOnly.has('2099-12-31')).toBe(true);
    expect(backendOnly.has('2026-01-01')).toBe(false);
  });
});
