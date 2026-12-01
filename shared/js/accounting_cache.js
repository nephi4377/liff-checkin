/**
 * 會計系統共用快取 — bootstrap 進 sessionStorage＋localStorage（子頁 iframe 才能看到外框已載的名冊）
 * TTL 3 天；SWR 24 小時（有快取先顯示，背景再打 accounting_bootstrap）
 */
var AccountingCache = (function () {
  var STORAGE_KEY = 'tanxin_accounting_bootstrap_v6';
  /** 舊版 bootstrap key（v1～v5）僅佔空間、會干擾枚舉合併；載入時清掉，不動現行 v6 */
  var LEGACY_BOOTSTRAP_PREFIXES = [
    'tanxin_accounting_bootstrap_v1:',
    'tanxin_accounting_bootstrap_v2:',
    'tanxin_accounting_bootstrap_v3:',
    'tanxin_accounting_bootstrap_v4:',
    'tanxin_accounting_bootstrap_v5:'
  ];
  var BOOTSTRAP_TIMEOUT_MS = 120000;
  var DEFAULT_SWR_MS = 24 * 60 * 60 * 1000;
  var _mem = {};
  var _inflight = {};
  var _swrInflight = {};
  var INFLIGHT_STORAGE_PREFIX = 'tanxin_bootstrap_inflight_v1:';
  var _legacyPurged = false;

  /** 寫入 bootstrap.masters 的 entity；CRUD 後優先 patch，無法 patch 才整包清除 */
  var BOOTSTRAP_INVALIDATE_ENTITIES = {
    vendor: true,
    payee: true,
    category: true,
    order_project_map: true,
    vendor_line_binding: true
  };

  var ENTITY_MASTER_KEY = {
    vendor: 'vendors',
    payee: 'payees',
    category: 'categories',
    order_project_map: 'order_project_map',
    vendor_line_binding: 'vendor_line_bindings'
  };

  var ENTITY_ID_FIELD = {
    vendor: 'vendor_id',
    payee: 'payee_id',
    category: 'category_id',
    order_project_map: 'order_no',
    vendor_line_binding: 'binding_id'
  };

  try {
    window.addEventListener('storage', function (e) {
      if (!e || !e.key || e.key.indexOf(STORAGE_KEY + ':') !== 0) return;
      if (!e.newValue) return;
      try {
        var parsed = JSON.parse(e.newValue);
        if (!isFresh(parsed)) return;
        _mem[e.key] = parsed;
        notifyBootstrapUpdated_({ auth: { user_id: e.key.slice((STORAGE_KEY + ':').length) } });
      } catch (err) {}
    });
  } catch (eListen) {}

  function ttlMs() {
    return (typeof AccountingMasterData !== 'undefined' && AccountingMasterData.TTL_MS) || 300000;
  }

  function swrMs() {
    return (typeof AccountingMasterData !== 'undefined' && AccountingMasterData.SWR_MS) || DEFAULT_SWR_MS;
  }

  function formatAgeLabel_(ms) {
    var n = Math.max(0, Math.round(ms || 0));
    if (n < 60000) return Math.round(n / 1000) + ' 秒前';
    if (n < 3600000) return Math.round(n / 60000) + ' 分鐘前';
    return Math.round(n / 3600000) + ' 小時前';
  }

  function storageKey(session) {
    var uid = (session && session.auth && session.auth.user_id) || 'anon';
    return STORAGE_KEY + ':' + uid;
  }

  function isFresh(wrapped) {
    return wrapped && wrapped.data && (Date.now() - wrapped.ts <= ttlMs());
  }

  function readStore_(storage, key) {
    try {
      var raw = storage.getItem(key);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!isFresh(parsed)) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function readWrapped(session) {
    var key = storageKey(session);
    if (_mem[key] && isFresh(_mem[key])) return _mem[key];
    var parsed = readStore_(sessionStorage, key) || readStore_(localStorage, key);
    if (!parsed) return null;
    _mem[key] = parsed;
    return parsed;
  }

  function read(session) {
    var wrapped = readWrapped(session);
    return wrapped ? wrapped.data : null;
  }

  function write(session, data) {
    var key = storageKey(session);
    var wrapped = { ts: Date.now(), data: data };
    var raw = JSON.stringify(wrapped);
    _mem[key] = wrapped;
    try { sessionStorage.setItem(key, raw); } catch (e) {}
    try { localStorage.setItem(key, raw); } catch (e2) {}
  }

  function mergeEnums(data) {
    if (!data || !data.enums) return data;
    var e = data.enums;
    AccountingMasterData.vendor_trade_categories = e.vendor_trade_categories || AccountingMasterData.vendor_trade_categories;
    AccountingMasterData.vendor_cost_types = e.vendor_cost_types || AccountingMasterData.vendor_cost_types;
    AccountingMasterData.vendor_coop_statuses = e.vendor_coop_statuses || AccountingMasterData.vendor_coop_statuses;
    AccountingMasterData.vendor_payment_terms_presets = e.vendor_payment_terms_presets || AccountingMasterData.vendor_payment_terms_presets;
    AccountingMasterData.vendor_service_area_presets = e.vendor_service_area_presets || AccountingMasterData.vendor_service_area_presets;
    AccountingMasterData.margin_vendor_slots = e.margin_vendor_slots || AccountingMasterData.margin_vendor_slots;
    AccountingMasterData.margin_expense_categories = e.margin_expense_categories || AccountingMasterData.margin_expense_categories;
    return data;
  }

  function inflightStorageKey_(session) {
    return INFLIGHT_STORAGE_PREFIX + storageKey(session);
  }

  function readInflightTs_(key) {
    var raw = '';
    try { raw = localStorage.getItem(key) || ''; } catch (eL) {}
    if (!raw) {
      try { raw = sessionStorage.getItem(key) || ''; } catch (eS) {}
    }
    return raw;
  }

  function markBootstrapInflight_(session) {
    var key = inflightStorageKey_(session);
    var ts = String(Date.now());
    try { localStorage.setItem(key, ts); } catch (e1) {}
    try { sessionStorage.setItem(key, ts); } catch (e2) {}
  }

  function clearBootstrapInflight_(session) {
    var key = inflightStorageKey_(session);
    try { localStorage.removeItem(key); } catch (e1) {}
    try { sessionStorage.removeItem(key); } catch (e2) {}
  }

  function isBootstrapInflight_(session) {
    try {
      var raw = readInflightTs_(inflightStorageKey_(session));
      if (!raw) return false;
      return Date.now() - parseInt(raw, 10) < BOOTSTRAP_TIMEOUT_MS + 15000;
    } catch (e) {
      return false;
    }
  }

  function broadcastBootstrapReady_(session) {
    notifyBootstrapUpdated_(session);
    var uid = session && session.auth && session.auth.user_id;
    var msg = { type: 'acct_bootstrap_ready', userId: uid || '' };
    try {
      if (window.parent && window.parent !== window) window.parent.postMessage(msg, '*');
    } catch (eP) {}
    try {
      var frame = document.getElementById('acctContentFrame');
      if (frame && frame.contentWindow) frame.contentWindow.postMessage(msg, '*');
    } catch (eF) {}
  }

  /** 先看快取；沒有就等外框那一次載完（含外框尚未開始的寬限） */
  function waitForReady_(session, maxMs) {
    maxMs = maxMs || 60000;
    var graceMs = (window.parent && window.parent !== window) ? 4000 : 0;
    var started = Date.now();
    return new Promise(function (resolve, reject) {
      var timer = null;
      function cleanup() {
        window.removeEventListener('accounting-bootstrap-updated', onPing);
        window.removeEventListener('message', onMsg);
        window.removeEventListener('storage', onStorage);
        if (timer) clearInterval(timer);
      }
      function succeed(data) {
        cleanup();
        resolve(mergeEnums(data));
      }
      function check() {
        var wrapped = readWrapped(session);
        if (wrapped && wrapped.data) return succeed(wrapped.data);
        var elapsed = Date.now() - started;
        var busy = isBootstrapInflight_(session) || !!_inflight[storageKey(session)];
        if (elapsed > maxMs) {
          cleanup();
          return reject(new Error('主檔載入逾時（' + Math.round(maxMs / 1000) + ' 秒）'));
        }
        if (busy || elapsed < graceMs) return;
        cleanup();
        reject(new Error('主檔尚未開始載入'));
      }
      function onPing() { check(); }
      function onMsg(e) {
        if (e && e.data && e.data.type === 'acct_bootstrap_ready') check();
      }
      function onStorage(e) {
        if (!e || !e.key) return;
        if (e.key.indexOf(STORAGE_KEY) === 0 || e.key.indexOf(INFLIGHT_STORAGE_PREFIX) === 0) check();
      }
      window.addEventListener('accounting-bootstrap-updated', onPing);
      window.addEventListener('message', onMsg);
      window.addEventListener('storage', onStorage);
      timer = setInterval(check, 250);
      check();
    });
  }

  function notifyBootstrapUpdated_(session) {
    try {
      window.dispatchEvent(new CustomEvent('accounting-bootstrap-updated', {
        detail: { userId: session && session.auth && session.auth.user_id }
      }));
    } catch (e) {}
  }

  function traceUi(label, detail) {
    if (typeof AccountingUi === 'undefined') return;
    if (AccountingUi.step) AccountingUi.step(label, detail);
  }

  async function fetchBootstrapFromApi_(session) {
    if (typeof AccountingApi === 'undefined') {
      throw new Error('AccountingApi 未載入，請確認 accounting_api.js 已引入');
    }
    traceUi('主檔', '向後端讀取中…');
    var lastErr = null;
    var attempt;
    for (attempt = 1; attempt <= 3; attempt++) {
      try {
        var res;
        if (typeof AccountingApi.bootstrap === 'function') {
          res = await AccountingApi.bootstrap(session, BOOTSTRAP_TIMEOUT_MS);
        } else if (typeof AccountingApi.post === 'function') {
          res = await AccountingApi.post({
            action: 'accounting_bootstrap',
            auth: AccountingApi.buildAuth ? AccountingApi.buildAuth(session) : {}
          }, BOOTSTRAP_TIMEOUT_MS);
        } else {
          throw new Error('AccountingApi 版本過舊，請強制重新整理（Ctrl+F5）');
        }
        if (res.success && res.bootstrap) {
          if (res.gas_cached) traceUi('主檔', '後端快取命中');
          write(session, res.bootstrap);
          broadcastBootstrapReady_(session);
          var vendorCount = ((res.bootstrap.masters && res.bootstrap.masters.vendors) || []).length;
          traceUi('主檔', '已寫入快取 · 廠商 ' + vendorCount + ' 筆');
          return mergeEnums(res.bootstrap);
        }
        lastErr = new Error((res && res.message) || '載入主檔失敗');
      } catch (eFetch) {
        lastErr = eFetch;
      }
      if (attempt < 3) {
        traceUi('主檔', '載入失敗，自動再試（' + attempt + '/3）');
        await new Promise(function (r) { setTimeout(r, 800 * attempt); });
      }
    }
    throw lastErr || new Error('載入主檔失敗');
  }

  /**
   * 背景重抓主檔。成功會觸發 accounting-bootstrap-updated；失敗靜默（回 null）。
   * 若已有同鑰 in-flight／外框正在載，直接回既有 Promise 或 null，不另開請求。
   */
  function backgroundRevalidate(session) {
    var key = storageKey(session);
    if (_swrInflight[key]) return _swrInflight[key];
    if (_inflight[key]) return _inflight[key];
    if (isBootstrapInflight_(session)) return null;
    _swrInflight[key] = fetchBootstrapFromApi_(session).then(function (data) {
      notifyBootstrapUpdated_(session);
      return data;
    }).catch(function () {
      return null;
    }).finally(function () {
      delete _swrInflight[key];
    });
    return _swrInflight[key];
  }

  function clear(session) {
    var key = storageKey(session);
    delete _mem[key];
    delete _swrInflight[key];
    try { sessionStorage.removeItem(key); } catch (e) {}
    try { localStorage.removeItem(key); } catch (e2) {}
  }

  /** 只清舊版 bootstrap／過期 inflight 標記；保留 v6 主檔與列表快取（近七天體驗依賴它們） */
  function purgeLegacyKeys_() {
    if (_legacyPurged) return;
    _legacyPurged = true;
    function sweep(store) {
      if (!store) return;
      var toRemove = [];
      try {
        for (var i = 0; i < store.length; i++) {
          var k = store.key(i);
          if (!k) continue;
          var legacy = false;
          for (var p = 0; p < LEGACY_BOOTSTRAP_PREFIXES.length; p++) {
            if (k.indexOf(LEGACY_BOOTSTRAP_PREFIXES[p]) === 0) { legacy = true; break; }
          }
          if (legacy) toRemove.push(k);
          else if (k.indexOf(INFLIGHT_STORAGE_PREFIX) === 0) {
            var ts = parseInt(store.getItem(k) || '', 10);
            if (!ts || Date.now() - ts > BOOTSTRAP_TIMEOUT_MS + 60000) toRemove.push(k);
          }
        }
      } catch (eScan) {}
      for (var r = 0; r < toRemove.length; r++) {
        try { store.removeItem(toRemove[r]); } catch (eRm) {}
      }
    }
    try { sweep(localStorage); } catch (eL) {}
    try { sweep(sessionStorage); } catch (eS) {}
  }

  try { purgeLegacyKeys_(); } catch (eBootPurge) {}

  function upsertMasterRow_(masters, masterKey, idField, row) {
    if (!masters || !masterKey || !row) return false;
    if (!masters[masterKey]) masters[masterKey] = [];
    var list = masters[masterKey];
    var id = row[idField];
    if (id == null || id === '') return false;
    var idx = -1;
    for (var i = 0; i < list.length; i++) {
      if (String(list[i][idField]) === String(id)) { idx = i; break; }
    }
    if (idx >= 0) list[idx] = Object.assign({}, list[idx], row);
    else list.push(row);
    return true;
  }

  function patchMaster(session, entity, row) {
    if (!entity || !row || !BOOTSTRAP_INVALIDATE_ENTITIES[entity]) return false;
    var data = read(session);
    if (!data) return false;
    var masterKey = ENTITY_MASTER_KEY[entity];
    var idField = ENTITY_ID_FIELD[entity];
    if (!masterKey || !idField) return false;
    if (!data.masters) data.masters = {};
    if (!upsertMasterRow_(data.masters, masterKey, idField, row)) return false;
    write(session, data);
    return true;
  }

  /** 從 masters 列表刪掉一筆（廠商 LINE 移除後勿再 upsert 成仍有效） */
  function removeMasterRow(session, entity, rowOrId) {
    if (!entity || rowOrId == null || !BOOTSTRAP_INVALIDATE_ENTITIES[entity]) return false;
    var data = read(session);
    if (!data || !data.masters) return false;
    var masterKey = ENTITY_MASTER_KEY[entity];
    var idField = ENTITY_ID_FIELD[entity];
    if (!masterKey || !idField || !data.masters[masterKey]) return false;
    var id = typeof rowOrId === 'object' ? rowOrId[idField] : rowOrId;
    if (id == null || id === '') return false;
    var list = data.masters[masterKey];
    var next = list.filter(function (r) {
      return String(r[idField]) !== String(id);
    });
    if (next.length === list.length) return false;
    data.masters[masterKey] = next;
    write(session, data);
    return true;
  }

  function patchVendorFields(session, vendorId, fields) {
    if (!vendorId || !fields) return false;
    var data = read(session);
    if (!data || !data.masters || !data.masters.vendors) return false;
    var list = data.masters.vendors;
    var idx = -1;
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].vendor_id) === String(vendorId)) { idx = i; break; }
    }
    if (idx < 0) return false;
    list[idx] = Object.assign({}, list[idx], fields);
    write(session, data);
    return true;
  }

  function afterCrudSuccess(session, entity, res) {
    if (!entity || !BOOTSTRAP_INVALIDATE_ENTITIES[entity]) return;
    var row = res && res.data;
    // 移除 LINE 綁定：後端回 is_active=否／removed；必須刪快取列，不可 upsert 回「仍有效」
    if (entity === 'vendor_line_binding' && row &&
        (res.removed === true || String(row.is_active || '') === '否')) {
      if (removeMasterRow(session, entity, row)) return;
      clear(session);
      return;
    }
    if (row && patchMaster(session, entity, row)) return;
    clear(session);
  }

  function peekFromStorage_(storage, allowStaleVendors) {
    try {
      var prefix = STORAGE_KEY + ':';
      for (var i = 0; i < storage.length; i++) {
        var key = storage.key(i);
        if (!key || key.indexOf(prefix) !== 0) continue;
        var parsed = JSON.parse(storage.getItem(key));
        if (!parsed || !parsed.data) continue;
        if (!isFresh(parsed)) {
          var staleVendors = ((parsed.data.masters && parsed.data.masters.vendors) || []).length;
          if (!allowStaleVendors || !staleVendors) continue;
        }
        return parsed.data;
      }
    } catch (e) {}
    return null;
  }

  function peekBootstrapRaw() {
    return peekFromStorage_(sessionStorage) || peekFromStorage_(localStorage);
  }

  function peekBootstrapAllowStale_() {
    return peekFromStorage_(sessionStorage, true) || peekFromStorage_(localStorage, true)
      || peekBootstrapRaw();
  }

  function mastersFromPeek(entity, allowStale) {
    var b = allowStale ? peekBootstrapAllowStale_() : peekBootstrapRaw();
    return (b && b.masters && b.masters[entity]) || [];
  }

  return {
    SWR_MS: DEFAULT_SWR_MS,
    clear: clear,
    purgeLegacyKeys: purgeLegacyKeys_,
    patchMaster: patchMaster,
    patchVendorFields: patchVendorFields,
    afterCrudSuccess: afterCrudSuccess,
    removeMasterRow: removeMasterRow,
    get: function (session) {
      return read(session);
    },
    peekBootstrap: function () {
      return peekBootstrapRaw();
    },
    peekVendors: function () {
      var fresh = mastersFromPeek('vendors');
      if (fresh.length) return fresh;
      return mastersFromPeek('vendors', true);
    },
    peekPayees: function () {
      return mastersFromPeek('payees');
    },
    /** 無快取，或快取裡沒有廠商（舊版 bootstrap／權限不足時可能發生） */
    needsStaffBootstrap: function (session) {
      var cached = read(session);
      var vendors = (cached && cached.masters && cached.masters.vendors) || [];
      if (vendors.length) return false;
      return mastersFromPeek('vendors', true).length === 0;
    },
    /** 背景向 GAS 拉最新主檔；失敗不拋錯（頁面應保留舊資料） */
    revalidateInBackground: function (session) {
      if (!session) return null;
      return backgroundRevalidate(session);
    },
    load: async function (session, force) {
      if (!session) throw new Error('需要登入');
      try { purgeLegacyKeys_(); } catch (ePurge) {}
      if (!force) {
        var wrapped = readWrapped(session);
        if (wrapped) {
          var age = Date.now() - wrapped.ts;
          var vendorCount = ((wrapped.data.masters && wrapped.data.masters.vendors) || []).length;
          // 有廠商也要走 SWR：逾 SWR 才背景重抓；不可再「有廠商就不再重抓」
          if (age > swrMs()) {
            traceUi('主檔快取', '先顯示 · ' + formatAgeLabel_(age) + ' · 廠商 ' + vendorCount + ' 筆 · 背景更新中');
            backgroundRevalidate(session);
          } else {
            traceUi('主檔快取', '直接顯示 · ' + formatAgeLabel_(age) + ' · 廠商 ' + vendorCount + ' 筆');
          }
          return mergeEnums(wrapped.data);
        }
      }
      var key = storageKey(session);
      if (_inflight[key]) return _inflight[key];
      if (!force) {
        traceUi('主檔', '等待外框載入…');
        try {
          return await waitForReady_(session, 60000);
        } catch (waitErr) {
          var afterWait = readWrapped(session);
          if (afterWait) return mergeEnums(afterWait.data);
          traceUi('主檔', '外框未完成，本頁接著載');
        }
      }

      markBootstrapInflight_(session);
      _inflight[key] = fetchBootstrapFromApi_(session).finally(function () {
        delete _inflight[key];
        clearBootstrapInflight_(session);
      });

      return _inflight[key];
    },
    vendors: function (session) {
      var c = read(session);
      var list = (c && c.masters && c.masters.vendors) || [];
      if (list.length) return list;
      return mastersFromPeek('vendors', true);
    },
    payees: function (session) {
      var c = read(session);
      return (c && c.masters && c.masters.payees) || [];
    },
    enums: function (session) {
      var c = read(session);
      return (c && c.enums) || AccountingMasterData;
    },
    vendorLineBindings: function (session, vendorId) {
      var c = read(session);
      var all = (c && c.masters && c.masters.vendor_line_bindings) || [];
      return all.filter(function (b) { return String(b.vendor_id) === String(vendorId); });
    }
  };
})();
