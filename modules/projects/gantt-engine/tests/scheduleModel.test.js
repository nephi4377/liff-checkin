import { describe, it, expect, beforeEach } from 'vitest';
import {
  fromLegacyTask,
  toLegacyTask,
  fromLegacySchedule,
  toLegacySchedule,
  clampRowDates,
  rowDurationInfo,
  resetIdSeq,
} from '../src/scheduleModel.js';

describe('scheduleModel 雙向相容', () => {
  beforeEach(() => resetIdSeq(0));

  it('legacy → 內部 → legacy 保留既有欄位', () => {
    const raw = {
      案號: '752',
      階段: '木作工程',
      工種: '木作工程',
      任務項目: '木作主體工程',
      任務說明: '天花板',
      '負責人/工班': '王師傅',
      預計開始日: '2026-03-01',
      預計完成日: '2026-03-15',
      狀態: '施工中',
      備註: 'ok',
    };
    const row = fromLegacyTask(raw);
    expect(row.plannedStart).toBe('2026-03-01');
    expect(row.plannedEnd).toBe('2026-03-15');
    expect(row.actualStart).toBe(null);
    expect(row.status).toBe('施工中');

    const back = toLegacyTask(row);
    expect(back['預計開始日']).toBe('2026-03-01');
    expect(back['預計完成日']).toBe('2026-03-15');
    expect(back['狀態']).toBe('施工中');
    expect(back['實際開始日']).toBeUndefined(); // 空值不帶出
  });

  it('有實際日期時 toLegacy 帶出（後端可忽略）', () => {
    const row = fromLegacyTask({
      工種: '水電',
      任務項目: '配管',
      預計開始日: '2026-03-01',
      預計完成日: '2026-03-05',
      實際開始日: '2026-03-02',
      實際結束日: '2026-03-06',
    });
    expect(row.actualStart).toBe('2026-03-02');
    const back = toLegacyTask(row);
    expect(back['實際開始日']).toBe('2026-03-02');
    expect(back['實際結束日']).toBe('2026-03-06');
  });

  it('陣列雙向', () => {
    const list = fromLegacySchedule([
      { 工種: 'A', 任務項目: 'a', 預計開始日: '2026-01-01', 預計完成日: '2026-01-02', 狀態: '未完成' },
    ]);
    expect(toLegacySchedule(list)[0]['工種']).toBe('A');
  });

  it('clamp 最短 1 天、開始不大於結束', () => {
    const row = clampRowDates({
      plannedStart: '2026-03-10',
      plannedEnd: '2026-03-05',
    });
    expect(row.plannedEnd).toBe('2026-03-10');
  });

  it('天數資訊含工作天', () => {
    const info = rowDurationInfo({
      plannedStart: '2025-11-25',
      plannedEnd: '2025-12-27',
    });
    expect(info.calendarDays).toBe(33);
    expect(info.workDays).toBeGreaterThan(0);
    expect(info.workDays).toBeLessThan(33);
  });
});
