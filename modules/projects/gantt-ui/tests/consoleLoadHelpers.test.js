import { describe, it, expect } from 'vitest';
import {
  buildLogsEmptyStateHtml,
  buildScheduleRenderKey,
  canSaveScheduleCards,
  chooseLoadErrorMode,
  createInFlightMap,
  detectScheduleLoadFailure,
  fingerprintSchedule,
  fingerprintScheduleForRender,
  hasUnsavedScheduleEditsState,
  humanizeProjectLoadError,
  humanizeSaveFailure,
  interpretHubFailure,
  isBrowserOffline,
  normalizeScheduleDateRanges,
  normalizeTaskDateRange,
  planLogsEmptyStateOnCreate,
  planScheduleListChunks,
  shouldOfferScheduleTemplates,
  shouldSkipScheduleRerender,
} from '../../js/consoleLoadHelpers.js';

describe('consoleLoadHelpers 離線／白話錯誤', () => {
  it('isBrowserOffline 只在 onLine===false 時為真', () => {
    expect(isBrowserOffline({ onLine: false })).toBe(true);
    expect(isBrowserOffline({ onLine: true })).toBe(false);
    expect(isBrowserOffline(null)).toBe(false);
  });

  it('離線時讀取錯誤改寫白話', () => {
    expect(humanizeProjectLoadError('whatever', { offline: true })).toContain('目前離線');
  });

  it('配額／網路錯誤有白話', () => {
    expect(humanizeProjectLoadError('Quota exceeded')).toContain('配額');
    expect(humanizeProjectLoadError('Failed to fetch')).toContain('連線');
  });

  it('儲存失敗離線／連線白話', () => {
    expect(humanizeSaveFailure('', { offline: true })).toContain('目前離線');
    expect(humanizeSaveFailure('Failed to fetch')).toContain('重試儲存');
    expect(humanizeSaveFailure('權限不足')).toContain('儲存失敗：權限不足');
  });
});

describe('consoleLoadHelpers 日期防呆', () => {
  it('結束日早於開始日時改成同一天', () => {
    const r = normalizeTaskDateRange('2026-12-10', '2026-12-01');
    expect(r.adjusted).toBe(true);
    expect(r.start).toBe('2026-12-10');
    expect(r.end).toBe('2026-12-10');
    expect(r.message).toContain('結束日不得早於開始日');
  });

  it('正常區間不調整', () => {
    const r = normalizeTaskDateRange('2026-12-01', '2026-12-10');
    expect(r.adjusted).toBe(false);
    expect(r.end).toBe('2026-12-10');
  });

  it('缺任一日不強制改', () => {
    expect(normalizeTaskDateRange('2026-12-01', '').adjusted).toBe(false);
    expect(normalizeTaskDateRange('', '2026-12-01').adjusted).toBe(false);
  });

  it('批次調整計數正確', () => {
    const { tasks, adjustedCount } = normalizeScheduleDateRanges([
      { 預計開始日: '2026-03-10', 預計完成日: '2026-03-01', 工種: '木作' },
      { 預計開始日: '2026-03-01', 預計完成日: '2026-03-05', 工種: '水電' },
    ]);
    expect(adjustedCount).toBe(1);
    expect(tasks[0]['預計完成日']).toBe('2026-03-10');
    expect(tasks[1]['預計完成日']).toBe('2026-03-05');
  });

  it('ISO 帶 T 的日期只比日期部分', () => {
    const r = normalizeTaskDateRange('2026-12-10T08:00:00Z', '2026-12-01T00:00:00Z');
    expect(r.adjusted).toBe(true);
    expect(r.start).toBe('2026-12-10');
    expect(r.end).toBe('2026-12-10');
  });

  it('可指定英文字段鍵做批次防呆', () => {
    const { tasks, adjustedCount } = normalizeScheduleDateRanges(
      [{ plannedStart: '2026-04-10', plannedEnd: '2026-04-01' }],
      { startKey: 'plannedStart', endKey: 'plannedEnd' }
    );
    expect(adjustedCount).toBe(1);
    expect(tasks[0].plannedEnd).toBe('2026-04-10');
  });
});

describe('consoleLoadHelpers 載入模式與去重', () => {
  it('有快取時選 soft，否則 fatal', () => {
    expect(chooseLoadErrorMode({ hasRenderedFromCache: true })).toBe('soft');
    expect(chooseLoadErrorMode({ hasRenderedFromCache: false })).toBe('fatal');
  });

  it('同 key 共用 in-flight Promise', async () => {
    const map = createInFlightMap();
    let runs = 0;
    const p1 = map.run('a', async () => {
      runs += 1;
      await new Promise((r) => setTimeout(r, 20));
      return 'ok';
    });
    const p2 = map.run('a', async () => {
      runs += 1;
      return 'other';
    });
    expect(p1).toBe(p2);
    expect(await p1).toBe('ok');
    expect(runs).toBe(1);
    expect(map.has('a')).toBe(false);

    const p3 = map.run('a', async () => {
      runs += 1;
      return 'again';
    });
    expect(await p3).toBe('again');
    expect(runs).toBe(2);
  });

  it('bypass 不 join 進行中請求（寫入後刷新）', async () => {
    const map = createInFlightMap();
    let runs = 0;
    const slow = map.run('a', async () => {
      runs += 1;
      await new Promise((r) => setTimeout(r, 30));
      return 'stale';
    });
    const fresh = map.run(
      'a',
      async () => {
        runs += 1;
        return 'fresh';
      },
      { bypass: true }
    );
    expect(fresh).not.toBe(slow);
    expect(await fresh).toBe('fresh');
    expect(await slow).toBe('stale');
    expect(runs).toBe(2);
  });

  it('invalidate 後下一次 run 必開新請求', async () => {
    const map = createInFlightMap();
    let runs = 0;
    const first = map.run('a', async () => {
      runs += 1;
      await new Promise((r) => setTimeout(r, 30));
      return 1;
    });
    map.invalidate('a');
    expect(map.has('a')).toBe(false);
    const second = map.run('a', async () => {
      runs += 1;
      return 2;
    });
    expect(second).not.toBe(first);
    expect(await second).toBe(2);
    expect(await first).toBe(1);
    expect(runs).toBe(2);
  });
});

describe('consoleLoadHelpers 排程／Hub 失敗銜接（#410）', () => {
  it('偵測 scheduleLoadError 與 loadFailed', () => {
    expect(detectScheduleLoadFailure(null).failed).toBe(false);
    expect(detectScheduleLoadFailure({ schedule: [] }).failed).toBe(false);

    const byMsg = detectScheduleLoadFailure({
      schedule: [],
      scheduleLoadError: '讀取排程失敗，請稍後再試',
    });
    expect(byMsg.failed).toBe(true);
    expect(byMsg.message).toContain('讀取排程失敗');

    const byFlag = detectScheduleLoadFailure({
      loadFailed: true,
      message: '表忙碌',
    });
    expect(byFlag.failed).toBe(true);
    expect(byFlag.message).toContain('表忙碌');
  });

  it('讀失敗時不提供套用範本', () => {
    expect(shouldOfferScheduleTemplates({ loadFailed: true })).toBe(false);
    expect(shouldOfferScheduleTemplates({ loadFailed: false })).toBe(true);
    expect(shouldOfferScheduleTemplates({})).toBe(true);
  });

  it('解讀 Hub {ok:false}／{success:false} 與巢狀 data', () => {
    expect(interpretHubFailure(null)).toBe(null);
    expect(interpretHubFailure({ ok: true, project: {} })).toBe(null);

    const hub = interpretHubFailure({
      ok: false,
      code: 'HUB_PROJECT_ID_REQUIRED',
      message: '請指定案號',
    });
    expect(hub).toEqual({
      code: 'HUB_PROJECT_ID_REQUIRED',
      message: '請指定案號',
    });

    const web = interpretHubFailure({
      success: false,
      code: 'HUB_PROJECT_FORBIDDEN',
      message: '無權限或找不到案場',
    });
    expect(web.code).toBe('HUB_PROJECT_FORBIDDEN');
    expect(web.message).toContain('無權限');

    const nested = interpretHubFailure({
      success: true,
      data: { ok: false, code: 'X', message: '巢狀失敗' },
    });
    expect(nested).toEqual({ code: 'X', message: '巢狀失敗' });
  });

  it('失敗擋存時仍以 dirty 旗標視為未存編輯（Codex P2）', () => {
    // 儲存鈕被藏起時，若只看可見會誤判乾淨 → 重試會蓋掉編輯
    expect(
      hasUnsavedScheduleEditsState({ dirtyFlag: true, saveBtnVisible: false })
    ).toBe(true);
    expect(
      hasUnsavedScheduleEditsState({ dirtyFlag: false, saveBtnVisible: true })
    ).toBe(true);
    expect(
      hasUnsavedScheduleEditsState({ dirtyFlag: false, saveBtnVisible: false })
    ).toBe(false);
  });
});

describe('consoleLoadHelpers 首屏效能輔助', () => {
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

  it('fingerprintSchedule 順序無關', () => {
    const a = fingerprintSchedule(sample);
    const b = fingerprintSchedule([
      { ...sample[0], 工種: '水電', 任務項目: '配管' },
      { ...sample[0] },
    ]);
    const shuffled = fingerprintSchedule([
      { ...sample[0] },
      { ...sample[0], 工種: '水電', 任務項目: '配管' },
    ]);
    expect(a).not.toBe(b);
    expect(b).toBe(shuffled);
  });

  it('同鍵略過重繪；force／無 DOM 不略過', () => {
    const key = buildScheduleRenderKey({
      schedule: sample,
      viewMode: 'cards',
      loadFailed: false,
      overview: { 專案起始日: '2026-01-01', 預計完工日: '2026-06-01' },
    });
    const keyOverviewChanged = buildScheduleRenderKey({
      schedule: sample,
      viewMode: 'cards',
      loadFailed: false,
      overview: { 專案起始日: '2026-01-01', 預計完工日: '2026-07-01' },
    });
    expect(key).not.toBe(keyOverviewChanged);
    expect(
      shouldSkipScheduleRerender({
        force: false,
        prevKey: key,
        nextKey: key,
        hasDom: true,
      })
    ).toBe(true);
    expect(
      shouldSkipScheduleRerender({
        force: true,
        prevKey: key,
        nextKey: key,
        hasDom: true,
      })
    ).toBe(false);
    expect(
      shouldSkipScheduleRerender({
        force: false,
        prevKey: key,
        nextKey: key,
        hasDom: false,
      })
    ).toBe(false);
    expect(
      shouldSkipScheduleRerender({
        force: false,
        prevKey: key,
        nextKey: key + '|x',
        hasDom: true,
      })
    ).toBe(false);
  });

  it('大清單分批計畫：先 12 其餘每 10', () => {
    const p = planScheduleListChunks(35, { initial: 12, chunk: 10 });
    expect(p.initialCount).toBe(12);
    expect(p.remainingStarts).toEqual([12, 22, 32]);
    expect(planScheduleListChunks(5).initialCount).toBe(5);
    expect(planScheduleListChunks(5).remainingStarts).toEqual([]);
  });

  it('重繪指紋含工班／說明／備註／階段；窄指紋不變仍可略過工期欄', () => {
    const base = { ...sample[0], 階段: '木作工程', 任務說明: 'A', '負責人/工班': '甲', 備註: '舊' };
    const noteOnly = { ...base, 備註: '新備註' };
    const assigneeOnly = { ...base, '負責人/工班': '乙' };
    const phaseOnly = { ...base, 階段: '泥作工程' };
    expect(fingerprintSchedule([base])).toBe(fingerprintSchedule([noteOnly]));
    expect(fingerprintScheduleForRender([base])).not.toBe(fingerprintScheduleForRender([noteOnly]));
    expect(fingerprintScheduleForRender([base])).not.toBe(fingerprintScheduleForRender([assigneeOnly]));
    expect(fingerprintScheduleForRender([base])).not.toBe(fingerprintScheduleForRender([phaseOnly]));
    const k1 = buildScheduleRenderKey({
      schedule: [base],
      viewMode: 'cards',
      overview: { 專案起始日: '2026-01-01', 預計完工日: '2026-06-01' },
    });
    const k2 = buildScheduleRenderKey({
      schedule: [noteOnly],
      viewMode: 'cards',
      overview: { 專案起始日: '2026-01-01', 預計完工日: '2026-06-01' },
    });
    expect(k1).not.toBe(k2);
  });

  it('分批未完或 DOM 筆數不足時不可存', () => {
    expect(canSaveScheduleCards({ renderPending: true }).ok).toBe(false);
    expect(canSaveScheduleCards({ renderPending: true }).reason).toBe('render-pending');
    expect(
      canSaveScheduleCards({ renderPending: false, expectedCount: 35, renderedCount: 12 }).ok
    ).toBe(false);
    expect(
      canSaveScheduleCards({ renderPending: false, expectedCount: 35, renderedCount: 12 }).reason
    ).toBe('incomplete-dom');
    expect(
      canSaveScheduleCards({ renderPending: false, expectedCount: 12, renderedCount: 12 }).ok
    ).toBe(true);
  });
});

describe('施工日誌空狀態文案', () => {
  it('buildLogsEmptyStateHtml 含人話提示與 testid', () => {
    const html = buildLogsEmptyStateHtml();
    expect(html).toContain('data-testid="logs-empty-state"');
    expect(html).toContain('目前尚無施工日誌');
    expect(html).toContain('role="status"');
  });

  it('發第一則：有空狀態時 start 拿掉、fail 還原、success 維持拿掉', () => {
    expect(planLogsEmptyStateOnCreate({ emptyWasVisible: true, outcome: 'start' })).toBe('remove');
    expect(planLogsEmptyStateOnCreate({ emptyWasVisible: true, outcome: 'fail' })).toBe('restore');
    expect(planLogsEmptyStateOnCreate({ emptyWasVisible: true, outcome: 'success' })).toBe('noop');
    expect(planLogsEmptyStateOnCreate({ emptyWasVisible: false, outcome: 'start' })).toBe('noop');
    expect(planLogsEmptyStateOnCreate({ emptyWasVisible: false, outcome: 'fail' })).toBe('noop');
  });
});
