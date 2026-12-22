/**
 * QUOTE-EDITOR-3 主控台編輯頁（豪哥：可編輯／工種／附加自填／客人無單價）
 */
(function () {
  var session = null;
  var projectNo = '';
  var staffView = null;
  var busy = false;
  var tradeTabs = [];
  var addonParentId = '';
  var PENDING_ZONE_ID = '__qe_pending_zone__';
  var DEFAULT_ZONE_NAME = '未分區';
  var ensureZoneInflight = null;
  var quoteAiApi = null;

  function $(id) { return document.getElementById(id); }
  function qs(name) {
    try { return new URLSearchParams(location.search).get(name) || ''; }
    catch (e) { return ''; }
  }

  /**
   * GB-48 試用連結：網址加 &trial=edit 才啟用新的編輯規則
   * （加購只認「＋加購」、每列帶固定編號防重複、工種細項一次載完）。
   * 沒帶就完全照現用版本，做法和 &layout=wide 一樣。
   */
  function editTrial_() {
    return qs('trial') === 'edit';
  }

  function setStatus(msg, kind) {
    var el = $('statusLine');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'status' + (kind ? ' ' + kind : '');
  }

  var restoreDecided_ = false;
  var discardLocalDraft_ = false;
  var skipPersistForRestore_ = false;
  var restoreChoicePending_ = false;
  var restoreHold_ = false;
  var SYNC_LABEL = {
    unsynced: '未同步草稿',
    syncing: '同步中',
    synced: '已同步',
    failed: '同步失敗'
  };

  var syncStateNow_ = '';

  function setSyncState_(state, detail) {
    var el = $('syncState');
    var gridUi = window.QuoteEditorGridUi;
    if (state === 'synced' && feeEditSeq_ !== feeSavedSeq_) {
      state = 'unsynced';
      detail = detail || '扣費還沒存';
    }
    if (state === 'synced' && gridUi && gridUi.hasUnsyncedLocal && gridUi.hasUnsyncedLocal()) {
      state = syncStateNow_ === 'failed' ? 'failed' : 'unsynced';
      detail = detail || '還有列沒存';
    }
    syncStateNow_ = state;
    if (el) {
      el.textContent = (SYNC_LABEL[state] || state || '') + (detail ? '：' + detail : '');
      el.className = 'status' + (state === 'failed' ? ' err' : (state === 'synced' ? ' ok' : ''));
    }
    var retry = $('btnRetrySync');
    if (retry) retry.hidden = state !== 'failed';
  }

  function showRestoreOffer_(all) {
    var box = $('restoreBox');
    if (!box || restoreDecided_) return;
    restoreChoicePending_ = true;
    box.hidden = false;
    var when = all && all.saved_at ? String(all.saved_at) : '';
    var hint = $('restoreHint');
    if (hint) {
      hint.textContent = '這台留著還沒同步完的草稿' +
        (when ? '（' + when + '）' : '') +
        (all && all.source_revision != null ? '，當時版本號 ' + all.source_revision : '') +
        '。要恢復還是放棄？';
    }
  }

  function hideRestoreOffer_() {
    var box = $('restoreBox');
    if (box) box.hidden = true;
  }

  function exportInspection_() {
    var grid = window.QuoteEditorGrid;
    var ui = window.QuoteEditorGridUi;
    if (!grid || !grid.inspectionHandoff) return;
    var rows = ui && ui.peekUnifiedRows ? ui.peekUnifiedRows() : [];
    var quote = (staffView && staffView.quote) || {};
    var unsyncedExport = !!(ui && ui.hasUnsyncedLocal && ui.hasUnsyncedLocal());
    var payload = (staffView && staffView.inspection_handoff) || grid.inspectionHandoff(quote, rows);
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'quote-inspection-' + (projectNo || 'quote') + '.json';
    a.click();
    setStatus(unsyncedExport
      ? '已下載驗收對照檔，但還有沒存進報價的列。存完再下載一次。'
      : '已下載驗收對照檔（不含成本）。已驗收的紀錄之後匯入時不會被蓋掉。', unsyncedExport ? 'err' : 'ok');
  }

  function money(n) {
    return (Number(n) || 0).toLocaleString('zh-TW');
  }

  function setBusy(on) {
    busy = !!on;
    ['btnAddZone', 'btnSearch', 'btnPreflight', 'btnPrint', 'btnExportPdf', 'btnExportExcel', 'btnRefresh',
      'btnSaveFees', 'btnSend', 'btnApprove', 'btnNewVersion', 'btnAddCustom', 'btnSaveCustom',
      'btnRetrySync', 'btnExportInspection', 'btnRestoreDraft', 'btnDiscardDraft'].forEach(function (id) {
      var b = $(id);
      if (b) b.disabled = busy;
    });
  }

  function statusLabel(st) {
    var map = {
      draft: '草稿',
      pending_approval: '待核准',
      sent: '已核准（客人可見）',
      confirmed: '客人已確認'
    };
    return map[st] || st || '—';
  }

  function draftRevision_() {
    var q = staffView && staffView.quote;
    return q && q.draft_revision != null ? q.draft_revision : 1;
  }

  /** 查詢確認中間沒有別人改過時，才收下這個版本號，後面的刪除才不會拿舊號被擋。 */
  function adoptDraftRevision_(rev) {
    if (rev == null || !staffView || !staffView.quote) return;
    var got = Number(rev);
    var cur = Number(draftRevision_());
    if (!isFinite(got) || !isFinite(cur) || got <= cur) return;
    staffView.quote.draft_revision = got;
  }

  function lookedUpLines_(zones) {
    var out = [];
    (zones || []).forEach(function (zone) {
      var zid = zone && zone.zone_id;
      ((zone && zone.lines) || []).forEach(function (line) {
        if (!line) return;
        out.push({
          line_id: line.line_id,
          zone_id: zid,
          client_line_key: line.client_line_key || '',
          item: line.item || '',
          qty: line.qty,
          unit_price: line.unit_price,
          internal_note: line.internal_note || '',
          customer_note: line.customer_note || ''
        });
        (line.addons || []).forEach(function (addon) {
          if (!addon) return;
          out.push({
            line_id: addon.line_id,
            zone_id: zid,
            client_line_key: addon.client_line_key || '',
            item: addon.item || '',
            qty: addon.qty,
            unit_price: addon.unit_price,
            internal_note: addon.internal_note || '',
            customer_note: addon.customer_note || ''
          });
        });
      });
    });
    return out;
  }

  var requestSeq_ = 0;
  var pendingRequestIds_ = {};
  function nextRequestId_() {
    requestSeq_ += 1;
    return 'qe-' + Date.now() + '-' + requestSeq_;
  }

  function requestIdFor_(key, content) {
    if (!key) return nextRequestId_();
    var slot = pendingRequestIds_[key];
    if (!slot || slot.content !== String(content || '')) {
      slot = { content: String(content || ''), id: nextRequestId_() };
      pendingRequestIds_[key] = slot;
    }
    return slot.id;
  }

  function forgetRequestId_(key) {
    if (key) delete pendingRequestIds_[key];
  }

  function withDraftRevision_(payload, key) {
    payload = payload || {};
    payload.draft_revision = draftRevision_();
    if (!payload.request_id) {
      var stamp = Object.assign({}, payload);
      delete stamp.draft_revision;
      delete stamp.request_id;
      payload.request_id = requestIdFor_(key, JSON.stringify(stamp));
    }
    return payload;
  }

  /**
   * 試用：所有寫進報價的請求排成一條隊，一個回來才送下一個，而且送出前才讀最新版本號。
   * 現用版同時送「扣費」和「明細」時，後送的那個拿著舊版本號，會被誤判成「別人改過」而沒存進去。
   */
  var CONFLICT_MSG = '別人剛改過這份報價，這次沒有存進去。請按下方「重新載入」：你剛改的會留在畫面上，載入後自動補存。';

  var writeChain_ = Promise.resolve();
  function writeCall_(fn) {
    if (restoreChoicePending_) {
      return Promise.resolve({
        success: false,
        message: '請先選要恢復還是放棄這台的草稿，再存檔。'
      });
    }
    var run = writeChain_.then(function () {
      if (restoreChoicePending_) {
        return {
          success: false,
          message: '請先選要恢復還是放棄這台的草稿，再存檔。'
        };
      }
      var sentRev = Number(draftRevision_());
      return fn().then(function (res) {
        var got = res && res.staff && res.staff.quote && res.staff.quote.draft_revision;
        // 重送若帶回比「自己這次應有的版本」更新的內容，代表中間別人改過。
        // 不可收下新版本號，否則畫面上沒有的列會被當成刪除送出。
        if (res && res.success && got != null && isFinite(sentRev) && Number(got) > sentRev + 1) {
          return {
            success: false,
            conflict: true,
            retryable: false,
            message: CONFLICT_MSG,
            draft_revision: Number(got)
          };
        }
        // 重新載入後頁面已是較新版本。較晚才回來的舊回應不能把畫面退回舊內容，
        // 否則會誤報別人剛改過，而且之後的存檔都會被退回。
        var nowRev = Number(draftRevision_());
        if (res && res.success && got != null && isFinite(nowRev) && Number(got) < nowRev) {
          var kept = {};
          Object.keys(res).forEach(function (k) { if (k !== 'staff') kept[k] = res[k]; });
          return kept;
        }
        // 先記下新版本號，隊伍裡下一個請求才不會拿舊的
        if (res && res.staff && res.staff.quote) staffView = res.staff;
        return res;
      });
    });
    writeChain_ = run.then(function () {}, function () {});
    return run;
  }

  var conflictPending_ = false;

  function handleConflict_(res) {
    if (res && res.conflict) {
      conflictPending_ = true;
      pendingRequestIds_ = {};
      setStatus(CONFLICT_MSG, 'err');
      return true;
    }
    return false;
  }

  /** 存檔失敗的錯誤：標出是「別人先改過」還是「後端明確拒絕」（後者才適合自動再試） */
  function opError_(res, fallback) {
    var conflict = !!(res && res.conflict);
    var err = new Error(conflict ? CONFLICT_MSG : ((res && res.message) || fallback));
    if (conflict) err.conflict = true;
    else if (res && res.success === false) err.rejected = true;
    if (res && res.retryable) err.retryable = true;
    if (!res) err.retryable = true;
    return err;
  }

  /** 表格上還沒存進報價的東西：回傳要給人看的一句話，沒有就回空字串 */
  async function unsavedGridProblem_() {
    var gridUi = window.QuoteEditorGridUi;
    if (restoreChoicePending_) return '請先選要恢復還是放棄這台的草稿，再送出。';
    if (!gridUi) return '';
    if (staffView && staffView.editable === false) return '';
    if (feeEditSeq_ !== feeSavedSeq_) {
      return '扣費還沒存進報價。請等上方顯示「已自動暫存」後再按一次。';
    }
    if (gridUi.flushNow) await gridUi.flushNow(45000);
    if (ensureZoneInflight || (gridUi.hasPendingWrites && gridUi.hasPendingWrites())) {
      return '還在存檔中，請等上方顯示「已自動暫存」後再按一次。';
    }
    if (gridUi.pendingDeletes && gridUi.pendingDeletes().length) {
      return '有列只在這台拿掉，還沒從報價刪除，先不要送出。';
    }
    var rows = gridUi.peekUnifiedRows ? (gridUi.peekUnifiedRows() || []) : [];
    var missing = (window.QuoteEditorGrid && QuoteEditorGrid.incompleteMessage)
      ? QuoteEditorGrid.incompleteMessage(rows) : '';
    if (missing) return missing;
    var conflictMsg = (window.QuoteEditorGrid && QuoteEditorGrid.fieldConflictMessage)
      ? QuoteEditorGrid.fieldConflictMessage(rows) : '';
    if (conflictMsg) return conflictMsg;
    var unsaved = rows.filter(function (row) {
      return row && String(row.item || '').trim() && (row.dirty || !row.line_id);
    });
    if (unsaved.length) {
      return '畫面上有 ' + unsaved.length + ' 列（例如「' + String(unsaved[0].item || '').trim() +
        '」）還沒存進報價，客人會看不到或看到舊的。請看上方訊息處理，或按「重新載入」後再試。';
    }
    if (gridUi.hasUnsavedLayout && gridUi.hasUnsavedLayout()) {
      return '剛調整的順序或搬移還沒存進報價。請等上方顯示「已自動暫存」後再按一次，或按「重新載入」。';
    }
    return '';
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function feeServerText_(fees, key) {
    if (key === 'quote_date') {
      return String((staffView && staffView.quote && staffView.quote.quote_date) || '');
    }
    return String(fees && fees[key] != null ? fees[key] : 0);
  }

  /** 空白扣費和 0 是同一個數字。清空後存成 0，不能一直當成這台還沒改完。 */
  function feeTextSame_(a, b, key) {
    var sa = String(a == null ? '' : a).trim();
    var sb = String(b == null ? '' : b).trim();
    if (key === 'quote_date') return sa === sb;
    if (sa === '') sa = '0';
    if (sb === '') sb = '0';
    return sa === sb;
  }

  function rememberFeeBaseline_() {
    var fees = (staffView && staffView.quote && staffView.quote.fees_received) || {};
    feeBaseline_.measure = feeServerText_(fees, 'measure');
    feeBaseline_.startup = feeServerText_(fees, 'startup');
    feeBaseline_.planning = feeServerText_(fees, 'planning');
    feeBaseline_.quote_date = feeServerText_(fees, 'quote_date');
  }

  function fillFeesFromStaff() {
    var fees = (staffView && staffView.quote && staffView.quote.fees_received) || {};
    feeSameFieldConflict_ = false;
    feeConflictNote_ = '';
    // 第一次載入一律用後端值。瀏覽器可能先把舊表單填回來，不能當成這台改過。
    if (!feesLoadedOnce_) {
      [['measure', 'feeMeasure'], ['startup', 'feeStartup'], ['planning', 'feePlanning']].forEach(function (pair) {
        var el = $(pair[1]);
        if (!el) return;
        var serverVal = feeServerText_(fees, pair[0]);
        if (!feeDirty_[pair[0]]) el.value = serverVal;
        feeBaseline_[pair[0]] = serverVal;
      });
      if ($('quoteDate')) {
        var firstDate = feeServerText_(fees, 'quote_date');
        if (!feeDirty_.quote_date) $('quoteDate').value = firstDate;
        feeBaseline_.quote_date = firstDate;
      }
      feesLoadedOnce_ = true;
      return;
    }
    // 只留這台改過的扣費欄。沒改的欄位改用後端最新值，重新載入後補存才不會蓋掉別人的扣費。
    [['measure', 'feeMeasure'], ['startup', 'feeStartup'], ['planning', 'feePlanning']].forEach(function (pair) {
      var el = $(pair[1]);
      if (!el) return;
      var serverVal = feeServerText_(fees, pair[0]);
      // 打過字，或畫面上的數字已經和上次載入時不同，都算這台改過
      var localChanged = feeDirty_[pair[0]] || !feeTextSame_(el.value, feeBaseline_[pair[0]], pair[0]);
      if (localChanged) {
        if (!feeTextSame_(feeBaseline_[pair[0]], serverVal, pair[0]) && !feeTextSame_(el.value, serverVal, pair[0])) {
          feeSameFieldConflict_ = true;
          feeConflictNote_ += (feeConflictNote_ ? '；' : '') + feeFieldLabel_(pair[0]) + '同事是 ' + serverVal + '，這台是 ' + (String(el.value).trim() === '' ? '0' : el.value);
        }
        return;
      }
      el.value = serverVal;
      feeBaseline_[pair[0]] = serverVal;
    });
    if ($('quoteDate')) {
      var serverDate = feeServerText_(fees, 'quote_date');
      var dateEl = $('quoteDate');
      var dateChanged = feeDirty_.quote_date || String(dateEl.value) !== String(feeBaseline_.quote_date);
      if (dateChanged) {
        if (String(feeBaseline_.quote_date) !== serverDate && String(dateEl.value) !== serverDate) {
          feeSameFieldConflict_ = true;
          feeConflictNote_ += (feeConflictNote_ ? '；' : '') + '報價日期同事是 ' + serverDate + '，這台是 ' + dateEl.value;
        }
      } else {
        dateEl.value = serverDate;
        feeBaseline_.quote_date = serverDate;
      }
    }
  }

  function feeFieldLabel_(key) {
    if (key === 'measure') return '丈量費';
    if (key === 'startup') return '啟動金';
    if (key === 'planning') return '規劃費';
    return key;
  }

  function feeConflictMessage_() {
    return '別人也改了同一筆扣費。' + (feeConflictNote_ ? feeConflictNote_ + '。' : '') +
      '請先核對，再按「儲存扣費」。';
  }

  function fillCustomParentOptions(preferZoneId) {
    var sel = $('customParent');
    if (!sel) return;
    var zones = (staffView && staffView.quote && staffView.quote.zones) || [];
    var zoneId = preferZoneId || ($('zoneSelect') && $('zoneSelect').value) || '';
    var zone = zones.filter(function (z) { return String(z.zone_id) === String(zoneId); })[0];
    var opts = ['<option value=\"\">掛在空間（主項）</option>'];
    if (zone) {
      (zone.lines || []).forEach(function (ln) {
        if (ln.is_cabinet || /櫃/.test(String(ln.item || ''))) {
          opts.push('<option value=\"' + escapeHtml(ln.line_id) + '\">附加於：' + escapeHtml(ln.item) + '</option>');
        }
      });
    }
    var prev = sel.value || addonParentId || '';
    sel.innerHTML = opts.join('');
    if (prev) sel.value = prev;
  }

  function renderVersions() {
    var box = $('versionsBox');
    if (!box) return;
    var list = (staffView && staffView.versions) || [];
    var q = staffView && staffView.quote || {};
    if (!list.length) {
      box.textContent = '尚無版本紀錄';
      return;
    }
    box.innerHTML = '<table><thead><tr><th>版本</th><th>狀態</th><th>含稅</th><th>應付</th><th>更新</th><th>操作</th></tr></thead><tbody>' +
      list.map(function (v) {
        var copy = v.quote_id && v.quote_id !== q.quote_id
          ? '<button type="button" class="ghost" data-copy-version="' + escapeHtml(v.quote_id) +
            '" data-source-version="' + escapeHtml(String(v.version)) + '">複製為新版</button>' : '';
        return '<tr><td>v' + escapeHtml(String(v.version)) + '</td><td>' + escapeHtml(statusLabel(v.status)) +
          '</td><td>' + money(v.with_tax) + '</td><td>' + money(v.payable) + '</td><td>' +
          escapeHtml(String(v.updated_at || '').slice(0, 16)) + '</td><td>' + copy + '</td></tr>';
      }).join('') + '</tbody></table>';
    Array.from(box.querySelectorAll('[data-copy-version]')).forEach(function (btn) {
      btn.onclick = function () { newVersion(btn.dataset.copyVersion, btn.dataset.sourceVersion); };
    });
  }

  function lineEditRow(ln, isAddon) {
    var cls = isAddon ? ' class=\"addon\"' : '';
    return '<tr' + cls + ' data-line=\"' + escapeHtml(ln.line_id) + '\">' +
      '<td><input data-f=\"item\" value=\"' + escapeHtml(ln.item) + '\" style=\"width:100%\" />' +
      '<div class=\"hint\">' + (ln.custom ? '自訂' : escapeHtml(ln.tab || '')) +
      (ln.is_cabinet ? '｜櫃子小計 ' + money(ln.line_subtotal) : '') + '</div>' +
      '<input data-f=\"note\" value=\"' + escapeHtml(ln.note || '') + '\" placeholder=\"說明／規格／材質／色號\" style=\"width:100%;margin-top:0.2rem\" /></td>' +
      '<td><input data-f=\"unit\" value=\"' + escapeHtml(ln.unit) + '\" style=\"width:4rem\" /></td>' +
      '<td><input data-f=\"qty\" type=\"number\" value=\"' + escapeHtml(String(ln.qty)) + '\" style=\"width:4.5rem\" /></td>' +
      '<td><input data-f=\"unit_price\" type=\"number\" value=\"' + escapeHtml(String(ln.unit_price)) + '\" style=\"width:5.5rem\" /></td>' +
      '<td>' + money(ln.amount) +
      '<div class=\"row\" style=\"margin:0.25rem 0 0\">' +
      '<input data-f=\"price_override_reason\" placeholder=\"改價原因\" value=\"' + escapeHtml(ln.price_override_reason || '') + '\" style=\"min-width:6rem;flex:1\" />' +
      '<button type=\"button\" class=\"ghost btn-save-line\" data-id=\"' + escapeHtml(ln.line_id) + '\">存</button>' +
      (ln.is_cabinet
        ? '<button type=\"button\" class=\"ghost btn-addon-hang\" data-id=\"' + escapeHtml(ln.line_id) + '\">掛附加</button>' +
          '<button type=\"button\" class=\"ghost btn-addon-custom\" data-id=\"' + escapeHtml(ln.line_id) + '\">自填附加</button>'
        : '') +
      '</div></td></tr>';
  }

  /** 空間內主項依工種分組（附加項跟在所屬櫃體下） */
  function groupLinesByTrade(lines) {
    var order = [];
    var map = {};
    (lines || []).forEach(function (ln) {
      var tab = String(ln.tab || '其他').trim() || '其他';
      if (!map[tab]) {
        map[tab] = [];
        order.push(tab);
      }
      map[tab].push(ln);
    });
    return order.map(function (tab) { return { tab: tab, lines: map[tab] }; });
  }

  function quoteZones_() {
    return (staffView && staffView.quote && staffView.quote.zones) || [];
  }

  function renderZones(preserveRows) {
    var box = $('zonesBox');
    if (!box) return;
    var sel = $('zoneSelect');
    var zones = quoteZones_();
    if (sel) {
      var prevZone = sel.value || '';
      sel.innerHTML = zones.map(function (z) {
        return '<option value=\"' + String(z.zone_id).replace(/\"/g, '') + '\">' + escapeHtml(z.name) + '</option>';
      }).join('') || '<option value=\"\">（尚未新增空間）</option>';
      if (prevZone) {
        var still = zones.some(function (z) { return String(z.zone_id) === String(prevZone); });
        if (still) sel.value = prevZone;
      }
    }
    if ($('customParent')) fillCustomParentOptions(sel && sel.value);

    if (window.QuoteEditorGridUi) QuoteEditorGridUi.clearTotals();
    var displayZones = zones.length ? zones : [{
      zone_id: PENDING_ZONE_ID,
      name: DEFAULT_ZONE_NAME,
      lines: [],
      _pending: true
    }];
    // 自動暫存回來時沿用同一張表：整張拆掉重建會把游標踢出格子、打到一半的字不見
    if (preserveRows && window.QuoteEditorGridUi && QuoteEditorGridUi.syncUnifiedFromServer &&
        box.querySelector('[data-unified-sheet]') &&
        QuoteEditorGridUi.syncUnifiedFromServer(displayZones, gridContext())) {
      return;
    }
    box.innerHTML = '<div class=\"card\"><div class=\"zone-title\">報價工項（單表）' +
      ' <span class=\"hint\" data-sheet-sub></span></div>' +
      '<div class=\"sheet-host\" data-unified-sheet></div></div>';
    if (!window.QuoteEditorGridUi || !QuoteEditorGridUi.mountUnified) return;
    var host = box.querySelector('[data-unified-sheet]');
    if (host) QuoteEditorGridUi.mountUnified(host, displayZones, gridContext(), preserveRows);
  }

  function patchZoneCardDom(oldZoneId, newZone) {
    var esc = String(oldZoneId).replace(/\"/g, '');
    var card = document.querySelector('[data-zone-card=\"' + esc + '\"]');
    if (!card) return;
    card.setAttribute('data-zone-card', String(newZone.zone_id));
    var host = card.querySelector('[data-zone-host]');
    if (host) host.setAttribute('data-zone-host', String(newZone.zone_id));
    var title = card.querySelector('.zone-title');
    if (title) {
      var sub = title.querySelector('[data-zone-sub]');
      title.textContent = '';
      title.appendChild(document.createTextNode(newZone.name + ' '));
      if (sub) title.appendChild(sub);
      else {
        var span = document.createElement('span');
        span.className = 'hint';
        span.setAttribute('data-zone-sub', String(newZone.zone_id));
        title.appendChild(span);
      }
    }
  }

  async function ensureZoneForRow(row) {
    if (!row) return '';
    var zid = String(row.zone_id || '').trim();
    if (zid && zid !== PENDING_ZONE_ID && zid !== '__qe_new_zone__') return zid;
    var zones = quoteZones_();
    var existing = zones.filter(function (z) { return z.name === DEFAULT_ZONE_NAME; })[0];
    if (existing) {
      row.zone_id = existing.zone_id;
      return existing.zone_id;
    }
    return createDefaultZone_(row);
  }

  async function createDefaultZone_(row) {
    if (staffView && staffView.local_fixture) {
      var localId = 'z-local-default';
      var localZone = { zone_id: localId, name: DEFAULT_ZONE_NAME, lines: [] };
      staffView.quote.zones = [localZone];
      if (window.QuoteEditorGridUi && QuoteEditorGridUi.migrateDraftZone) {
        QuoteEditorGridUi.migrateDraftZone(gridContext(), PENDING_ZONE_ID, localId);
      }
      if (row) row.zone_id = localId;
      if (QuoteEditorGridUi.syncZonesFromStaff) QuoteEditorGridUi.syncZonesFromStaff(gridContext());
      setStatus('已自動建立空間「' + DEFAULT_ZONE_NAME + '」', 'ok');
      return localId;
    }
    var zoneKey = 'zone:' + DEFAULT_ZONE_NAME;
    var res = await writeCall_(function () {
      return AccountingApi.quoteEditorAddZone(session, projectNo, DEFAULT_ZONE_NAME, withDraftRevision_({}, zoneKey));
    });
    if (handleConflict_(res) || !res || !res.success) throw opError_(res, '自動建立空間失敗');
    forgetRequestId_(zoneKey);
    staffView = res.staff;
    var created = quoteZones_().filter(function (z) { return z.name === DEFAULT_ZONE_NAME; })[0] || quoteZones_()[0];
    if (!created) throw new Error('自動建立空間後仍無空間');
    if (window.QuoteEditorGridUi && QuoteEditorGridUi.migrateDraftZone) {
      QuoteEditorGridUi.migrateDraftZone(gridContext(), PENDING_ZONE_ID, created.zone_id);
    }
    if (row) row.zone_id = created.zone_id;
    if (QuoteEditorGridUi.syncZonesFromStaff) QuoteEditorGridUi.syncZonesFromStaff(gridContext());
    setStatus('已自動建立空間「' + DEFAULT_ZONE_NAME + '」', 'ok');
    return created.zone_id;
  }

  async function pickNewZoneForRow(st, rowId) {
    var name = ($('zoneName') && $('zoneName').value || '').trim();
    if (!name) throw new Error('請先在上方輸入新空間名稱，再選「＋新空間」');
    if (staffView && staffView.local_fixture) {
      var newId = 'z-local-' + Date.now();
      var neu = { zone_id: newId, name: name, lines: [] };
      staffView.quote.zones = quoteZones_().concat([neu]);
      if ($('zoneName')) $('zoneName').value = '';
      if (QuoteEditorGridUi.syncZonesFromStaff) QuoteEditorGridUi.syncZonesFromStaff(gridContext());
      return newId;
    }
    var pickKey = 'zone:' + name;
    var res = await writeCall_(function () {
      return AccountingApi.quoteEditorAddZone(session, projectNo, name, withDraftRevision_({}, pickKey));
    });
    if (handleConflict_(res) || !res || !res.success) throw opError_(res, '新增空間失敗');
    forgetRequestId_(pickKey);
    staffView = res.staff;
    if ($('zoneName')) $('zoneName').value = '';
    var created = quoteZones_().filter(function (z) { return z.name === name; }).pop() || quoteZones_().slice(-1)[0];
    if (QuoteEditorGridUi.syncZonesFromStaff) QuoteEditorGridUi.syncZonesFromStaff(gridContext());
    setStatus('已加入空間「' + name + '」', 'ok');
    return created && created.zone_id;
  }

  async function ensureZoneForSheet(st) {
    if (!st || !st.zone || !st.zone._pending) return st.zone.zone_id;
    if (ensureZoneInflight) {
      await ensureZoneInflight;
      return st.zone.zone_id;
    }
    var oldId = st.zone.zone_id;
    ensureZoneInflight = (async function () {
      try {
        if (staffView && staffView.local_fixture) {
          var localId = 'z-local-default';
          var localZone = { zone_id: localId, name: DEFAULT_ZONE_NAME, lines: [] };
          staffView.quote.zones = [localZone];
          if (window.QuoteEditorGridUi && QuoteEditorGridUi.migrateDraftZone) {
            QuoteEditorGridUi.migrateDraftZone(gridContext(), oldId, localId);
          }
          st.zone = localZone;
          patchZoneCardDom(oldId, localZone);
          if (window.QuoteEditorGridUi && QuoteEditorGridUi.renamedZoneState) {
            QuoteEditorGridUi.renamedZoneState(oldId, localZone);
          }
          setStatus('已自動建立空間「' + DEFAULT_ZONE_NAME + '」', 'ok');
          return localId;
        }
        var zoneKey2 = 'zone:' + DEFAULT_ZONE_NAME;
        var res = await writeCall_(function () {
          return AccountingApi.quoteEditorAddZone(session, projectNo, DEFAULT_ZONE_NAME, withDraftRevision_({}, zoneKey2));
        });
        if (handleConflict_(res) || !res || !res.success) throw opError_(res, '自動建立空間失敗');
        forgetRequestId_(zoneKey2);
        staffView = res.staff;
        var zones = (staffView.quote && staffView.quote.zones) || [];
        var real = zones.filter(function (z) { return z.name === DEFAULT_ZONE_NAME; })[0] || zones[0];
        if (!real) throw new Error('自動建立空間後仍無空間');
        if (window.QuoteEditorGridUi && QuoteEditorGridUi.migrateDraftZone) {
          QuoteEditorGridUi.migrateDraftZone(gridContext(), oldId, real.zone_id);
        }
        st.zone = real;
        patchZoneCardDom(oldId, real);
        if (window.QuoteEditorGridUi && QuoteEditorGridUi.renamedZoneState) {
          QuoteEditorGridUi.renamedZoneState(oldId, real);
        }
        setStatus('已自動建立空間「' + DEFAULT_ZONE_NAME + '」', 'ok');
        return real.zone_id;
      } finally {
        ensureZoneInflight = null;
      }
    })();
    return ensureZoneInflight;
  }

  function readFeeInputs() {
    return {
      measure: ($('feeMeasure') && $('feeMeasure').value) || 0,
      startup: ($('feeStartup') && $('feeStartup').value) || 0,
      planning: ($('feePlanning') && $('feePlanning').value) || 0
    };
  }

  function showLiveTotals(totals) {
    var el = $('totalsBox');
    if (!el || !totals) return;
    var fees = readFeeInputs();
    var handoff = (staffView && staffView.contract_handoff) || {};
    var editable = !(staffView && staffView.editable === false);
    el.innerHTML =
      '未稅合計：' + money(totals.pretax) + '<br/>' +
      '稅（5%）：' + money(totals.tax) + '<br/>' +
      '含稅總計：' + money(totals.with_tax) + '<br/>' +
      '丈量費 ' + money(fees.measure) + '／啟動金 ' + money(fees.startup) + '／規劃費 ' + money(fees.planning) + '<br/>' +
      '已扣合計：' + money(totals.deducted) + '<br/>' +
      '應付：' + money(totals.payable) + '<br/>' +
      '<span class=\"hint\">轉合約用的含稅總價：' + money(handoff.total_with_tax) +
      '｜目前' + (editable ? '可編輯' : '已鎖定（請開新版本）') + '</span>' +
      (editTrial_() && conflictPending_
        ? '<br/><span class=\"hint\">畫面上的金額含還沒存進報價的修改，請先按「重新載入」。</span>' : '');
  }

  /** 重畫後把剛存好的 line_id 寫回目前格子（含加購掛父）。 */
  function stampSavedLine_(rowId, lineId, zoneId) {
    if (!rowId || !lineId) return;
    if (window.QuoteEditorGridUi && QuoteEditorGridUi.stampSavedLine) {
      QuoteEditorGridUi.stampSavedLine(rowId, lineId, zoneId);
    }
  }

  async function saveGridOp(op) {
    if (!op) return {};
    // apply_layouts／delete／reorder 無 payload，不可被這行擋掉
    if (
      op.type !== 'delete' &&
      op.type !== 'reorder' &&
      op.type !== 'apply_layouts' &&
      !op.payload
    ) return {};
    if (op.type === 'add') {
      var addBody = {
        project_no: projectNo,
        zone_id: op.zone_id,
        catalog_key: op.payload.catalog_key || '',
        custom: !!op.payload.custom,
        item: op.payload.item,
        customer_note: op.payload.customer_note,
        internal_note: op.payload.internal_note,
        note: op.payload.note,
        unit: op.payload.unit,
        tab: op.payload.tab,
        qty: op.payload.qty,
        unit_price: op.payload.unit_price,
        parent_line_id: op.payload.parent_line_id || '',
        price_override_reason: op.payload.price_override_reason || ''
      };
      // 每列帶固定編號，重送時後端只回原本那一列，避免斷線後又多出一列
      if (op.client_line_key) addBody.client_line_key = op.client_line_key;
      if (editTrial_()) {
        // 試用：加購只認明確掛在櫃子下的列
        addBody.explicit_addon_only = true;
        // 單價 0 可存成待定價
        addBody.allow_zero_price = true;
      }
      var addKey = 'add:' + (op.row_id || op.client_line_key || '');
      var res = await writeCall_(function () { return AccountingApi.quoteEditorAddLine(session, withDraftRevision_(addBody, addKey)); });
      if (handleConflict_(res) || !res || !res.success) throw opError_(res, '儲存失敗');
      forgetRequestId_(addKey);
      var newLineId = res.line && res.line.line_id;
      // 後端說這一列早就存過了：照它實際所在的空間認回來，不當成新的一列
      var savedZoneId = (res.duplicate && res.zone_id) || op.zone_id;
      if (res.staff) applyStaff(res, '');
      // applyStaff 會重畫：必須把 line_id 寫回「重畫後」的列，否則下次暫存會刪舊建新
      stampSavedLine_(op.row_id, newLineId, savedZoneId);
      if (res.duplicate) return { line_id: newLineId, duplicate: true, zone_id: savedZoneId, line: res.line || null };
      return { line_id: newLineId, server_qty: res.line ? res.line.qty : null };
    }
    if (op.type === 'update') {
      var updKey = 'update:' + op.line_id;
      var res2 = await writeCall_(function () {
        return AccountingApi.quoteEditorUpdateLine(session, withDraftRevision_({
          allow_zero_price: editTrial_() || undefined,
          project_no: projectNo,
          line_id: op.line_id,
          item: op.payload.item,
          customer_note: op.payload.customer_note,
          internal_note: op.payload.internal_note,
          note: op.payload.note,
          unit: op.payload.unit,
          tab: op.payload.tab,
          qty: op.payload.qty,
          unit_price: op.payload.unit_price,
          catalog_key: op.payload.catalog_key || '',
          custom: !!op.payload.custom,
          price_override_reason: op.payload.price_override_reason || ''
        }, updKey));
      });
      if (handleConflict_(res2) || !res2 || !res2.success) throw opError_(res2, '儲存失敗');
      forgetRequestId_(updKey);
      if (res2.staff) applyStaff(res2, '');
      return { line_id: op.line_id, server_qty: res2.line ? res2.line.qty : null, line: res2.line || null };
    }
    if (op.type === 'delete') {
      var delKey = 'delete:' + op.line_id;
      var resDel = await writeCall_(function () {
        return AccountingApi.quoteEditorDeleteLine(session, withDraftRevision_({
          project_no: projectNo,
          line_id: op.line_id
        }, delKey));
      });
      if (handleConflict_(resDel) || !resDel || !resDel.success) throw opError_(resDel, '刪除失敗');
      forgetRequestId_(delKey);
      if (resDel.staff) applyStaff(resDel, '');
      return { line_id: op.line_id };
    }
    if (op.type === 'reorder') {
      var resRe = await writeCall_(function () {
        return AccountingApi.quoteEditorReorderLines(session, withDraftRevision_({
          project_no: projectNo,
          zone_id: op.zone_id,
          line_ids: op.line_ids || []
        }));
      });
      if (handleConflict_(resRe) || !resRe || !resRe.success) throw opError_(resRe, '排序失敗');
      if (resRe.staff) applyStaff(resRe, '');
      return {};
    }
    if (op.type === 'apply_layouts') {
      var resLay = await writeCall_(function () {
        return AccountingApi.quoteEditorApplyZoneLayouts(session, withDraftRevision_({
          project_no: projectNo,
          layouts: op.layouts || []
        }));
      });
      if (handleConflict_(resLay) || !resLay || !resLay.success) throw opError_(resLay, '搬移／排序失敗');
      if (resLay.staff) applyStaff(resLay, '');
      return {};
    }
    return {};
  }

  function gridContext() {
    return {
      trades: tradeTabs.slice(),
      editable: !(staffView && staffView.editable === false) && !restoreChoicePending_,
      localOnly: !!(staffView && staffView.local_fixture),
      trialEdit: editTrial_(),
      projectNo: projectNo,
      version: (staffView && staffView.quote && staffView.quote.version) || 1,
      getDraftRevision: draftRevision_,
      adoptDraftRevision: adoptDraftRevision_,
      restoreDecided: restoreDecided_,
      isRestoreChoicePending: function () { return restoreChoicePending_; },
      discardLocalDraft: discardLocalDraft_,
      onRestoreOffer: showRestoreOffer_,
      onSyncState: setSyncState_,
      getFees: readFeeInputs,
      onStatus: function (msg, kind) { if (msg) setStatus(msg, kind); },
      onTotals: showLiveTotals,
      saveOp: saveGridOp,
      findAddedLine: async function (clientKey) {
        var key = String(clientKey || '').trim();
        if (!key) return null;
        ensureAccountingApi_();
        var res = await AccountingApi.quoteEditorGet(session, projectNo, { trial: editTrial_() });
        if (!res || !res.success || !res.staff) throw new Error((res && res.message) || '查不到這列有沒有存進報價');
        var zones = (res.staff.quote && res.staff.quote.zones) || [];
        var lookedRev = res.staff.quote && res.staff.quote.draft_revision;
        var lookedLines = lookedUpLines_(zones);
        for (var z = 0; z < zones.length; z++) {
          var lines = (zones[z] && zones[z].lines) || [];
          for (var i = 0; i < lines.length; i++) {
            var line = lines[i];
            if (line && String(line.client_line_key || '') === key) {
              return { line_id: line.line_id, zone_id: zones[z].zone_id, draft_revision: lookedRev, lines: lookedLines };
            }
            var addons = (line && line.addons) || [];
            for (var a = 0; a < addons.length; a++) {
              if (addons[a] && String(addons[a].client_line_key || '') === key) {
                return { line_id: addons[a].line_id, zone_id: zones[z].zone_id, draft_revision: lookedRev, lines: lookedLines };
              }
            }
          }
        }
        return null;
      },
      findSavedLine: async function (lineId) {
        var want = String(lineId || '').trim();
        if (!want) return { present: false };
        ensureAccountingApi_();
        var res = await AccountingApi.quoteEditorGet(session, projectNo, { trial: editTrial_() });
        if (!res || !res.success || !res.staff) throw new Error((res && res.message) || '查不到這列還在不在報價裡');
        var zones = (res.staff.quote && res.staff.quote.zones) || [];
        var lookedRev = res.staff.quote && res.staff.quote.draft_revision;
        for (var z = 0; z < zones.length; z++) {
          var lines = (zones[z] && zones[z].lines) || [];
          for (var i = 0; i < lines.length; i++) {
            var line = lines[i];
            if (line && String(line.line_id || '') === want) {
              return { present: true, line_id: line.line_id, zone_id: zones[z].zone_id, draft_revision: lookedRev };
            }
            var addons = (line && line.addons) || [];
            for (var a = 0; a < addons.length; a++) {
              if (addons[a] && String(addons[a].line_id || '') === want) {
                return { present: true, line_id: addons[a].line_id, zone_id: zones[z].zone_id, draft_revision: lookedRev };
              }
            }
          }
        }
        return { present: false, draft_revision: lookedRev };
      },
      ensureZone: ensureZoneForSheet,
      ensureZoneForRow: ensureZoneForRow,
      pickNewZone: pickNewZoneForRow,
      deleteZone: async function (zoneId) {
        var res = await writeCall_(function () {
          return AccountingApi.quoteEditorDeleteZone(session, withDraftRevision_({
            project_no: projectNo,
            zone_id: zoneId
          }));
        });
        if (handleConflict_(res) || !res || !res.success) throw opError_(res, '刪空間失敗');
        if (res.staff) applyStaff(res, '');
        return res;
      },
      getZones: function () {
        var zones = quoteZones_();
        return zones.length ? zones : [{
          zone_id: PENDING_ZONE_ID,
          name: DEFAULT_ZONE_NAME,
          _pending: true
        }];
      },
      pendingZoneId: PENDING_ZONE_ID,
      defaultZoneName: DEFAULT_ZONE_NAME
    };
  }

  var feeTimer = null;
  // 扣費欄位第幾次被改、哪一次的內容已存好（兩者不同＝畫面上有還沒存的扣費）
  var feeEditSeq_ = 0;
  var feeSavedSeq_ = 0;
  var feeDirty_ = { measure: false, startup: false, planning: false, quote_date: false };
  var feeBaseline_ = { measure: '0', startup: '0', planning: '0', quote_date: '' };
  var feeSameFieldConflict_ = false;
  var feeConflictNote_ = '';
  var feesLoadedOnce_ = false;
  function clearFeeDirty_() {
    feeDirty_.measure = false;
    feeDirty_.startup = false;
    feeDirty_.planning = false;
    feeDirty_.quote_date = false;
    feeSameFieldConflict_ = false;
  }
  /** 存檔進行中只護住這台真的改過的欄。沒改的欄位不能一起標成改過，否則重新載入會留著舊數字。 */
  function markChangedFeeFields_() {
    [['measure', 'feeMeasure'], ['startup', 'feeStartup'], ['planning', 'feePlanning']].forEach(function (pair) {
      var el = $(pair[1]);
      if (!el) return;
      if (!feeTextSame_(el.value, feeBaseline_[pair[0]], pair[0])) feeDirty_[pair[0]] = true;
    });
    if ($('quoteDate') && String($('quoteDate').value || '') !== String(feeBaseline_.quote_date || '')) {
      feeDirty_.quote_date = true;
    }
  }
  function watchFees() {
    [['feeMeasure', 'measure'], ['feeStartup', 'startup'], ['feePlanning', 'planning'], ['quoteDate', 'quote_date']].forEach(function (pair) {
      var el = $(pair[0]);
      if (!el || el._qeWatch) return;
      el._qeWatch = true;
      el.addEventListener('input', function () {
        feeDirty_[pair[1]] = true;
        feeEditSeq_ += 1;
        if (window.QuoteEditorGridUi) QuoteEditorGridUi.recalcFees();
        setSyncState_('unsynced', '扣費還沒存');
        if (feeTimer) clearTimeout(feeTimer);
        feeTimer = setTimeout(function () {
          if (staffView && staffView.local_fixture) {
            setStatus('已自動暫存', 'ok');
            return;
          }
          if (restoreChoicePending_) return;
          if (!feesLoadedOnce_) return;
          if (feeSameFieldConflict_) {
            setStatus(feeConflictMessage_(), 'err');
            return;
          }
          saveFees(true);
        }, 700);
      });
    });
  }

  function resolveAddonParentId() {
    return String(
      addonParentId ||
      ($('customParent') && $('customParent').value) ||
      ''
    ).trim();
  }

  function zoneCabinetIds(zoneId) {
    var zones = (staffView && staffView.quote && staffView.quote.zones) || [];
    var z = zones.filter(function (x) { return String(x.zone_id) === String(zoneId); })[0];
    if (!z) return [];
    return (z.lines || []).filter(function (ln) { return !!ln.is_cabinet; }).map(function (ln) {
      return ln.line_id;
    });
  }

  function renderTotals() {
    var el = $('totalsBox');
    if (!el) return;
    var t = (staffView && staffView.totals) || {};
    var handoff = (staffView && staffView.contract_handoff) || {};
    var fees = (staffView && staffView.quote && staffView.quote.fees_received) || {};
    var editable = !(staffView && staffView.editable === false);
    el.innerHTML =
      '未稅合計：' + money(t.pretax) + '<br/>' +
      '稅（5%）：' + money(t.tax) + '<br/>' +
      '含稅總計：' + money(t.with_tax) + '<br/>' +
      '丈量費 ' + money(fees.measure) + '／啟動金 ' + money(fees.startup) + '／規劃費 ' + money(fees.planning) + '<br/>' +
      '已扣合計：' + money(t.deducted) + '<br/>' +
      '應付：' + money(t.payable) + '<br/>' +
      '<span class=\"hint\">轉合約用的含稅總價：' + money(handoff.total_with_tax) +
      '｜目前' + (editable ? '可編輯' : '已鎖定（請開新版本）') + '</span>';
  }

  /** 已核准（客人看得到）才顯示客人連結；網址規則與「客戶收款頁」的複製客戶連結相同 */
  function renderCustomerLink_() {
    var box = $('customerLinkBox');
    if (!box) return;
    var st = staffView && staffView.quote && staffView.quote.status;
    var visible = st === 'sent' || st === 'confirmed';
    box.hidden = !visible;
    if (!visible) return;
    var link = location.origin + '/modules/projects/quote-view.html?project_no=' + encodeURIComponent(projectNo);
    var input = $('customerLinkInput');
    if (input) input.value = link;
    var btn = $('btnCopyCustomerLink');
    if (btn) {
      btn.onclick = function () {
        var done = function () { setStatus('已複製客人連結，可貼到官方 LINE 傳給客人', 'ok'); };
        var manual = function () {
          if (input && input.select) { input.focus(); input.select(); }
          setStatus('這台不能自動複製，連結已選取，請手動複製', 'err');
        };
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(link).then(done, manual);
          } else {
            manual();
          }
        } catch (e) {
          manual();
        }
      };
    }
  }

  function applyStaff(res, okMsg, opts) {
    opts = opts || {};
    // forceServer：匯入後以伺服器列為準（仍會與本地未存草稿合併），避免舊畫面把新列蓋掉
    var preserve = opts.forceServer
      ? null
      : (window.QuoteEditorGridUi && QuoteEditorGridUi.peekUnifiedRows
        ? QuoteEditorGridUi.peekUnifiedRows() : null);
    staffView = res.staff;
    renderZones(preserve);
    fillFeesFromStaff();
    renderTotals();
    renderVersions();
    var q = staffView.quote || {};
    var flag = staffView.feature_enabled ? '正式開放中' : (staffView.project_allowed ? '測試案可用' : '未開放');
    $('headerSub').textContent = '案號 ' + projectNo + '｜版本 v' + (q.version || 1) +
      '｜' + statusLabel(q.status) + '｜' + flag + (editTrial_() ? '｜試用：新編輯規則' : '');
    var btnAp = $('btnApprove');
    if (btnAp) btnAp.hidden = !(staffView && staffView.can_approve);
    renderCustomerLink_();
    if (quoteAiApi && quoteAiApi.syncZones) quoteAiApi.syncZones();
    if (quoteAiApi && quoteAiApi.syncEditable) quoteAiApi.syncEditable();
    setStatus(okMsg || '已更新', 'ok');
  }

  function ensureAccountingApi_() {
    if (typeof AccountingApi === 'undefined') {
      throw new Error('AccountingApi 未載入：請從 repo 根目錄 serve，並確認 /shared/js/accounting_api.js');
    }
  }

  function localHelper_() {
    return (typeof QuoteEditorLocal !== 'undefined') ? QuoteEditorLocal : null;
  }

  /** 等正在送的自動暫存收尾（最多等 maxMs），避免舊版號的存檔和重新載入撞在一起 */
  async function waitGridQuiet_(maxMs) {
    var gridUi = window.QuoteEditorGridUi;
    if (!gridUi || !gridUi.isSaving) return;
    var until = Date.now() + (maxMs || 20000);
    while (gridUi.isSaving() && Date.now() < until) {
      await new Promise(function (resolve) { setTimeout(resolve, 120); });
    }
  }

  async function refresh() {
    pendingRequestIds_ = {};
    setStatus('更新中…');
    setBusy(true);
    var gridUi = window.QuoteEditorGridUi;
    var held = !!(gridUi && gridUi.holdAutosave);
    var unlocked = false;
    if (held) gridUi.holdAutosave(true);
    try {
      ensureAccountingApi_();
      await waitGridQuiet_(20000);
      var local = localHelper_();
      var res = null;
      var usedFixture = false;
      if (local && local.canUseLocalFixture(projectNo) && qs('fixture') === '1') {
        res = local.fixtureStaffPayload(projectNo);
        usedFixture = true;
      } else {
        try {
          res = await AccountingApi.quoteEditorGet(session, projectNo, { trial: editTrial_() });
        } catch (eApi) {
          if (local && local.canUseLocalFixture(projectNo)) {
            res = local.fixtureStaffPayload(projectNo);
            usedFixture = true;
          } else {
            throw eApi;
          }
        }
        if ((!res || !res.success) && local && local.canUseLocalFixture(projectNo)) {
          res = local.fixtureStaffPayload(projectNo);
          usedFixture = true;
        }
      }
      if (!res || !res.success) throw new Error((res && res.message) || '載入失敗');
      // 以後端最新內容為底，再疊上這台還沒存的列（別人改的看得到，自己剛打的不會不見）
      if (gridUi && gridUi.persistDraft && restoreDecided_ && !skipPersistForRestore_) gridUi.persistDraft();
      skipPersistForRestore_ = false;
      var doneMsg = usedFixture ? '已載入本機假資料（後端未連上時）' : '已更新';
      conflictPending_ = false;
      // 版本號要先換成這次載到的，才找得到這台對應的草稿
      staffView = res.staff;
      // 先決定要不要問恢復：問的時候表格先鎖住，免得人在上面打字，等一下選恢復就被整張蓋掉
      if (!restoreDecided_ && gridUi && gridUi.localDraftNeedsChoice) {
        if (gridUi.localDraftNeedsChoice(gridContext())) {
          restoreChoicePending_ = true;
          if (!restoreHold_ && gridUi.holdAutosave) {
            gridUi.holdAutosave(true);
            restoreHold_ = true;
          }
        } else {
          restoreDecided_ = true;
        }
      }
      applyStaff(res, doneMsg, { forceServer: true });
      discardLocalDraft_ = false;
      if (restoreChoicePending_) showRestoreOffer_(gridUi && gridUi.localDraftSnapshot
        ? gridUi.localDraftSnapshot(gridContext())
        : null);
      // 後端資料換新了，但這台還有存不進去的列：不能只寫「已更新」讓人以為都存好了
      var stuckNote = '';
      if (window.QuoteEditorGrid && QuoteEditorGrid.incompleteMessage && gridUi && gridUi.peekUnifiedRows) {
        stuckNote = QuoteEditorGrid.incompleteMessage(gridUi.peekUnifiedRows() || []);
      }
      var doneKind = 'ok';
      if (stuckNote && !usedFixture) {
        doneMsg = '資料已更新，但' + stuckNote;
        doneKind = 'err';
        setStatus(doneMsg, 'err');
      }
      if (held) { gridUi.holdAutosave(false); held = false; }
      // 報價本體已可操作；工種細項清單在背景載入，不必等它才能按按鈕
      setBusy(false);
      unlocked = true;
      var loadingMsg = '報價已載入，可以開始改；工種細項清單還在載入…';
      var statusEl = $('statusLine');
      if (statusEl && statusEl.textContent === doneMsg) setStatus(loadingMsg, '');
      await loadTradeTabs(usedFixture);
      if (statusEl && statusEl.textContent === loadingMsg) setStatus(doneMsg, doneKind);
      if (feeSameFieldConflict_ && !restoreChoicePending_) {
        setStatus(feeConflictMessage_(), 'err');
        setSyncState_('unsynced', '扣費還沒存');
      } else if (feeEditSeq_ !== feeSavedSeq_ && !restoreChoicePending_ && staffView && staffView.editable !== false) {
        await saveFees(true);
      } else if (!restoreChoicePending_) {
        var gridPending = window.QuoteEditorGridUi && QuoteEditorGridUi.hasUnsyncedLocal && QuoteEditorGridUi.hasUnsyncedLocal();
        setSyncState_(gridPending || feeEditSeq_ !== feeSavedSeq_ ? 'unsynced' : 'synced');
      }
      return true;
    } catch (e) {
      setStatus((e && e.message) || '載入失敗', 'err');
      return false;
    } finally {
      if (held) gridUi.holdAutosave(false);
      // 已提早解鎖就不要再動按鈕：這時可能有別的動作（例如送出）正在進行
      if (!unlocked) setBusy(false);
    }
  }

  /** 試用：價目表請求多帶一個旗標，後端才會補「完工細清／搬運」並把新增/移位插座拆開 */
  function catalogOpts_(opts) {
    if (editTrial_()) opts.overlay = true;
    return opts;
  }

  async function loadTradeTabs(preferFixture) {
    var sel = $('tradeSelect');
    var catalogErr = '';
    try {
      var local = localHelper_();
      var res = null;
      // 試用：工種和全部細項一次問完；沒開試用照舊（先問工種，再一個工種問一次）
      var wantAll = editTrial_();
      if (preferFixture && local && local.canUseLocalFixture(projectNo)) {
        res = local.fixtureCatalogPayload();
      } else {
        try {
          res = await AccountingApi.quoteEditorCatalog(session, projectNo, catalogOpts_(wantAll ? { all: true } : {}));
        } catch (eCat) {
          catalogErr = (eCat && eCat.message) || '標準計價表載入失敗';
          if (local && local.canUseLocalFixture(projectNo)) res = local.fixtureCatalogPayload();
          else throw eCat;
        }
        if ((!res || !res.success) && local && local.canUseLocalFixture(projectNo)) {
          catalogErr = catalogErr || ((res && res.message) || '標準計價表載入失敗');
          res = local.fixtureCatalogPayload();
        }
      }
      if (!res || !res.success) {
        throw new Error((res && res.message) || catalogErr || '標準計價表載入失敗');
      }
      tradeTabs = res.tabs || [];
      if (sel) {
        var prev = sel.value || '';
        sel.innerHTML = '<option value=\"\">先選工種…</option>' + tradeTabs.map(function (t) {
          return '<option value=\"' + escapeHtml(t) + '\">' + escapeHtml(t) + '</option>';
        }).join('');
        if (prev) sel.value = prev;
      }
      if (window.QuoteEditorGridUi) QuoteEditorGridUi.setTrades(tradeTabs);
      var items = [];
      var useFixtureItems = !!(preferFixture || (staffView && staffView.local_fixture));
      if (useFixtureItems && local && local.fixtureCatalogItems) {
        items = local.fixtureCatalogItems();
      } else if (wantAll && res.all_items) {
        // 第一次回應就帶了全部細項。價目表大到一頁放不下時，後端會給 next_offset，接著拿到沒有為止
        items = (res.items || []).slice();
        var nextOffset = res.next_offset;
        for (var page = 0; nextOffset != null && page < 50; page++) {
          var more = null;
          try {
            more = await AccountingApi.quoteEditorCatalog(session, projectNo, catalogOpts_({ all: true, offset: nextOffset }));
          } catch (eMore) {
            more = null;
          }
          if (!more || !more.success || !more.all_items) {
            catalogErr = catalogErr || '工種細項只載到一部分';
            break;
          }
          items = items.concat(more.items || []);
          nextOffset = more.next_offset;
        }
      } else if (tradeTabs.length) {
        // 沒開試用，或後端還是舊版（不認得「一次全部」）：一個工種問一次
        var failedTabs = [];
        var lists = await Promise.all(tradeTabs.map(function (tab) {
          return AccountingApi.quoteEditorCatalog(session, projectNo, catalogOpts_({ tab: tab })).catch(function () {
            failedTabs.push(tab);
            return null;
          });
        }));
        lists.forEach(function (one) {
          if (one && one.success && one.items) items = items.concat(one.items);
        });
        if (failedTabs.length) {
          catalogErr = catalogErr || ('部分工種細項載入失敗：' + failedTabs.join('、'));
        }
        if (!items.length && local && local.canUseLocalFixture(projectNo) && local.fixtureCatalogItems) {
          items = local.fixtureCatalogItems();
        }
      }
      if (typeof QuoteEditorSanitize !== 'undefined' && items.length) {
        var leaked = QuoteEditorSanitize.payloadContainsForbiddenToken(items);
        if (leaked) {
          items = [];
          catalogErr = catalogErr || ('價目表含禁止欄位 ' + leaked + '，已擋下載入');
        }
      }
      if (window.QuoteEditorGridUi) {
        QuoteEditorGridUi.setCatalog(items);
        if (QuoteEditorGridUi.refreshSheets) QuoteEditorGridUi.refreshSheets();
      }
      if (!items.length) {
        setStatus(catalogErr || '標準計價細項是空的，可手打自填', 'err');
      } else if (catalogErr) {
        setStatus(catalogErr + '（其餘工種仍可選細項）', 'err');
      }
    } catch (e) {
      tradeTabs = [];
      if (window.QuoteEditorGridUi) {
        QuoteEditorGridUi.setCatalog([]);
        if (QuoteEditorGridUi.refreshSheets) QuoteEditorGridUi.refreshSheets();
      }
      setStatus((e && e.message) || '標準計價表載入失敗，仍可手打自填', 'err');
    }
  }

  async function addZone() {
    var name = ($('zoneName') && $('zoneName').value || '').trim();
    if (!name) { setStatus('請輸入空間名稱', 'err'); return; }
    setBusy(true);
    try {
      var addZoneKey = 'zone:' + name;
      var res = await writeCall_(function () {
        return AccountingApi.quoteEditorAddZone(session, projectNo, name, withDraftRevision_({}, addZoneKey));
      });
      if (handleConflict_(res) || !res || !res.success) throw opError_(res, '新增失敗');
      forgetRequestId_(addZoneKey);
      if ($('zoneName')) $('zoneName').value = '';
      applyStaff(res, '已加入空間「' + name + '」');
    } catch (e) {
      setStatus((e && e.message) || '新增失敗', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function searchCatalog() {
    var tab = ($('tradeSelect') && $('tradeSelect').value) || '';
    if (!tab) { setStatus('請先選擇工種', 'err'); return; }
    var q = ($('catalogQ') && $('catalogQ').value || '').trim();
    var box = $('catalogBox');
    if (!box) return;
    setBusy(true);
    setStatus('搜尋價目表…');
    try {
      var res = await AccountingApi.quoteEditorCatalog(session, projectNo, catalogOpts_({ q: q, tab: tab }));
      if (!res || !res.success) throw new Error((res && res.message) || '搜尋失敗');
      var items = res.items || [];
      if (typeof QuoteEditorSanitize !== 'undefined') {
        var leaked = QuoteEditorSanitize.payloadContainsForbiddenToken(items);
        if (leaked) throw new Error('價目表含禁止欄位 ' + leaked + '（已擋下）');
      }
      box.hidden = false;
      if (!items.length) {
        box.innerHTML = '<div class=\"hint\" style=\"padding:0.6rem\">此工種找不到符合品項</div>';
        setStatus('無結果', 'err');
        return;
      }
      box.innerHTML = items.map(function (it) {
        var addonHint = it.likely_addon
          ? '<div class=\"hint\">櫃體加購（請先按櫃子「掛附加」再點）</div>'
          : '';
        return '<button type=\"button\" data-key=\"' + escapeHtml(it.catalog_key) + '\" data-likely-addon=\"' +
          (it.likely_addon ? '1' : '0') + '\">' +
          escapeHtml(it.item) + '｜' + escapeHtml(it.unit) + '｜' + money(it.price) +
          (it.note ? '<div class=\"hint\">' + escapeHtml(it.note) + '</div>' : '') +
          addonHint +
          '</button>';
      }).join('');
      Array.prototype.forEach.call(box.querySelectorAll('button[data-key]'), function (btn) {
        btn.onclick = function () {
          if (busy) return;
          btn.disabled = true;
          addLine(btn.getAttribute('data-key'), btn.getAttribute('data-likely-addon') === '1')
            .finally(function () {
              if (btn && btn.isConnected) btn.disabled = false;
            });
        };
      });
      setStatus('找到 ' + items.length + ' 筆，點選加入', 'ok');
    } catch (e) {
      setStatus((e && e.message) || '搜尋失敗', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function addLine(catalogKey, likelyAddon) {
    if (busy) return;
    var zoneId = ($('zoneSelect') && $('zoneSelect').value) || '';
    if (!zoneId) { setStatus('請先新增並選擇空間', 'err'); return; }
    var qty = ($('qty') && $('qty').value) || '';
    if (Number(qty) > 9999) { setStatus('數量不可超過 9999', 'err'); return; }
    var overridePrice = ($('overridePrice') && $('overridePrice').value) || '';
    var reason = ($('overrideReason') && $('overrideReason').value) || '';
    var parentId = resolveAddonParentId();
    var cabinets = zoneCabinetIds(zoneId);
    if (likelyAddon && cabinets.length && !parentId) {
      if (cabinets.length === 1) {
        parentId = cabinets[0];
        addonParentId = parentId;
        if ($('customParent')) $('customParent').value = parentId;
      } else {
        setStatus('此品項是櫃體加購：請先按某櫃的「掛附加」，再點價目加入', 'err');
        return;
      }
    }
    setBusy(true);
    try {
      var res = await AccountingApi.quoteEditorAddLine(session, {
        project_no: projectNo,
        zone_id: zoneId,
        catalog_key: catalogKey,
        qty: qty,
        unit_price: overridePrice === '' ? undefined : overridePrice,
        price_override_reason: reason,
        parent_line_id: parentId || undefined
      });
      if (!res || !res.success) throw new Error((res && res.message) || '加入失敗');
      addonParentId = '';
      applyStaff(res, '已加入工項');
    } catch (e) {
      setStatus((e && e.message) || '加入失敗', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function saveCustom() {
    if (busy) return;
    var zoneId = ($('zoneSelect') && $('zoneSelect').value) || '';
    if (!zoneId) { setStatus('請先選擇空間', 'err'); return; }
    var parentId = ($('customParent') && $('customParent').value) || addonParentId || '';
    setBusy(true);
    try {
      var res = await AccountingApi.quoteEditorAddLine(session, {
        project_no: projectNo,
        zone_id: zoneId,
        custom: true,
        item: ($('customItem') && $('customItem').value) || '',
        note: ($('customNote') && $('customNote').value) || '',
        unit: ($('customUnit') && $('customUnit').value) || '',
        qty: ($('customQty') && $('customQty').value) || 1,
        unit_price: ($('customPrice') && $('customPrice').value) || '',
        tab: ($('tradeSelect') && $('tradeSelect').value) || '自訂',
        parent_line_id: parentId || undefined,
        price_override_reason: parentId ? '特殊五金自填' : '自訂項'
      });
      if (!res || !res.success) throw new Error((res && res.message) || '自填失敗');
      addonParentId = '';
      if ($('customBox')) $('customBox').hidden = true;
      applyStaff(res, '已儲存自填項');
    } catch (e) {
      setStatus((e && e.message) || '自填失敗', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function saveLineEdits(lineId) {
    if (busy || !lineId) return;
    var tr = document.querySelector('tr[data-line=\"' + lineId + '\"]');
    if (!tr) return;
    function val(f) {
      var el = tr.querySelector('[data-f=\"' + f + '\"]');
      return el ? el.value : '';
    }
    setBusy(true);
    try {
      var res = await AccountingApi.quoteEditorUpdateLine(session, {
        project_no: projectNo,
        line_id: lineId,
        item: val('item'),
        note: val('note'),
        unit: val('unit'),
        qty: val('qty'),
        unit_price: val('unit_price'),
        price_override_reason: val('price_override_reason')
      });
      if (!res || !res.success) throw new Error((res && res.message) || '儲存失敗');
      applyStaff(res, '已更新工項');
    } catch (e) {
      setStatus((e && e.message) || '儲存失敗', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function saveFees(quiet) {
    if (restoreChoicePending_) {
      setStatus('請先選要恢復還是放棄這台的草稿，再存扣費。', 'err');
      if (!quiet) setBusy(false);
      return;
    }
    if (quiet && feeSameFieldConflict_) {
      setStatus(feeConflictMessage_(), 'err');
      setSyncState_('unsynced', '扣費還沒存');
      return;
    }
    // 第一次載入完成前，畫面上的 0 還不是後端數字。這時送出會把沒改的扣費存成 0。
    if (!feesLoadedOnce_) {
      if (!(staffView && staffView.quote)) {
        setStatus('報價還在載入，載入完成後再存扣費。', 'err');
        setSyncState_('unsynced', '扣費還沒存');
        if (!quiet) setBusy(false);
        return;
      }
      feesLoadedOnce_ = true;
      rememberFeeBaseline_();
    }
    if (!quiet) setBusy(true);
    // 排隊時前面的存檔回來會重畫欄位：只護住這台改過的欄，沒改的欄位重新載入時要能換成後端最新值
    markChangedFeeFields_();
    var feesNow = readFeeInputs();
    var quoteDateNow = ($('quoteDate') && $('quoteDate').value) || '';
    // 這份還在排隊時，別的回應也不能把欄位蓋回去
    var seqNow = ++feeEditSeq_;
    try {
      var res = await writeCall_(function () {
        return AccountingApi.quoteEditorSetFees(session, projectNo, feesNow, {
          quote_date: quoteDateNow,
          draft_revision: draftRevision_(),
          request_id: requestIdFor_('fees', JSON.stringify(feesNow) + ':' + quoteDateNow)
        });
      });
      if (handleConflict_(res) || !res || !res.success) throw opError_(res, '儲存失敗');
      forgetRequestId_('fees');
      if (seqNow === feeEditSeq_) {
        feeSavedSeq_ = seqNow;
        clearFeeDirty_();
        if (res.staff && res.staff.quote) {
          staffView = staffView || {};
          staffView.quote = res.staff.quote;
        }
        rememberFeeBaseline_();
        [['measure', 'feeMeasure'], ['startup', 'feeStartup'], ['planning', 'feePlanning']].forEach(function (pair) {
          if ($(pair[1])) $(pair[1]).value = feeBaseline_[pair[0]];
        });
        if ($('quoteDate')) $('quoteDate').value = feeBaseline_.quote_date;
      }
      if (quiet) {
        if (res.staff) staffView = res.staff;
        // 試用：扣費改了「應付」，版本紀錄那一列要在存好的當下就是新金額，不是等下一次整頁更新
        if (editTrial_()) renderVersions();
        // 試用：明細剛被擋下（別人改過）時，扣費存好的訊息不能把那則提醒蓋掉
        if (!(editTrial_() && conflictPending_)) setStatus('已自動暫存', 'ok');
        if (window.QuoteEditorGridUi) QuoteEditorGridUi.recalcFees();
        setSyncState_('synced');
      } else {
        applyStaff(res, '已儲存扣費');
        setSyncState_('synced');
      }
    } catch (e) {
      setStatus((e && e.message) || '儲存失敗', 'err');
      if (!(e && e.conflict)) setSyncState_('failed', (e && e.message) || '儲存失敗');
    } finally {
      if (!quiet) setBusy(false);
    }
  }

  async function sendQuote() {
    if (busy) return;
    setBusy(true);
    try {
      // 畫面上還有沒存進報價的列就不送：否則送出去的內容和畫面看到的不一樣
      var localProblem = await unsavedGridProblem_();
      if (localProblem) {
        showPreflight_(null, localProblem);
        setStatus(localProblem, 'err');
        return;
      }
      // Batch 2A：送出前先跑檢核；擋下就不打送出
      var pre = await AccountingApi.quoteEditorPreflight(session, projectNo);
      if (pre) showPreflight_(pre, '');
      if (!pre || !pre.success) throw new Error((pre && pre.message) || '送出前檢查失敗');
      if (!pre.ok_to_send) {
        setStatus('尚有需處理項目，無法送出', 'err');
        return;
      }
      var res = await AccountingApi.quoteEditorSend(session, projectNo, {
        version_note: ($('versionNote') && $('versionNote').value) || '',
        draft_revision: draftRevision_()
      });
      if (!res || !res.success) {
        if (res && (res.blockers || res.warnings)) showPreflight_(res, '');
        if (handleConflict_(res)) return;
        throw new Error((res && res.message) || '送出失敗');
      }
      if (typeof QuoteEditorSanitize !== 'undefined' && res.customer_preview) {
        var leaked = QuoteEditorSanitize.payloadContainsForbiddenToken(res.customer_preview);
        if (leaked) throw new Error('送出資料含禁止欄位 ' + leaked);
        if (JSON.stringify(res.customer_preview).indexOf('"unit_price"') !== -1) {
          throw new Error('送出資料仍含單價，已擋下');
        }
      }
      applyStaff(res, '已送交核准（店長或老闆核准後客人才看得到）');
    } catch (e) {
      setStatus((e && e.message) || '送出失敗', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function approveQuote() {
    if (restoreChoicePending_) {
      setStatus('請先選要恢復還是放棄這台的草稿，再核准。', 'err');
      return;
    }
    if (!window.confirm('核准後客人才能看到這版報價，確定核准？')) return;
    setBusy(true);
    try {
      var res = await AccountingApi.quoteEditorApprove(session, projectNo, {});
      if (!res || !res.success) throw new Error((res && res.message) || '核准失敗');
      applyStaff(res, '已核准，客人現在可以查看');
    } catch (e) {
      setStatus((e && e.message) || '核准失敗', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function newVersion(sourceQuoteId, sourceVersion) {
    var current = staffView && staffView.quote;
    if (busy || !current || !current.quote_id) return;
    if (restoreChoicePending_) {
      setStatus('請先選要恢復還是放棄這台的草稿，再複製為新版。', 'err');
      return;
    }
    var gridUi = window.QuoteEditorGridUi;
    var rows = gridUi && gridUi.peekUnifiedRows ? gridUi.peekUnifiedRows() : null;
    var pendingRows = (rows || []).some(function (row) {
      return row && String(row.item || '').trim() && (row.dirty || !row.line_id);
    });
    var pendingDeletes = gridUi && gridUi.pendingDeletes ? gridUi.pendingDeletes() : [];
    var pendingWrite = gridUi && gridUi.hasPendingWrites && gridUi.hasPendingWrites();
    if (pendingRows || pendingDeletes.length || pendingWrite || ensureZoneInflight) {
      setStatus('先將本機未存的明細儲存，再複製為新版。', 'err');
      return;
    }
    var id = typeof sourceQuoteId === 'string' && sourceQuoteId ? sourceQuoteId : current.quote_id;
    var version = sourceVersion || current.version;
    if (!window.confirm('將已儲存的 v' + version + ' 複製為新草稿？原版會保留，不會送出。')) return;
    setBusy(true);
    try {
      var res = await AccountingApi.quoteEditorNewVersion(session, projectNo, {
        copy_draft: true,
        base_quote_id: current.quote_id,
        source_quote_id: id,
        draft_revision: draftRevision_(),
        version_note: ($('versionNote') && $('versionNote').value) || ''
      });
      if (res && res.conflict) {
        setStatus((res.message || '資料已被更新') + '，請重新載入頁面後再複製', 'err');
        return;
      }
      if (!res || !res.success) throw new Error((res && res.message) || '開新版本失敗');
      applyStaff(res, '已複製為新草稿，原版保留', { forceServer: true });
    } catch (e) {
      setStatus((e && e.message) || '開新版本失敗', 'err');
    } finally {
      setBusy(false);
    }
  }

  /** 送出前檢查結果：用看得懂的清單顯示（不再丟一包程式格式的文字） */
  function showPreflight_(res, localProblem) {
    var box = $('preflightBox');
    if (!box) return;
    var lines = [];
    function where(it) {
      var bits = [];
      if (it && it.zone) bits.push(it.zone);
      if (it && it.item) bits.push(it.item);
      return bits.length ? '（' + bits.join('／') + '）' : '';
    }
    if (localProblem) lines.push('✗ 還不能送出：' + localProblem);
    if (res) {
      var blockers = res.blockers || [];
      var warnings = res.warnings || [];
      if (blockers.length) {
        lines.push('✗ 要先處理（' + blockers.length + ' 項）');
        blockers.forEach(function (b) { lines.push('　・' + String((b && b.message) || '') + where(b)); });
      }
      if (warnings.length) {
        lines.push('△ 提醒（' + warnings.length + ' 項，不擋送出）');
        warnings.forEach(function (w) { lines.push('　・' + String((w && w.message) || '') + where(w)); });
      }
      if (!blockers.length && !localProblem && res.ok_to_send !== false) {
        lines.unshift('✓ 檢查通過，可以送交核准。');
      }
      var t = res.totals;
      if (t) {
        lines.push('已存進報價的金額：未稅 ' + money(t.pretax) + '｜稅 ' + money(t.tax) +
          '｜含稅 ' + money(t.with_tax) + '｜已扣 ' + money(t.deducted) + '｜應付 ' + money(t.payable));
      }
    }
    box.hidden = !lines.length;
    box.textContent = lines.join('\n');
  }

  async function preflight() {
    if (busy) return;
    setBusy(true);
    try {
      var localProblem = await unsavedGridProblem_();
      var res = await AccountingApi.quoteEditorPreflight(session, projectNo);
      if (!res || !res.success) throw new Error((res && res.message) || '檢查失敗');
      showPreflight_(res, localProblem);
      if (localProblem) {
        setStatus(localProblem, 'err');
        return;
      }
      setStatus(res.ok_to_send ? '檢查通過，可以送交核准' : '尚有需處理項目', res.ok_to_send ? 'ok' : 'err');
    } catch (e) {
      setStatus((e && e.message) || '檢查失敗', 'err');
    } finally {
      setBusy(false);
    }
  }

  function renderCustomerLines(lines, indent) {
    indent = indent || false;
    return (lines || []).map(function (ln) {
      var note = ln.note ? '<div class=\"hint\">' + escapeHtml(ln.note) + '</div>' : '';
      var sub = ln.line_subtotal != null && ln.addons && ln.addons.length
        ? '（含附加小計 ' + money(ln.line_subtotal) + '）' : '';
      var row = '<tr' + (indent ? ' class=\"addon\"' : '') + '><td>' + escapeHtml(ln.item) + note + sub +
        '</td><td>' + escapeHtml(ln.unit) + '</td><td>' + escapeHtml(String(ln.qty)) +
        '</td><td>' + money(ln.amount) + '</td></tr>';
      return row + renderCustomerLines(ln.addons || [], true);
    }).join('');
  }

  function renderCustomerLinesByTrade(zone) {
    var groups = groupLinesByTrade(zone.lines || []);
    var subMap = {};
    (zone.trade_groups || []).forEach(function (g) { subMap[g.tab] = g.subtotal; });
    if (!groups.length) return '<tr><td colspan=\"4\">（無項目）</td></tr>';
    return groups.map(function (g) {
      return '<tr class=\"trade-head\"><td colspan=\"4\"><strong>' + escapeHtml(g.tab) +
        '</strong> <span class=\"hint\">小計 ' + money(subMap[g.tab]) + '</span></td></tr>' +
        renderCustomerLines(g.lines);
    }).join('');
  }

  /** 列印／匯出用的客人版資料（沒有單價、沒有成本），取得後再擋一次禁止欄位 */
  async function loadPrintData_() {
    // 試用：匯出的是「已存進報價」的內容，畫面上還有沒存的就先講，免得匯出和畫面不一樣
    if (editTrial_()) {
      var unsaved = await unsavedGridProblem_();
      if (unsaved) throw new Error('匯出前請先處理：' + unsaved);
    }
    var res = await AccountingApi.quoteEditorPrint(session, projectNo);
    if (!res || !res.success) throw new Error((res && res.message) || '列印失敗');
    var print = res.print || {};
    if (typeof QuoteEditorSanitize !== 'undefined') {
      print = QuoteEditorSanitize.toCustomerQuote(print);
      var leaked = QuoteEditorSanitize.payloadContainsForbiddenToken(print);
      if (leaked) throw new Error('列印資料含禁止欄位 ' + leaked);
      if (JSON.stringify(print).indexOf('"unit_price"') !== -1) {
        throw new Error('列印資料含單價，已擋下');
      }
    }
    return print;
  }

  function buildPrintHtml_(print) {
    var zonesHtml = (print.zones || []).map(function (z) {
      var trade = (z.trade_groups || []).map(function (g) {
        return escapeHtml(g.tab) + ' ' + money(g.subtotal);
      }).join('／');
      return '<h3>' + escapeHtml(z.name) + '（小計 ' + money(z.zone_subtotal) +
        (trade ? '｜' + trade : '') + '）</h3>' +
        '<table border=\"1\" cellpadding=\"4\" cellspacing=\"0\" style=\"border-collapse:collapse;width:100%\">' +
        '<tr><th>項目</th><th>單位</th><th>數量</th><th>金額</th></tr>' +
        renderCustomerLinesByTrade(z) + '</table>';
    }).join('');
    var t = print.totals || {};
    var f = print.fees_received || {};
    var wmStyle = print.is_draft || print.watermark
      ? '@media print{body::before{content:\"' + escapeHtml(print.watermark || '草稿') +
        '\";position:fixed;top:40%;left:10%;font-size:72px;color:rgba(160,0,0,0.18);transform:rotate(-25deg);z-index:9999;}}'
      : '';
    return '<html><head><meta charset=\"utf-8\"><title>報價列印</title><style>' + wmStyle + '</style></head>' +
      '<body style=\"font-family:sans-serif;padding:16px\">' +
      (print.is_draft ? '<p style=\"color:#a33\"><strong>草稿</strong>（尚未送交核准）</p>' : '') +
      '<h2>工程報價單</h2><div>案號 ' + escapeHtml(print.project_no || projectNo) + '</div>' +
      zonesHtml +
      '<p>未稅 ' + money(t.pretax) + '｜稅 ' + money(t.tax) + '｜含稅 ' + money(t.with_tax) + '</p>' +
      '<p>已收丈量費 ' + money(f.measure) + '／啟動金 ' + money(f.startup) + '／規劃費 ' + money(f.planning) +
      '<br/>已扣 ' + money(t.deducted) + '｜應付 ' + money(t.payable) + '</p></body></html>';
  }

  /**
   * 沒有彈窗可用（LINE／內嵌頁常擋）時，改在本頁放一個看不見的框來列印，
   * 這樣仍可在列印視窗選「另存為 PDF」。
   */
  function printInHiddenFrame_(html) {
    var frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(frame);
    var doc = frame.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(function () {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } finally {
        setTimeout(function () { if (frame.parentNode) frame.parentNode.removeChild(frame); }, 60000);
      }
    }, 300);
  }

  async function printPreview(asPdf) {
    setBusy(true);
    // 彈窗要在按下去的當下就開，等資料回來才開會被 LINE／Safari 擋掉
    var w = null;
    try { w = window.open('', '_blank'); } catch (eOpen) { w = null; }
    try {
      var print = await loadPrintData_();
      var html = buildPrintHtml_(print);
      if (w && w.document) {
        w.document.write(html);
        w.document.close();
        w.focus();
        w.print();
      } else {
        printInHiddenFrame_(html);
      }
      setStatus(asPdf === true
        ? '已開列印視窗：目的地選「另存為 PDF」即可匯出'
        : '已開列印預覽', 'ok');
    } catch (e) {
      if (w && !w.closed) { try { w.close(); } catch (eClose) {} }
      setStatus((e && e.message) || '列印失敗', 'err');
    } finally {
      setBusy(false);
    }
  }

  function csvCell_(v) {
    var text = String(v == null ? '' : v);
    // 試算表會把開頭是 = + - @ 的文字當公式執行
    if (/^[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  /** 客人版報價轉成表格列（Excel 檔和複製貼上共用） */
  function buildPrintRows_(print) {
    var rows = [['空間', '工種', '項目', '單位', '數量', '金額', '說明']];
    function addLines(zoneName, lines, indent) {
      (lines || []).forEach(function (ln) {
        rows.push([zoneName, ln.tab || '', (indent ? '　加購：' : '') + (ln.item || ''), ln.unit || '',
          ln.qty == null ? '' : ln.qty, ln.amount == null ? '' : ln.amount, ln.note || ln.customer_note || '']);
        addLines(zoneName, ln.addons || [], true);
      });
    }
    (print.zones || []).forEach(function (z) {
      addLines(z.name || '', z.lines || [], false);
      rows.push([z.name || '', '', '空間小計', '', '', z.zone_subtotal == null ? '' : z.zone_subtotal, '']);
    });
    var t = print.totals || {};
    var f = print.fees_received || {};
    rows.push([]);
    rows.push(['', '', '未稅合計', '', '', t.pretax, '']);
    rows.push(['', '', '稅（5%）', '', '', t.tax, '']);
    rows.push(['', '', '含稅總計', '', '', t.with_tax, '']);
    rows.push(['', '', '已收丈量費', '', '', f.measure, '']);
    rows.push(['', '', '已收啟動金', '', '', f.startup, '']);
    rows.push(['', '', '已收規劃費', '', '', f.planning, '']);
    rows.push(['', '', '應付', '', '', t.payable, '']);
    return rows;
  }

  function rowsToCsv_(rows) {
    return rows.map(function (r) { return r.map(csvCell_).join(','); }).join('\r\n');
  }

  function rowsToTsv_(rows) {
    return rows.map(function (r) {
      return r.map(function (c) {
        var text = String(c == null ? '' : c).replace(/[\t\r\n]+/g, ' ');
        // 貼進試算表一樣會把 = + - @ 開頭當公式
        return /^[=+\-@]/.test(text) ? "'" + text : text;
      }).join('\t');
    }).join('\n');
  }

  async function exportExcel() {
    setBusy(true);
    try {
      var print = await loadPrintData_();
      var rows = buildPrintRows_(print);
      var csv = rowsToCsv_(rows);
      var name = '報價_' + (print.project_no || projectNo) + (print.is_draft ? '_草稿' : '') + '.csv';
      var blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
      var href = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = href;
      a.download = name;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        if (a.parentNode) a.parentNode.removeChild(a);
        URL.revokeObjectURL(href);
      }, 4000);
      // 手機的 LINE 瀏覽器常不能下載檔案：同時把表格文字複製起來，可直接貼進 Excel
      var copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(rowsToTsv_(rows));
          copied = true;
        }
      } catch (eCopy) { copied = false; }
      setStatus('已匯出 ' + name + (copied ? '（同時複製了表格內容，可直接貼進 Excel）' : '；若沒有開始下載，請改用「列印預覽」另存 PDF'), 'ok');
    } catch (e) {
      setStatus((e && e.message) || '匯出失敗', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function boot() {
    // 試用版寬版排版：只有網址帶 layout=wide 才套用，現行畫面不變
    if (qs('layout') === 'wide' && document.body && document.body.classList) {
      document.body.classList.add('qe-wide');
    }
    projectNo = qs('project_no') || qs('projectNo') || '';
    if (!projectNo) {
      $('headerSub').textContent = '網址缺少案號 project_no';
      setStatus('請從主控台案號進入', 'err');
      return;
    }
    $('headerSub').textContent = '案號 ' + projectNo + '｜登入中…';
    try {
      ensureAccountingApi_();
      var local = localHelper_();
      if (local && local.isLocalStaffPreview()) {
        session = local.buildLocalStaffSession();
        $('headerSub').textContent = '案號 ' + projectNo + '｜本機員工預覽';
      } else {
        session = await AccountingApi.initSession({ minPermission: 2 });
      }
      if (!session) return;
      if (window.QuoteEditorAi && QuoteEditorAi.bind) {
        quoteAiApi = QuoteEditorAi.bind({
          getSession: function () { return session; },
          getProjectNo: function () { return projectNo; },
          getStaffView: function () { return staffView; },
          getDraftRevision: function () { return draftRevision_(); },
          isRestoreChoicePending: function () { return restoreChoicePending_; },
          onImported: function (res) {
            if (restoreChoicePending_) {
              if (res && res.staff) staffView = res.staff;
              setStatus('匯入已寫入後端。請先選要恢復還是放棄這台的草稿，再看最新內容。', 'err');
              return;
            }
            if (res && res.staff) applyStaff(res, res.message || '已寫入草稿', { forceServer: true });
            else refresh();
          }
        });
      }
      await refresh();
    } catch (e) {
      setStatus((e && e.message) || '登入失敗', 'err');
    }
  }

  if ($('btnAddZone')) $('btnAddZone').onclick = addZone;
  if ($('btnSearch')) $('btnSearch').onclick = searchCatalog;
  if ($('btnPreflight')) $('btnPreflight').onclick = preflight;
  if ($('btnPrint')) $('btnPrint').onclick = function () { printPreview(false); };
  if ($('btnExportPdf')) $('btnExportPdf').onclick = function () { printPreview(true); };
  if ($('btnExportExcel')) $('btnExportExcel').onclick = exportExcel;
  if ($('btnRefresh')) $('btnRefresh').onclick = refresh;
  if ($('btnRetrySync')) $('btnRetrySync').onclick = function () {
    if (restoreChoicePending_) {
      setStatus('請先選要恢復還是放棄這台的草稿，再存檔。', 'err');
      return;
    }
    if (feeSameFieldConflict_) {
      setStatus(feeConflictMessage_(), 'err');
      return;
    }
    if (feeEditSeq_ !== feeSavedSeq_) saveFees(true);
    if (window.QuoteEditorGridUi && QuoteEditorGridUi.retryFailedSave) QuoteEditorGridUi.retryFailedSave();
  };
  if ($('btnExportInspection')) $('btnExportInspection').onclick = exportInspection_;
  if ($('btnRestoreDraft')) $('btnRestoreDraft').onclick = function () {
    restoreDecided_ = true;
    restoreChoicePending_ = true;
    discardLocalDraft_ = false;
    skipPersistForRestore_ = true;
    hideRestoreOffer_();
    setStatus('已恢復這台還沒同步的草稿，會自動補存', 'ok');
    refresh().then(function (ok) {
      if (!ok) {
        restoreDecided_ = false;
        restoreChoicePending_ = true;
        showRestoreOffer_(window.QuoteEditorGridUi && QuoteEditorGridUi.localDraftSnapshot
          ? QuoteEditorGridUi.localDraftSnapshot(gridContext())
          : null);
        setStatus('恢復草稿時重新載入失敗，這台的草稿還留著，請再試一次', 'err');
        return;
      }
      restoreChoicePending_ = false;
      if (restoreHold_ && window.QuoteEditorGridUi && QuoteEditorGridUi.holdAutosave) {
        QuoteEditorGridUi.holdAutosave(false);
        restoreHold_ = false;
      }
      // 剛才鎖住的表格要重畫成可以改
      if (staffView) renderZones(null);
      if (window.QuoteEditorGridUi && QuoteEditorGridUi.flushNow) return QuoteEditorGridUi.flushNow(20000);
    });
  };
  if ($('btnDiscardDraft')) $('btnDiscardDraft').onclick = function () {
    restoreDecided_ = true;
    restoreChoicePending_ = false;
    discardLocalDraft_ = true;
    hideRestoreOffer_();
    if (window.QuoteEditorGridUi && QuoteEditorGridUi.clearLocalDraft) {
      QuoteEditorGridUi.clearLocalDraft(gridContext());
    }
    discardLocalDraft_ = false;
    if (restoreHold_ && window.QuoteEditorGridUi && QuoteEditorGridUi.holdAutosave) {
      QuoteEditorGridUi.holdAutosave(false);
      restoreHold_ = false;
    }
    refresh();
  };
  watchFees();
  if (typeof window.addEventListener === 'function' && !window.__qeFeeBeforeUnload) {
    window.__qeFeeBeforeUnload = true;
    window.addEventListener('beforeunload', function (ev) {
      if (feeEditSeq_ === feeSavedSeq_ && !restoreChoicePending_) return;
      ev.preventDefault();
      ev.returnValue = '報價還有沒存完的內容';
      return ev.returnValue;
    });
  }
  // 按鈕點擊會把事件物件當第一個參數傳進來，不能直接當 quiet 用
  if ($('btnSaveFees')) $('btnSaveFees').onclick = function () { saveFees(false); };
  if ($('btnSend')) $('btnSend').onclick = sendQuote;
  if ($('btnApprove')) $('btnApprove').onclick = approveQuote;
  if ($('btnNewVersion')) $('btnNewVersion').onclick = newVersion;
  if ($('btnAddCustom')) $('btnAddCustom').onclick = function () {
    if ($('customBox')) $('customBox').hidden = !$('customBox').hidden;
    fillCustomParentOptions();
  };
  if ($('btnSaveCustom')) $('btnSaveCustom').onclick = saveCustom;
  if ($('zoneSelect')) $('zoneSelect').onchange = function () { fillCustomParentOptions(); };
  boot();
})();
