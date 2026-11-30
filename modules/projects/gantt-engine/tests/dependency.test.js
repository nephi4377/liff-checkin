import { describe, it, expect, beforeEach } from 'vitest';
import {
  wouldCreateCycle,
  setPredecessor,
  buildDependencyCascadePreview,
  applyDependencyCascadePreview,
  applyPredecessorWithCascade,
  transitiveSuccessors,
  listDependencyEdges,
  cascadeAfterDateEdit,
} from '../src/dependency.js';
import { fromLegacyTask, resetIdSeq } from '../src/scheduleModel.js';
import { moveBar, resizeRight } from '../src/dragOps.js';
import { buildHolidaySet } from '../src/holidays.js';
import { createSnapshotStack } from '../src/snapshot.js';

describe('dependency FS＋循環', () => {
  beforeEach(() => resetIdSeq(0));
  const holidays = buildHolidaySet([]);

  function trio() {
    return [
      fromLegacyTask({
        id: 'a',
        工種: '木作',
        任務項目: '木作',
        預計開始日: '2026-11-23',
        預計完成日: '2026-11-27',
      }),
      fromLegacyTask({
        id: 'b',
        工種: '油漆',
        任務項目: '油漆',
        預計開始日: '2026-11-30',
        預計完成日: '2026-12-02',
      }),
      fromLegacyTask({
        id: 'c',
        工種: '清潔',
        任務項目: '清潔',
        預計開始日: '2026-12-04',
        預計完成日: '2026-12-05',
      }),
    ];
  }

  it('可設前置；未設者不受影響', () => {
    const rows = trio();
    const r1 = setPredecessor(rows, 'b', 'a');
    expect(r1.ok).toBe(true);
    expect(r1.rows.find((x) => x.id === 'b').predecessorIds).toEqual(['a']);
    expect(r1.rows.find((x) => x.id === 'c').predecessorIds).toEqual([]);
  });

  it('擋循環依賴（白話訊息）', () => {
    let rows = trio();
    rows = setPredecessor(rows, 'b', 'a').rows;
    rows = setPredecessor(rows, 'c', 'b').rows;
    const bad = setPredecessor(rows, 'a', 'c');
    expect(bad.ok).toBe(false);
    expect(bad.message).toMatch(/循環/);
  });

  it('自己當自己的前置也擋', () => {
    const bad = setPredecessor(trio(), 'a', 'a');
    expect(bad.ok).toBe(false);
  });

  it('連動開：拖前置完成日 → 後續整批順延', () => {
    let rows = trio();
    rows = setPredecessor(rows, 'b', 'a').rows;
    rows = setPredecessor(rows, 'c', 'b').rows;
    const before = rows[0];
    const after = resizeRight(before, '2026-11-30'); // 週五→下週一，工作天 +2（含週六）
    const preview = buildDependencyCascadePreview(before, after, rows, {
      holidays,
      enabled: true,
    });
    const cascaded = preview.changes.filter((c) => c.kind === 'cascade').map((c) => c.id);
    expect(cascaded).toContain('b');
    expect(cascaded).toContain('c');
    const next = applyDependencyCascadePreview(rows, preview);
    const b = next.find((x) => x.id === 'b');
    expect(b.plannedStart).not.toBe('2026-11-30');
  });

  it('連動關：不順延', () => {
    let rows = trio();
    rows = setPredecessor(rows, 'b', 'a').rows;
    const before = rows[0];
    const after = moveBar(before, 3);
    const preview = buildDependencyCascadePreview(before, after, rows, {
      holidays,
      enabled: false,
    });
    expect(preview.changes.filter((c) => c.kind === 'cascade')).toHaveLength(0);
  });

  it('改日期欄也走連動', () => {
    let rows = trio();
    rows = setPredecessor(rows, 'b', 'a').rows;
    const beforeRows = rows;
    const afterEdit = rows.map((r) =>
      r.id === 'a' ? { ...r, plannedEnd: '2026-11-30' } : r
    );
    const next = cascadeAfterDateEdit('a', beforeRows, afterEdit, {
      holidays,
      enabled: true,
    });
    expect(next.find((x) => x.id === 'b').plannedStart).not.toBe('2026-11-30');
  });

  it('listDependencyEdges／transitiveSuccessors', () => {
    let rows = trio();
    rows = setPredecessor(rows, 'b', 'a').rows;
    rows = setPredecessor(rows, 'c', 'b').rows;
    expect(listDependencyEdges(rows)).toEqual([
      { fromId: 'a', toId: 'b' },
      { fromId: 'b', toId: 'c' },
    ]);
    expect(transitiveSuccessors(rows, 'a').map((r) => r.id)).toEqual(['b', 'c']);
  });

  it('設前置且連動開：本列 FS 校正後連動後續（單批）', () => {
    // C 依賴 B；再把 B 設成依賴 A（A 結束較晚）→ B 被推，C 也要跟著
    let rows = [
      fromLegacyTask({
        id: 'a',
        工種: '木作',
        任務項目: '木作',
        預計開始日: '2026-11-23',
        預計完成日: '2026-11-30',
      }),
      fromLegacyTask({
        id: 'b',
        工種: '油漆',
        任務項目: '油漆',
        預計開始日: '2026-11-24',
        預計完成日: '2026-11-25',
      }),
      fromLegacyTask({
        id: 'c',
        工種: '清潔',
        任務項目: '清潔',
        預計開始日: '2026-11-26',
        預計完成日: '2026-11-27',
      }),
    ];
    rows = setPredecessor(rows, 'c', 'b').rows;
    const beforeC = rows.find((r) => r.id === 'c');
    const result = applyPredecessorWithCascade(rows, 'b', 'a', {
      holidays,
      enabled: true,
    });
    expect(result.ok).toBe(true);
    const b = result.rows.find((r) => r.id === 'b');
    const c = result.rows.find((r) => r.id === 'c');
    expect(b.predecessorIds).toEqual(['a']);
    // B 應被推到 A 完成日之後（11/30 → 下一工作天 12/01）
    expect(b.plannedStart).toBe('2026-12-01');
    // C 必須跟著連動，不能停在原日期，且不早於 B 結束
    expect(c.plannedStart).not.toBe(beforeC.plannedStart);
    expect(c.plannedStart > b.plannedEnd || c.plannedStart === '2026-12-03').toBe(true);
  });

  it('設前置但連動關：只改依賴邊、不推日期', () => {
    const rows = trio();
    const result = applyPredecessorWithCascade(rows, 'b', 'a', {
      holidays,
      enabled: false,
    });
    expect(result.ok).toBe(true);
    expect(result.rows.find((r) => r.id === 'b').predecessorIds).toEqual(['a']);
    expect(result.rows.find((r) => r.id === 'b').plannedStart).toBe('2026-11-30');
  });
});

describe('Undo/Redo 多步', () => {
  beforeEach(() => resetIdSeq(0));

  it('≥20 步；redo；無歷史時 null', () => {
    const hist = createSnapshotStack(20);
    expect(hist.canUndo()).toBe(false);
    expect(hist.canRedo()).toBe(false);
    expect(hist.undo()).toBe(null);
    expect(hist.redo()).toBe(null);

    const base = [fromLegacyTask({ id: 'x', 工種: 'A', 任務項目: 'a', 預計開始日: '2026-01-01', 預計完成日: '2026-01-02' })];
    for (let i = 0; i < 25; i++) {
      hist.push(
        base.map((r) => ({ ...r, note: String(i) })),
        `step-${i}`
      );
    }
    expect(hist.size()).toBe(20);

    let cur = base.map((r) => ({ ...r, note: 'live' }));
    const u1 = hist.undo(cur);
    expect(u1[0].note).toBe('24');
    expect(hist.canRedo()).toBe(true);
    cur = u1;
    const r1 = hist.redo(cur);
    expect(r1[0].note).toBe('live');
  });

  it('新 push 清空 redo', () => {
    const hist = createSnapshotStack(20);
    const a = [fromLegacyTask({ id: '1', 工種: 'A', 任務項目: 'a', 預計開始日: '2026-01-01', 預計完成日: '2026-01-01' })];
    hist.push(a, '1');
    const b = a.map((r) => ({ ...r, note: 'b' }));
    const undone = hist.undo(b);
    expect(undone).toBeTruthy();
    expect(hist.canRedo()).toBe(true);
    hist.push(b, 'new');
    expect(hist.canRedo()).toBe(false);
  });
});
