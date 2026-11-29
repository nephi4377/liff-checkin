import { describe, it, expect } from 'vitest';
import {
  isNonWorkingDay,
  isWorkingDay,
  addWorkdays,
  workdayDeltaBetween,
  workdaysInclusive,
} from '../src/workdays.js';
import { buildHolidaySet } from '../src/holidays.js';

describe('workdays：週六上班、週日＋假日跳過', () => {
  const holidays = buildHolidaySet(['2026-10-10']);

  it('週六是工作天', () => {
    expect(isWorkingDay('2026-11-28', holidays)).toBe(true); // 週六
  });

  it('週日非工作天', () => {
    expect(isNonWorkingDay('2026-11-29', holidays)).toBe(true);
  });

  it('國慶放假', () => {
    expect(isNonWorkingDay('2026-10-10', holidays)).toBe(true);
  });

  it('加 1 工作天：週五 → 週六（週六上班）', () => {
    expect(addWorkdays('2026-11-27', 1, holidays)).toBe('2026-11-28');
  });

  it('加 1 工作天：週六 → 下週一（跳過週日）', () => {
    expect(addWorkdays('2026-11-28', 1, holidays)).toBe('2026-11-30');
  });

  it('工作天位移可為負', () => {
    expect(addWorkdays('2026-11-30', -1, holidays)).toBe('2026-11-28');
  });

  it('workdayDeltaBetween 跨週日', () => {
    expect(workdayDeltaBetween('2026-11-28', '2026-11-30', holidays)).toBe(1);
  });

  it('區間工作天含頭含尾', () => {
    // 週五～週一：五、六、一 = 3（日不算）
    expect(workdaysInclusive('2026-11-27', '2026-11-30', holidays)).toBe(3);
  });
});
