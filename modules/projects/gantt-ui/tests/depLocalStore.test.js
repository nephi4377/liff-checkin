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

  it('存／讀依賴不依賴日期指紋', () => {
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

    // 模擬重載：新 id、日期已變
    resetIdSeq(0);
    const reloaded = fromLegacySchedule([
      { 階段: '木作工程', 工種: '木作', 任務項目: '木作主體', 預計開始日: '2026-02-01', 預計完成日: '2026-02-10' },
      { 階段: '後期', 工種: '油漆', 任務項目: '油漆', 預計開始日: '2026-02-12', 預計完成日: '2026-02-15' },
    ]);
    const merged = applyLocalDeps(projectId, reloaded, { storage });
    expect(merged[0].id).toBe('wood');
    expect(merged[1].id).toBe('paint');
    expect(merged[1].predecessorIds).toEqual(['wood']);
    expect(storage.getItem(depStorageKey(projectId))).toBeTruthy();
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
