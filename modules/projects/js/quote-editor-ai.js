/**
 * GB-35／GB-48：報價編輯頁右側 AI 助理欄（訂閱中繼／建議勾選匯入）
 * 預設收合；鎖定版本時提前提示並可「開新版本後寫入」。
 * GB-48：每項建議可各自選空間、標示「單價以價目表為準」、
 * 公司 AI 電腦離線時先問要不要改用付費 AI、試用連結 ?assistant=chat 開多輪問答。
 */
(function (root) {
  var pollTimer = null;
  var pendingImages = [];
  /** 文件附件（pdf／csv／xlsx）；與圖合計最多 5 */
  var pendingDocs = [];
  var lastSuggestions = [];
  var currentJobId = '';
  /** 請求序號：丟棄／重送後遞增，擋掉晚到結果 */
  var requestSeq = 0;
  var lastPollStatus = '';
  var panelExpanded = false;
  /** 寫入進行中：避免開新版本後 syncUi 重啟按鈕造成重複送出 */
  var importInFlight = false;
  /** 目前這批建議是哪個任務產生的：寫入時當成每列本機編號的一部分，重送不會重複新增 */
  var lastResultJobId = '';
  /** 多輪問答（試用）：網址帶 assistant=chat 才開 */
  var chatMode = false;
  var chatLog = [];
  var chatSince = '';
  var chatLastTurnAt = '';
  /** 這個任務已經問過「要不要付費」且使用者選擇繼續等 */
  var paidDeclinedJobId = '';
  var paidBusy = false;
  /** 後端的寫入認不認得「每一項各自的空間」（由建議結果帶回；舊後端不會帶） */
  var backendItemZone = false;
  var MAX_ATTACH_TOTAL = 5;
  var MAX_IMAGE_BYTES = 4 * 1024 * 1024;
  var MAX_DOC_BYTES = 8 * 1024 * 1024;
  var DOC_EXT_OK = { pdf: 1, csv: 1, xlsx: 1 };
  var DOC_EXT_BAD = { xlsm: 1, xls: 1, xlsb: 1 };

  function $(id) { return document.getElementById(id); }

  function bumpRequestSeq() {
    requestSeq += 1;
    return requestSeq;
  }

  function isCurrentRequest(jobId, seq) {
    return !!jobId && jobId === currentJobId && seq === requestSeq;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normName(s) {
    return String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase();
  }

  /**
   * 這項建議預設寫到哪個空間：助理指定的空間名稱剛好對到唯一一個現有空間就用它，
   * 否則用上方選的預設空間。回 { zone_id, from: 'ai' | 'default' }。
   */
  function resolveSuggestionZone(sug, zones, defaultZoneId) {
    zones = zones || [];
    var name = normName(sug && sug.zone_name);
    if (name) {
      var hits = zones.filter(function (z) { return normName(z && z.name) === name; });
      if (hits.length === 1) return { zone_id: String(hits[0].zone_id), from: 'ai' };
    }
    var def = String(defaultZoneId || '');
    var defOk = zones.some(function (z) { return String(z.zone_id) === def; });
    return {
      zone_id: defOk ? def : (zones[0] ? String(zones[0].zone_id) : ''),
      from: 'default'
    };
  }

  /** 每項建議底下的小字：單價從哪來、哪裡被改成價目表的內容 */
  function suggestionNotes(sug) {
    var notes = [];
    sug = sug || {};
    if (sug.ai_item) {
      notes.push({ kind: 'warn', text: '品名已改成價目表的寫法（助理原本寫「' + sug.ai_item + '」）' });
    }
    if (sug.unit_adjusted) {
      notes.push({
        kind: 'warn',
        text: '單位已改成價目表的「' + (sug.unit || '') + '」（助理原本寫「' + (sug.ai_unit || '') + '」），請確認數量'
      });
    }
    if (sug.price_adjusted) {
      notes.push({
        kind: 'warn',
        text: '單價已改用價目表的 ' + (sug.unit_price || 0) + '（助理原本寫 ' + (sug.ai_unit_price || 0) + '）'
      });
    } else if (sug.price_source === 'catalog') {
      notes.push({ kind: 'ok', text: '價目表單價' });
    }
    if (sug.catalog_no_price) {
      notes.push({ kind: 'warn', text: '價目表有這項但沒有標價，這是助理估的價，請確認' });
    } else if (sug.price_source === 'ai') {
      notes.push({ kind: 'warn', text: '價目表沒有這項，這是助理估的價，請確認' });
    }
    return notes;
  }

  /** 寫入時送給後端的項目：帶上每項各自的空間，去掉只給畫面用的欄位 */
  function buildImportItems(selected) {
    return (selected || []).map(function (it) {
      var row = {};
      Object.keys(it || {}).forEach(function (k) {
        if (k.charAt(0) !== '_') row[k] = it[k];
      });
      row.zone_id = String((it && it._zone_id) || '');
      return row;
    });
  }

  /**
   * 送出寫入前決定怎麼送。回 { ok, zone_id, message }。
   * - 這批都寫同一個空間：整批的空間就填它（新舊後端都寫得對）。
   * - 這批跨空間：後端要認得「每一項各自的空間」才送；還不認得就先擋下，
   *   不然舊後端會把全部寫進同一個空間，還回報成功。
   */
  function planImport(importItems, backendItemZone) {
    var zones = [];
    var missing = false;
    (importItems || []).forEach(function (it) {
      var z = String((it && it.zone_id) || '');
      if (!z) missing = true;
      else if (zones.indexOf(z) < 0) zones.push(z);
    });
    if (missing || !zones.length) {
      return { ok: false, zone_id: '', message: '請先選擇要寫入的空間（或先在左側加空間）' };
    }
    if (zones.length > 1 && !backendItemZone) {
      return {
        ok: false,
        zone_id: '',
        message: '系統還沒更新到可以一次寫進不同空間。請先只勾同一個空間的項目，分次寫入'
      };
    }
    return { ok: true, zone_id: zones[0], message: '' };
  }

  /**
   * 後端回來之後畫面該怎麼做。回：
   * { ok, text, kind, remove（要從清單拿掉的項目；null＝這次勾選的全部）, refresh（要不要更新報價表）, collapse }
   */
  function importOutcome(res) {
    if (!res || !res.success) {
      var msg = (res && res.message) || '寫入失敗';
      // 後端訊息已經講了要重新載入就不重複加
      if (res && res.conflict && !/重新載入/.test(msg)) msg += '（請重新載入）';
      return {
        ok: false,
        text: msg,
        kind: 'err',
        // 已寫進去的、報價裡本來就有的，都不需要再寫一次
        remove: [].concat((res && res.items) || [], (res && res.skipped) || []),
        // 寫了一半：報價表要跟上，不然再按一次會撞版本衝突
        refresh: !!(res && res.staff && Number(res.added) > 0),
        collapse: false
      };
    }
    // 後端說「報價裡已經有了、沒有重複新增」時照實顯示，不說成已寫入
    var nothingAdded = Number(res.added) === 0;
    return {
      ok: true,
      text: res.message || (nothingAdded ? '沒有新增任何項目' : '已寫入草稿'),
      kind: nothingAdded ? '' : 'ok',
      remove: null,
      refresh: true,
      collapse: !nothingAdded
    };
  }

  /** 要不要跳「改用付費 AI？」：後端說可以問、而且這個任務使用者還沒說過不要 */
  function canOfferPaid(pf, jobId, declinedJobId) {
    return !!(pf && pf.offer === true) && !!jobId && declinedJobId !== jobId;
  }

  /** 「要不要改用付費 AI」那句話 */
  function paidOfferText(pf) {
    pf = pf || {};
    var s = '公司那台 AI 電腦現在沒辦法處理。要這一次改用付費 AI 嗎？';
    var bits = [];
    if (pf.est_twd != null) bits.push('這次大約 NT$' + pf.est_twd);
    if (pf.cap_twd != null) bits.push('本月已用約 NT$' + (pf.spent_twd || 0) + '／上限 NT$' + pf.cap_twd);
    if (pf.warn) bits.push('已超過每月上限的八成');
    if (bits.length) s += '（' + bits.join('；') + '）';
    return s;
  }

  function isChatModeUrl(search) {
    return /(?:^|[?&])assistant=chat(?:&|$)/.test(String(search || ''));
  }

  function setAiStatus(msg, kind) {
    var el = $('aiStatus');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'ai-status' + (kind ? ' ' + kind : '');
  }

  function setRelayBadge(online) {
    var el = $('aiRelayBadge');
    if (!el) return;
    if (online) {
      el.textContent = 'AI 可用';
      el.title = '公司那台負責跑 AI 的電腦（中繼站）在線上';
      el.className = 'ai-relay ok';
    } else {
      el.textContent = 'AI 電腦離線';
      el.title = '公司那台負責跑 AI 的電腦（中繼站）沒回應；送出後會排隊，等它上線才處理';
      el.className = 'ai-relay offline';
    }
  }

  function setPanelExpanded(on) {
    panelExpanded = !!on;
    var panel = $('aiPanel');
    var toggle = $('aiPanelToggle');
    if (panel) panel.classList.toggle('is-collapsed', !panelExpanded);
    // 給排版用：助理欄收合時，試用版寬版排版會把整頁寬度讓給報價表
    var layout = panel && panel.parentElement;
    if (layout && layout.classList) layout.classList.toggle('ai-collapsed', !panelExpanded);
    if (toggle) toggle.setAttribute('aria-expanded', panelExpanded ? 'true' : 'false');
  }

  function isDraftLocked(staffView) {
    return !!(staffView && staffView.editable === false);
  }

  function updateLockUi(staffView) {
    var locked = isDraftLocked(staffView);
    var banner = $('aiLockBanner');
    var btnImport = $('aiBtnImport');
    var btnNew = $('aiBtnImportNewVersion');
    if (banner) banner.classList.toggle('is-on', locked);
    if (btnImport) {
      btnImport.disabled = locked || importInFlight;
      btnImport.title = importInFlight
        ? '寫入進行中…'
        : (locked ? '此版本已鎖定，請用「開新版本後寫入」' : '');
    }
    if (btnNew) {
      btnNew.hidden = !locked;
      btnNew.disabled = importInFlight;
    }
  }

  function providerLabel(code) {
    var c = String(code || '').toLowerCase();
    if (c === 'agy' || c === 'antigravity') return 'Antigravity（agy）';
    if (c === 'ollama' || c === 'local' || c === 'tx34_local') return 'Ollama 本地';
    if (c === 'gemini_api') return 'Gemini 付費 API';
    if (c === 'gemini') return 'Gemini CLI';
    if (c === 'chatgpt') return 'ChatGPT';
    return c ? c : 'AI';
  }

  function readyStatusMessage(res) {
    var used = (res && (res.provider_used || (res.job && res.job.provider_used))) || '';
    var fallback = !!(res && (res.fallback_used || (res.job && res.job.fallback_used)));
    var label = providerLabel(used);
    var usedL = String(used).toLowerCase();
    // agy 為 Gemini 槽主路徑；ollama／gemini_api／舊 gemini CLI 才算備援
    var isFallback = fallback ||
      usedL === 'ollama' || usedL === 'local' || usedL === 'tx34_local' ||
      usedL === 'gemini_api' || (fallback && usedL === 'gemini');
    var tail = isFallback && usedL !== 'agy' ? ' 備援回覆）。' : ' 回覆）。';
    var paidNote = '';
    var pf = res && res.paid_fallback;
    if (usedL === 'gemini_api' && pf && pf.warn && pf.message) paidNote = pf.message + '。';
    if (chatMode) {
      var n = pickSuggestions(res).length;
      return '助理已回答（由 ' + label + tail +
        (n ? '另外建議了 ' + n + ' 項，請勾選後確認寫入草稿。' : '') + paidNote;
    }
    return '建議已就緒（由 ' + label + tail + '請勾選後確認寫入草稿。' + paidNote;
  }

  function autosizePrompt() {
    var ta = $('aiPrompt');
    if (!ta) return;
    ta.style.height = 'auto';
    var next = Math.min(Math.max(ta.scrollHeight, 42), 160);
    ta.style.height = next + 'px';
  }

  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('讀檔失敗')); };
      reader.readAsDataURL(file);
    });
  }

  function fileExt(name) {
    var s = String(name || '').trim().toLowerCase();
    var i = s.lastIndexOf('.');
    return i < 0 ? '' : s.substring(i + 1);
  }

  function resolveDocKind(file) {
    var ext = fileExt(file && file.name);
    var mime = String((file && file.type) || '').toLowerCase();
    if (DOC_EXT_BAD[ext]) return null;
    if (DOC_EXT_OK[ext]) return ext;
    if (mime === 'application/pdf') return 'pdf';
    if (mime === 'text/csv' || mime === 'text/plain') return 'csv';
    if (mime.indexOf('spreadsheetml') >= 0) return 'xlsx';
    return null;
  }

  function attachmentCount() {
    return pendingImages.length + pendingDocs.length;
  }

  function renderThumbs() {
    var box = $('aiThumbs');
    if (!box) return;
    if (!pendingImages.length && !pendingDocs.length) {
      box.innerHTML = '';
      return;
    }
    var html = pendingImages.map(function (im, i) {
      return '<div class="ai-thumb"><img alt="上傳預覽" src="' + escapeHtml(im.data) +
        '" /><button type="button" data-kind="img" data-i="' + i +
        '" class="ghost ai-thumb-x">移除</button></div>';
    }).join('');
    html += pendingDocs.map(function (doc, i) {
      return '<div class="ai-doc-chip"><span class="ai-doc-name" title="' +
        escapeHtml(doc.filename || '') + '">' + escapeHtml(doc.filename || '附件') +
        '</span><button type="button" data-kind="doc" data-i="' + i +
        '" class="ghost ai-thumb-x">移除</button></div>';
    }).join('');
    box.innerHTML = html;
    box.querySelectorAll('.ai-thumb-x').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var i = Number(btn.getAttribute('data-i'));
        var kind = btn.getAttribute('data-kind');
        if (kind === 'doc') pendingDocs.splice(i, 1);
        else pendingImages.splice(i, 1);
        renderThumbs();
      });
    });
  }

  function ensureSuggestionIds(list) {
    var seen = {};
    return (list || []).map(function (it, i) {
      var row = Object.assign({}, it);
      var sid = row.suggestion_id != null ? String(row.suggestion_id).trim() : '';
      if (!sid || seen[sid]) {
        row.suggestion_id = 'sug-' + Date.now().toString(36) + '-' + i + '-' +
          Math.random().toString(36).slice(2, 8);
        sid = String(row.suggestion_id);
      }
      seen[sid] = true;
      return row;
    });
  }

  function currentZones() {
    var sel = $('aiZoneSelect');
    if (!sel) return [];
    return Array.prototype.slice.call(sel.options || []).filter(function (o) { return !!o.value; })
      .map(function (o) { return { zone_id: o.value, name: o.textContent }; });
  }

  function defaultZoneId() {
    var sel = $('aiZoneSelect');
    return (sel && sel.value) || '';
  }

  /** 幫每項建議定好要寫到哪個空間；使用者自己改過的不動（除非那個空間不見了） */
  function assignZones(suggestions, zones, def) {
    zones = zones || [];
    (suggestions || []).forEach(function (it) {
      var stillThere = zones.some(function (z) { return String(z.zone_id) === String(it._zone_id || ''); });
      if (it._zone_from === 'user' && stillThere) return;
      var r = resolveSuggestionZone(it, zones, def);
      it._zone_id = r.zone_id;
      it._zone_from = r.from;
    });
    return suggestions;
  }

  function assignSuggestionZones() {
    assignZones(lastSuggestions, currentZones(), defaultZoneId());
  }

  function zoneOptionsHtml(zones, selectedId) {
    if (!zones || !zones.length) return '<option value="">尚無空間</option>';
    return zones.map(function (z) {
      return '<option value="' + escapeHtml(z.zone_id) + '"' +
        (String(z.zone_id) === String(selectedId || '') ? ' selected' : '') + '>' +
        escapeHtml(z.name || z.zone_id) + '</option>';
    }).join('');
  }

  function rowZoneOptionsHtml(it) {
    return zoneOptionsHtml(currentZones(), it && it._zone_id);
  }

  /** 一列建議的畫面。品名、備註、空間名稱都可能來自 AI 或使用者輸入，全部要跳脫 */
  function suggestionRowHtml(it, i, zones) {
    it = it || {};
    var notes = suggestionNotes(it).map(function (n) {
      return '<br/><span class="ai-price-note ' + escapeHtml(n.kind) + '">' + escapeHtml(n.text) + '</span>';
    }).join('');
    return '<div class="ai-suggest-item">' +
      '<label class="ai-suggest-row">' +
      '<input type="checkbox" data-i="' + i + '" data-sid="' + escapeHtml(it.suggestion_id) + '" />' +
      '<span class="ai-suggest-main">' +
      '<strong>' + escapeHtml(it.tab || '') + '</strong> ' +
      escapeHtml(it.item || '') +
      '　' + escapeHtml(String(it.qty)) + escapeHtml(it.unit || '') +
      '　單價 ' + escapeHtml(String(it.unit_price || 0)) +
      notes +
      (it.note ? '<br/><span class="hint">' + escapeHtml(it.note) + '</span>' : '') +
      '</span></label>' +
      '<div class="ai-suggest-zone"><span class="hint">寫到</span> ' +
      '<select data-zone-i="' + i + '" aria-label="' + escapeHtml((it.item || '這項') + ' 要寫到哪個空間') + '">' +
      zoneOptionsHtml(zones, it._zone_id) + '</select>' +
      (it._zone_from === 'ai' ? ' <span class="hint">（助理建議）</span>' : '') +
      '</div></div>';
  }

  /** 空間清單或預設空間變了：只更新每列的空間選單，不動勾選狀態 */
  function refreshRowZones() {
    var box = $('aiSuggestBox');
    if (!box || !lastSuggestions.length) return;
    assignSuggestionZones();
    box.querySelectorAll('select[data-zone-i]').forEach(function (sel) {
      var it = lastSuggestions[Number(sel.getAttribute('data-zone-i'))];
      if (it) sel.innerHTML = rowZoneOptionsHtml(it);
    });
  }

  function renderSuggestions(list, opts) {
    opts = opts || {};
    lastSuggestions = ensureSuggestionIds(list || []);
    var box = $('aiSuggestBox');
    if (!box) return;
    if (opts.raw_text && !lastSuggestions.length) {
      box.innerHTML = '<p class="hint">助理回了一段文字，不是可以勾選的工項清單（不會寫入草稿）：</p>' +
        '<pre class="ai-raw">' + escapeHtml(opts.raw_text) + '</pre>' +
        '<p class="hint">想拿到可勾選的清單，請把要加的東西講具體，例如「加一個 2 尺電器櫃」「廁所翻修 長 240 寬 135」。</p>';
      return;
    }
    if (!lastSuggestions.length) {
      box.innerHTML = opts.empty_text
        ? '<p class="hint">' + escapeHtml(opts.empty_text) + '</p>'
        : '<p class="hint">尚無建議。送出圖／文字後會出現在這裡。</p>';
      return;
    }
    assignSuggestionZones();
    var bulk = '<div class="row ai-bulk-row" style="margin:0 0 0.3rem">' +
      '<button type="button" class="ghost" data-ai-check="all">全選</button>' +
      '<button type="button" class="ghost" data-ai-check="none">全不選</button>' +
      '<span class="hint">共 ' + lastSuggestions.length + ' 項，勾選要寫入的；每項可以各自選要寫到哪個空間</span></div>';
    var rowZones = currentZones();
    box.innerHTML = bulk + lastSuggestions.map(function (it, i) {
      return suggestionRowHtml(it, i, rowZones);
    }).join('');
    box.querySelectorAll('[data-ai-check]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var on = btn.getAttribute('data-ai-check') === 'all';
        box.querySelectorAll('input[type="checkbox"][data-i]').forEach(function (cb) { cb.checked = on; });
      });
    });
    box.querySelectorAll('select[data-zone-i]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        var it = lastSuggestions[Number(sel.getAttribute('data-zone-i'))];
        if (!it) return;
        it._zone_id = sel.value;
        it._zone_from = 'user';
      });
    });
  }

  function removeImportedSuggestions(imported) {
    imported = imported || [];
    if (!imported.length) {
      lastSuggestions = [];
      renderSuggestions([]);
      return;
    }
    var ids = {};
    imported.forEach(function (it) {
      if (it && it.suggestion_id) ids[String(it.suggestion_id)] = true;
    });
    lastSuggestions = lastSuggestions.filter(function (s) {
      return !(s && s.suggestion_id && ids[String(s.suggestion_id)]);
    });
    renderSuggestions(lastSuggestions);
  }

  function pickSuggestions(res) {
    if (!res) return [];
    if (res.suggestions && res.suggestions.length) return res.suggestions;
    if (res.result && res.result.suggestions) return res.result.suggestions;
    return [];
  }

  function renderChatLog() {
    var box = $('aiChatLog');
    if (!box) return;
    if (!chatLog.length) {
      box.innerHTML = '<p class="hint">還沒有對話。可以問這份報價的內容，也可以請助理建議要加的工項。</p>';
      return;
    }
    box.innerHTML = chatLog.map(function (m) {
      return '<div class="ai-chat-msg ' + (m.role === 'user' ? 'is-user' : 'is-assistant') + '">' +
        '<span class="ai-chat-who">' + (m.role === 'user' ? '你' : '助理') + '</span>' +
        '<span class="ai-chat-text">' + escapeHtml(m.text) + '</span></div>';
    }).join('');
    box.scrollTop = box.scrollHeight;
  }

  function noteChatTurnAt(res) {
    var at = (res && res.job && res.job.created_at) || (res && res.created_at) || '';
    if (at && (!chatLastTurnAt || Date.parse(at) > Date.parse(chatLastTurnAt))) chatLastTurnAt = String(at);
  }

  function applyJobResult(res, fallbackMsg) {
    if (!res) return;
    hidePaidOffer();
    lastResultJobId = String(res.job_id || (res.job && res.job.job_id) || '');
    // 新版後端會在結果裡說「寫入時認得每一項各自的空間」；沒說就當作還不認得
    backendItemZone = !!(res.result && res.result.item_zone === true);
    var parseOk = res.parse_ok !== false && !(res.job && res.job.parse_ok === false);
    var suggestions = pickSuggestions(res);
    if (chatMode) {
      var reply = String((res.result && res.result.reply) || (!parseOk && res.raw_text) || '').trim();
      if (!reply && !suggestions.length) {
        setAiStatus('助理這次沒有回出可用的內容，請換個說法再送一次。', 'err');
        return;
      }
      if (reply) {
        chatLog.push({ role: 'assistant', text: reply });
        renderChatLog();
      }
      noteChatTurnAt(res);
      renderSuggestions(parseOk ? suggestions : [], { empty_text: '這次助理沒有建議要加的工項。' });
      setAiStatus(fallbackMsg || readyStatusMessage(res), 'ok');
      return;
    }
    if (!parseOk || (!suggestions.length && res.raw_text)) {
      lastSuggestions = [];
      renderSuggestions([], { raw_text: res.raw_text || '' });
      setAiStatus(res.raw_text
        ? '助理回了一段文字（不是工項清單），已顯示在下方，不會寫入草稿。'
        : '助理這次沒有回出可用的內容，請換個說法再送一次。', res.raw_text ? '' : 'err');
      return;
    }
    renderSuggestions(suggestions);
    var zoneSel = $('aiZoneSelect');
    var noZone = !(zoneSel && zoneSel.value);
    setAiStatus((fallbackMsg || readyStatusMessage(res)) +
      (noZone ? '（還沒有空間：請先在左邊「新增空間」，才能寫入）' : ''), 'ok');
  }

  function hidePaidOffer() {
    var box = $('aiPaidBox');
    if (box) box.hidden = true;
  }

  /** 先問模式：把「要不要改用付費 AI」顯示出來；按鈕行為由 handlers 決定 */
  function showPaidOffer(pf, handlers) {
    var box = $('aiPaidBox');
    if (!box) return;
    var text = $('aiPaidText');
    if (text) text.textContent = paidOfferText(pf);
    var yes = $('aiPaidYes');
    var no = $('aiPaidNo');
    if (yes) {
      yes.disabled = paidBusy;
      yes.onclick = function () { if (!paidBusy && handlers && handlers.onYes) handlers.onYes(); };
    }
    if (no) {
      no.disabled = paidBusy;
      no.onclick = function () { if (!paidBusy && handlers && handlers.onNo) handlers.onNo(); };
    }
    box.hidden = false;
  }

  function selectedItems() {
    var box = $('aiSuggestBox');
    if (!box) return [];
    var out = [];
    box.querySelectorAll('input[type="checkbox"][data-i]').forEach(function (cb) {
      if (!cb.checked) return;
      var i = Number(cb.getAttribute('data-i'));
      if (lastSuggestions[i]) out.push(lastSuggestions[i]);
    });
    return out;
  }

  function zoneOptions(staffView) {
    var sel = $('aiZoneSelect');
    if (!sel) return;
    var zones = (staffView && staffView.quote && staffView.quote.zones) || [];
    var prev = sel.value;
    sel.innerHTML = zones.map(function (z) {
      return '<option value="' + escapeHtml(z.zone_id) + '">' + escapeHtml(z.name || z.zone_id) + '</option>';
    }).join('') || '<option value="">尚無空間</option>';
    if (prev) sel.value = prev;
    refreshRowZones();
  }

  function stopPoll() {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  function invalidateJobRequest() {
    bumpRequestSeq();
    currentJobId = '';
    lastPollStatus = '';
  }

  function pollJob(api, session, projectNo, jobId, seq) {
    stopPoll();
    var tries = 0;
    var startedAt = Date.now();
    lastPollStatus = '';

    function waited() {
      return '已等 ' + Math.max(1, Math.round((Date.now() - startedAt) / 1000)) + ' 秒';
    }

    function scheduleNext() {
      if (!isCurrentRequest(jobId, seq)) return;
      pollTimer = setTimeout(runOnce, 4000);
    }

    async function runOnce() {
      pollTimer = null;
      if (!isCurrentRequest(jobId, seq)) return;
      tries += 1;
      if (tries > 90) {
        if (isCurrentRequest(jobId, seq)) setAiStatus('等了 6 分鐘還沒有結果，先停止等候。可以再按一次「送出建議」，或換一個「交給誰」。', 'err');
        return;
      }
      try {
        var allowFallback = lastPollStatus !== 'running';
        var res = await (api.aiGatewayStatus || api.quoteAiStatus).call(api, session, {
          project_no: projectNo,
          job_id: jobId,
          try_fallback: allowFallback
        });
        if (!isCurrentRequest(jobId, seq)) return;
        if (res && res.relay_online != null) setRelayBadge(!!res.relay_online);
        if (!res || !res.success) {
          setAiStatus((res && res.message) || '查詢失敗', 'err');
          scheduleNext();
          return;
        }
        var st = res.status || (res.job && res.job.status) || '';
        lastPollStatus = st;
        var pf = res.paid_fallback || null;
        var canOffer = canOfferPaid(pf, jobId, paidDeclinedJobId);
        var offerHandlers = {
          onYes: function () { confirmPaid(api, session, projectNo, jobId, seq); },
          onNo: function () {
            paidDeclinedJobId = jobId;
            hidePaidOffer();
            if (lastPollStatus === 'failed') {
              invalidateJobRequest();
              setAiStatus('沒有改用付費 AI。等公司 AI 電腦恢復後，可以再按一次「送出」。', 'err');
            }
          }
        };
        if (st === 'done') {
          if (!isCurrentRequest(jobId, seq)) return;
          applyJobResult(res);
          invalidateJobRequest();
          return;
        }
        if (st === 'failed') {
          if (!isCurrentRequest(jobId, seq)) return;
          var failMsg = (res.error || (res.job && res.job.error_message)) || '處理失敗';
          if (canOffer) {
            // 先問模式：失敗的任務留著，等使用者決定要不要改用付費 AI
            setAiStatus(failMsg, 'err');
            showPaidOffer(pf, offerHandlers);
            return;
          }
          hidePaidOffer();
          setAiStatus(failMsg, 'err');
          invalidateJobRequest();
          return;
        }
        if (canOffer && st !== 'running') showPaidOffer(pf, offerHandlers);
        else hidePaidOffer();
        if (st === 'offline_waiting') {
          setAiStatus('公司那台 AI 電腦目前離線，已排隊，它上線後會自動處理（' + waited() + '）。不想等可按「丟棄」。' +
            (pf && pf.blocked_reason && pf.message ? '（' + pf.message + '）' : ''), 'err');
        } else if (st === 'running') {
          setAiStatus('AI 正在想，' + waited() + '（通常約 1 分鐘）…');
        } else {
          setAiStatus('排隊中，' + waited() + '（通常約 1 分鐘）…');
        }
        scheduleNext();
      } catch (e) {
        if (!isCurrentRequest(jobId, seq)) return;
        setAiStatus((e && e.message) || '輪詢失敗', 'err');
        scheduleNext();
      }
    }

    runOnce();
  }

  /** 使用者按了「這次改用付費 AI」：只有這裡會送 paid_confirm */
  async function confirmPaid(api, session, projectNo, jobId, seq) {
    if (paidBusy || !isCurrentRequest(jobId, seq)) return;
    paidBusy = true;
    stopPoll();
    hidePaidOffer();
    setAiStatus('改用付費 AI 處理中（通常不到 1 分鐘）…');
    try {
      var res = await (api.aiGatewayStatus || api.quoteAiStatus).call(api, session, {
        project_no: projectNo,
        job_id: jobId,
        paid_confirm: true
      });
      if (!isCurrentRequest(jobId, seq)) return;
      if (res && res.relay_online != null) setRelayBadge(!!res.relay_online);
      if (!res || !res.success) throw new Error((res && res.message) || '改用付費 AI 失敗');
      var st = res.status || (res.job && res.job.status) || '';
      lastPollStatus = st;
      if (st === 'done') {
        applyJobResult(res);
        invalidateJobRequest();
        return;
      }
      var pf = res.paid_fallback || {};
      var why = pf.declined_message || pf.message || '';
      if (st === 'failed') {
        setAiStatus((res.error || '付費 AI 也沒有成功') + (why ? '（' + why + '）' : ''), 'err');
        invalidateJobRequest();
        return;
      }
      // 沒有花錢（例如公司電腦剛好上線、或本月額度用完）：照舊等
      paidDeclinedJobId = jobId;
      setAiStatus((why || '這次沒有改用付費 AI') + '，繼續等公司 AI 電腦。', 'err');
      paidBusy = false;
      pollJob(api, session, projectNo, jobId, seq);
    } catch (e) {
      if (isCurrentRequest(jobId, seq)) {
        setAiStatus((e && e.message) || '改用付費 AI 失敗', 'err');
        paidBusy = false;
        pollJob(api, session, projectNo, jobId, seq);
      }
    } finally {
      paidBusy = false;
    }
  }

  function chatSinceKey(projectNo) {
    return 'qeAiChatSince:' + String(projectNo || '');
  }

  function readChatSince(projectNo) {
    try {
      return String(root.localStorage.getItem(chatSinceKey(projectNo)) || '');
    } catch (e) {
      return '';
    }
  }

  function writeChatSince(projectNo, value) {
    try {
      if (value) root.localStorage.setItem(chatSinceKey(projectNo), value);
      else root.localStorage.removeItem(chatSinceKey(projectNo));
    } catch (e) { /* 無痕模式等：只影響重開頁面後的紀錄範圍 */ }
  }

  function bind(ctx) {
    ctx = ctx || {};
    var getSession = ctx.getSession || function () { return null; };
    var getProjectNo = ctx.getProjectNo || function () { return ''; };
    var getStaffView = ctx.getStaffView || function () { return null; };
    var getDraftRevision = ctx.getDraftRevision || function () { return 1; };
    var onImported = ctx.onImported || function () {};
    var api = root.AccountingApi;
    if (!api || !(api.aiGatewaySubmit || api.quoteAiSubmit)) return;

    function syncUiFromStaff() {
      var sv = getStaffView();
      zoneOptions(sv);
      updateLockUi(sv);
    }

    var toggle = $('aiPanelToggle');
    if (toggle) {
      toggle.addEventListener('click', function () {
        setPanelExpanded(!panelExpanded);
      });
    }
    setPanelExpanded(false);

    chatMode = isChatModeUrl(root.location && root.location.search);
    if (chatMode) {
      var chatBox = $('aiChatBox');
      if (chatBox) chatBox.hidden = false;
      if ($('aiHintSuggest')) $('aiHintSuggest').hidden = true;
      if ($('aiHintChat')) $('aiHintChat').hidden = false;
      if ($('aiBtnSend')) $('aiBtnSend').textContent = '送出';
      if ($('aiPrompt')) {
        $('aiPrompt').placeholder = '可以問問題，也可以請助理加項目，例如\n客廳現在小計多少？\n主臥再加一座 2 尺電器櫃';
      }
      chatSince = readChatSince(getProjectNo());
      renderChatLog();
      if (typeof api.quoteAiHistory === 'function') {
        api.quoteAiHistory(getSession(), { project_no: getProjectNo(), chat_since: chatSince })
          .then(function (res) {
            if (!res || !res.success || chatLog.length) return;
            (res.turns || []).forEach(function (t) {
              if (t.prompt) chatLog.push({ role: 'user', text: t.prompt });
              if (t.reply) chatLog.push({ role: 'assistant', text: t.reply });
              noteChatTurnAt({ created_at: t.created_at });
            });
            renderChatLog();
          }).catch(function () { /* 讀不到舊對話不影響繼續問 */ });
      }
      var btnNewChat = $('aiBtnNewChat');
      if (btnNewChat) {
        btnNewChat.addEventListener('click', async function () {
          if (currentJobId) {
            setAiStatus('助理還在回上一題。等它回完，或先按「丟棄」，再開新對話。', 'err');
            return;
          }
          // 還不知道伺服器上最後一輪是什麼時候（例如剛才讀舊對話失敗）：先問清楚再切，免得說切了其實沒切
          if (!isFinite(Date.parse(chatLastTurnAt)) && typeof api.quoteAiHistory === 'function') {
            try {
              var hist = await api.quoteAiHistory(getSession(), { project_no: getProjectNo(), chat_since: chatSince });
              if (!hist || !hist.success) throw new Error('history failed');
              (hist.turns || []).forEach(function (t) { noteChatTurnAt({ created_at: t.created_at }); });
            } catch (eHist) {
              setAiStatus('現在讀不到之前的對話，沒辦法開新對話，請稍後再試。', 'err');
              return;
            }
          }
          // 以伺服器記的最後一輪時間為準，不受這台電腦時鐘影響
          var last = Date.parse(chatLastTurnAt);
          if (isFinite(last)) {
            chatSince = new Date(last + 1000).toISOString();
            writeChatSince(getProjectNo(), chatSince);
          }
          stopPoll();
          invalidateJobRequest();
          hidePaidOffer();
          chatLog = [];
          renderChatLog();
          renderSuggestions([]);
          setAiStatus('已開新對話，助理不會再參考之前的問答。');
        });
      }
    }

    var promptEl = $('aiPrompt');
    if (promptEl) {
      promptEl.addEventListener('input', autosizePrompt);
      autosizePrompt();
    }

    var fileInput = $('aiFiles');
    if (fileInput) {
      fileInput.addEventListener('change', async function () {
        var files = Array.prototype.slice.call(fileInput.files || []);
        for (var i = 0; i < files.length; i++) {
          if (attachmentCount() >= MAX_ATTACH_TOTAL) {
            setAiStatus('圖＋文件合計最多 5 個', 'err');
            break;
          }
          var f = files[i];
          var isImg = /^image\//.test(f.type || '');
          var docKind = resolveDocKind(f);
          if (isImg) {
            if (f.size > MAX_IMAGE_BYTES) {
              setAiStatus('單張請小於 4MB', 'err');
              continue;
            }
            var imgData = await readFileAsDataUrl(f);
            pendingImages.push({ mime_type: f.type || 'image/jpeg', data: imgData });
            continue;
          }
          if (!docKind) {
            setAiStatus('僅支援圖片、PDF、CSV、xlsx（不收 xlsm）', 'err');
            continue;
          }
          if (f.size > MAX_DOC_BYTES) {
            setAiStatus('單一文件請小於 8MB', 'err');
            continue;
          }
          var docData = await readFileAsDataUrl(f);
          var mime = f.type || (
            docKind === 'pdf' ? 'application/pdf'
              : (docKind === 'csv' ? 'text/csv'
                : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
          );
          pendingDocs.push({
            filename: f.name || ('file.' + docKind),
            mime_type: mime,
            data: docData
          });
        }
        fileInput.value = '';
        renderThumbs();
      });
    }

    var btnSend = $('aiBtnSend');
    if (btnSend) {
      btnSend.addEventListener('click', async function () {
        var session = getSession();
        var projectNo = getProjectNo();
        var engine = ($('aiEngine') && $('aiEngine').value) || 'gemini';
        if (engine === 'grok') {
          setAiStatus('小五郎尚未開放', 'err');
          return;
        }
        var prompt = ($('aiPrompt') && $('aiPrompt').value || '').trim();
        if (!prompt && !pendingImages.length && !pendingDocs.length) {
          setAiStatus('請先打說明或上傳圖片／文件', 'err');
          return;
        }
        if (attachmentCount() > MAX_ATTACH_TOTAL) {
          setAiStatus('圖＋文件合計最多 5 個', 'err');
          return;
        }
        btnSend.disabled = true;
        stopPoll();
        hidePaidOffer();
        var mySeq = bumpRequestSeq();
        currentJobId = '';
        lastPollStatus = '';
        setAiStatus('送出中…');
        try {
          var submitFn = api.aiGatewaySubmit || api.quoteAiSubmit;
          var res = await submitFn.call(api, session, {
            task_action: chatMode ? 'quote.chat' : 'quote.suggest',
            chat_since: chatMode ? chatSince : '',
            provider: engine,
            project_no: projectNo,
            engine: engine,
            prompt: prompt,
            images: pendingImages,
            attachments: pendingDocs,
            draft_revision: getDraftRevision(),
            zone_hint: ($('aiZoneSelect') && $('aiZoneSelect').selectedOptions[0]
              ? $('aiZoneSelect').selectedOptions[0].textContent : '')
          });
          if (mySeq !== requestSeq) return;
          if (res && res.relay_online != null) setRelayBadge(!!res.relay_online);
          if (!res || !res.success) throw new Error((res && res.message) || '送出失敗');
          currentJobId = res.job_id || '';
          if (chatMode) {
            chatLog.push({ role: 'user', text: prompt || '（只附了圖／文件）' });
            renderChatLog();
            if ($('aiPrompt')) {
              $('aiPrompt').value = '';
              autosizePrompt();
            }
          }
          if (res.status === 'done' && (pickSuggestions(res).length || res.raw_text ||
              (res.result && res.result.reply))) {
            stopPoll();
            if (mySeq !== requestSeq) return;
            applyJobResult(res);
            invalidateJobRequest();
          } else {
            setAiStatus(res.message || '已送出，等 AI 回覆（通常約 1 分鐘）…');
            if (currentJobId && mySeq === requestSeq) {
              pollJob(api, session, projectNo, currentJobId, mySeq);
            }
          }
        } catch (e) {
          if (mySeq === requestSeq) setAiStatus((e && e.message) || '送出失敗', 'err');
        } finally {
          btnSend.disabled = false;
        }
      });
    }

    async function runImport(opts) {
      opts = opts || {};
      if (importInFlight) return;
      var items = selectedItems();
      if (!items.length) {
        setAiStatus('請至少勾選一項', 'err');
        return;
      }
      var importItems = buildImportItems(items);
      var plan = planImport(importItems, backendItemZone);
      if (!plan.ok) {
        setAiStatus(plan.message, 'err');
        return;
      }
      var zoneId = plan.zone_id;
      var locked = isDraftLocked(getStaffView());
      if (locked && !opts.openNewVersion) {
        setAiStatus('此版本已鎖定，請按「開新版本後寫入」', 'err');
        return;
      }
      if (typeof api.quoteEditorNewVersion !== 'function') {
        setAiStatus('缺少開新版本 API（quoteEditorNewVersion）', 'err');
        return;
      }
      if (typeof api.quoteAiImport !== 'function') {
        setAiStatus('缺少寫入建議 API（quoteAiImport）', 'err');
        return;
      }
      importInFlight = true;
      updateLockUi(getStaffView());
      try {
        var session = getSession();
        var projectNo = getProjectNo();
        var draftRev = getDraftRevision();
        if (opts.openNewVersion || locked) {
          setAiStatus('開新版本中…');
          // AccountingApi.quoteEditorNewVersion → action quote_editor_new_version
          var nv = await api.quoteEditorNewVersion(session, projectNo, {});
          if (!nv || !nv.success) throw new Error((nv && nv.message) || '開新版本失敗');
          onImported(nv);
          draftRev = (nv.staff && nv.staff.quote && nv.staff.quote.draft_revision != null)
            ? nv.staff.quote.draft_revision
            : getDraftRevision();
          // 仍保持 importInFlight，避免 sync 把按鈕打開造成重複送出
          syncUiFromStaff();
          updateLockUi(getStaffView());
        }
        setAiStatus('寫入草稿中…');
        var res = await api.quoteAiImport(session, {
          project_no: projectNo,
          zone_id: zoneId,
          draft_revision: draftRev,
          import_id: lastResultJobId,
          items: importItems
        });
        var outcome = importOutcome(res);
        if (outcome.remove === null) removeImportedSuggestions(items);
        else if (outcome.remove.length) removeImportedSuggestions(outcome.remove);
        if (outcome.refresh) {
          onImported(outcome.ok ? res : { success: true, staff: res.staff, message: '助理已寫入 ' + res.added + ' 項' });
        }
        setAiStatus(outcome.text, outcome.kind);
        if (outcome.collapse && !chatMode) setPanelExpanded(false);
      } catch (e) {
        var importErr = (e && e.message) || '寫入失敗';
        // 連線中斷時後端可能已經寫好了：不要讓人以為一定沒寫入
        if (/Failed to fetch|NetworkError|Load failed/i.test(importErr)) {
          importErr = '連線中斷，不確定有沒有寫入。請先按「重新載入」看報價裡有沒有這幾項，再決定要不要重按';
        }
        setAiStatus(importErr, 'err');
      } finally {
        importInFlight = false;
        syncUiFromStaff();
        updateLockUi(getStaffView());
      }
    }

    var btnImport = $('aiBtnImport');
    if (btnImport) {
      btnImport.addEventListener('click', function () { runImport({ openNewVersion: false }); });
    }
    var btnImportNew = $('aiBtnImportNewVersion');
    if (btnImportNew) {
      btnImportNew.addEventListener('click', function () { runImport({ openNewVersion: true }); });
    }

    var btnDiscard = $('aiBtnDiscard');
    if (btnDiscard) {
      btnDiscard.addEventListener('click', function () {
        stopPoll();
        invalidateJobRequest();
        hidePaidOffer();
        lastSuggestions = [];
        renderSuggestions([]);
        setAiStatus('已丟棄建議');
      });
    }

    var zoneSelTop = $('aiZoneSelect');
    if (zoneSelTop) zoneSelTop.addEventListener('change', refreshRowZones);

    syncUiFromStaff();

    var statusFn = api.aiGatewayStatus || api.quoteAiStatus;
    statusFn.call(api, getSession(), { project_no: getProjectNo() }).then(function (res) {
      if (res && res.relay_online != null) setRelayBadge(!!res.relay_online);
    }).catch(function () {
      setRelayBadge(false);
    });

    return {
      syncZones: function () { syncUiFromStaff(); },
      syncEditable: function () { syncUiFromStaff(); },
      stop: stopPoll
    };
  }

  root.QuoteEditorAi = {
    bind: bind,
    /** 純函式，給測試用 */
    _helpers: {
      resolveSuggestionZone: resolveSuggestionZone,
      suggestionNotes: suggestionNotes,
      buildImportItems: buildImportItems,
      paidOfferText: paidOfferText,
      isChatModeUrl: isChatModeUrl,
      planImport: planImport,
      importOutcome: importOutcome,
      canOfferPaid: canOfferPaid,
      assignZones: assignZones,
      suggestionRowHtml: suggestionRowHtml
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
