import { describe, it, expect, beforeEach } from 'vitest';
import { fromLegacySchedule, resetIdSeq } from '../../gantt-engine/src/scheduleModel.js';
import { applyLocalDeps, saveLocalDeps, clearLocalDeps, depStorageKey } from '../depLocalStore.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('depLocalStore 案號隔離本機相容層', () => {
  beforeEach(() => resetIdSeq(0));

  it('存／讀依賴：保留 live ID，前置邊經 saved→live 對回', () => {
    const storage = memoryStorage();
    const projectId = '752';
    const rows = fromLegacySchedule([
      { 階段: '木作工程', 工種: '木作', 任務項目: '木作主體', 預計開始日: '2026-01-01', 預計完成日: '2026-01-10' },
      { 階段: '後期', 工種: '油漆', 任務項目: '油漆', 預計開始日: '2026-01-12', 預計完成日: '2026-01-15' },
    ]);
    rows[0].id = 'wood';
    rows[1].id = 'paint';
    rows[1].predecessorIds = ['wood'];
    saveLocalDeps(projectId, rows, { storage });

    // 模擬重載：新 live id、日期已變
    resetIdSeq(0);
    const reloaded = fromLegacySchedule([
      { 階段: '木作工程', 工種: '木作', 任務項目: '木作主體', 預計開始日: '2026-02-01', 預計完成日: '2026-02-10' },
      { 階段: '後期', 工種: '油漆', 任務項目: '油漆', 預計開始日: '2026-02-12', 預計完成日: '2026-02-15' },
    ]);
    const liveWood = reloaded[0].id;
    const livePaint = reloaded[1].id;
    expect(liveWood).not.toBe('wood');
    expect(livePaint).not.toBe('paint');

    const merged = applyLocalDeps(projectId, reloaded, { storage });
    // P1：不覆寫成 saved id
    expect(merged[0].id).toBe(liveWood);
    expect(merged[1].id).toBe(livePaint);
    expect(merged[1].predecessorIds).toEqual([liveWood]);
    expect(new Set(merged.map((r) => r.id)).size).toBe(2);
    expect(storage.getItem(depStorageKey(projectId))).toBeTruthy();
  });

  it('列序對調時不撞 ID、不自依賴', () => {
    const storage = memoryStorage();
    const projectId = '752';
    // 存檔順序 A 然後 B；A=gantt-row-1，B=gantt-row-2，B 依賴 A
    resetIdSeq(0);
    const saved = fromLegacySchedule([
      { 階段: 'A', 工種: 'A', 任務項目: '任務A', 預計開始日: '2026-01-01', 預計完成日: '2026-01-05' },
      { 階段: 'B', 工種: 'B', 任務項目: '任務B', 預計開始日: '2026-01-10', 預計完成日: '2026-01-12' },
    ]);
    expect(saved[0].id).toBe('gantt-row-1');
    expect(saved[1].id).toBe('gantt-row-2');
    saved[1].predecessorIds = ['gantt-row-1'];
    saveLocalDeps(projectId, saved, { storage });

    // 卡片存檔會依開始日排序；重載變成 B、A → fresh B=gantt-row-1、A=gantt-row-2
    resetIdSeq(0);
    const reloaded = fromLegacySchedule([
      { 階段: 'B', 工種: 'B', 任務項目: '任務B', 預計開始日: '2026-01-10', 預計完成日: '2026-01-12' },
      { 階段: 'A', 工種: 'A', 任務項目: '任務A', 預計開始日: '2026-01-01', 預計完成日: '2026-01-05' },
    ]);
    expect(reloaded[0].id).toBe('gantt-row-1'); // B fresh
    expect(reloaded[1].id).toBe('gantt-row-2'); // A fresh

    const merged = applyLocalDeps(projectId, reloaded, { storage });
    const ids = merged.map((r) => r.id);
    expect(new Set(ids).size).toBe(2);
    expect(merged[0].id).toBe('gantt-row-1');
    expect(merged[1].id).toBe('gantt-row-2');
    // B 的前置應指向 live A（gantt-row-2），不是自己
    expect(merged[0].predecessorIds).toEqual(['gantt-row-2']);
    expect(merged[0].predecessorIds[0]).not.toBe(merged[0].id);
  });

  it('前面插入未匹配列時 live ID 仍唯一', () => {
    const storage = memoryStorage();
    const projectId = '752';
    resetIdSeq(0);
    const saved = fromLegacySchedule([
      { 階段: '木作工程', 工種: '木作', 任務項目: '木作主體', 預計開始日: '2026-01-01', 預計完成日: '2026-01-10' },
    ]);
    saved[0].id = 'gantt-row-1';
    saveLocalDeps(projectId, saved, { storage });

    resetIdSeq(0);
    const reloaded = fromLegacySchedule([
      { 階段: '新', 工種: '保護', 任務項目: '新保護', 預計開始日: '2026-01-01', 預計完成日: '2026-01-01' },
      { 階段: '木作工程', 工種: '木作', 任務項目: '木作主體', 預計開始日: '2026-01-01', 預計完成日: '2026-01-10' },
    ]);
    // fresh：保護=gantt-row-1、木作=gantt-row-2；舊邏輯會把木作改成 gantt-row-1 → 撞 ID
    const merged = applyLocalDeps(projectId, reloaded, { storage });
    expect(new Set(merged.map((r) => r.id)).size).toBe(2);
    expect(merged[0].id).toBe(reloaded[0].id);
    expect(merged[1].id).toBe(reloaded[1].id);
  });

  it('clear 後無依賴', () => {
    const storage = memoryStorage();
    const rows = fromLegacySchedule([
      { 工種: 'A', 任務項目: 'a', 預計開始日: '2026-01-01', 預計完成日: '2026-01-02' },
    ]);
    rows[0].id = 'a';
    saveLocalDeps('99', rows, { storage });
    clearLocalDeps('99', { storage });
    const merged = applyLocalDeps('99', rows, { storage });
    expect(merged[0].predecessorIds || []).toEqual([]);
  });
});
