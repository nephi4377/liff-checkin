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

  function setStatus(msg, kind) {
    var el = $('statusLine');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'status' + (kind ? ' ' + kind : '');
  }

  function money(n) {
    return (Number(n) || 0).toLocaleString('zh-TW');
  }

  function setBusy(on) {
    busy = !!on;
    ['btnAddZone', 'btnSearch', 'btnPreflight', 'btnPrint', 'btnRefresh',
      'btnSaveFees', 'btnSend', 'btnApprove', 'btnNewVersion', 'btnAddCustom', 'btnSaveCustom'].forEach(function (id) {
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

  function withDraftRevision_(payload) {
    payload = payload || {};
    payload.draft_revision = draftRevision_();
    return payload;
  }

  function handleConflict_(res) {
    if (res && res.conflict) {
      setStatus(res.message || '資料已被更新，請重載', 'err');
      return true;
    }
    return false;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fillFeesFromStaff() {
    var fees = (staffView && staffView.quote && staffView.quote.fees_received) || {};
    if ($('feeMeasure')) $('feeMeasure').value = fees.measure != null ? fees.measure : 0;
    if ($('feeStartup')) $('feeStartup').value = fees.startup != null ? fees.startup : 0;
    if ($('feePlanning')) $('feePlanning').value = fees.planning != null ? fees.planning : 0;
    if ($('quoteDate')) $('quoteDate').value = (staffView && staffView.quote && staffView.quote.quote_date) || '';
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
    var res = await AccountingApi.quoteEditorAddZone(session, projectNo, DEFAULT_ZONE_NAME);
    if (!res || !res.success) throw new Error((res && res.message) || '自動建立空間失敗');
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
    var res = await AccountingApi.quoteEditorAddZone(session, projectNo, name);
    if (!res || !res.success) throw new Error((res && res.message) || '新增空間失敗');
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
        var res = await AccountingApi.quoteEditorAddZone(session, projectNo, DEFAULT_ZONE_NAME);
        if (!res || !res.success) throw new Error((res && res.message) || '自動建立空間失敗');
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
      '<span class=\"hint\">合約交接 stub 總價：' + money(handoff.total_with_tax) +
      '｜目前' + (editable ? '可編輯' : '已鎖定（請開新版本）') + '</span>';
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
      var res = await AccountingApi.quoteEditorAddLine(session, withDraftRevision_({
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
      }));
      if (handleConflict_(res)) throw new Error(res.message || '資料已被更新，請重載');
      if (!res || !res.success) throw new Error((res && res.message) || '儲存失敗');
      var newLineId = res.line && res.line.line_id;
      if (res.staff) applyStaff(res, '');
      // applyStaff 會重畫：必須把 line_id 寫回「重畫後」的列，否則下次暫存會刪舊建新
      stampSavedLine_(op.row_id, newLineId, op.zone_id);
      return { line_id: newLineId };
    }
    if (op.type === 'update') {
      var res2 = await AccountingApi.quoteEditorUpdateLine(session, withDraftRevision_({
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
        price_override_reason: op.payload.price_override_reason || ''
      }));
      if (handleConflict_(res2)) throw new Error(res2.message || '資料已被更新，請重載');
      if (!res2 || !res2.success) throw new Error((res2 && res2.message) || '儲存失敗');
      if (res2.staff) applyStaff(res2, '');
      return { line_id: op.line_id };
    }
    if (op.type === 'delete') {
      var resDel = await AccountingApi.quoteEditorDeleteLine(session, withDraftRevision_({
        project_no: projectNo,
        line_id: op.line_id
      }));
      if (handleConflict_(resDel)) throw new Error(resDel.message || '資料已被更新，請重載');
      if (!resDel || !resDel.success) throw new Error((resDel && resDel.message) || '刪除失敗');
      if (resDel.staff) applyStaff(resDel, '');
      return { line_id: op.line_id };
    }
    if (op.type === 'reorder') {
      var resRe = await AccountingApi.quoteEditorReorderLines(session, withDraftRevision_({
        project_no: projectNo,
        zone_id: op.zone_id,
        line_ids: op.line_ids || []
      }));
      if (handleConflict_(resRe)) throw new Error(resRe.message || '資料已被更新，請重載');
      if (!resRe || !resRe.success) throw new Error((resRe && resRe.message) || '排序失敗');
      if (resRe.staff) applyStaff(resRe, '');
      return {};
    }
    if (op.type === 'apply_layouts') {
      var resLay = await AccountingApi.quoteEditorApplyZoneLayouts(session, withDraftRevision_({
        project_no: projectNo,
        layouts: op.layouts || []
      }));
      if (handleConflict_(resLay)) throw new Error(resLay.message || '資料已被更新，請重載');
      if (!resLay || !resLay.success) throw new Error((resLay && resLay.message) || '搬移／排序失敗');
      if (resLay.staff) applyStaff(resLay, '');
      return {};
    }
    return {};
  }

  function gridContext() {
    return {
      trades: tradeTabs.slice(),
      editable: !(staffView && staffView.editable === false),
      localOnly: !!(staffView && staffView.local_fixture),
      projectNo: projectNo,
      version: (staffView && staffView.quote && staffView.quote.version) || 1,
      getFees: readFeeInputs,
      onStatus: function (msg, kind) { if (msg) setStatus(msg, kind); },
      onTotals: showLiveTotals,
      saveOp: saveGridOp,
      ensureZone: ensureZoneForSheet,
      ensureZoneForRow: ensureZoneForRow,
      pickNewZone: pickNewZoneForRow,
      deleteZone: async function (zoneId) {
        var res = await AccountingApi.quoteEditorDeleteZone(session, withDraftRevision_({
          project_no: projectNo,
          zone_id: zoneId
        }));
        if (handleConflict_(res)) throw new Error(res.message || '資料已被更新，請重載');
        if (!res || !res.success) throw new Error((res && res.message) || '刪空間失敗');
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
  function watchFees() {
    ['feeMeasure', 'feeStartup', 'feePlanning'].forEach(function (id) {
      var el = $(id);
      if (!el || el._qeWatch) return;
      el._qeWatch = true;
      el.addEventListener('input', function () {
        if (window.QuoteEditorGridUi) QuoteEditorGridUi.recalcFees();
        if (feeTimer) clearTimeout(feeTimer);
        feeTimer = setTimeout(function () {
          if (staffView && staffView.local_fixture) {
            setStatus('已自動暫存', 'ok');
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
      '<span class=\"hint\">合約交接 stub 總價：' + money(handoff.total_with_tax) +
      '｜目前' + (editable ? '可編輯' : '已鎖定（請開新版本）') + '</span>';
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
      '｜' + statusLabel(q.status) + '｜' + flag;
    var btnAp = $('btnApprove');
    if (btnAp) btnAp.hidden = !(staffView && staffView.can_approve);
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

  async function refresh() {
    setStatus('更新中…');
    setBusy(true);
    try {
      ensureAccountingApi_();
      var local = localHelper_();
      var res = null;
      var usedFixture = false;
      if (local && local.canUseLocalFixture(projectNo) && qs('fixture') === '1') {
        res = local.fixtureStaffPayload(projectNo);
        usedFixture = true;
      } else {
        try {
          res = await AccountingApi.quoteEditorGet(session, projectNo);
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
      applyStaff(res, usedFixture ? '已載入本機假資料（後端未連上時）' : '已更新');
      await loadTradeTabs(usedFixture);
    } catch (e) {
      setStatus((e && e.message) || '載入失敗', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function loadTradeTabs(preferFixture) {
    var sel = $('tradeSelect');
    var catalogErr = '';
    try {
      var local = localHelper_();
      var res = null;
      if (preferFixture && local && local.canUseLocalFixture(projectNo)) {
        res = local.fixtureCatalogPayload();
      } else {
        try {
          res = await AccountingApi.quoteEditorCatalog(session, projectNo, {});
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
      } else if (tradeTabs.length) {
        var failedTabs = [];
        var lists = await Promise.all(tradeTabs.map(function (tab) {
          return AccountingApi.quoteEditorCatalog(session, projectNo, { tab: tab }).catch(function () {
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
      var res = await AccountingApi.quoteEditorAddZone(session, projectNo, name);
      if (!res || !res.success) throw new Error((res && res.message) || '新增失敗');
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
      var res = await AccountingApi.quoteEditorCatalog(session, projectNo, { q: q, tab: tab });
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
    if (!quiet) setBusy(true);
    try {
      var res = await AccountingApi.quoteEditorSetFees(session, projectNo, readFeeInputs(), {
        quote_date: ($('quoteDate') && $('quoteDate').value) || ''
      });
      if (!res || !res.success) throw new Error((res && res.message) || '儲存失敗');
      if (quiet) {
        if (res.staff) staffView = res.staff;
        setStatus('已自動暫存', 'ok');
        if (window.QuoteEditorGridUi) QuoteEditorGridUi.recalcFees();
      } else {
        applyStaff(res, '已儲存扣費');
      }
    } catch (e) {
      setStatus((e && e.message) || '儲存失敗', 'err');
    } finally {
      if (!quiet) setBusy(false);
    }
  }

  async function sendQuote() {
    if (window.QuoteEditorGridUi && QuoteEditorGridUi.pendingDeletes().length) {
      setStatus('有列只在這台拿掉，還沒從報價刪除，先不要送出。', 'err');
      return;
    }
    setBusy(true);
    try {
      // Batch 2A：送出前先跑檢核；擋下就不打送出
      var pre = await AccountingApi.quoteEditorPreflight(session, projectNo);
      var preBox = $('preflightBox');
      if (preBox && pre) {
        preBox.hidden = false;
        preBox.textContent = JSON.stringify({
          ok_to_send: pre.ok_to_send, blockers: pre.blockers, warnings: pre.warnings,
          totals: pre.totals, message: pre.message
        }, null, 2);
      }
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
        var box = $('preflightBox');
        if (box && res) {
          box.hidden = false;
          box.textContent = JSON.stringify({
            ok_to_send: res.ok_to_send, blockers: res.blockers, warnings: res.warnings, message: res.message
          }, null, 2);
        }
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

  async function preflight() {
    setBusy(true);
    try {
      var res = await AccountingApi.quoteEditorPreflight(session, projectNo);
      if (!res || !res.success) throw new Error((res && res.message) || '檢查失敗');
      var box = $('preflightBox');
      if (box) {
        box.hidden = false;
        box.textContent = JSON.stringify({
          ok_to_send: res.ok_to_send, blockers: res.blockers, warnings: res.warnings,
          totals: res.totals, contract_handoff: res.contract_handoff
        }, null, 2);
      }
      setStatus(res.ok_to_send ? '檢查通過，可準備給客人' : '尚有需處理項目', res.ok_to_send ? 'ok' : 'err');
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

  async function printPreview() {
    setBusy(true);
    try {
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
      var w = window.open('', '_blank');
      if (!w) throw new Error('瀏覽器阻擋彈窗');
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
      w.document.write('<html><head><title>報價列印</title><style>' + wmStyle + '</style></head>' +
        '<body style=\"font-family:sans-serif;padding:16px\">' +
        (print.is_draft ? '<p style=\"color:#a33\"><strong>草稿</strong>（尚未送交核准）</p>' : '') +
        '<h2>工程報價單</h2><div>案號 ' + escapeHtml(print.project_no || projectNo) + '</div>' +
        zonesHtml +
        '<p>未稅 ' + money(t.pretax) + '｜稅 ' + money(t.tax) + '｜含稅 ' + money(t.with_tax) + '</p>' +
        '<p>已收丈量費 ' + money(f.measure) + '／啟動金 ' + money(f.startup) + '／規劃費 ' + money(f.planning) +
        '<br/>已扣 ' + money(t.deducted) + '｜應付 ' + money(t.payable) + '</p></body></html>');
      w.document.close();
      w.focus();
      w.print();
      setStatus('已開列印預覽', 'ok');
    } catch (e) {
      setStatus((e && e.message) || '列印失敗', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function boot() {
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
          onImported: function (res) {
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
  if ($('btnPrint')) $('btnPrint').onclick = printPreview;
  if ($('btnRefresh')) $('btnRefresh').onclick = refresh;
  watchFees();
  if ($('btnSaveFees')) $('btnSaveFees').onclick = saveFees;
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
