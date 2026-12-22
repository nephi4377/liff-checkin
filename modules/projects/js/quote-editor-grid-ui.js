/**
 * 報價試算表畫面：點格子打字、貼上、加購、自動暫存。
 * 單價只在這份同事用的表上，客人頁不走這裡。
 */
(function (root) {
  var DEFAULT_TRADES = ['木作工程', '系統櫃', '油漆工程', '水電工程', '泥作工程', '其他', '自訂'];
  var DEFAULT_UNITS = ['式', '尺', '台尺', '坪', '才', '組', '個', '米', '樘', '處', '片', '只', '車', '工', '座', '迴', '盞'];
  var ITEM_SUGGEST_LIMIT = 120;
  var CUSTOM_ITEM_LABEL = '（自填）';
  var UNIFIED_KEY = '__unified__';
  var NEW_ZONE_OPT = '__qe_new_zone__';
  var ZONE_PALETTE = ['#2f6f7e', '#8a5a2b', '#3d6b4f', '#6b4c7a', '#a15c4a', '#4a6fa5'];
  var states = {};
  var zoneSubs = {};
  var catalog = [];
  var trades = DEFAULT_TRADES.slice();
  var sheetEditable = true;

  function desktopDragEnabled() {
    try {
      return window.matchMedia && window.matchMedia('(min-width: 721px) and (pointer: fine)').matches;
    } catch (e) {
      return true;
    }
  }

  function zoneColor(zoneId, zones) {
    var list = zones || [];
    var idx = 0;
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].zone_id) === String(zoneId)) { idx = i; break; }
    }
    return ZONE_PALETTE[idx % ZONE_PALETTE.length];
  }

  function pushUndo(st, kind, beforeRows) {
    if (!st.undoStack) st.undoStack = [];
    st.undoStack.push({
      kind: kind || 'edit',
      rows: grid().snapshotRows(beforeRows || st.rows),
      deletedByZone: st.deletedByZone ? JSON.parse(JSON.stringify(st.deletedByZone)) : null,
      deleted: (st.deleted || []).slice(),
      lastRemoved: st.lastRemoved || null
    });
    if (st.undoStack.length > 30) st.undoStack.shift();
  }

  function serverIdSet(st) {
    var set = {};
    if (st.unified && st.serverIdsByZone) {
      Object.keys(st.serverIdsByZone).forEach(function (zid) {
        (st.serverIdsByZone[zid] || []).forEach(function (id) {
          if (id) set[String(id)] = true;
        });
      });
    } else {
      (st.serverIds || []).forEach(function (id) {
        if (id) set[String(id)] = true;
      });
    }
    return set;
  }

  /** 復原列：伺服器已無此 line_id 時改為重新建立（清 id、標 dirty），避免存檔後 Undo 送死 id。 */
  function reviveRowsForServer(st, rows) {
    var alive = serverIdSet(st);
    (rows || []).forEach(function (r) {
      if (!r) return;
      var id = r.line_id ? String(r.line_id) : '';
      if (!id || id.indexOf('local-') === 0) return;
      if (alive[id]) return;
      r.line_id = '';
      r.dirty = true;
      r.saved_unit_price = null;
      r.saved_qty = null;
      r.saved_amount = null;
      delete r.base;
      delete r.addUncertain;
      delete r.updateUncertain;
      delete r.sentSnap;
      delete r.sentSnaps;
    });
    // 加購若父列已變成新列，改掛 parent_row_id，清掉失效的 parent_line_id
    (rows || []).forEach(function (r) {
      if (!r || !isChild(r)) return;
      var parent = null;
      (rows || []).forEach(function (p) {
        if (parent || isChild(p)) return;
        if (r.parent_row_id && p.row_id === r.parent_row_id) parent = p;
      });
      if (parent) {
        r.parent_row_id = parent.row_id;
        r.parent_line_id = parent.line_id || '';
      }
    });
  }

  function applyUndo(st) {
    if (!st.undoStack || !st.undoStack.length) return false;
    var snap = st.undoStack.pop();
    var liveByKey = {};
    var liveByRow = {};
    (st.rows || []).forEach(function (r) {
      if (!r) return;
      if (r.row_id) liveByRow[String(r.row_id)] = r;
      if (r.client_line_key) liveByKey[String(r.client_line_key)] = r;
    });
    st.rows.length = 0;
    (snap.rows || []).forEach(function (r) {
      var live = (r.row_id && liveByRow[String(r.row_id)]) ||
        (r.client_line_key ? liveByKey[String(r.client_line_key)] : null);
      var copy;
      if (live) {
        // 還在畫面上的列只還原這一步的順序與空間。後來改過、已存好的數量不要退回快照裡的舊數字。
        copy = Object.assign({}, live);
        if (live.sentSnaps) copy.sentSnaps = live.sentSnaps.slice();
        copy.zone_id = r.zone_id;
        copy.parent_row_id = r.parent_row_id;
        copy.parent_line_id = r.parent_line_id;
        copy.depth = r.depth;
      } else {
        // 剛刪掉的列不在畫面上。刪除前若還不知道存了沒，送出紀錄要留著，重新載入才不會改用舊數字或蓋掉同事。
        // 後端已經刪掉的列，下面 reviveRowsForServer 會清掉這些紀錄再重新建立。
        copy = Object.assign({}, r);
        if (r.sentSnaps) copy.sentSnaps = r.sentSnaps.slice();
      }
      st.rows.push(copy);
    });
    reviveRowsForServer(st, st.rows);
    if (snap.deletedByZone) {
      // 已送出刪除的 id 不再掛在待刪清單（改走重新建立）
      var alive = serverIdSet(st);
      var nextDel = {};
      Object.keys(snap.deletedByZone).forEach(function (zid) {
        nextDel[zid] = (snap.deletedByZone[zid] || []).filter(function (id) {
          return id && alive[String(id)];
        });
      });
      st.deletedByZone = nextDel;
    }
    if (snap.deleted) {
      var alive2 = serverIdSet(st);
      st.deleted = snap.deleted.filter(function (id) { return id && alive2[String(id)]; });
    }
    st.lastRemoved = null;
    dropLiveUnresolvedDeletes(st);
    return true;
  }

  function grid() {
    return root.QuoteEditorGrid;
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function money(n) {
    return (Number(n) || 0).toLocaleString('zh-TW');
  }

  function findIdx(rows, rowId) {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].row_id === rowId) return i;
    }
    return -1;
  }

  function isChild(row) {
    return !!(row && (row.parent_row_id || row.parent_line_id));
  }

  function optionList(base, current) {
    var out = [];
    var seen = {};
    (base || []).concat(current ? [current] : []).forEach(function (name) {
      var v = String(name || '').trim();
      if (!v || seen[v]) return;
      seen[v] = true;
      out.push(v);
    });
    return out;
  }

  function zoneSelectHtml(row, ctx) {
    var value = row.zone_id == null ? '' : String(row.zone_id);
    var zones = (ctx && ctx.getZones && ctx.getZones()) || [];
    var lock = sheetEditable ? '' : ' disabled';
    var html = '<select data-row-id="' + esc(row.row_id) + '" data-field="zone_id" aria-label="空間"' + lock + '>';
    html += '<option value=""></option>';
    zones.forEach(function (z) {
      if (!z || !z.zone_id) return;
      html += '<option value="' + esc(String(z.zone_id)) + '"' +
        (String(z.zone_id) === value ? ' selected' : '') + '>' + esc(z.name || z.zone_id) + '</option>';
    });
    html += '<option value="' + esc(NEW_ZONE_OPT) + '">＋新空間</option>';
    html += '</select>';
    return html;
  }

  function selectHtml(row, field, label, options) {
    var value = row[field] == null ? '' : String(row[field]);
    var html = '<select data-row-id="' + esc(row.row_id) + '" data-field="' + field + '" aria-label="' + esc(label) + '"' +
      (sheetEditable ? '' : ' disabled') + '>';
    html += '<option value=""></option>';
    optionList(options, value).forEach(function (name) {
      html += '<option value="' + esc(name) + '"' + (name === value ? ' selected' : '') + '>' + esc(name) + '</option>';
    });
    html += '</select>';
    return html;
  }

  function textHtml(row, field, label) {
    var value = row[field] == null ? '' : String(row[field]);
    return '<input data-row-id="' + esc(row.row_id) + '" data-field="' + field + '" aria-label="' + esc(label) +
      '" value="' + esc(value) + '"' + (sheetEditable ? '' : ' disabled') + ' />';
  }

  function qtyHintHtml(row) {
    var text = grid().qtyMinHint ? grid().qtyMinHint(row) : '';
    return '<div class="hint" data-qty-hint-for="' + esc(row.row_id) + '">' + esc(text) + '</div>';
  }

  function pendingTagHtml(row) {
    var text = grid().pendingLabel ? grid().pendingLabel(row) : '';
    if (!text) return '';
    return '<div class="pending-tag" data-pending-for="' + esc(row.row_id) +
      '" style="display:inline-block;margin-top:2px;padding:0 6px;border-radius:8px;background:#fff3cd;color:#8a5a00;font-size:12px">' + esc(text) + '</div>';
  }

  function rowHtml(row, st) {
    var child = isChild(row);
    var noteHay = String(row.customer_note || '') + ' ' + String(row.internal_note || '');
    var cabinet = !child && (row.is_cabinet || (grid() && grid().looksLikeCabinet(row.item, row.unit, noteHay)));
    var amountText = String(row.item || '').trim() ? money(row.amount) : '';
    var bundle = cabinet && row.line_subtotal && row.line_subtotal !== row.amount
      ? '<div class="hint">含加購 ' + money(row.line_subtotal) + '</div>' : '';
    var lock = sheetEditable ? '' : ' disabled';
    var addonBtn = cabinet
      ? '<button type="button" class="btn-addon-add" data-act="addon" data-row-id="' + esc(row.row_id) + '" aria-label="加購"' + lock + '>＋加購</button>'
      : '';
    var zoneCell = child
      ? '<span class="hint">' + esc(resolveZoneLabel(row, st && st.ctx)) + '</span>'
      : zoneSelectHtml(row, st && st.ctx);
    var handle = (sheetEditable && desktopDragEnabled())
      ? '<span class="drag-handle" data-drag-handle="1" data-row-id="' + esc(row.row_id) +
        '" title="拖曳排序" aria-label="拖曳排序" role="button" tabindex="0">⋮⋮</span>'
      : '';
    var moveBtn = sheetEditable
      ? '<button type="button" class="btn-row-move" data-act="move-to" data-row-id="' + esc(row.row_id) +
        '" aria-label="移到…"' + lock + '>移到…</button>'
      : '';
    var zid = String(row.zone_id || '');
    var color = zoneColor(zid, (st && st.ctx && st.ctx.getZones && st.ctx.getZones()) || []);
    var conflictHtml = fieldConflictHtml_(row, lock);
    return '<tr class="' + (child ? 'addon' : '') + '" data-row-id="' + esc(row.row_id) +
      '" data-zone-id="' + esc(zid) + '" style="--zone-accent:' + color + '">' +
      '<td class="col-handle">' + handle + '</td>' +
      '<td class="col-zone">' + zoneCell + '</td>' +
      '<td>' + selectHtml(row, 'tab', '工種', trades) + '</td>' +
      '<td class="item-cell">' + textHtml(row, 'item', child ? '加購名稱' : '品名') + '</td>' +
      '<td>' + selectHtml(row, 'unit', '單位', DEFAULT_UNITS) + '</td>' +
      '<td>' + textHtml(row, 'qty', '數量') + qtyHintHtml(row) + '</td>' +
      '<td>' + textHtml(row, 'unit_price', '單價（同事）') + '</td>' +
      '<td class="amt" data-amount-for="' + esc(row.row_id) + '">' + amountText + bundle + pendingTagHtml(row) + '</td>' +
      '<td>' + textHtml(row, 'customer_note', '對客說明') + '</td>' +
      '<td>' + textHtml(row, 'internal_note', '內部備註') + '</td>' +
      '<td>' + textHtml(row, 'price_override_reason', '改價原因') + '</td>' +
      '<td class="row-actions">' +
        '<button type="button" class="btn-row-delete" data-act="delete" data-row-id="' + esc(row.row_id) + '" aria-label="刪除這列"' + lock + '>刪</button>' +
        '<button type="button" class="btn-row-insert" data-act="insert" data-row-id="' + esc(row.row_id) + '" aria-label="在下方插一列"' + lock + '>插</button>' +
        '<button type="button" class="btn-row-up" data-act="up" data-row-id="' + esc(row.row_id) + '" aria-label="上移"' + lock + '>上</button>' +
        '<button type="button" class="btn-row-down" data-act="down" data-row-id="' + esc(row.row_id) + '" aria-label="下移"' + lock + '>下</button>' +
        moveBtn +
        addonBtn +
      '</td></tr>' + conflictHtml;
  }

  function fieldConflictHtml_(row, lock) {
    var list = row && row.fieldConflicts;
    if (!list || !list.length) return '';
    var bits = list.map(function (one) {
      var label = grid().fieldConflictLabel ? grid().fieldConflictLabel(one.field) : one.field;
      var serverText = one.server == null || one.server === '' ? '空白' : String(one.server);
      var localText = one.local == null || one.local === '' ? '空白' : String(one.local);
      return '<div class="field-conflict">' +
        '<span>' + esc(label) + '：同事是 ' + esc(serverText) + '，這台是 ' + esc(localText) + '</span> ' +
        '<button type="button" data-act="keep-server" data-row-id="' + esc(row.row_id) + '" data-field="' + esc(one.field) + '"' + lock + '>用同事的</button> ' +
        '<button type="button" data-act="keep-local" data-row-id="' + esc(row.row_id) + '" data-field="' + esc(one.field) + '"' + lock + '>用這台的</button>' +
        '</div>';
    }).join('');
    return '<tr class="field-conflict-row" data-row-id="' + esc(row.row_id) + '"><td colspan="12">' +
      '<div class="field-conflict-box">兩邊改了同一欄，還沒選之前這一列不會自動存。' + bits + '</div></td></tr>';
  }

  function sectionHeaderHtml(st, zoneId, zoneName, rowsInZone, result) {
    var collapsed = !!(st.collapsedZones && st.collapsedZones[zoneId]);
    var count = 0;
    var sub = 0;
    (rowsInZone || []).forEach(function (r) {
      if (!r || grid().isBlank(r) || !String(r.item || '').trim()) return;
      count += 1;
      sub += Number(r.amount) || 0;
    });
    var tradeBits = [];
    if (result && result.groups) {
      var zoneTabs = {};
      (rowsInZone || []).forEach(function (r) {
        if (!r || !String(r.item || '').trim()) return;
        var tab = String(r.tab || '其他').trim() || '其他';
        zoneTabs[tab] = (zoneTabs[tab] || 0) + (Number(r.amount) || 0);
      });
      Object.keys(zoneTabs).forEach(function (tab) {
        tradeBits.push(esc(tab) + ' ' + money(zoneTabs[tab]));
      });
    }
    var color = zoneColor(zoneId, (st.ctx && st.ctx.getZones && st.ctx.getZones()) || []);
    var lock = sheetEditable ? '' : ' disabled';
    return '<tr class="zone-section-head" data-zone-id="' + esc(zoneId) + '" style="--zone-accent:' + color + '">' +
      '<td colspan="12">' +
        '<div class="zone-section-bar">' +
          '<button type="button" class="zone-collapse" data-act="toggle-zone" data-zone-id="' + esc(zoneId) +
            '" aria-expanded="' + (collapsed ? 'false' : 'true') + '">' +
            (collapsed ? '▸' : '▾') + '</button>' +
          '<strong class="zone-section-name">' + esc(zoneName || zoneId || '未分區') + '</strong>' +
          '<span class="hint">' + count + ' 項｜小計 ' + money(sub) +
            (tradeBits.length ? '｜' + tradeBits.join('／') : '') + '</span>' +
          '<span class="zone-section-actions">' +
            '<button type="button" data-act="add-in-zone" data-zone-id="' + esc(zoneId) + '"' + lock + '>＋新增項目</button>' +
            '<button type="button" data-act="move-zone-all" data-zone-id="' + esc(zoneId) + '"' + lock + '>整區移到…</button>' +
            '<button type="button" data-act="delete-zone" data-zone-id="' + esc(zoneId) + '"' + lock + '>刪空間</button>' +
          '</span>' +
        '</div>' +
      '</td></tr>';
  }

  function tocHtml(st, zoneOrder, zoneMeta) {
    var chips = zoneOrder.map(function (zid) {
      var meta = zoneMeta[zid] || {};
      return '<button type="button" class="zone-toc-chip" data-act="jump-zone" data-zone-id="' + esc(zid) + '">' +
        esc(meta.name || zid) + ' <span class="hint">' + (meta.count || 0) + '｜' + money(meta.sub || 0) + '</span></button>';
    }).join('');
    return '<div class="zone-toc sticky-toc" role="navigation" aria-label="空間導覽">' +
      '<button type="button" class="ghost" data-act="expand-all">全部展開</button>' +
      '<button type="button" class="ghost" data-act="collapse-all">全部收合</button>' +
      chips +
      '</div>';
  }

  function summaryText(result) {
    if (!result) return '';
    var bits = (result.groups || []).map(function (g) {
      return g.tab + '小計 ' + money(g.subtotal);
    });
    bits.push('空間小計 ' + money(result.zone_subtotal));
    return bits.join('／');
  }

  function storage() {
    try { return root.localStorage || null; } catch (e) { return null; }
  }

  function draftKey(ctx) {
    return 'qe-sheet:' + (ctx.projectNo || '') + ':' + (ctx.version || 1);
  }

  function readAll(ctx) {
    var store = storage();
    if (!store) return null;
    try { return JSON.parse(store.getItem(draftKey(ctx)) || 'null'); } catch (e2) { return null; }
  }

  function resolveZoneLabel(row, ctx) {
    var zid = String(row && row.zone_id || '').trim();
    if (!zid) return '—';
    var zones = (ctx && ctx.getZones && ctx.getZones()) || [];
    var hit = zones.filter(function (z) { return String(z.zone_id) === zid; })[0];
    return (hit && hit.name) || zid;
  }

  function restoreChoicePending_(st) {
    if (!st || !st.ctx) return false;
    if (typeof st.ctx.isRestoreChoicePending === 'function') return !!st.ctx.isRestoreChoicePending();
    return !!st.ctx.restoreChoicePending;
  }

  function writeDraft(st) {
    var store = storage();
    if (!store) return;
    // 還沒選恢復或放棄時，畫面上是後端內容，寫回去會把未同步草稿蓋掉
    if (restoreChoicePending_(st)) return;
    var all = readAll(st.ctx) || { zones: {} };
    if (!all.zones) all.zones = {};
    if (st.unified) {
      // 單表一次涵蓋全部空間：整包重寫，避免「列已刪掉或搬走」的空間留著舊草稿，重新整理後舊列又跑回來
      all.zones = {};
      var byZone = {};
      (st.rows || []).forEach(function (r) {
        if (!r || grid().isBlank(r)) return;
        var zid = String(r.zone_id || '').trim() || (st.ctx.pendingZoneId || '__unset__');
        if (!byZone[zid]) byZone[zid] = [];
        byZone[zid].push(r);
      });
      var serverZoneOf = {};
      Object.keys(st.serverIdsByZone || {}).forEach(function (zid) {
        (st.serverIdsByZone[zid] || []).forEach(function (id) { if (id) serverZoneOf[String(id)] = zid; });
      });
      Object.keys(byZone).forEach(function (zid) {
        // 已存的列被搬到別的空間、還沒存回去：在草稿上做記號，重新載入後才知道要照這台的空間放
        var chunk = byZone[zid].map(function (r) {
          var was = r.line_id ? serverZoneOf[String(r.line_id)] : '';
          return (was && was !== zid) ? Object.assign({}, r, { moved: true }) : r;
        });
        grid().ensureTrailingBlank(chunk);
        grid().trimExtraTrailing(chunk);
        all.zones[zid] = {
          rows: chunk,
          deletedLineIds: ((st.deletedByZone && st.deletedByZone[zid]) || []).slice()
        };
      });
      if (st.deletedByZone) {
        Object.keys(st.deletedByZone).forEach(function (zid) {
          if (byZone[zid]) return;
          if (!all.zones[zid]) all.zones[zid] = { rows: [grid().blankRow({ zone_id: zid })], deletedLineIds: [] };
          all.zones[zid].deletedLineIds = (st.deletedByZone[zid] || []).slice();
        });
      }
      all.unresolvedDeletes = (st.unresolvedDeletes || []).map(function (one) {
        return { key: String(one.key), zone_id: one.zone_id || '' };
      }).filter(function (one) { return one.key; });
      all.uncertainDeletes = (st.uncertainDeletes || []).map(function (one) {
        return { line_id: String(one.line_id), zone_id: one.zone_id || '' };
      }).filter(function (one) { return one.line_id; });
    } else {
      all.zones[st.zone.zone_id] = { rows: st.rows, deletedLineIds: st.deleted || [] };
    }
    all.saved_at = new Date().toISOString();
    all.source_revision = (st.ctx && st.ctx.getDraftRevision) ? st.ctx.getDraftRevision() : null;
    all.unsynced = draftHasPendingRows_(st);
    try { store.setItem(draftKey(st.ctx), JSON.stringify(all)); } catch (e) { /* 滿了就略過 */ }
  }

  function draftHasPendingRows_(st) {
    if (!st) return false;
    var rows = st.rows || [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r || grid().isBlank(r)) continue;
      if (r.dirty || (!r.line_id && String(r.item || '').trim())) return true;
    }
    var dels = st.deletedByZone || {};
    var keys = Object.keys(dels);
    for (var k = 0; k < keys.length; k++) {
      if ((dels[keys[k]] || []).length) return true;
    }
    if (st.deleted && st.deleted.length) return true;
    if (st.unresolvedDeletes && st.unresolvedDeletes.length) return true;
    if (st.uncertainDeletes && st.uncertainDeletes.length) return true;
    if (grid() && grid().fieldConflictMessage && grid().fieldConflictMessage(rows)) return true;
    if (!grid()) return false;
    var plan = grid().autosavePlan(st.rows || [], autosaveOpts(st));
    return (plan.ops || []).some(function (op) {
      return op.type === 'apply_layouts' || op.type === 'reorder';
    });
  }

  function draftHasUnsynced_(st) {
    if (!st) return false;
    if (st.flushing || st.timer) return true;
    return draftHasPendingRows_(st);
  }


  function localDraftNeedsChoice_(all) {
    if (!all || !all.zones) return false;
    if (all.unsynced) return true;
    var zids = Object.keys(all.zones);
    for (var i = 0; i < zids.length; i++) {
      var z = all.zones[zids[i]] || {};
      var rows = z.rows || [];
      for (var r = 0; r < rows.length; r++) {
        if (rows[r] && rows[r].dirty) return true;
      }
      if ((z.deletedLineIds || []).length) return true;
    }
    return false;
  }

  function clearLocalDraft(ctx) {
    var store = storage();
    if (!store || !ctx) return;
    try { store.removeItem(draftKey(ctx)); } catch (e) { /* ignore */ }
  }

  function setSyncState_(st, state, detail) {
    if (st && st.ctx && typeof st.ctx.onSyncState === 'function') {
      st.ctx.onSyncState(state, detail || '');
    }
  }

  function collectIds(zone) {
    var ids = [];
    ((zone && zone.lines) || []).forEach(function (ln) {
      if (ln.line_id) ids.push(ln.line_id);
      (ln.addons || []).forEach(function (ad) { if (ad.line_id) ids.push(ad.line_id); });
    });
    return ids;
  }

  function feesOf(st) {
    if (st.ctx && typeof st.ctx.getFees === 'function') return st.ctx.getFees() || {};
    return {};
  }

  function reportTotals() {
    var pretax = 0;
    var any = false;
    Object.keys(zoneSubs).forEach(function (id) {
      any = true;
      pretax += Number(zoneSubs[id].zone_subtotal) || 0;
    });
    if (!any) {
      var ust = states[UNIFIED_KEY];
      if (ust && ust.lastResult) {
        pretax = Number(ust.lastResult.zone_subtotal) || 0;
        any = true;
      }
    }
    if (!any) return;
    var sample = states[UNIFIED_KEY] || null;
    if (!sample) {
      Object.keys(states).forEach(function (id) { if (!sample) sample = states[id]; });
    }
    var totals = grid().totalsFromPretax(pretax, sample ? feesOf(sample) : {});
    if (sample && sample.ctx && sample.ctx.onTotals) sample.ctx.onTotals(totals);
  }

  function publish(st) {
    var result = grid().recalc(st.rows, feesOf(st));
    st.lastResult = result;
    if (st.unified) {
      zoneSubs[UNIFIED_KEY] = { zone_subtotal: result.zone_subtotal };
    } else {
      zoneSubs[st.zone.zone_id] = { zone_subtotal: result.zone_subtotal };
    }
    var sumEl = st.host.querySelector('.trade-sum');
    if (sumEl) sumEl.textContent = summaryText(result);
    var card = st.host.parentElement;
    if (card) {
      var title = card.querySelector('[data-sheet-sub]');
      if (title) title.textContent = '工項小計 ' + money(result.zone_subtotal);
      if (!st.unified) {
        var zsub = card.querySelector('[data-zone-sub]');
        if (zsub) zsub.textContent = '空間小計 ' + money(result.zone_subtotal);
      }
    }
    st.rows.forEach(function (row) {
      var cell = st.host.querySelector('[data-amount-for="' + row.row_id + '"]');
      if (!cell) return;
      var text = String(row.item || '').trim() ? money(row.amount) : '';
      var child = isChild(row);
      var cabinet = !child && row.is_cabinet;
      var bundle = cabinet && row.line_subtotal && row.line_subtotal !== row.amount
        ? '<div class="hint">含加購 ' + money(row.line_subtotal) + '</div>' : '';
      cell.innerHTML = text + bundle + pendingTagHtml(row);
      var hintEl = st.host.querySelector('[data-qty-hint-for="' + row.row_id + '"]');
      if (hintEl) hintEl.textContent = grid().qtyMinHint ? grid().qtyMinHint(row) : '';
    });
    reportTotals();
    return result;
  }

  function focusCell(host, rowId, field, caret, caretEnd) {
    var el = host.querySelector('[data-row-id="' + rowId + '"][data-field="' + field + '"]');
    if (!el) return;
    el.focus();
    if (el.setSelectionRange && caret != null) {
      var len = String(el.value || '').length;
      var pos = Math.min(caret, len);
      var end = caretEnd != null ? Math.min(Math.max(caretEnd, pos), len) : pos;
      try { el.setSelectionRange(pos, end); } catch (e) { /* 下拉沒有游標 */ }
    }
  }

  /** 重畫前記下游標在哪一格、第幾個字，重畫後放回去（不然打到一半會被踢出格子） */
  function captureFocus(st) {
    var el = null;
    try { el = document.activeElement; } catch (e) { el = null; }
    if (!el || !st || !st.host || !st.host.contains(el) || !el.getAttribute) return null;
    var rowId = el.getAttribute('data-row-id');
    var field = el.getAttribute('data-field');
    if (!rowId || !field) return null;
    var start = null;
    var end = null;
    try { start = el.selectionStart; end = el.selectionEnd; } catch (e2) { start = null; end = null; }
    return { rowId: rowId, field: field, start: start, end: end };
  }

  function render(st, focus) {
    sheetEditable = !(st.ctx && st.ctx.editable === false) && !restoreChoicePending_(st);
    if (!st.collapsedZones) st.collapsedZones = {};
    var result = grid().recalc(st.rows, feesOf(st));
    var zones = (st.ctx && st.ctx.getZones && st.ctx.getZones()) || [];
    var zoneName = {};
    zones.forEach(function (z) {
      if (z && z.zone_id) zoneName[String(z.zone_id)] = z.name || z.zone_id;
    });
    var byZone = {};
    var zoneOrder = [];
    var blanks = [];
    var lastIndex = (st.rows || []).length - 1;
    (st.rows || []).forEach(function (r, ri) {
      if (!r) return;
      // 已指定空間的空白列（「＋新增項目到某空間」「插」出來的）畫在該空間裡；只有最後那列備用空白列留在表尾
      if (grid().isBlank(r) && (ri === lastIndex || !String(r.zone_id || ''))) { blanks.push(r); return; }
      var zid = String(r.zone_id || '') || '__empty__';
      if (!byZone[zid]) {
        byZone[zid] = [];
        zoneOrder.push(zid);
      }
      byZone[zid].push(r);
    });
    zones.forEach(function (z) {
      var zid = z && String(z.zone_id || '');
      if (!zid || byZone[zid]) return;
      byZone[zid] = [];
      zoneOrder.push(zid);
    });
    var zoneMeta = {};
    var body = '';
    zoneOrder.forEach(function (zid) {
      var rowsIn = byZone[zid] || [];
      var count = 0;
      var sub = 0;
      rowsIn.forEach(function (r) {
        if (!String(r.item || '').trim()) return;
        count += 1;
        sub += Number(r.amount) || 0;
      });
      zoneMeta[zid] = { name: zoneName[zid] || (zid === '__empty__' ? '未指定空間' : zid), count: count, sub: sub };
      body += sectionHeaderHtml(st, zid, zoneMeta[zid].name, rowsIn, result);
      if (st.collapsedZones[zid]) return;
      rowsIn.forEach(function (r) { body += rowHtml(r, st); });
      body += '<tr class="zone-section-foot" data-zone-id="' + esc(zid) + '"><td colspan="12">' +
        '<button type="button" class="btn-add-in-zone" data-act="add-in-zone" data-zone-id="' + esc(zid) + '"' +
        (sheetEditable ? '' : ' disabled') + '>＋新增項目到' + esc(zoneMeta[zid].name) + '</button></td></tr>';
    });
    blanks.forEach(function (r) { body += rowHtml(r, st); });
    var canUndo = (st.undoStack && st.undoStack.length) || st.lastRemoved;
    var undo = canUndo
      ? '<button type="button" class="ghost btn-undo" data-act="undo">復原（' +
        ((st.undoStack && st.undoStack.length) || (st.lastRemoved ? 1 : 0)) + '）</button>'
      : '';
    var prevWrap = st.host.querySelector('.sheet-wrap');
    var keepScrollLeft = prevWrap ? prevWrap.scrollLeft : 0;
    // 換掉整張表的瞬間，瀏覽器會替「正在打字的那一格」補發一次 change（值是舊畫面上的字）。
    // 內容早就隨打字記進 st.rows 了，這次補發要略過，否則會把剛帶入的品名蓋回打到一半的字。
    var html =
      tocHtml(st, zoneOrder.filter(function (zid) { return zid !== '__empty__' || (byZone[zid] || []).length; }), zoneMeta) +
      '<div class="sheet-wrap"><table class="sheet"><thead><tr>' +
      '<th class="col-handle"></th><th class="col-zone">空間</th><th>工種</th><th>品名</th><th>單位</th><th>數量</th><th>單價</th><th>小計</th><th>對客說明</th><th>內部備註</th><th>改價原因</th><th class="row-actions"></th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>' +
      '<div class="trade-sum hint"></div>' +
      '<p class="hint">桌機可拖 ⋮⋮ 把手調序／跨空間；手機用上／下或「移到…」。Tab 往右、Enter 往下；可貼 Excel。成本不會出現在客人頁。</p>' +
      undo +
      '<div class="suggest" hidden></div>' +
      '<div class="drop-line" hidden></div>';
    st.rendering = true;
    try {
      st.host.innerHTML = html;
    } finally {
      st.rendering = false;
    }
    publish(st);
    bindDrag(st);
    if (keepScrollLeft) {
      var nextWrap = st.host.querySelector('.sheet-wrap');
      if (nextWrap) nextWrap.scrollLeft = keepScrollLeft;
    }
    if (focus && focus.rowId) {
      // 只是把游標放回原位時，不要因為「又聚焦到品名格」就把建議清單重新打開
      st.quietFocus = !!focus.restore;
      try {
        focusCell(st.host, focus.rowId, focus.field, focus.start, focus.end);
      } finally {
        st.quietFocus = false;
      }
      if (focus.keepSuggest && focus.field === 'item') {
        var itemEl = st.host.querySelector('[data-row-id="' + focus.rowId + '"][data-field="item"]');
        if (itemEl) showSuggest(st, itemEl);
      }
    }
  }

  /** 後端回來要重畫時用：游標留原位，品名建議清單開著就繼續開著 */
  function rerenderKeepingFocus(st) {
    var focus = captureFocus(st);
    var box = st.host.querySelector('.suggest');
    if (focus) focus.restore = true;
    if (focus && box && !box.hidden) focus.keepSuggest = true;
    render(st, focus);
  }

  function addMayHaveLanded(item) {
    if (!item || item.line_id || !item.client_line_key) return false;
    return !!(item.addUncertain || item.base || item.sentSnap || (item.sentSnaps && item.sentSnaps.length));
  }

  function lostAddAlreadyCounted(st, key) {
    return !!(st && st.countedLostAdds && key && st.countedLostAdds[String(key)]);
  }

  function rememberCountedLostAdds(st, hitsByKey) {
    if (!st || !hitsByKey) return;
    if (!st.countedLostAdds) st.countedLostAdds = {};
    Object.keys(hitsByKey).forEach(function (key) {
      if (key) st.countedLostAdds[String(key)] = true;
    });
  }

  function rememberUnresolvedDelete(st, item) {
    if (!addMayHaveLanded(item)) return;
    if (!st.unresolvedDeletes) st.unresolvedDeletes = [];
    var key = String(item.client_line_key);
    var exists = st.unresolvedDeletes.some(function (one) { return one && one.key === key; });
    if (!exists) st.unresolvedDeletes.push({ key: key, zone_id: item.zone_id || '' });
  }

  function forgetUnresolvedDelete(st, key) {
    if (!st || !key || !st.unresolvedDeletes) return;
    var want = String(key);
    st.unresolvedDeletes = st.unresolvedDeletes.filter(function (one) { return !one || one.key !== want; });
  }

  function dropLiveUnresolvedDeletes(st) {
    if (!st || !st.unresolvedDeletes || !st.unresolvedDeletes.length) return;
    var live = {};
    (st.rows || []).forEach(function (row) {
      if (row && row.client_line_key) live[String(row.client_line_key)] = true;
    });
    st.unresolvedDeletes = st.unresolvedDeletes.filter(function (one) {
      return one && one.key && !live[one.key];
    });
  }

  function copyUnresolvedDeletes_(list) {
    var out = [];
    var seen = {};
    (list || []).forEach(function (one) {
      if (!one || !one.key || seen[String(one.key)]) return;
      seen[String(one.key)] = true;
      out.push({ key: String(one.key), zone_id: one.zone_id || '' });
    });
    return out;
  }

  /** 重新載入會把後端那一列畫回來。這台已經按過刪、只是還不知道列編號的，要再拿掉並接著刪。 */
  function settleUnresolvedDeletesAfterReload_(st) {
    if (!st || !st.unresolvedDeletes || !st.unresolvedDeletes.length) return;
    var pending = {};
    st.unresolvedDeletes.forEach(function (one) {
      if (one && one.key) pending[String(one.key)] = one;
    });
    var keptRows = [];
    (st.rows || []).forEach(function (row) {
      var key = row && row.client_line_key ? String(row.client_line_key) : '';
      if (!key || !pending[key]) {
        keptRows.push(row);
        return;
      }
      if (row.line_id) {
        rememberDelete(st, row.line_id, row.zone_id || pending[key].zone_id);
        if (st.unified) {
          st.serverIdsByZone = st.serverIdsByZone || {};
          var zid = String(row.zone_id || pending[key].zone_id || '');
          if (!st.serverIdsByZone[zid]) st.serverIdsByZone[zid] = [];
          if (st.serverIdsByZone[zid].indexOf(row.line_id) < 0) st.serverIdsByZone[zid].push(row.line_id);
        }
        delete pending[key];
      }
    });
    st.rows = keptRows;
    st.unresolvedDeletes = copyUnresolvedDeletes_(Object.keys(pending).map(function (key) { return pending[key]; }));
    if (grid().ensureTrailingBlank) grid().ensureTrailingBlank(st.rows);
  }

  function rememberUncertainDelete(st, lineId, zoneId) {
    if (!st || !lineId || String(lineId).indexOf('local-') === 0) return;
    if (!st.uncertainDeletes) st.uncertainDeletes = [];
    var want = String(lineId);
    var exists = st.uncertainDeletes.some(function (one) { return one && String(one.line_id) === want; });
    if (!exists) st.uncertainDeletes.push({ line_id: want, zone_id: zoneId || '' });
  }

  function forgetUncertainDelete(st, lineId) {
    if (!st || !lineId || !st.uncertainDeletes) return;
    var want = String(lineId);
    st.uncertainDeletes = st.uncertainDeletes.filter(function (one) { return !one || String(one.line_id) !== want; });
  }

  function copyUncertainDeletes_(list) {
    var out = [];
    var seen = {};
    (list || []).forEach(function (one) {
      if (!one || !one.line_id || seen[String(one.line_id)]) return;
      seen[String(one.line_id)] = true;
      out.push({ line_id: String(one.line_id), zone_id: one.zone_id || '' });
    });
    return out;
  }

  function clearDeadLineId_(row) {
    if (!row) return;
    row.line_id = '';
    row.dirty = true;
    row.saved_unit_price = null;
    row.saved_qty = null;
    row.saved_amount = null;
    delete row.base;
    delete row.addUncertain;
    delete row.updateUncertain;
    delete row.sentSnap;
    delete row.sentSnaps;
  }

  function dropServerLineId_(st, lineId) {
    if (!st || !lineId) return;
    var want = String(lineId);
    if (st.unified) {
      Object.keys(st.serverIdsByZone || {}).forEach(function (zid) {
        st.serverIdsByZone[zid] = (st.serverIdsByZone[zid] || []).filter(function (id) { return String(id) !== want; });
      });
      Object.keys(st.deletedByZone || {}).forEach(function (zid) {
        st.deletedByZone[zid] = (st.deletedByZone[zid] || []).filter(function (id) { return String(id) !== want; });
      });
    } else {
      st.serverIds = (st.serverIds || []).filter(function (id) { return String(id) !== want; });
      st.deleted = (st.deleted || []).filter(function (id) { return String(id) !== want; });
    }
  }

  /**
   * 重新載入合併前先處理「刪除結果還不確定」的列。
   * 已復原、後端也已經沒有這列：清掉舊編號，改成待新增，合併時才留得住。
   * 沒復原、後端也已經沒有：刪除已確定，清掉這筆紀錄，避免一直顯示未同步。
   */
  function prepareUncertainDeletesBeforeReload_(displayZones, all, prev) {
    var pending = copyUncertainDeletes_(
      ((prev && prev.uncertainDeletes) || []).concat((all && all.uncertainDeletes) || [])
    );
    if (!pending.length) return pending;
    var onServer = {};
    (displayZones || []).forEach(function (zone) {
      ((zone && zone.lines) || []).forEach(function (line) {
        if (line && line.line_id) onServer[String(line.line_id)] = true;
        (line && line.addons || []).forEach(function (ad) {
          if (ad && ad.line_id) onServer[String(ad.line_id)] = true;
        });
      });
    });
    var localById = {};
    Object.keys((all && all.zones) || {}).forEach(function (zid) {
      ((all.zones[zid] && all.zones[zid].rows) || []).forEach(function (row) {
        if (row && row.line_id) localById[String(row.line_id)] = row;
      });
    });
    var remain = [];
    pending.forEach(function (one) {
      var id = String(one.line_id);
      if (onServer[id]) {
        remain.push(one);
        return;
      }
      var local = localById[id];
      if (local) clearDeadLineId_(local);
    });
    if (all) all.uncertainDeletes = remain;
    if (prev) prev.uncertainDeletes = remain;
    return remain;
  }

  /** 刪除結果還不確定、列又被復原回來：先查這列還在不在，再決定保留編號或重新新增。 */
  async function resolveUndoneDeletes(st) {
    st = liveState(st) || st;
    var pending = (st.uncertainDeletes || []).slice();
    if (!pending.length) return true;
    var live = {};
    (st.rows || []).forEach(function (row) {
      if (row && row.line_id) live[String(row.line_id)] = row;
    });
    var restored = pending.filter(function (one) { return one && live[String(one.line_id)]; });
    if (!restored.length) return true;
    if (!st.ctx.findSavedLine) {
      writeDraft(st);
      reportSaveError(st, new Error('還不確定剛刪的列有沒有從報價拿掉'), '復原前還不確定這列有沒有刪掉，先不要當成已同步');
      return false;
    }
    var lookedRev = null;
    var gone = 0;
    var hits = {};
    for (var i = 0; i < restored.length; i++) {
      var one = restored[i];
      try {
        var hit = await st.ctx.findSavedLine(one.line_id);
        st = liveState(st) || st;
        hits[String(one.line_id)] = hit || { present: false };
        if (!hit || !hit.present) gone += 1;
        if (hit && hit.draft_revision != null) lookedRev = hit.draft_revision;
      } catch (errFind) {
        writeDraft(st);
        reportSaveError(st, errFind, '復原前查不到這列還在不在報價裡，先不要當成已同步');
        return false;
      }
    }
    var pageRev = st.ctx.getDraftRevision ? Number(st.ctx.getDraftRevision()) : NaN;
    var looked = Number(lookedRev);
    if (gone && isFinite(pageRev) && isFinite(looked) && looked !== pageRev && looked !== pageRev + gone) {
      var conflictErr = new Error('別人剛改過這份報價，這次沒有存進去。請按下方「重新載入」：你剛改的會留在畫面上，載入後自動補存。');
      conflictErr.conflict = true;
      restored.forEach(function (item) {
        var row = null;
        (st.rows || []).forEach(function (r) { if (r && String(r.line_id) === String(item.line_id)) row = r; });
        if (row && hits[String(item.line_id)] && !hits[String(item.line_id)].present) clearDeadLineId_(row);
      });
      writeDraft(st);
      reportSaveError(st, conflictErr, '復原前發現別人剛改過這份報價');
      return false;
    }
    if (gone && lookedRev != null && st.ctx.adoptDraftRevision) st.ctx.adoptDraftRevision(lookedRev);
    restored.forEach(function (item) {
      var hit = hits[String(item.line_id)];
      var row = null;
      (st.rows || []).forEach(function (r) { if (r && String(r.line_id) === String(item.line_id)) row = r; });
      if (!row) return;
      if (hit && hit.present) {
        forgetUncertainDelete(st, item.line_id);
        return;
      }
      clearDeadLineId_(row);
      dropServerLineId_(st, item.line_id);
      forgetUncertainDelete(st, item.line_id);
      st.flushAgain = true;
    });
    writeDraft(st);
    return true;
  }

  function rememberDelete(st, lineId, zoneId) {
    if (!lineId || String(lineId).indexOf('local-') === 0) return;
    if (st.unified) {
      var zid = String(zoneId || '').trim();
      if (!st.deletedByZone) st.deletedByZone = {};
      if (!st.deletedByZone[zid]) st.deletedByZone[zid] = [];
      if (st.deletedByZone[zid].indexOf(lineId) < 0) st.deletedByZone[zid].push(lineId);
      return;
    }
    if (st.deleted.indexOf(lineId) < 0) st.deleted.push(lineId);
  }

  function showSuggest(st, input) {
    var box = st.host.querySelector('.suggest');
    if (!box) return;
    var q = input.value || '';
    var rowId = input.getAttribute('data-row-id');
    var idx = findIdx(st.rows, rowId);
    var row = st.rows[idx];
    var tab = row && row.tab;
    var hits;
    var hidden = 0;
    if (trialEdit(st)) {
      // 試用：選了工種就整個工種全列，不再只給前 120 筆；沒選工種只打字時才限量，並講明還有幾項沒列
      hits = grid().suggestItems(catalog, q, tab, Infinity);
      if (!tab && hits.length > ITEM_SUGGEST_LIMIT) {
        hidden = hits.length - ITEM_SUGGEST_LIMIT;
        hits = hits.slice(0, ITEM_SUGGEST_LIMIT);
      }
    } else {
      hits = grid().suggestItems(catalog, q, tab, ITEM_SUGGEST_LIMIT);
    }
    var html = '<button type="button" class="suggest-custom" data-suggest-custom="1">' +
      esc(CUSTOM_ITEM_LABEL) + '（名稱、單位、單價手打）</button>';
    if (hidden) {
      html += '<div class="hint" style="padding:0.45rem">符合的還有 ' + hidden + ' 項沒列出，請先選工種或多打幾個字</div>';
    }
    if (!tab && !hits.length) {
      html += '<div class="hint" style="padding:0.45rem">請先選工種，或點「' + esc(CUSTOM_ITEM_LABEL) + '」手打</div>';
    } else if (tab && !hits.length && q) {
      html += '<div class="hint" style="padding:0.45rem">此工種沒有符合「' + esc(q) + '」的細項，可選自填</div>';
    }
    html += hits.map(function (hit, i) {
      return '<button type="button" data-suggest="' + i + '">' + esc(hit.item) + '｜' + esc(hit.unit) + '｜' + money(hit.price) + '</button>';
    }).join('');
    box.innerHTML = html;
    box.hidden = false;
    box._hits = hits;
    box._rowId = rowId;
    var rect = input.getBoundingClientRect();
    var hostRect = st.host.getBoundingClientRect();
    box.style.left = (rect.left - hostRect.left) + 'px';
    box.style.top = (rect.bottom - hostRect.top) + 'px';
  }

  function pickSuggest(st, hit, rowId) {
    var idx = findIdx(st.rows, rowId);
    if (idx < 0 || !hit) return;
    grid().applyCatalogHit(st.rows[idx], hit);
    // 試用：不看品名猜加購，選了就是獨立一列；要算加購請按櫃子的「＋加購」
    var placed = trialEdit(st) ? { moved: false } : grid().placeAddonIfNeeded(st.rows, idx);
    var focusId = st.rows[idx] ? st.rows[idx].row_id : rowId;
    if (placed.moved) {
      st.rows.forEach(function (r) { if (r.item === hit.item && isChild(r)) focusId = r.row_id; });
    }
    render(st, { rowId: focusId, field: 'qty' });
    schedule(st);
    if (st.ctx.onStatus) {
      var pickedMsg = placed.moved ? '已掛到櫃子下面，單位和單價已帶入，仍可改' : '已帶入單位和單價，仍可改';
      if (trialEdit(st) && hit.likely_addon) {
        pickedMsg = '已帶入單位和單價，這是獨立一列。要算成某座櫃子的加購，請改按那座櫃子的「＋加購」';
      }
      st.ctx.onStatus(pickedMsg, 'ok');
    }
  }

  async function resolveRowZone(st, row) {
    if (!row || !st.ctx.ensureZoneForRow) return row.zone_id;
    try {
      row.zone_id = await st.ctx.ensureZoneForRow(row);
      return row.zone_id;
    } catch (e) {
      throw e;
    }
  }

  function knownZoneIdsOf(st) {
    if (!st.unified) return null;
    var ids = [];
    // 只帶伺服器現有空間；不要掃空白列／已刪空間殘留
    (st.zones || []).forEach(function (z) {
      if (!z || !z.zone_id || z._pending) return;
      var zid = String(z.zone_id);
      if (zid.indexOf('__qe_') === 0) return;
      if (ids.indexOf(zid) < 0) ids.push(zid);
    });
    return ids;
  }

  function pruneStaleZoneRefs(st, validZoneIds) {
    var valid = {};
    (validZoneIds || []).forEach(function (zid) { if (zid) valid[String(zid)] = true; });
    (st.rows || []).forEach(function (r) {
      if (!r) return;
      var zid = String(r.zone_id || '').trim();
      if (!zid || valid[zid]) return;
      if (grid().isBlank(r) || !String(r.item || '').trim()) {
        r.zone_id = '';
      }
    });
    if (st.serverIdsByZone) {
      Object.keys(st.serverIdsByZone).forEach(function (zid) {
        if (!valid[zid]) delete st.serverIdsByZone[zid];
      });
    }
    if (st.deletedByZone) {
      Object.keys(st.deletedByZone).forEach(function (zid) {
        if (!valid[zid]) delete st.deletedByZone[zid];
      });
    }
    if (st.collapsedZones) {
      Object.keys(st.collapsedZones).forEach(function (zid) {
        if (!valid[zid]) delete st.collapsedZones[zid];
      });
    }
  }

  function stampSavedLine(rowId, lineId, zoneId) {
    var st = states[UNIFIED_KEY];
    if (!st || !rowId || !lineId) return false;
    var hit = null;
    st.rows.forEach(function (r) {
      if (r && r.row_id === rowId) hit = r;
    });
    if (!hit) return false;
    hit.line_id = lineId;
    hit.dirty = false;
    hit.saved_unit_price = hit.unit_price;
    hit.saved_qty = hit.qty;
    hit.saved_amount = hit.amount;
    if (grid().rememberBase) grid().rememberBase(hit);
    st.rows.forEach(function (r) {
      if (!r || !isChild(r)) return;
      if (r.parent_row_id === rowId) r.parent_line_id = lineId;
    });
    var zid = String(zoneId || hit.zone_id || '').trim();
    if (zid) {
      st.serverIdsByZone = st.serverIdsByZone || {};
      if (!st.serverIdsByZone[zid]) st.serverIdsByZone[zid] = [];
      if (st.serverIdsByZone[zid].indexOf(lineId) < 0) st.serverIdsByZone[zid].push(lineId);
    }
    writeDraft(st);
    return true;
  }

  /** 網址帶 trial=edit 才是 true；false 時這個檔的行為和原本完全一樣 */
  function trialEdit(st) {
    return !!(st && st.ctx && st.ctx.trialEdit);
  }

  /** 這一列已經確定在後端：從「這台等著要刪」的名單拿掉，免得之後又被當成要刪的列 */
  function forgetDelete(st, lineId) {
    if (!lineId) return;
    Object.keys(st.deletedByZone || {}).forEach(function (zid) {
      st.deletedByZone[zid] = (st.deletedByZone[zid] || []).filter(function (id) { return id !== lineId; });
    });
    if (st.deleted) st.deleted = st.deleted.filter(function (id) { return id !== lineId; });
  }

  function autosaveOpts(st) {
    return {
      serverLineIdsByZone: st.unified ? st.serverIdsByZone : null,
      serverLineIds: st.unified ? null : st.serverIds,
      knownZoneIds: knownZoneIdsOf(st)
    };
  }

  var SIG_FIELDS = ['tab', 'item', 'unit', 'qty', 'unit_price', 'customer_note', 'internal_note', 'price_override_reason'];

  function rowSig(row) {
    if (!row) return '';
    return SIG_FIELDS.map(function (key) { return String(row[key] == null ? '' : row[key]); }).join('\u0001');
  }

  /**
   * 試用：後端照計價規則調整了數量（櫃子未滿 1.5 尺以 1.5 尺計），畫面改成後端實存的數量，
   * 小計、合計、版本紀錄才會一致。回傳有沒有改。
   */
  function savedLineFromReply_(res, row) {
    var lineId = row && row.line_id;
    var zones = res && res.staff && res.staff.quote && res.staff.quote.zones;
    if (lineId && zones) {
      for (var z = 0; z < zones.length; z++) {
        var lines = (zones[z] && zones[z].lines) || [];
        for (var i = 0; i < lines.length; i++) {
          if (String(lines[i].line_id) === String(lineId)) return lines[i];
          var addons = lines[i].addons || [];
          for (var a = 0; a < addons.length; a++) {
            if (String(addons[a].line_id) === String(lineId)) return addons[a];
          }
        }
      }
    }
    return res && res.line;
  }

  function internalFromSavedLine_(line) {
    var internal = String((line && line.internal_note) || '').trim();
    var note = String((line && line.note) || '').trim();
    var customer = String((line && line.customer_note) || '').trim();
    // 後端有回內部備註就照用，即使剛好和對客說明同字。只有內部備註空白、note 又只是對客說明時，才不當成內部備註。
    if (internal) return internal;
    if (note && note !== customer) return note;
    return '';
  }

  function adoptServerQty(row, serverQty) {
    if (serverQty == null || serverQty === '') return false;
    var saved = Number(serverQty);
    var typed = grid().parseNum(row.qty);
    if (!isFinite(saved) || saved === typed) return false;
    row.qty = saved;
    row.qty_min_applied = saved > typed;
    row.qty_min = saved;
    return true;
  }

  function markRowSaved(row, op, editedWhileSaving) {
    if (!editedWhileSaving) {
      row.dirty = false;
      row.saved_unit_price = row.unit_price;
      row.saved_qty = row.qty;
      row.saved_amount = row.amount;
      if (grid().rememberBase) grid().rememberBase(row);
      return;
    }
    row.dirty = true;
    var prevSavedQty = row.saved_qty;
    var prevSavedPrice = row.saved_unit_price;
    if (op && op.payload && op.payload.unit_price != null) row.saved_unit_price = op.payload.unit_price;
    if (op && op.payload && op.payload.qty != null) row.saved_qty = op.payload.qty;
    // 數量或單價剛存成新值時，舊金額不能再拿來顯示。數量和單價都沒動時，助理留下的已存金額要留著。
    var qtyMoved = !!(op && op.payload && op.payload.qty != null &&
      (prevSavedQty == null || prevSavedQty === '' || Number(prevSavedQty) !== Number(op.payload.qty)));
    var priceMoved = !!(op && op.payload && op.payload.unit_price != null &&
      (prevSavedPrice == null || prevSavedPrice === '' || Number(prevSavedPrice) !== Number(op.payload.unit_price)));
    if (qtyMoved || priceMoved) row.saved_amount = null;
    if (op && op.payload && grid().rememberBase) {
      var savedView = Object.assign({}, row, op.payload);
      grid().rememberBase(savedView);
      row.base = savedView.base;
    }
  }

  var RETRY_DELAY_MS = 4000;
  var RETRY_MAX = 2;

  /**
   * 存檔失敗時顯示原因。只有「後端明確回覆正在忙、這次沒寫進去」才自動再試（最多 2 次）；
   * 連線中斷或逾時不自動重送，因為那次可能其實已經寫進去，重送會多出一列。
   */
  function clearRetry(st) {
    if (st && st.retryTimer) {
      clearTimeout(st.retryTimer);
      st.retryTimer = null;
    }
  }

  function reportSaveError(st, err, fallback) {
    var target = liveState(st) || st;
    var msg = (err && err.message) || fallback;
    var busyReject = !!(err && err.rejected && !err.conflict && /忙碌/.test(String(err.message || '')));
    var willRetry = false;
    if (busyReject && (target.retryCount || 0) < RETRY_MAX) {
      target.retryCount = (target.retryCount || 0) + 1;
      willRetry = true;
      if (target.retryTimer) clearTimeout(target.retryTimer);
      target.retryTimer = setTimeout(function () {
        target.retryTimer = null;
        flushQueued(liveState(target) || target);
      }, RETRY_DELAY_MS);
    }
    if (st.ctx.onStatus) {
      st.ctx.onStatus(willRetry
        ? msg + '（這台留著你剛改的，幾秒後自動再存一次）'
        : msg, 'err');
    }
    target.lastSaveFailed = !willRetry;
    setSyncState_(target, willRetry ? 'syncing' : 'failed', msg);
  }

  async function flush(st) {
    // 還沒存的列先發固定編號（下面 writeDraft 會存進本機草稿），再排要送的東西
    grid().ensureClientLineKeys(st.rows);
    if (!(await resolveUndoneDeletes(st))) return;
    st = liveState(st) || st;
    var plan = grid().autosavePlan(st.rows, autosaveOpts(st));
    (plan.localDeletes || []).forEach(function (id) {
      var zid = '';
      if (st.unified && st.serverIdsByZone) {
        Object.keys(st.serverIdsByZone).forEach(function (z) {
          if ((st.serverIdsByZone[z] || []).indexOf(id) >= 0) zid = z;
        });
      }
      rememberDelete(st, id, st.unified ? zid : undefined);
    });
    var blocked = null;
    plan.ops.forEach(function (op) { if (op.type === 'blocked' && !blocked) blocked = op; });
    var needsZone = plan.ops.some(function (op) {
      return op.type === 'add' || op.type === 'update';
    });
    if (needsZone && st.ctx.ensureZoneForRow) {
      for (var zi = 0; zi < st.rows.length; zi++) {
        var rowZ = st.rows[zi];
        if (!rowZ || !String(rowZ.item || '').trim()) continue;
        try {
          await resolveRowZone(st, rowZ);
        } catch (eZone) {
          writeDraft(st);
          reportSaveError(st, eZone, '建立空間失敗，這台仍留著剛才打的');
          return;
        }
      }
    } else if (needsZone && st.ctx.ensureZone && !st.unified) {
      try {
        await st.ctx.ensureZone(st);
      } catch (eZone2) {
        writeDraft(st);
        reportSaveError(st, eZone2, '建立空間失敗，這台仍留著剛才打的');
        return;
      }
    }
    st.lastSaveFailed = false;
    writeDraft(st);
    setSyncState_(st, 'syncing');
    if (st.ctx.localOnly) {
      st.rows.forEach(function (row) {
        if (!String(row.item || '').trim()) return;
        if (!row.line_id) row.line_id = 'local-' + row.row_id;
        row.dirty = false;
        row.saved_unit_price = row.unit_price;
        row.saved_qty = row.qty;
        row.saved_amount = row.amount;
        if (grid().rememberBase) grid().rememberBase(row);
      });
      writeDraft(st);
      if (st.ctx.onStatus) {
        st.ctx.onStatus(blocked ? blocked.message : '已自動暫存', blocked ? 'err' : 'ok');
      }
      return;
    }
    if (st.ctx.onStatus) st.ctx.onStatus(blocked ? blocked.message : '暫存中…', blocked ? 'err' : '');
    // 刪除單獨成一步：試用時排在新增／修改前面，別列被後端退回也不會讓「刪掉」永遠送不出去
    async function resolveUnresolvedDeletes() {
      st = liveState(st) || st;
      dropLiveUnresolvedDeletes(st);
      var pending = (st.unresolvedDeletes || []).slice();
      if (!pending.length) return true;
      if (!st.ctx.findAddedLine) {
        writeDraft(st);
        reportSaveError(st, new Error('還不確定剛刪的列有沒有存進報價'), '刪除前還不確定這列有沒有存進報價，先不要當成已同步');
        return false;
      }
      var found = [];
      var lookedRev = null;
      // 版本可能多出「這台回應沒收到、但其實已存進去」的每一列，不只正在刪的那幾列。
      // 還留在畫面上、回應沒收到的新增也要算進去，否則刪其中一列會被誤判成別人改過。
      var lookupKeys = [];
      var seenLookup = {};
      pending.forEach(function (one) {
        var key = one && one.key ? String(one.key) : '';
        if (!key || seenLookup[key]) return;
        seenLookup[key] = true;
        lookupKeys.push(key);
      });
      (st.rows || []).forEach(function (row) {
        if (!addMayHaveLanded(row)) return;
        var key = String(row.client_line_key);
        if (seenLookup[key]) return;
        seenLookup[key] = true;
        lookupKeys.push(key);
      });
      var hitsByKey = {};
      var ownLanded = 0;
      for (var u = 0; u < lookupKeys.length; u++) {
        var lookupKey = lookupKeys[u];
        try {
          var hit = await st.ctx.findAddedLine(lookupKey);
          st = liveState(st) || st;
          if (hit && hit.line_id) {
            hitsByKey[lookupKey] = hit;
            // 這列上次查到並收下版本時已經算過。復原後再刪，不能再當成多出來的一版。
            if (!lostAddAlreadyCounted(st, lookupKey)) ownLanded += 1;
            if (hit.draft_revision != null) lookedRev = hit.draft_revision;
          }
        } catch (errFind) {
          writeDraft(st);
          reportSaveError(st, errFind, '刪除前查不到這列有沒有存進報價，先不要當成已同步');
          return false;
        }
      }
      pending.forEach(function (one) {
        var hit = one && hitsByKey[String(one.key)];
        if (hit) found.push({ one: one, hit: hit });
      });
      // 查到的版本只能比這台多「這次查到、回應沒收到的新增」。再往前就代表中間別人存過，
      // 不可只收下版本號，否則改名、搬移、排序或同事改過的那一列會被這次刪除蓋掉。
      var pageRev = st.ctx.getDraftRevision ? Number(st.ctx.getDraftRevision()) : NaN;
      var looked = Number(lookedRev);
      if (found.length && isFinite(pageRev) && isFinite(looked) && looked !== pageRev && looked !== pageRev + ownLanded) {
        var conflictErr = new Error('別人剛改過這份報價，這次沒有存進去。請按下方「重新載入」：你剛改的會留在畫面上，載入後自動補存。');
        conflictErr.conflict = true;
        writeDraft(st);
        reportSaveError(st, conflictErr, '刪除前發現別人剛改過這份報價');
        return false;
      }
      if (found.length && lookedRev != null && st.ctx.adoptDraftRevision) {
        st.ctx.adoptDraftRevision(lookedRev);
      }
      // 收下或對上的版本已經含這些新增。之後同一編號再查到，只代表它還在，不代表又多一版。
      if (found.length && lookedRev != null) rememberCountedLostAdds(st, hitsByKey);
      found.forEach(function (entry) {
        var hitZone = entry.hit.zone_id || entry.one.zone_id || '';
        rememberDelete(st, entry.hit.line_id, hitZone);
        // 回應沒收到時，這台還不知道這個編號。先記成伺服器上的列，刪除計畫才送得出去。
        if (st.unified) {
          st.serverIdsByZone = st.serverIdsByZone || {};
          if (!st.serverIdsByZone[hitZone]) st.serverIdsByZone[hitZone] = [];
          if (st.serverIdsByZone[hitZone].indexOf(entry.hit.line_id) < 0) st.serverIdsByZone[hitZone].push(entry.hit.line_id);
        } else {
          st.serverIds = st.serverIds || [];
          if (st.serverIds.indexOf(entry.hit.line_id) < 0) st.serverIds.push(entry.hit.line_id);
        }
      });
      pending.forEach(function (one) { forgetUnresolvedDelete(st, one.key); });
      return true;
    }
    async function sendPendingDeletes() {
      st = liveState(st) || st;
      if (!(await resolveUnresolvedDeletes())) return false;
      st = liveState(st) || st;
      var structural = grid().autosavePlan(st.rows, autosaveOpts(st));
      var deleteOps = structural.ops.filter(function (op) { return op.type === 'delete'; });
      for (var d = 0; d < deleteOps.length; d++) {
        var dop = deleteOps[d];
        try {
          st = liveState(st) || st;
          var dopZone = dop.zone_id;
          if (!dopZone) {
            st.rows.forEach(function (r) { if (r && r.line_id === dop.line_id) dopZone = r.zone_id; });
          }
          if (st.ctx.saveOp) {
            await st.ctx.saveOp({
              type: 'delete',
              line_id: dop.line_id,
              zone_id: dopZone || (st.zone && st.zone.zone_id)
            });
          }
          st = liveState(st) || st;
          if (st.unified) {
            Object.keys(st.deletedByZone || {}).forEach(function (zid) {
              st.deletedByZone[zid] = (st.deletedByZone[zid] || []).filter(function (id) { return id !== dop.line_id; });
            });
            Object.keys(st.serverIdsByZone || {}).forEach(function (zid) {
              st.serverIdsByZone[zid] = (st.serverIdsByZone[zid] || []).filter(function (id) { return id !== dop.line_id; });
            });
          } else {
            st.deleted = (st.deleted || []).filter(function (id) { return id !== dop.line_id; });
            st.serverIds = (st.serverIds || []).filter(function (id) { return id !== dop.line_id; });
          }
          forgetUncertainDelete(st, dop.line_id);
          if (!st.confirmedDeletes) st.confirmedDeletes = {};
          st.confirmedDeletes[String(dop.line_id)] = true;
          // 刪除還在送的時候按了復原：列已經回到畫面上，但編號已經失效，要改成重新新增
          var revived = false;
          (st.rows || []).forEach(function (row) {
            if (!row || String(row.line_id) !== String(dop.line_id)) return;
            clearDeadLineId_(row);
            revived = true;
          });
          if (revived) st.flushAgain = true;
        } catch (errDel) {
          rememberUncertainDelete(st, dop.line_id, dop.zone_id);
          writeDraft(st);
          reportSaveError(st, errDel, '刪除沒有存回報價，送出前會先擋住');
          return false;
        }
      }
      return true;
    }
    if (trialEdit(st) && !(await sendPendingDeletes())) return;
    var rejectedErr = null;
    var qtyAdjusted = false;
    for (var i = 0; i < plan.ops.length; i++) {
      var op = plan.ops[i];
      if (op.type !== 'add' && op.type !== 'update') continue;
      st = liveState(st) || st;
      var row = null;
      st.rows.forEach(function (r) { if (r.row_id === op.row_id) row = r; });
      if (!row || !st.ctx.saveOp) continue;
      try {
        var zid = op.zone_id || row.zone_id || (st.zone && st.zone.zone_id);
        var sent = {
          type: op.type,
          row_id: op.row_id,
          line_id: row.line_id,
          zone_id: zid,
          payload: op.payload
        };
        if (op.type === 'add' && op.client_line_key) sent.client_line_key = op.client_line_key;
        // 排隊輪到這一列時，用畫面上現在的內容重做要送的資料，避免送出排隊開始時的舊數量
        if (grid().toPayload) {
          sent.payload = grid().toPayload(row, st.rows);
          op.payload = sent.payload;
        }
        // 重做之後再檢查一次：打到一半、或缺改價原因的內容先不要送
        if (grid().isPersistable && !grid().isPersistable(row)) continue;
        if (grid().needsReason && grid().needsReason(row)) continue;
        // 新增列第一次送出前記下當時內容。重送不要改掉這個基準，否則後來改的數量會被當成沒改
        if (op.type === 'add' && grid().rememberBase && !row.base) grid().rememberBase(row);
        // 不知道存了沒的每一次送出都留著。只留最後一次的話，改回原值再斷線會被當成沒改過。
        var snapsBefore = (row.sentSnaps || []).slice();
        if (op.type === 'add' || op.type === 'update') {
          row.sentSnap = {
            qty: row.qty,
            unit_price: row.unit_price,
            customer_note: row.customer_note,
            internal_note: row.internal_note,
            item: row.item,
            unit: row.unit,
            tab: row.tab,
            zone_id: row.zone_id,
            price_override_reason: row.price_override_reason
          };
          row.sentSnaps = snapsBefore.concat([row.sentSnap]);
        }
        if (op.type === 'add') writeDraft(st);
        var sentSig = rowSig(row);
        var res = await st.ctx.saveOp(sent);
        // saveOp 可能重畫格子：改寫「目前」狀態上的同一 row_id
        st = liveState(st) || st;
        row = null;
        st.rows.forEach(function (r) { if (r.row_id === op.row_id) row = r; });
        // 重新載入會換列編號。同一列若還在畫面上，用固定編號或已載入的列編號認回來，不要當成使用者刪掉。
        var reattachedAdd = false;
        if (!row && op.type === 'add') {
          st.rows.forEach(function (r) {
            if (row || !r) return;
            if (res && res.line_id && r.line_id && String(r.line_id) === String(res.line_id)) row = r;
            else if (op.client_line_key && r.client_line_key && String(r.client_line_key) === String(op.client_line_key)) row = r;
          });
          if (row) reattachedAdd = true;
        }
        // 等後端回來的這段時間又改了同一列：剛存的是舊內容，這列要留著「還沒存」讓下一輪補存
        var editedWhileSaving = !!row && rowSig(row) !== sentSig;
        // 重新載入後畫面上的內容已是載入當下的。舊的送出內容和它不同，不代表這台又改過。
        if (reattachedAdd) editedWhileSaving = !!row.dirty;
        if (res && res.duplicate && res.line_id) {
          // 後端說「這一列早就有了」（上次其實存進去了，只是回應沒收到）：認回同一列，不會多一列。
          // 後端那份可能是舊內容，所以當成「還沒存」，下一輪用更新把這台的內容補上去。
          // 重新載入後若這台沒再改，不能把載入進來的內容再標成還沒存。
          if (!reattachedAdd || (row && row.dirty)) editedWhileSaving = true;
          if (res.zone_id) zid = res.zone_id;
          forgetDelete(st, res.line_id);
        }
        if (res && res.line_id) {
          if (row && reattachedAdd) {
            // 只補列編號。基準和「改過沒」維持重新載入後的樣子，避免下次載入用舊數量蓋掉同事。
            row.line_id = res.line_id;
            if (!row.dirty) {
              delete row.addUncertain;
              delete row.updateUncertain;
              delete row.sentSnap;
              delete row.sentSnaps;
            } else {
              st.flushAgain = true;
            }
            st.rows.forEach(function (r) {
              if (r && isChild(r) && (r.parent_row_id === row.row_id || r.parent_row_id === op.row_id)) {
                var waitingForParent = !r.parent_line_id;
                r.parent_line_id = res.line_id;
                if (!r.line_id && waitingForParent) st.flushAgain = true;
              }
            });
          } else if (row) {
            row.line_id = res.line_id;
            markRowSaved(row, op, editedWhileSaving);
            st.rows.forEach(function (r) {
              if (r && isChild(r) && r.parent_row_id === op.row_id) {
                var waitingForParent = !r.parent_line_id;
                r.parent_line_id = res.line_id;
                // 加購在等櫃子先存好：櫃子存好了就接著存加購，不要停在「看起來存了其實沒存」
                if (!r.line_id && waitingForParent) st.flushAgain = true;
              }
            });
          } else {
            stampSavedLine(op.row_id, res.line_id, zid);
            st = liveState(st) || st;
            st.rows.forEach(function (r) { if (r.row_id === op.row_id) row = r; });
            // 存檔回來時這列已被刪掉：後端若其實存進去了，要接著刪，不能當成已同步。
            if (!row && op.type === 'add') {
              // 重新載入後已經刪過這列：晚到的新增回應不要再刪一次
              if (st.confirmedDeletes && st.confirmedDeletes[String(res.line_id)]) {
                forgetUnresolvedDelete(st, op.client_line_key);
                continue;
              }
              // 刪除計畫只認伺服器列編號。這次回應才第一次拿到編號，要先記下來，刪除才送得出去。
              if (st.unified) {
                st.serverIdsByZone = st.serverIdsByZone || {};
                if (!st.serverIdsByZone[zid]) st.serverIdsByZone[zid] = [];
                if (st.serverIdsByZone[zid].indexOf(res.line_id) < 0) st.serverIdsByZone[zid].push(res.line_id);
              } else {
                st.serverIds = st.serverIds || [];
                if (st.serverIds.indexOf(res.line_id) < 0) st.serverIds.push(res.line_id);
              }
              rememberDelete(st, res.line_id, zid);
              forgetUnresolvedDelete(st, op.client_line_key);
              st.flushAgain = true;
            }
          }
        } else if (row) {
          markRowSaved(row, op, editedWhileSaving);
        }
        if (res && res.duplicate && row && res.line && grid().rememberBase && (!reattachedAdd || row.dirty)) {
          // 後端回的是上次已存的舊列。比對基準要用那份舊內容，重新載入才留得住這台後來改的字。
          var serverView = Object.assign({}, row, res.line);
          grid().rememberBase(serverView);
          row.base = serverView.base;
          row.dirty = true;
        }
        if (row && op.type === 'add' && row.line_id) delete row.addUncertain;
        // 後端已確認這次寫入成功。舊的送出紀錄要清掉，否則之後重載會把已存過的數量、單價當成還沒對上，蓋掉同事後來改的數字。
        // 存檔途中又改的內容仍標 dirty，下一輪補存；重複新增回的是舊列，基準已改成後端那份，也清掉。
        if (row && row.line_id && (op.type === 'add' || op.type === 'update')) {
          delete row.updateUncertain;
          delete row.sentSnap;
          delete row.sentSnaps;
        }
        if (editedWhileSaving) st.flushAgain = true;
        if (trialEdit(st) && row && !reattachedAdd && !editedWhileSaving && res && adoptServerQty(row, res.server_qty)) {
          qtyAdjusted = true;
          // 畫面改成後端實存的數量後，比對基準也要改成這個數量，否則會被當成這台改過，重新載入時蓋掉同事的數字。
          if (grid().rememberBase) grid().rememberBase(row);
        }
        // 改品名後後端可能拿掉舊規格並改數量。畫面改成實存內容，下次存檔才不會把舊規格再送回去。
        // 存檔途中若只改了數量、沒改備註，仍採用後端拿掉的備註；這台剛打的數量留著。
        if (row && res && res.line && op.type === 'update') {
          var savedLine = savedLineFromReply_(res, row) || res.line;
          var sent = op.payload || {};
          var notesUntouched = String(row.internal_note || '').trim() === String(sent.internal_note || '').trim()
            && String(row.customer_note || '').trim() === String(sent.customer_note || '').trim();
          if (!editedWhileSaving || notesUntouched) {
            if (savedLine.catalog_key != null) row.catalog_key = savedLine.catalog_key || '';
            if (savedLine.custom != null) row.custom = !!savedLine.custom;
            row.internal_note = internalFromSavedLine_(savedLine);
            row.note = savedLine.note || row.internal_note || '';
            delete row.note_auto;
            if (savedLine.is_cabinet != null) row.is_cabinet = !!savedLine.is_cabinet;
            // 存檔途中改了數量時，備註已改成後端這次存下的內容。比對基準也要一起改，
            // 否則重新載入會以為是這台清空的，把同事後來改的備註蓋掉。
            if (editedWhileSaving && row.base) {
              row.base.internal_note = row.internal_note;
              row.base.catalog_key = row.catalog_key;
              row.base.custom = row.custom;
            }
          }
          if (!editedWhileSaving) {
            if (savedLine.qty != null) row.qty = savedLine.qty;
            if (savedLine.amount != null) row.amount = savedLine.amount;
            if (savedLine.unit_price != null && savedLine.unit_price !== '') row.unit_price = savedLine.unit_price;
            row.saved_qty = row.qty;
            row.saved_unit_price = row.unit_price;
            row.saved_amount = row.amount;
            if (grid().rememberBase) grid().rememberBase(row);
          } else if (savedLine.amount != null && op.payload) {
            // 存檔途中又改了字：數量和單價若仍是剛存的值，列金額改用後端這次回的數字。
            var sameQty = op.payload.qty == null || Number(row.qty) === Number(op.payload.qty);
            var samePrice = op.payload.unit_price == null || Number(row.unit_price) === Number(op.payload.unit_price);
            if (sameQty && samePrice) {
              row.saved_amount = savedLine.amount;
              row.amount = savedLine.amount;
            }
          }
        }
        if (row && row.line_id) {
          if (st.unified) {
            st.serverIdsByZone = st.serverIdsByZone || {};
            if (!st.serverIdsByZone[zid]) st.serverIdsByZone[zid] = [];
            if (st.serverIdsByZone[zid].indexOf(row.line_id) < 0) st.serverIdsByZone[zid].push(row.line_id);
          } else if (st.serverIds.indexOf(row.line_id) < 0) {
            st.serverIds.push(row.line_id);
          }
        }
      } catch (e) {
        // 只有「確定還沒存進去」才丟掉基準。若更早一次回應沒收到，後端可能已經存了，基準要留著。
        if (op.type === 'add' || op.type === 'update') {
          st = liveState(st) || st;
          var failedRow = null;
          st.rows.forEach(function (r) { if (r.row_id === op.row_id) failedRow = r; });
          if (failedRow && op.type === 'add' && !failedRow.line_id) {
            if (e && (e.rejected || e.conflict) && !failedRow.addUncertain) delete failedRow.base;
            else failedRow.addUncertain = true;
          }
          // 衝突或後端明確退回，代表這次沒寫進去。只有斷線、回 HTML 這種不知道存了沒，才標成不確定。
          if (failedRow && op.type === 'update' && !(e && (e.rejected || e.conflict))) {
            failedRow.updateUncertain = true;
          } else if (failedRow && (op.type === 'update' || op.type === 'add') && e && (e.rejected || e.conflict)) {
            // 這次被衝突或退回，沒寫進去。只留先前不知道存了沒的送出內容。
            // 新增列也一樣：沒存進去的數量不能在重新載入時蓋掉同事的數字。
            if (snapsBefore.length) {
              failedRow.sentSnaps = snapsBefore;
              failedRow.sentSnap = snapsBefore[snapsBefore.length - 1];
            } else {
              delete failedRow.sentSnaps;
              delete failedRow.sentSnap;
            }
          }
        }
        writeDraft(st);
        // 試用：後端明確退回這一列（例如數量太大）時，不要擋住後面別列的存檔；最後再一起講
        if (trialEdit(st) && e && e.rejected && !e.conflict && !/忙碌/.test(String(e.message || ''))) {
          rejectedErr = rejectedErr || e;
          continue;
        }
        reportSaveError(st, e, '自動暫存失敗，這台仍留著剛才打的');
        return;
      }
    }
    // 存檔途中改過的列，後端金額要畫回格子。只改記憶體、不重畫時，會顯示舊金額卻說已同步。
    // 正在選字時重畫會把還沒確認的字清掉，等選完再補畫。
    st = liveState(st) || st;
    if (grid().recalc) grid().recalc(st.rows, feesOf(st));
    if (st.composing) {
      st.renderAfterCompose = true;
      publish(st);
    } else {
      rerenderKeepingFocus(st);
    }
    if (!(await sendPendingDeletes())) return;
    st = liveState(st) || st;
    var after = grid().autosavePlan(st.rows, autosaveOpts(st));
    var layoutOp = after.ops.filter(function (op) { return op.type === 'apply_layouts'; })[0];
    if (layoutOp && st.ctx.saveOp) {
      try {
        await st.ctx.saveOp({
          type: 'apply_layouts',
          layouts: layoutOp.layouts || []
        });
        st = liveState(st) || st;
        if (st.unified) {
          st.serverIdsByZone = st.serverIdsByZone || {};
          (layoutOp.layouts || []).forEach(function (lay) {
            st.serverIdsByZone[lay.zone_id] = (lay.line_ids || []).slice();
          });
        } else if (layoutOp.layouts && layoutOp.layouts[0]) {
          st.serverIds = (layoutOp.layouts[0].line_ids || []).slice();
        }
      } catch (errLay) {
        writeDraft(st);
        reportSaveError(st, errLay, '順序／搬移沒有存回報價');
        return;
      }
    }
    var reorders = after.ops.filter(function (op) { return op.type === 'reorder'; });
    for (var ri = 0; ri < reorders.length; ri++) {
      var reorder = reorders[ri];
      if (!reorder || !st.ctx.saveOp) continue;
      try {
        await st.ctx.saveOp({
          type: 'reorder',
          zone_id: reorder.zone_id || (st.zone && st.zone.zone_id),
          line_ids: reorder.line_ids
        });
        if (st.unified) {
          st.serverIdsByZone[reorder.zone_id] = (reorder.line_ids || []).slice();
        } else {
          st.serverIds = (reorder.line_ids || []).slice();
        }
      } catch (errRe) {
        writeDraft(st);
        reportSaveError(st, errRe, '順序沒有存回報價');
        return;
      }
    }
    writeDraft(st);
    (liveState(st) || st).retryCount = 0;
    clearRetry(liveState(st) || st);
    setSyncState_(liveState(st) || st, draftHasPendingRows_(liveState(st) || st) ? 'unsynced' : 'synced');
    if (rejectedErr) {
      reportSaveError(liveState(st) || st, rejectedErr, '有一列沒存進去，其他的已存');
      return;
    }
    var pendingDel = false;
    if (st.unified) {
      Object.keys(st.deletedByZone || {}).forEach(function (zid) {
        if ((st.deletedByZone[zid] || []).length) pendingDel = true;
      });
    } else if ((st.deleted || []).length) pendingDel = true;
    if (st.unresolvedDeletes && st.unresolvedDeletes.length) pendingDel = true;
    if (pendingDel && st.ctx.onStatus) {
      st.ctx.onStatus('有列還沒從報價刪掉，送出前會先擋住。', 'err');
      return;
    }
    if (st.ctx.onStatus && blocked) {
      // 別列存檔成功的訊息會蓋掉「請填改價原因」，最後再講一次
      st.ctx.onStatus(blocked.message, 'err');
    }
    if (st.ctx.onStatus && !blocked) {
      // 缺欄位的列其實沒存進去，不能顯示「已自動暫存」讓人以為存好了
      var missMsg = grid().incompleteMessage ? grid().incompleteMessage(st.rows) : '';
      var pendingN = 0;
      if (!missMsg && trialEdit(st) && grid().isPricePending) {
        st.rows.forEach(function (r) { if (r && String(r.item || '').trim() && grid().isPricePending(r)) pendingN += 1; });
      }
      st.ctx.onStatus(missMsg || ('已自動暫存' + (pendingN ? '（' + pendingN + ' 列待定價，單價 0）' : '')), missMsg ? 'err' : 'ok');
    }
  }

  function liveState(st) {
    if (st && st.unified && states[UNIFIED_KEY]) return states[UNIFIED_KEY];
    return st;
  }

  // 「重新載入」期間先不送自動暫存：舊版號送出去一定被後端退回，會把剛載好的畫面又蓋成錯誤訊息
  var autosaveHeld = false;
  var autosaveHoldCount = 0;
  var heldFlush = false;

  function isLocked(st) {
    if (restoreChoicePending_(st)) return true;
    return !!(st && st.ctx && st.ctx.editable === false);
  }

  function holdAutosave(on) {
    // 用計數：兩次「重新載入」重疊時，要等最後一個做完才放行
    autosaveHoldCount = on ? autosaveHoldCount + 1 : Math.max(0, autosaveHoldCount - 1);
    autosaveHeld = autosaveHoldCount > 0;
    if (autosaveHeld) return;
    var st = states[UNIFIED_KEY];
    var wanted = heldFlush;
    heldFlush = false;
    if (!st || !grid()) return;
    // 已鎖定的版本（待核准／已核准）不可再寫入，這台留著的舊草稿不補送
    if (isLocked(st)) return;
    if (!wanted) {
      var plan = grid().autosavePlan(st.rows, autosaveOpts(st));
      wanted = (plan.ops || []).some(function (op) { return op.type !== 'blocked'; });
    }
    if (!wanted && st.unresolvedDeletes && st.unresolvedDeletes.length) wanted = true;
    if (!wanted && st.uncertainDeletes && st.uncertainDeletes.length) wanted = true;
    if (wanted) flushQueued(st);
  }

  function flushQueued(st) {
    var target = liveState(st) || st;
    if (isLocked(target)) return;
    if (autosaveHeld) {
      heldFlush = true;
      return;
    }
    if (target.flushing) {
      target.flushAgain = true;
      return;
    }
    target.flushing = true;
    Promise.resolve()
      .then(function () { return flush(liveState(target) || target); })
      .catch(function () { /* flush 內已提示 */ })
      .then(function () {
        var cur = liveState(target) || target;
        var again = !!(target.flushAgain || (cur && cur.flushAgain));
        target.flushing = false;
        target.flushAgain = false;
        if (cur && cur !== target) {
          cur.flushing = false;
          cur.flushAgain = false;
        }
        if (again) flushQueued(cur || target);
        else if (cur && !cur.lastSaveFailed && !cur.retryTimer) {
          // 存檔當下 flushing 還是 true，畫面會被算成「還沒存」。旗標清掉後再報一次。
          setSyncState_(cur, draftHasPendingRows_(cur) ? 'unsynced' : 'synced');
        }
      });
  }

  function schedule(st) {
    var target = liveState(st) || st;
    writeDraft(target);
    setSyncState_(target, 'unsynced');
    // 人又動手改了：等一下本來就會存，不必再留著「幾秒後自動再存」
    clearRetry(target);
    if (target.timer) clearTimeout(target.timer);
    target.timer = setTimeout(function () {
      // 計時器跑完就清掉，否則 hasPendingWrites 會永遠回報「還有東西沒存」
      target.timer = null;
      flushQueued(target);
    }, 600);
  }

  function bind(st) {
    var host = st.host;
    host.addEventListener('focusin', function (e) {
      var el = e.target;
      if (!el || !el.getAttribute || st.quietFocus) return;
      if (el.getAttribute('data-field') === 'item' && el.tagName === 'INPUT') showSuggest(st, el);
    });
    // 點建議清單時不要讓品名格失焦：失焦會重畫清單，第一下點擊就被吃掉
    host.addEventListener('mousedown', function (e) {
      var inSuggest = e.target && e.target.closest ? e.target.closest('.suggest') : null;
      // 只攔清單裡的選項；按在清單外框（捲軸）上照舊，不影響拖捲軸
      if (inSuggest && host.contains(inSuggest) && e.target !== inSuggest) e.preventDefault();
    });
    host.addEventListener('compositionstart', function () { st.composing = true; });
    host.addEventListener('compositionend', function (e) {
      st.composing = false;
      onEdit(st, e);
      // 選字途中後端回來時先不重畫（重畫會把正在選的字吃掉），選完字再補畫
      if (st.renderAfterCompose) {
        st.renderAfterCompose = false;
        rerenderKeepingFocus(st);
      }
    });
    host.addEventListener('input', function (e) {
      if (st.composing || e.isComposing) return;
      onEdit(st, e);
    });
    host.addEventListener('change', function (e) { onEdit(st, e); });
    host.addEventListener('keydown', function (e) { onKey(st, e); });
    host.addEventListener('paste', function (e) { onPaste(st, e); });
    host.addEventListener('click', function (e) { onClick(st, e); });
  }

  function onEdit(st, e) {
    if (st.rendering) return;
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var field = el.getAttribute('data-field');
    var rowId = el.getAttribute('data-row-id');
    if (!field || !rowId) return;
    var idx = findIdx(st.rows, rowId);
    if (idx < 0) return;
    if (st.rows[idx] && st.rows[idx].fieldConflicts && st.rows[idx].fieldConflicts.length &&
        grid().chooseFieldConflict) {
      // 人直接改了這一欄，就算已經選過
      grid().chooseFieldConflict(st.rows[idx], field, 'server');
    }
    if (field === 'zone_id') {
      var prevZone = st.rows[idx].zone_id || '';
      if (el.value === NEW_ZONE_OPT) {
        if (st.ctx.pickNewZone) {
          st.ctx.pickNewZone(st, rowId).then(function (zid) {
            var i2 = findIdx(st.rows, rowId);
            if (i2 < 0) return;
            if (isChild(st.rows[i2])) {
              render(st, { rowId: rowId, field: 'zone_id' });
              if (st.ctx.onStatus) st.ctx.onStatus('加購須跟主項，請改主項空間', 'err');
              return;
            }
            if (grid().isBlank(st.rows[i2])) {
              st.rows[i2].zone_id = zid;
              render(st, { rowId: rowId, field: 'tab' });
              writeDraft(st);
              return;
            }
            pushUndo(st, 'move', st.rows);
            var movedNew = grid().moveBlockTo(st.rows, i2, zid, null);
            if (!movedNew.ok) {
              if (st.undoStack) st.undoStack.pop();
              render(st, { rowId: rowId, field: 'zone_id' });
              if (st.ctx.onStatus) st.ctx.onStatus('無法搬移', 'err');
              return;
            }
            render(st, { rowId: rowId, field: 'tab' });
            schedule(st);
          }).catch(function (err) {
            render(st, { rowId: rowId, field: 'zone_id' });
            if (st.ctx.onStatus) st.ctx.onStatus((err && err.message) || '新增空間失敗', 'err');
          });
        } else {
          render(st, { rowId: rowId, field: 'zone_id' });
        }
        return;
      }
      if (String(el.value) === String(prevZone)) return;
      if (isChild(st.rows[idx])) {
        render(st, { rowId: rowId, field: 'zone_id' });
        if (st.ctx.onStatus) st.ctx.onStatus('加購須跟主項，請改主項空間', 'err');
        return;
      }
      if (grid().isBlank(st.rows[idx])) {
        // 空白列先選空間：直接記住，不走「搬移」（原本會跳「無法搬移」且選擇被丟掉）
        st.rows[idx].zone_id = el.value;
        render(st, { rowId: rowId, field: 'tab' });
        writeDraft(st);
        return;
      }
      pushUndo(st, 'move', st.rows);
      var moved = grid().moveBlockTo(st.rows, idx, el.value, null);
      if (!moved.ok) {
        if (st.undoStack) st.undoStack.pop();
        render(st, { rowId: rowId, field: 'zone_id' });
        if (st.ctx.onStatus) st.ctx.onStatus('無法搬移（加購須跟主項）', 'err');
        return;
      }
      render(st, { rowId: rowId, field: 'item' });
      schedule(st);
      return;
    }
    var before = st.rows.length;
    var caret = el.selectionStart;
    grid().touchCell(st.rows, idx, field, el.value);
    publish(st);
    if (st.rows.length !== before) {
      render(st, { rowId: rowId, field: field, start: caret });
    }
    if (field === 'item' && el.tagName === 'INPUT') showSuggest(st, el);
    if (field === 'tab') {
      var itemEl = st.host.querySelector('[data-row-id="' + rowId + '"][data-field="item"]');
      if (itemEl && document.activeElement === itemEl) showSuggest(st, itemEl);
    }
    schedule(st);
  }

  function isTypingTarget(el) {
    if (!el || !el.tagName) return false;
    var tag = String(el.tagName).toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    if (el.isContentEditable) return true;
    return false;
  }

  function onKey(st, e) {
    if (e.isComposing || e.keyCode === 229) return;
    if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'z') {
      var canUndo = (st.undoStack && st.undoStack.length) || st.lastRemoved;
      if (!canUndo || isTypingTarget(e.target)) return;
      e.preventDefault();
      if (applyUndo(st)) {
        render(st);
        schedule(st);
        if (st.ctx.onStatus) st.ctx.onStatus('已復原上一步', 'ok');
      } else if (st.lastRemoved) {
        pushUndo(st, 'before-undelete', st.rows);
        grid().undoDelete(st.rows, st.lastRemoved);
        (st.rows || []).forEach(function (r) { if (r && !r.line_id) delete r.base; });
        reviveRowsForServer(st, st.rows);
        (st.lastRemoved.items || []).forEach(function (item) {
          st.deleted = (st.deleted || []).filter(function (id) { return id !== item.line_id; });
          if (st.deletedByZone && item.zone_id) {
            st.deletedByZone[item.zone_id] = (st.deletedByZone[item.zone_id] || [])
              .filter(function (id) { return id !== item.line_id; });
          }
        });
        st.lastRemoved = null;
        render(st);
        schedule(st);
        if (st.ctx.onStatus) st.ctx.onStatus('已復原', 'ok');
      }
      return;
    }
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var field = el.getAttribute('data-field');
    var rowId = el.getAttribute('data-row-id');
    if (!field || !rowId) return;
    var idx = findIdx(st.rows, rowId);
    var col = grid().COLS.indexOf(field);
    if (idx < 0 || col < 0) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      var res = grid().commitEnter(st.rows, idx);
      var next = st.rows[res.next];
      if (res.added) render(st, next ? { rowId: next.row_id, field: field } : null);
      else if (next) focusCell(st.host, next.row_id, field);
      publish(st);
      schedule(st);
      return;
    }
    var key = e.key;
    if (key === 'Tab') key = e.shiftKey ? 'ShiftTab' : 'Tab';
    if (key !== 'Tab' && key !== 'ShiftTab' && key.indexOf('Arrow') !== 0) return;
    e.preventDefault();
    var pos = grid().moveCell({ row: idx, col: col }, key, { rows: st.rows.length, cols: grid().COLS.length });
    if (!pos.moved) return;
    var dest = st.rows[pos.row];
    if (dest) focusCell(st.host, dest.row_id, grid().COLS[pos.col]);
  }

  function onPaste(st, e) {
    var text = '';
    try { text = (e.clipboardData && e.clipboardData.getData('text')) || ''; } catch (err) { text = ''; }
    if (text.indexOf('\t') === -1 && text.indexOf('\n') === -1) return;
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var field = el.getAttribute('data-field');
    var rowId = el.getAttribute('data-row-id');
    var idx = findIdx(st.rows, rowId);
    var col = grid().COLS.indexOf(field);
    if (idx < 0 || col < 0) return;
    e.preventDefault();
    grid().applyClipboard(st.rows, idx, col, text);
    render(st, { rowId: rowId, field: field });
    schedule(st);
    if (st.ctx.onStatus) st.ctx.onStatus('已貼上，小計已重算', 'ok');
  }

  function onClick(st, e) {
    var btn = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!btn || !st.host.contains(btn)) return;
    if (btn.getAttribute('data-suggest-custom') != null) {
      var boxCustom = st.host.querySelector('.suggest');
      var rowIdCustom = boxCustom && boxCustom._rowId;
      var idxCustom = findIdx(st.rows, rowIdCustom);
      if (idxCustom >= 0) {
        st.rows[idxCustom].catalog_key = '';
        st.rows[idxCustom].catalog_price = null;
        st.rows[idxCustom].custom = true;
        schedule(st);
        if (st.ctx.onStatus) st.ctx.onStatus('已選自填：名稱、單位、數量、單價請手打', 'ok');
      }
      if (boxCustom) { boxCustom.hidden = true; boxCustom.innerHTML = ''; }
      return;
    }
    var suggest = btn.getAttribute('data-suggest');
    if (suggest != null) {
      var box = st.host.querySelector('.suggest');
      var hit = box && box._hits && box._hits[Number(suggest)];
      pickSuggest(st, hit, box && box._rowId);
      return;
    }
    var act = btn.getAttribute('data-act');
    if (act === 'keep-server' || act === 'keep-local') {
      var conflictRowId = btn.getAttribute('data-row-id');
      var conflictField = btn.getAttribute('data-field');
      var conflictIdx = findIdx(st.rows, conflictRowId);
      if (conflictIdx < 0 || !grid().chooseFieldConflict) return;
      if (conflictField === 'zone_id' && grid().chooseZoneConflictGroup) {
        grid().chooseZoneConflictGroup(st.rows, st.rows[conflictIdx], act === 'keep-local' ? 'local' : 'server');
      } else {
        grid().chooseFieldConflict(st.rows[conflictIdx], conflictField, act === 'keep-local' ? 'local' : 'server');
      }
      render(st);
      writeDraft(st);
      if (st.rows[conflictIdx] && st.rows[conflictIdx].fieldConflicts && st.rows[conflictIdx].fieldConflicts.length) {
        if (st.ctx.onStatus) st.ctx.onStatus(grid().fieldConflictMessage(st.rows), 'err');
        return;
      }
      schedule(st);
      if (st.ctx.onStatus) st.ctx.onStatus(act === 'keep-local' ? '已改用這台的數字，接著會存回報價' : '已改用同事已存的數字', 'ok');
      return;
    }
    if (act === 'undo') {
      if (st.undoStack && st.undoStack.length) {
        applyUndo(st);
        render(st);
        schedule(st);
        if (st.ctx.onStatus) st.ctx.onStatus('已復原上一步', 'ok');
        return;
      }
      if (st.lastRemoved) {
        grid().undoDelete(st.rows, st.lastRemoved);
        (st.rows || []).forEach(function (r) { if (r && !r.line_id) delete r.base; });
        reviveRowsForServer(st, st.rows);
        (st.lastRemoved.items || []).forEach(function (item) {
          st.deleted = (st.deleted || []).filter(function (id) { return id !== item.line_id; });
          if (st.deletedByZone && item.zone_id) {
            st.deletedByZone[item.zone_id] = (st.deletedByZone[item.zone_id] || [])
              .filter(function (id) { return id !== item.line_id; });
          }
        });
        st.lastRemoved = null;
        render(st);
        schedule(st);
        if (st.ctx.onStatus) st.ctx.onStatus('已復原', 'ok');
      }
      return;
    }
    if (act === 'expand-all') {
      st.collapsedZones = {};
      render(st);
      return;
    }
    if (act === 'collapse-all') {
      st.collapsedZones = st.collapsedZones || {};
      ((st.ctx.getZones && st.ctx.getZones()) || []).forEach(function (z) {
        if (z && z.zone_id) st.collapsedZones[String(z.zone_id)] = true;
      });
      render(st);
      return;
    }
    if (act === 'toggle-zone') {
      var tz = btn.getAttribute('data-zone-id');
      st.collapsedZones = st.collapsedZones || {};
      st.collapsedZones[tz] = !st.collapsedZones[tz];
      render(st);
      return;
    }
    if (act === 'jump-zone') {
      var jz = btn.getAttribute('data-zone-id');
      st.collapsedZones = st.collapsedZones || {};
      st.collapsedZones[jz] = false;
      render(st);
      var head = st.host.querySelector('tr.zone-section-head[data-zone-id="' + jz + '"]');
      if (head && head.scrollIntoView) head.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (act === 'add-in-zone') {
      var az = btn.getAttribute('data-zone-id');
      if (az === '__empty__') az = '';
      pushUndo(st, 'add', st.rows);
      var neuRow = grid().blankRow({ zone_id: az });
      var insertAt = st.rows.length;
      if (st.rows.length && grid().isBlank(st.rows[st.rows.length - 1])) insertAt = st.rows.length - 1;
      var last = -1;
      st.rows.forEach(function (r, i) {
        if (grid().isBlank(r)) return;
        if (String(r.zone_id || '') === String(az)) last = i;
      });
      if (last >= 0) insertAt = last + 1;
      st.rows.splice(insertAt, 0, neuRow);
      grid().ensureTrailingBlank(st.rows);
      render(st, { rowId: neuRow.row_id, field: 'item' });
      schedule(st);
      return;
    }
    if (act === 'delete-zone') {
      var dz = btn.getAttribute('data-zone-id');
      var hasItems = (st.rows || []).some(function (r) {
        return r && !grid().isBlank(r) && String(r.zone_id || '') === String(dz) && String(r.item || '').trim();
      });
      if (hasItems) {
        if (st.ctx.onStatus) st.ctx.onStatus('這個空間還有項目，請先用「整區移到…」移走再刪', 'err');
        return;
      }
      if (st.ctx.deleteZone) {
        st.ctx.deleteZone(dz).then(function () {
          if (st.ctx.onStatus) st.ctx.onStatus('已刪除空空間', 'ok');
        }).catch(function (err) {
          if (st.ctx.onStatus) st.ctx.onStatus((err && err.message) || '刪空間失敗', 'err');
        });
      }
      return;
    }
    if (act === 'move-zone-all') {
      promptMoveZoneAll(st, btn.getAttribute('data-zone-id'));
      return;
    }
    var rowId = btn.getAttribute('data-row-id');
    var idx = findIdx(st.rows, rowId);
    if (act === 'move-to') {
      if (idx < 0) return;
      promptMoveTo(st, idx);
      return;
    }
    if (idx < 0 || !act) return;
    if (act === 'delete') {
      if (grid().isBlank(st.rows[idx])) {
        // 空白列沒有東西可刪：不是表尾那列備用列就直接收掉
        if (idx < st.rows.length - 1) {
          st.rows.splice(idx, 1);
          render(st);
          writeDraft(st);
        }
        return;
      }
      pushUndo(st, 'delete', st.rows);
      var removed = grid().deleteRow(st.rows, idx);
      st.lastRemoved = removed.removed;
      if (removed.removed) {
        (removed.removed.items || []).forEach(function (item) {
          rememberDelete(st, item.line_id, item.zone_id);
          rememberUnresolvedDelete(st, item);
        });
      }
      render(st);
      schedule(st);
      if (st.ctx.onStatus) st.ctx.onStatus('已刪除。可按復原救回。', 'ok');
      return;
    }
    if (act === 'insert') {
      var ins = grid().insertBelow(st.rows, idx);
      var neu = st.rows[ins.index];
      render(st, neu ? { rowId: neu.row_id, field: 'item' } : null);
      schedule(st);
      return;
    }
    if (act === 'up' || act === 'down') {
      pushUndo(st, 'move', st.rows);
      grid().moveRow(st.rows, idx, act === 'up' ? -1 : 1);
      var mr = grid().getLastMoveRowResult ? grid().getLastMoveRowResult() : { moved: true };
      if (mr.blocked === 'zone-boundary') {
        if (st.undoStack) st.undoStack.pop();
        if (st.ctx.onStatus) {
          st.ctx.onStatus('已到空間交界，請用「移到…」換空間', 'err');
        }
        return;
      }
      if (!mr.moved) {
        if (st.undoStack) st.undoStack.pop();
        return;
      }
      render(st, { rowId: rowId, field: 'item' });
      schedule(st);
      if (st.ctx.onStatus) {
        st.ctx.onStatus(st.ctx.localOnly ? '順序已調整（這台先記住）' : '順序會存回這份草稿', 'ok');
      }
      return;
    }
    if (act === 'addon') {
      var added = grid().addAddonRow(st.rows, idx);
      var child = st.rows[added.index];
      render(st, child ? { rowId: child.row_id, field: 'item' } : null);
      schedule(st);
      if (st.ctx.onStatus) st.ctx.onStatus('已在櫃子下面加一列，名稱、數量、單價可自填', 'ok');
    }
  }

  function closeZonePicker(st) {
    var box = st.host.querySelector('.qe-zone-picker');
    if (box) box.remove();
  }

  function openZonePicker(st, title, zones, onPick) {
    closeZonePicker(st);
    if (!zones.length) return;
    var box = document.createElement('div');
    box.className = 'qe-zone-picker';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', title);
    var head = document.createElement('div');
    head.className = 'qe-zone-picker-title';
    head.textContent = title;
    box.appendChild(head);
    zones.forEach(function (z) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'qe-zone-picker-item';
      btn.textContent = z.name || z.zone_id;
      btn.addEventListener('click', function () {
        closeZonePicker(st);
        onPick(z);
      });
      box.appendChild(btn);
    });
    var cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'qe-zone-picker-cancel';
    cancel.textContent = '取消';
    cancel.addEventListener('click', function () { closeZonePicker(st); });
    box.appendChild(cancel);
    st.host.appendChild(box);
  }

  function promptMoveTo(st, idx) {
    var zones = (st.ctx.getZones && st.ctx.getZones()) || [];
    if (!zones.length) {
      if (st.ctx.onStatus) st.ctx.onStatus('請先新增空間', 'err');
      return;
    }
    var focusId = st.rows[idx] && st.rows[idx].row_id;
    openZonePicker(st, '移到哪個空間？', zones, function (target) {
      var i2 = findIdx(st.rows, focusId);
      if (i2 < 0) return;
      pushUndo(st, 'move', st.rows);
      var res = grid().moveBlockTo(st.rows, i2, target.zone_id, null);
      if (!res.ok) {
        if (st.undoStack) st.undoStack.pop();
        if (st.ctx.onStatus) st.ctx.onStatus('無法搬移（加購須跟主項）', 'err');
        return;
      }
      render(st, { rowId: focusId, field: 'item' });
      schedule(st);
      if (st.ctx.onStatus) st.ctx.onStatus('已移到「' + (target.name || target.zone_id) + '」', 'ok');
    });
  }

  function promptMoveZoneAll(st, zoneId) {
    var zones = ((st.ctx.getZones && st.ctx.getZones()) || []).filter(function (z) {
      return z && String(z.zone_id) !== String(zoneId);
    });
    if (!zones.length) {
      if (st.ctx.onStatus) st.ctx.onStatus('沒有其他空間可移入', 'err');
      return;
    }
    openZonePicker(st, '把這個空間的全部項目移到：', zones, function (target) {
      pushUndo(st, 'move-zone', st.rows);
      var trailing = (st.rows.length && grid().isBlank(st.rows[st.rows.length - 1])) ? st.rows[st.rows.length - 1] : null;
      var moving = [];
      var rest = [];
      st.rows.forEach(function (r) {
        if (!r || (trailing && r === trailing)) return;
        if (grid().isBlank(r)) return;
        if (String(r.zone_id || '') === String(zoneId)) {
          r.zone_id = target.zone_id;
          moving.push(r);
        } else {
          rest.push(r);
        }
      });
      var insertAt = rest.length;
      for (var i = rest.length - 1; i >= 0; i--) {
        if (String(rest[i].zone_id || '') === String(target.zone_id)) {
          insertAt = i + 1;
          break;
        }
      }
      var next = rest.slice(0, insertAt).concat(moving).concat(rest.slice(insertAt));
      st.rows.length = 0;
      next.forEach(function (r) { st.rows.push(r); });
      if (trailing) st.rows.push(trailing);
      grid().ensureTrailingBlank(st.rows);
      grid().trimExtraTrailing(st.rows);
      render(st);
      schedule(st);
      if (st.ctx.onStatus) st.ctx.onStatus('整區已移到「' + (target.name || target.zone_id) + '」', 'ok');
    });
  }

  function bindDrag(st) {
    if (!desktopDragEnabled() || !sheetEditable) return;
    var host = st.host;
    var dragging = null;
    var line = host.querySelector('.drop-line');
    function clearDrag() {
      dragging = null;
      host.classList.remove('is-dragging');
      if (line) line.hidden = true;
      host.querySelectorAll('tr.drag-over').forEach(function (tr) { tr.classList.remove('drag-over'); });
    }
    host.onpointerdown = function (e) {
      var handle = e.target && e.target.closest ? e.target.closest('[data-drag-handle]') : null;
      if (!handle || !host.contains(handle)) return;
      var rowId = handle.getAttribute('data-row-id');
      var idx = findIdx(st.rows, rowId);
      if (idx < 0) return;
      e.preventDefault();
      dragging = { rowId: rowId, fromIndex: idx, pointerId: e.pointerId };
      host.classList.add('is-dragging');
      try { handle.setPointerCapture(e.pointerId); } catch (errCap) { /* ignore */ }
    };
    host.onpointermove = function (e) {
      if (!dragging) return;
      var wrap = host.querySelector('.sheet-wrap');
      if (wrap) {
        var rect = wrap.getBoundingClientRect();
        if (e.clientY < rect.top + 40) wrap.scrollTop -= 18;
        if (e.clientY > rect.bottom - 40) wrap.scrollTop += 18;
      }
      var el = document.elementFromPoint(e.clientX, e.clientY);
      var tr = el && el.closest ? el.closest('tr[data-row-id], tr.zone-section-head, tr.zone-section-foot') : null;
      host.querySelectorAll('tr.drag-over').forEach(function (x) { x.classList.remove('drag-over'); });
      if (tr) tr.classList.add('drag-over');
      if (line && tr) {
        var r = tr.getBoundingClientRect();
        var wrapR = wrap ? wrap.getBoundingClientRect() : r;
        line.hidden = false;
        line.style.top = (r.top - wrapR.top + wrap.scrollTop) + 'px';
      }
    };
    host.onpointerup = function (e) {
      if (!dragging) return;
      var focusId = dragging.rowId;
      var el = document.elementFromPoint(e.clientX, e.clientY);
      var tr = el && el.closest ? el.closest('tr[data-row-id], tr.zone-section-head, tr.zone-section-foot') : null;
      var fromIdx = findIdx(st.rows, focusId);
      clearDrag();
      if (fromIdx < 0 || !tr) return;
      var targetZone = tr.getAttribute('data-zone-id');
      var beforeId = null;
      if (tr.getAttribute('data-row-id')) {
        beforeId = tr.getAttribute('data-row-id');
        if (beforeId === focusId) return;
        var beforeRow = st.rows[findIdx(st.rows, beforeId)];
        if (beforeRow) targetZone = beforeRow.zone_id;
      }
      if (!targetZone || targetZone === '__empty__') return;
      pushUndo(st, 'drag', st.rows);
      var res = grid().moveBlockTo(st.rows, fromIdx, targetZone, beforeId);
      if (!res.ok || !res.moved) {
        if (st.undoStack) st.undoStack.pop();
        return;
      }
      render(st, { rowId: focusId, field: 'item' });
      schedule(st);
      if (st.ctx.onStatus) st.ctx.onStatus('已調整順序', 'ok');
    };
    host.onpointercancel = function () { clearDrag(); };
  }

  /**
   * 以後端內容為底，疊上這台留著的草稿。整份報價一起對（不是一個空間一個空間對），這樣：
   * - 已存的列在這台被搬到別的空間、或改了字還沒存回去，重新載入後仍在新空間、字也還在；
   * - 還沒選空間就打的列、或空間已被別人刪掉的未存列，會留在「未指定空間」，不會不見。
   * 同一空間內的先後順序以後端為準。
   */
  function mergeDraftAcrossZones(displayZones, all, ctx) {
    var knownZone = {};
    displayZones.forEach(function (z) { if (z && z.zone_id) knownZone[String(z.zone_id)] = true; });
    var serverFlat = [];
    displayZones.forEach(function (zone) {
      grid().rowsFromZone(zone).forEach(function (r) {
        if (!r || grid().isBlank(r)) return;
        r.zone_id = zone.zone_id;
        serverFlat.push(r);
      });
    });
    var localFlat = [];
    var deletedAll = [];
    var pendingZoneOf = {};
    Object.keys((all && all.zones) || {}).forEach(function (zid) {
      var draft = all.zones[zid] || {};
      (draft.deletedLineIds || []).forEach(function (id) { if (id) deletedAll.push(id); });
      (draft.rows || []).forEach(function (r) {
        if (!r || grid().isBlank(r)) return;
        var copy = Object.assign({}, r);
        if (knownZone[zid] && (!copy.line_id || copy.moved)) {
          copy.zone_id = zid;
          if (copy.line_id) pendingZoneOf[String(copy.line_id)] = zid;
        } else if (copy.line_id) {
          // 已存的列沒在這台搬過：放哪個空間以後端為準（別人可能剛搬過）
          delete copy.zone_id;
        } else {
          copy.zone_id = '';
        }
        localFlat.push(copy);
      });
    });
    var mergeOpts = {
      draftRevision: all && all.source_revision,
      serverRevision: ctx && ctx.getDraftRevision ? ctx.getDraftRevision() : null
    };
    var merged = localFlat.length || deletedAll.length
      ? grid().mergeLocal(serverFlat, localFlat, deletedAll, mergeOpts)
      : serverFlat;
    merged = merged.filter(function (r) { return r && !grid().isBlank(r); });
    var byLine = {};
    var byRow = {};
    merged.forEach(function (r) {
      if (r.line_id) byLine[String(r.line_id)] = r;
      if (r.row_id) byRow[String(r.row_id)] = r;
    });
    merged.forEach(function (r) {
      var zoneHit = null;
      (r.fieldConflicts || []).forEach(function (one) {
        if (!zoneHit && one && one.field === 'zone_id') zoneHit = one;
      });
      // 空間衝突還沒選：不要把列寫回這台搬過的空間
      if (zoneHit) {
        if (zoneHit.server != null && String(zoneHit.server).trim()) r.zone_id = zoneHit.server;
        return;
      }
      if (r.line_id && pendingZoneOf[String(r.line_id)]) r.zone_id = pendingZoneOf[String(r.line_id)];
    });
    // 加購跟著主項的空間；主項已不在的未存加購改成一般列
    merged.forEach(function (r) {
      if (!r.parent_line_id && !r.parent_row_id) return;
      var parent = (r.parent_line_id && byLine[String(r.parent_line_id)]) ||
        (r.parent_row_id && byRow[String(r.parent_row_id)]) || null;
      if (parent) {
        var parentZoneHit = null;
        var childZoneHit = null;
        (parent.fieldConflicts || []).forEach(function (one) {
          if (!parentZoneHit && one && one.field === 'zone_id') parentZoneHit = one;
        });
        (r.fieldConflicts || []).forEach(function (one) {
          if (!childZoneHit && one && one.field === 'zone_id') childZoneHit = one;
        });
        // 空間還沒選完：整組留在同事的空間，不要只搬其中一列
        if (parentZoneHit || childZoneHit) {
          var stay = (parentZoneHit && parentZoneHit.server) || (childZoneHit && childZoneHit.server) || parent.zone_id;
          if (stay) {
            parent.zone_id = stay;
            r.zone_id = stay;
          }
        } else {
          r.zone_id = parent.zone_id;
        }
      } else if (!r.line_id) {
        r.parent_line_id = '';
        r.parent_row_id = '';
        r.depth = 0;
      }
    });
    var flat = [];
    displayZones.forEach(function (zone) {
      merged.forEach(function (r) {
        if (String(r.zone_id || '') === String(zone.zone_id)) flat.push(r);
      });
    });
    merged.forEach(function (r) {
      if (knownZone[String(r.zone_id || '')]) return;
      r.zone_id = '';
      flat.push(r);
    });
    return flat;
  }

  function mountUnified(host, zones, ctx, preserveRows) {
    if (!host || !grid()) return;
    ctx = ctx || {};
    if (grid().setAllowZeroPrice) grid().setAllowZeroPrice(!!ctx.trialEdit);
    var prev = states[UNIFIED_KEY];
    var all = readAll(ctx);
    var displayZones = (zones && zones.length) ? zones.slice() : [{
      zone_id: ctx.pendingZoneId || '__qe_pending_zone__',
      name: ctx.defaultZoneName || '未分區',
      lines: [],
      _pending: true
    }];
    var serverIdsByZone = {};
    var deletedByZone = {};
    var flat = preserveRows ? preserveRows.slice() : [];
    // 無論是否保留列，都依伺服器空間重建列序，避免搬空來源區後漏送 layout
    displayZones.forEach(function (zone) {
      serverIdsByZone[zone.zone_id] = collectIds(zone);
      if (preserveRows) {
        if (prev && prev.deletedByZone && prev.deletedByZone[zone.zone_id]) {
          deletedByZone[zone.zone_id] = (prev.deletedByZone[zone.zone_id] || []).slice();
        } else {
          deletedByZone[zone.zone_id] = [];
        }
        return;
      }
      var draft = all && all.zones && all.zones[zone.zone_id];
      deletedByZone[zone.zone_id] = (draft && draft.deletedLineIds) ? draft.deletedLineIds.slice() : [];
    });
    if (!preserveRows && ctx && ctx.restoreDecided === false && localDraftNeedsChoice_(all) && typeof ctx.onRestoreOffer === 'function') {
      ctx.onRestoreOffer(all);
      // 還沒選恢復或放棄前，先只顯示後端內容，避免本機草稿直接蓋上去
      all = null;
      Object.keys(deletedByZone).forEach(function (zid) { deletedByZone[zid] = []; });
    }
    if (!preserveRows && ctx && ctx.discardLocalDraft) {
      clearLocalDraft(ctx);
      all = null;
      Object.keys(deletedByZone).forEach(function (zid) { deletedByZone[zid] = []; });
    }
    if (!preserveRows) {
      // 這台按過刪、但後端已經沒有的列（別人先刪了）不用再等它刪完，否則會一直擋住送交核准
      var onServer = {};
      Object.keys(serverIdsByZone).forEach(function (zid) {
        (serverIdsByZone[zid] || []).forEach(function (id) { onServer[String(id)] = true; });
      });
      Object.keys(deletedByZone).forEach(function (zid) {
        deletedByZone[zid] = deletedByZone[zid].filter(function (id) { return onServer[String(id)]; });
      });
      if (all) prepareUncertainDeletesBeforeReload_(displayZones, all, prev);
      flat = grid().dropShellRows(mergeDraftAcrossZones(displayZones, all, ctx));
      grid().ensureTrailingBlank(flat);
      grid().trimExtraTrailing(flat);
    }
    // 舊表還在倒數的存檔要交給新表，不要留著指向舊表的計時器
    var hadTimer = !!(prev && (prev.timer || prev.retryTimer));
    if (prev) {
      if (prev.timer) { clearTimeout(prev.timer); prev.timer = null; }
      clearRetry(prev);
    }
    var st = {
      host: host,
      ctx: ctx,
      rows: flat,
      unified: true,
      zones: displayZones,
      serverIdsByZone: serverIdsByZone,
      deletedByZone: deletedByZone,
      undoStack: (preserveRows && prev && prev.undoStack) ? prev.undoStack : [],
      collapsedZones: (preserveRows && prev && prev.collapsedZones)
        ? Object.assign({}, prev.collapsedZones)
        : {},
      lastRemoved: (preserveRows && prev) ? prev.lastRemoved : null,
      timer: null,
      flushing: (preserveRows && prev) ? !!prev.flushing : false,
      flushAgain: (preserveRows && prev) ? !!prev.flushAgain : false,
      composing: false,
      countedLostAdds: (preserveRows && prev && prev.countedLostAdds)
        ? Object.assign({}, prev.countedLostAdds)
        : {},
      unresolvedDeletes: copyUnresolvedDeletes_(
        ((prev && prev.unresolvedDeletes) || []).concat((all && all.unresolvedDeletes) || [])
      ),
      uncertainDeletes: copyUncertainDeletes_(
        ((prev && prev.uncertainDeletes) || []).concat((all && all.uncertainDeletes) || [])
      ),
      confirmedDeletes: Object.assign({}, (prev && prev.confirmedDeletes) || {})
    };
    if (!preserveRows) settleUnresolvedDeletesAfterReload_(st);
    pruneStaleZoneRefs(st, displayZones.map(function (z) {
      return z && z.zone_id ? String(z.zone_id) : '';
    }).filter(Boolean));
    states[UNIFIED_KEY] = st;
    host.classList.add('sheet-host');
    render(st);
    bind(st);
    if (!preserveRows && grid().fieldConflictMessage) {
      var conflictMsg = grid().fieldConflictMessage(st.rows);
      if (conflictMsg && st.ctx.onStatus) st.ctx.onStatus(conflictMsg, 'err');
    }
    // 同一版、可編輯、且不是「重新載入」途中，才把倒數交給新表（重新載入放行時自己會補存）
    if (hadTimer && !isLocked(st) && !autosaveHeld &&
        (!prev.ctx || String(prev.ctx.version || '') === String(ctx.version || ''))) schedule(st);
  }

  /**
   * 後端回來後更新同一張表（不拆掉重建）：游標留在原格、選字中先不重畫。
   * 回傳 false 代表目前沒有可沿用的表，呼叫端要走 mountUnified。
   */
  function syncUnifiedFromServer(zones, ctx) {
    var st = states[UNIFIED_KEY];
    if (!st || !st.unified || !st.host || !grid()) return false;
    if (st.host.isConnected === false) return false;
    ctx = ctx || st.ctx || {};
    var displayZones = (zones && zones.length) ? zones.slice() : [{
      zone_id: ctx.pendingZoneId || '__qe_pending_zone__',
      name: ctx.defaultZoneName || '未分區',
      lines: [],
      _pending: true
    }];
    var serverIdsByZone = {};
    var deletedByZone = {};
    displayZones.forEach(function (zone) {
      serverIdsByZone[zone.zone_id] = collectIds(zone);
      deletedByZone[zone.zone_id] = (st.deletedByZone && st.deletedByZone[zone.zone_id])
        ? st.deletedByZone[zone.zone_id].slice() : [];
    });
    st.ctx = ctx;
    st.zones = displayZones;
    st.serverIdsByZone = serverIdsByZone;
    st.deletedByZone = deletedByZone;
    pruneStaleZoneRefs(st, displayZones.map(function (z) {
      return z && z.zone_id ? String(z.zone_id) : '';
    }).filter(Boolean));
    if (st.composing) {
      st.renderAfterCompose = true;
      publish(st);
      return true;
    }
    rerenderKeepingFocus(st);
    return true;
  }

  function peekUnifiedRows() {
    var st = states[UNIFIED_KEY];
    return st && st.rows ? st.rows.map(function (r) { return Object.assign({}, r); }) : null;
  }

  function hasPendingWrites() {
    return Object.keys(states).some(function (id) {
      var st = states[id];
      return !!(st && (st.timer || st.retryTimer || st.flushing || st.flushAgain || st.composing));
    }) || heldFlush;
  }

  function isUnified() {
    return !!states[UNIFIED_KEY];
  }

  function syncZonesFromStaff(ctx) {
    var st = states[UNIFIED_KEY];
    if (!st || !ctx || !ctx.getZones) return;
    st.ctx = ctx;
    st.zones = ctx.getZones() || [];
    var active = false;
    try { active = !!(document.activeElement && st.host.contains(document.activeElement)); } catch (e) { active = false; }
    if (!active) render(st);
  }

  function mount(host, zone, ctx) {
    if (!host || !zone || !grid()) return;
    ctx = ctx || {};
    var draft = null;
    var all = readAll(ctx);
    if (all && all.zones && all.zones[zone.zone_id]) draft = all.zones[zone.zone_id];
    var serverRows = grid().rowsFromZone(zone);
    var rows = draft ? grid().mergeLocal(serverRows, draft.rows || [], draft.deletedLineIds || [], {
      draftRevision: all && all.source_revision,
      serverRevision: ctx && ctx.getDraftRevision ? ctx.getDraftRevision() : null
    }) : serverRows;
    var st = {
      host: host,
      zone: zone,
      ctx: ctx,
      rows: rows,
      serverIds: collectIds(zone),
      deleted: (draft && draft.deletedLineIds) ? draft.deletedLineIds.slice() : [],
      lastRemoved: null,
      timer: null,
      composing: false
    };
    states[zone.zone_id] = st;
    host.classList.add('sheet-host');
    render(st);
    bind(st);
  }

  function migrateDraftZone(ctx, fromId, toId) {
    if (!fromId || !toId || fromId === toId) return;
    var store = storage();
    if (!store) return;
    var all = readAll(ctx);
    if (!all || !all.zones) return;
    if (all.zones[fromId]) {
      all.zones[toId] = all.zones[fromId];
      delete all.zones[fromId];
      try { store.setItem(draftKey(ctx), JSON.stringify(all)); } catch (e) { /* ignore */ }
    }
  }

  function renamedZoneState(oldId, newZone) {
    var st = states[oldId];
    if (!st || !newZone) return;
    st.zone = newZone;
    states[newZone.zone_id] = st;
    if (oldId !== newZone.zone_id) delete states[oldId];
  }

  function setCatalog(items) {
    catalog = items || [];
    if (grid().rememberCatalog) grid().rememberCatalog(catalog);
  }

  function setTrades(list) {
    var seen = {};
    trades = [];
    DEFAULT_TRADES.concat(list || []).forEach(function (name) {
      var v = String(name || '').trim();
      if (!v || seen[v]) return;
      seen[v] = true;
      trades.push(v);
    });
  }

  function pendingDeletes() {
    var all = [];
    var unified = states[UNIFIED_KEY];
    if (unified && unified.unified) {
      Object.keys(unified.deletedByZone || {}).forEach(function (zid) {
        (unified.deletedByZone[zid] || []).forEach(function (lineId) {
          if (lineId && all.indexOf(lineId) < 0) all.push(lineId);
        });
      });
      (unified.unresolvedDeletes || []).forEach(function (one) {
        if (one && one.key && all.indexOf(one.key) < 0) all.push(one.key);
      });
      return all;
    }
    Object.keys(states).forEach(function (id) {
      if (id === UNIFIED_KEY) return;
      (states[id].deleted || []).forEach(function (lineId) {
        if (lineId && all.indexOf(lineId) < 0) all.push(lineId);
      });
    });
    return all;
  }

  function clearTotals() {
    zoneSubs = {};
  }

  function refreshSheets() {
    var st = states[UNIFIED_KEY];
    if (!st) return;
    var active = false;
    try { active = !!(document.activeElement && st.host.contains(document.activeElement)); } catch (e) { active = false; }
    if (!active) { render(st); return; }
    // 正在格子裡打字：選字中先記著，否則重畫後把游標放回原位（工種清單晚到也換得上）
    if (st.composing) { st.renderAfterCompose = true; return; }
    rerenderKeepingFocus(st);
  }

  function recalcFees() {
    var st = states[UNIFIED_KEY];
    if (st) publish(st);
  }

  var api = {
    mount: mount,
    mountUnified: mountUnified,
    peekUnifiedRows: peekUnifiedRows,
    hasPendingWrites: hasPendingWrites,
    isUnified: isUnified,
    holdAutosave: holdAutosave,
    isSaving: function () {
      return Object.keys(states).some(function (id) { return !!(states[id] && states[id].flushing); });
    },
    persistDraft: function () {
      var st = states[UNIFIED_KEY];
      if (!st) return;
      if (restoreChoicePending_(st)) return;
      writeDraft(st);
    },
    clearLocalDraft: clearLocalDraft,
    localDraftSnapshot: function (ctx) { return readAll(ctx || {}); },
    localDraftNeedsChoice: function (ctx) { return localDraftNeedsChoice_(readAll(ctx || {})); },
    hasUnsyncedLocal: function () {
      var st = states[UNIFIED_KEY];
      return draftHasUnsynced_(st);
    },
    retryFailedSave: function () {
      var st = states[UNIFIED_KEY];
      if (!st) return;
      st.retryCount = 0;
      flushQueued(st);
    },
    syncUnifiedFromServer: syncUnifiedFromServer,
    /** 畫面上的順序或跨空間搬移還沒存回報價（送出前要擋） */
    hasUnsavedLayout: function () {
      var st = states[UNIFIED_KEY];
      if (!st || !grid() || isLocked(st)) return false;
      var plan = grid().autosavePlan(st.rows, autosaveOpts(st));
      return (plan.ops || []).some(function (op) {
        return op.type === 'apply_layouts' || op.type === 'reorder';
      });
    },
    syncZonesFromStaff: syncZonesFromStaff,
    stampSavedLine: stampSavedLine,
    knownZoneIdsOf: knownZoneIdsOf,
    setCatalog: setCatalog,
    setTrades: setTrades,
    pendingDeletes: pendingDeletes,
    clearTotals: clearTotals,
    recalcFees: recalcFees,
    refreshSheets: refreshSheets,
    migrateDraftZone: migrateDraftZone,
    renamedZoneState: renamedZoneState,
    /** 立刻跑一次暫存並等它做完（送出前、測試用）；maxWaitMs 預設 6 秒 */
    flushNow: function (maxWaitMs) {
      var st = states[UNIFIED_KEY];
      if (!st) return Promise.resolve();
      if (st.timer) { clearTimeout(st.timer); st.timer = null; }
      clearRetry(st);
      var maxSpins = Math.max(400, Math.ceil((Number(maxWaitMs) || 0) / 15));
      return new Promise(function (resolve) {
        var idle = 0;
        var spins = 0;
        flushQueued(st);
        (function waitDone() {
          var live = states[UNIFIED_KEY] || st;
          if (!live.flushing && !live.flushAgain && !live.timer) {
            idle += 1;
            if (idle >= 3) return resolve();
          } else {
            idle = 0;
          }
          if (spins++ > maxSpins) return resolve();
          setTimeout(waitDone, 15);
        })();
      });
    },
    getUnifiedState: function () { return states[UNIFIED_KEY] || null; },
    /** 測試與刪除鈕共用：從畫面上拿掉一列，並記下還沒對上的新增。 */
    removeUnifiedRow: function (rowId) {
      var st = states[UNIFIED_KEY];
      if (!st || !grid()) return false;
      var idx = findIdx(st.rows, rowId);
      if (idx < 0 || grid().isBlank(st.rows[idx])) return false;
      pushUndo(st, 'delete', st.rows);
      var removed = grid().deleteRow(st.rows, idx);
      st.lastRemoved = removed.removed;
      if (removed.removed) {
        (removed.removed.items || []).forEach(function (item) {
          rememberDelete(st, item.line_id, item.zone_id);
          rememberUnresolvedDelete(st, item);
        });
      }
      render(st);
      schedule(st);
      return true;
    }
  };
  root.QuoteEditorGridUi = api;
  if (root && typeof root.addEventListener === 'function' && !root.__qeBeforeUnloadBound) {
    root.__qeBeforeUnloadBound = true;
    root.addEventListener('beforeunload', function (ev) {
      try {
        if (api.hasUnsyncedLocal && api.hasUnsyncedLocal()) {
          ev.preventDefault();
          ev.returnValue = '報價還有沒存完的內容';
          return ev.returnValue;
        }
      } catch (eBu) { /* ignore */ }
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
