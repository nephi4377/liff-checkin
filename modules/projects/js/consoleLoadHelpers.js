/**
 * 主控台案場頁：載入／錯誤／日期防呆的純函式（便於單元測）。
 * 不碰金錢、個資欄位；不呼叫後端。
 */

/**
 * @param {Navigator|null|undefined} nav
 * @returns {boolean}
 */
export function isBrowserOffline(nav) {
  const n = nav == null && typeof navigator !== 'undefined' ? navigator : nav;
  return !!(n && n.onLine === false);
}

/**
 * 白話說明讀取失敗原因。
 * @param {string|Error|null|undefined} raw
 * @param {{ offline?: boolean }} [opts]
 * @returns {string}
 */
export function humanizeProjectLoadError(raw, opts = {}) {
  if (opts.offline) {
    return '目前離線，無法向伺服器讀取最新資料。請恢復網路後按「再試一次」。';
  }
  const t = String(
    raw && typeof raw === 'object' && raw.message != null ? raw.message : raw || ''
  );
  if (/quota has been exceeded|Quota exceeded|quota/i.test(t)) {
    return '系統暫時忙不過來（配額用盡）。請等約半分鐘再按「再試一次」。若多人同時開案場較容易出現。';
  }
  if (/timeout|逾時|AbortError|Failed to fetch|NetworkError|網路/i.test(t)) {
    return '連線不穩或等太久。請確認網路後再試一次。';
  }
  if (/Unauthorized|找不到您的使用者/i.test(t)) {
    return '找不到您的員工資料。請從 LINE 主控台重新進入，或連絡管理員。';
  }
  return t || '發生未知錯誤。';
}

/**
 * 白話說明儲存失敗；離線時明示離線。
 * @param {string|Error|null|undefined} raw
 * @param {{ offline?: boolean }} [opts]
 * @returns {string}
 */
export function humanizeSaveFailure(raw, opts = {}) {
  if (opts.offline) {
    return '目前離線，無法儲存。請連上網路後再按「重試儲存」。';
  }
  const t = String(
    raw && typeof raw === 'object' && raw.message != null ? raw.message : raw || ''
  );
  if (/timeout|逾時|AbortError|Failed to fetch|NetworkError|網路/i.test(t)) {
    return '連線不穩，儲存沒送成。請確認網路後按「重試儲存」。';
  }
  if (/quota/i.test(t)) {
    return '系統暫時忙不過來，儲存沒送成。請稍候再按「重試儲存」。';
  }
  return t ? `儲存失敗：${t}` : '儲存失敗，請再試一次。';
}

/**
 * 結束日不得早於開始日；若顛倒則把結束日改成與開始日同一天。
 * 只處理 YYYY-MM-DD（或帶 T 的 ISO 前綴）。
 * @param {string|null|undefined} startRaw
 * @param {string|null|undefined} endRaw
 * @returns {{ start: string, end: string, adjusted: boolean, message: string }}
 */
export function normalizeTaskDateRange(startRaw, endRaw) {
  const start = String(startRaw || '')
    .split('T')[0]
    .trim();
  const end = String(endRaw || '')
    .split('T')[0]
    .trim();
  if (!start || !end) {
    return { start, end, adjusted: false, message: '' };
  }
  if (end < start) {
    return {
      start,
      end: start,
      adjusted: true,
      message: '結束日不得早於開始日，已改成與開始日同一天。',
    };
  }
  return { start, end, adjusted: false, message: '' };
}

/**
 * 對多筆任務套用日期防呆。
 * @param {Array<object>} tasks
 * @param {{ startKey?: string, endKey?: string }} [opts]
 * @returns {{ tasks: Array<object>, adjustedCount: number }}
 */
export function normalizeScheduleDateRanges(tasks, opts = {}) {
  const startKey = opts.startKey || '預計開始日';
  const endKey = opts.endKey || '預計完成日';
  const list = Array.isArray(tasks) ? tasks : [];
  let adjustedCount = 0;
  const next = list.map((task) => {
    if (!task || typeof task !== 'object') return task;
    const n = normalizeTaskDateRange(task[startKey], task[endKey]);
    if (!n.adjusted) return task;
    adjustedCount += 1;
    return { ...task, [startKey]: n.start, [endKey]: n.end };
  });
  return { tasks: next, adjustedCount };
}

/**
 * 同 key 進行中的 Promise 共用，避免重複請求。
 * invalidate(key) 後，舊 Promise 仍可結束但不佔用 slot；下一次 run 必開新請求。
 * run(key, fn, { bypass: true }) 一律開新請求（寫入後刷新用）。
 * @returns {{
 *   run: (key: string, fn: () => Promise<any>, opts?: { bypass?: boolean }) => Promise<any>,
 *   has: (key: string) => boolean,
 *   invalidate: (key: string) => void,
 *   clear: () => void
 * }}
 */
export function createInFlightMap() {
  const map = new Map();
  return {
    run(key, fn, opts) {
      const k = String(key || '');
      const bypass = !!(opts && opts.bypass);
      if (!bypass && map.has(k)) return map.get(k);
      const p = Promise.resolve()
        .then(fn)
        .finally(() => {
          if (map.get(k) === p) map.delete(k);
        });
      map.set(k, p);
      return p;
    },
    has(key) {
      return map.has(String(key || ''));
    },
    invalidate(key) {
      map.delete(String(key || ''));
    },
    clear() {
      map.clear();
    },
  };
}

/**
 * 已有快取畫面時，網路失敗應顯示軟提示而非整頁蓋掉。
 * @param {{ hasRenderedFromCache: boolean, offline?: boolean }} opts
 * @returns {'soft'|'fatal'}
 */
export function chooseLoadErrorMode(opts) {
  if (opts && opts.hasRenderedFromCache) return 'soft';
  return 'fatal';
}

/**
 * 偵測後端 #410 排程唯讀失敗：`scheduleLoadError`／`loadFailed`。
 * 整體 GET 仍可能 success，但排程不可信（空列≠尚無排程）。
 * @param {object|null|undefined} payload 專案頁 data 或含 loadFailed 的正規化物件
 * @returns {{ failed: boolean, message: string }}
 */
export function detectScheduleLoadFailure(payload) {
  if (!payload || typeof payload !== 'object') {
    return { failed: false, message: '' };
  }
  const explicitMsg = String(
    payload.scheduleLoadError ||
      payload.message ||
      (typeof payload.error === 'string' ? payload.error : '') ||
      ''
  ).trim();
  if (payload.loadFailed === true) {
    return {
      failed: true,
      message: explicitMsg || '讀取排程失敗，請稍後再試',
    };
  }
  if (payload.scheduleLoadError) {
    return {
      failed: true,
      message: explicitMsg || '讀取排程失敗，請稍後再試',
    };
  }
  return { failed: false, message: '' };
}

/**
 * Hub／WebApp 失敗殼：`{ok:false,code,message}` 或 `{success:false,code,message}`。
 * @param {object|null|undefined} envelope
 * @returns {{ code: string, message: string }|null} 非失敗回 null
 */
export function interpretHubFailure(envelope) {
  if (!envelope || typeof envelope !== 'object') return null;

  if (envelope.ok === false) {
    return {
      code: String(envelope.code || ''),
      message: String(envelope.message || '讀取失敗，請稍後再試'),
    };
  }

  if (envelope.success === false) {
    return {
      code: String(envelope.code || ''),
      message: String(envelope.message || envelope.error || '讀取失敗，請稍後再試'),
    };
  }

  const nested = envelope.data;
  if (nested && typeof nested === 'object' && nested.ok === false) {
    return {
      code: String(nested.code || ''),
      message: String(nested.message || '讀取失敗，請稍後再試'),
    };
  }

  return null;
}

/**
 * 排程讀失敗時絕不可出現「匯入／套用範本」。
 * @param {{ loadFailed?: boolean }} opts
 * @returns {boolean}
 */
export function shouldOfferScheduleTemplates(opts = {}) {
  return !opts.loadFailed;
}

/**
 * 是否有未存排程編輯（給刷新保護用）。
 * 失敗擋存時仍可能把儲存鈕藏起／禁用，故不可只看按鈕可見；dirty 旗標優先。
 * @param {{ dirtyFlag?: boolean, saveBtnVisible?: boolean }} opts
 * @returns {boolean}
 */
export function hasUnsavedScheduleEditsState(opts = {}) {
  if (opts && opts.dirtyFlag) return true;
  if (opts && opts.saveBtnVisible) return true;
  return false;
}

/**
 * 穩定指紋：只取會影響工期／身分的欄位，順序無關。
 * 給存檔衝突／基準比對用（窄指紋）。畫面重繪請用 fingerprintScheduleForRender。
 * @param {object[]|null|undefined} schedule
 * @returns {string}
 */
export function fingerprintSchedule(schedule) {
  const rows = Array.isArray(schedule) ? schedule : [];
  const lines = rows
    .map((r) =>
      [
        String(r['案號'] ?? r.projectId ?? ''),
        String(r['工種'] ?? r.trade ?? ''),
        String(r['任務項目'] ?? r.name ?? ''),
        String(r['預計開始日'] ?? r.plannedStart ?? ''),
        String(r['預計完成日'] ?? r.plannedEnd ?? ''),
        String(r['狀態'] ?? r.status ?? ''),
      ].join('\t')
    )
    .sort();
  return `${rows.length}|${lines.join('\n')}`;
}

/**
 * 畫面／會寫回存檔的欄位指紋（含階段、說明、工班、備註）。
 * 刷新略過重繪必須用這個，不可沿用窄版衝突指紋。
 * @param {object[]|null|undefined} schedule
 * @returns {string}
 */
export function fingerprintScheduleForRender(schedule) {
  const rows = Array.isArray(schedule) ? schedule : [];
  const lines = rows
    .map((r) =>
      [
        String(r['案號'] ?? r.projectId ?? ''),
        String(r['階段'] ?? r.phase ?? ''),
        String(r['工種'] ?? r.trade ?? ''),
        String(r['任務項目'] ?? r.name ?? ''),
        String(r['任務說明'] ?? r.description ?? ''),
        String(r['負責人/工班'] ?? r.assignee ?? ''),
        String(r['預計開始日'] ?? r.plannedStart ?? ''),
        String(r['預計完成日'] ?? r.plannedEnd ?? ''),
        String(r['狀態'] ?? r.status ?? ''),
        String(r['備註'] ?? r.note ?? r.notes ?? ''),
      ].join('\t')
    )
    .sort();
  return `${rows.length}|${lines.join('\n')}`;
}

/**
 * 同內容／同視圖／同失敗態時略過整頁重繪（仍可強制）。
 * @param {{
 *   force?: boolean,
 *   prevKey?: string,
 *   nextKey?: string,
 *   hasDom?: boolean,
 * }} opts
 * @returns {boolean}
 */
export function shouldSkipScheduleRerender(opts = {}) {
  if (opts.force) return false;
  if (!opts.hasDom) return false;
  if (!opts.prevKey || !opts.nextKey) return false;
  return opts.prevKey === opts.nextKey;
}

/**
 * 組出排程重繪鍵：畫面全欄指紋＋視圖＋讀失敗旗標＋總覽起訖（進度條依賴）。
 * @param {{
 *   schedule?: object[]|null,
 *   viewMode?: string,
 *   loadFailed?: boolean,
 *   overview?: object|null,
 * }} opts
 * @returns {string}
 */
export function buildScheduleRenderKey(opts = {}) {
  const mode = opts.viewMode === 'gantt' ? 'gantt' : 'cards';
  const failed = opts.loadFailed ? '1' : '0';
  const ov = opts.overview && typeof opts.overview === 'object' ? opts.overview : {};
  const start = String(ov['專案起始日'] || ov.projectStart || '');
  const end = String(ov['預計完工日'] || ov.projectEnd || '');
  return `${fingerprintScheduleForRender(opts.schedule)}|${mode}|${failed}|${start}|${end}`;
}

/**
 * 大清單首屏／後續分批：先畫 initial 筆，其餘每批 chunk。
 * @param {number} total
 * @param {{ initial?: number, chunk?: number }} [opts]
 * @returns {{ initialCount: number, chunkSize: number, remainingStarts: number[] }}
 */
export function planScheduleListChunks(total, opts = {}) {
  const n = Math.max(0, Number(total) || 0);
  const initial = Math.max(1, Number(opts.initial) || 12);
  const chunk = Math.max(1, Number(opts.chunk) || 10);
  const initialCount = Math.min(initial, n);
  const remainingStarts = [];
  for (let i = initialCount; i < n; i += chunk) remainingStarts.push(i);
  return { initialCount, chunkSize: chunk, remainingStarts };
}

/**
 * 分批卡片尚未畫完時不可存檔（避免 DOM 漏列回寫）。
 * @param {{
 *   renderPending?: boolean,
 *   expectedCount?: number|null,
 *   renderedCount?: number|null,
 * }} opts
 * @returns {{ ok: boolean, reason: string }}
 */
export function canSaveScheduleCards(opts = {}) {
  if (opts.renderPending) {
    return { ok: false, reason: 'render-pending' };
  }
  const expected = opts.expectedCount;
  const rendered = opts.renderedCount;
  if (
    expected != null &&
    rendered != null &&
    Number.isFinite(Number(expected)) &&
    Number.isFinite(Number(rendered)) &&
    Number(rendered) < Number(expected)
  ) {
    return { ok: false, reason: 'incomplete-dom' };
  }
  return { ok: true, reason: '' };
}

/**
 * 施工日誌列表為空時的提示 HTML（純字串，便於單元測）。
 * 不寫入個資／金額；不呼叫後端。
 * @returns {string}
 */
export function buildLogsEmptyStateHtml() {
  return `<div class="card logs-empty-state mb-4" data-testid="logs-empty-state" role="status" style="padding:1rem 1.1rem">
      <p class="m-0" style="color:#374151;line-height:1.5">目前尚無施工日誌。可用上方表單發佈第一則。</p>
    </div>`;
}

/**
 * 發佈第一則日誌時，空狀態提示的處理計畫（純函式）。
 * start：插入樂觀卡前若畫面上有空狀態 → 先拿掉。
 * fail：若當初拿掉過 → 還原（成功路徑維持拿掉）。
 * @param {{ emptyWasVisible?: boolean, outcome?: 'start'|'success'|'fail' }} opts
 * @returns {'remove'|'restore'|'noop'}
 */
export function planLogsEmptyStateOnCreate(opts = {}) {
  const emptyWasVisible = !!opts.emptyWasVisible;
  const outcome = opts.outcome || 'start';
  if (outcome === 'start' && emptyWasVisible) return 'remove';
  if (outcome === 'fail' && emptyWasVisible) return 'restore';
  return 'noop';
}
