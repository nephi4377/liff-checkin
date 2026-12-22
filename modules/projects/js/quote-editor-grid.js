/**
 * 報價編輯器試算表：格子移動、貼上、加購、即時金額、自動暫存計畫。
 * 純資料，不碰畫面、不碰功能開關。客人用的列由 toCustomerLines 去掉單價。
 */
(function (root) {
  var COLS = ['zone_id', 'tab', 'item', 'unit', 'qty', 'unit_price', 'customer_note', 'internal_note', 'price_override_reason'];
  var BLANK_COLS = ['tab', 'item', 'unit', 'qty', 'unit_price', 'customer_note', 'internal_note', 'price_override_reason'];
  var seq = 1;
  var loadedCatalog = [];

  function rememberCatalog(items) {
    loadedCatalog = items || [];
  }

  function catalogNoteOfKey_(key) {
    var want = String(key || '').trim();
    if (!want) return '';
    for (var i = 0; i < loadedCatalog.length; i++) {
      var it = loadedCatalog[i] || {};
      var got = String(it.catalog_key || ((it.tab || '') + '::' + (it.item || ''))).trim();
      if (got === want) return String(it.note || '').trim();
    }
    return '';
  }

  function normalizeNumericText(raw) {
    var s = String(raw == null ? '' : raw);
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xFF10 && c <= 0xFF19) out += String.fromCharCode(c - 0xFEE0);
      else if (c === 0xFF0C || c === 0x3001 || c === 0xFF64) out += ',';
      else if (c === 0xFF0E || c === 0x3002) out += '.';
      else if (c === 0xFF0D || c === 0x2212 || c === 0x2013) out += '-';
      else if (c === 0xFF0B) out += '+';
      else out += s.charAt(i);
    }
    var cleaned = out.replace(/[,\s\u00a0元圓％%]/g, '');
    return cleaned.replace(/^(nt\$|ntd|\$)/i, '');
  }

  function parseNum(raw) {
    if (typeof raw === 'number') return isFinite(raw) ? raw : 0;
    var n = Number(normalizeNumericText(raw));
    return isFinite(n) ? n : 0;
  }

  function roundMoney(n) {
    return Math.round(parseNum(n));
  }

  function negativePriceMessage(row) {
    if (!row) return '';
    if (parseNum(row.unit_price) < 0) return '單價不可為負數';
    return '';
  }

  /** 與畫面同一套列金額：數量和單價都還沒改時，用已存金額，不重乘。 */
  function lineAmount(row) {
    if (!row) return 0;
    var computed = roundMoney(parseNum(row.qty) * parseNum(row.unit_price));
    if (row.saved_amount != null && row.saved_amount !== '' &&
        row.saved_qty != null && row.saved_qty !== '' &&
        row.saved_unit_price != null && row.saved_unit_price !== '' &&
        parseNum(row.qty) === parseNum(row.saved_qty) &&
        roundMoney(row.unit_price) === roundMoney(row.saved_unit_price)) {
      return roundMoney(row.saved_amount);
    }
    return computed;
  }

  function inspectionHandoff(quote, rows) {
    quote = quote || {};
    var items = [];
    (rows || []).forEach(function (row) {
      if (!row || isBlank(row) || !String(row.item || '').trim()) return;
      var lineId = String(row.line_id || '');
      items.push({
        id: lineId || String(row.row_id || ''),
        line_id: lineId,
        inspection_key: lineId,
        origin_type: row.origin_type === 'change_order' ? 'change_order' : 'contract',
        zone: row.zone_id || '',
        zone_id: row.zone_id || '',
        name: row.item || '',
        spec: row.customer_note || '',
        qty: parseNum(row.qty),
        unit: row.unit || '',
        price: lineAmount(row),
        parent_line_id: row.parent_line_id || '',
        voided: false,
        confirm_status: quote.status || '',
        status: 'PENDING',
        completion_percent: 0,
        verification: { is_ok: false }
      });
    });
    return {
      quote_id: quote.quote_id || '',
      quote_version: Number(quote.version || 1),
      draft_revision: Number(quote.draft_revision != null ? quote.draft_revision : 1),
      project_no: quote.project_no || '',
      status: quote.status || '',
      items: items
    };
  }

  /** 已驗收：打勾、進度大於 0（含「100%」），或狀態已完工。 */
  function inspectionAccepted(row) {
    if (!row) return false;
    if (row.verification && row.verification.is_ok) return true;
    var pct = parseFloat(row.completion_percent);
    if (!isNaN(pct) && pct > 0) return true;
    var st = String(row.status || '').toUpperCase();
    return st === 'COMPLETED' || st === 'DONE';
  }

  function mergeInspectionHandoff(existingItems, incoming) {
    var oldByKey = {};
    var keptNoKey = [];
    (existingItems || []).forEach(function (it) {
      if (!it) return;
      var key = String(it.inspection_key || it.line_id || it.id || '');
      if (!key) {
        if (inspectionAccepted(it)) keptNoKey.push(it);
        return;
      }
      var prev = oldByKey[key];
      if (!prev || (!inspectionAccepted(prev) && inspectionAccepted(it))) oldByKey[key] = it;
    });
    var out = [];
    var seen = {};
    ((incoming && incoming.items) || []).forEach(function (it) {
      var key = String((it && (it.inspection_key || it.line_id || it.id)) || '');
      var old = key ? oldByKey[key] : null;
      var next = old ? Object.assign({}, old) : {};
      var accepted = inspectionAccepted(old);
      if (!accepted) {
        ['id', 'line_id', 'inspection_key', 'origin_type', 'zone', 'zone_id', 'name', 'spec', 'qty', 'unit', 'price', 'parent_line_id', 'voided', 'confirm_status'].forEach(function (k) {
          if (it && Object.prototype.hasOwnProperty.call(it, k)) next[k] = it[k];
        });
        if (!old) {
          next.status = (it && it.status) || 'PENDING';
          next.completion_percent = 0;
          next.verification = { is_ok: false };
        }
      } else {
        next.accepted_locked = true;
        next.quote_line_missing = !!(it && it.voided);
      }
      if (key) seen[key] = true;
      out.push(next);
    });
    Object.keys(oldByKey).forEach(function (key) {
      if (seen[key]) return;
      var old = oldByKey[key];
      if (inspectionAccepted(old)) {
        var kept = Object.assign({}, old);
        kept.quote_line_missing = true;
        kept.accepted_locked = true;
        out.push(kept);
      }
    });
    keptNoKey.forEach(function (old) {
      var kept = Object.assign({}, old);
      kept.quote_line_missing = true;
      kept.accepted_locked = true;
      out.push(kept);
    });
    return out;
  }

  function looksLikeCabinet(item, unit, note) {
    var hay = String(item || '') + ' ' + String(note || '');
    if (/櫃|衣櫃|系統櫃/.test(hay)) return true;
    var u = String(unit || '').trim();
    if ((u === '尺' || u === '台尺') && /層板|門片|推拉門|基本尺\s*是?\s*1\.5/.test(hay)) return true;
    return false;
  }

  function looksLikeAddon(item, note) {
    var hay = String(item || '') + ' ' + String(note || '');
    return /抽屜|拉籃|五金|鉸鍊|滑軌|把手|特殊五金/.test(hay);
  }

  function blankRow(extra) {
    var row = {
      row_id: 'r' + (seq++),
      line_id: '',
      parent_line_id: '',
      parent_row_id: '',
      depth: 0,
      zone_id: '',
      tab: '',
      item: '',
      unit: '',
      qty: '',
      unit_price: '',
      customer_note: '',
      internal_note: '',
      price_override_reason: '',
      catalog_key: '',
      catalog_price: null,
      saved_unit_price: null,
      saved_qty: null,
      saved_amount: null,
      custom: false,
      is_cabinet: false,
      amount: 0,
      line_subtotal: 0,
      dirty: false
    };
    if (extra) {
      Object.keys(extra).forEach(function (k) { row[k] = extra[k]; });
    }
    return row;
  }

  /**
   * 每一列在這台電腦上的固定編號（試用連結 trial=edit 才用）。
   * 跟著列存進本機草稿，重新整理、重送都是同一個；後端看到同編號就知道「這一列已經有了」。
   * 不能拿 row_id 當編號：row_id 每次重新載入都會重編。
   */
  function newClientLineKey() {
    var out = '';
    var cryptoObj = root && root.crypto;
    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
      var bytes = new Uint8Array(16);
      cryptoObj.getRandomValues(bytes);
      for (var i = 0; i < bytes.length; i++) out += (bytes[i] + 256).toString(16).slice(1);
    } else {
      while (out.length < 32) out += Math.floor(Math.random() * 0x100000000).toString(16);
      out = out.slice(0, 32);
    }
    return 'ck_' + out;
  }

  /** 還沒存進報價的列都要有編號；兩列撞號時後面那列換新的。回傳這次新發了幾個。 */
  function ensureClientLineKeys(rows) {
    var used = {};
    (rows || []).forEach(function (row) {
      if (row && row.line_id && row.client_line_key) used[String(row.client_line_key)] = true;
    });
    var issued = 0;
    (rows || []).forEach(function (row) {
      if (!row || row.line_id || isBlank(row)) return;
      var key = String(row.client_line_key || '');
      if (!key || used[key]) {
        do { key = newClientLineKey(); } while (used[key]);
        row.client_line_key = key;
        issued += 1;
      }
      used[key] = true;
    });
    return issued;
  }

  function isBlank(row) {
    if (!row) return true;
    for (var i = 0; i < BLANK_COLS.length; i++) {
      var key = BLANK_COLS[i];
      if (String(row[key] == null ? '' : row[key]).trim() !== '') return false;
    }
    return true;
  }

  function isChild(row) {
    if (!row) return false;
    return !!(String(row.parent_row_id || '').trim() || String(row.parent_line_id || '').trim());
  }

  function isChildOf(row, parent) {
    if (!row || !parent) return false;
    if (parent.row_id && row.parent_row_id && row.parent_row_id === parent.row_id) return true;
    if (parent.line_id && row.parent_line_id && row.parent_line_id === parent.line_id) return true;
    return false;
  }

  function trimExtraTrailing(rows) {
    while (rows.length >= 2 && isBlank(rows[rows.length - 1]) && isBlank(rows[rows.length - 2])) {
      rows.pop();
    }
    return rows;
  }

  var SHELL_CONTENT_COLS = ['item', 'qty', 'unit_price', 'customer_note', 'internal_note', 'price_override_reason'];

  /** 只選了工種／單位、什麼內容都沒打、也還沒存進報價的列（選了又放著不用的空殼） */
  function isShellRow(row) {
    if (!row || row.line_id || isBlank(row)) return false;
    for (var i = 0; i < SHELL_CONTENT_COLS.length; i++) {
      if (String(row[SHELL_CONTENT_COLS[i]] == null ? '' : row[SHELL_CONTENT_COLS[i]]).trim() !== '') return false;
    }
    return !isChild(row);
  }

  /** 重新載入時把空殼列丟掉（它們存在這台的草稿裡，載入後會變成「未指定空間多一列空白工種」） */
  function dropShellRows(rows) {
    return (rows || []).filter(function (row) { return !isShellRow(row); });
  }

  function ensureTrailingBlank(rows) {
    if (!rows.length || !isBlank(rows[rows.length - 1])) rows.push(blankRow());
    return rows;
  }

  var BASE_FIELDS = ['zone_id', 'tab', 'item', 'unit', 'qty', 'unit_price', 'customer_note', 'internal_note', 'price_override_reason', 'catalog_key', 'custom'];

  /** 記住這台最後一次從後端看到的欄位。衝突後重新載入時，只把這台真的改過的欄位蓋回去。 */
  function rememberBase(row) {
    if (!row) return null;
    var base = {};
    BASE_FIELDS.forEach(function (k) { base[k] = row[k]; });
    row.base = base;
    return base;
  }

  function fieldChanged(local, base, key) {
    if (!base) return true;
    if (key === 'qty' || key === 'unit_price') return parseNum(local[key]) !== parseNum(base[key]);
    if (key === 'custom') return !!local[key] !== !!base[key];
    return String(local[key] == null ? '' : local[key]).trim() !== String(base[key] == null ? '' : base[key]).trim();
  }

  function sentSnapsOf_(row) {
    if (!row) return [];
    if (row.sentSnaps && row.sentSnaps.length) return row.sentSnaps;
    return row.sentSnap ? [row.sentSnap] : [];
  }

  /** 這台改過這欄：跟基準不同，或上次存檔沒收到回應、後來又改過。 */
  function localEditedField_(local, overlayBase, key) {
    var changed = fieldChanged(local, overlayBase, key);
    if (!changed && local && (local.updateUncertain || local.addUncertain)) {
      var snaps = sentSnapsOf_(local);
      for (var si = 0; si < snaps.length; si++) {
        if (snaps[si] && fieldChanged(local, snaps[si], key)) { changed = true; break; }
      }
    }
    return changed;
  }

  function serverMatchesSent_(local, server, key) {
    var snaps = sentSnapsOf_(local);
    for (var i = 0; i < snaps.length; i++) {
      if (snaps[i] && !fieldChanged(server, snaps[i], key)) return true;
    }
    return false;
  }

  function openConflictOf_(local, key) {
    var hit = null;
    ((local && local.fieldConflicts) || []).forEach(function (one) {
      if (!hit && one && one.field === key) hit = one;
    });
    return hit;
  }

  function zoneConflictOf_(row) {
    return openConflictOf_(row, 'zone_id');
  }

  /** 空間衝突還沒選時，列先留在同事的空間，避免還沒選就把搬移送出去。 */
  function layoutZoneOf_(row, opts) {
    var zoneHit = zoneConflictOf_(row);
    if (zoneHit && zoneHit.server != null && String(zoneHit.server).trim()) {
      return String(zoneHit.server).trim();
    }
    return String((row && row.zone_id) || (opts && opts.defaultZoneId) || '').trim();
  }

  /**
   * 兩邊都改了同一欄、而且數字不同：先留同事已存的值，並記下兩邊，等人選。
   * 這台上次存檔沒收到回應、後端數字剛好是這台送出過的，不算同事另改。
   * 還沒選的衝突再重載時，要用上次記下的本機值，不能用畫面上已換成同事的數字。
   */
  function overlayEditedFields_(merged, local, server, overlayBase) {
    var edited = false;
    var conflicts = [];
    BASE_FIELDS.forEach(function (k) {
      if (!local) return;
      var open = openConflictOf_(local, k);
      if (!open && local[k] == null) return;
      var localSide = open ? open.local : local[k];
      if (open) {
        // 兩邊後來變成同一個值，就不用再選
        if (server && !valueDiffers_(localSide, server[k], k)) return;
      } else {
        if (!localEditedField_(local, overlayBase, k)) return;
        if (autoClearedNoteYieldsToServer_(local, server, k)) return;
      }
      if (k === 'zone_id' && !String(localSide == null ? '' : localSide).trim()) return;
      var baseHasField = !!(overlayBase && Object.prototype.hasOwnProperty.call(overlayBase, k));
      var serverEdited = !!(baseHasField && server && fieldChanged(server, overlayBase, k));
      var localDiffers = open
        ? valueDiffers_(localSide, server && server[k], k)
        : fieldChanged(local, server, k);
      if (open) {
        // 衝突後重新載入會把基準改成同事值，不能再用「同事有沒有改過」判斷
        conflicts.push({ field: k, local: localSide, server: server ? server[k] : open.server });
        return;
      }
      if (serverEdited && localDiffers &&
          !((local.updateUncertain || local.addUncertain) && serverMatchesSent_(local, server, k))) {
        conflicts.push({ field: k, local: localSide, server: server[k] });
        return;
      }
      merged[k] = local[k];
      edited = true;
    });
    if (conflicts.length) merged.fieldConflicts = conflicts;
    else delete merged.fieldConflicts;
    return edited;
  }

  function valueDiffers_(left, right, key) {
    var a = {};
    var b = {};
    a[key] = left;
    b[key] = right;
    return fieldChanged(a, b, key);
  }

  function copyOpenConflicts_(row, server) {
    var open = [];
    ((row && row.fieldConflicts) || []).forEach(function (one) {
      if (!one || !one.field) return;
      // 同事後來改成跟這台一樣，就不用再選
      if (server && !valueDiffers_(one.local, server[one.field], one.field)) return;
      open.push({
        field: one.field,
        local: one.local,
        server: server ? server[one.field] : one.server
      });
    });
    return open;
  }

  /** 合併後把還沒選的衝突接回來；只有明確選擇或兩邊值一致才拿掉。 */
  function finishMergeConflicts_(row, local, server) {
    if (!row) return;
    var still = copyOpenConflicts_(local, server);
    var byField = {};
    var next = [];
    (row.fieldConflicts || []).forEach(function (one) {
      if (!one || !one.field || byField[one.field]) return;
      if (server && !valueDiffers_(one.local, server[one.field], one.field)) return;
      byField[one.field] = one;
      next.push(one);
    });
    still.forEach(function (one) {
      if (byField[one.field]) {
        byField[one.field].local = one.local;
        byField[one.field].server = one.server;
        return;
      }
      byField[one.field] = one;
      next.push(one);
    });
    if (next.length) row.fieldConflicts = next;
    else delete row.fieldConflicts;
    var zoneHit = zoneConflictOf_(row);
    if (zoneHit && zoneHit.server != null && String(zoneHit.server).trim()) {
      row.zone_id = zoneHit.server;
    }
  }

  function fieldConflictLabel(field) {
    var labels = {
      zone_id: '空間', tab: '工種', item: '品名', unit: '單位', qty: '數量',
      unit_price: '單價', customer_note: '對客說明', internal_note: '內部備註',
      price_override_reason: '改價原因', catalog_key: '價目表項目', custom: '自填'
    };
    return labels[field] || field;
  }

  function chooseFieldConflict(row, field, side) {
    if (!row || !row.fieldConflicts) return false;
    var hit = null;
    row.fieldConflicts = row.fieldConflicts.filter(function (one) {
      if (!one || one.field !== field) return true;
      hit = one;
      return false;
    });
    if (!hit) return false;
    if (side === 'local') {
      row[field] = hit.local;
      row.dirty = true;
    } else {
      row[field] = hit.server;
    }
    if (!row.fieldConflicts.length) delete row.fieldConflicts;
    return true;
  }

  function parentOfRow_(rows, row) {
    if (!row) return null;
    var parent = null;
    (rows || []).forEach(function (one) {
      if (parent || !one) return;
      if (row.parent_row_id && one.row_id === row.parent_row_id) parent = one;
      if (!parent && row.parent_line_id && one.line_id === row.parent_line_id) parent = one;
    });
    return parent;
  }

  function blockRowsOf_(rows, row) {
    var parent = isChild(row) ? parentOfRow_(rows, row) : row;
    if (!parent) return row ? [row] : [];
    var block = [parent];
    (rows || []).forEach(function (one) {
      if (one && one !== parent && isChildOf(one, parent)) block.push(one);
    });
    return block;
  }

  /** 主項與加購的空間要整組選。選完後衝突一起清掉，兩列留在同一個空間。 */
  function chooseZoneConflictGroup(rows, row, side) {
    if (!row) return false;
    var block = blockRowsOf_(rows, row);
    var parent = block[0] || row;
    var hit = zoneConflictOf_(parent) || zoneConflictOf_(row);
    if (!hit) return false;
    var zone = side === 'local' ? hit.local : hit.server;
    if (zone == null || !String(zone).trim()) return false;
    zone = String(zone).trim();
    block.forEach(function (one) {
      if (!one) return;
      one.zone_id = zone;
      if (side === 'local') one.dirty = true;
      if (!one.fieldConflicts) return;
      one.fieldConflicts = one.fieldConflicts.filter(function (conflict) {
        return !conflict || conflict.field !== 'zone_id';
      });
      if (!one.fieldConflicts.length) delete one.fieldConflicts;
    });
    return true;
  }

  function blockZonesSplit_(rows) {
    var split = false;
    (rows || []).forEach(function (row) {
      if (split || !row || !isChild(row)) return;
      var parent = parentOfRow_(rows, row);
      if (!parent) return;
      var parentZone = layoutZoneOf_(parent, {});
      var childZone = layoutZoneOf_(row, {});
      if (parentZone && childZone && parentZone !== childZone) split = true;
      if (zoneConflictOf_(parent) || zoneConflictOf_(row)) {
        if (String(parent.zone_id || '') !== String(row.zone_id || '')) split = true;
      }
    });
    return split;
  }

  function fieldConflictMessage(rows) {
    var n = 0;
    var first = '';
    (rows || []).forEach(function (row) {
      if (!row || !row.fieldConflicts || !row.fieldConflicts.length) return;
      n += 1;
      if (!first) first = String(row.item || '').trim();
    });
    if (!n) return '';
    return '有 ' + n + ' 列兩邊改了同一欄' + (first ? '（例如「' + first + '」）' : '') +
      '。請選要用同事已存的，還是這台剛改的。還沒選之前，這些列不會自動存。';
  }

  function catalogKeyItem_(key) {
    var text = String(key || '');
    var at = text.indexOf('::');
    return at < 0 ? '' : text.slice(at + 2).trim();
  }

  function catalogKeyTab_(key) {
    var text = String(key || '');
    var at = text.indexOf('::');
    return at < 0 ? '' : text.slice(0, at).trim();
  }

  /** 品名刪改後又打回原本那一項時，把剛才拿掉的編號和規格說明補回來。 */
  function restoreCatalogIfNameBack_(row) {
    var mem = row && row.catalog_restore;
    if (!mem || !mem.key) return;
    var itemNow = String(row.item || '').trim();
    var tabNow = String(row.tab || '').trim();
    if (itemNow !== String(mem.item || '').trim()) return;
    if (mem.tab && tabNow && tabNow !== '自訂' && tabNow !== String(mem.tab).trim()) return;
    row.catalog_key = mem.key;
    row.custom = false;
    row.catalog_note = mem.note || '';
    // 改名前規格已經清空的，打回品名也不要把規格救回來。
    if (mem.cleared && mem.note && !String(row.internal_note || '').trim()) {
      row.internal_note = mem.note;
      if (!String(row.note || '').trim()) row.note = mem.note;
      // 這段規格是系統補回來的。同事若已改成別的備註，重新載入要留同事的。
      row.note_auto = 'restored';
    }
    delete row.catalog_restore;
    row.is_cabinet = looksLikeCabinet(row.item, row.unit, row.note || row.internal_note);
  }

  /** 品名或工種已不是價目表那一項時，拿掉舊編號。內部備註若仍是舊項規格，一起拿掉。 */
  function detachCatalogIfRenamed(row) {
    if (!row) return;
    var key = String(row.catalog_key || '').trim();
    if (!key) {
      restoreCatalogIfNameBack_(row);
      return;
    }
    var keyItem = catalogKeyItem_(key);
    var keyTab = catalogKeyTab_(key);
    var itemNow = String(row.item || '').trim();
    var tabNow = String(row.tab || '').trim();
    var itemChanged = !!keyItem && itemNow !== keyItem;
    var tabChanged = !!keyTab && !!tabNow && tabNow !== '自訂' && tabNow !== keyTab;
    if (!itemChanged && !tabChanged) return;
    var catalogNote = String(row.catalog_note || '').trim() || catalogNoteOfKey_(key);
    rememberCatalogSpec_(row, catalogNote);
    var clearedByRename = !!(catalogNote && String(row.internal_note || '').trim() === catalogNote);
    row.catalog_restore = { key: key, item: keyItem, tab: keyTab, note: catalogNote, cleared: clearedByRename };
    row.catalog_key = '';
    row.custom = true;
    row.catalog_price = null;
    row.catalog_note = '';
    if (clearedByRename) {
      row.internal_note = '';
      if (String(row.note || '').trim() === catalogNote) row.note = '';
      row.note_auto = 'cleared';
    } else if (row.note_auto !== 'cleared') {
      // 改選沒有規格的項目時，系統已把規格清空。之後再改品名，這次清空仍要讓給同事剛存的備註。
      delete row.note_auto;
    }
    row.is_cabinet = looksLikeCabinet(row.item, row.unit, row.note || row.internal_note);
  }

  /** 這列曾經從價目表帶過的規格。改品名或改選別項之後，舊規格仍可能藏在 note 裡。 */
  function rememberCatalogSpec_(row, spec) {
    spec = String(spec || '').trim();
    if (!row || !spec) return;
    if (!row.catalog_specs) row.catalog_specs = [];
    if (row.catalog_specs.indexOf(spec) < 0) row.catalog_specs.push(spec);
  }

  function hiddenNoteCameFromCatalog_(row, noteNow) {
    if (!row || !noteNow) return false;
    var spec = String(row.catalog_note || '').trim();
    if (!spec && row.catalog_key) spec = catalogNoteOfKey_(row.catalog_key);
    if (spec && noteNow === spec) return true;
    var seen = row.catalog_specs || [];
    for (var i = 0; i < seen.length; i++) {
      if (String(seen[i] || '').trim() === noteNow) return true;
    }
    var mem = row.catalog_restore;
    return !!(mem && String(mem.note || '').trim() === noteNow);
  }

  /** 內部備註被清空時，藏在 note 裡的同一段規格也要拿掉。逐字刪光時，最後一下的舊字已不是完整規格。 */
  function dropHiddenNoteIfCleared(row, prevInternal) {
    var noteNow = String(row.note || '').trim();
    var customer = String(row.customer_note || '').trim();
    if (!noteNow || noteNow === customer) return;
    var prev = String(prevInternal || '').trim();
    if (!prev || noteNow === prev || hiddenNoteCameFromCatalog_(row, noteNow)) row.note = '';
  }

  function touchCell(rows, index, field, value) {
    var row = rows[index];
    if (!row) return { rows: rows, added: false };
    var prevInternal = String(row.internal_note || '').trim();
    var prevCustomer = String(row.customer_note || '').trim();
    var prevNote = String(row.note || '').trim();
    row[field] = value;
    // 自己改過內部備註之後，就不再算系統自動清空或自動帶入。
    if (field === 'internal_note') delete row.note_auto;
    if (field === 'item' || field === 'tab') detachCatalogIfRenamed(row);
    // 對客說明改掉時，若 note 只是舊的對客說明，跟著換成新的，免得舊字被當成內部備註送出。
    if (field === 'customer_note' && !String(row.internal_note || '').trim() && prevNote && prevNote === prevCustomer) {
      row.note = String(value || '').trim();
    }
    // 內部備註清空時，若 note 只是同一段規格說明，一起拿掉。否則還沒重開就改數量，會把已清空的字再送回去。
    if (field === 'internal_note' && !String(value || '').trim()) dropHiddenNoteIfCleared(row, prevInternal);
    row.dirty = true;
    var added = false;
    if (index === rows.length - 1 && !isBlank(row)) {
      rows.push(blankRow({ zone_id: row.zone_id || '' }));
      added = true;
    }
    return { rows: rows, added: added };
  }

  function commitEnter(rows, rowIndex) {
    var row = rows[rowIndex];
    if (!row) return { rows: rows, next: rowIndex, added: false };
    if (rowIndex < rows.length - 1) {
      return { rows: rows, next: rowIndex + 1, added: false };
    }
    if (!isBlank(row)) {
      rows.push(blankRow());
      return { rows: rows, next: rows.length - 1, added: true };
    }
    return { rows: rows, next: rowIndex, added: false };
  }

  function moveCell(pos, key, bounds) {
    var row = pos.row;
    var col = pos.col;
    var rowCount = bounds.rows;
    var colCount = bounds.cols;
    if (key === 'Tab') {
      col += 1;
      if (col >= colCount) { col = 0; row += 1; }
    } else if (key === 'ShiftTab') {
      col -= 1;
      if (col < 0) { col = colCount - 1; row -= 1; }
    } else if (key === 'ArrowRight') col += 1;
    else if (key === 'ArrowLeft') col -= 1;
    else if (key === 'ArrowDown') row += 1;
    else if (key === 'ArrowUp') row -= 1;
    else if (key === 'Enter') row += 1;
    else return { row: pos.row, col: pos.col, moved: false, needRow: false };

    if (col < 0 || col >= colCount || row < 0) {
      return { row: pos.row, col: pos.col, moved: false, needRow: false };
    }
    if (row >= rowCount) {
      return {
        row: pos.row,
        col: pos.col,
        moved: false,
        needRow: key === 'Enter' || key === 'ArrowDown'
      };
    }
    return { row: row, col: col, moved: true, needRow: false };
  }

  var HEADER_MAP = {
    '空間': 'zone_id',
    '工種': 'tab',
    '項目': 'item',
    '品名': 'item',
    '品項': 'item',
    '名稱': 'item',
    '單位': 'unit',
    '數量': 'qty',
    '單價': 'unit_price',
    '說明': 'customer_note',
    '對客說明': 'customer_note',
    '內部備註': 'internal_note',
    '備註': 'internal_note',
    '改價原因': 'price_override_reason'
  };

  function parseClipboard(text) {
    var lines = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    var matrix = [];
    lines.forEach(function (line) {
      if (String(line).trim() === '') return;
      matrix.push(String(line).split('\t').map(function (cell) { return String(cell).trim(); }));
    });
    if (!matrix.length) return { matrix: [], fields: null };
    var fields = matrix[0].map(function (cell) { return HEADER_MAP[cell] || null; });
    var hits = 0;
    fields.forEach(function (f) { if (f) hits += 1; });
    if (hits >= 2) return { matrix: matrix.slice(1), fields: fields };
    return { matrix: matrix, fields: null };
  }

  function cleanPasted(field, val) {
    var text = String(val == null ? '' : val).trim();
    if (field === 'qty' || field === 'unit_price') text = text.replace(/[,，\s元]/g, '');
    return text;
  }

  function applyClipboard(rows, startRow, startCol, text) {
    var parsed = parseClipboard(text);
    if (!parsed.matrix.length) return { rows: rows, count: 0 };
    if (!rows.length) rows.push(blankRow());
    var r = startRow < 0 ? 0 : startRow;
    parsed.matrix.forEach(function (cells) {
      if (r >= rows.length) rows.push(blankRow());
      var row = rows[r];
      var prevInternal = String(row.internal_note || '').trim();
      var pastedInternal = false;
      cells.forEach(function (val, c) {
        var field = parsed.fields ? parsed.fields[c] : COLS[startCol + c];
        if (!field) return;
        if (field === 'internal_note') pastedInternal = true;
        row[field] = cleanPasted(field, val);
        if (field === 'internal_note') delete row.note_auto;
      });
      if (pastedInternal && !String(row.internal_note || '').trim()) dropHiddenNoteIfCleared(row, prevInternal);
      detachCatalogIfRenamed(row);
      if (!row.catalog_key) row.custom = true;
      row.dirty = true;
      r += 1;
    });
    ensureTrailingBlank(rows);
    trimExtraTrailing(rows);
    return { rows: rows, count: parsed.matrix.length };
  }

  function cleanHit(it) {
    return {
      item: it.item,
      unit: it.unit,
      price: it.price,
      tab: it.tab || '',
      note: it.note || '',
      catalog_key: it.catalog_key || '',
      likely_addon: !!(it.likely_addon || looksLikeAddon(it.item, it.note)),
      likely_cabinet: !!(it.likely_cabinet || looksLikeCabinet(it.item, it.unit, it.note))
    };
  }

  function suggestItems(catalog, query, tab, limit) {
    var q = String(query || '').trim().toLowerCase();
    var tabSet = String(tab || '').trim();
    var max = limit || 8;
    if (!q && !tabSet) return [];
    var list = (catalog || []).filter(function (it) {
      if (tabSet && String(it.tab || '') !== tabSet) return false;
      if (!q) return true;
      var hay = (String(it.item || '') + ' ' + String(it.note || '')).toLowerCase();
      return hay.indexOf(q) !== -1;
    });
    return list.slice(0, max).map(cleanHit);
  }

  function applyCatalogHit(row, hit) {
    if (!row || !hit) return row;
    var keepNote = String(row.note || '').trim();
    var prevNote = keepNote;
    var prevInternal = String(row.internal_note || '').trim();
    var prevCatalogNote = String(row.catalog_note || '').trim();
    if (!prevCatalogNote && row.catalog_key) prevCatalogNote = catalogNoteOfKey_(row.catalog_key);
    rememberCatalogSpec_(row, prevCatalogNote);
    rememberCatalogSpec_(row, hit.note);
    row.item = hit.item;
    row.unit = hit.unit || row.unit;
    row.unit_price = hit.price;
    row.tab = hit.tab || row.tab;
    row.catalog_key = hit.catalog_key || '';
    row.catalog_price = hit.price;
    row.catalog_note = hit.note || '';
    if (!keepNote && hit.note) row.note = hit.note;
    // 規格說明要出現在內部備註。只放在 note 時，改數量會送出空白內部備註，後端會當成清空。
    // 重選另一項時，若內部備註仍是上一項的規格說明，改成新的規格說明。自己打過的字不改。
    // 重新載入後 note 常是空白，仍要用上一項的價目表規格判斷，不能把舊規格留在新品名上。
    // 自己打過、而且不是上一項規格的內部備註，換項時不要改掉。
    // 存檔回來後 note 常被填成同一段內部備註，不能只因為兩欄同字就當成規格。
    var showingCatalogSpec = !prevInternal
      || (prevCatalogNote && prevInternal === prevCatalogNote);
    if (showingCatalogSpec) {
      if (hit.note) {
        row.internal_note = hit.note;
        if (!prevNote || prevNote === prevInternal || (prevCatalogNote && prevNote === prevCatalogNote)) row.note = hit.note;
        if (String(row.internal_note || '').trim() !== prevInternal) row.note_auto = 'filled';
        else if (row.note_auto !== 'filled' && row.note_auto !== 'restored') delete row.note_auto;
      } else if (prevCatalogNote && prevInternal === prevCatalogNote) {
        row.internal_note = '';
        if (!prevNote || prevNote === prevCatalogNote || prevNote === prevInternal) row.note = '';
        row.note_auto = 'cleared';
      }
    }
    row.custom = false;
    row.dirty = true;
    if (hit.likely_cabinet || looksLikeCabinet(row.item, row.unit, row.note)) row.is_cabinet = true;
    return row;
  }

  function placeAddonIfNeeded(rows, index) {
    var row = rows[index];
    if (!row || !looksLikeAddon(row.item, row.note)) return { rows: rows, moved: false };
    if (isChild(row)) return { rows: rows, moved: false };
    var cabinets = [];
    rows.forEach(function (r, i) {
      // 自己不能當自己的櫃子（品名／備註同時像櫃子又像加購時會掛到自己底下，永遠存不進去）
      if (!r || i === index || isBlank(r) || isChild(r)) return;
      if (r.is_cabinet || looksLikeCabinet(r.item, r.unit, r.note)) cabinets.push(i);
    });
    if (!cabinets.length) return { rows: rows, moved: false };
    var target = cabinets[0];
    cabinets.forEach(function (i) { if (i < index) target = i; });
    var parent = rows[target];
    var item = rows.splice(index, 1)[0];
    item.parent_row_id = parent.row_id;
    item.parent_line_id = parent.line_id || '';
    item.depth = 1;
    if (!item.catalog_key) item.custom = true;
    var pIndex = 0;
    rows.forEach(function (r, i) { if (r.row_id === parent.row_id) pIndex = i; });
    var insertAt = pIndex + 1;
    while (insertAt < rows.length && isChildOf(rows[insertAt], parent)) insertAt += 1;
    rows.splice(insertAt, 0, item);
    ensureTrailingBlank(rows);
    return { rows: rows, moved: true };
  }

  function totalsFromPretax(pretax, fees) {
    pretax = roundMoney(pretax);
    var tax = roundMoney(pretax * 0.05);
    var withTax = roundMoney(pretax + tax);
    fees = fees || {};
    var deducted = roundMoney(parseNum(fees.measure) + parseNum(fees.startup) + parseNum(fees.planning));
    var payable = roundMoney(Math.max(0, withTax - deducted));
    return {
      pretax: pretax,
      tax: tax,
      tax_rate: 0.05,
      with_tax: withTax,
      deducted: deducted,
      payable: payable
    };
  }

  function recalc(rows, fees) {
    (rows || []).forEach(function (row) {
      if (!row || !String(row.item || '').trim()) {
        if (row) {
          row.amount = 0;
          row.line_subtotal = 0;
        }
        return;
      }
      // 助理只給金額、除不盡時，後端會留下原金額並把單價收成整數。數量和單價都還沒改，畫面就用已存金額。
      row.amount = lineAmount(row);
      if (!isChild(row) && looksLikeCabinet(row.item, row.unit, row.note)) row.is_cabinet = true;
    });
    (rows || []).forEach(function (row) {
      if (!row || isChild(row)) {
        if (row) row.line_subtotal = row.amount || 0;
        return;
      }
      var sum = row.amount || 0;
      rows.forEach(function (ch) {
        if (isChildOf(ch, row)) sum += ch.amount || 0;
      });
      row.line_subtotal = roundMoney(sum);
    });
    var map = {};
    var order = [];
    var zone = 0;
    (rows || []).forEach(function (row) {
      if (!row || !String(row.item || '').trim()) return;
      zone += row.amount || 0;
      var tab = String(row.tab || '其他').trim() || '其他';
      if (!map[tab]) {
        map[tab] = { tab: tab, subtotal: 0, line_count: 0 };
        order.push(tab);
      }
      map[tab].subtotal = roundMoney(map[tab].subtotal + (row.amount || 0));
      map[tab].line_count += 1;
    });
    zone = roundMoney(zone);
    return {
      rows: rows,
      groups: order.map(function (tab) { return map[tab]; }),
      zone_subtotal: zone,
      totals: totalsFromPretax(zone, fees)
    };
  }

  function addAddonRow(rows, index) {
    var parent = rows[index];
    if (!parent || isBlank(parent)) return { rows: rows, index: -1 };
    if (isChild(parent)) {
      var host = null;
      rows.forEach(function (r) {
        if (parent.parent_row_id && r.row_id === parent.parent_row_id) host = r;
        if (parent.parent_line_id && r.line_id === parent.parent_line_id) host = r;
      });
      if (!host) return { rows: rows, index: -1 };
      parent = host;
    }
    if (!(parent.is_cabinet || looksLikeCabinet(parent.item, parent.unit, parent.note))) {
      return { rows: rows, index: -1 };
    }
    parent.is_cabinet = true;
    var neu = blankRow({
      parent_row_id: parent.row_id,
      parent_line_id: parent.line_id || '',
      depth: 1,
      zone_id: parent.zone_id || '',
      tab: parent.tab || '',
      unit: '組',
      custom: true
    });
    var at = rows.indexOf(parent) + 1;
    while (at < rows.length && isChildOf(rows[at], parent)) at += 1;
    rows.splice(at, 0, neu);
    ensureTrailingBlank(rows);
    return { rows: rows, index: at };
  }

  function deleteRow(rows, index) {
    if (index < 0 || index >= rows.length) return { rows: rows, removed: null };
    var row = rows[index];
    if (!row || isBlank(row)) return { rows: rows, removed: null };
    var len = 1;
    if (!isChild(row)) {
      while (index + len < rows.length && isChildOf(rows[index + len], row)) len += 1;
    }
    var items = rows.splice(index, len);
    ensureTrailingBlank(rows);
    trimExtraTrailing(rows);
    return { rows: rows, removed: { index: index, items: items } };
  }

  function undoDelete(rows, removed) {
    if (!removed || !removed.items || !removed.items.length) return rows;
    var at = removed.index;
    if (at < 0) at = 0;
    removed.items.forEach(function (item, i) {
      rows.splice(at + i, 0, item);
    });
    trimExtraTrailing(rows);
    ensureTrailingBlank(rows);
    return rows;
  }

  function insertBelow(rows, index) {
    var row = rows[index];
    if (!row) return { rows: rows, index: -1 };
    var neu = blankRow({ zone_id: row.zone_id || '' });
    var at = index + 1;
    if (isChild(row)) {
      neu.parent_row_id = row.parent_row_id;
      neu.parent_line_id = row.parent_line_id;
      neu.depth = 1;
      neu.zone_id = row.zone_id || '';
      neu.tab = row.tab || '';
      neu.unit = row.unit || '組';
      neu.custom = true;
    } else {
      while (at < rows.length && isChildOf(rows[at], row)) at += 1;
    }
    rows.splice(at, 0, neu);
    ensureTrailingBlank(rows);
    trimExtraTrailing(rows);
    return { rows: rows, index: at };
  }

  function topBlocks(rows) {
    var blocks = [];
    var i = 0;
    while (i < rows.length) {
      if (isBlank(rows[i]) && i === rows.length - 1) break;
      if (isChild(rows[i])) {
        blocks.push({ start: i, len: 1 });
        i += 1;
        continue;
      }
      var len = 1;
      while (i + len < rows.length && isChildOf(rows[i + len], rows[i])) len += 1;
      blocks.push({ start: i, len: len });
      i += len;
    }
    return blocks;
  }

  function snapshotRows(rows) {
    return (rows || []).map(function (r) { return Object.assign({}, r); });
  }

  function blockContaining(rows, index) {
    var row = rows[index];
    if (!row || isBlank(row)) return null;
    if (isChild(row)) {
      return { start: index, len: 1, child: true };
    }
    var len = 1;
    while (index + len < rows.length && isChildOf(rows[index + len], row)) len += 1;
    return { start: index, len: len, child: false };
  }

  function rebuildRows(pieces, trailing) {
    var flat = [];
    pieces.forEach(function (piece) {
      piece.forEach(function (r) { flat.push(r); });
    });
    var out = [];
    flat.forEach(function (r) {
      if (trailing && r === trailing) return;
      out.push(r);
    });
    if (trailing) out.push(trailing);
    ensureTrailingBlank(out);
    trimExtraTrailing(out);
    return out;
  }

  /**
   * 共用搬移核心：把 fromIndex 的整塊（主項＋加購）移到 targetZoneId，
   * 插在 beforeRowId 之前；beforeRowId 空則放在該空間現有項目之後。
   * 回傳 { ok, rows, moved }；失敗不改原陣列內容（會先 snapshot 再寫回）。
   */
  function moveBlockTo(rows, fromIndex, targetZoneId, beforeRowId) {
    var before = snapshotRows(rows);
    var blk = blockContaining(rows, fromIndex);
    if (!blk) return { ok: false, rows: rows, moved: false };
    var trailing = (rows.length && isBlank(rows[rows.length - 1])) ? rows[rows.length - 1] : null;
    var blockRows = rows.slice(blk.start, blk.start + blk.len);
    if (blk.child) {
      // 子項只允許在同一爸底下與手足調序；跨區／換爸拒絕
      var parent = null;
      rows.forEach(function (r) {
        if (parent) return;
        if (blockRows[0].parent_row_id && r.row_id === blockRows[0].parent_row_id) parent = r;
        if (!parent && blockRows[0].parent_line_id && r.line_id === blockRows[0].parent_line_id) parent = r;
      });
      if (!parent) return { ok: false, rows: rows, moved: false };
      if (String(targetZoneId || '') && String(targetZoneId) !== String(parent.zone_id || '')) {
        return { ok: false, rows: rows, moved: false };
      }
      var sibs = [];
      rows.forEach(function (r, i) {
        if (!isChildOf(r, parent)) return;
        sibs.push(i);
      });
      var fromPos = sibs.indexOf(fromIndex);
      if (fromPos < 0) return { ok: false, rows: rows, moved: false };
      var insertAt = rows.length;
      if (beforeRowId) {
        for (var si = 0; si < sibs.length; si++) {
          if (rows[sibs[si]].row_id === beforeRowId) { insertAt = sibs[si]; break; }
        }
      } else {
        insertAt = sibs[sibs.length - 1] + 1;
      }
      if (insertAt > fromIndex && insertAt <= fromIndex + 1) {
        return { ok: true, rows: rows, moved: false };
      }
      var child = rows.splice(fromIndex, 1)[0];
      if (insertAt > fromIndex) insertAt -= 1;
      rows.splice(insertAt, 0, child);
      ensureTrailingBlank(rows);
      trimExtraTrailing(rows);
      return { ok: true, rows: rows, moved: true, before: before };
    }
    // 允許空字串空間（尚未指定／測試列）；跨區時由呼叫端傳入目標 zone_id
    var zid = targetZoneId != null ? String(targetZoneId) : String(blockRows[0].zone_id || '');
    blockRows.forEach(function (r) { r.zone_id = zid; });
    var rest = rows.slice(0, blk.start).concat(rows.slice(blk.start + blk.len));
    var insertAt = rest.length;
    if (trailing && rest[rest.length - 1] === trailing) insertAt = rest.length - 1;
    if (beforeRowId) {
      for (var i = 0; i < rest.length; i++) {
        if (!rest[i] || rest[i].row_id !== beforeRowId) continue;
        // 落點若是加購列：改對齊其所屬主項整塊的開頭，避免拆開對方父子
        if (isChild(rest[i])) {
          var hostParent = null;
          rest.forEach(function (r) {
            if (hostParent) return;
            if (rest[i].parent_row_id && r.row_id === rest[i].parent_row_id) hostParent = r;
            if (!hostParent && rest[i].parent_line_id && r.line_id === rest[i].parent_line_id) hostParent = r;
          });
          if (hostParent) {
            for (var pi = 0; pi < rest.length; pi++) {
              if (rest[pi] === hostParent) { insertAt = pi; break; }
            }
          } else {
            insertAt = i;
          }
        } else {
          insertAt = i;
        }
        break;
      }
    } else {
      // 該空間最後一塊之後
      var lastInZone = -1;
      for (var j = 0; j < rest.length; j++) {
        if (trailing && rest[j] === trailing) continue;
        if (isBlank(rest[j])) continue;
        if (String(rest[j].zone_id || '') === zid) lastInZone = j;
      }
      insertAt = lastInZone >= 0 ? lastInZone + 1 : insertAt;
      // 若最後一列是別區的子項尾巴，已用 lastInZone 涵蓋
      while (insertAt < rest.length && rest[insertAt] && isChild(rest[insertAt]) &&
        String(rest[insertAt].zone_id || '') === zid) {
        insertAt += 1;
      }
    }
    var next = rest.slice(0, insertAt).concat(blockRows).concat(rest.slice(insertAt));
    rows.length = 0;
    next.forEach(function (r) { rows.push(r); });
    ensureTrailingBlank(rows);
    trimExtraTrailing(rows);
    return { ok: true, rows: rows, moved: true, before: before };
  }

  /** 最近一次 moveRow 結果：{ moved, blocked }；rows 仍為原地修改後的陣列（相容舊測試）。 */
  var lastMoveRowResult = { moved: false, blocked: '' };

  /**
   * 上／下只在同空間相鄰塊之間調序；跨空間交界 blocked='zone-boundary'。
   */
  function moveRow(rows, index, dir) {
    lastMoveRowResult = { moved: false, blocked: '' };
    var row = rows[index];
    if (!row || isBlank(row)) return rows;
    if (isChild(row)) {
      var parent = null;
      rows.forEach(function (r) {
        if (parent) return;
        if (row.parent_row_id && r.row_id === row.parent_row_id) parent = r;
        if (!parent && row.parent_line_id && r.line_id === row.parent_line_id) parent = r;
      });
      if (!parent) return rows;
      var sibs = [];
      rows.forEach(function (r, i) {
        if (isChildOf(r, parent)) sibs.push(i);
      });
      var pos = sibs.indexOf(index);
      var target = sibs[pos + dir];
      if (pos < 0 || target == null) return rows;
      var beforeId = dir > 0
        ? (sibs[pos + 2] != null ? rows[sibs[pos + 2]].row_id : '')
        : rows[target].row_id;
      var childMove = moveBlockTo(rows, index, parent.zone_id, beforeId || null);
      lastMoveRowResult = { moved: !!(childMove && childMove.moved), blocked: '' };
      return rows;
    }
    var blocks = topBlocks(rows);
    var bi = -1;
    blocks.forEach(function (blk, i) {
      if (index >= blk.start && index < blk.start + blk.len) bi = i;
    });
    var bj = bi + dir;
    if (bi < 0 || bj < 0 || bj >= blocks.length) return rows;
    var zA = String(rows[blocks[bi].start].zone_id || '');
    var zB = String(rows[blocks[bj].start].zone_id || '');
    if (zA !== zB) {
      lastMoveRowResult = { moved: false, blocked: 'zone-boundary' };
      return rows;
    }
    var beforeId2 = dir < 0
      ? rows[blocks[bj].start].row_id
      : (bj + 1 < blocks.length ? rows[blocks[bj + 1].start].row_id : '');
    var res = moveBlockTo(rows, index, zA, beforeId2 || null);
    lastMoveRowResult = { moved: !!(res && res.moved), blocked: '' };
    return rows;
  }

  function getLastMoveRowResult() {
    return lastMoveRowResult;
  }

  function layoutsFromRows(rows, opts) {
    opts = opts || {};
    var orderByZone = {};
    var zoneIds = opts.zoneIds ? opts.zoneIds.slice() : [];
    (rows || []).forEach(function (row) {
      var id = row && row.line_id ? String(row.line_id) : '';
      if (!id || id.indexOf('local-') === 0) return;
      if (isBlank(row) || !String(row.item || '').trim()) return;
      var zid = layoutZoneOf_(row, opts);
      if (!zid) return;
      if (!orderByZone[zid]) orderByZone[zid] = [];
      orderByZone[zid].push(id);
      if (zoneIds.indexOf(zid) < 0) zoneIds.push(zid);
    });
    (opts.includeZoneIds || []).forEach(function (zid) {
      if (zid && zoneIds.indexOf(zid) < 0) zoneIds.push(zid);
    });
    return zoneIds.filter(Boolean).map(function (zid) {
      return { zone_id: zid, line_ids: (orderByZone[zid] || []).slice() };
    });
  }

  function parentLineId(row, rows) {
    if (row.parent_line_id) return String(row.parent_line_id);
    if (!row.parent_row_id) return '';
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].row_id === row.parent_row_id) return String(rows[i].line_id || '');
    }
    return '';
  }

  // GB-50 試用：單價 0 可以存（待定價）。只有試用連結會打開，現用版照舊要求單價 > 0
  var allowZeroPrice_ = false;
  function setAllowZeroPrice(on) { allowZeroPrice_ = !!on; }

  /** 試用：單價明確是 0（或價目表本來就沒價格）的列算「待定價」，可以存 */
  function isPricePending(row) {
    if (!allowZeroPrice_ || !row) return false;
    var raw = String(row.unit_price == null ? '' : row.unit_price).trim();
    if (parseNum(row.unit_price) !== 0) return false;
    if (raw !== '') return true;
    return !!String(row.catalog_key || '').trim() && !(roundMoney(row.catalog_price) > 0);
  }

  function priceChanged(row) {
    var next = roundMoney(parseNum(row.unit_price));
    // 價目表沒有價格（待定價品項）時，填價不算改價
    if (row.catalog_price != null && row.catalog_price !== '' && roundMoney(row.catalog_price) > 0 && roundMoney(row.catalog_price) !== next) return true;
    if (row.saved_unit_price != null && row.saved_unit_price !== '' && roundMoney(row.saved_unit_price) !== next) {
      // 試用：待定價的列第一次填價不算改價
      if (allowZeroPrice_ && !(roundMoney(row.saved_unit_price) > 0)) return false;
      return true;
    }
    return false;
  }

  function needsReason(row) {
    if (!priceChanged(row)) return false;
    return !String(row.price_override_reason || '').trim();
  }

  function isPersistable(row) {
    if (!row || isBlank(row)) return false;
    if (!String(row.item || '').trim()) return false;
    if (!String(row.unit || '').trim()) return false;
    if (!(parseNum(row.qty) > 0)) return false;
    if (parseNum(row.unit_price) < 0) return false;
    if (!(parseNum(row.unit_price) > 0) && !isPricePending(row)) return false;
    return true;
  }

  /**
   * 畫面上有打字、但還缺欄位所以存不進報價的列（只選了工種／單位的不算）。
   * 回傳每列缺哪些欄位，給狀態列與送出前提醒用。
   */
  function incompleteRows(rows) {
    var out = [];
    (rows || []).forEach(function (row) {
      if (!row || isBlank(row) || isPersistable(row)) return;
      var typed = ['item', 'qty', 'unit_price', 'customer_note', 'internal_note'].some(function (key) {
        return String(row[key] == null ? '' : row[key]).trim() !== '';
      });
      if (!typed) return;
      var missing = [];
      if (!String(row.item || '').trim()) missing.push('品名');
      if (!String(row.unit || '').trim()) missing.push('單位');
      if (!(parseNum(row.qty) > 0)) missing.push('數量');
      if (parseNum(row.unit_price) < 0) missing.push('單價不可為負數');
      else if (!(parseNum(row.unit_price) > 0)) missing.push('單價');
      out.push({ row_id: row.row_id, item: String(row.item || '').trim(), missing: missing });
    });
    return out;
  }

  function incompleteMessage(rows) {
    var list = incompleteRows(rows);
    if (!list.length) return '';
    var first = list[0];
    return '有 ' + list.length + ' 列還沒存進報價：' +
      (first.item ? '「' + first.item + '」' : '其中一列') + '缺' + first.missing.join('、') +
      (list.length > 1 ? '（其餘類似）' : '') + '。補齊後會自動存，不要的請按「刪」。';
  }

  function toPayload(row, rows) {
    var pid = parentLineId(row, rows);
    var custom = !String(row.catalog_key || '').trim();
    var reason = String(row.price_override_reason || '').trim();
    if (!reason && custom) reason = pid ? '特殊五金自填' : '自訂項';
    return {
      custom: custom,
      catalog_key: row.catalog_key || '',
      item: String(row.item || '').trim(),
      customer_note: String(row.customer_note || '').trim(),
      internal_note: String(row.internal_note || '').trim(),
      note: (function () {
        var internal = String(row.internal_note || '').trim();
        if (internal) return internal;
        var spec = String(row.note || '').trim();
        var customer = String(row.customer_note || '').trim();
        if (!spec || spec === customer) return '';
        // 開頁時 note 若只是當時的對客說明，改對客說明後也不要把舊字送回去。
        var baseCustomer = row.base ? String(row.base.customer_note || '').trim() : '';
        if (baseCustomer && spec === baseCustomer) return '';
        return spec;
      })(),
      unit: String(row.unit || '').trim(),
      qty: parseNum(row.qty),
      unit_price: roundMoney(row.unit_price),
      tab: String(row.tab || '').trim() || '自訂',
      parent_line_id: pid,
      price_override_reason: reason
    };
  }

  function autosavePlan(rows, opts) {
    opts = opts || {};
    var ops = [];
    var seen = {};
    var orderByZone = {};
    (rows || []).forEach(function (row) {
      if (row && row.line_id) seen[String(row.line_id)] = true;
      if (!isPersistable(row)) return;
      if (needsReason(row)) {
        ops.push({
          type: 'blocked',
          row_id: row.row_id,
          message: '改了單價，請填原因後會自動存'
        });
        return;
      }
      var zid = String(row.zone_id || opts.defaultZoneId || '').trim();
      if (!row.line_id) {
        var pid = parentLineId(row, rows);
        if ((row.parent_row_id || row.parent_line_id) && !pid) {
          ops.push({ type: 'wait', row_id: row.row_id, message: '等櫃子先存好，再存加購' });
          return;
        }
        var addOp = { type: 'add', row_id: row.row_id, zone_id: zid, payload: toPayload(row, rows) };
        if (row.client_line_key) addOp.client_line_key = String(row.client_line_key);
        ops.push(addOp);
        return;
      }
      if (row.fieldConflicts && row.fieldConflicts.length) return;
      if (row.dirty) {
        ops.push({ type: 'update', row_id: row.row_id, zone_id: zid, payload: toPayload(row, rows) });
      }
    });
    var serverByZone = opts.serverLineIdsByZone || {};
    if ((!serverByZone || !Object.keys(serverByZone).length) && opts.serverLineIds) {
      serverByZone = { '': opts.serverLineIds };
    }
    var localDeletes = [];
    Object.keys(serverByZone).forEach(function (zKey) {
      (serverByZone[zKey] || []).forEach(function (id) {
        if (id && !seen[String(id)]) localDeletes.push(id);
      });
    });
    (rows || []).forEach(function (row) {
      var id = row && row.line_id ? String(row.line_id) : '';
      if (!id || id.indexOf('local-') === 0 || !seen[id]) return;
      var zid = layoutZoneOf_(row, opts);
      if (!orderByZone[zid]) orderByZone[zid] = [];
      orderByZone[zid].push(id);
    });
    localDeletes.forEach(function (id) {
      if (!id || String(id).indexOf('local-') === 0) return;
      ops.push({ type: 'delete', line_id: id });
    });
    var layoutZoneIds = {};
    Object.keys(orderByZone).forEach(function (zid) { layoutZoneIds[zid] = true; });
    Object.keys(serverByZone).forEach(function (zid) { layoutZoneIds[zid] = true; });
    (opts.knownZoneIds || []).forEach(function (zid) {
      if (zid) layoutZoneIds[String(zid)] = true;
    });
    var needLayout = false;
    Object.keys(layoutZoneIds).forEach(function (zid) {
      if (!zid) return;
      var order = orderByZone[zid] || [];
      var serverOrder = (serverByZone[zid] || []).filter(function (id) {
        return id && String(id).indexOf('local-') !== 0;
      });
      if (order.length !== serverOrder.length) {
        needLayout = true;
        return;
      }
      for (var oi = 0; oi < order.length; oi++) {
        if (order[oi] !== serverOrder[oi]) needLayout = true;
      }
    });
    if (needLayout && !blockZonesSplit_(rows)) {
      // 一律帶上所有已知／受影響空間（含被搬空的來源區）
      var layouts = Object.keys(layoutZoneIds).filter(Boolean).map(function (zid) {
        return { zone_id: zid, line_ids: (orderByZone[zid] || []).slice() };
      });
      if (layouts.length) {
        ops.push({ type: 'apply_layouts', layouts: layouts });
      }
    }
    return { ops: ops, localDeletes: localDeletes };
  }

  function toCustomerLines(rows) {
    var tops = [];
    var byRow = {};
    (rows || []).forEach(function (row) {
      if (!row || !String(row.item || '').trim()) return;
      var amount = roundMoney(row.amount != null ? row.amount : parseNum(row.qty) * parseNum(row.unit_price));
      var view = {
        line_id: row.line_id || row.row_id,
        item: row.item,
        unit: row.unit,
        qty: row.qty,
        amount: amount,
        customer_note: row.customer_note || '',
        note: row.customer_note || '',
        tab: row.tab || '',
        is_cabinet: !!row.is_cabinet && !isChild(row),
        line_subtotal: amount,
        addons: []
      };
      if (isChild(row)) {
        var parent = null;
        (rows || []).forEach(function (r) {
          if (row.parent_row_id && r.row_id === row.parent_row_id) parent = r;
          if (!parent && row.parent_line_id && r.line_id === row.parent_line_id) parent = r;
        });
        var host = parent && byRow[parent.row_id];
        if (host) host.addons.push(view);
        else tops.push(view);
      } else {
        tops.push(view);
        byRow[row.row_id] = view;
      }
    });
    tops.forEach(function (top) {
      var extra = 0;
      (top.addons || []).forEach(function (ad) { extra += ad.amount || 0; });
      top.line_subtotal = roundMoney((top.amount || 0) + extra);
    });
    return tops;
  }

  function rowFromLine(ln, depth, parentRow, zoneId) {
    var extra = ln.client_line_key ? { client_line_key: String(ln.client_line_key) } : {};
    var row = blankRow(Object.assign(extra, {
      line_id: ln.line_id || '',
      parent_line_id: ln.parent_line_id || (parentRow && parentRow.line_id) || '',
      parent_row_id: parentRow ? parentRow.row_id : '',
      depth: depth,
      zone_id: zoneId || (parentRow && parentRow.zone_id) || '',
      tab: ln.tab || '',
      item: ln.item || '',
      unit: ln.unit || '',
      qty: ln.qty == null ? '' : ln.qty,
      unit_price: ln.unit_price == null ? '' : ln.unit_price,
      customer_note: ln.customer_note || '',
      internal_note: ln.internal_note || (ln.note && !ln.customer_note ? ln.note : '') || '',
      note: (function () {
        var spec = String(ln.note || '').trim();
        var customer = String(ln.customer_note || '').trim();
        var internal = String(ln.internal_note || '').trim();
        // 後端常把內部備註也放在 note。那不是另一段規格說明；留著的話，清空內部備註時舊字會再送回去。
        if (spec && spec !== customer && spec !== internal) return ln.note;
        return ln.customer_note || '';
      })(),
      price_override_reason: ln.price_override_reason || '',
      catalog_key: ln.catalog_key || '',
      custom: !!ln.custom,
      is_cabinet: !!ln.is_cabinet || (!parentRow && looksLikeCabinet(ln.item, ln.unit, ln.note || ln.internal_note)),
      amount: roundMoney(ln.amount),
      saved_unit_price: ln.unit_price == null || ln.unit_price === '' ? null : ln.unit_price,
      saved_qty: ln.qty == null || ln.qty === '' ? null : ln.qty,
      saved_amount: ln.amount == null || ln.amount === '' ? null : roundMoney(ln.amount),
      catalog_specs: (function () {
        var fromKey = ln.catalog_key ? catalogNoteOfKey_(ln.catalog_key) : '';
        return fromKey ? [fromKey] : [];
      })(),
      origin_type: ln.origin_type === 'change_order' ? 'change_order' : 'contract',
      inspection_key: ln.inspection_key || ln.line_id || '',
      dirty: false
    }, qtyMinFields(ln)));
    rememberBase(row);
    return row;
  }

  /** 後端記在已存列上的標記（重新載入後仍在）：待定價、數量被補到櫃子最低尺數 */
  function qtyMinFields(ln) {
    var out = {};
    if (ln.price_pending != null) out.price_pending = !!ln.price_pending;
    if (ln.qty_min_applied != null) {
      out.qty_min_applied = !!ln.qty_min_applied;
      out.qty_min = ln.qty_min || 1.5;
    }
    return out;
  }

  /** 列上要顯示的「未滿基本尺」提示；數量已經改掉就不顯示 */
  function qtyMinHint(row) {
    if (!row || !row.qty_min_applied) return '';
    var min = parseNum(row.qty_min) || 1.5;
    if (parseNum(row.qty) !== min) return '';
    return '未滿基本尺，以 ' + min + ' 尺計';
  }

  /** 試用：單價 0 的列標「待定價」（含重新載入後的舊列） */
  function pendingLabel(row) {
    if (!allowZeroPrice_ || !row || !String(row.item || '').trim()) return '';
    if (isPricePending(row)) return '待定價';
    if (row.price_pending && parseNum(row.unit_price) === 0 && String(row.unit_price == null ? '' : row.unit_price).trim() !== '') return '待定價';
    return '';
  }

  function rowsFromZone(zone) {
    var zid = zone && zone.zone_id ? String(zone.zone_id) : '';
    var rows = [];
    ((zone && zone.lines) || []).forEach(function (ln) {
      var top = rowFromLine(ln, 0, null, zid);
      rows.push(top);
      (ln.addons || []).forEach(function (ad) {
        rows.push(rowFromLine(ad, 1, top, zid));
      });
    });
    ensureTrailingBlank(rows);
    return rows;
  }

  function flattenZonesToRows(zones, mergeFn) {
    var flat = [];
    (zones || []).forEach(function (zone) {
      var chunk = rowsFromZone(zone);
      while (chunk.length && isBlank(chunk[chunk.length - 1])) chunk.pop();
      if (mergeFn) chunk = mergeFn(zone, chunk);
      flat = flat.concat(chunk);
    });
    ensureTrailingBlank(flat);
    trimExtraTrailing(flat);
    return flat;
  }

  function draftRevisionSame_(opts) {
    if (!opts || opts.draftRevision == null || opts.serverRevision == null) return false;
    if (String(opts.draftRevision) === '' || String(opts.serverRevision) === '') return false;
    return Number(opts.draftRevision) === Number(opts.serverRevision);
  }

  /** 系統自己清空、帶入或補回的規格，不能蓋掉同事剛存的備註。自己後來改過的備註仍算這台的。 */
  function autoClearedNoteYieldsToServer_(local, server, key) {
    if (key !== 'internal_note') return false;
    if (!local || !local.note_auto) return false;
    // 只看內部備註。重新載入後 note 可能只是對客說明，不能當成同事改過的內部備註。
    var serverText = String((server && server.internal_note) || '').trim();
    var localText = String(local.internal_note || '').trim();
    if (serverText === localText) return false;
    var baseText = local.base ? String(local.base.internal_note || '').trim() : '';
    // 同事沒改備註時，系統帶入或清空的字仍要留在這台，存檔才送得出去。
    if (local.base && serverText === baseText) return false;
    return true;
  }

  function keepSystemNoteMark_(kept, local) {
    if (!kept || !local || !local.note_auto) return;
    if (String(kept.internal_note || '').trim() === String(local.internal_note || '').trim()) {
      kept.note_auto = local.note_auto;
    }
  }

  function overlayLocalDiffs_(kept, local, server) {
    var edited = false;
    BASE_FIELDS.forEach(function (k) {
      if (local[k] == null) return;
      if (!fieldChanged(local, server, k)) return;
      if (k === 'zone_id' && !String(local.zone_id || '').trim()) return;
      kept[k] = local[k];
      edited = true;
    });
    return edited;
  }

  function mergeLocal(serverRows, localRows, deletedIds, opts) {
    var deleted = {};
    (deletedIds || []).forEach(function (id) { if (id) deleted[String(id)] = true; });
    var localById = {};
    var unsaved = [];
    (localRows || []).forEach(function (r) {
      if (!r || isBlank(r)) return;
      if (r.line_id && deleted[String(r.line_id)]) return;
      if (r.line_id) localById[String(r.line_id)] = r;
    });
    // 這台以為「還沒存」的列，後端其實已經有了（那次回應沒收到）：靠列編號認回同一列，
    // 不要在畫面上變成兩列、也不要再新增一次。
    var serverByKey = {};
    (serverRows || []).forEach(function (r) {
      if (!r || !r.line_id || !r.client_line_key || deleted[String(r.line_id)]) return;
      serverByKey[String(r.client_line_key)] = r;
    });
    var adoptedByLine = {};
    var adoptedLineByRow = {};
    (localRows || []).forEach(function (r) {
      if (!r || isBlank(r) || r.line_id) return;
      var hit = r.client_line_key ? serverByKey[String(r.client_line_key)] : null;
      var lineId = hit ? String(hit.line_id) : '';
      if (hit && !localById[lineId] && !adoptedByLine[lineId]) {
        adoptedByLine[lineId] = r;
        if (r.row_id) adoptedLineByRow[String(r.row_id)] = lineId;
      } else {
        unsaved.push(r);
      }
    });
    var out = [];
    (serverRows || []).forEach(function (r) {
      if (!r || isBlank(r)) return;
      if (r.line_id && deleted[String(r.line_id)]) return;
      var local = r.line_id ? localById[String(r.line_id)] : null;
      var adopted = r.line_id ? adoptedByLine[String(r.line_id)] : null;
      if (adopted) {
        // 以後端那一列為底。有送出時的比對基準時，只留這台後來真的改過的字；
        // 這台沒改、同事改過的數量與說明留同事的，不要無聲蓋回去。
        var kept = Object.assign({}, r);
        var edited = false;
        if (adopted.base) {
          edited = overlayEditedFields_(kept, adopted, r, adopted.base);
        } else if (draftRevisionSame_(opts)) {
          // 舊草稿沒有比對基準，但版本號沒變：同事還沒再存，這台和後端不同的欄位就是這台改的。
          edited = overlayLocalDiffs_(kept, adopted, r);
        }
        // 沒有比對基準、版本號也對不上時，留後端這一列，避免把同事後來改的數字蓋回去。
        kept.dirty = edited;
        rememberBase(kept);
        if (r) kept.base = rememberBase(Object.assign({}, r));
        keepSystemNoteMark_(kept, adopted);
        finishMergeConflicts_(kept, adopted, r);
        out.push(kept);
      } else if (local && (local.dirty || local.updateUncertain || local.moved ||
          (local.fieldConflicts && local.fieldConflicts.length) ||
          (local.base && String(local.zone_id || '').trim() && fieldChanged(local, local.base, 'zone_id')))) {
        var merged = Object.assign({}, r);
        if (!local.base && !draftRevisionSame_(opts)) {
          // 舊草稿沒記下當時內容，報價又可能已被同事改過。留後端數字，不把整列舊值蓋回去。
          rememberBase(merged);
          finishMergeConflicts_(merged, local, r);
          out.push(merged);
        } else {
          var overlayBase = local.base || r;
          var editedFields = overlayEditedFields_(merged, local, r, overlayBase);
          merged.dirty = editedFields;
          merged.line_id = r.line_id;
          merged.row_id = r.row_id;
          merged.base = rememberBase(Object.assign({}, r));
          keepSystemNoteMark_(merged, local);
          finishMergeConflicts_(merged, local, r);
          out.push(merged);
        }
      } else {
        var fresh = Object.assign({}, r);
        // 後端這次沒帶標記（舊回應）時，沿用這台剛存時得到的「未滿基本尺」標記
        if (local && local.qty_min_applied && fresh.qty_min_applied === undefined) {
          fresh.qty_min_applied = true;
          fresh.qty_min = local.qty_min;
        }
        rememberBase(fresh);
        finishMergeConflicts_(fresh, local, r);
        out.push(fresh);
      }
    });
    // 上次留在這台的未存列，列號是上次編的，會和這次新編的撞號（改到別列、掛到別人底下）：
    // 一律換新列號；爸爸也是未存列就跟著換，爸爸已存就改用 line_id 找，找不到爸爸就當一般列。
    var idMap = {};
    var localLineByRow = {};
    (localRows || []).forEach(function (r) {
      if (r && r.row_id && r.line_id && !deleted[String(r.line_id)]) localLineByRow[String(r.row_id)] = String(r.line_id);
    });
    Object.keys(adoptedLineByRow).forEach(function (rowId) {
      localLineByRow[rowId] = adoptedLineByRow[rowId];
    });
    unsaved.forEach(function (u) {
      if (u.row_id) idMap[String(u.row_id)] = 'r' + (seq++);
    });
    unsaved.forEach(function (u) {
      var copy = Object.assign({}, u);
      var oldRowId = String(u.row_id || '');
      var oldParent = String(copy.parent_row_id || '');
      copy.row_id = idMap[oldRowId] || ('r' + (seq++));
      if (oldParent) {
        if (oldParent !== oldRowId && idMap[oldParent]) {
          copy.parent_row_id = idMap[oldParent];
        } else {
          copy.parent_row_id = '';
          if (!copy.parent_line_id && oldParent !== oldRowId && localLineByRow[oldParent]) {
            copy.parent_line_id = localLineByRow[oldParent];
          }
          if (!copy.parent_line_id) copy.depth = 0;
        }
      }
      if (copy.parent_line_id || copy.parent_row_id) {
        var idx = -1;
        for (var i = 0; i < out.length; i++) {
          if ((copy.parent_line_id && out[i].line_id === copy.parent_line_id) ||
              (copy.parent_row_id && out[i].row_id === copy.parent_row_id)) idx = i;
        }
        if (idx >= 0) out.splice(idx + 1, 0, copy);
        else out.push(copy);
      } else {
        out.push(copy);
      }
    });
    ensureTrailingBlank(out);
    trimExtraTrailing(out);
    return out;
  }

  var api = {
    COLS: COLS,
    roundMoney: roundMoney,
    parseNum: parseNum,
    normalizeNumericText: normalizeNumericText,
    negativePriceMessage: negativePriceMessage,
    lineAmount: lineAmount,
    inspectionHandoff: inspectionHandoff,
    chooseFieldConflict: chooseFieldConflict,
    chooseZoneConflictGroup: chooseZoneConflictGroup,
    fieldConflictLabel: fieldConflictLabel,
    fieldConflictMessage: fieldConflictMessage,
    mergeInspectionHandoff: mergeInspectionHandoff,
    looksLikeCabinet: looksLikeCabinet,
    looksLikeAddon: looksLikeAddon,
    blankRow: blankRow,
    newClientLineKey: newClientLineKey,
    ensureClientLineKeys: ensureClientLineKeys,
    isBlank: isBlank,
    ensureTrailingBlank: ensureTrailingBlank,
    trimExtraTrailing: trimExtraTrailing,
    touchCell: touchCell,
    commitEnter: commitEnter,
    moveCell: moveCell,
    parseClipboard: parseClipboard,
    applyClipboard: applyClipboard,
    suggestItems: suggestItems,
    rememberCatalog: rememberCatalog,
    applyCatalogHit: applyCatalogHit,
    placeAddonIfNeeded: placeAddonIfNeeded,
    totalsFromPretax: totalsFromPretax,
    recalc: recalc,
    addAddonRow: addAddonRow,
    deleteRow: deleteRow,
    undoDelete: undoDelete,
    insertBelow: insertBelow,
    moveRow: moveRow,
    getLastMoveRowResult: getLastMoveRowResult,
    moveBlockTo: moveBlockTo,
    blockContaining: blockContaining,
    snapshotRows: snapshotRows,
    layoutsFromRows: layoutsFromRows,
    autosavePlan: autosavePlan,
    incompleteRows: incompleteRows,
    incompleteMessage: incompleteMessage,
    qtyMinHint: qtyMinHint,
    pendingLabel: pendingLabel,
    isShellRow: isShellRow,
    dropShellRows: dropShellRows,
    setAllowZeroPrice: setAllowZeroPrice,
    isPricePending: isPricePending,
    toCustomerLines: toCustomerLines,
    rowsFromZone: rowsFromZone,
    flattenZonesToRows: flattenZonesToRows,
    mergeLocal: mergeLocal,
    rememberBase: rememberBase,
    toPayload: toPayload,
    isPersistable: isPersistable,
    needsReason: needsReason
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.QuoteEditorGrid = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
