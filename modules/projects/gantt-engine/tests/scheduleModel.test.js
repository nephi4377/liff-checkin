import { describe, it, expect, beforeEach } from 'vitest';
import {
  fromLegacyTask,
  toLegacyTask,
  toLegacyTaskWithMeta,
  fromLegacySchedule,
  toLegacySchedule,
  clampRowDates,
  rowDurationInfo,
  cloneRows,
  rowMatchKey,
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

  it('ISO 日期字串只取 YYYY-MM-DD 前綴', () => {
    const row = fromLegacyTask({
      工種: '泥作',
      任務項目: '打底',
      預計開始日: '2026-03-01T00:00:00.000Z',
      預計完成日: '2026-03-05T12:00:00+08:00',
    });
    expect(row.plannedStart).toBe('2026-03-01');
    expect(row.plannedEnd).toBe('2026-03-05');
  });

  it('前置任務可解析逗號／陣列／JSON', () => {
    expect(
      fromLegacyTask({ 任務項目: 'A', 前置任務: 'r1, r2' }).predecessorIds
    ).toEqual(['r1', 'r2']);
    expect(
      fromLegacyTask({ 任務項目: 'B', predecessorIds: ['x', 'y', 'x'] }).predecessorIds
    ).toEqual(['x', 'y']);
    expect(
      fromLegacyTask({ 任務項目: 'C', 前置任務: '["p1","p2"]' }).predecessorIds
    ).toEqual(['p1', 'p2']);
  });

  it('toLegacyTaskWithMeta 預設不帶依賴；includeDeps 才帶', () => {
    const row = fromLegacyTask({
      id: 'gantt-row-9',
      工種: '木作',
      任務項目: '主體',
      預計開始日: '2026-03-01',
      預計完成日: '2026-03-02',
      predecessorIds: ['a', 'b'],
    });
    expect(toLegacyTask(row).前置任務).toBeUndefined();
    expect(toLegacyTask(row).id).toBeUndefined();
    const withMeta = toLegacyTaskWithMeta(row, { includeDeps: true });
    expect(withMeta.id).toBe('gantt-row-9');
    expect(withMeta['前置任務']).toBe('a,b');
    expect(withMeta.predecessorIds).toEqual(['a', 'b']);
  });

  it('cloneRows 深拷貝 predecessorIds；rowMatchKey 含出現序', () => {
    const rows = fromLegacySchedule([
      { 階段: '木作工程', 工種: '木作', 任務項目: '主體', 預計開始日: '2026-01-01', 預計完成日: '2026-01-02' },
    ]);
    rows[0].predecessorIds = ['p1'];
    const cloned = cloneRows(rows);
    cloned[0].predecessorIds.push('p2');
    expect(rows[0].predecessorIds).toEqual(['p1']);
    expect(rowMatchKey(rows[0], 0)).toContain('木作');
    expect(rowMatchKey(rows[0], 0)).not.toBe(rowMatchKey(rows[0], 1));
  });

  it('非陣列輸入回空陣列', () => {
    expect(fromLegacySchedule(null)).toEqual([]);
    expect(toLegacySchedule(undefined)).toEqual([]);
  });
});
