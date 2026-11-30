import { describe, it, expect } from 'vitest';
import {
  fingerprintSchedule,
  guardSavePayload,
  guardSaveAfterRefetch,
} from '../scheduleGuard.js';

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

describe('scheduleGuard 存檔前重抓', () => {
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

  it('伺服器排程已變動擋存（用重抓結果算指紋，非本機快取）', () => {
    const baseline = fingerprintSchedule(sample);
    const remoteChanged = [{ ...sample[0], 預計完成日: '2026-04-01' }];
    const r = guardSaveAfterRefetch({
      loadFailed: false,
      baselineCount: 1,
      baselineFingerprint: baseline,
      outgoing: sample,
      refetch: { ok: true, schedule: remoteChanged },
    });
    expect(r.ok).toBe(false);
    expect(r.code).toBe('stale-baseline');
    expect(r.message).toContain('重新整理');
  });

  it('重抓失敗擋存，不可盲蓋', () => {
    const baseline = fingerprintSchedule(sample);
    const r = guardSaveAfterRefetch({
      loadFailed: false,
      baselineCount: 1,
      baselineFingerprint: baseline,
      outgoing: sample,
      refetch: { ok: false, error: '網路逾時' },
    });
    expect(r.ok).toBe(false);
    expect(r.code).toBe('refetch-failed');
    expect(r.message).toContain('無法確認最新排程');
    expect(r.message).toContain('網路逾時');
  });

  it('重抓成功且與基準一致才放行', () => {
    const baseline = fingerprintSchedule(sample);
    const r = guardSaveAfterRefetch({
      loadFailed: false,
      baselineCount: 1,
      baselineFingerprint: baseline,
      outgoing: [{ ...sample[0], 預計完成日: '2026-03-15' }],
      refetch: { ok: true, schedule: sample },
    });
    expect(r.ok).toBe(true);
  });

  it('重抓缺結果視為失敗（不可盲蓋）', () => {
    const r = guardSaveAfterRefetch({
      loadFailed: false,
      baselineCount: 1,
      baselineFingerprint: fingerprintSchedule(sample),
      outgoing: sample,
      refetch: null,
    });
    expect(r.ok).toBe(false);
    expect(r.code).toBe('refetch-failed');
  });
});

describe('scheduleGuard 邊界', () => {
  it('空／非陣列排程指紋穩定', () => {
    expect(fingerprintSchedule(null)).toBe('0|');
    expect(fingerprintSchedule(undefined)).toBe('0|');
    expect(fingerprintSchedule([])).toBe('0|');
  });

  it('基準為 0 時允許存空陣列（新建尚無排程）', () => {
    const r = guardSavePayload({
      loadFailed: false,
      baselineCount: 0,
      outgoing: [],
    });
    expect(r.ok).toBe(true);
  });

  it('英文別名欄位也可納入指紋', () => {
    const a = fingerprintSchedule([
      {
        projectId: '752',
        trade: '木作',
        name: '主體',
        plannedStart: '2026-03-01',
        plannedEnd: '2026-03-10',
        status: '施工中',
      },
    ]);
    const b = fingerprintSchedule([
      {
        案號: '752',
        工種: '木作',
        任務項目: '主體',
        預計開始日: '2026-03-01',
        預計完成日: '2026-03-10',
        狀態: '施工中',
      },
    ]);
    expect(a).toBe(b);
  });
});
