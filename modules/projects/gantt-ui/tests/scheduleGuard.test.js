import { describe, it, expect } from 'vitest';
import { fingerprintSchedule, guardSavePayload } from '../scheduleGuard.js';

describe('scheduleGuard 防覆蓋', () => {
  const sample = [
    {
      案號: '752',
      工種: '木作',
      任務項目: '主體',
      預計開始日: '2026-03-01',
      預計完成日: '2026-03-10',
      狀態: '施工中',
    },
  ];

  it('指紋只看關鍵欄位且順序無關', () => {
    const a = fingerprintSchedule(sample);
    const b = fingerprintSchedule([{ ...sample[0] }, { ...sample[0], 工種: '水電', 任務項目: '配管' }]);
    const shuffled = fingerprintSchedule([
      { ...sample[0], 工種: '水電', 任務項目: '配管' },
      { ...sample[0] },
    ]);
    expect(a).not.toBe(b);
    expect(b).toBe(shuffled);
  });

  it('讀取失敗時擋存檔', () => {
    const r = guardSavePayload({ loadFailed: true, outgoing: sample, baselineCount: 1 });
    expect(r.ok).toBe(false);
    expect(r.code).toBe('load-failed');
  });

  it('基準有資料卻存空陣列時擋下', () => {
    const r = guardSavePayload({
      loadFailed: false,
      baselineCount: 3,
      outgoing: [],
    });
    expect(r.ok).toBe(false);
    expect(r.code).toBe('empty-overwrite');
  });

  it('伺服器指紋與載入基準不同時擋下', () => {
    const baseline = fingerprintSchedule(sample);
    const current = fingerprintSchedule([
      { ...sample[0], 預計完成日: '2026-04-01' },
    ]);
    const r = guardSavePayload({
      loadFailed: false,
      baselineCount: 1,
      baselineFingerprint: baseline,
      currentServerFingerprint: current,
      outgoing: sample,
    });
    expect(r.ok).toBe(false);
    expect(r.code).toBe('stale-baseline');
    expect(r.message).toContain('重新整理');
  });

  it('正常存檔放行', () => {
    const fp = fingerprintSchedule(sample);
    const r = guardSavePayload({
      loadFailed: false,
      baselineCount: 1,
      baselineFingerprint: fp,
      currentServerFingerprint: fp,
      outgoing: sample,
    });
    expect(r.ok).toBe(true);
  });
});
