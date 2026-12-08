/**
 * GB-35：報價編輯頁右側 AI 助理欄（訂閱中繼／建議勾選匯入）
 */
(function (root) {
  var pollTimer = null;
  var pendingImages = [];
  var lastSuggestions = [];
  var currentJobId = '';
  /** 請求序號：丟棄／重送後遞增，擋掉晚到結果 */
  var requestSeq = 0;
  var lastPollStatus = '';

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
      el.textContent = '中繼站在線';
      el.className = 'ai-relay ok';
    } else {
      el.textContent = '中繼站離線';
      el.className = 'ai-relay offline';
    }
  }

  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('讀圖失敗')); };
      reader.readAsDataURL(file);
    });
  }

  function renderThumbs() {
    var box = $('aiThumbs');
    if (!box) return;
    if (!pendingImages.length) {
      box.innerHTML = '';
      return;
    }
    box.innerHTML = pendingImages.map(function (im, i) {
      return '<div class="ai-thumb"><img alt="上傳預覽" src="' + escapeHtml(im.data) +
        '" /><button type="button" data-i="' + i + '" class="ghost ai-thumb-x">移除</button></div>';
    }).join('');
    box.querySelectorAll('.ai-thumb-x').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var i = Number(btn.getAttribute('data-i'));
        pendingImages.splice(i, 1);
        renderThumbs();
      });
    });
  }

  function renderSuggestions(list, opts) {
    opts = opts || {};
    lastSuggestions = list || [];
    var box = $('aiSuggestBox');
    if (!box) return;
    if (opts.raw_text && !lastSuggestions.length) {
      box.innerHTML = '<p class="hint">模型輸出格式無法解析，僅顯示原文（不會寫入草稿）：</p>' +
        '<pre class="ai-raw">' + escapeHtml(opts.raw_text) + '</pre>';
      return;
    }
    if (!lastSuggestions.length) {
      box.innerHTML = '<p class="hint">尚無建議。送出圖／文字後會出現在這裡。</p>';
      return;
    }
    // 建議預設不打勾，避免誤匯入
    box.innerHTML = lastSuggestions.map(function (it, i) {
      return '<label class="ai-suggest-row">' +
        '<input type="checkbox" data-i="' + i + '" />' +
        '<span class="ai-suggest-main">' +
        '<strong>' + escapeHtml(it.tab || '') + '</strong> ' +
        escapeHtml(it.item || '') +
        '　' + escapeHtml(String(it.qty)) + escapeHtml(it.unit || '') +
        '　單價 ' + escapeHtml(String(it.unit_price || 0)) +
        (it.note ? '<br/><span class="hint">' + escapeHtml(it.note) + '</span>' : '') +
        '</span></label>';
    }).join('');
  }

  function removeImportedSuggestions(imported) {
    imported = imported || [];
    if (!imported.length) {
      lastSuggestions = [];
      renderSuggestions([]);
      return;
    }
    lastSuggestions = lastSuggestions.filter(function (s) {
      return !imported.some(function (it) {
        return String(it.tab || '') === String(s.tab || '') &&
          String(it.item || '') === String(s.item || '') &&
          Number(it.qty) === Number(s.qty) &&
          Number(it.unit_price) === Number(s.unit_price);
      });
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
      setAiStatus('輸出格式無法解析，已顯示原文（未寫入）', 'err');
      return;
    }
    renderSuggestions(suggestions);
    setAiStatus(
      fallbackMsg ||
      ((res.job && res.job.fallback_used) || res.fallback_used
        ? '已用備援完成。請勾選後確認寫入草稿。'
        : '建議已就緒。請勾選後確認寫入草稿。'),
      'ok'
    );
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
    }).join('') || '<option value=\"\">尚無空間</option>';
    if (prev) sel.value = prev;
  }

  function stopPoll() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  async function pollJob(api, session, projectNo, jobId, seq) {
    stopPoll();
    var tries = 0;
    lastPollStatus = '';
    pollTimer = setInterval(async function () {
      if (!isCurrentRequest(jobId, seq)) {
        stopPoll();
        return;
      }
      tries += 1;
      if (tries > 90) {
        stopPoll();
        if (isCurrentRequest(jobId, seq)) setAiStatus('等候逾時，可再按送出或稍後重試', 'err');
        return;
      }
      try {
        // running 期間不可觸發付費備援；僅 queued／failed／offline_waiting 才 try_fallback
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
          return;
        }
        var st = res.status || (res.job && res.job.status) || '';
        lastPollStatus = st;
        if (st === 'done') {
          stopPoll();
          if (!isCurrentRequest(jobId, seq)) return;
          applyJobResult(res);
        } else if (st === 'failed') {
          stopPoll();
          if (!isCurrentRequest(jobId, seq)) return;
          setAiStatus((res.error || (res.job && res.job.error_message)) || '處理失敗', 'err');
        } else if (st === 'offline_waiting') {
          setAiStatus('中繼站離線，已排隊等候…', 'err');
        } else {
          setAiStatus('處理中（' + (st || 'queued') + '）…');
        }
      } catch (e) {
        if (!isCurrentRequest(jobId, seq)) return;
        setAiStatus((e && e.message) || '輪詢失敗', 'err');
      }
    }, 4000);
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

    var fileInput = $('aiFiles');
    if (fileInput) {
      fileInput.addEventListener('change', async function () {
        var files = Array.prototype.slice.call(fileInput.files || []);
        for (var i = 0; i < files.length && pendingImages.length < 5; i++) {
          var f = files[i];
          if (!/^image\//.test(f.type || '')) continue;
          if (f.size > 4 * 1024 * 1024) {
            setAiStatus('單張請小於 4MB', 'err');
            continue;
          }
          var data = await readFileAsDataUrl(f);
          pendingImages.push({ mime_type: f.type || 'image/jpeg', data: data });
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
        if (!prompt && !pendingImages.length) {
          setAiStatus('請先打說明或上傳圖片', 'err');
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
            applyJobResult(res, res.fallback_used
              ? '中繼離線，已用備援。請勾選後確認寫入草稿。'
              : '');
          } else {
            setAiStatus(res.message || '已送出，等候中繼…');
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

    var btnImport = $('aiBtnImport');
    if (btnImport) {
      btnImport.addEventListener('click', async function () {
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
        btnImport.disabled = true;
        setAiStatus('寫入草稿中…');
        try {
          var res = await api.quoteAiImport(getSession(), {
            project_no: getProjectNo(),
            zone_id: zoneId,
            draft_revision: getDraftRevision(),
            items: items
          });
          if (!res || !res.success) {
            if (res && res.conflict) throw new Error((res.message || '版本衝突') + '（請重新載入）');
            // 部分成功：清掉已寫入項目
            if (res && res.items && res.items.length) {
              removeImportedSuggestions(res.items);
            }
            throw new Error((res && res.message) || '寫入失敗');
          }
          removeImportedSuggestions(items);
          setAiStatus(res.message || '已寫入草稿', 'ok');
          onImported(res);
        } catch (e) {
          setAiStatus((e && e.message) || '寫入失敗', 'err');
        } finally {
          btnImport.disabled = false;
        }
      });
    }

    var btnDiscard = $('aiBtnDiscard');
    if (btnDiscard) {
      btnDiscard.addEventListener('click', function () {
        stopPoll();
        bumpRequestSeq();
        currentJobId = '';
        lastPollStatus = '';
        lastSuggestions = [];
        renderSuggestions([]);
        setAiStatus('已丟棄建議');
      });
    }

    // 初次探心跳
    var statusFn = api.aiGatewayStatus || api.quoteAiStatus;
    statusFn.call(api, getSession(), { project_no: getProjectNo() }).then(function (res) {
      if (res && res.relay_online != null) setRelayBadge(!!res.relay_online);
    }).catch(function () {
      setRelayBadge(false);
    });

    return {
      syncZones: function () { zoneOptions(getStaffView()); },
      stop: stopPoll
    };
  }

  root.QuoteEditorAi = { bind: bind };
})(typeof window !== 'undefined' ? window : globalThis);
