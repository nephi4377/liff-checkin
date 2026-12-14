/**
 * GB-35：報價編輯頁右側 AI 助理欄（訂閱中繼／建議勾選匯入）
 * 預設收合；鎖定版本時提前提示並可「開新版本後寫入」。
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
    if (isFallback && usedL !== 'agy') {
      return '建議已就緒（由 ' + label + ' 備援回覆）。請勾選後確認寫入草稿。';
    }
    return '建議已就緒（由 ' + label + ' 回覆）。請勾選後確認寫入草稿。';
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
      box.innerHTML = '<p class="hint">尚無建議。送出圖／文字後會出現在這裡。</p>';
      return;
    }
    var bulk = '<div class="row ai-bulk-row" style="margin:0 0 0.3rem">' +
      '<button type="button" class="ghost" data-ai-check="all">全選</button>' +
      '<button type="button" class="ghost" data-ai-check="none">全不選</button>' +
      '<span class="hint">共 ' + lastSuggestions.length + ' 項，勾選要寫入的</span></div>';
    box.innerHTML = bulk + lastSuggestions.map(function (it, i) {
      return '<label class="ai-suggest-row">' +
        '<input type="checkbox" data-i="' + i + '" data-sid="' + escapeHtml(it.suggestion_id) + '" />' +
        '<span class="ai-suggest-main">' +
        '<strong>' + escapeHtml(it.tab || '') + '</strong> ' +
        escapeHtml(it.item || '') +
        '　' + escapeHtml(String(it.qty)) + escapeHtml(it.unit || '') +
        '　單價 ' + escapeHtml(String(it.unit_price || 0)) +
        (it.note ? '<br/><span class="hint">' + escapeHtml(it.note) + '</span>' : '') +
        '</span></label>';
    }).join('');
    box.querySelectorAll('[data-ai-check]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var on = btn.getAttribute('data-ai-check') === 'all';
        box.querySelectorAll('input[type="checkbox"][data-i]').forEach(function (cb) { cb.checked = on; });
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

  function applyJobResult(res, fallbackMsg) {
    if (!res) return;
    var parseOk = res.parse_ok !== false && !(res.job && res.job.parse_ok === false);
    var suggestions = pickSuggestions(res);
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
        if (st === 'done') {
          if (!isCurrentRequest(jobId, seq)) return;
          applyJobResult(res);
          invalidateJobRequest();
          return;
        }
        if (st === 'failed') {
          if (!isCurrentRequest(jobId, seq)) return;
          setAiStatus((res.error || (res.job && res.job.error_message)) || '處理失敗', 'err');
          invalidateJobRequest();
          return;
        }
        if (st === 'offline_waiting') {
          setAiStatus('公司那台 AI 電腦目前離線，已排隊，它上線後會自動處理（' + waited() + '）。不想等可按「丟棄」。', 'err');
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
        var mySeq = bumpRequestSeq();
        currentJobId = '';
        lastPollStatus = '';
        setAiStatus('送出中…');
        try {
          var submitFn = api.aiGatewaySubmit || api.quoteAiSubmit;
          var res = await submitFn.call(api, session, {
            task_action: 'quote.suggest',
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
          if (res.status === 'done' && (pickSuggestions(res).length || res.raw_text)) {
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
      var zoneId = ($('aiZoneSelect') && $('aiZoneSelect').value) || '';
      if (!zoneId) {
        setAiStatus('請先選擇要寫入的空間（或先在左側加空間）', 'err');
        return;
      }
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
          items: items
        });
        if (!res || !res.success) {
          if (res && res.items && res.items.length) {
            removeImportedSuggestions(res.items);
          }
          if (res && res.conflict) throw new Error((res.message || '版本衝突') + '（請重新載入）');
          throw new Error((res && res.message) || '寫入失敗');
        }
        removeImportedSuggestions(items);
        setAiStatus(res.message || '已寫入草稿', 'ok');
        onImported(res);
        setPanelExpanded(false);
      } catch (e) {
        setAiStatus((e && e.message) || '寫入失敗', 'err');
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
        lastSuggestions = [];
        renderSuggestions([]);
        setAiStatus('已丟棄建議');
      });
    }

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

  root.QuoteEditorAi = { bind: bind };
})(typeof window !== 'undefined' ? window : globalThis);
