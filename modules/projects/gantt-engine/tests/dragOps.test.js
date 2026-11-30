import { describe, it, expect } from 'vitest';
import { moveBar, resizeLeft, resizeRight, applyDrag, didEndChange, setPlannedDates } from '../src/dragOps.js';
import { calendarDaysInclusive } from '../src/dateUtils.js';

const base = {
  id: '1',
  plannedStart: '2026-03-02',
  plannedEnd: '2026-03-06',
  actualStart: '2026-03-03',
  actualEnd: null,
  status: '未完成',
};

describe('dragOps', () => {
  it('拖整條：天數不變、實際日期不動', () => {
    const next = moveBar(base, 3);
    expect(next.plannedStart).toBe('2026-03-05');
    expect(next.plannedEnd).toBe('2026-03-09');
    expect(calendarDaysInclusive(next.plannedStart, next.plannedEnd)).toBe(5);
    expect(next.actualStart).toBe('2026-03-03');
  });

  it('允許拖到週日／假日（不攔）', () => {
    const next = moveBar({ ...base, plannedStart: '2026-11-24', plannedEnd: '2026-11-26' }, 3);
    expect(next.plannedStart).toBe('2026-11-27');
    expect(next.plannedEnd).toBe('2026-11-29'); // 週日
  });

  it('拖左端只改開始；最短 1 天', () => {
    expect(resizeLeft(base, '2026-03-04').plannedStart).toBe('2026-03-04');
    expect(resizeLeft(base, '2026-03-10').plannedStart).toBe('2026-03-06'); // 夾到結束
    expect(resizeLeft(base, '2026-03-10').plannedEnd).toBe('2026-03-06');
  });

  it('拖右端只改結束；最短 1 天', () => {
    expect(resizeRight(base, '2026-03-10').plannedEnd).toBe('2026-03-10');
    expect(resizeRight(base, '2026-03-01').plannedEnd).toBe('2026-03-02');
  });

  it('拖左端結束日不變 → 不應連動', () => {
    const after = resizeLeft(base, '2026-03-01');
    expect(didEndChange(base, after)).toBe(false);
  });

  it('拖右端／整條結束日變 → 可連動', () => {
    expect(didEndChange(base, resizeRight(base, '2026-03-10'))).toBe(true);
    expect(didEndChange(base, moveBar(base, 2))).toBe(true);
  });

  it('applyDrag 三種模式', () => {
    expect(applyDrag(base, 'move', { deltaDays: 1 }).plannedStart).toBe('2026-03-03');
    expect(applyDrag(base, 'resize-left', { newStart: '2026-03-03' }).plannedStart).toBe(
      '2026-03-03'
    );
    expect(applyDrag(base, 'resize-right', { newEnd: '2026-03-08' }).plannedEnd).toBe(
      '2026-03-08'
    );
  });

  it('直接輸入日期保底', () => {
    const next = setPlannedDates(base, '2026-04-01', '2026-04-10');
    expect(next.plannedStart).toBe('2026-04-01');
    expect(next.plannedEnd).toBe('2026-04-10');
    expect(setPlannedDates(base, '2026-04-10', '2026-04-01').plannedEnd).toBe('2026-04-10');
  });
});
