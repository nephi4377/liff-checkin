/**
 * accounting-gas API 共用（LIFF 靜態頁）
 */
var AccountingApi = (function () {
  var GAS_API = 'https://script.google.com/macros/s/AKfycbyibVTQk2eYEYXX5vb-TUFYsLIKWEg1bADR-7w1QFSg6kly3gyDAG3GkKuvQ0PBur05DA/exec';
  /** 選材 API — project-console（與 shared/js/config.js GAS_WEB_APP_URL 相同） */
  var PROJECT_CONSOLE_API = 'https://script.google.com/macros/s/AKfycbwbEVAfoO9eRzcUSfESIwih1Poub657h_9jz5UcqTXbxsDQOZ3mjLm1nHZfn_WM2K8/exec';
  var SESSION_POLICY_KEY = 'tanxin_accounting_policy_v1';
  var SESSION_AUTH_PREFIX = 'tanxin_accounting_auth_v1:';
  var SESSION_TOKEN_KEY = 'tanxin_accounting_liff_token_v1';
  var POLICY_TTL_MS = 24 * 60 * 60 * 1000;
  var AUTH_TTL_MS = 12 * 60 * 60 * 1000;
  var MIN_PERMISSION = 4;
  var INGEST_MIN_PERMISSION = 2;
  var CUSTOMER_FINANCE_MIN_PERMISSION = 2;
  var SUPERVISOR_MIN_PERMISSION = 3;
  var VENDOR_PAYMENT_APPROVE_MIN_PERMISSION = 5;
  /** LEDGER-PERM-2：歷史記帳查「全部人」（≥3；對齊 Backend_GAS LEDGER_HISTORY_VIEW_ALL_MIN_PERM_） */
  var LEDGER_VIEW_ALL_MIN_PERMISSION = 3;
  /** 歷史記帳：權限 ≥1 可查／作廢本人；≥3 看全部；改帳／作廢他人仍 ≥5 */
  var LEDGER_MIN_VIEW_PERMISSION = 1;
  var LEDGER_VIEW_DENIED_MSG = '權限不足（歷史記帳需權限 ≥ 1）';
  /** 匯款請款／款項進度：在職員工即可（對齊「登入即可送審」） */
  var PAYMENT_REQUEST_MIN_PERMISSION = 1;
  var PERM_DENIED_MSG = '權限不足（需財務／老闆，權限 ≥ 4）';
  var PAYMENT_REQUEST_DENIED_MSG = '權限不足（需為在職員工或已登記廠商）';
  var INGEST_PERM_DENIED_MSG = '權限不足（收支登錄需權限 ≥ 2）';
  var CUSTOMER_FINANCE_DENIED_MSG = '權限不足（追加減與收款需權限 ≥ 2）';
  var SUPERVISOR_DENIED_MSG = '權限不足（需主管，權限 ≥ 3）';
  var VENDOR_PAYMENT_APPROVE_DENIED_MSG = '權限不足（廠商請款審核需權限 ≥ 5）';
  var HUB_RELOGIN_MSG = '請從主控台重新開啟會計';
  /** 一般讀寫逾時；OCR 等長操作請自行傳 0（不限）或更長毫秒 */
  var DEFAULT_TIMEOUT_MS = 60000;
  /** 驗證身分專用：主控台已帶 uid 時不應乾等 60 秒 */
  var AUTH_ME_TIMEOUT_MS = 20000;
  /** 記帳詳情：列表已有摘要；逾時應軟失敗，勿乾等 60s */
  var LEDGER_DETAIL_TIMEOUT_MS = 15000;
  /** 讀取設定：卡住時應快失敗並顯示錯誤，勿乾等 60s */
  var POLICY_TIMEOUT_MS = 15000;
  /** Hub 選案：報價狀態清單逾時（失敗仍可選案；勿乾等 60s） */
  var QUOTE_LIST_STATUS_TIMEOUT_MS = 15000;
  /** Hub 選案：案件清單（get_hub_projects_data）逾時 */
  var HUB_PROJECTS_TIMEOUT_MS = 45000;
  function logApiFailure_(actionName, err, notify) {
    if (actionName === 'accounting_error_report' || actionName === 'accounting_client_log' || actionName === 'agent_inbox_staff_error') return;
    if (typeof AccountingUi === 'undefined' || !AccountingUi.reportFailure) return;
    try {
      AccountingUi.reportFailure({
        action: actionName,
        message: (err && err.message) || String(err || 'API 失敗'),
        notify: !!notify
      });
    } catch (eRep) {}
  }
  /** IdToken 距過期少於此秒數視為不可用（略早於 LINE 約 1 小時效期） */
  var LIFF_TOKEN_SKEW_SEC = 60;

  function clearStoredLiffToken_() {
    try { sessionStorage.removeItem(SESSION_TOKEN_KEY); } catch (eClr) {}
  }

  /** 解析 LIFF JWT payload（僅讀 exp／sub，不驗簽） */
  function decodeJwtPayload_(token) {
    try {
      var parts = String(token || '').split('.');
      if (parts.length < 2) return null;
      var b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      var json = null;
      if (typeof atob === 'function') {
        json = decodeURIComponent(Array.prototype.map.call(atob(b64), function (c) {
          return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
        }).join(''));
      }
      return json ? JSON.parse(json) : null;
    } catch (eJwt) {
      return null;
    }
  }

  /** true＝尚可用；空白／無法解析／已過期 → false */
  function isLiffIdTokenFresh_(token) {
    if (!token) return false;
    var payload = decodeJwtPayload_(token);
    if (!payload || payload.exp == null) return false;
    var expSec = parseInt(payload.exp, 10) || 0;
    if (!expSec) return false;
    return expSec > (Math.floor(Date.now() / 1000) + LIFF_TOKEN_SKEW_SEC);
  }

  async function parseJsonResponse_(res, textOpt) {
    var text = textOpt != null ? String(textOpt) : await res.text();
    var trimmed = (text || '').trim();
    if (!trimmed) {
      throw new Error('會計 API 回傳空白（HTTP ' + res.status + '）');
    }
    if (trimmed.charAt(0) === '<') {
      throw new Error('會計 API 回傳 HTML 而非 JSON（HTTP ' + res.status + '）。若剛部署請等 1～2 分鐘重試；仍失敗請回報時間點');
    }
    try {
      return JSON.parse(trimmed);
    } catch (e) {
      throw new Error('會計 API JSON 解析失敗（HTTP ' + res.status + '）');
    }
  }

  function shouldRetryGasHtml_(res, text) {
    var trimmed = String(text || '').trim();
    if (!trimmed || trimmed.charAt(0) !== '<') return false;
    var code = res && res.status;
    return code === 404 || code === 502 || code === 503;
  }

  async function postToUrl_(apiUrl, body, timeoutMs, apiLabel) {
    var actionName = (body && body.action) || 'api';
    var trackUi = actionName !== 'accounting_client_log' && actionName !== 'accounting_error_report' && actionName !== 'agent_inbox_staff_error';
    var t0 = Date.now();
    if (trackUi && typeof AccountingUi !== 'undefined' && AccountingUi.apiStart) {
      AccountingUi.apiStart(actionName);
    }
    var opts = {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(body)
    };
    var timer = null;
    if (timeoutMs && timeoutMs > 0) {
      var ctrl = new AbortController();
      opts.signal = ctrl.signal;
      timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
    }
    try {
      var res = null;
      var text = '';
      var attempt = 0;
      var maxAttempts = 3;
      // 歷史記帳／審核包：GAS 慢／404 時重試只會把 Abort 疊滿 90s；一次失敗即可（後端已有軟截止）
      // cache-bust companions: ledger_review.html loads this as ?v=106（審核包 lean／截斷）
      if (actionName === 'accounting_ledger_recent' || actionName === 'ledger_review_bundle') {
        maxAttempts = 1;
      }
      while (attempt < maxAttempts) {
        attempt += 1;
        res = await fetch(apiUrl, opts);
        text = await res.text();
        if (attempt < maxAttempts && shouldRetryGasHtml_(res, text)) {
          await new Promise(function (r) { setTimeout(r, 2000 * attempt); });
          continue;
        }
        break;
      }
      var parsed = parseJsonResponse_(res, text);
      // 疑重確認：業務上要使用者再決定，不當 API 失敗（勿錯誤回報／紅 toast 蓋掉提醒）
      var softDupConfirm = !!(parsed && parsed.needs_dup_confirm);
      if (trackUi && typeof AccountingUi !== 'undefined' && AccountingUi.apiEnd) {
        var extra = '';
        if (softDupConfirm) {
          extra = '疑重確認';
        } else if (parsed && parsed.success === false && parsed.message) {
          extra = parsed.message;
        }
        if (parsed && parsed.gas_cached) extra = (extra ? extra + ' · ' : '') + (apiLabel || 'GAS') + ' 快取';
        try {
          AccountingUi.apiEnd(
            actionName,
            Date.now() - t0,
            softDupConfirm || !!(parsed && parsed.success !== false),
            extra
          );
        } catch (eEnd) {}
      }
      if (parsed && parsed.success === false && !softDupConfirm) {
        logApiFailure_(actionName, { message: parsed.message || '失敗' }, false);
      }
      return parsed;
    } catch (e) {
      var err = e;
      var raw = (e && e.message) || String(e || '');
      if ((e && e.name === 'AbortError') || /abort/i.test(raw)) {
        if (actionName === 'vendor_payment_approve' || actionName === 'vendor_payment_mark_paid') {
          err = new Error('等太久了。請重新整理列表，確認是否已完成，先不要再按一次。');
        } else if (actionName === 'accounting_form_submit') {
          err = new Error('等太久了。請先看進出群有沒有「記好了」、或到試算表確認是否已入帳，先不要再按一次。');
        } else if (actionName === 'ledger_review_bundle') {
          err = new Error('讀取審核包逾時。請改回「待審」、或加關鍵字後再載；先不要連按重新載入。');
        } else if (actionName === 'payment_request_ocr_analyze' || actionName === 'vendor_doc_ocr_analyze') {
          err = new Error('AI 辨識逾時（約 3 分鐘）。請少勾幾張、或改手填後再試。');
        } else {
          err = new Error('連線逾時，請再試一次');
        }
      }
      if (trackUi && typeof AccountingUi !== 'undefined' && AccountingUi.apiEnd) {
        try {
          AccountingUi.apiEnd(actionName, Date.now() - t0, false, err.message || raw);
        } catch (eEnd) {}
      }
      // 記帳詳情逾時：列表摘要已顯示，勿再打錯誤回報 API
      var softDetailAbort = actionName === 'accounting_ledger_detail' &&
        ((e && e.name === 'AbortError') || /abort|逾時/i.test(raw + ' ' + ((err && err.message) || '')));
      if (!softDetailAbort) logApiFailure_(actionName, err, false);
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function post(body, timeoutMs) {
    var ms = timeoutMs === undefined ? DEFAULT_TIMEOUT_MS : timeoutMs;
    if (timeoutMs === undefined && body && body.action === 'accounting_form_submit') {
      ms = 120000;
    }
    if (timeoutMs === undefined && body && (
      body.action === 'accounting_auth_me' ||
      body.action === 'payment_request_auth_me' ||
      body.action === 'vendor_register_auth_me'
    )) {
      ms = AUTH_ME_TIMEOUT_MS;
    }
    if (timeoutMs === undefined && body && body.action === 'accounting_ledger_detail') {
      ms = LEDGER_DETAIL_TIMEOUT_MS;
    }
    if (timeoutMs === undefined && body && body.action === 'accounting_policy') {
      ms = POLICY_TIMEOUT_MS;
    }
    // 審核包：後端已去 N+1；仍給 90s 餘裕（Sheets 冷啟動／待審筆數多）
    if (timeoutMs === undefined && body && body.action === 'ledger_review_bundle') {
      ms = 90000;
    }
    var payload = await withHubGateTicket_(body);
    return postToUrl_(GAS_API, payload, ms, '會計');
  }

  /** 同目錄 hub_gate_ticket.js（頁面沒先載時動態補載，不必每頁加 script） */
  var HUB_GATE_LIB_FILE = 'hub_gate_ticket.js?v=1';
  var hubGateLibSrc_ = (function () {
    try {
      if (typeof document === 'undefined') return '';
      var cur = document.currentScript && document.currentScript.src;
      if (!cur) {
        var el = document.querySelector('script[src*="accounting_api.js"]');
        cur = el && el.src;
      }
      return cur ? new URL(HUB_GATE_LIB_FILE, cur).href : '';
    } catch (eSrc) {
      return '';
    }
  })();
  var hubGateLibPromise_ = null;
  var hubGateLibWarned_ = false;

  function currentHubGateLib_() {
    var lib = (typeof window !== 'undefined' && window.HubGateTicket) ||
      (typeof HubGateTicket !== 'undefined' ? HubGateTicket : null);
    return lib && typeof lib.attach === 'function' ? lib : null;
  }

  function loadHubGateLib_() {
    var ready = currentHubGateLib_();
    if (ready) return Promise.resolve(ready);
    if (hubGateLibPromise_) return hubGateLibPromise_;
    hubGateLibPromise_ = new Promise(function (resolve) {
      if (!hubGateLibSrc_ || typeof document === 'undefined' || !document.createElement) {
        resolve(null);
        return;
      }
      var s = document.createElement('script');
      s.src = hubGateLibSrc_;
      s.async = true;
      s.onload = function () { resolve(currentHubGateLib_()); };
      s.onerror = function () { resolve(null); };
      (document.head || document.documentElement).appendChild(s);
    }).then(function (lib) {
      if (!lib) hubGateLibPromise_ = null;
      return lib;
    });
    return hubGateLibPromise_;
  }

  /**
   * 主控台身分只帶 user_id／operatorUserId 時附 hub_gate_ticket（accounting-gas HubUserIdGate）。
   * 取不到票照常送出（audit 期間不可擋使用者）；不改呼叫端傳入的 body。
   */
  async function withHubGateTicket_(body) {
    if (!body || typeof body !== 'object') return body;
    var auth = body.auth && typeof body.auth === 'object' ? body.auth : null;
    var uid = (auth && auth.user_id) || body.user_id || body.operatorUserId;
    if (!uid) return body;
    try {
      var lib = await loadHubGateLib_();
      if (!lib) {
        if (!hubGateLibWarned_) {
          hubGateLibWarned_ = true;
          console.warn('[HubGateTicket][WARN] hub_gate_ticket.js 未載入，會計請求不附 hub_gate_ticket（audit 期間照常送出）');
        }
        return body;
      }
      var copy = Object.assign({}, body);
      if (auth) copy.auth = Object.assign({}, auth);
      return await lib.attach(copy);
    } catch (eGate) {
      console.warn('[HubGateTicket][WARN] 附票失敗，照常送出：', (eGate && eGate.message) || eGate);
      return body;
    }
  }

  if (hubGateLibSrc_) loadHubGateLib_();

  function buildHubAuthFromOperator_(hubOp) {
    if (!hubOp || !hubOp.userId) return null;
    return {
      success: true,
      user_id: hubOp.userId,
      display_name: hubOp.displayName || hubOp.userName || '',
      permission: hubOp.permission || 0,
      status: '員工',
      hub_provisional: true
    };
  }

  /** 選材專用 — 打 project-console，不再經 accounting-gas */
  async function postMaterial(body, timeoutMs) {
    return postToUrl_(PROJECT_CONSOLE_API, body, timeoutMs, '主控台');
  }

  async function initStaffSessionCore_(opts) {
    opts = opts || {};
    var hubOp = readHubOperator_();
    if (hubOp) {
      var action = opts.authAction || 'accounting_auth_me';
      var fallbackFast = buildHubAuthFromOperator_(hubOp);
      // 非 forceAuth：主控台網址身分先回（AccountingBoot 暫用進門）；背景請傳 forceAuth
      if (fallbackFast && !opts.forceAuth) {
        var sessFast = buildHubSession_(fallbackFast);
        sessFast.provisional = true;
        return sessFast;
      }
      try {
        var auth = await post({
          action: action,
          user_id: hubOp.userId,
          auth: { user_id: hubOp.userId }
        });
        if (!auth.success) throw new Error(auth.message || '驗證失敗');
        return buildHubSession_(auth);
      } catch (eHubAuth) {
        // 主控台已帶 uid／permission：後端慢或逾時時先用網址身分進門，背景再核對
        var fallback = fallbackFast || buildHubAuthFromOperator_(hubOp);
        if (fallback) {
          var sess = buildHubSession_(fallback);
          sess.provisional = true;
          sess.authDegraded = true;
          sess.authDegradedMessage = (eHubAuth && eHubAuth.message) || String(eHubAuth || '');
          return sess;
        }
        throw eHubAuth;
      }
    }
    return AccountingApi.initLiff(opts);
  }

  function readHubLiffIdFromQuery_() {
    if (typeof OperatorContext !== 'undefined') {
      var id = OperatorContext.hubLiffId();
      if (id) return id;
    }
    try {
      var q = new URLSearchParams(window.location.search);
      return q.get('hub_liff_id') || q.get('hub_liff') || '';
    } catch (e) {
      return '';
    }
  }

  function isInHubIframe_() {
    if (!window.parent || window.parent === window) return false;
    try {
      if (window.top && window.top !== window) return true;
    } catch (eTop) {}
    if (typeof AccountingNav !== 'undefined' && AccountingNav.isEmbed && AccountingNav.isEmbed()) return true;
    if (typeof OperatorContext !== 'undefined') {
      var op = OperatorContext.read();
      if (op && op.userId && op.hubLiffId) return true;
    }
    return !!readHubLiffIdFromQuery_();
  }

  /** 本機冷開（127.0.0.1／localhost）；正式站一律不算 */
  function isLocalDevHost_() {
    try {
      var h = String((window.location && window.location.hostname) || '').toLowerCase();
      return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '0.0.0.0';
    } catch (eHost) {
      return false;
    }
  }

  /** 會計殼層內嵌 iframe 須向最外層 HUB 要 token，不可只找直接 parent */
  function getHubMessageTarget_() {
    try {
      if (window.top && window.top !== window) return window.top;
    } catch (e) {}
    return (window.parent && window.parent !== window) ? window.parent : null;
  }

  function requestParentHubLiffTokenOnce_() {
    var target = getHubMessageTarget_();
    if (!target) return Promise.resolve('');
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () {
        if (!done) { done = true; resolve(''); }
      }, 4000);
      function onMsg(e) {
        if (!e.data || e.data.type !== 'hub_liff_token') return;
        if (done) return;
        done = true;
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        resolve(e.data.token || '');
      }
      window.addEventListener('message', onMsg);
      try {
        target.postMessage({ type: 'request_hub_liff_token' }, '*');
      } catch (err) {
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        resolve('');
      }
    });
  }

  async function requestParentHubLiffToken_(opts) {
    opts = opts || {};
    var attempts = opts.attempts || 4;
    var delayMs = opts.delayMs || 800;
    for (var i = 0; i < attempts; i++) {
      var tok = await requestParentHubLiffTokenOnce_();
      if (tok) return tok;
      if (i < attempts - 1) {
        await new Promise(function (r) { setTimeout(r, delayMs); });
      }
    }
    return '';
  }

  function resolveLiffIdForInit_(opts, policy) {
    if (opts && opts.liffId) return opts.liffId;
    return (policy && policy.liffId) || '';
  }

  function primeHubIdentityFromUrl_() {
    if (typeof OperatorContext !== 'undefined') OperatorContext.mergeFromUrl();
  }

  function simpleHash_(s) {
    var h = 0;
    var str = String(s || '');
    for (var i = 0; i < str.length; i++) {
      h = ((h << 5) - h) + str.charCodeAt(i);
      h |= 0;
    }
    return String(h);
  }

  function readSessionWrapped_(key, ttlMs) {
    try {
      var raw = sessionStorage.getItem(key);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || parsed.data == null) return null;
      if (ttlMs && (Date.now() - parsed.ts > ttlMs)) return null;
      return parsed.data;
    } catch (e) {
      return null;
    }
  }

  function writeSessionWrapped_(key, data, ttlMs) {
    try {
      sessionStorage.setItem(key, JSON.stringify({ ts: Date.now(), data: data, ttl: ttlMs || 0 }));
    } catch (e) {}
  }

  function authCacheKey_(sessionOrToken) {
    if (typeof sessionOrToken === 'object' && sessionOrToken) {
      if (sessionOrToken.fromHub && sessionOrToken.auth && sessionOrToken.auth.user_id) {
        return SESSION_AUTH_PREFIX + 'uid:' + sessionOrToken.auth.user_id;
      }
      var tok = sessionOrToken.idToken || '';
      if (tok) return SESSION_AUTH_PREFIX + 'liff:' + simpleHash_(tok);
      if (sessionOrToken.auth && sessionOrToken.auth.user_id) {
        return SESSION_AUTH_PREFIX + 'uid:' + sessionOrToken.auth.user_id;
      }
    }
    if (typeof sessionOrToken === 'string' && sessionOrToken) {
      return SESSION_AUTH_PREFIX + 'liff:' + simpleHash_(sessionOrToken);
    }
    return SESSION_AUTH_PREFIX + 'anon';
  }

  function rememberSession_(session) {
    if (!session || !session.auth) return;
    writeSessionWrapped_(authCacheKey_(session), session.auth, AUTH_TTL_MS);
    if (session.idToken) {
      try { sessionStorage.setItem(SESSION_TOKEN_KEY, session.idToken); } catch (eTok) {}
    }
  }

  function readCachedAuth_(sessionOrToken) {
    return readSessionWrapped_(authCacheKey_(sessionOrToken), AUTH_TTL_MS);
  }

  function invalidateBootstrapAfterCrud_(sessionOrToken, entity, res) {
    try {
      if (typeof AccountingCache !== 'undefined' && AccountingCache.afterCrudSuccess) {
        var sess = typeof sessionOrToken === 'object' ? sessionOrToken : null;
        AccountingCache.afterCrudSuccess(sess, entity, res);
      }
    } catch (e) {}
  }

  function notifyUiOperator_(session) {
    try {
      if (session) rememberSession_(session);
    } catch (eRem) {}
    try {
      if (session && typeof OperatorContext !== 'undefined') OperatorContext.applySession(session);
    } catch (eOp) {}
    try {
      if (session && typeof AccountingUi !== 'undefined' && AccountingUi.setOperator) {
        AccountingUi.setOperator(session);
      }
    } catch (e) {}
  }

  function buildHubSession_(auth) {
    return {
      fromHub: true,
      devBypass: false,
      profile: { userId: auth.user_id, displayName: auth.display_name },
      idToken: '',
      auth: auth
    };
  }

  function readHubOperator_() {
    if (typeof OperatorContext === 'undefined') return null;
    var op = null;
    try {
      op = typeof OperatorContext.readPreferUrl === 'function'
        ? OperatorContext.readPreferUrl()
        : OperatorContext.mergeFromUrl();
    } catch (ePref) {
      try { op = OperatorContext.read(); } catch (eRead) { op = null; }
    }
    if (!op || !op.userId) return null;
    var fromHub = isInHubIframe_() || op.source === 'hub_iframe' || op.source === 'hub' || !!op.hubLiffId;
    if (!fromHub) return null;
    return op;
  }

  function isHubStaffSession_(session) {
    if (!session || session.devBypass) return false;
    if (session.fromHub) return true;
    if (!session.idToken && session.auth && session.auth.user_id) return true;
    return false;
  }

  function buildAuth(session) {
    if (!session) return {};
    if (isHubStaffSession_(session)) {
      var uid = (session.auth && session.auth.user_id) || (session.profile && session.profile.userId) || pickStaffUserId_(session);
      return uid ? { user_id: uid } : {};
    }
    var tokens = { liff_id_token: session.idToken || '' };
    if (session.customerAccessToken) tokens.liff_access_token = session.customerAccessToken;
    return tokens;
  }

  function resolveAuth(sessionOrToken) {
    if (typeof sessionOrToken === 'string') {
      return { liff_id_token: sessionOrToken };
    }
    return buildAuth(sessionOrToken);
  }

  function pickStaffUserId_(sessionOrToken) {
    if (sessionOrToken && typeof sessionOrToken === 'object') {
      var a = sessionOrToken.auth || {};
      var p = sessionOrToken.profile || {};
      var fromSess = a.user_id || a.userId || p.userId || p.user_id || sessionOrToken.devUserId || '';
      if (fromSess) return String(fromSess).trim();
    }
    primeHubIdentityFromUrl_();
    if (typeof OperatorContext !== 'undefined') {
      var op = OperatorContext.read();
      if (op && op.userId) return String(op.userId).trim();
    }
    try {
      var q = new URLSearchParams(window.location.search);
      return String(q.get('uid') || q.get('dev_user_id') || q.get('dev_user') || '').trim();
    } catch (eUid) {
      return '';
    }
  }

  /** 選材設計師 API：LIFF／Hub user_id 寫在 auth 與 body 頂層（對齊 project-console） */
  function buildMaterialPostBody_(sessionOrToken, body) {
    var out = Object.assign({}, body || {}, { auth: resolveAuth(sessionOrToken) });
    var auth = out.auth || {};
    if (auth.liff_id_token) {
      out.liff_id_token = auth.liff_id_token;
    }
    var uid = auth.user_id || pickStaffUserId_(sessionOrToken);
    if (uid) {
      out.user_id = uid;
      out.uid = uid;
      if (!out.auth) out.auth = {};
      out.auth.user_id = uid;
    }
    return out;
  }

  return {
    GAS_API: GAS_API,
    PROJECT_CONSOLE_API: PROJECT_CONSOLE_API,
    MIN_PERMISSION: MIN_PERMISSION,
    PAYMENT_REQUEST_MIN_PERMISSION: PAYMENT_REQUEST_MIN_PERMISSION,
    INGEST_MIN_PERMISSION: INGEST_MIN_PERMISSION,
    CUSTOMER_FINANCE_MIN_PERMISSION: CUSTOMER_FINANCE_MIN_PERMISSION,
    SUPERVISOR_MIN_PERMISSION: SUPERVISOR_MIN_PERMISSION,
    VENDOR_PAYMENT_APPROVE_MIN_PERMISSION: VENDOR_PAYMENT_APPROVE_MIN_PERMISSION,
    LEDGER_VIEW_ALL_MIN_PERMISSION: LEDGER_VIEW_ALL_MIN_PERMISSION,
    LEDGER_MIN_VIEW_PERMISSION: LEDGER_MIN_VIEW_PERMISSION,
    LEDGER_VIEW_DENIED_MSG: LEDGER_VIEW_DENIED_MSG,
    PERM_DENIED_MSG: PERM_DENIED_MSG,
    PAYMENT_REQUEST_DENIED_MSG: PAYMENT_REQUEST_DENIED_MSG,
    INGEST_PERM_DENIED_MSG: INGEST_PERM_DENIED_MSG,
    CUSTOMER_FINANCE_DENIED_MSG: CUSTOMER_FINANCE_DENIED_MSG,
    SUPERVISOR_DENIED_MSG: SUPERVISOR_DENIED_MSG,
    VENDOR_PAYMENT_APPROVE_DENIED_MSG: VENDOR_PAYMENT_APPROVE_DENIED_MSG,
    post: post,
    postMaterial: postMaterial,
    buildAuth: buildAuth,
    authMe: function (sessionOrToken) {
      if (typeof sessionOrToken === 'object' && sessionOrToken && isHubStaffSession_(sessionOrToken)) {
        var hubUid = (sessionOrToken.auth && sessionOrToken.auth.user_id)
          || (sessionOrToken.profile && sessionOrToken.profile.userId) || '';
        return post({ action: 'accounting_auth_me', user_id: hubUid, auth: { user_id: hubUid } });
      }
      var token = typeof sessionOrToken === 'string' ? sessionOrToken : (sessionOrToken && sessionOrToken.idToken);
      return post({ action: 'accounting_auth_me', liff_id_token: token });
    },
    crudList: function (sessionOrToken, entity, filter) {
      return post({ action: 'crud_list', entity: entity, auth: resolveAuth(sessionOrToken), filter: filter || {} });
    },
    crudCreate: function (sessionOrToken, entity, payload) {
      return post({ action: 'crud_create', entity: entity, auth: resolveAuth(sessionOrToken), payload: payload })
        .then(function (res) {
          if (res && res.success) invalidateBootstrapAfterCrud_(sessionOrToken, entity, res);
          return res;
        });
    },
    crudUpdate: function (sessionOrToken, entity, id, payload) {
      return post({ action: 'crud_update', entity: entity, id: id, auth: resolveAuth(sessionOrToken), payload: payload })
        .then(function (res) {
          if (res && res.success) invalidateBootstrapAfterCrud_(sessionOrToken, entity, res);
          return res;
        });
    },
    /** 銀行代碼＋分行名稱 → 財金 7 碼對照（廠商名冊存檔前檢查） */
    ctbcLookupBranch: function (sessionOrToken, bankCode, branchName) {
      return post({
        action: 'ctbc_lookup_branch',
        auth: resolveAuth(sessionOrToken),
        bank_code: bankCode || '',
        branch_name: branchName || ''
      });
    },
    vendorPaymentStatus: function (sessionOrToken, filter) {
      return post({ action: 'vendor_payment_status', auth: resolveAuth(sessionOrToken), filter: filter || {} });
    },
    bootstrap: function (sessionOrToken, timeoutMs) {
      return post({ action: 'accounting_bootstrap', auth: resolveAuth(sessionOrToken) }, timeoutMs || 120000);
    },
    /** 失敗寫 Logs Explorer；notify=true 才寄信（失敗不擋畫面） */
    reportError: function (sessionOrToken, payload) {
      payload = payload || {};
      var cachedPolicy = readSessionWrapped_(SESSION_POLICY_KEY, POLICY_TTL_MS);
      if (cachedPolicy && cachedPolicy.errorReportEnabled === false) {
        return Promise.resolve({ success: true, skipped: true });
      }
      var body = {
        action: 'accounting_error_report',
        page: payload.page || '',
        message: payload.message || '',
        report_text: payload.report_text || payload.detail || '',
        url: payload.url || '',
        fail_count: payload.fail_count || 1,
        notify: !!payload.notify
      };
      if (sessionOrToken) {
        body.auth = resolveAuth(sessionOrToken);
        if (body.auth && body.auth.user_id) body.user_id = body.auth.user_id;
      } else if (typeof OperatorContext !== 'undefined') {
        var op = OperatorContext.read();
        if (op && op.userId) body.user_id = op.userId;
      }
      return post(body).catch(function () { return { success: false }; });
    },
    /** 瀏覽器操作紀錄（背景上傳，失敗不影響 UI） */
    clientLog: function (sessionOrToken, payload) {
      if (!sessionOrToken) return Promise.resolve({ success: false });
      return post({
        action: 'accounting_client_log',
        auth: resolveAuth(sessionOrToken),
        page: (payload && payload.page) || '',
        kind: (payload && payload.kind) || 'info',
        summary: (payload && payload.summary) || '',
        detail: (payload && payload.detail) || ''
      }).catch(function () { return { success: false }; });
    },
    vendorEnsureFolder: function (sessionOrToken, vendorId) {
      return post({ action: 'vendor_ensure_folder', auth: resolveAuth(sessionOrToken), vendor_id: vendorId })
        .then(function (res) {
          if (res && res.success) {
            var patchRes = res;
            if (res.folder && !res.data) {
              patchRes = { success: true, data: { vendor_id: vendorId, drive_folder_id: res.folder } };
            }
            invalidateBootstrapAfterCrud_(sessionOrToken, 'vendor', patchRes);
          }
          return res;
        });
    },
    vendorSyncLegacyDrive: function (sessionOrToken, options) {
      options = options || {};
      return post({
        action: 'vendor_sync_legacy_drive',
        auth: resolveAuth(sessionOrToken),
        confirm: !!options.confirm,
        create_missing: options.create_missing !== false,
        include_empty: !!options.include_empty
      }).then(function (res) {
        if (res && res.success && options.confirm) {
          invalidateBootstrapAfterCrud_(sessionOrToken, 'vendor', res);
        }
        return res;
      });
    },
    vendorAliasProfileScan: function (sessionOrToken, options) {
      options = options || {};
      var VENDOR_ALIAS_SCAN_TIMEOUT_MS = 300000;
      var body = {
        action: 'vendor_alias_profile_scan',
        auth: resolveAuth(sessionOrToken),
        confirm: !!options.confirm
      };
      if (options.limit != null) body.limit = options.limit;
      if (options.payment_uid_check && typeof options.payment_uid_check === 'object') {
        body.payment_uid_check = options.payment_uid_check;
      } else {
        body.after_vendor_id = options.after_vendor_id != null ? String(options.after_vendor_id) : '';
      }
      return post(body, VENDOR_ALIAS_SCAN_TIMEOUT_MS).then(function (res) {
        if (res && res.success && options.confirm) {
          invalidateBootstrapAfterCrud_(sessionOrToken, 'vendor', res);
        }
        return res;
      });
    },
    lineContactSearch: function (sessionOrToken, keyword, limit) {
      return post({
        action: 'line_contact_search',
        auth: resolveAuth(sessionOrToken),
        keyword: keyword,
        limit: limit || 20
      });
    },
    lineContactList: function (sessionOrToken, limit) {
      return post({
        action: 'line_contact_search',
        auth: resolveAuth(sessionOrToken),
        fetch_all: true,
        limit: limit || 5000
      });
    },
    cachedLineContactSearch: async function (sessionOrToken, keyword, limit) {
      if (typeof AccountingListCache === 'undefined') {
        return AccountingApi.lineContactSearch(sessionOrToken, keyword, limit);
      }
      var items = await AccountingListCache.searchMasterList(
        sessionOrToken,
        AccountingListCache.MASTER_KEYS.line_contact,
        keyword,
        function () { return AccountingApi.lineContactList(sessionOrToken); },
        { limit: limit || 20, filterFields: ['name', 'line_id', 'project_no'] }
      );
      return { success: true, items: items, source: 'accounting_line_contact', cached: true };
    },
    vendorListFiles: function (sessionOrToken, driveFolderId, limit) {
      return post({
        action: 'vendor_list_files',
        auth: resolveAuth(sessionOrToken),
        drive_folder_id: driveFolderId,
        limit: limit || 30
      });
    },
    vendorUploadPhotos: function (sessionOrToken, vendorId, photos) {
      return post({
        action: 'vendor_upload_photos',
        auth: resolveAuth(sessionOrToken),
        vendor_id: vendorId,
        photos: photos || []
      }).then(function (res) {
        if (res && res.success) invalidateBootstrapAfterCrud_(sessionOrToken, 'vendor', res);
        return res;
      });
    },
    vendorDocSubmit: function (sessionOrToken, payload) {
      return post({
        action: 'vendor_doc_submit',
        auth: resolveAuth(sessionOrToken),
        payload: payload || {}
      });
    },
    vendorDocList: function (sessionOrToken, filter) {
      return post({
        action: 'vendor_doc_list',
        auth: resolveAuth(sessionOrToken),
        filter: filter || {}
      });
    },
    vendorDocOcrAnalyze: function (sessionOrToken, payload, timeoutMs) {
      return post({
        action: 'vendor_doc_ocr_analyze',
        auth: resolveAuth(sessionOrToken),
        payload: payload || {}
      }, timeoutMs || 120000);
    },
    vendorDocDeactivate: function (sessionOrToken, vendorDocId) {
      return post({
        action: 'vendor_doc_deactivate',
        auth: resolveAuth(sessionOrToken),
        vendor_doc_id: vendorDocId
      });
    },
    /** LINE 單據快審清單（≥2） */
    quickReviewList: function (sessionOrToken, filter) {
      return post({
        action: 'quick_review_list',
        auth: resolveAuth(sessionOrToken),
        filter: filter || {}
      }, 45000);
    },
    /** 快審五類分類；請款回傳 payment_url／pending_token */
    quickReviewClassify: function (sessionOrToken, payload) {
      return post({
        action: 'quick_review_classify',
        auth: resolveAuth(sessionOrToken),
        quick_review_id: (payload && payload.quick_review_id) || '',
        category: (payload && payload.category) || '',
        vendor_id: (payload && payload.vendor_id) || '',
        note: (payload && payload.note) || ''
      }, 45000);
    },
    marginListOverview: function (sessionOrToken, opts) {
      opts = opts || {};
      // 後端若仍做殘留分頁名校正，偶發超過預設 60s；列表給 120s（對齊 bootstrap／表單）
      return post({
        action: 'margin_list_overview',
        auth: resolveAuth(sessionOrToken),
        backfill_missing_status: !!opts.backfill_missing_status
      }, 120000);
    },
    marginBackfillOverviewStatus: function (sessionOrToken) {
      return post({
        action: 'margin_backfill_overview_status',
        auth: resolveAuth(sessionOrToken)
      });
    },
    marginListLines: function (sessionOrToken, filter) {
      return post({
        action: 'margin_list_lines',
        auth: resolveAuth(sessionOrToken),
        project_no: (filter && filter.project_no) || '',
        tab_name: (filter && filter.tab_name) || ''
      });
    },
    marginAddLine: function (sessionOrToken, payload) {
      return post({ action: 'margin_add_line', auth: resolveAuth(sessionOrToken), payload: payload || {} });
    },
    marginUpdateLine: function (sessionOrToken, tabName, rowIndex, payload, projectNo) {
      return post({
        action: 'margin_update_line',
        auth: resolveAuth(sessionOrToken),
        tab_name: tabName,
        row_index: rowIndex,
        project_no: projectNo || '',
        payload: payload || {}
      });
    },
    marginDeleteLine: function (sessionOrToken, tabName, rowIndex, projectNo) {
      return post({
        action: 'margin_delete_line',
        auth: resolveAuth(sessionOrToken),
        tab_name: tabName,
        row_index: rowIndex,
        project_no: projectNo || ''
      });
    },
    marginGetDetail: function (sessionOrToken, filter) {
      return post({
        action: 'margin_get_detail',
        auth: resolveAuth(sessionOrToken),
        project_no: (filter && filter.project_no) || '',
        tab_name: (filter && filter.tab_name) || ''
      });
    },
    marginSaveContractAmount: function (sessionOrToken, payload) {
      return post({
        action: 'margin_save_contract_amount',
        auth: resolveAuth(sessionOrToken),
        project_no: payload.project_no,
        tab_name: payload.tab_name || '',
        contract_amount: payload.contract_amount,
        use_quotation: payload.use_quotation,
        refresh_auto: payload.refresh_auto
      });
    },
    marginSaveDuration: function (sessionOrToken, payload) {
      return post({
        action: 'margin_save_duration',
        auth: resolveAuth(sessionOrToken),
        project_no: payload.project_no,
        tab_name: payload.tab_name || '',
        duration_start: payload.duration_start,
        duration_end: payload.duration_end
      });
    },
    marginRecalcBaseCost: function (sessionOrToken, payload) {
      return post({
        action: 'margin_recalc_base_cost',
        auth: resolveAuth(sessionOrToken),
        project_no: payload.project_no,
        tab_name: payload.tab_name || ''
      });
    },
    marginSaveBonusAllocations: function (sessionOrToken, payload) {
      return post({
        action: 'margin_save_bonus_allocations',
        auth: resolveAuth(sessionOrToken),
        project_no: payload.project_no,
        bonus_allocations: payload.bonus_allocations || []
      });
    },
    marginApplyBonus: function (sessionOrToken, payload) {
      return post({
        action: 'margin_apply_bonus',
        auth: resolveAuth(sessionOrToken),
        project_no: payload.project_no,
        suggested_amount: payload.suggested_amount,
        note: payload.note || ''
      });
    },
    marginSaveLaborWages: function (sessionOrToken, payload) {
      return post({
        action: 'margin_save_labor_wages',
        auth: resolveAuth(sessionOrToken),
        project_no: payload.project_no,
        labor_wages: payload.labor_wages || {}
      });
    },
    marginRecalcLaborWages: function (sessionOrToken, payload) {
      return post({
        action: 'margin_recalc_labor_wages',
        auth: resolveAuth(sessionOrToken),
        project_no: payload.project_no,
        tab_name: payload.tab_name || ''
      });
    },
    marginSaveVendors: function (sessionOrToken, payload) {
      var body = {
        action: 'margin_save_vendors',
        auth: resolveAuth(sessionOrToken),
        project_no: payload.project_no,
        tab_name: payload.tab_name || ''
      };
      if (payload.vendor_slots && typeof payload.vendor_slots === 'object') {
        body.vendor_slots = payload.vendor_slots;
        if (payload.vendor_slots_manual != null) {
          body.vendor_slots_manual = payload.vendor_slots_manual;
        }
      } else {
        body.selected_vendors = payload.selected_vendors || [];
      }
      return post(body);
    },
    marginSaveHasFurnitureOrder: function (sessionOrToken, payload) {
      return post({
        action: 'margin_save_has_furniture_order',
        auth: resolveAuth(sessionOrToken),
        project_no: payload.project_no,
        tab_name: payload.tab_name || '',
        has_furniture_order: !!payload.has_furniture_order
      });
    },
    loadPolicy: async function (opts) {
      opts = opts || {};
      var cached = !opts.force ? readSessionWrapped_(SESSION_POLICY_KEY, POLICY_TTL_MS) : null;
      if (cached && !opts.background) {
        post({ action: 'accounting_policy' }).then(function (data) {
          var policy = (data && data.policy) || {};
          writeSessionWrapped_(SESSION_POLICY_KEY, policy, POLICY_TTL_MS);
        }).catch(function () {});
        return cached;
      }
      var data = await post({ action: 'accounting_policy' });
      var policy = (data && data.policy) || {};
      writeSessionWrapped_(SESSION_POLICY_KEY, policy, POLICY_TTL_MS);
      return policy;
    },
    tryCachedSession: function (opts) {
      opts = opts || {};
      var minPerm = opts.minPermission != null ? opts.minPermission : MIN_PERMISSION;
      var hubOp = readHubOperator_();
      if (hubOp) {
        var authUid = readSessionWrapped_(SESSION_AUTH_PREFIX + 'uid:' + hubOp.userId, AUTH_TTL_MS);
        var auth = authUid || {
          user_id: hubOp.userId,
          display_name: hubOp.displayName || hubOp.userName || '',
          permission: hubOp.permission || 0
        };
        if ((auth.permission || 0) < minPerm) return null;
        return buildHubSession_(auth);
      }
      var token = '';
      try { token = sessionStorage.getItem(SESSION_TOKEN_KEY) || ''; } catch (eTok) {}
      if (!token || !isLiffIdTokenFresh_(token)) {
        if (token) clearStoredLiffToken_();
        return null;
      }
      var authHub = readSessionWrapped_(SESSION_AUTH_PREFIX + 'liff:' + simpleHash_(token), AUTH_TTL_MS);
      if (!authHub || (authHub.permission || 0) < minPerm) return null;
      return {
        devBypass: false,
        profile: { userId: authHub.user_id, displayName: authHub.display_name },
        idToken: token,
        auth: authHub
      };
    },
    /** 從主控台進來：先用網址／本分頁身分顯示畫面，背景再向後端核對員工表 */
    tryProvisionalSession: function (opts) {
      opts = opts || {};
      if (typeof OperatorContext === 'undefined') return null;
      var op = null;
      try {
        op = typeof OperatorContext.readPreferUrl === 'function'
          ? OperatorContext.readPreferUrl()
          : OperatorContext.mergeFromUrl();
      } catch (eOp) {
        try { op = OperatorContext.read(); } catch (eRead) { op = null; }
      }
      if (!op || !op.userId) return null;
      var minPerm = opts.minPermission != null ? opts.minPermission : 0;
      if ((op.permission || 0) < minPerm) return null;
      var hubOp = readHubOperator_();
      var cachedUid = readSessionWrapped_(SESSION_AUTH_PREFIX + 'uid:' + op.userId, AUTH_TTL_MS);
      if (hubOp) {
        return Object.assign(buildHubSession_(cachedUid || {
          user_id: op.userId,
          display_name: op.displayName || op.userName || '',
          permission: op.permission || 0
        }), { provisional: true });
      }
      if (cachedUid && (cachedUid.permission || 0) >= minPerm) {
        return {
          fromHub: false,
          provisional: true,
          profile: { userId: cachedUid.user_id, displayName: cachedUid.display_name },
          idToken: '',
          auth: cachedUid
        };
      }
      return null;
    },
    cacheSession: function (session) {
      notifyUiOperator_(session);
    },
    formContext: function (sessionOrToken) {
      return post({ action: 'accounting_form_context', auth: resolveAuth(sessionOrToken) });
    },
    initSupervisorSession: async function (opts) {
      var session = await initStaffSessionCore_(opts);
      if (!session) return null;
      if ((session.auth.permission || 0) < SUPERVISOR_MIN_PERMISSION) {
        throw new Error(SUPERVISOR_DENIED_MSG);
      }
      notifyUiOperator_(session);
      return session;
    },
    initVendorPaymentApproveSession: async function (opts) {
      var session = await initStaffSessionCore_(opts);
      if (!session) return null;
      if ((session.auth.permission || 0) < VENDOR_PAYMENT_APPROVE_MIN_PERMISSION) {
        throw new Error(VENDOR_PAYMENT_APPROVE_DENIED_MSG);
      }
      notifyUiOperator_(session);
      return session;
    },
    vendorPaymentList: function (sessionOrToken, status) {
      return post({
        action: 'vendor_payment_list',
        auth: resolveAuth(sessionOrToken),
        status: status || 'pending_review'
      });
    },
    vendorPaymentApprove: function (sessionOrToken, paymentRequestId, patch) {
      var body = {
        action: 'vendor_payment_approve',
        auth: resolveAuth(sessionOrToken),
        payment_request_id: paymentRequestId,
        project_no: patch && patch.project_no,
        amount: patch && patch.amount,
        item_desc: patch && patch.item_desc
      };
      if (patch && patch.allocations && patch.allocations.length) {
        body.allocations = patch.allocations;
      }
      if (patch && patch.note != null) body.note = patch.note;
      // 核准同時改廠商：後端會從名冊帶入名稱／匯款帳號寫回該筆
      if (patch && patch.vendor_id) body.vendor_id = patch.vendor_id;
      if (patch && patch.vendor_name) body.vendor_name = patch.vendor_name;
      if (patch && patch.ai_override_reason != null && String(patch.ai_override_reason).trim()) {
        body.ai_override_reason = String(patch.ai_override_reason).trim();
      }
      if (patch && patch.force_duplicate) body.force_duplicate = true;
      return post(body, 120000);
    },
    vendorPaymentReject: function (sessionOrToken, paymentRequestId, reason, extra) {
      var body = {
        action: 'vendor_payment_reject',
        auth: resolveAuth(sessionOrToken),
        payment_request_id: paymentRequestId,
        reject_reason: reason || ''
      };
      if (extra && extra.ai_override_reason != null && String(extra.ai_override_reason).trim()) {
        body.ai_override_reason = String(extra.ai_override_reason).trim();
      }
      return post(body);
    },
    vendorPaymentCreate: function (sessionOrToken, payload) {
      return post({
        action: 'vendor_payment_create',
        auth: resolveAuth(sessionOrToken),
        vendor_id: payload.vendor_id,
        employee_user_id: payload.employee_user_id,
        vendor_name: payload.vendor_name,
        amount: payload.amount,
        project_no: payload.project_no,
        item_desc: payload.item_desc,
        txn_date: payload.txn_date,
        note: payload.note,
        bank_code: payload.bank_code,
        account_no: payload.account_no,
        account_name: payload.account_name,
        doc_type: payload.doc_type
      });
    },
    paymentRequestContext: function (sessionOrToken) {
      return post({
        action: 'payment_request_context',
        auth: resolveAuth(sessionOrToken)
      });
    },
    staffPaymentSubmit: function (sessionOrToken, payload) {
      return post({
        action: 'staff_payment_submit',
        auth: resolveAuth(sessionOrToken),
        vendor_id: payload.vendor_id,
        employee_user_id: payload.employee_user_id,
        vendor_name: payload.vendor_name,
        amount: payload.amount,
        project_no: payload.project_no,
        item_desc: payload.item_desc,
        txn_date: payload.txn_date,
        note: payload.note,
        bank_code: payload.bank_code,
        account_no: payload.account_no,
        account_name: payload.account_name,
        doc_type: payload.doc_type,
        drive_urls: payload.drive_urls
      });
    },
    paymentRequestComposeSubmit: function (sessionOrToken, payload) {
      return post({
        action: 'payment_request_compose_submit',
        auth: resolveAuth(sessionOrToken),
        vendor_id: payload.vendor_id,
        employee_user_id: payload.employee_user_id,
        vendor_name: payload.vendor_name,
        doc_type: payload.doc_type,
        order_no: payload.order_no,
        note: payload.note,
        bank_code: payload.bank_code,
        account_no: payload.account_no,
        account_name: payload.account_name,
        allocations: payload.allocations || [],
        photos: payload.photos || [],
        from_line: payload.from_line
      });
    },
    paymentRequestComposeDraft: function (sessionOrToken, draftToken) {
      return post({
        action: 'payment_request_compose_draft',
        auth: resolveAuth(sessionOrToken),
        draft_token: draftToken
      });
    },
    paymentRequestOcrAnalyze: function (sessionOrToken, payload, timeoutMs) {
      // 預設 180s 與請款頁 Abort 對齊；傳 0 可關閉（不建議）
      var ocrMs = timeoutMs === undefined ? 180000 : timeoutMs;
      return post({
        action: 'payment_request_ocr_analyze',
        auth: resolveAuth(sessionOrToken),
        draft_id: payload.draft_id,
        photo_ids: payload.photo_ids || [],
        photos: payload.photos || [],
        vendor_id: payload.vendor_id || '',
        project_no: payload.project_no || '',
        force_vendor_hint: !!payload.force_vendor_hint,
        ocr_stage: payload.ocr_stage || '',
        prefer_vendor_hint: payload.prefer_vendor_hint || ''
      }, ocrMs);
    },
    vendorPaymentOcrCommonHintGet: function (sessionOrToken) {
      return post({
        action: 'vendor_payment_ocr_common_hint_get',
        auth: resolveAuth(sessionOrToken)
      });
    },
    vendorPaymentOcrCommonHintSet: function (sessionOrToken, commonHint) {
      return post({
        action: 'vendor_payment_ocr_common_hint_set',
        auth: resolveAuth(sessionOrToken),
        common_hint: commonHint == null ? '' : String(commonHint)
      });
    },
    paymentRequestSubmit: function (sessionOrToken, payload) {
      var body = {
        action: 'payment_request_submit',
        auth: resolveAuth(sessionOrToken),
        submit_mode: payload.submit_mode || 'review',
        draft_id: payload.draft_id,
        vendor_id: payload.vendor_id,
        employee_user_id: payload.employee_user_id,
        vendor_name: payload.vendor_name,
        doc_type: payload.doc_type,
        order_no: payload.order_no,
        txn_date: payload.txn_date,
        doc_date: payload.doc_date || payload.txn_date,
        note: payload.note,
        bank_code: payload.bank_code,
        account_no: payload.account_no,
        account_name: payload.account_name,
        allocations: payload.allocations || [],
        photos: payload.photos || [],
        from_line: payload.from_line,
        quick_review_id: payload.quick_review_id || ''
      };
      if (payload && payload.force_duplicate) body.force_duplicate = true;
      return post(body, 180000);
    },
    vendorPaymentUpdate: function (sessionOrToken, paymentRequestId, patch) {
      patch = patch || {};
      var body = {
        action: 'vendor_payment_update',
        auth: resolveAuth(sessionOrToken),
        payment_request_id: paymentRequestId,
        amount: patch.amount,
        project_no: patch.project_no,
        item_desc: patch.item_desc,
        txn_date: patch.txn_date,
        doc_date: patch.doc_date != null ? patch.doc_date : patch.txn_date,
        note: patch.note,
        bank_code: patch.bank_code,
        branch_name: patch.branch_name,
        account_no: patch.account_no,
        account_name: patch.account_name,
        doc_type: patch.doc_type,
        remit_fee_apply: patch.remit_fee_apply
      };
      // 請款審核 ≥3：改廠商／分攤／備註（不核准；不當錯誤記帳標示入口）
      if (patch.vendor_id) body.vendor_id = patch.vendor_id;
      if (patch.vendor_name) body.vendor_name = patch.vendor_name;
      if (patch.allocations && patch.allocations.length) {
        body.allocations = patch.allocations;
      }
      return post(body);
    },
    vendorPaymentExportCtbc: function (sessionOrToken, paymentRequestIds, options) {
      options = options || {};
      var body = {
        action: 'vendor_payment_export_ctbc',
        auth: resolveAuth(sessionOrToken),
        payment_request_ids: paymentRequestIds || []
      };
      if (options.remit_fee_by_id) body.remit_fee_by_id = options.remit_fee_by_id;
      if (options.remit_fee_apply != null) body.remit_fee_apply = options.remit_fee_apply;
      return post(body);
    },
    vendorPaymentDelete: function (sessionOrToken, paymentRequestId) {
      return post({
        action: 'vendor_payment_delete',
        auth: resolveAuth(sessionOrToken),
        payment_request_id: paymentRequestId
      });
    },
    vendorPaymentMarkPaid: function (sessionOrToken, paymentRequestIds, options) {
      options = options || {};
      var body = {
        action: 'vendor_payment_mark_paid',
        auth: resolveAuth(sessionOrToken),
        payment_request_ids: paymentRequestIds || [],
        mark_all: options.mark_all === true,
        line_push: options.line_push !== false,
        notify_by_id: options.notify_by_id || undefined,
        repair_missing_ledger: options.repair_missing_ledger === true
      };
      if (options.remit_date) body.remit_date = options.remit_date;
      if (options.payment_date) body.payment_date = options.payment_date;
      if (options.notify_at) body.notify_at = options.notify_at;
      if (options.remit_fee_by_id) body.remit_fee_by_id = options.remit_fee_by_id;
      return post(body, 180000);
    },
    /** 標記已匯後置（毛利／附件）；成功後背景呼叫即可 */
    vendorPaymentFlushDeferred: function (sessionOrToken, deferredToken) {
      return post({
        action: 'vendor_payment_flush_deferred',
        auth: resolveAuth(sessionOrToken),
        deferred_token: deferredToken || ''
      }, 120000);
    },
    /** 歷史記帳紀錄查詢（權限 ≥1 本人；≥3 可選全部；日期窗＝記帳時間／送出時間，不是交易日）
     * LEDGER-PERM-2：permission < LEDGER_VIEW_ALL_MIN_PERMISSION(3) 一律 mine_only；≥3 可選全部、可選本人。
     * 預設近 30 天；逾時靠後端分塊／軟截止＋本呼叫 90s Abort。
     * record_kind：all｜ledger｜payment_request。 */
    accountingLedgerRecent: function (sessionOrToken, opts) {
      opts = opts || {};
      var authPerm = 0;
      if (sessionOrToken && sessionOrToken.auth) {
        authPerm = Number(sessionOrToken.auth.permission || 0);
      }
      var mineOnly = authPerm < LEDGER_VIEW_ALL_MIN_PERMISSION
        ? true
        : (opts.mine_only === undefined ? false : !!opts.mine_only);
      var body = {
        action: 'accounting_ledger_recent',
        limit: opts.limit != null ? opts.limit : 40,
        mine_only: mineOnly
      };
      // 不預設傳 months：分頁依交易日；掃月數由後端依記帳時間窗決定（避免日曆跨月誤縮）
      if (opts.months != null) body.months = opts.months;
      if (opts.date_from) body.date_from = opts.date_from;
      if (opts.date_to) body.date_to = opts.date_to;
      if (opts.type) body.type = opts.type;
      if (opts.keyword) body.keyword = opts.keyword;
      if (opts.amount !== undefined && opts.amount !== null && opts.amount !== '') {
        // 一律送整數：對齊後端／列表顯示金額（含稅請款主檔 amount；收支收入／支出欄）
        var amtBody = opts.amount;
        if (typeof amtBody === 'string') {
          var cleaned = String(amtBody).trim().replace(/[,，\s]/g, '')
            .replace(/^(NT\$|nt\$|NT|nt|\$|＄|￥)/, '').replace(/元$/, '');
          var parsedAmt = parseInt(cleaned, 10);
          if (!isNaN(parsedAmt)) amtBody = parsedAmt;
        } else if (typeof amtBody === 'number' && isFinite(amtBody)) {
          amtBody = Math.round(amtBody);
        }
        body.amount = amtBody;
      }
      if (opts.record_kind) body.record_kind = opts.record_kind;
      if (opts.status_scope) body.status_scope = opts.status_scope;
      if (opts.include_allocations != null) body.include_allocations = !!opts.include_allocations;
      if (sessionOrToken && typeof resolveAuth === 'function') {
        try {
          var auth = resolveAuth(sessionOrToken);
          if (auth) body.auth = auth;
          if (sessionOrToken.idToken) body.liff_id_token = sessionOrToken.idToken;
          if (sessionOrToken.auth && sessionOrToken.auth.user_id) {
            body.user_id = sessionOrToken.auth.user_id;
            body.auth = body.auth || { user_id: sessionOrToken.auth.user_id };
          }
          var dn = (sessionOrToken.auth && sessionOrToken.auth.display_name)
            || (sessionOrToken.profile && sessionOrToken.profile.displayName)
            || '';
          if (dn) {
            body.display_name = dn;
            if (body.auth) body.auth.display_name = body.auth.display_name || dn;
          }
        } catch (eAuth) {}
      }
      // 後端：請款主檔先讀＋收支掃表共用 ~28s 預算（軟截止~18s、每頁≤2塊）；勿再加長 timeout。
      // 前端維持 90s Abort；歷史查詢不重試 GAS HTML 404（見 postToUrl_）。
      return post(body, 90000);
    },
    /** 歷史記帳單筆詳情（權限 ≥1 本人；≥3 他人；sheet+row 或 ingest_id；預設略過附件索引） */
    accountingLedgerDetail: function (sessionOrToken, opts) {
      opts = opts || {};
      var body = {
        action: 'accounting_ledger_detail'
      };
      if (opts.sheet) body.sheet = opts.sheet;
      if (opts.row != null && opts.row !== '') body.row = opts.row;
      if (opts.ingest_id) body.ingest_id = opts.ingest_id;
      // 預設 lean：點列先用列表＋精簡詳情；圖片集另載
      if (opts.include_attachments) body.include_attachments = true;
      else if (opts.skip_attachments === false) body.skip_attachments = false;
      else body.skip_attachments = true;
      if (sessionOrToken && typeof resolveAuth === 'function') {
        try {
          var auth = resolveAuth(sessionOrToken);
          if (auth) body.auth = auth;
          if (sessionOrToken.idToken) body.liff_id_token = sessionOrToken.idToken;
          if (sessionOrToken.auth && sessionOrToken.auth.user_id) {
            body.user_id = sessionOrToken.auth.user_id;
            body.auth = body.auth || { user_id: sessionOrToken.auth.user_id };
          }
        } catch (eAuth) {}
      }
      return post(body, opts.timeoutMs != null ? opts.timeoutMs : LEDGER_DETAIL_TIMEOUT_MS);
    },
    /**
     * 修改已送出記帳（權限 >4）
     * 可改 amount／party_name／item_desc／note／txn_date／payment_method／project_no／store；photos 追加
     * 保留 recorded_at；回傳 edited_at
     */
    accountingLedgerUpdate: function (sessionOrToken, opts) {
      opts = opts || {};
      var body = {
        action: 'accounting_ledger_update'
      };
      if (opts.sheet) body.sheet = opts.sheet;
      if (opts.row != null && opts.row !== '') body.row = opts.row;
      if (opts.ingest_id) body.ingest_id = opts.ingest_id;
      var fields = opts.fields || {};
      ['amount', 'party_name', 'item_desc', 'category', 'note', 'txn_date',
        'payment_method', 'project_no', 'store', 'vendor_id'].forEach(function (k) {
        if (opts[k] != null && fields[k] == null) fields[k] = opts[k];
      });
      body.fields = fields;
      if (opts.photos && opts.photos.length) body.photos = opts.photos;
      if (sessionOrToken && typeof resolveAuth === 'function') {
        try {
          var auth = resolveAuth(sessionOrToken);
          if (auth) body.auth = auth;
          if (sessionOrToken.idToken) body.liff_id_token = sessionOrToken.idToken;
          if (sessionOrToken.auth && sessionOrToken.auth.user_id) {
            body.user_id = sessionOrToken.auth.user_id;
            body.auth = body.auth || { user_id: sessionOrToken.auth.user_id };
          }
          var dn = (sessionOrToken.auth && sessionOrToken.auth.display_name)
            || (sessionOrToken.profile && sessionOrToken.profile.displayName)
            || '';
          if (dn) {
            body.display_name = dn;
            if (body.auth) body.auth.display_name = body.auth.display_name || dn;
          }
        } catch (eAuth) {}
      }
      return post(body, opts.timeoutMs != null ? opts.timeoutMs : 60000);
    },
    /** 標註錯誤記帳／請款（權限 ≥3；必填 reason；請款只傳 payment_request_id，勿帶空 sheet/row） */
    accountingLedgerFlag: function (sessionOrToken, opts) {
      opts = opts || {};
      var body = { action: 'accounting_ledger_flag' };
      var paymentRequestId = String(opts.payment_request_id || '').trim();
      var kind = String(opts.record_kind || '').trim().toLowerCase();
      var isPayment = !!paymentRequestId || kind === 'payment_request' || kind === 'payment';
      if (isPayment) {
        body.record_kind = 'payment_request';
        if (paymentRequestId) body.payment_request_id = paymentRequestId;
      } else {
        if (opts.sheet) body.sheet = opts.sheet;
        var rowNum = opts.row != null && opts.row !== '' ? Number(opts.row) : 0;
        if (rowNum > 0) body.row = rowNum;
        if (opts.ingest_id) body.ingest_id = opts.ingest_id;
        if (opts.record_kind) body.record_kind = opts.record_kind;
      }
      var reason = String(opts.reason || opts.error_reason || opts.flag_reason || '').trim();
      if (reason) {
        body.reason = reason;
        body.error_reason = reason;
      }
      if (sessionOrToken && typeof resolveAuth === 'function') {
        try {
          var auth = resolveAuth(sessionOrToken);
          if (auth) body.auth = auth;
          if (sessionOrToken.idToken) body.liff_id_token = sessionOrToken.idToken;
          if (sessionOrToken.auth && sessionOrToken.auth.user_id) {
            body.user_id = sessionOrToken.auth.user_id;
            body.auth = body.auth || { user_id: sessionOrToken.auth.user_id };
          }
          var dn = (sessionOrToken.auth && sessionOrToken.auth.display_name)
            || (sessionOrToken.profile && sessionOrToken.profile.displayName)
            || '';
          if (dn) {
            body.display_name = dn;
            if (body.auth) body.auth.display_name = body.auth.display_name || dn;
          }
        } catch (eAuth) {}
      }
      return post(body, opts.timeoutMs != null ? opts.timeoutMs : 30000);
    },
    /** 作廢收支登錄列（本人或權限 ≥5；可選 void_reason）— LEDGER-PERM-2／#218 */
    accountingLedgerVoid: function (sessionOrToken, opts) {
      opts = opts || {};
      var body = { action: 'accounting_ledger_void' };
      if (opts.sheet) body.sheet = opts.sheet;
      if (opts.row != null && opts.row !== '') body.row = opts.row;
      if (opts.ingest_id) body.ingest_id = opts.ingest_id;
      var reason = String(opts.void_reason || opts.reason || '').trim();
      if (reason) {
        body.void_reason = reason;
        body.reason = reason;
      }
      if (sessionOrToken && typeof resolveAuth === 'function') {
        try {
          var auth = resolveAuth(sessionOrToken);
          if (auth) body.auth = auth;
          if (sessionOrToken.idToken) body.liff_id_token = sessionOrToken.idToken;
          if (sessionOrToken.auth && sessionOrToken.auth.user_id) {
            body.user_id = sessionOrToken.auth.user_id;
            body.auth = body.auth || { user_id: sessionOrToken.auth.user_id };
          }
        } catch (eAuth) {}
      }
      return post(body, opts.timeoutMs != null ? opts.timeoutMs : 30000);
    },
    /** 疑重待審：權限 ≥5 清除標記 — LEDGER_PERM_API */
    accountingLedgerDupReviewClear: function (sessionOrToken, opts) {
      opts = opts || {};
      var body = { action: 'accounting_ledger_dup_review_clear' };
      if (opts.sheet) body.sheet = opts.sheet;
      if (opts.row != null && opts.row !== '') body.row = opts.row;
      if (opts.ingest_id) body.ingest_id = opts.ingest_id;
      if (sessionOrToken && typeof resolveAuth === 'function') {
        try {
          var auth = resolveAuth(sessionOrToken);
          if (auth) body.auth = auth;
          if (sessionOrToken.idToken) body.liff_id_token = sessionOrToken.idToken;
          if (sessionOrToken.auth && sessionOrToken.auth.user_id) {
            body.user_id = sessionOrToken.auth.user_id;
            body.auth = body.auth || { user_id: sessionOrToken.auth.user_id };
          }
        } catch (eAuth) {}
      }
      return post(body, opts.timeoutMs != null ? opts.timeoutMs : 30000);
    },
    /** @deprecated 改用 accountingLedgerVoid；保留相容舊版後端 */
    accountingLedgerDeleteFlagged: function (sessionOrToken, opts) {
      opts = opts || {};
      var body = { action: 'accounting_ledger_delete_flagged' };
      if (opts.sheet) body.sheet = opts.sheet;
      if (opts.row != null && opts.row !== '') body.row = opts.row;
      if (opts.ingest_id) body.ingest_id = opts.ingest_id;
      if (sessionOrToken && typeof resolveAuth === 'function') {
        try {
          var auth = resolveAuth(sessionOrToken);
          if (auth) body.auth = auth;
          if (sessionOrToken.idToken) body.liff_id_token = sessionOrToken.idToken;
          if (sessionOrToken.auth && sessionOrToken.auth.user_id) {
            body.user_id = sessionOrToken.auth.user_id;
            body.auth = body.auth || { user_id: sessionOrToken.auth.user_id };
          }
          var dn = (sessionOrToken.auth && sessionOrToken.auth.display_name)
            || (sessionOrToken.profile && sessionOrToken.profile.displayName)
            || '';
          if (dn) {
            body.display_name = dn;
            if (body.auth) body.auth.display_name = body.auth.display_name || dn;
          }
        } catch (eAuth) {}
      }
      return post(body, opts.timeoutMs != null ? opts.timeoutMs : 30000);
    },
    /** 收支登錄表單後置（毛利／附件）；主列已成功後背景呼叫即可 */
    accountingFormFlushDeferred: function (sessionOrToken, deferredToken) {
      var body = {
        action: 'accounting_form_flush_deferred',
        deferred_token: deferredToken || ''
      };
      if (sessionOrToken && typeof resolveAuth === 'function') {
        try {
          var auth = resolveAuth(sessionOrToken);
          if (auth) body.auth = auth;
          if (sessionOrToken.idToken) body.liff_id_token = sessionOrToken.idToken;
          if (sessionOrToken.auth && sessionOrToken.auth.user_id) {
            body.user_id = sessionOrToken.auth.user_id;
            body.auth = body.auth || { user_id: sessionOrToken.auth.user_id };
          }
        } catch (eAuth) {}
      }
      return post(body, 120000);
    },
    /** 匯款標記頁：只新增廠商別名或綁定這支 LINE */
    vendorAliasAdd: function (sessionOrToken, payload) {
      payload = payload || {};
      return post({
        action: 'vendor_alias_add',
        auth: resolveAuth(sessionOrToken),
        vendor_id: payload.vendor_id || '',
        alias: payload.alias || '',
        display_name: payload.display_name || '',
        line_id: payload.line_id || '',
        line_channel: payload.line_channel || '',
        payment_request_id: payload.payment_request_id || payload.request_id || ''
      }, 120000);
    },
    /** 只重送一筆已匯款通知（10 分鐘冷卻） */
    vendorRemitNotifyResend: function (sessionOrToken, requestId) {
      return post({
        action: 'vendor_remit_notify_resend',
        auth: resolveAuth(sessionOrToken),
        request_id: requestId || ''
      }, 120000);
    },
    /** 已匯款補通知：只重送匯款 LINE，不改入帳 */
    vendorPaymentResendNotify: function (sessionOrToken, paymentRequestIds) {
      return post({
        action: 'vendor_payment_resend_notify',
        auth: resolveAuth(sessionOrToken),
        payment_request_ids: paymentRequestIds || []
      }, 120000);
    },
    /** 已匯款但缺收支列 → 補寫（不推播） */
    vendorPaymentRepairLedger: function (sessionOrToken, opts) {
      opts = opts || {};
      return post({
        action: 'vendor_payment_repair_ledger',
        auth: resolveAuth(sessionOrToken),
        payment_request_ids: opts.payment_request_ids || opts.ids || [],
        ingest_ids: opts.ingest_ids || []
      });
    },
    ledgerReviewBundle: function (sessionOrToken, filter) {
      return post({
        action: 'ledger_review_bundle',
        auth: resolveAuth(sessionOrToken),
        filter: filter || {}
      });
    },
    cleanupTestData: function (sessionOrToken, confirm) {
      return post({
        action: 'accounting_cleanup_test',
        auth: resolveAuth(sessionOrToken),
        confirm: !!confirm
      });
    },
    initLiff: async function (opts) {
      opts = opts || {};
      if (isInHubIframe_()) {
        var hubOpInline = readHubOperator_();
        if (hubOpInline) {
          try {
            var authInline = await post({
              action: 'accounting_auth_me',
              user_id: hubOpInline.userId,
              auth: { user_id: hubOpInline.userId }
            });
            if (!authInline.success) throw new Error(authInline.message || '驗證失敗');
            return buildHubSession_(authInline);
          } catch (eInline) {
            var fb = buildHubAuthFromOperator_(hubOpInline);
            if (fb) {
              var sessInline = buildHubSession_(fb);
              sessInline.provisional = true;
              sessInline.authDegraded = true;
              return sessInline;
            }
            throw eInline;
          }
        }
        throw new Error(HUB_RELOGIN_MSG);
      }
      var policy = await AccountingApi.loadPolicy();
      var liffId = resolveLiffIdForInit_(opts, policy);
      if (!liffId) throw new Error('LIFF 尚未設定');
      if (typeof liff === 'undefined') throw new Error('請用 LINE 開啟');
      await liff.init({ liffId: liffId });
      if (!liff.isLoggedIn()) {
        liff.login({ redirectUri: window.location.href });
        return null;
      }
      var profile = await liff.getProfile();
      var idToken = liff.getIDToken();
      var auth = await AccountingApi.authMe(idToken);
      if (!auth.success) throw new Error(auth.message || '驗證失敗');
      return { devBypass: false, profile: profile, idToken: idToken, auth: auth };
    },
    /** 從主控台進來用本分頁身分；直接開網址才走 LINE。門檻預設 ≥4（財務頁）；選單／日常頁請傳 minPermission */
    initSession: async function (opts) {
      opts = opts || {};
      var session = await initStaffSessionCore_(opts);
      if (!session) return null;
      var minPerm = opts.minPermission != null ? opts.minPermission : MIN_PERMISSION;
      if ((session.auth.permission || 0) < minPerm) {
        var denied = opts.deniedMsg;
        if (!denied) {
          if (minPerm >= MIN_PERMISSION) denied = PERM_DENIED_MSG;
          else if (minPerm >= SUPERVISOR_MIN_PERMISSION) denied = SUPERVISOR_DENIED_MSG;
          else if (minPerm >= INGEST_MIN_PERMISSION) denied = INGEST_PERM_DENIED_MSG;
          else denied = '權限不足（需權限 ≥ ' + minPerm + '）';
        }
        throw new Error(denied);
      }
      notifyUiOperator_(session);
      return session;
    },
    /** 收支登錄：權限 ≥ 2 */
    initIngestSession: async function (opts) {
      var session = await initStaffSessionCore_(opts);
      if (!session) return null;
      if ((session.auth.permission || 0) < INGEST_MIN_PERMISSION) {
        throw new Error(INGEST_PERM_DENIED_MSG);
      }
      notifyUiOperator_(session);
      return session;
    },
    /** 待付款申請／款項進度：在職員工或已登記廠商（登入即可） */
    initPaymentRequestSession: async function (opts) {
      opts = opts || {};
      var hubOpPr = readHubOperator_();
      var session;
      if (hubOpPr) {
        var fbPr = buildHubAuthFromOperator_(hubOpPr);
        // 主控台已帶 uid／permission：預設先暫用進門（與 AccountingBoot 一致），
        // 避免 payment_request 冷路徑乾等 auth_me 20s；背景核對請傳 forceAuth:true
        if (fbPr && !opts.forceAuth) {
          session = buildHubSession_(fbPr);
          session.provisional = true;
        } else {
          try {
            var authPr = await post({
              action: 'payment_request_auth_me',
              user_id: hubOpPr.userId,
              auth: { user_id: hubOpPr.userId }
            });
            if (!authPr.success) throw new Error(authPr.message || '驗證失敗');
            session = buildHubSession_(authPr);
          } catch (ePr) {
            if (!fbPr) throw ePr;
            session = buildHubSession_(fbPr);
            session.provisional = true;
            session.authDegraded = true;
            session.authDegradedMessage = (ePr && ePr.message) || String(ePr || '');
          }
        }
      } else {
        // 主控台 iframe 卻沒帶 uid：不可退成測試身分（稽核對不到人）
        if (isInHubIframe_() || (typeof AccountingNav !== 'undefined' && AccountingNav.isEmbed && AccountingNav.isEmbed())) {
          throw new Error(HUB_RELOGIN_MSG);
        }
        session = await AccountingApi.initLiff(opts);
        if (!session) return null;
        var authBody = isHubStaffSession_(session)
          ? { action: 'payment_request_auth_me', user_id: session.auth.user_id, auth: { user_id: session.auth.user_id } }
          : { action: 'payment_request_auth_me', liff_id_token: session.idToken };
        var authRes = await post(authBody);
        if (!authRes.success) throw new Error(authRes.message || '驗證失敗');
        session.auth = authRes;
      }
      if (!session) return null;
      if (String(session.auth.status || '') === '廠商') {
        notifyUiOperator_(session);
        return session;
      }
      if ((session.auth.permission || 0) < PAYMENT_REQUEST_MIN_PERMISSION) {
        throw new Error(PAYMENT_REQUEST_DENIED_MSG);
      }
      notifyUiOperator_(session);
      return session;
    },
    /** 廠商自填頁：LIFF 登入，不需員工權限 */
    initVendorSession: async function (opts) {
      opts = opts || {};
      var policy = await AccountingApi.loadPolicy();
      var liffId = opts.liffId || policy.liffId || '';
      if (!liffId) throw new Error('LIFF 尚未設定');
      if (typeof liff === 'undefined') throw new Error('請用 LINE 開啟此頁面');
      await liff.init({ liffId: liffId });
      if (!liff.isLoggedIn()) {
        liff.login({ redirectUri: window.location.href });
        return null;
      }
      var profile = await liff.getProfile();
      var idToken = liff.getIDToken();
      var authRes = await post({ action: 'vendor_register_auth_me', liff_id_token: idToken });
      if (!authRes.success) throw new Error(authRes.message || '驗證失敗');
      var ctx = null;
      try { ctx = liff.getContext(); } catch (eCtx) {}
      return {
        devBypass: false,
        profile: profile,
        idToken: idToken,
        liffContext: ctx,
        auth: authRes,
        vendor: authRes.vendor || null,
        bindings: authRes.bindings || []
      };
    },
    vendorRegisterGet: function (session) {
      var body = { action: 'vendor_register_get', liff_id_token: session.idToken || '' };
      return post(body);
    },
    vendorRegisterSubmit: function (session, payload) {
      var body = {
        action: 'vendor_register_submit',
        liff_id_token: session.idToken || '',
        payload: payload || {}
      };
      return post(body);
    },
    vendorRegisterOcr: function (session, photo, kind) {
      var auth = resolveAuth(session);
      var body = {
        action: 'vendor_register_ocr',
        photo: photo || {},
        kind: kind || (photo && photo.kind) || 'passbook',
        auth: auth
      };
      if (auth.liff_id_token) body.liff_id_token = auth.liff_id_token;
      else if (session && session.idToken) body.liff_id_token = session.idToken;
      if (auth.user_id) body.user_id = auth.user_id;
      return post(body);
    },
    employeeBankOcr: function (sessionOrToken, photo, kind, operatorUserId) {
      var auth = resolveAuth(sessionOrToken);
      var body = {
        action: 'employee_bank_ocr',
        photo: photo || {},
        kind: kind || (photo && photo.kind) || 'passbook',
        operatorUserId: operatorUserId || ''
      };
      if (auth.liff_id_token) body.liff_id_token = auth.liff_id_token;
      return post(body);
    },
    payrollRequestList: function (sessionOrToken, filter) {
      return post(Object.assign({
        action: 'payroll_request_list',
        auth: resolveAuth(sessionOrToken)
      }, filter || {}));
    },
    payrollRequestApprove: function (sessionOrToken, payload) {
      return post(Object.assign({
        action: 'payroll_request_approve',
        auth: resolveAuth(sessionOrToken)
      }, payload || {}));
    },
    payrollRequestReject: function (sessionOrToken, payload) {
      return post(Object.assign({
        action: 'payroll_request_reject',
        auth: resolveAuth(sessionOrToken)
      }, payload || {}));
    },
    payrollRequestExport: function (sessionOrToken, payrollRequestIds, options) {
      return post(Object.assign({
        action: 'payroll_request_export',
        auth: resolveAuth(sessionOrToken),
        payroll_request_ids: payrollRequestIds || []
      }, options || {}), 120000);
    },
    payrollRequestMarkPaid: function (sessionOrToken, payrollRequestIds, options) {
      return post(Object.assign({
        action: 'payroll_request_mark_paid',
        auth: resolveAuth(sessionOrToken),
        payroll_request_ids: payrollRequestIds || []
      }, options || {}), 120000);
    },
    payrollRequestNotifyPayslip: function (sessionOrToken, payrollRequestId) {
      return post({
        action: 'payroll_request_notify_payslip',
        auth: resolveAuth(sessionOrToken),
        payroll_request_id: payrollRequestId
      });
    },
    payrollRequestManualBackfill: function (sessionOrToken, payload) {
      return post(Object.assign({
        action: 'payroll_request_manual_backfill',
        auth: resolveAuth(sessionOrToken)
      }, payload || {}), 120000);
    },
    cfOverview: function (sessionOrToken, showClosed) {
      return post({
        action: 'margin_customer_finance_overview',
        auth: resolveAuth(sessionOrToken),
        show_closed: !!showClosed
      });
    },
    cfDetail: function (sessionOrToken, projectNo) {
      return post({
        action: 'margin_customer_finance_detail',
        auth: resolveAuth(sessionOrToken),
        project_no: projectNo
      });
    },
    cfTodos: function (sessionOrToken, openOnly) {
      return post({
        action: 'margin_customer_finance_todos',
        auth: resolveAuth(sessionOrToken),
        open_only: openOnly !== false
      });
    },
    cfAdjCreate: function (sessionOrToken, payload) {
      return post(Object.assign({ action: 'margin_adjustment_create', auth: resolveAuth(sessionOrToken) }, payload || {}));
    },
    cfAdjUpdate: function (sessionOrToken, payload) {
      return post(Object.assign({ action: 'margin_adjustment_update', auth: resolveAuth(sessionOrToken) }, payload || {}));
    },
    cfAdjSubmit: function (sessionOrToken, adjustmentId) {
      return post({ action: 'margin_adjustment_submit', auth: resolveAuth(sessionOrToken), adjustment_id: adjustmentId });
    },
    cfAdjWithdraw: function (sessionOrToken, adjustmentId) {
      return post({ action: 'margin_adjustment_withdraw', auth: resolveAuth(sessionOrToken), adjustment_id: adjustmentId });
    },
    cfAdjVoid: function (sessionOrToken, adjustmentId, reason) {
      return post({ action: 'margin_adjustment_void', auth: resolveAuth(sessionOrToken), adjustment_id: adjustmentId, void_reason: reason || '' });
    },
    cfAdjCompanyConfirm: function (sessionOrToken, adjustmentId) {
      return post({ action: 'margin_adjustment_company_confirm', auth: resolveAuth(sessionOrToken), adjustment_id: adjustmentId });
    },
    cfRecCreate: function (sessionOrToken, payload) {
      return post(Object.assign({ action: 'margin_receipt_create', auth: resolveAuth(sessionOrToken) }, payload || {}));
    },
    cfRecUpdate: function (sessionOrToken, payload) {
      return post(Object.assign({ action: 'margin_receipt_update', auth: resolveAuth(sessionOrToken) }, payload || {}));
    },
    cfRecSubmit: function (sessionOrToken, receiptId) {
      return post({ action: 'margin_receipt_submit', auth: resolveAuth(sessionOrToken), receipt_id: receiptId });
    },
    cfRecSignDesigner: function (sessionOrToken, receiptId) {
      return post({ action: 'margin_receipt_sign_designer', auth: resolveAuth(sessionOrToken), receipt_id: receiptId });
    },
    cfRecSignFinance: function (sessionOrToken, receiptId) {
      return post({ action: 'margin_receipt_sign_finance', auth: resolveAuth(sessionOrToken), receipt_id: receiptId });
    },
    cfRecVoid: function (sessionOrToken, receiptId, reason) {
      return post({ action: 'margin_receipt_void', auth: resolveAuth(sessionOrToken), receipt_id: receiptId, void_reason: reason || '' });
    },
    cfRecIncomeApprove: function (sessionOrToken, receiptId, note) {
      return post({
        action: 'margin_receipt_income_approve',
        auth: resolveAuth(sessionOrToken),
        receipt_id: receiptId,
        note: note || ''
      });
    },
    cfRecIncomeReject: function (sessionOrToken, receiptId, note) {
      return post({
        action: 'margin_receipt_income_reject',
        auth: resolveAuth(sessionOrToken),
        receipt_id: receiptId,
        note: note || ''
      });
    },
    cfRecIncomeApproveBulk: function (sessionOrToken, projectNo, note) {
      return post({
        action: 'margin_receipt_income_approve_bulk',
        auth: resolveAuth(sessionOrToken),
        project_no: projectNo,
        note: note || ''
      });
    },
    cfAdjExportPdf: function (sessionOrToken, adjustmentId) {
      return post({
        action: 'margin_adjustment_export_pdf',
        auth: resolveAuth(sessionOrToken),
        adjustment_id: adjustmentId
      });
    },
    cfPortalBind: function (sessionOrToken, payload) {
      return post(Object.assign({ action: 'client_portal_bind', auth: resolveAuth(sessionOrToken) }, payload || {}));
    },
    cfPortalSelfBind: function (sessionOrToken, payload) {
      var body = Object.assign({ action: 'client_portal_self_bind', auth: resolveAuth(sessionOrToken) }, payload || {});
      return post(body);
    },
    /** GB-31 測試：案號＋手機末四碼自助綁定（不覆蓋現線 client_portal_self_bind） */
    cfPortalSelfBindSimple: function (sessionOrToken, payload) {
      var body = Object.assign({ action: 'client_portal_self_bind_simple', auth: resolveAuth(sessionOrToken) }, payload || {});
      return post(body);
    },
    /** GB-33：問答自助綁定 — 開始出題（正解不回前端） */
    cfPortalSelfBindQuizStart: function (sessionOrToken, payload) {
      return post(Object.assign({ action: 'client_portal_self_bind_quiz_start', auth: resolveAuth(sessionOrToken) }, payload || {}));
    },
    /** GB-33：問答自助綁定 — 提交答案 */
    cfPortalSelfBindQuizSubmit: function (sessionOrToken, payload) {
      return post(Object.assign({ action: 'client_portal_self_bind_quiz_submit', auth: resolveAuth(sessionOrToken) }, payload || {}));
    },
    /** GB-33：問答失敗後請設計師協助（建待審＋內部 reply 佇列） */
    cfPortalSelfBindQuizAssist: function (sessionOrToken, payload) {
      return post(Object.assign({ action: 'client_portal_self_bind_quiz_assist', auth: resolveAuth(sessionOrToken) }, payload || {}));
    },
    /** GB-31：請設計師協助綁定 — 客人送出待審 */
    cfAssistBindSubmit: function (sessionOrToken, payload) {
      return post(Object.assign({ action: 'client_portal_assist_bind_submit', auth: resolveAuth(sessionOrToken) }, payload || {}));
    },
    /** GB-31：客人查自己的協助綁定審核狀態（綁定頁顯示；不 Push） */
    cfAssistBindMyStatus: function (sessionOrToken) {
      return post({ action: 'client_portal_assist_bind_my_status', auth: resolveAuth(sessionOrToken) });
    },
    /** GB-31：協助綁定待審列表（管理權限） */
    cfAssistBindList: function (sessionOrToken, opts) {
      opts = opts || {};
      return post({
        action: 'client_portal_assist_bind_list',
        auth: resolveAuth(sessionOrToken),
        status: opts.status || 'pending',
        limit: opts.limit || 100
      });
    },
    /** GB-31：核准並綁到案號 */
    cfAssistBindApprove: function (sessionOrToken, payload) {
      return post(Object.assign({ action: 'client_portal_assist_bind_approve', auth: resolveAuth(sessionOrToken) }, payload || {}));
    },
    /** GB-31：退回協助綁定申請 */
    cfAssistBindReject: function (sessionOrToken, payload) {
      return post(Object.assign({ action: 'client_portal_assist_bind_reject', auth: resolveAuth(sessionOrToken) }, payload || {}));
    },
    cfPortalRevoke: function (sessionOrToken, bindingId) {
      return post({ action: 'client_portal_revoke', auth: resolveAuth(sessionOrToken), binding_id: bindingId });
    },
    cfPortalMenuStatus: function (sessionOrToken, bindingId) {
      return post({ action: 'client_portal_menu_status', auth: resolveAuth(sessionOrToken), binding_id: bindingId });
    },
    cfPortalMenuSync: function (sessionOrToken, bindingId) {
      return post({ action: 'client_portal_menu_sync', auth: resolveAuth(sessionOrToken), binding_id: bindingId });
    },
    officialCustomerSearch: function (sessionOrToken, keyword, limit) {
      return post({
        action: 'official_customer_search',
        auth: resolveAuth(sessionOrToken),
        keyword: keyword,
        limit: limit || 20
      });
    },
    officialCustomerList: function (sessionOrToken, limit) {
      return post({
        action: 'official_customer_search',
        auth: resolveAuth(sessionOrToken),
        fetch_all: true,
        limit: limit || 5000
      });
    },
    cachedOfficialCustomerSearch: async function (sessionOrToken, keyword, limit) {
      if (typeof AccountingListCache === 'undefined') {
        return AccountingApi.officialCustomerSearch(sessionOrToken, keyword, limit);
      }
      var items = await AccountingListCache.searchMasterList(
        sessionOrToken,
        AccountingListCache.MASTER_KEYS.official_customer,
        keyword,
        function () { return AccountingApi.officialCustomerList(sessionOrToken); },
        { limit: limit || 20, filterFields: ['name', 'line_id', 'project_codes'] }
      );
      return { success: true, items: items, cached: true };
    },
    /** 選材 — 設計師寫入（project-console） */
    materialCreate: function (sessionOrToken, payload) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, Object.assign({ action: 'margin_material_create' }, payload || {})));
    },
    materialUpdate: function (sessionOrToken, payload) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, Object.assign({ action: 'margin_material_update' }, payload || {})));
    },
    materialVoid: function (sessionOrToken, materialId) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, { action: 'margin_material_void', material_id: materialId }));
    },
    materialUploadPhoto: function (sessionOrToken, payload) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'margin_material_upload_photo',
        material_id: payload.material_id,
        project_no: payload.project_no,
        photos: payload.photos || []
      }), 120000);
    },
    materialDesignerList: function (sessionOrToken, projectNo) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, { action: 'margin_material_designer_list', project_no: projectNo }));
    },
    materialScanImport: function (sessionOrToken, projectNo) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, { action: 'margin_material_scan_import', project_no: projectNo }), 60000);
    },
    materialScanStatus: function (sessionOrToken) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, { action: 'margin_material_scan_status' }));
    },
    materialAuditLog: function (sessionOrToken, filter) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'margin_material_audit_log',
        material_id: (filter && filter.material_id) || '',
        project_no: (filter && filter.project_no) || ''
      }));
    },
    /** 簽約注意事項 — 主控台狀態／複製連結／列印（project-console） */
    esignNoticeStatus: function (sessionOrToken, projectNo) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'esign_notice_status',
        project_no: projectNo,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    esignNoticePrint: function (sessionOrToken, projectNo) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'esign_notice_print',
        project_no: projectNo,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || '',
        staff_preview: true
      }));
    },
    /** 線上合約 — 主控台狀態／儲存付款表／寄出（project-console） */
    esignContractStatus: function (sessionOrToken, projectNo) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'esign_contract_status',
        project_no: projectNo,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    esignContractStaffSave: function (sessionOrToken, projectNo, payload) {
      payload = payload || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'esign_contract_staff_save',
        project_no: projectNo,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || '',
        payment_schedule: payload.payment_schedule,
        case_fields: payload.case_fields || {},
        mark_sent: payload.mark_sent || '',
        reset_payment_default: payload.reset_payment_default || '',
        customer_line_user_id: payload.customer_line_user_id || ''
      }));
    },
    esignContractStaffSend: function (sessionOrToken, projectNo, payload) {
      payload = payload || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'esign_contract_staff_send',
        project_no: projectNo,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || '',
        payment_schedule: payload.payment_schedule,
        case_fields: payload.case_fields || {},
        customer_line_user_id: payload.customer_line_user_id || '',
        reset_sent: payload.reset_sent || ''
      }));
    },
    /** 線上簽署表格 GB-95 — project-console */
    esignFormTemplateList: function (sessionOrToken) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'esign_form_template_list',
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    esignFormStaffCreate: function (sessionOrToken, payload) {
      payload = payload || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'esign_form_staff_create',
        template_id: payload.template_id || '',
        project_no: payload.project_no || '',
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    esignFormStaffList: function (sessionOrToken, opts) {
      opts = opts || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'esign_form_staff_list',
        template_id: opts.template_id || '',
        project_no: opts.project_no || '',
        limit: opts.limit || '',
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    /** 線上報價 QUOTE-EDITOR-3 — project-console */
    quoteEditorCatalog: function (sessionOrToken, projectNo, opts) {
      opts = opts || {};
      var catalogBody = {
        action: 'quote_editor_catalog',
        project_no: projectNo,
        q: opts.q || '',
        tab: opts.tab || '',
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      };
      // 試用（網址 trial=edit）才會帶：一次拿全部工種的細項；沒帶就和原本的請求一樣
      if (opts.all) {
        catalogBody.all = true;
        if (opts.offset) catalogBody.offset = opts.offset;
      }
      // 試用才會帶：補「完工細清／搬運」、把新增/移位插座拆成兩項
      if (opts.overlay) catalogBody.catalog_overlay = true;
      return postMaterial(buildMaterialPostBody_(sessionOrToken, catalogBody));
    },
    quoteEditorGet: function (sessionOrToken, projectNo, opts) {
      var getBody = {
        action: 'quote_editor_get',
        project_no: projectNo,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      };
      // 試用連結：請後端把舊的待定價列補上現在的單位
      if (opts && opts.trial) getBody.catalog_overlay = true;
      return postMaterial(buildMaterialPostBody_(sessionOrToken, getBody));
    },
    quoteEditorAddZone: function (sessionOrToken, projectNo, zoneName) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_add_zone',
        project_no: projectNo,
        zone_name: zoneName,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    quoteEditorAddLine: function (sessionOrToken, payload) {
      payload = payload || {};
      var addLineBody = {
        action: 'quote_editor_add_line',
        project_no: payload.project_no,
        zone_id: payload.zone_id,
        catalog_key: payload.catalog_key || '',
        custom: !!payload.custom,
        item: payload.item,
        customer_note: payload.customer_note,
        internal_note: payload.internal_note,
        note: payload.note,
        unit: payload.unit,
        tab: payload.tab,
        qty: payload.qty,
        unit_price: payload.unit_price,
        amount: payload.amount,
        parent_line_id: payload.parent_line_id || '',
        price_override_reason: payload.price_override_reason || '',
        draft_revision: payload.draft_revision,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      };
      // 試用（網址 trial=edit）才會帶；沒帶就和原本的請求一樣
      if (payload.client_line_key) addLineBody.client_line_key = payload.client_line_key;
      if (payload.explicit_addon_only) addLineBody.explicit_addon_only = true;
      if (payload.allow_zero_price) addLineBody.allow_zero_price = true;
      return postMaterial(buildMaterialPostBody_(sessionOrToken, addLineBody));
    },
    quoteEditorUpdateLine: function (sessionOrToken, payload) {
      payload = payload || {};
      var updateBody = {
        action: 'quote_editor_update_line',
        project_no: payload.project_no,
        line_id: payload.line_id,
        item: payload.item,
        customer_note: payload.customer_note,
        internal_note: payload.internal_note,
        note: payload.note,
        unit: payload.unit,
        tab: payload.tab,
        qty: payload.qty,
        unit_price: payload.unit_price,
        price_override_reason: payload.price_override_reason || '',
        draft_revision: payload.draft_revision,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      };
      if (payload.allow_zero_price) updateBody.allow_zero_price = true;
      return postMaterial(buildMaterialPostBody_(sessionOrToken, updateBody));
    },
    quoteEditorDeleteLine: function (sessionOrToken, payload) {
      payload = payload || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_delete_line',
        project_no: payload.project_no,
        line_id: payload.line_id,
        draft_revision: payload.draft_revision,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    quoteEditorReorderLines: function (sessionOrToken, payload) {
      payload = payload || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_reorder_lines',
        project_no: payload.project_no,
        zone_id: payload.zone_id,
        line_ids: payload.line_ids || [],
        draft_revision: payload.draft_revision,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    quoteEditorApplyZoneLayouts: function (sessionOrToken, payload) {
      payload = payload || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_apply_zone_layouts',
        project_no: payload.project_no,
        layouts: payload.layouts || [],
        draft_revision: payload.draft_revision,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    quoteEditorRenameZone: function (sessionOrToken, payload) {
      payload = payload || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_rename_zone',
        project_no: payload.project_no,
        zone_id: payload.zone_id,
        zone_name: payload.zone_name,
        draft_revision: payload.draft_revision,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    quoteEditorDeleteZone: function (sessionOrToken, payload) {
      payload = payload || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_delete_zone',
        project_no: payload.project_no,
        zone_id: payload.zone_id,
        draft_revision: payload.draft_revision,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    quoteEditorReorderZones: function (sessionOrToken, payload) {
      payload = payload || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_reorder_zones',
        project_no: payload.project_no,
        zone_ids: payload.zone_ids || [],
        draft_revision: payload.draft_revision,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    quoteEditorPreflight: function (sessionOrToken, projectNo) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_preflight',
        project_no: projectNo,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    quoteEditorSetFees: function (sessionOrToken, projectNo, fees, opts) {
      opts = opts || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_set_fees',
        project_no: projectNo,
        fees_received: fees || {},
        quote_date: opts.quote_date || '',
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    quoteEditorListVersions: function (sessionOrToken, projectNo) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_list_versions',
        project_no: projectNo,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    /** Hub 選案：各案最新報價狀態（只讀；不建草稿；預設 15s 逾時） */
    quoteEditorListProjects: function (sessionOrToken, opts) {
      opts = opts || {};
      var timeoutMs = opts.timeoutMs != null ? opts.timeoutMs : QUOTE_LIST_STATUS_TIMEOUT_MS;
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_list_projects',
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }), timeoutMs);
    },
    /**
     * Hub 選案：快取空時自行抓案件清單（與主控台 get_hub_projects_data 同一支）。
     * 權限篩選以後端員工表為準；body 仍帶 userProfile 作備案。
     */
    getHubProjectsData: async function (sessionOrToken, opts) {
      opts = opts || {};
      var timeoutMs = opts.timeoutMs != null ? opts.timeoutMs : HUB_PROJECTS_TIMEOUT_MS;
      var auth = (sessionOrToken && sessionOrToken.auth) || {};
      var profile = (sessionOrToken && sessionOrToken.profile) || {};
      var userId = String(
        auth.user_id || auth.userId || pickStaffUserId_(sessionOrToken) || ''
      ).trim();
      if (!userId) {
        return { success: false, message: '缺少使用者身分，無法讀取案件清單' };
      }
      var userProfile = {
        userId: userId,
        userName: auth.display_name || profile.displayName || profile.userName || '',
        displayName: auth.display_name || profile.displayName || profile.userName || '',
        permission: auth.permission != null ? auth.permission : (profile.permission || 0),
        group: auth.group || profile.group || ''
      };
      var body = {
        action: 'get_hub_projects_data',
        userId: userId,
        userProfile: userProfile
      };
      var tok = '';
      if (sessionOrToken && sessionOrToken.idToken) tok = sessionOrToken.idToken;
      if (!tok) {
        try { tok = sessionStorage.getItem(SESSION_TOKEN_KEY) || ''; } catch (eTok) { tok = ''; }
      }
      if (!isLiffIdTokenFresh_(tok)) {
        var fromParent = await requestParentHubLiffTokenOnce_();
        if (fromParent) tok = fromParent;
      }
      if (tok) body.liff_id_token = tok;
      return postMaterial(body, timeoutMs);
    },
    quoteEditorSend: function (sessionOrToken, projectNo, opts) {
      opts = opts || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_send',
        project_no: projectNo,
        version_note: opts.version_note || '',
        draft_revision: opts.draft_revision,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    quoteEditorApprove: function (sessionOrToken, projectNo, opts) {
      opts = opts || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_approve',
        project_no: projectNo,
        quote_id: opts.quote_id || '',
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    quoteEditorNewVersion: function (sessionOrToken, projectNo, opts) {
      opts = opts || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_new_version',
        project_no: projectNo,
        copy_draft: opts.copy_draft === true,
        base_quote_id: opts.base_quote_id || '',
        source_quote_id: opts.source_quote_id || '',
        draft_revision: opts.draft_revision,
        version_note: opts.version_note || '',
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    quoteEditorConfirm: function (sessionOrToken, projectNo, opts) {
      opts = opts || {};
      var body = buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_confirm',
        project_no: projectNo
      });
      if (opts.staffPreview) {
        body.staff_preview = true;
        if (body.auth) body.auth.staff_preview = true;
      }
      return postMaterial(body);
    },
    quoteEditorPrint: function (sessionOrToken, projectNo) {
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_print',
        project_no: projectNo,
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    quoteEditorCustomerView: function (sessionOrToken, projectNo, opts) {
      opts = opts || {};
      var body = buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_editor_customer_view',
        project_no: projectNo
      });
      if (opts.staffPreview) {
        body.staff_preview = true;
        if (body.auth) body.auth.staff_preview = true;
      }
      return postMaterial(body);
    },
    /** GB-35 AI Gateway：送出（報價第一條線 quote.suggest） */
    aiGatewaySubmit: function (sessionOrToken, payload) {
      payload = payload || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'ai_gateway_submit',
        task_action: payload.task_action || 'quote.suggest',
        provider: payload.provider || payload.engine || 'auto',
        payload: payload.payload || {
          project_no: payload.project_no,
          prompt: payload.prompt,
          images: payload.images || [],
          attachments: payload.attachments || [],
          draft_revision: payload.draft_revision,
          zone_hint: payload.zone_hint || ''
        },
        callback_url: payload.callback_url || '',
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    aiGatewayStatus: function (sessionOrToken, payload) {
      payload = payload || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'ai_gateway_status',
        job_id: payload.job_id || '',
        try_fallback: payload.try_fallback ? '1' : '',
        // 只有使用者按了「這次改用付費 AI」才會帶
        paid_confirm: payload.paid_confirm ? '1' : '',
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    /** 相容舊名 → Gateway */
    quoteAiSubmit: function (sessionOrToken, payload) {
      return this.aiGatewaySubmit(sessionOrToken, Object.assign({}, payload, {
        task_action: 'quote.suggest',
        provider: (payload && (payload.provider || payload.engine)) || 'auto'
      }));
    },
    quoteAiStatus: function (sessionOrToken, payload) {
      return this.aiGatewayStatus(sessionOrToken, payload);
    },
    quoteAiImport: function (sessionOrToken, payload) {
      payload = payload || {};
      return postMaterial(buildMaterialPostBody_(sessionOrToken, {
        action: 'quote_ai_import',
        project_no: payload.project_no,
        zone_id: payload.zone_id,
        draft_revision: payload.draft_revision,
        import_id: payload.import_id || '',
        items: payload.items || [],
        userId: (sessionOrToken && sessionOrToken.auth && sessionOrToken.auth.user_id) || ''
      }));
    },
    /** 選材 — 客戶唯讀（project-console） */
    materialPortalList: function (sessionOrToken, projectNo, opts) {
      opts = opts || {};
      var body = buildMaterialPostBody_(sessionOrToken, {
        action: 'margin_material_portal_list',
        project_no: projectNo
      });
      if (opts.staffPreview) {
        body.staff_preview = true;
        if (body.auth) body.auth.staff_preview = true;
      }
      // 客戶頁已能連會計；直連主控台帶 LINE 身分會 Failed to fetch
      return post(body);
    },
    materialPortalDetail: function (sessionOrToken, materialId, opts) {
      opts = opts || {};
      var body = buildMaterialPostBody_(sessionOrToken, {
        action: 'margin_material_portal_detail',
        material_id: materialId
      });
      if (opts.staffPreview) {
        body.staff_preview = true;
        if (body.auth) body.auth.staff_preview = true;
      }
      return post(body);
    },
    /** 選材快層：開頁後最多補一張（不擋清單；失敗當沒發生） */
    materialPortalCacheOne: function (sessionOrToken, projectNo, materialId, opts) {
      opts = opts || {};
      var body = buildMaterialPostBody_(sessionOrToken, {
        action: 'margin_material_portal_cache_one',
        project_no: projectNo,
        material_id: materialId
      });
      if (opts.staffPreview) {
        body.staff_preview = true;
        if (body.auth) body.auth.staff_preview = true;
      }
      return post(body, 20000);
    },
    cfPortalAuth: function (sessionOrToken, opts) {
      opts = opts || {};
      var body = { action: 'margin_customer_finance_portal_auth', auth: resolveAuth(sessionOrToken) };
      if (opts.staffPreview) body.staff_preview = true;
      if (opts.includeData) body.include_data = true;
      if (opts.projectNo) body.project_no = String(opts.projectNo).trim();
      return post(body);
    },
    cfPortalData: function (sessionOrToken, projectNo, opts) {
      opts = opts || {};
      var body = { action: 'margin_customer_finance_portal_data', auth: resolveAuth(sessionOrToken), project_no: projectNo };
      if (opts.staffPreview) body.staff_preview = true;
      return post(body);
    },
    cfAdjCustomerConfirm: function (sessionOrToken, adjustmentId) {
      var body = { action: 'margin_adjustment_customer_confirm_content', auth: resolveAuth(sessionOrToken), adjustment_id: adjustmentId };
      if (typeof sessionOrToken === 'object' && sessionOrToken && sessionOrToken.staffPreview) {
        body.staff_preview = true;
      }
      return post(body);
    },
    cfAdjCustomerSign: function (sessionOrToken, adjustmentId, signData) {
      var body = { action: 'margin_adjustment_customer_sign', auth: resolveAuth(sessionOrToken), adjustment_id: adjustmentId, sign_data_base64: signData || '' };
      if (typeof sessionOrToken === 'object' && sessionOrToken && sessionOrToken.staffPreview) {
        body.staff_preview = true;
      }
      return post(body);
    },
    cfRecCustomerStage1: function (sessionOrToken, receiptId) {
      var body = { action: 'margin_receipt_customer_confirm_stage1', auth: resolveAuth(sessionOrToken), receipt_id: receiptId };
      if (typeof sessionOrToken === 'object' && sessionOrToken && sessionOrToken.staffPreview) {
        body.staff_preview = true;
      }
      return post(body);
    },
    cfRecCustomerStage2: function (sessionOrToken, receiptId) {
      var body = { action: 'margin_receipt_customer_confirm_stage2', auth: resolveAuth(sessionOrToken), receipt_id: receiptId };
      if (typeof sessionOrToken === 'object' && sessionOrToken && sessionOrToken.staffPreview) {
        body.staff_preview = true;
      }
      return post(body);
    },
    initCustomerFinanceSession: async function (opts) {
      var session = await initStaffSessionCore_(opts);
      if (!session) return null;
      if ((session.auth.permission || 0) < CUSTOMER_FINANCE_MIN_PERMISSION) {
        throw new Error(CUSTOMER_FINANCE_DENIED_MSG);
      }
      notifyUiOperator_(session);
      return session;
    },
    /**
     * 客戶 LIFF 登入；opts.staffPreview=true 時改走員工身分，可看全部案號（唯讀）。
     * 開發測試（略過登入）同樣走員工預覽，才列得出全部案件。
     */
    initCustomerPortalSession: async function (opts) {
      opts = opts || {};
      var wantStaffPreview = !!opts.staffPreview;
      if (wantStaffPreview) {
        var empSession = AccountingApi.tryCachedSession({
          minPermission: CUSTOMER_FINANCE_MIN_PERMISSION,
          authAction: 'accounting_auth_me'
        });
        if (!empSession) {
          empSession = await AccountingApi.initCustomerFinanceSession(opts);
        }
        if (!empSession) return null;
        if (opts.wakeMaterial) {
          try {
            fetch(PROJECT_CONSOLE_API + '?page=material_ping', { method: 'GET' }).catch(function () {});
          } catch (eWakeStaff) {}
        }
        var portalStaff = await AccountingApi.cfPortalAuth(empSession, {
          staffPreview: true,
          includeData: opts.includeData !== false,
          projectNo: opts.projectNo || ''
        });
        if (!portalStaff.success) throw new Error(portalStaff.message || '員工預覽驗證失敗');
        empSession.staffPreview = true;
        empSession.portal = portalStaff;
        notifyUiOperator_(empSession);
        return empSession;
      }
      var liffId = opts.liffId;
      if (!liffId) {
        var policy = await AccountingApi.loadPolicy();
        liffId = resolveLiffIdForInit_(opts, policy);
      }
      if (!liffId) throw new Error('LIFF 尚未設定');
      if (typeof liff === 'undefined') throw new Error('請用 LINE 開啟');
      await liff.init({ liffId: liffId, withLoginOnExternalBrowser: true });
      var reloginKey = 'cf_portal_liff_relogin_once';
      function reloginCustomerLiff_() {
        try { liff.logout(); } catch (eOut) {}
        liff.login({ redirectUri: window.location.href });
      }
      if (!liff.isLoggedIn()) {
        reloginCustomerLiff_();
        return null;
      }
      var idToken = liff.getIDToken();
      var accessToken = typeof liff.getAccessToken === 'function' ? liff.getAccessToken() : '';
      if (idToken && !isLiffIdTokenFresh_(idToken)) idToken = '';
      if (!idToken && !accessToken) {
        var tokenRetry = false;
        try { tokenRetry = sessionStorage.getItem(reloginKey) === '1'; } catch (eRetry) {}
        if (tokenRetry) throw new Error('LINE 登入憑證未取得，請重新從官方 LINE 選單開啟');
        try { sessionStorage.setItem(reloginKey, '1'); } catch (eSet) {}
        reloginCustomerLiff_();
        return null;
      }
      var session = { devBypass: false, idToken: idToken || '', customerAccessToken: accessToken || '', profile: {}, portal: null };
      if (opts.wakeMaterial) {
        try {
          fetch(PROJECT_CONSOLE_API + '?page=material_ping', { method: 'GET' }).catch(function () {});
        } catch (eWake) {}
      }
      var portal = await AccountingApi.cfPortalAuth(session, {
        includeData: opts.includeData !== false,
        projectNo: opts.projectNo || ''
      });
      if (!portal.success) {
        var failMsg = portal.message || '客戶綁定驗證失敗';
        var already = false;
        try { already = sessionStorage.getItem(reloginKey) === '1'; } catch (eGet) {}
        if (!already && /LIFF 驗證失敗|登入失敗/.test(failMsg)) {
          try { sessionStorage.setItem(reloginKey, '1'); } catch (eSet2) {}
          reloginCustomerLiff_();
          return null;
        }
        throw new Error(failMsg);
      }
      try { sessionStorage.removeItem(reloginKey); } catch (eClr) {}
      session.portal = portal;
      session.profile = { userId: portal.user_id, displayName: portal.display_name };
      return session;
    },
    primeHubIdentityFromUrl: primeHubIdentityFromUrl_,
    requestParentHubLiffToken: requestParentHubLiffToken_,
    reportStaffFatalInbox: function (opts) {
      opts = opts || {};
      var uid = String(opts.userId || opts.user_id || '').trim();
      if (!uid) return Promise.resolve({ success: false });
      return postToUrl_(PROJECT_CONSOLE_API, {
        action: 'agent_inbox_staff_error',
        userId: uid,
        title: opts.title || '',
        summary: opts.summary || '',
        page: opts.page || '',
        failedAction: opts.action || '',
        link: opts.link || '',
        repo: opts.repo || ''
      }, 20000, '主控台').catch(function () {
        return { success: false };
      });
    }
  };
})();
if (typeof OperatorContext === 'undefined') {
  AccountingApi.primeHubIdentityFromUrl();
}
