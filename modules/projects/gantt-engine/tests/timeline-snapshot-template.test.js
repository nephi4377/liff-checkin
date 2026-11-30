import { describe, it, expect, beforeEach } from 'vitest';
import { computeTimelineRange, extendTimelineIfNeeded, dayWidthForZoom } from '../src/timeline.js';
import { createSnapshotStack } from '../src/snapshot.js';
import { mergeMissingTrades, previewMergeMissing, canApplyFullTemplate } from '../src/templateMerge.js';
import { checkProjectEndWarning } from '../src/cascade.js';
import { fromLegacyTask, resetIdSeq } from '../src/scheduleModel.js';
import { BACKEND_MISSING_FIELDS } from '../src/index.js';

describe('timeline', () => {
  it('沒有專案起迄也能用最早工種日算範圍', () => {
    const range = computeTimelineRange(
      [{ plannedStart: '2026-03-10', plannedEnd: '2026-03-20' }],
      { padDays: 14 }
    );
    expect(range.start).toBe('2026-02-24');
    expect(range.end).toBe('2026-04-03');
  });

  it('空排程用今天', () => {
    const range = computeTimelineRange([], { padDays: 7, now: new Date(2026, 5, 15) });
    expect(range.start).toBe('2026-06-08');
    expect(range.end).toBe('2026-06-22');
  });

  it('拖到邊緣延長', () => {
    const r = extendTimelineIfNeeded(
      { start: '2026-03-01', end: '2026-03-31' },
      '2026-03-30',
      { edgePadDays: 3, extendBy: 14 }
    );
    expect(r.extended).toBe(true);
    expect(r.end).toBe('2026-04-14');
  });

  it('zoom 格寬', () => {
    expect(dayWidthForZoom('day')).toBeGreaterThan(dayWidthForZoom('week'));
    expect(dayWidthForZoom('week')).toBeGreaterThan(dayWidthForZoom('month'));
  });
});

describe('snapshot', () => {
  it('存檔前快照可回復', () => {
    const stack = createSnapshotStack();
    const a = [fromLegacyTask({ id: '1', 工種: 'A', 任務項目: 'a', 預計開始日: '2026-01-01', 預計完成日: '2026-01-02' })];
    stack.push(a, 'before-save');
    a[0].plannedStart = '2026-01-05';
    expect(stack.canUndo()).toBe(true);
    const restored = stack.undo();
    expect(restored[0].plannedStart).toBe('2026-01-01');
  });
});

describe('templateMerge', () => {
  beforeEach(() => resetIdSeq(0));

  it('只有確定無排程才可整包套範本；讀取失敗不可', () => {
    expect(canApplyFullTemplate([])).toBe(true);
    expect(canApplyFullTemplate(null)).toBe(true);
    expect(canApplyFullTemplate([fromLegacyTask({ 工種: 'A', 任務項目: 'a' })])).toBe(false);
    expect(canApplyFullTemplate([], { loadFailed: true })).toBe(false);
  });

  it('預計完工日超過只警告', () => {
    const w = checkProjectEndWarning(
      [{ plannedEnd: '2026-06-01' }, { plannedEnd: '2026-07-15' }],
      '2026-06-30'
    );
    expect(w.exceeded).toBe(true);
    expect(w.latestEnd).toBe('2026-07-15');
  });

  it('已有排程只加缺工種、不蓋日期', () => {
    const existing = [
      fromLegacyTask({
        id: '1',
        工種: '木作',
        任務項目: '木作主體',
        預計開始日: '2026-03-01',
        預計完成日: '2026-03-20',
      }),
    ];
    const template = [
      {
        工種: '木作',
        任務項目: '木作主體',
        預計開始日: '2026-01-01',
        預計完成日: '2026-01-10',
      },
      {
        工種: '水電',
        任務項目: '水電配管',
        預計開始日: '2026-01-05',
        預計完成日: '2026-01-12',
      },
    ];
    const { merged, added, skippedKeys } = mergeMissingTrades(existing, template);
    expect(added).toHaveLength(1);
    expect(added[0].trade).toBe('水電');
    expect(skippedKeys).toHaveLength(1);
    expect(merged.find((r) => r.trade === '木作').plannedStart).toBe('2026-03-01');
  });

  it('preview 與 merge 一致', () => {
    const p = previewMergeMissing([], [{ 工種: 'A', 任務項目: 'a', 預計開始日: '2026-01-01', 預計完成日: '2026-01-02' }]);
    expect(p.added).toHaveLength(1);
  });
});

describe('BACKEND_MISSING_FIELDS', () => {
  it('列出後端需補欄位', () => {
    expect(BACKEND_MISSING_FIELDS.length).toBeGreaterThanOrEqual(3);
    expect(BACKEND_MISSING_FIELDS.some((f) => /實際/.test(f.field))).toBe(true);
  });
});
