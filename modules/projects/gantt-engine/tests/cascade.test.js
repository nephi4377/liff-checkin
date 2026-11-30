import { describe, it, expect, beforeEach } from 'vitest';
import { buildCascadePreview, applyCascadePreview, cascadeAfterDrag } from '../src/cascade.js';
import { moveBar, resizeLeft, resizeRight } from '../src/dragOps.js';
import { fromLegacyTask, resetIdSeq } from '../src/scheduleModel.js';
import { buildHolidaySet } from '../src/holidays.js';

describe('cascade 連動與重疊', () => {
  beforeEach(() => resetIdSeq(0));

  const holidays = buildHolidaySet([]);

  function rows() {
    return [
      fromLegacyTask({
        id: 'wood',
        工種: '木作',
        任務項目: '木作',
        預計開始日: '2026-11-23', // 一
        預計完成日: '2026-11-27', // 五
      }),
      fromLegacyTask({
        id: 'elec',
        工種: '水電',
        任務項目: '水電',
        預計開始日: '2026-11-25', // 期間內開始（重疊）
        預計完成日: '2026-11-26',
      }),
      fromLegacyTask({
        id: 'paint',
        工種: '油漆',
        任務項目: '油漆',
        預計開始日: '2026-11-30', // 舊結束後才開始
        預計完成日: '2026-12-02',
      }),
    ];
  }

  it('拖整條後：結束後才開始的連動；期間內重疊預設不連動', () => {
    const all = rows();
    const before = all[0];
    const after = moveBar(before, 3); // 結束 11/27 → 11/30
    const preview = buildCascadePreview(before, after, all, {
      cascadeMode: 'cascade',
      holidays,
    });

    expect(preview.endChanged).toBe(true);
    const cascadeIds = preview.changes.filter((c) => c.kind === 'cascade').map((c) => c.id);
    expect(cascadeIds).toContain('paint');
    expect(cascadeIds).not.toContain('elec');
    expect(preview.overlapCandidates.map((o) => o.id)).toContain('elec');
    expect(preview.overlapCandidates.find((o) => o.id === 'elec').selected).toBe(false);
  });

  it('重疊項可勾選一起動', () => {
    const all = rows();
    const before = all[0];
    const after = moveBar(before, 3);
    const preview = buildCascadePreview(before, after, all, {
      holidays,
      includeOverlapIds: ['elec'],
    });
    const next = applyCascadePreview(all, preview, {
      includeOverlapIds: ['elec'],
      holidays,
    });
    const elec = next.find((r) => r.id === 'elec');
    expect(elec.plannedStart).not.toBe('2026-11-25');
  });

  it('拖左端不連動', () => {
    const all = rows();
    const before = all[0];
    const after = resizeLeft(before, '2026-11-20');
    const preview = buildCascadePreview(before, after, all, { holidays });
    expect(preview.endChanged).toBe(false);
    expect(preview.changes.filter((c) => c.kind === 'cascade')).toHaveLength(0);
  });

  it('只動這一條 mode=none', () => {
    const all = rows();
    const before = all[0];
    const after = resizeRight(before, '2026-12-01');
    const preview = buildCascadePreview(before, after, all, {
      cascadeMode: 'none',
      holidays,
    });
    expect(preview.changes.filter((c) => c.kind === 'cascade')).toHaveLength(0);
  });

  it('連動跳過週日（工作天平移）', () => {
    const all = rows();
    const before = all[0];
    // 結束從週五延到週六 → 工作天 +1（週六上班）；油漆 11/30（一）+1 工作天 → 12/01
    const after = resizeRight(before, '2026-11-28');
    const next = cascadeAfterDrag(before, after, all, { holidays });
    const paint = next.find((r) => r.id === 'paint');
    // 原 11/30～12/02；+1 工作天 → 12/01～12/03
    expect(paint.plannedStart).toBe('2026-12-01');
    expect(paint.plannedEnd).toBe('2026-12-03');
  });

  it('連動跨週日：結束延到下週一時工作天含週六', () => {
    const all = rows();
    const before = all[0];
    // 週五→下週一：中間週六也是工作天 → +2
    const after = resizeRight(before, '2026-11-30');
    const next = cascadeAfterDrag(before, after, all, { holidays });
    const paint = next.find((r) => r.id === 'paint');
    expect(paint.plannedStart).toBe('2026-12-02');
    expect(paint.plannedEnd).toBe('2026-12-04');
  });

  it('same-trade 只連動同工種', () => {
    const all = [
      ...rows(),
      fromLegacyTask({
        id: 'wood2',
        工種: '木作',
        任務項目: '木作二',
        預計開始日: '2026-12-01',
        預計完成日: '2026-12-03',
      }),
    ];
    const before = all[0];
    const after = moveBar(before, 2);
    const preview = buildCascadePreview(before, after, all, {
      cascadeMode: 'same-trade',
      holidays,
    });
    const ids = preview.changes.filter((c) => c.kind === 'cascade').map((c) => c.id);
    expect(ids).toContain('wood2');
    expect(ids).not.toContain('paint');
  });
});
