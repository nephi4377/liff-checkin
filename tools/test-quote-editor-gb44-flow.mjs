/**
 * GB-44 行為／端到端：saveGridOp 真的送 apply_layouts、新增列 stamp line_id、
 * 刪空間後 knownZoneIds、新增→搬移→存→重開順序與金額不變。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const grid = require(join(root, 'modules/projects/js/quote-editor-grid.js'));
const mainJs = readFileSync(join(root, 'modules/projects/js/quote-editor-main.js'), 'utf8');
const gridUiSrc = readFileSync(join(root, 'modules/projects/js/quote-editor-grid-ui.js'), 'utf8');
const gridSrc = readFileSync(join(root, 'modules/projects/js/quote-editor-grid.js'), 'utf8');

function filled(extra) {
  return grid.blankRow(Object.assign({
    tab: '木作工程',
    item: '層板',
    unit: '才',
    qty: 2,
    unit_price: 500,
    dirty: false,
    custom: true
  }, extra || {}));
}

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(String(k), String(v)); },
    removeItem: (k) => { map.delete(k); }
  };
}

function loadGridUi(opts = {}) {
  const store = memoryStorage();
  const host = {
    classList: { add() {}, remove() {}, contains() { return false; } },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    contains() { return false; },
    appendChild() {},
    innerHTML: ''
  };
  const sandbox = {
    console,
    // fastTimers：把「幾秒後自動再試」縮成幾十毫秒，測試不用真的等
    setTimeout: opts.fastTimers ? ((fn, ms) => setTimeout(fn, ms >= 1000 ? 20 : ms)) : setTimeout,
    clearTimeout,
    Promise,
    Object,
    Array,
    String,
    Number,
    JSON,
    Math,
    parseInt,
    isFinite,
    localStorage: store,
    matchMedia: () => ({ matches: false }),
    document: {
      activeElement: null,
      createElement: (tag) => {
        const el = {
          tagName: String(tag).toUpperCase(),
          style: {},
          className: '',
          textContent: '',
          children: [],
          setAttribute() {},
          getAttribute() { return null; },
          addEventListener() {},
          appendChild(c) { this.children.push(c); return c; },
          remove() {}
        };
        return el;
      },
      elementFromPoint() { return null; }
    },
    window: null,
    globalThis: null,
    module: { exports: {} },
    exports: {}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(gridSrc, sandbox, { filename: 'quote-editor-grid.js' });
  vm.runInNewContext(gridUiSrc, sandbox, { filename: 'quote-editor-grid-ui.js' });
  return { ui: sandbox.QuoteEditorGridUi, grid: sandbox.QuoteEditorGrid, host, store, sandbox };
}

function makeSaveGridOp() {
  const calls = [];
  let revision = 5;
  const stamped = [];
  const api = {
    quoteEditorAddLine: async (_s, body) => {
      calls.push({ action: 'quote_editor_add_line', body: Object.assign({}, body) });
      revision += 1;
      return {
        success: true,
        line: { line_id: 'L-new-1' },
        staff: { quote: { draft_revision: revision }, editable: true }
      };
    },
    quoteEditorApplyZoneLayouts: async (_s, body) => {
      calls.push({ action: 'quote_editor_apply_zone_layouts', body: Object.assign({}, body) });
      revision += 1;
      return {
        success: true,
        staff: { quote: { draft_revision: revision }, editable: true }
      };
    }
  };

  // 與 main.js 相同閘門＋apply_layouts／add 行為（含 stamp）
  async function saveGridOp(op) {
    if (!op) return {};
    if (
      op.type !== 'delete' &&
      op.type !== 'reorder' &&
      op.type !== 'apply_layouts' &&
      !op.payload
    ) return {};
    if (op.type === 'apply_layouts') {
      const body = {
        project_no: '9901',
        layouts: op.layouts || [],
        draft_revision: revision
      };
      const res = await api.quoteEditorApplyZoneLayouts({}, body);
      if (!res || !res.success) throw new Error('搬移失敗');
      return {};
    }
    if (op.type === 'add') {
      const body = {
        project_no: '9901',
        zone_id: op.zone_id,
        item: op.payload.item,
        draft_revision: revision
      };
      const res = await api.quoteEditorAddLine({}, body);
      const newLineId = res.line && res.line.line_id;
      stamped.push({ rowId: op.row_id, lineId: newLineId, zoneId: op.zone_id });
      return { line_id: newLineId };
    }
    return {};
  }

  // 舊閘門（回歸對照）：會吞掉 apply_layouts
  async function saveGridOpLegacy(op) {
    if (!op) return {};
    if (op.type !== 'delete' && op.type !== 'reorder' && !op.payload) return {};
    if (op.type === 'apply_layouts') {
      await api.quoteEditorApplyZoneLayouts({}, {
        project_no: '9901',
        layouts: op.layouts || [],
        draft_revision: revision
      });
    }
    return {};
  }

  return { saveGridOp, saveGridOpLegacy, calls, stamped, getRevision: () => revision };
}

test('main.js saveGridOp gate includes apply_layouts (source contract)', () => {
  assert.match(
    mainJs,
    /op\.type !== 'delete'[\s\S]*op\.type !== 'reorder'[\s\S]*op\.type !== 'apply_layouts'/
  );
  assert.match(mainJs, /stampSavedLine_/);
  assert.match(mainJs, /quoteEditorApplyZoneLayouts/);
});

test('P1-A: saveGridOp actually calls apply_zone_layouts with layouts + draft_revision', async () => {
  const h = makeSaveGridOp();
  const layouts = [
    { zone_id: 'zA', line_ids: [] },
    { zone_id: 'zB', line_ids: ['L1', 'L2'] }
  ];
  // 舊閘門會靜默跳過
  await h.saveGridOpLegacy({ type: 'apply_layouts', layouts });
  assert.equal(h.calls.length, 0, 'legacy gate must skip apply_layouts');

  const revBefore = h.getRevision();
  await h.saveGridOp({ type: 'apply_layouts', layouts });
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].action, 'quote_editor_apply_zone_layouts');
  assert.equal(JSON.stringify(h.calls[0].body.layouts), JSON.stringify(layouts));
  assert.equal(h.calls[0].body.draft_revision, revBefore);
  assert.equal(h.calls[0].body.project_no, '9901');
});

test('P1-A: real saveGridOp from main.js reaches quoteEditorApplyZoneLayouts', async () => {
  const start = mainJs.indexOf('async function saveGridOp(op)');
  const end = mainJs.indexOf('\n  function gridContext()', start);
  assert.ok(start > 0 && end > start);
  const fnSrc = mainJs.slice(start, end);
  assert.match(fnSrc, /op\.type !== 'apply_layouts'/);

  const calls = [];
  let revision = 11;
  const sandbox = {
    console,
    session: {},
    projectNo: '9901',
    staffView: { quote: { draft_revision: revision }, editable: true },
    AccountingApi: {
      quoteEditorApplyZoneLayouts: async (_s, body) => {
        calls.push({ action: 'quote_editor_apply_zone_layouts', body: Object.assign({}, body) });
        revision += 1;
        sandbox.staffView = { quote: { draft_revision: revision }, editable: true };
        return { success: true, staff: sandbox.staffView };
      },
      quoteEditorAddLine: async () => ({ success: false }),
      quoteEditorUpdateLine: async () => ({ success: false }),
      quoteEditorDeleteLine: async () => ({ success: false }),
      quoteEditorReorderLines: async () => ({ success: false })
    },
    withDraftRevision_(payload) {
      payload = payload || {};
      payload.draft_revision = sandbox.staffView.quote.draft_revision;
      return payload;
    },
    writeCall_(fn) { return fn(); },
    handleConflict_() { return false; },
    applyStaff(res) {
      if (res && res.staff) sandbox.staffView = res.staff;
    },
    stampSavedLine_() {},
    window: {},
    Object, Array, String, Number, JSON, Promise, isFinite, parseInt
  };
  vm.runInNewContext(fnSrc + '\nthis.__saveGridOp = saveGridOp;', sandbox);
  const layouts = [
    { zone_id: 'zA', line_ids: [] },
    { zone_id: 'zB', line_ids: ['a', 'b'] }
  ];
  await sandbox.__saveGridOp({ type: 'apply_layouts', layouts });
  assert.equal(calls.length, 1, 'real saveGridOp must call API');
  assert.equal(calls[0].action, 'quote_editor_apply_zone_layouts');
  assert.equal(calls[0].body.draft_revision, 11);
  assert.equal(JSON.stringify(calls[0].body.layouts), JSON.stringify(layouts));
  assert.equal(calls[0].body.project_no, '9901');
});

test('P1-A: flush after moveBlockTo invokes saveOp(apply_layouts) with full zone layouts', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const cab = filled({
    line_id: 'cab1', item: '開門高衣櫃', unit: '尺', qty: 1.5, unit_price: 6100,
    zone_id: 'zA', is_cabinet: true, dirty: false, custom: true
  });
  const ad = filled({
    line_id: 'ad1', item: '抽屜', unit: '組', qty: 1, unit_price: 1200,
    zone_id: 'zA', parent_row_id: cab.row_id, parent_line_id: 'cab1', depth: 1,
    dirty: false, custom: true
  });
  const paint = filled({
    line_id: 'p1', item: '油漆', unit: '坪', qty: 2, unit_price: 1650,
    zone_id: 'zB', dirty: false, custom: true
  });
  const zones = [
    { zone_id: 'zA', name: '客廳', lines: [{ line_id: 'cab1', addons: [{ line_id: 'ad1' }] }] },
    { zone_id: 'zB', name: '廚房', lines: [{ line_id: 'p1', addons: [] }] }
  ];
  const calls = [];
  let rev = 7;
  ui.mountUnified(host, zones, {
    projectNo: '9901',
    version: 1,
    localOnly: false,
    editable: true,
    getZones: () => zones,
    getFees: () => ({ measure: 1000, startup: 2000, planning: 500 }),
    saveOp: async (op) => {
      calls.push(JSON.parse(JSON.stringify(op)));
      if (op.type === 'apply_layouts') {
        rev += 1;
      }
      return {};
    },
    onStatus() {},
    onTotals() {}
  }, g.ensureTrailingBlank([cab, ad, paint]));

  const st = ui.getUnifiedState();
  assert.ok(st);
  const before = g.recalc(st.rows, { measure: 1000, startup: 2000, planning: 500 });
  g.moveBlockTo(st.rows, 0, 'zB', null);
  await ui.flushNow();

  const lay = calls.filter((c) => c.type === 'apply_layouts');
  assert.equal(lay.length, 1, 'must call apply_layouts once');
  const byZ = Object.fromEntries((lay[0].layouts || []).map((l) => [String(l.zone_id), Array.from(l.line_ids || []).map(String)]));
  assert.equal((byZ.zA || []).join(','), '');
  assert.equal((byZ.zB || []).join(','), 'p1,cab1,ad1');
  const after = g.recalc(st.rows, { measure: 1000, startup: 2000, planning: 500 });
  assert.equal(after.totals.payable, before.totals.payable);
});

test('P1-B: stampSavedLine after remount prevents delete+re-add of new cabinet', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [
    { zone_id: 'zA', name: '客廳', lines: [] }
  ];
  const calls = [];
  let serverLines = [];
  let remountCount = 0;

  function remountPreserve() {
    remountCount += 1;
    const preserve = ui.peekUnifiedRows();
    const zCopy = [{
      zone_id: 'zA',
      name: '客廳',
      lines: serverLines.map((ln) => Object.assign({}, ln, { addons: (ln.addons || []).map((a) => Object.assign({}, a)) }))
    }];
    ui.mountUnified(host, zCopy, ctx, preserve);
  }

  const ctx = {
    projectNo: '9901',
    version: 1,
    localOnly: false,
    editable: true,
    getZones: () => [{ zone_id: 'zA', name: '客廳', lines: serverLines }],
    getFees: () => ({}),
    saveOp: async (op) => {
      calls.push(JSON.parse(JSON.stringify(op)));
      if (op.type === 'add') {
        const id = 'L-' + (serverLines.length + 1);
        serverLines.push({
          line_id: id,
          item: op.payload.item,
          unit: op.payload.unit,
          qty: op.payload.qty,
          unit_price: op.payload.unit_price,
          addons: []
        });
        // 模擬 main：先重畫再 stamp
        remountPreserve();
        ui.stampSavedLine(op.row_id, id, op.zone_id);
        return { line_id: id };
      }
      if (op.type === 'delete') {
        serverLines = serverLines.filter((ln) => ln.line_id !== op.line_id);
        return { line_id: op.line_id };
      }
      if (op.type === 'apply_layouts') {
        return {};
      }
      return {};
    },
    onStatus() {},
    onTotals() {}
  };

  ui.mountUnified(host, zones, ctx, null);
  let st = ui.getUnifiedState();
  const neu = g.blankRow({
    zone_id: 'zA', item: '開門高衣櫃', unit: '尺', qty: 1.5, unit_price: 6100,
    dirty: true, custom: true, is_cabinet: true, tab: '木作工程'
  });
  st.rows.unshift(neu);
  g.ensureTrailingBlank(st.rows);
  const addon = g.blankRow({
    zone_id: 'zA', item: '抽屜', unit: '組', qty: 1, unit_price: 1200,
    dirty: true, custom: true, parent_row_id: neu.row_id, depth: 1, tab: '木作工程'
  });
  st.rows.splice(1, 0, addon);

  await ui.flushNow();
  st = ui.getUnifiedState();
  const cab = st.rows.find((r) => r.item === '開門高衣櫃');
  assert.ok(cab && cab.line_id, 'cabinet must keep line_id after remount+stamp');
  assert.equal(remountCount >= 1, true);

  // 再改數量觸發 update／layout，不可出現 delete 原 line_id
  calls.length = 0;
  cab.qty = 2;
  cab.dirty = true;
  await ui.flushNow();
  const deletes = calls.filter((c) => c.type === 'delete');
  const adds = calls.filter((c) => c.type === 'add');
  assert.equal(deletes.length, 0, 'must not delete the just-saved cabinet');
  assert.equal(adds.filter((a) => a.payload && a.payload.item === '開門高衣櫃').length, 0);
});

test('P2: knownZoneIds ignores blank-row leftover after zone delete', () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [
    { zone_id: 'zKeep', name: '客廳', lines: [{ line_id: 'L1', addons: [] }] }
  ];
  const row = filled({ line_id: 'L1', zone_id: 'zKeep', dirty: false });
  const blankGhost = g.blankRow({ zone_id: 'zDeleted' });
  ui.mountUnified(host, zones, {
    projectNo: '9901',
    version: 1,
    getZones: () => zones,
    getFees: () => ({}),
    localOnly: true,
    onStatus() {},
    onTotals() {}
  }, g.ensureTrailingBlank([row, blankGhost]));

  const st = ui.getUnifiedState();
  // 模擬刪空間後重畫：只剩 zKeep
  ui.mountUnified(host, zones, {
    projectNo: '9901',
    version: 1,
    getZones: () => zones,
    getFees: () => ({}),
    localOnly: true,
    onStatus() {},
    onTotals() {}
  }, ui.peekUnifiedRows());

  const st2 = ui.getUnifiedState();
  // vm realm 陣列不能直接 deepEqual 主 realm 字面值
  const ids = Array.from(ui.knownZoneIdsOf(st2) || []).map(String);
  assert.equal(ids.join(','), 'zKeep');
  assert.equal(ids.includes('zDeleted'), false);
  const plan = g.autosavePlan(st2.rows, {
    serverLineIdsByZone: st2.serverIdsByZone,
    knownZoneIds: ids
  });
  const lay = plan.ops.filter((o) => o.type === 'apply_layouts')[0];
  if (lay) {
    assert.equal(lay.layouts.some((l) => String(l.zone_id) === 'zDeleted'), false);
  }
});

test('E2E: add → move → flush → remount keeps order and payable', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const fees = { measure: 1000, startup: 2000, planning: 500 };
  let zones = [
    { zone_id: 'zA', name: '客廳', lines: [] },
    { zone_id: 'zB', name: '廚房', lines: [] }
  ];
  const db = { zA: [], zB: [] };
  let rev = 1;
  let lineSeq = 0;

  function staffZones() {
    return [
      {
        zone_id: 'zA',
        name: '客廳',
        lines: db.zA.map((ln) => ({
          line_id: ln.line_id,
          item: ln.item,
          unit: ln.unit,
          qty: ln.qty,
          unit_price: ln.unit_price,
          amount: ln.qty * ln.unit_price,
          tab: ln.tab || '木作工程',
          parent_line_id: ln.parent_line_id || '',
          addons: []
        }))
      },
      {
        zone_id: 'zB',
        name: '廚房',
        lines: db.zB.map((ln) => ({
          line_id: ln.line_id,
          item: ln.item,
          unit: ln.unit,
          qty: ln.qty,
          unit_price: ln.unit_price,
          amount: ln.qty * ln.unit_price,
          tab: ln.tab || '油漆工程',
          parent_line_id: ln.parent_line_id || '',
          addons: []
        }))
      }
    ];
  }

  function nestAddons(flat) {
    const tops = [];
    const byId = {};
    flat.forEach((ln) => {
      const view = Object.assign({}, ln, { addons: [] });
      byId[ln.line_id] = view;
      if (ln.parent_line_id && byId[ln.parent_line_id]) {
        byId[ln.parent_line_id].addons.push(view);
      } else if (!ln.parent_line_id) {
        tops.push(view);
      }
    });
    return tops;
  }

  const ctx = {
    projectNo: '9901',
    version: 1,
    localOnly: false,
    editable: true,
    getZones: () => {
      const raw = staffZones();
      return [
        { zone_id: 'zA', name: '客廳', lines: nestAddons(db.zA) },
        { zone_id: 'zB', name: '廚房', lines: nestAddons(db.zB) }
      ];
    },
    getFees: () => fees,
    saveOp: async (op) => {
      if (op.type === 'add') {
        lineSeq += 1;
        const id = 'E' + lineSeq;
        const row = {
          line_id: id,
          item: op.payload.item,
          unit: op.payload.unit,
          qty: Number(op.payload.qty),
          unit_price: Number(op.payload.unit_price),
          tab: op.payload.tab,
          parent_line_id: op.payload.parent_line_id || '',
          zone_id: op.zone_id
        };
        db[op.zone_id].push(row);
        rev += 1;
        // 重畫＋stamp（對齊 main）
        const preserve = ui.peekUnifiedRows();
        zones = ctx.getZones();
        ui.mountUnified(host, zones, ctx, preserve);
        ui.stampSavedLine(op.row_id, id, op.zone_id);
        return { line_id: id };
      }
      if (op.type === 'apply_layouts') {
        const next = { zA: [], zB: [] };
        const pool = {};
        db.zA.concat(db.zB).forEach((ln) => { pool[ln.line_id] = ln; });
        (op.layouts || []).forEach((lay) => {
          next[lay.zone_id] = (lay.line_ids || []).map((id) => {
            const ln = pool[id];
            return Object.assign({}, ln, { zone_id: lay.zone_id });
          });
        });
        db.zA = next.zA || [];
        db.zB = next.zB || [];
        rev += 1;
        const preserve = ui.peekUnifiedRows();
        zones = ctx.getZones();
        ui.mountUnified(host, zones, ctx, preserve);
        return {};
      }
      if (op.type === 'update') {
        db.zA.concat(db.zB).forEach((ln) => {
          if (ln.line_id === op.line_id) {
            ln.qty = Number(op.payload.qty);
            ln.item = op.payload.item;
            ln.unit = op.payload.unit;
            ln.unit_price = Number(op.payload.unit_price);
          }
        });
        return { line_id: op.line_id };
      }
      return {};
    },
    onStatus() {},
    onTotals() {}
  };

  ui.mountUnified(host, zones, ctx, null);
  let st = ui.getUnifiedState();
  const cab = g.blankRow({
    zone_id: 'zA', item: '開門高衣櫃', unit: '尺', qty: 1.5, unit_price: 6100,
    dirty: true, custom: true, is_cabinet: true, tab: '木作工程'
  });
  const paint = g.blankRow({
    zone_id: 'zB', item: '油漆', unit: '坪', qty: 2, unit_price: 1650,
    dirty: true, custom: true, tab: '油漆工程'
  });
  st.rows.length = 0;
  st.rows.push(cab, paint);
  g.ensureTrailingBlank(st.rows);

  await ui.flushNow();
  st = ui.getUnifiedState();
  assert.ok(st.rows.some((r) => r.line_id && r.item === '開門高衣櫃'));
  assert.ok(st.rows.some((r) => r.line_id && r.item === '油漆'));

  const pretax0 = g.recalc(st.rows, fees).totals.payable;
  const cabIdx = st.rows.findIndex((r) => r.item === '開門高衣櫃');
  g.moveBlockTo(st.rows, cabIdx, 'zB', null);
  await ui.flushNow();

  // 重開：不保留本地列，只吃伺服器
  assert.equal(db.zA.length, 0, 'source zone emptied on server');
  assert.equal(db.zB.length, 2, 'both lines landed in target zone');
  zones = ctx.getZones();
  ui.mountUnified(host, zones, ctx, null);
  st = ui.getUnifiedState();
  const ids = st.rows.filter((r) => !g.isBlank(r)).map((r) => String(r.item));
  assert.equal(ids.join(','), '油漆,開門高衣櫃');
  assert.equal(String(st.rows.filter((r) => r.item === '開門高衣櫃')[0].zone_id), 'zB');
  const pretax1 = g.recalc(st.rows, fees).totals.payable;
  assert.equal(pretax1, pretax0);
});

// ---- GB-48 線上報價頁體檢小修：邊打邊存不丟字、狀態不騙人、送出前擋未存 ----

function mountOne(ui, g, host, saveOp, statuses) {
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [{ line_id: 'L1', addons: [] }] }];
  const row = g.blankRow({
    line_id: 'L1', zone_id: 'zA', tab: '木作工程', item: '平釘天花板', unit: '坪',
    qty: 3, unit_price: 3200, dirty: false, custom: true
  });
  const ctx = {
    projectNo: '9901',
    version: 1,
    localOnly: false,
    editable: true,
    getZones: () => zones,
    getFees: () => ({}),
    saveOp,
    onStatus: (msg, kind) => { if (statuses) statuses.push({ msg, kind }); },
    onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank([row]));
  return { zones, ctx, st: ui.getUnifiedState() };
}

test('GB-48 autosave reply updates the same sheet instead of rebuilding it', () => {
  const { ui, grid: g, host } = loadGridUi();
  const { ctx, st } = mountOne(ui, g, host, async () => ({}));
  const rowsRef = st.rows;
  st.undoStack.push({ label: 'x', rows: [] });
  const next = [{ zone_id: 'zA', name: '客廳', lines: [{ line_id: 'L1', addons: [] }, { line_id: 'L2', addons: [] }] }];
  assert.equal(ui.syncUnifiedFromServer(next, ctx), true);
  const st2 = ui.getUnifiedState();
  assert.equal(st2, st, 'same state object: the sheet was not remounted');
  assert.equal(st2.rows, rowsRef, 'rows on screen are kept');
  assert.equal(Array.from(st2.serverIdsByZone.zA).join(','), 'L1,L2');
  assert.equal(st2.undoStack.length, 1);

  // 選字（注音組字）途中不重畫，等選完字再補
  host.innerHTML = 'MARK';
  st.composing = true;
  assert.equal(ui.syncUnifiedFromServer(next, ctx), true);
  assert.equal(host.innerHTML, 'MARK');
  assert.equal(st.renderAfterCompose, true);

  assert.match(mainJs, /syncUnifiedFromServer\(displayZones, gridContext\(\)\)/);
});

test('GB-48 a row edited while its save is in flight is saved again with the latest text', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const sent = [];
  const { st } = mountOne(ui, g, host, async (op) => {
    sent.push(JSON.parse(JSON.stringify(op)));
    if (op.type === 'update' && sent.filter((o) => o.type === 'update').length === 1) {
      // 後端還沒回來，使用者又多打了幾個字
      const live = ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
      live.customer_note = '含角料與矽酸鈣板';
      live.dirty = true;
    }
    return { line_id: op.line_id };
  });
  const row = st.rows.find((r) => r.line_id === 'L1');
  row.customer_note = '含角料';
  row.dirty = true;
  await ui.flushNow();
  const updates = sent.filter((o) => o.type === 'update');
  assert.equal(updates.length, 2, 'the newer text must be sent in a second save');
  assert.equal(updates[0].payload.customer_note, '含角料');
  assert.equal(updates[1].payload.customer_note, '含角料與矽酸鈣板');
  assert.equal(ui.getUnifiedState().rows.find((r) => r.line_id === 'L1').dirty, false);
});

test('GB-56 a later row edited while an earlier row is saving is sent with the new quantity', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [
      { line_id: 'L1', item: '天花板', unit: '坪', qty: 3, unit_price: 3200, tab: '木作工程', addons: [] },
      { line_id: 'L2', item: '層板', unit: '才', qty: 2, unit_price: 500, tab: '木作工程', addons: [] }
    ]
  }];
  const rows = g.rowsFromZone(zones[0]);
  const sent = [];
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async (op) => {
      sent.push(JSON.parse(JSON.stringify(op)));
      if (op.line_id === 'L1') {
        const later = ui.getUnifiedState().rows.find((r) => r.line_id === 'L2');
        later.qty = 7;
        later.dirty = true;
      }
      return { line_id: op.line_id };
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, rows);
  const st = ui.getUnifiedState();
  st.rows.find((r) => r.line_id === 'L1').dirty = true;
  st.rows.find((r) => r.line_id === 'L1').customer_note = '先存這列';
  st.rows.find((r) => r.line_id === 'L2').dirty = true;
  await ui.flushNow();
  const second = sent.filter((op) => op.line_id === 'L2');
  assert.equal(second.length >= 1, true);
  assert.equal(Number(second[0].payload.qty), 7);
  assert.equal(st.rows.find((r) => r.line_id === 'L2').dirty, false);
});

test('GB-56 a half-typed price on a queued row is not saved before the reason is filled', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [
      { line_id: 'L1', item: '天花板', unit: '坪', qty: 3, unit_price: 3200, tab: '木作工程', addons: [] },
      { line_id: 'L2', item: '層板', unit: '才', qty: 2, unit_price: 500, tab: '木作工程', custom: true, addons: [] }
    ]
  }];
  const rows = g.rowsFromZone(zones[0]);
  const sent = [];
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async (op) => {
      sent.push(JSON.parse(JSON.stringify(op)));
      if (op.line_id === 'L1') {
        const later = ui.getUnifiedState().rows.find((r) => r.line_id === 'L2');
        later.unit_price = 12;
        later.dirty = true;
      }
      return { line_id: op.line_id };
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, rows);
  const st = ui.getUnifiedState();
  st.rows.find((r) => r.line_id === 'L1').dirty = true;
  st.rows.find((r) => r.line_id === 'L1').customer_note = '先存這列';
  st.rows.find((r) => r.line_id === 'L2').dirty = true;
  await ui.flushNow();
  const second = sent.filter((op) => op.line_id === 'L2');
  assert.equal(second.some((op) => Number(op.payload.unit_price) === 12), false);
  assert.equal(st.rows.find((r) => r.line_id === 'L2').dirty, true);
});

test('GB-56 a later quantity survives when the add is resent and fails again', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [] }];
  const row = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '層板', unit: '才', qty: 8, unit_price: 500,
    dirty: true, custom: true, client_line_key: 'ck_retry_row_01'
  });
  let calls = 0;
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async () => {
      calls += 1;
      if (calls === 1) {
        const live = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_retry_row_01');
        live.qty = 9;
        live.dirty = true;
      }
      throw new Error('回應沒收到');
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank([row]));
  await ui.flushNow();
  const live = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_retry_row_01');
  assert.equal(Number(live.qty), 9);
  assert.equal(Number(live.base.qty), 8);
  const snap = ui.localDraftSnapshot(ctx);
  const saved = ((snap.zones.zA && snap.zones.zA.rows) || []).find((r) => r.client_line_key === 'ck_retry_row_01');
  assert.equal(Number(saved.base.qty), 8);
});

test('GB-56 a rejected add does not keep the rejected quantity as the reload base', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [] }];
  const row = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '層板', unit: '才', qty: 8, unit_price: 500,
    dirty: true, custom: true, client_line_key: 'ck_reject_row_01'
  });
  let calls = 0;
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async () => {
      calls += 1;
      if (calls === 1) {
        const err = new Error('資料已被更新，請重載');
        err.conflict = true;
        throw err;
      }
      const live = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_reject_row_01');
      live.qty = 9;
      live.dirty = true;
      throw new Error('回應沒收到');
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank([row]));
  await ui.flushNow();
  const afterReject = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_reject_row_01');
  assert.equal(afterReject.base, undefined);
  afterReject.qty = 9;
  afterReject.dirty = true;
  await ui.flushNow();
  const live = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_reject_row_01');
  assert.equal(Number(live.qty), 9);
  assert.equal(Number(live.base.qty), 9);
});

test('GB-56 a conflict after a lost add reply keeps the first sent base', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [] }];
  const row = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '層板', unit: '才', qty: 1, unit_price: 500,
    dirty: true, custom: true, client_line_key: 'ck_uncertain_row_01'
  });
  let calls = 0;
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async () => {
      calls += 1;
      if (calls === 1) throw new Error('回應沒收到');
      const err = new Error('資料已被更新，請重載');
      err.conflict = true;
      throw err;
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank([row]));
  await ui.flushNow();
  await ui.flushNow();
  const live = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_uncertain_row_01');
  assert.equal(Number(live.base.qty), 1);
  assert.equal(live.addUncertain, true);
});

test('GB-56 two lost update replies still keep the price typed back after reload', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '層板', unit: '才', qty: 1, unit_price: 100, amount: 100,
      tab: '木作工程', customer_note: '', internal_note: '', addons: []
    }]
  }];
  const rows = g.rowsFromZone(zones[0]);
  let calls = 0;
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async () => {
      calls += 1;
      if (calls === 1) throw new Error('回應沒收到');
      if (calls === 2) throw new Error('回應沒收到');
      const err = new Error('資料已被更新，請重載');
      err.conflict = true;
      throw err;
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, rows);
  const live = () => ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  live().customer_note = '先改說明';
  live().dirty = true;
  await ui.flushNow();
  live().unit_price = 900;
  live().price_override_reason = '客人改價';
  live().dirty = true;
  await ui.flushNow();
  assert.equal(live().updateUncertain, true);
  assert.equal(Number(live().sentSnap.unit_price), 900);
  live().unit_price = 100;
  live().dirty = true;
  await ui.flushNow();
  assert.equal(Number(live().sentSnap.unit_price), 900);
  const serverRows = g.rowsFromZone({
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '層板', unit: '才', qty: 1, unit_price: 900, amount: 900,
      tab: '木作工程', customer_note: '先改說明', internal_note: '', addons: []
    }]
  });
  const merged = g.mergeLocal(serverRows, [live()], []);
  assert.equal(Number(merged.find((r) => r.line_id === 'L1').unit_price), 100);
});

test('GB-56 a reverted price whose save reply is also lost stays after reload', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '層板', unit: '才', qty: 1, unit_price: 100, amount: 100,
      tab: '木作工程', customer_note: '', internal_note: '', addons: []
    }]
  }];
  const rows = g.rowsFromZone(zones[0]);
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async () => { throw new Error('回應沒收到'); },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, rows);
  const live = () => ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  live().unit_price = 900;
  live().price_override_reason = '客人改價';
  live().dirty = true;
  await ui.flushNow();
  live().unit_price = 100;
  live().dirty = true;
  await ui.flushNow();
  assert.equal(live().updateUncertain, true);
  assert.equal((live().sentSnaps || []).some((snap) => Number(snap.unit_price) === 900), true);
  const serverRows = g.rowsFromZone({
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '層板', unit: '才', qty: 1, unit_price: 900, amount: 900,
      tab: '木作工程', customer_note: '', internal_note: '', price_override_reason: '客人改價', addons: []
    }]
  });
  const merged = g.mergeLocal(serverRows, [live()], []);
  assert.equal(Number(merged.find((r) => r.line_id === 'L1').unit_price), 100);
});

test('GB-56 after a successful save, reload keeps a colleague quantity', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [] }];
  const row = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '新列', unit: '才', qty: 8, unit_price: 50,
    dirty: true, custom: true, client_line_key: 'ck_saved_then_colleague'
  });
  let calls = 0;
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async () => {
      calls += 1;
      if (calls === 1) throw new Error('回應沒收到');
      if (calls === 2) return { line_id: 'Lnew' };
      throw new Error('回應沒收到');
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank([row]));
  const live = () => ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_saved_then_colleague');
  await ui.flushNow();
  live().qty = 9;
  live().dirty = true;
  await ui.flushNow();
  assert.equal(live().line_id, 'Lnew');
  assert.equal(live().sentSnaps, undefined);
  live().customer_note = '註';
  live().dirty = true;
  await ui.flushNow();
  assert.equal(live().updateUncertain, true);
  const serverRows = g.rowsFromZone({
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'Lnew', client_line_key: 'ck_saved_then_colleague', item: '新列', unit: '才',
      qty: 4, unit_price: 50, amount: 200, tab: '木作工程', customer_note: '', internal_note: '', addons: []
    }]
  });
  const merged = g.mergeLocal(serverRows, [live()], []);
  const kept = merged.find((r) => r.line_id === 'Lnew');
  assert.equal(Number(kept.qty), 4);
  assert.equal(kept.customer_note, '註');
});

test('GB-56 a price saved while typing a note does not overwrite a later colleague price', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '甲', unit: '才', qty: 1, unit_price: 100, amount: 100,
      tab: '木作工程', customer_note: '', internal_note: '', addons: []
    }]
  }];
  const rows = g.rowsFromZone(zones[0]);
  let calls = 0;
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async () => {
      calls += 1;
      if (calls === 1) throw new Error('回應沒收到');
      if (calls === 2) {
        const liveRow = ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
        liveRow.customer_note = '註';
        liveRow.dirty = true;
        return { line_id: 'L1' };
      }
      const err = new Error('資料已被更新，請重載');
      err.conflict = true;
      throw err;
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, rows);
  const live = () => ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  live().unit_price = 900;
  live().price_override_reason = '議價';
  live().dirty = true;
  await ui.flushNow();
  live().unit_price = 800;
  live().dirty = true;
  await ui.flushNow();
  assert.equal(live().sentSnaps, undefined);
  const serverRows = g.rowsFromZone({
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '甲', unit: '才', qty: 1, unit_price: 500, amount: 500,
      tab: '木作工程', customer_note: '', internal_note: '', price_override_reason: '同事', addons: []
    }]
  });
  const merged = g.mergeLocal(serverRows, [live()], []);
  assert.equal(Number(merged.find((r) => r.line_id === 'L1').unit_price), 500);
});

test('GB-56 a new row reverted after a lost reply stays reverted after reload', () => {
  const key = 'ck_new_revert_01';
  const local = grid.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '甲', unit: '才', qty: 1, unit_price: 100,
    dirty: true, custom: true, client_line_key: key, addUncertain: true
  });
  grid.rememberBase(Object.assign({}, local, { qty: 1 }));
  local.base = Object.assign({}, local.base);
  local.sentSnaps = [
    { qty: 1, unit_price: 100, customer_note: '', internal_note: '', item: '甲', unit: '才', tab: '木作工程', zone_id: 'zA', price_override_reason: '' },
    { qty: 2, unit_price: 100, customer_note: '', internal_note: '', item: '甲', unit: '才', tab: '木作工程', zone_id: 'zA', price_override_reason: '' }
  ];
  const serverRows = grid.rowsFromZone({
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'Lnew', client_line_key: key, item: '甲', unit: '才', qty: 2, unit_price: 100, amount: 200,
      tab: '木作工程', customer_note: '', internal_note: '', addons: []
    }]
  });
  const merged = grid.mergeLocal(serverRows, [local], []);
  const kept = merged.find((r) => r.line_id === 'Lnew');
  assert.equal(Number(kept.qty), 1);
  assert.equal(kept.dirty, true);
});

test('GB-56 a rejected new-row edit does not overwrite a colleague after reload', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [] }];
  const row = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '甲', unit: '才', qty: 1, unit_price: 100,
    dirty: true, custom: true, client_line_key: 'ck_add_conflict_revert'
  });
  let calls = 0;
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async () => {
      calls += 1;
      if (calls === 1) throw new Error('回應沒收到');
      const err = new Error('資料已被更新，請重載');
      err.conflict = true;
      throw err;
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank([row]));
  const live = () => ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_add_conflict_revert');
  await ui.flushNow();
  live().qty = 2;
  live().dirty = true;
  await ui.flushNow();
  live().qty = 1;
  live().dirty = true;
  assert.equal((live().sentSnaps || []).some((snap) => Number(snap.qty) === 2), false);
  const serverRows = g.rowsFromZone({
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'Lnew', client_line_key: 'ck_add_conflict_revert', item: '甲', unit: '才',
      qty: 5, unit_price: 100, amount: 500, tab: '木作工程', customer_note: '', internal_note: '', addons: []
    }]
  });
  const merged = g.mergeLocal(serverRows, [live()], []);
  assert.equal(Number(merged.find((r) => r.line_id === 'Lnew').qty), 5);
});

test('GB-56 duplicate reply keeps the later local quantity after reload', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [] }];
  const row = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '層板', unit: '才', qty: 5, unit_price: 500,
    dirty: true, custom: true, client_line_key: 'ck_dup_row_01'
  });
  const updates = [];
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async (op) => {
      if (op.type === 'add') {
        // 補存還沒送出前先停住，才能核對「後端舊數量」有沒有被當成這台的基準
        ui.holdAutosave(true);
        return {
          line_id: 'L9',
          duplicate: true,
          zone_id: 'zA',
          line: { line_id: 'L9', item: '層板', unit: '才', qty: 1, unit_price: 500, tab: '木作工程', customer_note: '', internal_note: '' }
        };
      }
      updates.push(JSON.parse(JSON.stringify(op)));
      return { line_id: op.line_id || 'L9' };
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank([row]));
  try {
    await ui.flushNow();
    const live = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_dup_row_01');
    assert.equal(Number(live.qty), 5);
    assert.equal(Number(live.base.qty), 1);
    const serverRows = g.rowsFromZone({
      zone_id: 'zA',
      name: '客廳',
      lines: [{ line_id: 'L9', item: '層板', unit: '才', qty: 1, unit_price: 500, tab: '木作工程', addons: [] }]
    });
    const merged = g.mergeLocal(serverRows, [live], []);
    assert.equal(Number(merged.find((r) => r.line_id === 'L9').qty), 5);
  } finally {
    ui.holdAutosave(false);
  }
  await ui.flushNow();
  assert.equal(updates.length >= 1, true);
  assert.equal(Number(updates[0].payload.qty), 5);
});

test('GB-48 autosave waits while the page reloads, then saves', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const sent = [];
  const { st } = mountOne(ui, g, host, async (op) => {
    sent.push(op.type);
    return { line_id: op.line_id };
  });
  const row = st.rows.find((r) => r.line_id === 'L1');
  row.qty = 5;
  row.dirty = true;
  ui.holdAutosave(true);
  await ui.flushNow();
  assert.equal(sent.length, 0, 'nothing is sent while reloading');
  assert.equal(ui.hasPendingWrites(), true);
  ui.holdAutosave(false);
  await ui.flushNow();
  assert.equal(sent.join(','), 'update');
  assert.equal(ui.hasPendingWrites(), false);
});

test('GB-48 a "busy" rejection is retried automatically; a dropped connection or a conflict is not', async () => {
  for (const kind of ['busy', 'network', 'conflict']) {
    const { ui, grid: g, host } = loadGridUi({ fastTimers: true });
    const statuses = [];
    let calls = 0;
    const { st } = mountOne(ui, g, host, async (op) => {
      calls += 1;
      if (calls === 1) {
        const err = new Error(kind === 'busy' ? '系統忙碌中，請稍後再試（報價寫入鎖）'
          : (kind === 'conflict' ? '別人剛改過這份報價' : 'Failed to fetch'));
        if (kind === 'busy') err.rejected = true;
        if (kind === 'conflict') err.conflict = true;
        throw err;
      }
      return { line_id: op.line_id };
    }, statuses);
    const row = st.rows.find((r) => r.line_id === 'L1');
    row.qty = 5;
    row.dirty = true;
    await ui.flushNow();
    await new Promise((resolve) => setTimeout(resolve, 200));
    const live = ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
    if (kind === 'busy') {
      assert.equal(calls, 2, 'busy: retried once automatically');
      assert.equal(live.dirty, false);
      assert.ok(statuses.some((s) => /自動再存一次/.test(s.msg)));
    } else {
      assert.equal(calls, 1, kind + ': must not be resent automatically');
      assert.equal(live.dirty, true);
      assert.equal(statuses.some((s) => /自動再存一次/.test(s.msg)), false);
    }
  }
});

test('GB-48 status line says which rows are not saved instead of 已自動暫存', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const statuses = [];
  const { st } = mountOne(ui, g, host, async (op) => ({ line_id: op.line_id }), statuses);
  st.rows.splice(1, 0, g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '客製鐵件', unit: '式', qty: 1, unit_price: '', dirty: true, custom: true
  }));
  await ui.flushNow();
  const last = statuses[statuses.length - 1];
  assert.match(last.msg, /有 1 列還沒存進報價/);
  assert.match(last.msg, /客製鐵件/);
  assert.equal(last.kind, 'err');
  assert.equal(statuses.some((s) => s.msg === '已自動暫存'), false);
});

test('GB-48 local draft forgets rows that were removed or moved out of a space', () => {
  const { ui, grid: g, host, store } = loadGridUi();
  const zones = [
    { zone_id: 'zA', name: '客廳', lines: [] },
    { zone_id: 'zB', name: '廚房', lines: [] }
  ];
  const unsaved = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '還沒存的列', unit: '式', qty: 1, unit_price: '', dirty: true, custom: true
  });
  ui.mountUnified(host, zones, {
    projectNo: '9901',
    version: 1,
    localOnly: false,
    editable: true,
    getZones: () => zones,
    getFees: () => ({}),
    saveOp: async () => ({}),
    onStatus() {},
    onTotals() {}
  }, g.ensureTrailingBlank([unsaved]));
  ui.persistDraft();
  let draft = JSON.parse(store.getItem('qe-sheet:9901:1'));
  assert.ok(draft.zones.zA && draft.zones.zA.rows.some((r) => r.item === '還沒存的列'));
  ui.getUnifiedState().rows[0].zone_id = 'zB';
  ui.persistDraft();
  draft = JSON.parse(store.getItem('qe-sheet:9901:1'));
  const leftInA = (draft.zones.zA && draft.zones.zA.rows) || [];
  assert.equal(leftInA.some((r) => r.item === '還沒存的列'), false, 'the old space must not keep a stale copy');
  assert.ok(draft.zones.zB.rows.some((r) => r.item === '還沒存的列'));
});

function loadMainForSend(opts = {}) {
  const src = mainJs.replace('  boot();', `  fixture = {
    setStaff: function (value) { staffView = value; projectNo = '999'; session = {}; },
    send: sendQuote,
    preflight: preflight
  };`);
  assert.notEqual(src, mainJs);
  const calls = [];
  const nodes = {
    statusLine: {},
    headerSub: {},
    versionNote: { value: '' },
    preflightBox: { hidden: true, textContent: '' }
  };
  const gridUi = {
    flushNow: async () => { calls.push('flush'); },
    hasPendingWrites: () => !!opts.pending,
    pendingDeletes: () => opts.deletes || [],
    peekUnifiedRows: () => opts.rows || []
  };
  const window = { confirm: () => true, QuoteEditorGridUi: gridUi, QuoteEditorGrid: grid };
  const ctx = {
    fixture: null,
    window,
    QuoteEditorGridUi: gridUi,
    QuoteEditorGrid: grid,
    document: { getElementById: (id) => nodes[id] || null },
    location: { origin: 'https://example.test', search: '' },
    navigator: {},
    setTimeout,
    clearTimeout,
    AccountingApi: {
      async quoteEditorPreflight() {
        calls.push('preflight');
        return opts.preflight || {
          success: true, ok_to_send: true, blockers: [], warnings: [],
          totals: { pretax: 1000, tax: 50, with_tax: 1050, deducted: 0, payable: 1050 }
        };
      },
      async quoteEditorSend() {
        calls.push('send');
        return {
          success: true,
          staff: { quote: { status: 'pending_approval', version: 1, quote_id: 'q1' }, editable: false }
        };
      }
    }
  };
  vm.runInNewContext(src, ctx);
  ctx.fixture.setStaff({ quote: { status: 'draft', version: 1, quote_id: 'q1', draft_revision: 3 }, editable: true });
  return { send: ctx.fixture.send, preflight: ctx.fixture.preflight, nodes, calls };
}

test('GB-48 送交核准 is blocked while the screen still has rows that are not in the quote', async () => {
  const cases = [
    { rows: [{ item: '剛改還沒存', line_id: 'L1', unit: '式', qty: 1, unit_price: 100, dirty: true }], want: /還沒存進報價/ },
    { rows: [{ item: '客製鐵件', line_id: '', unit: '式', qty: 1, unit_price: '' }], want: /有 1 列還沒存進報價/ },
    { deletes: ['L9'], want: /還沒從報價刪除/ },
    { pending: true, want: /還在存檔中/ }
  ];
  for (const opts of cases) {
    const h = loadMainForSend(opts);
    await h.send();
    assert.equal(h.calls.join(','), 'flush', 'must wait for autosave, then stop before preflight/send');
    assert.match(h.nodes.statusLine.textContent, opts.want);
    assert.match(h.nodes.preflightBox.textContent, /還不能送出/);
  }
});

test('GB-48 送交核准 saves first, then checks, then sends; the check result is plain text', async () => {
  const h = loadMainForSend({
    rows: [{ item: '層板', line_id: 'L1', unit: '才', qty: 1, unit_price: 100, dirty: false }]
  });
  await h.send();
  assert.equal(h.calls.join(','), 'flush,preflight,send');
  assert.match(h.nodes.statusLine.textContent, /已送交核准/);

  const blocked = loadMainForSend({
    preflight: {
      success: true, ok_to_send: false,
      blockers: [{ type: 'empty_zone', zone: '陽台', message: '空間區尚無工項' }],
      warnings: [{ type: 'stale_date', message: '報價日期早於今天' }],
      totals: { pretax: 1000, tax: 50, with_tax: 1050, deducted: 0, payable: 1050 }
    }
  });
  await blocked.preflight();
  const text = blocked.nodes.preflightBox.textContent;
  assert.equal(blocked.nodes.preflightBox.hidden, false);
  assert.match(text, /要先處理（1 項）/);
  assert.match(text, /空間區尚無工項（陽台）/);
  assert.match(text, /提醒（1 項，不擋送出）/);
  assert.match(text, /含稅 1,050/);
  assert.doesNotMatch(text, /[{}"]|ok_to_send/);
  assert.match(blocked.nodes.statusLine.textContent, /尚有需處理項目/);
});

// ---- 獨立審查後補的三個情境 ----

function reviewCtx(zones, saveOp, statuses, extra) {
  return Object.assign({
    projectNo: '9902',
    version: 1,
    localOnly: false,
    editable: true,
    pendingZoneId: '__qe_pending_zone__',
    getZones: () => zones,
    getFees: () => ({}),
    saveOp,
    onStatus: (msg, kind) => { if (statuses) statuses.push({ msg, kind }); },
    onTotals() {}
  }, extra || {});
}

test('GB-48 重新載入 keeps a typed row that has no space yet (and a row whose space is gone)', () => {
  const { ui, grid: g, host, store } = loadGridUi();
  const zones = [
    { zone_id: 'zA', name: '客廳', lines: [{ line_id: 'L1', tab: '木作工程', item: '平釘天花板', unit: '坪', qty: 3, unit_price: 3200, addons: [] }] },
    { zone_id: 'zGone', name: '被別人刪掉的空間', lines: [] }
  ];
  const ctx = reviewCtx(zones, async () => ({}));
  const saved = g.blankRow({ line_id: 'L1', zone_id: 'zA', tab: '木作工程', item: '平釘天花板', unit: '坪', qty: 3, unit_price: 3200, dirty: false });
  const noZone = g.blankRow({ zone_id: '', tab: '木作工程', item: '還沒選空間的列', unit: '式', qty: 1, unit_price: '', dirty: true, custom: true });
  const goneZone = g.blankRow({ zone_id: 'zGone', tab: '油漆工程', item: '空間被刪掉的列', unit: '式', qty: 1, unit_price: '', dirty: true, custom: true });
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank([saved, goneZone, noZone]));
  ui.persistDraft();

  // 重新載入：後端這時只剩「客廳」，以後端為底重建整張表
  const serverZones = [zones[0]];
  ui.mountUnified(host, serverZones, reviewCtx(serverZones, async () => ({})), null);
  const items = ui.getUnifiedState().rows.map((r) => r.item).filter(Boolean);
  assert.ok(items.includes('平釘天花板'));
  assert.ok(items.includes('還沒選空間的列'), 'a row typed before choosing a space must survive the reload');
  assert.ok(items.includes('空間被刪掉的列'), 'a row typed in a space that no longer exists must survive the reload');
  const kept = ui.getUnifiedState().rows.filter((r) => /還沒選空間|空間被刪掉/.test(r.item));
  kept.forEach((r) => {
    assert.equal(r.zone_id, '', 'shown under 未指定空間 until the user picks a space');
    assert.equal(r.line_id || '', '');
  });
  // 之後再存草稿也還在
  ui.persistDraft();
  assert.match(store.getItem('qe-sheet:9902:1'), /還沒選空間的列/);
  assert.match(store.getItem('qe-sheet:9902:1'), /空間被刪掉的列/);
});

test('GB-48 重新載入 keeps a saved row that was moved to another space and edited but not saved yet', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const sent = [];
  const line = (id, item) => ({ line_id: id, tab: '木作工程', item, unit: '式', qty: 1, unit_price: 100, addons: [] });
  const zones = [
    { zone_id: 'zA', name: '客廳', lines: [line('L1', '甲'), line('L2', '乙')] },
    { zone_id: 'zB', name: '主臥', lines: [line('L3', '丙')] }
  ];
  const save = async (op) => { sent.push(op); return { line_id: op.line_id }; };
  ui.mountUnified(host, zones, reviewCtx(zones, save), null);
  const rows = ui.getUnifiedState().rows;
  // 把「乙」搬到主臥並改了對客說明；存檔被別人的修改擋下（還沒存進去）
  const moved = rows.find((r) => r.line_id === 'L2');
  moved.zone_id = 'zB';
  moved.customer_note = '改放主臥';
  moved.dirty = true;
  // 「甲」只改字、沒搬；同時別人把「甲」搬到主臥了
  const edited = rows.find((r) => r.line_id === 'L1');
  edited.customer_note = '只改字';
  edited.dirty = true;
  ui.persistDraft();

  const serverNow = [
    { zone_id: 'zA', name: '客廳', lines: [line('L2', '乙')] },
    { zone_id: 'zB', name: '主臥', lines: [line('L3', '丙'), line('L1', '甲')] }
  ];
  ui.holdAutosave(true);
  ui.mountUnified(host, serverNow, reviewCtx(serverNow, save), null);
  const after = ui.getUnifiedState().rows;
  const movedAfter = after.find((r) => r.line_id === 'L2');
  assert.equal(movedAfter.zone_id, 'zB', 'the move made on this computer is kept');
  assert.equal(movedAfter.customer_note, '改放主臥', 'the unsaved text is kept');
  assert.equal(movedAfter.dirty, true);
  const editedAfter = after.find((r) => r.line_id === 'L1');
  assert.equal(editedAfter.zone_id, 'zB', 'a row this computer did not move follows the server');
  assert.equal(editedAfter.customer_note, '只改字');
  assert.equal(after.filter((r) => r.line_id === 'L2').length, 1, 'no duplicate of the moved row');
  assert.equal(after.filter((r) => r.item).length, 3);

  // 放行後自動補存：改的字和搬移都送回後端
  ui.holdAutosave(false);
  await ui.flushNow();
  const updates = sent.filter((op) => op.type === 'update').map((op) => op.line_id).sort();
  assert.deepEqual(updates, ['L1', 'L2']);
  const layout = sent.find((op) => op.type === 'apply_layouts');
  assert.ok(layout, 'the pending move is saved as a layout change');
  const zb = layout.layouts.find((l) => l.zone_id === 'zB');
  assert.ok(zb.line_ids.includes('L2'));
  assert.equal(ui.hasUnsavedLayout(), false);
  assert.equal(ui.getUnifiedState().rows.some((r) => r.dirty), false);
});

test('GB-48 a row deleted here that someone else already deleted stops blocking 送交核准 after 重新載入', async () => {
  const { ui, host } = loadGridUi();
  const sent = [];
  const line = (id, item) => ({ line_id: id, tab: '木作工程', item, unit: '式', qty: 1, unit_price: 100, addons: [] });
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [line('L1', '甲'), line('L2', '乙'), line('L3', '丙')] }];
  const save = async (op) => { sent.push(op); return { line_id: op.line_id }; };
  ui.mountUnified(host, zones, reviewCtx(zones, save), null);
  const st = ui.getUnifiedState();
  // 這台刪了甲和乙，還沒存進去（被別人的修改擋下）
  st.rows = st.rows.filter((r) => r.line_id !== 'L1' && r.line_id !== 'L2');
  st.deletedByZone.zA = ['L1', 'L2'];
  ui.persistDraft();
  assert.deepEqual(Array.from(ui.pendingDeletes()).sort(), ['L1', 'L2']);

  // 別人已經把甲刪掉了；乙還在
  const serverNow = [{ zone_id: 'zA', name: '客廳', lines: [line('L2', '乙'), line('L3', '丙')] }];
  ui.holdAutosave(true);
  ui.mountUnified(host, serverNow, reviewCtx(serverNow, save), null);
  assert.deepEqual(Array.from(ui.pendingDeletes()), ['L2'], 'only the row still on the server waits to be deleted');
  assert.equal(ui.getUnifiedState().rows.some((r) => r.line_id === 'L2'), false, 'the locally deleted row stays hidden');

  ui.holdAutosave(false);
  await ui.flushNow();
  assert.deepEqual(sent.filter((op) => op.type === 'delete').map((op) => op.line_id), ['L2']);
  assert.deepEqual(Array.from(ui.pendingDeletes()), []);
});

test('GB-48 a pending "retry in a few seconds" does not keep 送交核准 blocked once the save went through', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const statuses = [];
  let calls = 0;
  const { st } = mountOne(ui, g, host, async (op) => {
    calls += 1;
    if (calls === 1) {
      const err = new Error('系統忙碌中，請稍後再試（報價寫入鎖）');
      err.rejected = true;
      throw err;
    }
    return { line_id: op.line_id };
  }, statuses);
  const row = st.rows.find((r) => r.line_id === 'L1');
  row.qty = 5;
  row.dirty = true;
  await ui.flushNow();
  assert.equal(calls, 1);
  assert.equal(ui.hasPendingWrites(), true, 'a retry is waiting (real 4 s timer)');
  // 使用者不等了，直接按送交核准：會先存一次；存成功後不能還說「還在存檔中」
  await ui.flushNow();
  assert.equal(calls, 2);
  assert.equal(ui.hasPendingWrites(), false);
  assert.equal(ui.getUnifiedState().retryTimer || null, null);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(calls, 2, 'the cancelled retry must not fire a third save');
});

test('GB-48 automatic retry stops after 2 tries', async () => {
  const { ui, grid: g, host } = loadGridUi({ fastTimers: true });
  const statuses = [];
  let calls = 0;
  const { st } = mountOne(ui, g, host, async () => {
    calls += 1;
    const err = new Error('系統忙碌中，請稍後再試（報價寫入鎖）');
    err.rejected = true;
    throw err;
  }, statuses);
  const row = st.rows.find((r) => r.line_id === 'L1');
  row.qty = 5;
  row.dirty = true;
  await ui.flushNow();
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(calls, 3, 'first try + 2 automatic retries, then stop');
  assert.equal(ui.hasPendingWrites(), false);
  assert.doesNotMatch(statuses[statuses.length - 1].msg, /自動再存一次/);
  assert.equal(ui.getUnifiedState().rows.find((r) => r.line_id === 'L1').dirty, true);
});

test('GB-48 a locked version never autosaves, even with an old local draft on this computer', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const sent = [];
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [{ line_id: 'L1', tab: '木作工程', item: '平釘天花板', unit: '坪', qty: 3, unit_price: 3200, addons: [] }] }];
  const save = async (op) => { sent.push(op.type); return { line_id: op.line_id }; };
  const dirty = g.blankRow({ line_id: 'L1', zone_id: 'zA', tab: '木作工程', item: '平釘天花板', unit: '坪', qty: 9, unit_price: 3200, dirty: true });
  ui.mountUnified(host, zones, reviewCtx(zones, save), g.ensureTrailingBlank([dirty]));
  ui.persistDraft();

  // 別人已送交核准：這台按「重新載入」
  ui.holdAutosave(true);
  ui.mountUnified(host, zones, reviewCtx(zones, save, null, { editable: false }), null);
  ui.holdAutosave(false);
  await ui.flushNow();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(sent.length, 0, 'nothing may be written to a locked version');
  assert.equal(ui.hasPendingWrites(), false);
  assert.equal(ui.hasUnsavedLayout(), false);
});

test('GB-48 two overlapping reloads: autosave resumes only after the last one finishes', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const sent = [];
  const { st } = mountOne(ui, g, host, async (op) => { sent.push(op.type); return { line_id: op.line_id }; });
  const row = st.rows.find((r) => r.line_id === 'L1');
  row.qty = 5;
  row.dirty = true;
  ui.holdAutosave(true);
  ui.holdAutosave(true);
  ui.holdAutosave(false);
  await ui.flushNow();
  assert.equal(sent.length, 0, 'still reloading');
  ui.holdAutosave(false);
  await ui.flushNow();
  assert.equal(sent.join(','), 'update');
});

test('GB-48 an add-on typed together with its new cabinet is saved in the same round', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const sent = [];
  const statuses = [];
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [] }];
  let n = 0;
  const save = async (op) => {
    sent.push(op.type + ':' + (op.payload && op.payload.item ? op.payload.item : ''));
    return { line_id: op.line_id || ('N' + (++n)) };
  };
  const cabinet = g.blankRow({ zone_id: 'zA', tab: '木作工程', item: '開門高衣櫃', unit: '尺', qty: 6, unit_price: 6100, dirty: true, custom: true });
  const addon = g.blankRow({ zone_id: 'zA', tab: '木作工程', item: '抽屜', unit: '個', qty: 2, unit_price: 1800, dirty: true, custom: true, depth: 1, parent_row_id: cabinet.row_id });
  ui.mountUnified(host, zones, reviewCtx(zones, save, statuses), g.ensureTrailingBlank([cabinet, addon]));
  await ui.flushNow();
  const rows = ui.getUnifiedState().rows.filter((r) => r.item);
  assert.ok(sent.some((x) => /抽屜/.test(x)), 'the add-on is sent once its cabinet has a line id');
  assert.ok(rows.every((r) => r.line_id), 'both the cabinet and its add-on are in the quote');
  assert.equal(statuses[statuses.length - 1].msg, '已自動暫存');
});

test('GB-48 送交核准 also waits for a reorder or move that is not saved yet', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const sent = [];
  let failLayout = true;
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [{ line_id: 'L1', addons: [] }, { line_id: 'L2', addons: [] }] }];
  const save = async (op) => {
    sent.push(op.type);
    if ((op.type === 'apply_layouts' || op.type === 'reorder') && failLayout) throw new Error('Failed to fetch');
    return { line_id: op.line_id };
  };
  const a = g.blankRow({ line_id: 'L1', zone_id: 'zA', tab: '木作工程', item: '甲', unit: '式', qty: 1, unit_price: 100, dirty: false, custom: true });
  const b = g.blankRow({ line_id: 'L2', zone_id: 'zA', tab: '木作工程', item: '乙', unit: '式', qty: 1, unit_price: 100, dirty: false, custom: true });
  ui.mountUnified(host, zones, reviewCtx(zones, save), g.ensureTrailingBlank([a, b]));
  assert.equal(ui.hasUnsavedLayout(), false, 'a healthy quote is never reported as unsaved');
  const rows = ui.getUnifiedState().rows;
  rows.splice(0, 2, rows[1], rows[0]);
  assert.equal(ui.hasUnsavedLayout(), true);
  await ui.flushNow();
  assert.equal(ui.hasUnsavedLayout(), true, 'the order save failed: sending must still be held back');
  assert.equal(ui.getUnifiedState().rows.some((r) => r.dirty), false, 'no row is dirty, so only this check catches it');
  failLayout = false;
  await ui.flushNow();
  assert.equal(ui.hasUnsavedLayout(), false);
  assert.ok(sent.some((t) => t === 'apply_layouts' || t === 'reorder'));
  assert.match(gridUiSrc, /hasUnsavedLayout: function \(\) \{[\s\S]{0,400}apply_layouts[\s\S]{0,60}reorder/);
  assert.match(mainJs, /hasUnsavedLayout\(\)\) \{\s*return '剛調整的順序或搬移還沒存進報價/);
});

test('GB-48 source contracts for the small fixes', () => {
  // 計時器跑完要清掉，否則「還有東西沒存」永遠是 true，複製為新版會被誤擋
  assert.match(gridUiSrc, /target\.timer = null;\s*flushQueued\(target\);/);
  // 點建議清單不讓品名格失焦（第一下點擊才不會被吃掉）
  assert.match(gridUiSrc, /addEventListener\('mousedown'[\s\S]{0,260}closest\('\.suggest'\)[\s\S]{0,160}preventDefault\(\)/);
  // 重畫當下瀏覽器補發的 change 要略過（否則剛點選的品名會被蓋回打到一半的字）
  assert.match(gridUiSrc, /st\.rendering = true;\s*try \{\s*st\.host\.innerHTML = html;\s*\} finally \{\s*st\.rendering = false;/);
  assert.match(gridUiSrc, /function onEdit\(st, e\) \{\s*if \(st\.rendering\) return;/);
  // 「儲存扣費」不能把點擊事件當成 quiet
  assert.match(mainJs, /onclick = function \(\) \{ saveFees\(false\); \};/);
  assert.doesNotMatch(mainJs, /JSON\.stringify\(\{\s*ok_to_send/);
  assert.doesNotMatch(mainJs, /stub 總價/);
  // 重新載入：暫停自動暫存、以後端為底再疊本機未存列
  const refreshSrc = mainJs.slice(mainJs.indexOf('async function refresh()'), mainJs.indexOf('async function loadTradeTabs('));
  assert.match(refreshSrc, /holdAutosave\(true\)/);
  assert.match(refreshSrc, /forceServer: true/);
  assert.match(refreshSrc, /holdAutosave\(false\)/);
});

// ---- GB-48 試用連結 &trial=edit（E8／E9／E10）：開了才有新規則，沒開和現用版本一樣 ----

const accountingApiSrc = readFileSync(join(root, 'shared/js/accounting_api.js'), 'utf8');
const CABINET_KEY = '木作工程::開門高衣櫃-D60H240內';

function cabinetRow(g, qty) {
  return g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '開門高衣櫃-D60H240內', unit: '尺', qty,
    unit_price: 6100, catalog_key: CABINET_KEY, catalog_price: 6100, custom: false, is_cabinet: true, dirty: true
  });
}

/**
 * 假後端：只照「列編號」判斷重複（和 Backend_GAS QuoteEditor.js 的規則一樣），
 * 絕不看空間／品項。dropNextReply = 已經寫進去，但回應在路上丟了。
 */
function fakeKeyedBackend() {
  const be = { lines: [], calls: [], dropNextReply: false, ui: null, ctx: null };
  let seq = 0;
  be.zones = () => [{
    zone_id: 'zA',
    name: '客廳',
    lines: be.lines.filter((l) => !l.parent_line_id).map((l) => Object.assign({}, l, {
      addons: be.lines.filter((c) => c.parent_line_id === l.line_id).map((c) => Object.assign({ addons: [] }, c))
    }))
  }];
  be.pretax = () => be.lines.reduce((sum, l) => sum + Number(l.qty) * Number(l.unit_price), 0);
  const reply = (out) => {
    if (be.dropNextReply) {
      be.dropNextReply = false;
      throw new Error('Failed to fetch');
    }
    // main.js 收到回應後會做的事：用後端最新內容更新同一張表
    if (be.ui && be.ctx) be.ui.syncUnifiedFromServer(be.zones(), be.ctx);
    return out;
  };
  be.saveOp = async (op) => {
    be.calls.push(JSON.parse(JSON.stringify(op)));
    if (op.type === 'add') {
      const hit = op.client_line_key ? be.lines.find((l) => l.client_line_key === op.client_line_key) : null;
      if (hit) return reply({ line_id: hit.line_id, duplicate: true, zone_id: hit.zone_id });
      const line = Object.assign({}, op.payload, { line_id: 'L' + (++seq), zone_id: op.zone_id });
      if (op.client_line_key) line.client_line_key = op.client_line_key;
      be.lines.push(line);
      return reply({ line_id: line.line_id });
    }
    if (op.type === 'update') {
      const cur = be.lines.find((l) => l.line_id === op.line_id);
      if (!cur) throw new Error('找不到工項');
      Object.assign(cur, op.payload);
      return reply({ line_id: cur.line_id });
    }
    if (op.type === 'delete') {
      be.lines = be.lines.filter((l) => l.line_id !== op.line_id);
      return reply({ line_id: op.line_id });
    }
    return reply({});
  };
  return be;
}

function mountTrial(be, trial) {
  const loaded = loadGridUi();
  const statuses = [];
  const ctx = reviewCtx(be.zones(), be.saveOp, statuses, { trialEdit: !!trial, getZones: () => be.zones() });
  be.ui = loaded.ui;
  be.ctx = ctx;
  loaded.ui.mountUnified(loaded.host, be.zones(), ctx, null);
  return Object.assign(loaded, { ctx, statuses });
}

test('GB-48 E9 trial: two cabinets of the same item in one space are both saved, with the right amount', async () => {
  for (const trial of [true, false]) {
    const be = fakeKeyedBackend();
    const { ui, grid: g } = mountTrial(be, trial);
    ui.getUnifiedState().rows.splice(0, 0, cabinetRow(g, 8), cabinetRow(g, 6));
    await ui.flushNow();

    assert.equal(be.lines.length, 2, 'the second cabinet is a real row, not a duplicate');
    assert.deepEqual(be.lines.map((l) => l.qty), [8, 6]);
    assert.equal(be.pretax(), 85400, 'what is saved matches the screen (8 尺 + 6 尺)');
    const onScreen = ui.getUnifiedState().rows.filter((r) => r.item);
    assert.equal(onScreen.length, 2);
    assert.notEqual(onScreen[0].line_id, onScreen[1].line_id, 'each row keeps its own line');
    assert.equal(onScreen.some((r) => r.dirty), false);
    const adds = be.calls.filter((c) => c.type === 'add');
    assert.equal(adds.length, 2);
    assert.match(adds[0].client_line_key, /^[A-Za-z0-9_-]{8,64}$/);
    assert.notEqual(adds[0].client_line_key, adds[1].client_line_key);
    assert.deepEqual(be.lines.map((l) => l.client_line_key), adds.map((c) => c.client_line_key));
    void trial;
    // 存好之後再跑一次暫存：什麼都不用送
    const before = be.calls.length;
    await ui.flushNow();
    assert.equal(be.calls.length, before);
  }
});

test('GB-48 E9 trial: a save whose reply was lost is sent again with the same key and never becomes a second row', async () => {
  const be = fakeKeyedBackend();
  const { ui, grid: g, statuses } = mountTrial(be, true);
  ui.getUnifiedState().rows.splice(0, 0, cabinetRow(g, 8));
  be.dropNextReply = true;
  await ui.flushNow();
  assert.equal(be.lines.length, 1, 'it did reach the backend');
  const pending = ui.getUnifiedState().rows.find((r) => r.item);
  assert.equal(pending.line_id || '', '', 'but this computer never heard back');
  assert.ok(statuses.some((s) => s.kind === 'err'));
  const key = pending.client_line_key;
  assert.ok(key);

  // 沒收到回應的這段時間又改了數量；下一次暫存整列重送
  pending.qty = 9;
  await ui.flushNow();
  const adds = be.calls.filter((c) => c.type === 'add');
  assert.equal(adds.length, 2);
  assert.equal(adds[1].client_line_key, key, 'the resend carries the same key');
  assert.equal(be.lines.length, 1, 'still one row in the quote');
  assert.equal(be.calls.some((c) => c.type === 'delete'), false, 'and it is not deleted and re-created');
  const row = ui.getUnifiedState().rows.find((r) => r.item);
  assert.equal(row.line_id, be.lines[0].line_id);
  assert.equal(row.dirty, false);
  assert.equal(be.lines[0].qty, 9, 'the newer number is saved with a follow-up update');
  assert.equal(be.calls.filter((c) => c.type === 'update').length, 1);
  assert.equal(ui.getUnifiedState().rows.filter((r) => r.item).length, 1);
  assert.equal(ui.pendingDeletes().length, 0);
});

test('GB-48 E9 trial: after a lost reply and a reload, the saved row is recognised instead of added again', async () => {
  const be = fakeKeyedBackend();
  const first = mountTrial(be, true);
  first.ui.getUnifiedState().rows.splice(0, 0, cabinetRow(first.grid, 8), cabinetRow(first.grid, 6));
  be.dropNextReply = true;
  await first.ui.flushNow();
  assert.equal(be.lines.length, 1, 'the first cabinet was saved, its reply lost; the second was never sent');
  first.ui.persistDraft();

  // 重新載入：以後端為底，疊上這台留著的未存列
  const ctx2 = reviewCtx(be.zones(), be.saveOp, null, { trialEdit: true, getZones: () => be.zones() });
  be.ctx = ctx2;
  first.ui.mountUnified(first.host, be.zones(), ctx2, null);
  const shown = first.ui.getUnifiedState().rows.filter((r) => r.item);
  assert.equal(shown.length, 2, 'two cabinets on screen, not three');
  assert.equal(shown.filter((r) => r.line_id).length, 1);

  const addsBefore = be.calls.filter((c) => c.type === 'add').length;
  await first.ui.flushNow();
  assert.equal(be.calls.filter((c) => c.type === 'add').length, addsBefore + 1, 'only the second cabinet is added');
  assert.equal(be.lines.length, 2);
  assert.deepEqual(be.lines.map((l) => l.qty), [8, 6]);
  assert.equal(be.pretax(), 85400);
  assert.equal(be.calls.some((c) => c.type === 'delete'), false);
});

test('GB-48 E9: without the trial link a lost reply still keeps the same row key, so the resend does not add a second row', async () => {
  const be = fakeKeyedBackend();
  const { ui, grid: g } = mountTrial(be, false);
  ui.getUnifiedState().rows.splice(0, 0, cabinetRow(g, 8));
  be.dropNextReply = true;
  await ui.flushNow();
  await ui.flushNow();
  const adds = be.calls.filter((c) => c.type === 'add');
  assert.ok(adds.length >= 1);
  adds.forEach((c) => assert.match(c.client_line_key, /^[A-Za-z0-9_-]{8,64}$/));
  assert.equal(new Set(adds.map((c) => c.client_line_key)).size, 1, 'the resend carries the same key');
  assert.equal(be.lines.length, 1);
});

/** 會記住事件處理函式的假畫面，用來真的觸發「品名格下拉清單」與「點選一項」 */
function suggestHarness(trial, catalog) {
  const loaded = loadGridUi();
  const handlers = {};
  const box = { hidden: true, innerHTML: '', style: {} };
  const host = Object.assign(loaded.host, {
    addEventListener(type, fn) { handlers[type] = fn; },
    querySelector(sel) { return sel === '.suggest' ? box : null; },
    contains() { return true; },
    getBoundingClientRect() { return { left: 0, top: 0, bottom: 0 }; }
  });
  const statuses = [];
  const zones = [{
    zone_id: 'zA',
    name: '主臥',
    lines: [{ line_id: 'L1', tab: '木作工程', item: '開門高衣櫃-D60H240內', unit: '尺', qty: 1.5, unit_price: 6100, is_cabinet: true, addons: [] }]
  }];
  const ctx = reviewCtx(zones, async (op) => ({ line_id: op.line_id || 'L-new' }), statuses, { trialEdit: !!trial });
  loaded.ui.setCatalog(catalog);
  loaded.ui.mountUnified(host, zones, ctx, null);
  const st = loaded.ui.getUnifiedState();
  const blank = st.rows[st.rows.length - 1];
  const open = (tab, typed) => {
    blank.tab = tab;
    handlers.focusin({
      target: {
        tagName: 'INPUT',
        value: typed || '',
        getAttribute: (name) => (name === 'data-field' ? 'item' : (name === 'data-row-id' ? blank.row_id : null)),
        getBoundingClientRect: () => ({ left: 0, top: 0, bottom: 0 })
      }
    });
    return box;
  };
  const pick = (index) => {
    const btn = { getAttribute: (name) => (name === 'data-suggest' ? String(index) : null) };
    handlers.click({ target: { closest: () => btn } });
  };
  return { ui: loaded.ui, st, box, open, pick, statuses };
}

function bigTradeCatalog() {
  const items = [{ tab: '木作工程', item: '抽屜組-標準', unit: '組', price: 1200, note: '櫃體加購', catalog_key: '木作工程::抽屜組-標準', likely_addon: true }];
  for (let i = 0; i < 130; i++) {
    items.push({ tab: '木作工程', item: '木作品項-' + i, unit: '式', price: 100 + i, note: '', catalog_key: '木作工程::木作品項-' + i });
    items.push({ tab: '油漆工程', item: '油漆品項-' + i, unit: '式', price: 200 + i, note: '', catalog_key: '油漆工程::油漆品項-' + i });
  }
  return items;
}

test('GB-48 E10: the item list of a trade shows every item on the trial link; the current version still stops at 120', async () => {
  const current = suggestHarness(false, bigTradeCatalog());
  assert.equal(current.open('木作工程', '')._hits.length, 120);

  const trial = suggestHarness(true, bigTradeCatalog());
  const box = trial.open('木作工程', '');
  assert.equal(box._hits.length, 131, 'all 131 items of the trade are listed');
  assert.ok(box._hits.some((h) => h.item === '木作品項-129'), 'items past the old 120 cap can be picked');
  assert.doesNotMatch(box.innerHTML, /沒列出/);

  // 沒選工種只打字：跨工種找，最多列 120 項，並講明還有幾項
  const mixed = trial.open('', '品項');
  assert.equal(mixed._hits.length, 120);
  assert.match(mixed.innerHTML, /符合的還有 140 項沒列出/);
  await current.ui.flushNow();
  await trial.ui.flushNow();
});

test('GB-48 E8: picking an add-on-like item hangs it under the cabinet today, and stays its own row on the trial link', async () => {
  const current = suggestHarness(false, bigTradeCatalog());
  current.open('木作工程', '抽屜');
  current.pick(0);
  const hung = current.ui.getUnifiedState().rows.find((r) => r.item === '抽屜組-標準');
  assert.equal(hung.depth, 1, 'current version: guessed as an add-on of the cabinet');
  assert.equal(hung.parent_line_id, 'L1');
  assert.ok(current.statuses.some((s) => /已掛到櫃子下面/.test(s.msg)));

  const trial = suggestHarness(true, bigTradeCatalog());
  trial.open('木作工程', '抽屜');
  trial.pick(0);
  const own = trial.ui.getUnifiedState().rows.find((r) => r.item === '抽屜組-標準');
  assert.equal(own.depth, 0, 'trial: just a normal row');
  assert.equal(own.parent_line_id || '', '');
  assert.equal(own.parent_row_id || '', '');
  assert.ok(trial.statuses.some((s) => /請改按那座櫃子的「＋加購」/.test(s.msg)));
  await current.ui.flushNow();
  await trial.ui.flushNow();
});

/** 整支 main.js＋真的 accounting_api.js 一起跑；fetch 換成假後端，可以看到實際送出去的內容 */
function loadMainWithApi(search, respond) {
  const sent = [];
  const fetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    sent.push(body);
    const out = await respond(body, sent.length);
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => JSON.stringify(out) };
  };
  const apiBox = { console, setTimeout, clearTimeout, AbortController, fetch };
  vm.runInNewContext(accountingApiSrc + '\nthis.AccountingApi = AccountingApi;', apiBox);

  const src = mainJs.replace('  boot();', `  fixture = {
    setStaff: function (value) { staffView = value; projectNo = '999'; session = { auth: { user_id: 'Ustaff' } }; },
    getStaff: function () { return staffView; },
    saveGridOp: saveGridOp,
    loadTradeTabs: loadTradeTabs,
    gridContext: gridContext
  };`);
  assert.notEqual(src, mainJs);
  const stamped = [];
  const catalogs = [];
  const gridUi = {
    stampSavedLine: (rowId, lineId, zoneId) => { stamped.push({ rowId, lineId, zoneId }); },
    setTrades() {},
    setCatalog: (items) => { catalogs.push(items); },
    refreshSheets() {},
    peekUnifiedRows: () => []
  };
  const nodes = { statusLine: {}, headerSub: {} };
  const ctx = {
    fixture: null,
    window: { QuoteEditorGridUi: gridUi },
    QuoteEditorGridUi: gridUi,
    AccountingApi: apiBox.AccountingApi,
    URLSearchParams,
    document: { getElementById: (id) => nodes[id] || null },
    location: { origin: 'https://example.test', search },
    navigator: {},
    setTimeout,
    clearTimeout
  };
  vm.runInNewContext(src, ctx);
  ctx.fixture.setStaff({ quote: { status: 'draft', version: 1, quote_id: 'q1', draft_revision: 3 }, editable: true });
  return Object.assign({ sent, stamped, catalogs, nodes }, ctx.fixture);
}

// vm 沙盒裡產生的物件原型不同，比對前先轉成一般物件
const plainJson = (value) => JSON.parse(JSON.stringify(value));

const ADD_OP = {
  type: 'add',
  row_id: 'r7',
  zone_id: 'zA',
  client_line_key: 'ck_0123456789abcdef',
  payload: { catalog_key: CABINET_KEY, custom: false, item: '開門高衣櫃-D60H240內', unit: '尺', tab: '木作工程', qty: 8, unit_price: 6100, parent_line_id: '', price_override_reason: '' }
};

test('GB-48 the trial link still switches add-on and zero-price rules on; the current version also sends the row key', async () => {
  const plain = loadMainWithApi('?project_no=999&layout=wide', async () => ({ success: true, line: { line_id: 'L1' } }));
  assert.equal(plain.gridContext().trialEdit, false);
  assert.deepEqual(plainJson(await plain.saveGridOp(ADD_OP)), { line_id: 'L1' });
  assert.equal(plain.sent[0].action, 'quote_editor_add_line');
  assert.equal(plain.sent[0].client_line_key, 'ck_0123456789abcdef');
  assert.equal('explicit_addon_only' in plain.sent[0], false);
  assert.deepEqual(Object.keys(plain.sent[0]).sort(), [
    'action', 'auth', 'catalog_key', 'client_line_key', 'custom', 'draft_revision', 'item', 'parent_line_id',
    'price_override_reason', 'project_no', 'qty', 'request_id', 'tab', 'uid', 'unit', 'unit_price', 'userId', 'user_id', 'zone_id'
  ]);

  const trial = loadMainWithApi('?project_no=999&trial=edit', async () => ({ success: true, line: { line_id: 'L1' } }));
  assert.equal(trial.gridContext().trialEdit, true);
  assert.deepEqual(plainJson(await trial.saveGridOp(ADD_OP)), { line_id: 'L1' });
  assert.equal(trial.sent[0].client_line_key, 'ck_0123456789abcdef');
  assert.equal(trial.sent[0].explicit_addon_only, true);
  assert.equal(trial.sent[0].draft_revision, 3);
  assert.deepEqual(plainJson(trial.stamped), [{ rowId: 'r7', lineId: 'L1', zoneId: 'zA' }]);
});

test('GB-48 E9 trial: main.js treats the backend answer "already have this row" as the same row, and a stale resend as "please reload"', async () => {
  const dup = loadMainWithApi('?project_no=999&trial=edit', async () => ({
    success: true, duplicate: true, line: { line_id: 'L7' }, zone_id: 'zB'
  }));
  assert.deepEqual(plainJson(await dup.saveGridOp(ADD_OP)), { line_id: 'L7', duplicate: true, zone_id: 'zB', line: { line_id: 'L7' } });
  assert.deepEqual(plainJson(dup.stamped), [{ rowId: 'r7', lineId: 'L7', zoneId: 'zB' }],
    'the row is tied to the saved line in the space the backend has it in');

  const stale = loadMainWithApi('?project_no=999&trial=edit', async () => ({
    success: false, conflict: true, duplicate: true, line_id: 'L7', draft_revision: 9, message: '資料已被更新，請重載'
  }));
  await assert.rejects(() => stale.saveGridOp(ADD_OP), (err) => err.conflict === true && /重新載入/.test(err.message));
  assert.equal(stale.stamped.length, 0);
  assert.match(stale.nodes.statusLine.textContent, /重新載入/);
});

test('GB-56 a lost reply that comes back after someone else wrote is a conflict, and the page keeps its old revision', async () => {
  const jumped = loadMainWithApi('?project_no=999&trial=edit', async () => ({
    success: true,
    duplicate: true,
    line: { line_id: 'L7' },
    zone_id: 'zA',
    staff: { quote: { status: 'draft', version: 1, quote_id: 'q1', draft_revision: 6, zones: [] }, editable: true }
  }));
  await assert.rejects(() => jumped.saveGridOp(ADD_OP), (err) => err.conflict === true && /重新載入/.test(err.message));
  assert.equal(jumped.getStaff().quote.draft_revision, 3, 'the newer sheet is not adopted');
  assert.equal(jumped.stamped.length, 0);

  const own = loadMainWithApi('?project_no=999&trial=edit', async () => ({
    success: true,
    duplicate: true,
    line: { line_id: 'L7' },
    zone_id: 'zA',
    staff: { quote: { status: 'draft', version: 1, quote_id: 'q1', draft_revision: 4, zones: [] }, editable: true }
  }));
  assert.deepEqual(plainJson(await own.saveGridOp(ADD_OP)), { line_id: 'L7', duplicate: true, zone_id: 'zA', line: { line_id: 'L7' } });
  assert.equal(own.getStaff().quote.draft_revision, 4);
});

test('GB-48 E10 trial: opening the page asks the backend for the catalog once; the current version still asks once per trade', async () => {
  const tabs = ['木作工程', '油漆工程', '水電工程'];
  const item = (tab, i) => ({ tab, item: tab + '-' + i, unit: '式', price: 100, catalog_key: tab + '::' + i });
  const everything = tabs.flatMap((tab) => Array.from({ length: 130 }, (_, i) => item(tab, i)));
  const newBackend = async (body) => {
    if (!body.all) {
      return { success: true, tabs, selected_tab: body.tab || '', need_tab: !body.tab,
        items: everything.filter((it) => it.tab === body.tab).slice(0, 120) };
    }
    return { success: true, tabs, items: everything, all_items: true, total: everything.length, offset: 0, next_offset: null };
  };

  const trial = loadMainWithApi('?project_no=999&trial=edit', newBackend);
  await trial.loadTradeTabs(false);
  assert.equal(trial.sent.length, 1, 'one question to the backend, not 1 + one per trade');
  assert.equal(trial.sent[0].action, 'quote_editor_catalog');
  assert.equal(trial.sent[0].all, true);
  assert.equal(trial.catalogs[trial.catalogs.length - 1].length, 390, 'every item of every trade is loaded');

  const current = loadMainWithApi('?project_no=999', newBackend);
  await current.loadTradeTabs(false);
  assert.equal(current.sent.length, 1 + tabs.length);
  current.sent.forEach((body) => assert.equal('all' in body, false));
  assert.deepEqual(Object.keys(current.sent[0]).sort(), ['action', 'auth', 'project_no', 'q', 'tab', 'uid', 'userId', 'user_id']);
  assert.equal(current.catalogs[current.catalogs.length - 1].length, 360, 'unchanged: 120 per trade');

  // 價目表大到一頁放不下：照 next_offset 接著拿，最後一筆不少
  const paged = loadMainWithApi('?project_no=999&trial=edit', async (body) => {
    const offset = Number(body.offset) || 0;
    const page = everything.slice(offset, offset + 200);
    const next = offset + page.length;
    return { success: true, tabs, items: page, all_items: true, total: everything.length, offset, next_offset: next < everything.length ? next : null };
  });
  await paged.loadTradeTabs(false);
  assert.deepEqual(paged.sent.map((body) => body.offset || 0), [0, 200]);
  const loaded = paged.catalogs[paged.catalogs.length - 1];
  assert.equal(loaded.length, 390);
  assert.equal(new Set(loaded.map((it) => it.catalog_key)).size, 390);

  // 前端先上、後端還是舊版（不認得 all）：自動退回一個工種問一次，清單照樣有
  const oldBackend = loadMainWithApi('?project_no=999&trial=edit', async (body) => ({
    success: true, tabs, selected_tab: body.tab || '', need_tab: !body.tab,
    items: body.tab ? everything.filter((it) => it.tab === body.tab).slice(0, 120) : []
  }));
  await oldBackend.loadTradeTabs(false);
  assert.equal(oldBackend.sent.length, 1 + tabs.length);
  assert.equal(oldBackend.catalogs[oldBackend.catalogs.length - 1].length, 360);
});

// ---- GB-50 ----

function loadMainGb50(search, respond) {
  const sent = [];
  const fetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    sent.push(body);
    const out = await respond(body);
    if (out && out.__status) {
      return { ok: false, status: out.__status, headers: { get: () => 'text/html' }, text: async () => '<html>Service Unavailable</html>' };
    }
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => JSON.stringify(out) };
  };
  const apiBox = { console, setTimeout, clearTimeout, AbortController, fetch };
  vm.runInNewContext(accountingApiSrc + '\nthis.AccountingApi = AccountingApi;', apiBox);
  const src = mainJs.replace('  boot();', `  fixture = {
    setStaff: function (value) { staffView = value; projectNo = '9997'; session = { auth: { user_id: 'Ustaff' } }; },
    getStaff: function () { return staffView; },
    saveGridOp: saveGridOp,
    saveFees: saveFees,
    addZone: addZone,
    sendQuote: sendQuote,
    newVersion: newVersion,
    refresh: refresh,
    setRestorePending: function (on) { restoreChoicePending_ = !!on; },
    approveQuote: approveQuote,
    ui: window.QuoteEditorGridUi,
    buildPrintRows_: buildPrintRows_,
    buildPrintHtml_: buildPrintHtml_,
    rowsToCsv_: rowsToCsv_,
    rowsToTsv_: rowsToTsv_,
    catalogOpts_: catalogOpts_
  };`);
  assert.notEqual(src, mainJs);
  const gridUi = {
    stampSavedLine() {}, setTrades() {}, setCatalog() {}, refreshSheets() {}, recalcFees() {},
    peekUnifiedRows: () => []
  };
  const versionsBox = { innerHTML: '', textContent: '', querySelectorAll: () => [] };
  const nodes = {
    statusLine: {}, headerSub: {}, versionsBox,
    feeMeasure: { value: '0', addEventListener(type, fn) { this['on' + type] = fn; } },
    feeStartup: { value: '0', addEventListener(type, fn) { this['on' + type] = fn; } },
    feePlanning: { value: '0', addEventListener(type, fn) { this['on' + type] = fn; } },
    syncState: { textContent: '', className: '' },
    btnRetrySync: { hidden: true },
    zoneName: { value: '書房' }
  };
  const ctx = {
    fixture: null,
    window: { QuoteEditorGridUi: gridUi, confirm: () => true },
    QuoteEditorGridUi: gridUi,
    AccountingApi: apiBox.AccountingApi,
    URLSearchParams,
    document: { getElementById: (id) => nodes[id] || null },
    location: { origin: 'https://example.test', search },
    navigator: {},
    setTimeout,
    clearTimeout
  };
  vm.runInNewContext(src, ctx);
  ctx.fixture.setStaff({ quote: { status: 'draft', version: 1, quote_id: 'q1', draft_revision: 10 }, editable: true });
  return Object.assign({ sent, nodes }, ctx.fixture);
}

/** 假後端：和 QuoteEditor.js 一樣，每次寫入加一版，帶舊版本號的更新／刪除會被擋；扣費不看版本號 */
function fakeRevisionBackend(latencies) {
  const be = { rev: 10, lines: { A: 100, B: 200, C: 300 }, conflicts: 0, fees: 0, feeObj: { measure: 0, startup: 0, planning: 0 } };
  const staff = () => {
    const pretax = Object.values(be.lines).reduce((a, b) => a + b, 0);
    const withTax = Math.round(pretax * 1.05);
    return {
      quote: { draft_revision: be.rev, status: 'draft', quote_id: 'q1', version: 1, fees_received: Object.assign({}, be.feeObj) }, editable: true,
      totals: { pretax, with_tax: withTax, payable: Math.max(0, withTax - be.fees) },
      versions: [{ quote_id: 'q1', version: 1, status: 'draft', with_tax: withTax, payable: Math.max(0, withTax - be.fees) }]
    };
  };
  be.respond = async (body) => {
    const out = (() => {
      if (body.action === 'quote_editor_set_fees') {
        be.fees = Number((body.fees_received && body.fees_received.startup) || 0);
        be.feeObj = Object.assign({}, body.fees_received);
        be.rev += 1;
        return { success: true, staff: staff() };
      }
      if (body.draft_revision !== be.rev) {
        be.conflicts += 1;
        return { success: false, conflict: true, message: '資料已被更新，請重載', draft_revision: be.rev };
      }
      if (body.action === 'quote_editor_update_line') be.lines[body.line_id] = Number(body.unit_price);
      if (body.action === 'quote_editor_delete_line') delete be.lines[body.line_id];
      be.rev += 1;
      return { success: true, staff: staff() };
    })();
    // 後端立刻處理，回應在路上慢慢回來
    await new Promise((r) => setTimeout(r, (latencies && latencies[body.action]) || 0));
    return out;
  };
  return be;
}

test('GB-56 failed add keeps the same request_id so a retry does not create a second line', async () => {
  let failOnce = true;
  const page = loadMainWithApi('?project_no=999', async () => {
    if (failOnce) {
      failOnce = false;
      return { success: false, retryable: true, message: '系統忙碌中，請稍後再試（報價寫入鎖）' };
    }
    return { success: true, line: { line_id: 'L1' }, staff: { quote: { draft_revision: 4 } } };
  });
  await assert.rejects(page.saveGridOp(ADD_OP), /忙碌/);
  await page.saveGridOp(ADD_OP);
  assert.equal(page.sent.length, 2);
  assert.equal(page.sent[0].request_id, page.sent[1].request_id);
  const changed = loadMainWithApi('?project_no=999', async (_body, n) => {
    if (n === 1) return { success: false, retryable: true, message: '系統忙碌中，請稍後再試（報價寫入鎖）' };
    return { success: true, line: { line_id: 'L1', unit_price: 1200 }, staff: { quote: { draft_revision: 4 } } };
  });
  const first = Object.assign({}, ADD_OP, { payload: Object.assign({}, ADD_OP.payload, { unit_price: 1000 }) });
  const second = Object.assign({}, ADD_OP, { payload: Object.assign({}, ADD_OP.payload, { unit_price: 1200 }) });
  await assert.rejects(changed.saveGridOp(first), /忙碌/);
  await changed.saveGridOp(second);
  assert.notEqual(changed.sent[0].request_id, changed.sent[1].request_id);
  const back = loadMainWithApi('?project_no=999', async (_body, n) => {
    if (n === 1) return { success: false, retryable: true, message: '系統忙碌中，請稍後再試（報價寫入鎖）' };
    return { success: true, line: { line_id: 'L1' }, staff: { quote: { draft_revision: 4 } } };
  });
  const priceA = Object.assign({}, ADD_OP, { payload: Object.assign({}, ADD_OP.payload, { unit_price: 1000 }) });
  const priceB = Object.assign({}, ADD_OP, { payload: Object.assign({}, ADD_OP.payload, { unit_price: 1200 }) });
  await assert.rejects(back.saveGridOp(priceA), /忙碌/);
  await back.saveGridOp(priceB);
  await back.saveGridOp(priceA);
  assert.notEqual(back.sent[0].request_id, back.sent[2].request_id, 'changing back to the earlier price must not reuse the old request');
});

test('GB-56 unsynced local draft is offered before it replaces the server rows; restore keeps line_id', () => {
  const { ui, grid: g, host, store } = loadGridUi();
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [{ line_id: 'L1', tab: '木作工程', item: '平釘天花板', unit: '坪', qty: 3, unit_price: 3200, addons: [] }] }];
  store.setItem('qe-sheet:9901:1', JSON.stringify({
    saved_at: '2026-12-22T00:00:00.000Z',
    source_revision: 2,
    unsynced: true,
    zones: {
      zA: {
        rows: [g.blankRow({ line_id: 'L1', zone_id: 'zA', tab: '木作工程', item: '天花板改', unit: '坪', qty: 4, unit_price: 3200, dirty: true })],
        deletedLineIds: []
      }
    }
  }));
  let offered = null;
  const ctx = {
    projectNo: '9901',
    version: 1,
    restoreDecided: false,
    localOnly: false,
    editable: true,
    getZones: () => zones,
    getFees: () => ({}),
    getDraftRevision: () => 2,
    saveOp: async () => ({}),
    onRestoreOffer: (all) => { offered = all; },
    onStatus() {},
    onTotals() {}
  };
  ui.mountUnified(host, zones, ctx);
  assert.ok(offered && offered.saved_at);
  assert.equal(offered.source_revision, 2);
  const shown = ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  assert.equal(shown.item, '平釘天花板', 'before the choice, the server row stays');
  ctx.restoreDecided = true;
  ui.mountUnified(host, zones, ctx);
  const restored = ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  assert.equal(restored.line_id, 'L1');
  assert.equal(restored.item, '天花板改');

  const moved = loadGridUi();
  moved.store.setItem('qe-sheet:9901:1', JSON.stringify({
    saved_at: '2026-12-22T00:00:00.000Z',
    source_revision: 2,
    unsynced: true,
    zones: {
      zA: {
        rows: [moved.grid.blankRow({ line_id: 'L1', zone_id: 'zA', tab: '木作工程', item: '天花板改', unit: '坪', qty: 4, unit_price: 3200, dirty: true })],
        deletedLineIds: []
      }
    }
  }));
  const movedZones = [{ zone_id: 'zA', name: '客廳', lines: [{ line_id: 'L1', tab: '木作工程', item: '平釘天花板', unit: '坪', qty: 3, unit_price: 3500, customer_note: '同事改的', addons: [] }] }];
  const movedCtx = {
    projectNo: '9901', version: 1, restoreDecided: true, localOnly: false, editable: true,
    getZones: () => movedZones, getFees: () => ({}), getDraftRevision: () => 3,
    saveOp: async () => ({}), onStatus() {}, onTotals() {}
  };
  moved.ui.mountUnified(moved.host, movedZones, movedCtx);
  const kept = moved.ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  assert.equal(kept.item, '平釘天花板');
  assert.equal(Number(kept.unit_price), 3500);
  assert.equal(kept.customer_note, '同事改的');
});

test('GB-56 a failed save can be retried with the retry button path', async () => {
  const { ui, grid: g, host } = loadGridUi();
  let calls = 0;
  const { st } = mountOne(ui, g, host, async (op) => {
    calls += 1;
    if (calls === 1) {
      const err = new Error('Failed to fetch');
      err.retryable = true;
      throw err;
    }
    return { line_id: op.line_id };
  });
  const row = st.rows.find((r) => r.line_id === 'L1');
  row.qty = 5;
  row.dirty = true;
  await ui.flushNow();
  assert.equal(calls, 1);
  assert.equal(ui.getUnifiedState().rows.find((r) => r.line_id === 'L1').dirty, true);
  ui.retryFailedSave();
  await ui.flushNow();
  assert.equal(calls, 2);
  assert.equal(ui.getUnifiedState().rows.find((r) => r.line_id === 'L1').dirty, false);
});

test('GB-56 while the restore question is open, the table stays locked and the local draft is not overwritten', () => {
  const { ui, grid: g, host, store } = loadGridUi();
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [{ line_id: 'L1', tab: '木作工程', item: '平釘天花板', unit: '坪', qty: 3, unit_price: 3200, addons: [] }] }];
  const draftKey = 'qe-sheet:9901:1';
  store.setItem(draftKey, JSON.stringify({
    saved_at: '2026-12-22T00:00:00.000Z',
    source_revision: 2,
    unsynced: true,
    zones: {
      zA: {
        rows: [g.blankRow({ line_id: 'L1', zone_id: 'zA', tab: '木作工程', item: '天花板改', unit: '坪', qty: 4, unit_price: 3200, dirty: true })],
        deletedLineIds: []
      }
    }
  }));
  let pending = true;
  const ctx = {
    projectNo: '9901',
    version: 1,
    restoreDecided: false,
    localOnly: false,
    editable: false,
    isRestoreChoicePending: () => pending,
    getZones: () => zones,
    getFees: () => ({}),
    saveOp: async () => ({}),
    onRestoreOffer() {},
    onStatus() {},
    onTotals() {}
  };
  ui.mountUnified(host, zones, ctx);
  assert.match(host.innerHTML, /disabled/);
  const shown = ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  shown.item = '問的時候打的字';
  shown.dirty = true;
  ui.persistDraft();
  const kept = JSON.parse(store.getItem(draftKey));
  assert.equal(kept.zones.zA.rows[0].item, '天花板改', 'typing during the question must not replace the saved draft');
});

test('GB-56 current version: a fee typed but not saved yet is not wiped by a reply to another save', async () => {
  const be = fakeRevisionBackend();
  const page = loadMainGb50('?project_no=9997', be.respond);
  page.nodes.feeMeasure.value = '5000';
  page.nodes.feeMeasure.oninput();
  await page.saveGridOp({ type: 'delete', line_id: 'A' });
  assert.equal(String(page.nodes.feeMeasure.value), '5000', 'still on screen after the delete reply');
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(Number(be.feeObj.measure), 5000, 'the automatic fee save then stores it');
});

test('GB-56 current version: a fee save that hits a conflict shows the reload message', async () => {
  const be = fakeRevisionBackend();
  const page = loadMainGb50('?project_no=9997', async (body) => {
    if (body.action === 'quote_editor_set_fees') {
      return { success: false, conflict: true, message: '資料已被更新，請重載', draft_revision: be.rev };
    }
    return be.respond(body);
  });
  page.nodes.feeMeasure.value = '1200';
  await page.saveFees(true);
  assert.match(page.nodes.statusLine.textContent, /別人剛改過/);
});

test('GB-56 current version: a fee save that overlaps a line save waits in line, so the delete is saved', async () => {
  const be = fakeRevisionBackend({ quote_editor_set_fees: 30 });
  const page = loadMainGb50('?project_no=9997', be.respond);
  const results = await Promise.allSettled([
    page.saveFees(true),
    page.saveGridOp({ type: 'delete', line_id: 'A' })
  ]);
  assert.equal(be.conflicts, 0);
  assert.equal(results[1].status, 'fulfilled');
  assert.equal('A' in be.lines, false, 'the delete reached the backend');
});

test('GB-56 restore question blocks send and copy, and a fee save does not claim every row is synced', async () => {
  const be = fakeRevisionBackend();
  const page = loadMainGb50('?project_no=9997', be.respond);
  page.setRestorePending(true);
  await page.sendQuote();
  assert.match(page.nodes.statusLine.textContent, /請先選要恢復還是放棄/);
  assert.equal(page.sent.some((body) => body.action === 'quote_editor_send'), false);
  await page.newVersion();
  assert.match(page.nodes.statusLine.textContent, /請先選要恢復還是放棄/);
  await page.approveQuote();
  assert.match(page.nodes.statusLine.textContent, /請先選要恢復還是放棄/);
  assert.equal(page.sent.some((body) => body.action === 'quote_editor_approve'), false);
  page.setRestorePending(false);

  page.ui.hasUnsyncedLocal = () => true;
  await page.saveFees(true);
  assert.match(page.nodes.syncState.textContent, /未同步草稿/);
});

test('GB-50 trial: fee saves and line saves go one after another with the newest revision, so nothing is refused and the delete is saved', async () => {
  const be = fakeRevisionBackend({ quote_editor_set_fees: 30, quote_editor_update_line: 10 });
  const page = loadMainGb50('?project_no=9997&trial=edit', be.respond);
  await Promise.all([
    page.saveFees(true),
    page.saveGridOp({ type: 'update', line_id: 'B', payload: { item: 'x', unit: '式', qty: 1, unit_price: 250, tab: '木作工程' } }),
    page.saveGridOp({ type: 'delete', line_id: 'A' }),
    page.saveFees(true)
  ]);
  assert.equal(be.conflicts, 0);
  assert.equal('A' in be.lines, false, 'the delete reached the backend');
  assert.equal(be.lines.B, 250);
  assert.equal(page.getStaff().quote.draft_revision, be.rev, 'the page ends on the backend revision');
  assert.deepEqual(page.sent.map((b) => b.action), [
    'quote_editor_set_fees', 'quote_editor_update_line', 'quote_editor_delete_line', 'quote_editor_set_fees'
  ], 'requests leave in the order they were asked');
});

test('GB-50 trial: a real conflict still shows the reload message and keeps showing it after a later fee save', async () => {
  const be = fakeRevisionBackend();
  const page = loadMainGb50('?project_no=9997&trial=edit', be.respond);
  be.rev += 1; // 別人在這台不知道的時候改了一次
  await assert.rejects(page.saveGridOp({ type: 'delete', line_id: 'A' }), /別人剛改過/);
  assert.match(page.nodes.statusLine.textContent, /別人剛改過/);
  await page.saveFees(true);
  assert.match(page.nodes.statusLine.textContent, /別人剛改過/, 'a fee save must not hide the warning');
});

test('GB-50 the catalog request only carries the overlay flag on the trial link', () => {
  const plain = loadMainGb50('?project_no=9997', async () => ({ success: true }));
  assert.deepEqual(plainJson(plain.catalogOpts_({ all: true })), { all: true });
  const trial = loadMainGb50('?project_no=9997&trial=edit', async () => ({ success: true }));
  assert.deepEqual(plainJson(trial.catalogOpts_({ all: true })), { all: true, overlay: true });
  assert.match(accountingApiSrc, /catalogBody\.catalog_overlay = true/);
});

test('GB-50 Excel export: customer-safe rows with totals; formulas and quotes are escaped', () => {
  const page = loadMainGb50('?project_no=9997', async () => ({ success: true }));
  const print = {
    project_no: '9997',
    zones: [{
      name: '客廳', zone_subtotal: 1500,
      lines: [
        { item: '電視牆', tab: '木作工程', unit: '式', qty: 1, amount: 1000, note: '含"燈"，不含櫃', addons: [{ item: '抽屜', unit: '組', qty: 1, amount: 500 }] },
        { item: '=HYPERLINK("x")', tab: '雜項', unit: '式', qty: 1, amount: 0 }
      ]
    }],
    totals: { pretax: 147460, tax: 7373, with_tax: 154833, payable: 154833 },
    fees_received: { measure: 0, startup: 0, planning: 0 }
  };
  const rows = page.buildPrintRows_(print);
  const csv = page.rowsToCsv_(rows);
  assert.match(csv, /^"空間","工種","項目","單位","數量","金額","說明"/);
  assert.match(csv, /"含""燈""，不含櫃"/);
  assert.match(csv, /"　加購：抽屜"/);
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/, 'a leading = is neutralised');
  assert.match(csv, /"含稅總計","","","154833"/);
  assert.equal(/unit_price|單價/.test(csv), false, 'no unit price column');
  const tsv = page.rowsToTsv_(rows);
  assert.equal(tsv.split('\n')[0], '空間\t工種\t項目\t單位\t數量\t金額\t說明');
  assert.match(tsv, /\t'=HYPERLINK\("x"\)\t/, 'the copied table neutralises formulas too');
  ['+1', '-1', '@x'].forEach((bad) => assert.equal(page.rowsToTsv_([[bad]]), "'" + bad));
});

test('GB-50 the unit list has 車 工 座 迴 盞 and a catalog item without a price takes a typed price without a reason', () => {
  const m = gridUiSrc.match(/var DEFAULT_UNITS = \[([^\]]*)\]/);
  assert.ok(m);
  ['車', '工', '座', '迴', '盞'].forEach((u) => assert.ok(m[1].indexOf("'" + u + "'") >= 0, u));
  const pending = grid.blankRow({ item: '完工細清', unit: '式', qty: 1, unit_price: 3500, catalog_key: '雜項::完工細清', catalog_price: 0 });
  assert.equal(grid.autosavePlan([pending], { defaultZoneId: 'zA' }).ops[0].type, 'add', 'no reason needed to fill in a price');
  const priced = grid.blankRow({ item: '抽屜組-標準', unit: '組', qty: 1, unit_price: 900, catalog_key: '木作工程::抽屜組-標準', catalog_price: 1200 });
  assert.equal(grid.autosavePlan([priced], { defaultZoneId: 'zA' }).ops[0].type, 'blocked', 'a real price change still needs a reason');
});

test('GB-50 trial: a row the backend refuses does not stop a delete or the other rows from being saved', async () => {
  for (const trial of [true, false]) {
    const be = fakeKeyedBackend();
    const refuse = (op) => {
      if (op.type === 'update' && op.line_id === 'L1') {
        const err = new Error('數量不可超過 9999');
        err.rejected = true;
        throw err;
      }
    };
    const baseSave = be.saveOp;
    be.saveOp = async (op) => { refuse(op); return baseSave(op); };
    be.lines = [
      { line_id: 'L1', zone_id: 'zA', tab: '木作工程', item: '甲', unit: '式', qty: 1, unit_price: 100 },
      { line_id: 'L2', zone_id: 'zA', tab: '木作工程', item: '乙', unit: '式', qty: 1, unit_price: 200 },
      { line_id: 'L3', zone_id: 'zA', tab: '木作工程', item: '丙', unit: '式', qty: 1, unit_price: 300 }
    ];
    const { ui, statuses } = mountTrial(be, trial);
    const st = ui.getUnifiedState();
    st.rows.find((r) => r.line_id === 'L1').qty = 99999;
    st.rows.find((r) => r.line_id === 'L1').dirty = true;
    st.rows.find((r) => r.line_id === 'L3').unit_price = 350;
    st.rows.find((r) => r.line_id === 'L3').dirty = true;
    st.rows.find((r) => r.line_id === 'L3').price_override_reason = '現場加料';
    st.rows = st.rows.filter((r) => r.line_id !== 'L2');
    st.deletedByZone.zA = ['L2'];
    await ui.flushNow();
    const deleted = be.calls.some((c) => c.type === 'delete' && c.line_id === 'L2');
    const thirdSaved = be.lines.find((l) => l.line_id === 'L3');
    if (trial) {
      assert.equal(deleted, true, 'the delete goes out first');
      assert.equal(Number(thirdSaved.unit_price), 350, 'the next row is still saved');
      assert.match(statuses[statuses.length - 1].msg, /9999/, 'the refusal is still reported');
      assert.equal(statuses[statuses.length - 1].kind, 'err');
    } else {
      assert.equal(deleted, false, 'current version stops at the first refused row (unchanged)');
    }
  }
});

test('GB-50 trial: right after each save the version list shows the new amount (line edit, delete and fee save)', async () => {
  const be = fakeRevisionBackend();
  const page = loadMainGb50('?project_no=9997&trial=edit', be.respond);
  const shown = () => {
    const html = page.nodes.versionsBox.innerHTML;
    const cells = [...html.matchAll(/<td>([^<]*)<\/td>/g)].map((m) => m[1]);
    return { withTax: String(cells[2]).replace(/[^0-9]/g, ''), payable: String(cells[3]).replace(/[^0-9]/g, '') };
  };
  const fmt = (n) => String(n);
  await page.saveGridOp({ type: 'update', line_id: 'B', payload: { item: 'x', unit: '式', qty: 1, unit_price: 1000, tab: '木作工程' } });
  assert.equal(be.lines.B, 1000);
  let withTax = Math.round((100 + 1000 + 300) * 1.05);
  assert.match(shown().withTax, new RegExp(String(withTax)), 'after an edit');

  await page.saveGridOp({ type: 'delete', line_id: 'A' });
  withTax = Math.round((1000 + 300) * 1.05);
  assert.match(shown().withTax, new RegExp(String(withTax)), 'after a delete');
  assert.match(shown().payable, new RegExp(String(withTax)));

  page.nodes.feeStartup.value = '500';
  await page.saveFees(true);
  assert.match(shown().payable, new RegExp(String(withTax - 500)), 'a fee save moves the 應付 column at once');
  assert.match(shown().withTax, new RegExp(String(withTax)));
  void fmt;
});

test('GB-50 duplicate rows: when the first reply is lost and the page sends the add again, only the row key stops a second row', async () => {
  const run = async (search) => {
    const saved = [];
    let first = true;
    const page = loadMainGb50(search, async (body) => {
      if (body.action !== 'quote_editor_add_line') return { success: true };
      const key = body.client_line_key;
      if (!(key && saved.some((l) => l.key === key))) saved.push({ item: body.item, key });
      if (first) { first = false; return { __status: 503 }; }
      return { success: true, duplicate: !!key, line: { line_id: 'L' + saved.length }, zone_id: 'zA' };
    });
    const op = {
      type: 'add', row_id: 'r1', zone_id: 'zA', client_line_key: 'ck_衣櫃_0123456789',
      payload: { custom: true, item: '衣櫃', unit: '尺', tab: '木作工程', qty: 4, unit_price: 6100 }
    };
    op.client_line_key = 'ck_0123456789abcdef';
    try { await page.saveGridOp(op); } catch (err) {
      // 報價寫入遇到網頁錯誤不再自動重送。頁面稍後用同一個列編號再送。
      await page.saveGridOp(op);
    }
    return saved.length;
  };
  assert.equal(await run('?project_no=9997'), 1, 'current version: the repeat keeps the key, so the backend writes the cabinet once');
  assert.equal(await run('?project_no=9997&trial=edit'), 1, 'trial: the same key makes the repeat harmless');
});

test('GB-50 trial: a fee save waiting behind another write sends what was typed, not what the earlier reply put back', async () => {
  const be = fakeRevisionBackend({ quote_editor_delete_line: 30 });
  const page = loadMainGb50('?project_no=9997&trial=edit', be.respond);
  page.nodes.feeMeasure.value = '5000';
  const del = page.saveGridOp({ type: 'delete', line_id: 'A' });
  const fees = page.saveFees(true);
  await Promise.all([del, fees]);
  assert.equal(Number(be.feeObj.measure), 5000, 'the 5000 measuring fee is saved, not silently turned into 0');
  assert.equal(String(page.nodes.feeMeasure.value), '5000');
});

test('GB-50 trial: a fee typed but not saved yet is not wiped by a reply to another save', async () => {
  const be = fakeRevisionBackend();
  const page = loadMainGb50('?project_no=9997&trial=edit', be.respond);
  page.nodes.feeMeasure.value = '5000';
  page.nodes.feeMeasure.oninput();
  await page.saveGridOp({ type: 'delete', line_id: 'A' });
  assert.equal(String(page.nodes.feeMeasure.value), '5000', 'still on screen after the delete reply');
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(Number(be.feeObj.measure), 5000, 'the automatic fee save then stores it');
  assert.equal(String(page.nodes.feeMeasure.value), '5000');
  await page.saveGridOp({ type: 'delete', line_id: 'B' });
  assert.equal(String(page.nodes.feeMeasure.value), '5000', 'once saved, replies show the saved value');
});

// ---- GB-50 第二輪 ----

function pendingRow(g, item, unit) {
  return g.blankRow({
    zone_id: 'zA', tab: '雜項', item, unit, qty: 1, unit_price: 0,
    catalog_key: '雜項::' + item, catalog_price: 0, custom: false, dirty: true
  });
}

test('GB-50 R2 trial: unpriced rows save at 0 and do not hold back the other rows; the current version still says 缺單價', async () => {
  for (const trial of [true, false]) {
    const be = fakeKeyedBackend();
    const { ui, grid: g, statuses } = mountTrial(be, trial);
    ui.getUnifiedState().rows.splice(0, 0,
      pendingRow(g, '完工細清', '坪'), pendingRow(g, '搬運', '式'), cabinetRow(g, 2));
    await ui.flushNow();
    const saved = be.lines.map((l) => l.item).sort();
    const last = statuses[statuses.length - 1];
    if (trial) {
      assert.deepEqual(saved, ['完工細清', '搬運', '開門高衣櫃-D60H240內'].sort());
      assert.equal(g.incompleteMessage(ui.getUnifiedState().rows), '');
      assert.match(last.msg, /已自動暫存（2 列待定價/);
      assert.equal(last.kind, 'ok');
    } else {
      assert.deepEqual(saved, ['開門高衣櫃-D60H240內'], 'the other row is saved; unpriced rows wait as before');
      assert.match(last.msg, /缺單價/);
    }
  }
});

test('GB-50 R2 trial: an unpriced row gets its first price without a reason; changing a real price still needs one', () => {
  const g = grid;
  g.setAllowZeroPrice(true);
  const pend = g.blankRow({ item: '床架', unit: '組', qty: 1, unit_price: 18000, saved_unit_price: 0, line_id: 'L1', dirty: true, catalog_key: '木作工程::床架', catalog_price: 0 });
  assert.deepEqual(g.autosavePlan([pend], { defaultZoneId: 'zA' }).ops.map((o) => o.type).filter((t) => t === 'update' || t === 'blocked'), ['update']);
  const real = g.blankRow({ item: '床架', unit: '組', qty: 1, unit_price: 17000, saved_unit_price: 18000, line_id: 'L1', dirty: true, catalog_key: '木作工程::床架', catalog_price: 0 });
  assert.deepEqual(g.autosavePlan([real], { defaultZoneId: 'zA' }).ops.map((o) => o.type).filter((t) => t === 'update' || t === 'blocked'), ['blocked']);
  const typing = g.blankRow({ item: '自己打的', unit: '式', qty: 1, unit_price: '', custom: true });
  assert.match(g.incompleteMessage([typing]), /缺單價/, 'a custom row with no price typed yet still waits');
  g.setAllowZeroPrice(false);
  assert.match(g.incompleteMessage([g.blankRow({ item: '床架', unit: '組', qty: 1, unit_price: 0, catalog_key: '木作工程::床架', catalog_price: 0 })]), /缺單價/);
});

test('GB-50 R2 the trial link accepts price 0 and passes back the qty the backend saved; the 1.5 尺 rule is not switched off', async () => {
  const trial = loadMainWithApi('?project_no=999&trial=edit', async () => ({ success: true, line: { line_id: 'L1', qty: 1.5 } }));
  const out = await trial.saveGridOp(ADD_OP);
  assert.equal(trial.sent[0].allow_zero_price, true);
  assert.equal('keep_qty' in trial.sent[0], false);
  assert.equal(out.server_qty, 1.5);
  const plain = loadMainWithApi('?project_no=999', async () => ({ success: true, line: { line_id: 'L1' } }));
  await plain.saveGridOp(ADD_OP);
  assert.equal('allow_zero_price' in plain.sent[0], false);
  assert.equal('keep_qty' in plain.sent[0], false);

  const upd = { type: 'update', line_id: 'B', payload: { item: '開門高櫃', unit: '尺', qty: 1, unit_price: 5200, tab: '系統櫃' } };
  const t2 = loadMainGb50('?project_no=9997&trial=edit', fakeRevisionBackend().respond);
  await t2.saveGridOp(upd);
  assert.equal(t2.sent[0].allow_zero_price, true);
  assert.equal('keep_qty' in t2.sent[0], false);
  assert.equal(t2.sent[0].qty, 1);
});

/** 假後端照公司計價規則：櫃子單位尺、未滿 1.5 尺以 1.5 尺存，並在回應帶實存數量 */
function clampingBackend() {
  const be = fakeKeyedBackend();
  const save = be.saveOp;
  be.saveOp = async (op) => {
    if ((op.type === 'add' || op.type === 'update') && op.payload && op.payload.unit === '尺' && /櫃/.test(op.payload.item || '')) {
      const q = Number(op.payload.qty);
      if (q > 0 && q < 1.5) op = Object.assign({}, op, { payload: Object.assign({}, op.payload, { qty: 1.5 }) });
    }
    const res = await save(op);
    const line = be.lines.find((l) => l.line_id === res.line_id);
    return Object.assign({}, res, line ? { server_qty: line.qty } : {});
  };
  return be;
}

test('GB-50 R2 trial: a 系統櫃 cabinet typed as 1 shows 1.5 after saving, with the 基本尺 hint, and the 9997 gap is gone (screen subtotal = total)', async () => {
  const be = clampingBackend();
  const { ui, grid: g, ctx, host } = mountTrial(be, true);
  const totals = [];
  ctx.onTotals = (t) => totals.push(t);
  const wardrobe = g.blankRow({ zone_id: 'zA', tab: '木作工程', item: '衣櫃', unit: '式', qty: 1, unit_price: 352660, custom: true, dirty: true });
  const cab = g.blankRow({ zone_id: 'zA', tab: '系統櫃', item: '開門高櫃-D40H240內', unit: '尺', qty: 1, unit_price: 5200, catalog_key: '系統櫃::開門高櫃-D40H240內', catalog_price: 5200, custom: false, is_cabinet: true, dirty: true });
  ui.getUnifiedState().rows.splice(0, 0, wardrobe, cab);
  await ui.flushNow();

  const row = ui.getUnifiedState().rows.find((r) => r.item === '開門高櫃-D40H240內');
  assert.equal(row.qty, 1.5, 'the screen shows what was saved');
  assert.equal(row.amount, 7800);
  assert.equal(row.dirty, false, 'not sent again');
  const html = host.innerHTML;
  assert.ok(html.includes('data-qty-hint-for="' + row.row_id + '">未滿基本尺，以 1.5 尺計</div>'), 'the row has a hint');
  assert.ok(html.includes('data-row-id="' + row.row_id + '" data-field="qty" aria-label="數量" value="1.5"'), 'the qty cell shows 1.5');

  const screenSum = ui.getUnifiedState().rows.reduce((a, r) => a + (String(r.item || '').trim() ? Number(r.amount) || 0 : 0), 0);
  assert.equal(be.pretax(), 360460, 'what the backend totals');
  assert.equal(screenSum, 360460, 'screen subtotal equals the total (was 357,860 vs 360,460)');
  assert.equal(totals[totals.length - 1].pretax, be.pretax());
  assert.equal(be.calls.filter((c) => c.type === 'update').length, 0, 'adopting the saved qty does not write again');

  // another save keeps the hint; typing a new qty drops it
  be.ui.syncUnifiedFromServer(be.zones(), be.ctx);
  const again = ui.getUnifiedState().rows.find((r) => r.item === '開門高櫃-D40H240內');
  assert.equal(again.qty_min_applied, true);
  assert.equal(g.qtyMinHint(again), '未滿基本尺，以 1.5 尺計');
});

test('GB-50 R2 the current version (no trial link) keeps its old behaviour: the typed qty stays on screen', async () => {
  const be = clampingBackend();
  const { ui, grid: g } = mountTrial(be, false);
  ui.getUnifiedState().rows.splice(0, 0, g.blankRow({ zone_id: 'zA', tab: '木作工程', item: '開門高櫃-D40H240內', unit: '尺', qty: 1, unit_price: 5200, catalog_key: 'k', catalog_price: 5200, custom: false, is_cabinet: true, dirty: true }));
  await ui.flushNow();
  assert.equal(be.lines[0].qty, 1.5);
  assert.equal(Number(ui.getUnifiedState().rows.find((r) => r.item).qty), 1);
});

test('GB-50 R2 PDF and Excel exports never show cost, vendor price, unit price or internal notes, even if the data carries them', () => {
  const page = loadMainGb50('?project_no=9997', async () => ({ success: true }));
  const print = {
    project_no: '9997',
    zones: [{
      name: '主臥', zone_subtotal: 5200,
      lines: [
        { item: '開門高櫃', tab: '系統櫃', unit: '尺', qty: 1, amount: 5200, cost_unit: 3111, vendor_price: 3222, unit_price: 5200, internal_note: '內部成本筆記', addons: [] },
        { item: '床架', tab: '木作工程', unit: '組', qty: 1, amount: 0, cost_unit: 4333, internal_note: '等報價', addons: [] }
      ]
    }],
    totals: { pretax: 5200, tax: 260, with_tax: 5460, payable: 5460 },
    fees_received: { measure: 0, startup: 0, planning: 0 }
  };
  const csv = page.rowsToCsv_(page.buildPrintRows_(print));
  const html = page.buildPrintHtml_(print);
  [csv, html].forEach((out) => {
    ['3111', '3222', '4333', '內部成本筆記', '等報價', 'cost', 'vendor', '單價'].forEach((bad) => {
      assert.equal(out.includes(bad), false, bad);
    });
    assert.ok(out.includes('床架'), 'the unpriced row is still exported');
  });
});

test('GB-50 R3 reload drops leftover trade-only rows (the blank 水電工程 row with no space) but keeps typed and saved rows', async () => {
  const { grid: g } = loadGridUi();
  const shell = g.blankRow({ tab: '水電工程', dirty: true });
  const shellUnit = g.blankRow({ zone_id: 'zA', unit: '式', dirty: true });
  const typed = g.blankRow({ zone_id: 'zA', item: '測試', dirty: true });
  const saved = g.blankRow({ zone_id: 'zA', tab: '水電工程', line_id: 'L1' });
  const blank = g.blankRow();
  assert.equal(g.isShellRow(shell), true);
  assert.equal(g.isShellRow(shellUnit), true);
  assert.equal(g.isShellRow(typed), false);
  assert.equal(g.isShellRow(saved), false);
  assert.equal(g.isShellRow(blank), false);
  const kept = g.dropShellRows([shell, typed, shellUnit, saved, blank]);
  assert.deepEqual(kept.map((r) => r.row_id), [typed.row_id, saved.row_id, blank.row_id]);
});

test('GB-50 R3 mounting from storage: a draft with a trade-only row shows only the saved row and one trailing blank', () => {
  const be = fakeKeyedBackend();
  be.lines.push({ line_id: 'L1', item: '衣櫃', unit: '式', qty: 1, unit_price: 25000, tab: '木作工程' });
  const first = mountTrial(be, true);
  first.ui.getUnifiedState().rows.splice(1, 0, first.grid.blankRow({ tab: '水電工程', dirty: true }));
  first.ui.persistDraft();
  first.ui.mountUnified(first.host, be.zones(), first.ctx, null);
  const shown = first.ui.getUnifiedState().rows;
  assert.equal(shown.filter((r) => r.tab === '水電工程').length, 0, 'the leftover row is gone after reload');
  assert.equal(shown.filter((r) => r.item).length, 1);
  assert.equal(shown.filter((r) => first.grid.isBlank(r)).length, 1);
});

// ---- GB-50 第四輪：重新載入後也要有標籤與提示 ----

function savedZones() {
  return [{
    zone_id: 'zA', name: '主臥',
    lines: [
      { line_id: 'L1', tab: '木作工程', item: '床架', unit: '組', qty: 1, unit_price: 0, amount: 0, price_pending: true, catalog_key: '木作工程::床架', custom: false, addons: [] },
      { line_id: 'L2', tab: '系統櫃', item: '開門高櫃-D40H240內', unit: '尺', qty: 1.5, unit_price: 5200, amount: 7800, is_cabinet: true, qty_min_applied: true, qty_min: 1.5, price_pending: false, catalog_key: '系統櫃::開門高櫃-D40H240內', custom: false, addons: [] },
      { line_id: 'L3', tab: '系統櫃', item: '開門矮櫃', unit: '尺', qty: 1.5, unit_price: 4000, amount: 6000, is_cabinet: true, qty_min_applied: false, qty_min: 1.5, price_pending: false, custom: true, addons: [] }
    ]
  }];
}

test('GB-50 R4 reload: saved lines come back with the 待定價 tag and the 未滿基本尺 hint (from the stored marks), not just in the session that saved them', () => {
  for (const trial of [true, false]) {
    const loaded = loadGridUi();
    const statuses = [];
    const ctx = reviewCtx(savedZones(), async () => ({}), statuses, { trialEdit: trial, getZones: () => savedZones() });
    loaded.ui.mountUnified(loaded.host, savedZones(), ctx, null);
    const rows = loaded.ui.getUnifiedState().rows;
    const bed = rows.find((r) => r.item === '床架');
    const cab = rows.find((r) => r.item === '開門高櫃-D40H240內');
    const exact = rows.find((r) => r.item === '開門矮櫃');
    const html = loaded.host.innerHTML;
    assert.equal(html.includes('data-pending-for="' + bed.row_id + '"'), trial, 'pending tag only on the trial link');
    assert.equal(html.includes('data-pending-for="' + cab.row_id + '"'), false, 'a priced row has no tag');
    assert.ok(html.includes('data-qty-hint-for="' + cab.row_id + '">未滿基本尺，以 1.5 尺計</div>'), 'the hint comes back after reload');
    assert.ok(html.includes('data-qty-hint-for="' + exact.row_id + '"></div>'), 'a typed 1.5 has no hint');
    assert.equal(loaded.grid.qtyMinHint(Object.assign({}, cab, { qty: 4 })), '', 'once the qty is changed the hint goes away');
  }
});

function staffFromFees(be) {
  return {
    quote: {
      draft_revision: be.rev, status: 'draft', quote_id: 'q1', version: 1,
      fees_received: Object.assign({}, be.feeObj), zones: []
    },
    editable: true,
    totals: {},
    versions: []
  };
}

function loadPageWithFees(be) {
  return loadMainGb50('?project_no=9997', async (body) => {
    if (body.action === 'quote_editor_get') return { success: true, staff: staffFromFees(be) };
    if (body.action === 'quote_editor_catalog') return { success: true, tabs: [], items: [] };
    return be.respond(body);
  });
}

test('GB-56 reload keeps a colleague fee this computer did not edit, then saves the local fee with that new value', async () => {
  const be = fakeRevisionBackend();
  be.feeObj = { measure: 100, startup: 200, planning: 50 };
  const page = loadPageWithFees(be);
  assert.equal(await page.refresh(), true);
  assert.equal(String(page.nodes.feeMeasure.value), '100');
  assert.equal(String(page.nodes.feeStartup.value), '200');

  page.nodes.feeStartup.value = '300';
  page.nodes.feeStartup.oninput();
  be.feeObj.measure = 150;
  be.rev += 1;

  assert.equal(await page.refresh(), true);
  assert.equal(String(page.nodes.feeMeasure.value), '150', 'the untouched fee follows the colleague');
  assert.equal(String(page.nodes.feeStartup.value), '300', 'the fee typed on this computer stays');
  const feeSaves = page.sent.filter((body) => body.action === 'quote_editor_set_fees');
  assert.ok(feeSaves.length >= 1, 'the local fee is saved after the reload');
  const last = feeSaves[feeSaves.length - 1];
  assert.equal(Number(last.fees_received.measure), 150);
  assert.equal(Number(last.fees_received.startup), 300);
  assert.equal(Number(be.feeObj.measure), 150, 'saving the local fee must not write the old measure back');
});

test('GB-56 reload stops when the same fee was changed on both sides', async () => {
  const be = fakeRevisionBackend();
  be.feeObj = { measure: 100, startup: 200, planning: 50 };
  const page = loadPageWithFees(be);
  assert.equal(await page.refresh(), true);

  page.nodes.feeStartup.value = '300';
  page.nodes.feeStartup.oninput();
  be.feeObj.startup = 400;
  be.rev += 1;

  assert.equal(await page.refresh(), true);
  assert.equal(String(page.nodes.feeStartup.value), '300', 'the number on screen stays for the person to check');
  assert.equal(page.sent.some((body) => body.action === 'quote_editor_set_fees'), false, 'do not auto-save over the colleague');
  assert.equal(Number(be.feeObj.startup), 400);
  assert.match(page.nodes.statusLine.textContent, /同一筆扣費/);
  assert.match(page.nodes.syncState.textContent, /未同步草稿/);
  assert.match(page.nodes.statusLine.textContent, /同事是 400/);

  page.nodes.feePlanning.value = '80';
  page.nodes.feePlanning.oninput();
  await page.saveFees(true);
  assert.equal(page.sent.some((body) => body.action === 'quote_editor_set_fees'), false, 'editing another fee must not auto-save the conflicted one');
  assert.equal(Number(be.feeObj.startup), 400);
});

test('GB-56 first load uses the server fee even if the browser filled an old number back in', async () => {
  const be = fakeRevisionBackend();
  be.feeObj = { measure: 150, startup: 200, planning: 50 };
  const page = loadPageWithFees(be);
  page.nodes.feeMeasure.value = '100';
  assert.equal(await page.refresh(), true);
  assert.equal(String(page.nodes.feeMeasure.value), '150');
});

test('GB-56 clearing a fee, saving it, then reloading does not later overwrite a colleague fee with 0', async () => {
  const be = fakeRevisionBackend();
  be.feeObj = { measure: 100, startup: 200, planning: 50 };
  const page = loadPageWithFees(be);
  assert.equal(await page.refresh(), true);

  page.nodes.feeMeasure.value = '';
  page.nodes.feeMeasure.oninput();
  await page.saveFees(true);
  assert.equal(Number(be.feeObj.measure), 0);
  assert.equal(String(page.nodes.feeMeasure.value), '0');

  be.feeObj.measure = 3000;
  be.rev += 1;
  assert.equal(await page.refresh(), true);
  assert.equal(String(page.nodes.feeMeasure.value), '3000', 'a cleared fee that was already saved follows the colleague');

  page.nodes.feeStartup.value = '250';
  page.nodes.feeStartup.oninput();
  await page.saveFees(true);
  assert.equal(Number(be.feeObj.measure), 3000, 'saving another fee must not write the cleared 0 back');
  assert.equal(Number(be.feeObj.startup), 250);
});

test('GB-56 typing a fee before the first load finishes does not save the other fees as 0', async () => {
  const be = fakeRevisionBackend();
  be.feeObj = { measure: 150, startup: 200, planning: 50 };
  const page = loadMainGb50('?project_no=9997', async (body) => {
    if (body.action === 'quote_editor_get') {
      await new Promise((r) => setTimeout(r, 40));
      return { success: true, staff: staffFromFees(be) };
    }
    if (body.action === 'quote_editor_catalog') return { success: true, tabs: [], items: [] };
    if (body.action === 'quote_editor_set_fees' && body.draft_revision !== be.rev) {
      return { success: false, conflict: true, message: '資料已被更新，請重載', draft_revision: be.rev };
    }
    return be.respond(body);
  });
  page.setStaff(null);
  const loading = page.refresh();
  page.nodes.feeStartup.value = '300';
  page.nodes.feeStartup.oninput();
  await page.saveFees(true);
  assert.equal(page.sent.some((body) => body.action === 'quote_editor_set_fees'), false, 'do not save fees before the first load');
  assert.equal(await loading, true);
  assert.equal(String(page.nodes.feeMeasure.value), '150', 'an untouched fee is filled from the server');
  assert.equal(String(page.nodes.feeStartup.value), '300', 'the fee typed during load stays');
  assert.equal(String(page.nodes.feePlanning.value), '50');
  assert.equal(Number(be.feeObj.measure), 150, 'loading must not write the default 0 over the server fee');
  assert.equal(Number(be.feeObj.startup), 300);
  assert.equal(Number(be.feeObj.planning), 50);
});

test('GB-56 a fee save conflict then reload keeps the colleague fee this computer did not edit', async () => {
  const be = fakeRevisionBackend();
  be.feeObj = { measure: 100, startup: 200, planning: 50 };
  const page = loadMainGb50('?project_no=9997', async (body) => {
    if (body.action === 'quote_editor_get') return { success: true, staff: staffFromFees(be) };
    if (body.action === 'quote_editor_catalog') return { success: true, tabs: [], items: [] };
    if (body.action === 'quote_editor_set_fees' && Number(body.draft_revision) !== Number(be.rev)) {
      be.conflicts += 1;
      return { success: false, conflict: true, message: '資料已被更新，請重載', draft_revision: be.rev };
    }
    return be.respond(body);
  });
  assert.equal(await page.refresh(), true);

  page.nodes.feeStartup.value = '300';
  page.nodes.feeStartup.oninput();
  be.feeObj.measure = 150;
  be.rev += 1;
  await page.saveFees(true);
  assert.equal(be.conflicts, 1);
  assert.equal(Number(be.feeObj.measure), 150);

  assert.equal(await page.refresh(), true);
  assert.equal(String(page.nodes.feeMeasure.value), '150', 'the untouched fee follows the colleague after the conflict');
  assert.equal(String(page.nodes.feeStartup.value), '300');
  await page.saveFees(false);
  assert.equal(Number(be.feeObj.measure), 150, 'saving the local fee must not write the old measure back');
  assert.equal(Number(be.feeObj.startup), 300);
});

test('GB-56 while the restore question is open, fees and a new space are not saved', async () => {
  const be = fakeRevisionBackend();
  be.feeObj = { measure: 100, startup: 200, planning: 50 };
  const page = loadPageWithFees(be);
  assert.equal(await page.refresh(), true);
  page.setRestorePending(true);
  page.nodes.feeStartup.value = '300';
  page.nodes.feeStartup.oninput();
  await page.saveFees(true);
  await page.addZone();
  assert.equal(page.sent.some((body) => body.action === 'quote_editor_set_fees'), false);
  assert.equal(page.sent.some((body) => body.action === 'quote_editor_add_zone'), false);
  assert.match(page.nodes.statusLine.textContent, /請先選要恢復還是放棄/);
  page.setRestorePending(false);
});

test('GB-56 after a row save finishes, the sync state settles on 已同步', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const states = [];
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [{ line_id: 'L1', tab: '木作工程', item: '平釘天花板', unit: '坪', qty: 3, unit_price: 3200, addons: [] }] }];
  const ctx = reviewCtx(zones, async (op) => ({ line_id: op.line_id }), null, {
    onSyncState: (state) => { states.push(state); }
  });
  const row = g.blankRow({ line_id: 'L1', zone_id: 'zA', tab: '木作工程', item: '平釘天花板', unit: '坪', qty: 3, unit_price: 3200, dirty: false });
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank([row]));
  const edited = ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  edited.qty = 4;
  edited.dirty = true;
  await ui.flushNow();
  assert.equal(ui.getUnifiedState().rows.find((r) => r.line_id === 'L1').dirty, false);
  assert.equal(states[states.length - 1], 'synced');
  assert.equal(ui.hasUnsyncedLocal(), false);
});

test('GB-56 an unsaved reorder counts as a local draft that is not synced yet', () => {
  const { ui, grid: g, host, store } = loadGridUi();
  const line = (id, item) => ({ line_id: id, tab: '木作工程', item, unit: '式', qty: 1, unit_price: 100, addons: [] });
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [line('L1', '甲'), line('L2', '乙')] }];
  const rows = [
    g.blankRow({ line_id: 'L1', zone_id: 'zA', tab: '木作工程', item: '甲', unit: '式', qty: 1, unit_price: 100, dirty: false }),
    g.blankRow({ line_id: 'L2', zone_id: 'zA', tab: '木作工程', item: '乙', unit: '式', qty: 1, unit_price: 100, dirty: false })
  ];
  ui.mountUnified(host, zones, reviewCtx(zones, async () => ({})), g.ensureTrailingBlank(rows));
  const live = ui.getUnifiedState().rows;
  const first = live.findIndex((r) => r.line_id === 'L1');
  const second = live.findIndex((r) => r.line_id === 'L2');
  const swap = live[first];
  live[first] = live[second];
  live[second] = swap;
  ui.persistDraft();
  assert.equal(ui.hasUnsyncedLocal(), true);
  assert.equal(JSON.parse(store.getItem('qe-sheet:9902:1')).unsynced, true);
});

test('GB-56 a failed space create shows 同步失敗 and can be retried', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const states = [];
  let fails = 1;
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [] }];
  const ctx = reviewCtx(zones, async () => ({ line_id: 'Lnew' }), null, {
    onSyncState: (state) => { states.push(state); },
    ensureZoneForRow: async () => {
      if (fails > 0) {
        fails -= 1;
        throw new Error('建立空間失敗');
      }
      return 'zA';
    }
  });
  const row = g.blankRow({ zone_id: '', tab: '木作工程', item: '還沒空間的列', unit: '式', qty: 1, unit_price: 100, dirty: true, custom: true });
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank([row]));
  await ui.flushNow();
  assert.equal(states.includes('failed'), true);
  assert.equal(ui.hasUnsyncedLocal(), true);
  ui.retryFailedSave();
  await ui.flushNow();
  assert.equal(states[states.length - 1], 'synced');
});

test('GB-56 undo after a successful save does not bring back old send records', async () => {
  const loaded = loadGridUi();
  const handlers = {};
  const host = Object.assign(loaded.host, {
    addEventListener(type, fn) { handlers[type] = fn; },
    contains() { return true; }
  });
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [
      { line_id: 'L1', tab: '木作工程', item: '甲', unit: '才', qty: 1, unit_price: 100, addons: [] },
      { line_id: 'L2', tab: '木作工程', item: '乙', unit: '才', qty: 1, unit_price: 100, addons: [] }
    ]
  }];
  let failUpdate = true;
  const ctx = reviewCtx(zones, async (op) => {
    if (op.type === 'update' && failUpdate) throw new Error('offline');
    if (op.type === 'delete') {
      zones[0].lines = zones[0].lines.filter((line) => line.line_id !== op.line_id);
      return {};
    }
    if (op.type === 'update') {
      const line = zones[0].lines.find((item) => item.line_id === op.line_id);
      if (line && op.payload) Object.assign(line, op.payload);
    }
    return {};
  });
  const rows = [
    loaded.grid.blankRow({ line_id: 'L1', zone_id: 'zA', tab: '木作工程', item: '甲', unit: '才', qty: 1, unit_price: 100, dirty: false, custom: true }),
    loaded.grid.blankRow({ line_id: 'L2', zone_id: 'zA', tab: '木作工程', item: '乙', unit: '才', qty: 1, unit_price: 100, dirty: false, custom: true })
  ];
  loaded.ui.mountUnified(host, zones, ctx, loaded.grid.ensureTrailingBlank(rows));
  const st = loaded.ui.getUnifiedState();
  const jia = () => st.rows.find((r) => r.item === '甲');
  jia().qty = 5;
  jia().dirty = true;
  await loaded.ui.flushNow();
  assert.ok(jia().updateUncertain || (jia().sentSnaps && jia().sentSnaps.length), 'the failed save left a send record');

  failUpdate = false;
  jia().qty = 3;
  jia().dirty = true;
  const delBtn = {
    getAttribute(name) {
      if (name === 'data-act') return 'delete';
      if (name === 'data-row-id') return st.rows.find((r) => r.item === '乙').row_id;
      return null;
    }
  };
  handlers.click({ target: { closest: () => delBtn } });
  await loaded.ui.flushNow();
  assert.equal(jia().qty, 3);
  assert.equal(!!jia().updateUncertain, false);
  assert.equal((jia().sentSnaps || []).length, 0);

  const undoBtn = { getAttribute: (name) => (name === 'data-act' ? 'undo' : null) };
  handlers.click({ target: { closest: () => undoBtn } });
  assert.equal(jia().qty, 3, 'undo of the other row keeps the saved quantity');
  assert.equal(!!jia().updateUncertain, false, 'undo must not restore the cleared uncertain flag');
  assert.equal((jia().sentSnaps || []).length, 0, 'undo must not restore cleared send records');
  assert.equal(!!jia().sentSnap, false);
});

test('GB-56 undo of another row keeps a quantity saved after the snapshot', async () => {
  const loaded = loadGridUi();
  const handlers = {};
  const host = Object.assign(loaded.host, {
    addEventListener(type, fn) { handlers[type] = fn; },
    contains() { return true; }
  });
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [
      { line_id: 'L1', tab: '木作工程', item: '甲', unit: '才', qty: 1, unit_price: 100, addons: [] },
      { line_id: 'L2', tab: '木作工程', item: '乙', unit: '才', qty: 1, unit_price: 100, addons: [] }
    ]
  }];
  const saved = [];
  const ctx = reviewCtx(zones, async (op) => {
    if (op.type === 'delete') {
      zones[0].lines = zones[0].lines.filter((line) => line.line_id !== op.line_id);
      return {};
    }
    if (op.type === 'add') {
      zones[0].lines.push({ line_id: 'N1', tab: '木作工程', item: '乙', unit: '才', qty: 1, unit_price: 100, addons: [] });
      return { line_id: 'N1' };
    }
    if (op.type === 'update') {
      const line = zones[0].lines.find((item) => item.line_id === op.line_id);
      if (line && op.payload) Object.assign(line, op.payload);
      saved.push({ id: op.line_id, qty: op.payload && op.payload.qty });
    }
    return {};
  });
  const rows = [
    loaded.grid.blankRow({ line_id: 'L1', zone_id: 'zA', tab: '木作工程', item: '甲', unit: '才', qty: 1, unit_price: 100, dirty: false, custom: true }),
    loaded.grid.blankRow({ line_id: 'L2', zone_id: 'zA', tab: '木作工程', item: '乙', unit: '才', qty: 1, unit_price: 100, dirty: false, custom: true })
  ];
  loaded.ui.mountUnified(host, zones, ctx, loaded.grid.ensureTrailingBlank(rows));
  const st = loaded.ui.getUnifiedState();
  const jia = () => st.rows.find((r) => r.item === '甲');
  const delBtn = {
    getAttribute(name) {
      if (name === 'data-act') return 'delete';
      if (name === 'data-row-id') return st.rows.find((r) => r.item === '乙').row_id;
      return null;
    }
  };
  handlers.click({ target: { closest: () => delBtn } });
  await loaded.ui.flushNow();
  jia().qty = 5;
  jia().dirty = true;
  await loaded.ui.flushNow();
  assert.equal(Number(zones[0].lines.find((line) => line.line_id === 'L1').qty), 5);

  handlers.click({ target: { closest: () => ({ getAttribute: (name) => (name === 'data-act' ? 'undo' : null) }) } });
  assert.equal(Number(jia().qty), 5, 'undo of the deleted row must not rewind the other row');
  await loaded.ui.flushNow();
  assert.equal(Number(zones[0].lines.find((line) => line.line_id === 'L1').qty), 5);
  assert.equal(saved.some((item) => item.id === 'L1' && Number(item.qty) === 1), false);
});

test('GB-56 undo keeps a lost update on the other row instead of the snapshot quantity', async () => {
  const loaded = loadGridUi();
  const handlers = {};
  const host = Object.assign(loaded.host, {
    addEventListener(type, fn) { handlers[type] = fn; },
    contains() { return true; }
  });
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [
      { line_id: 'L1', tab: '木作工程', item: '甲', unit: '才', qty: 1, unit_price: 100, addons: [] },
      { line_id: 'L2', tab: '木作工程', item: '乙', unit: '才', qty: 1, unit_price: 100, addons: [] }
    ]
  }];
  let dropUpdate = false;
  const ctx = reviewCtx(zones, async (op) => {
    if (op.type === 'delete') {
      zones[0].lines = zones[0].lines.filter((line) => line.line_id !== op.line_id);
      return {};
    }
    if (op.type === 'add') return { line_id: 'N1' };
    if (op.type === 'update' && dropUpdate) {
      const line = zones[0].lines.find((item) => item.line_id === op.line_id);
      if (line && op.payload) Object.assign(line, op.payload);
      throw new Error('offline');
    }
    if (op.type === 'update') {
      const line = zones[0].lines.find((item) => item.line_id === op.line_id);
      if (line && op.payload) Object.assign(line, op.payload);
    }
    return {};
  });
  const rows = [
    loaded.grid.blankRow({ line_id: 'L1', zone_id: 'zA', tab: '木作工程', item: '甲', unit: '才', qty: 1, unit_price: 100, dirty: false, custom: true }),
    loaded.grid.blankRow({ line_id: 'L2', zone_id: 'zA', tab: '木作工程', item: '乙', unit: '才', qty: 1, unit_price: 100, dirty: false, custom: true })
  ];
  loaded.ui.mountUnified(host, zones, ctx, loaded.grid.ensureTrailingBlank(rows));
  const st = loaded.ui.getUnifiedState();
  const jia = () => st.rows.find((r) => r.item === '甲');
  handlers.click({ target: { closest: () => ({
    getAttribute(name) {
      if (name === 'data-act') return 'delete';
      if (name === 'data-row-id') return st.rows.find((r) => r.item === '乙').row_id;
      return null;
    }
  }) } });
  await loaded.ui.flushNow();
  dropUpdate = true;
  jia().qty = 5;
  jia().dirty = true;
  await loaded.ui.flushNow();
  assert.equal(Number(jia().qty), 5);
  handlers.click({ target: { closest: () => ({ getAttribute: (name) => (name === 'data-act' ? 'undo' : null) }) } });
  assert.equal(Number(jia().qty), 5, 'undo must keep the quantity whose save reply was lost');
  assert.equal(!!jia().updateUncertain, true);
});

test('GB-56 delete then undo keeps an uncertain send record on that same row', async () => {
  const loaded = loadGridUi();
  const handlers = {};
  const host = Object.assign(loaded.host, {
    addEventListener(type, fn) { handlers[type] = fn; },
    contains() { return true; }
  });
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{ line_id: 'L1', tab: '木作工程', item: '甲', unit: '才', qty: 1, unit_price: 100, addons: [] }]
  }];
  const ctx = reviewCtx(zones, async (op) => {
    if (op.type === 'update') throw new Error('offline');
    if (op.type === 'delete') {
      zones[0].lines = zones[0].lines.filter((line) => line.line_id !== op.line_id);
      return {};
    }
    return {};
  });
  const rows = [
    loaded.grid.blankRow({ line_id: 'L1', zone_id: 'zA', tab: '木作工程', item: '甲', unit: '才', qty: 1, unit_price: 100, dirty: false, custom: true })
  ];
  loaded.ui.mountUnified(host, zones, ctx, loaded.grid.ensureTrailingBlank(rows));
  const st = loaded.ui.getUnifiedState();
  const jia = () => st.rows.find((r) => r.item === '甲');
  jia().qty = 5;
  jia().dirty = true;
  await loaded.ui.flushNow();
  assert.ok(jia().updateUncertain || (jia().sentSnaps && jia().sentSnaps.length), 'lost update left a send record');
  jia().qty = 1;
  jia().dirty = true;
  handlers.click({ target: { closest: () => ({
    getAttribute(name) {
      if (name === 'data-act') return 'delete';
      if (name === 'data-row-id') return jia().row_id;
      return null;
    }
  }) } });
  handlers.click({ target: { closest: () => ({ getAttribute: (name) => (name === 'data-act' ? 'undo' : null) }) } });
  assert.equal(Number(jia().qty), 1);
  assert.equal(!!jia().updateUncertain, true, 'undo of the same row must keep the uncertain flag');
  assert.ok((jia().sentSnaps || []).some((snap) => Number(snap.qty) === 5), 'undo must keep the lost send quantity');
});


test('GB-50 R4 the trial link asks the backend to fix old unpriced rows when loading; the plain link does not', async () => {
  const api = { sent: [] };
  const fetchBox = async (_u, opts) => { api.sent.push(JSON.parse(opts.body)); return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{"success":true}' }; };
  const box = { console, setTimeout, clearTimeout, AbortController, fetch: fetchBox };
  vm.runInNewContext(accountingApiSrc + '\nthis.AccountingApi = AccountingApi;', box);
  await box.AccountingApi.quoteEditorGet({ auth: { user_id: 'U' } }, '9997', { trial: true });
  await box.AccountingApi.quoteEditorGet({ auth: { user_id: 'U' } }, '9997', { trial: false });
  await box.AccountingApi.quoteEditorGet({ auth: { user_id: 'U' } }, '9997');
  assert.equal(api.sent[0].catalog_overlay, true);
  assert.equal('catalog_overlay' in api.sent[1], false);
  assert.equal('catalog_overlay' in api.sent[2], false);
});

test('GB-56 two saves keep an internal note when the reply only has note', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '踢腳', unit: '尺', qty: 3, unit_price: 100, amount: 300,
      tab: '木作工程', customer_note: '白色', internal_note: '跟師傅確認過 8/1', note: '跟師傅確認過 8/1', addons: []
    }]
  }];
  const sent = [];
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async (op) => {
      sent.push(Object.assign({}, op.payload));
      return {
        success: true,
        line: {
          line_id: 'L1', item: '踢腳', unit: '尺', qty: op.payload.qty, unit_price: 100,
          amount: op.payload.qty * 100, tab: '木作工程', customer_note: op.payload.customer_note,
          note: '跟師傅確認過 8/1', catalog_key: '', custom: true
        },
        staff: { quote: { draft_revision: 2 + sent.length, zones }, editable: true }
      };
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.rowsFromZone(zones[0]));
  const live = () => ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  live().qty = 4;
  live().dirty = true;
  await ui.flushNow();
  assert.equal(live().internal_note, '跟師傅確認過 8/1');
  live().customer_note = '白色改';
  live().dirty = true;
  await ui.flushNow();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].internal_note, '跟師傅確認過 8/1');
  assert.equal(live().internal_note, '跟師傅確認過 8/1');
});

test('GB-56 rename save that finishes after a qty edit does not send the old catalog note again', async () => {
  const { ui, grid: g, host } = loadGridUi();
  ui.setCatalog([{ tab: '木作工程', item: '側板層板', unit: '尺', price: 3000, note: '基本尺是1.5尺', catalog_key: '木作工程::側板層板' }]);
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '側板層板', unit: '尺', qty: 2, unit_price: 3000, amount: 6000,
      tab: '木作工程', customer_note: '', internal_note: '基本尺是1.5尺', note: '基本尺是1.5尺',
      catalog_key: '木作工程::側板層板', custom: false, addons: []
    }]
  }];
  const sent = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async (op) => {
      sent.push(Object.assign({}, op.payload));
      if (sent.length === 1) await gate;
      const savedZones = [{
        zone_id: 'zA',
        name: '客廳',
        lines: [{
          line_id: 'L1', item: op.payload.item, unit: '尺', qty: op.payload.qty, unit_price: 3000,
          amount: Number(op.payload.qty) * 3000, tab: '木作工程', customer_note: '',
          internal_note: '', note: '', catalog_key: '', custom: true, is_cabinet: false, addons: []
        }]
      }];
      return {
        success: true,
        line: savedZones[0].lines[0],
        staff: { quote: { draft_revision: 3, zones: savedZones }, editable: true }
      };
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.rowsFromZone(zones[0]));
  const live = () => ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  g.touchCell(ui.getUnifiedState().rows, ui.getUnifiedState().rows.findIndex((r) => r.line_id === 'L1'), 'item', '門檻條');
  const first = ui.flushNow();
  await new Promise((resolve) => setTimeout(resolve, 20));
  live().qty = 1;
  live().dirty = true;
  release();
  await first;
  assert.equal(live().internal_note, '');
  await ui.flushNow();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].internal_note, '');
  assert.equal(Number(sent[1].qty), 1);
});

test('GB-56 a save reply does not turn a customer-note echo into an internal note', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '踢腳', unit: '尺', qty: 3, unit_price: 100, amount: 300,
      tab: '木作工程', customer_note: '裝在衣櫃旁', internal_note: '', note: '裝在衣櫃旁',
      custom: true, addons: []
    }]
  }];
  const sent = [];
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async (op) => {
      sent.push(Object.assign({}, op.payload));
      return {
        success: true,
        line: {
          line_id: 'L1', item: '踢腳', unit: '尺', qty: op.payload.qty, unit_price: 100,
          amount: Number(op.payload.qty) * 100, tab: '木作工程',
          customer_note: op.payload.customer_note,
          internal_note: op.payload.internal_note || '',
          note: op.payload.note || op.payload.customer_note || '',
          catalog_key: '', custom: true
        },
        staff: { quote: { draft_revision: 4, zones }, editable: true }
      };
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.rowsFromZone(zones[0]));
  const live = () => ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  assert.equal(live().internal_note, '');
  g.touchCell(ui.getUnifiedState().rows, ui.getUnifiedState().rows.findIndex((r) => r.line_id === 'L1'), 'customer_note', '靠牆');
  await ui.flushNow();
  assert.equal(sent[0].internal_note, '');
  assert.equal(sent[0].note, '');
  assert.equal(live().internal_note, '');
  live().qty = 1;
  live().dirty = true;
  await ui.flushNow();
  assert.equal(sent[1].internal_note, '');
  assert.equal(live().internal_note, '');
});

test('GB-56 a qty edit during save does not let reload wipe a colleague note', async () => {
  const { ui, grid: g, host } = loadGridUi();
  host.isConnected = true;
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '側板層板', unit: '尺', qty: 2, unit_price: 3000, amount: 6000,
      tab: '木作工程', customer_note: '', internal_note: '基本尺是1.5尺', note: '基本尺是1.5尺',
      catalog_key: '木作工程::側板層板', custom: false, addons: []
    }]
  }];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let saves = 0;
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getDraftRevision: () => 4,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async (op) => {
      saves += 1;
      if (saves === 1) await gate;
      if (saves === 2) {
        const err = new Error('資料已被更新，請重載');
        err.conflict = true;
        throw err;
      }
      const saved = {
        line_id: 'L1', item: '門檻條', unit: '尺', qty: 2, unit_price: 3000, amount: 6000,
        tab: '木作工程', customer_note: '', internal_note: '', note: '',
        catalog_key: '', custom: true, addons: []
      };
      return {
        success: true,
        line: saved,
        staff: { quote: { draft_revision: 4, zones: [{ zone_id: 'zA', name: '客廳', lines: [saved] }] }, editable: true }
      };
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.rowsFromZone(zones[0]));
  const live = () => ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  g.touchCell(ui.getUnifiedState().rows, ui.getUnifiedState().rows.findIndex((r) => r.line_id === 'L1'), 'item', '門檻條');
  live().price_override_reason = '改品名';
  live().dirty = true;
  const first = ui.flushNow();
  await new Promise((resolve) => setTimeout(resolve, 20));
  live().qty = 4;
  live().dirty = true;
  release();
  await first;
  assert.equal(live().internal_note, '');
  assert.equal(live().base.internal_note, '');
  const colleague = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '門檻條', unit: '尺', qty: 2, unit_price: 3000, amount: 6000,
      tab: '木作工程', customer_note: '', internal_note: '同事註', note: '同事註',
      catalog_key: '', custom: true, addons: []
    }]
  }];
  ui.mountUnified(host, colleague, ctx);
  const merged = ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  assert.equal(Number(merged.qty), 4);
  assert.equal(merged.internal_note, '同事註');
});

test('GB-56 reload after a rename keeps a colleague note instead of the auto-cleared spec', async () => {
  const { ui, grid: g, host } = loadGridUi();
  ui.setCatalog([{ tab: '木作工程', item: '側板層板', unit: '尺', price: 3000, note: '基本尺是1.5尺', catalog_key: '木作工程::側板層板' }]);
  host.isConnected = true;
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '側板層板', unit: '尺', qty: 2, unit_price: 3000, amount: 6000,
      tab: '木作工程', customer_note: '', internal_note: '基本尺是1.5尺', note: '基本尺是1.5尺',
      catalog_key: '木作工程::側板層板', custom: false, addons: []
    }]
  }];
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getDraftRevision: () => 4,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async () => {
      const err = new Error('資料已被更新，請重載');
      err.conflict = true;
      throw err;
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.rowsFromZone(zones[0]));
  g.touchCell(ui.getUnifiedState().rows, 0, 'item', '門檻條');
  ui.getUnifiedState().rows[0].price_override_reason = '改品名';
  ui.getUnifiedState().rows[0].dirty = true;
  await ui.flushNow();
  assert.equal(ui.getUnifiedState().rows[0].internal_note, '');
  const colleague = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '側板層板', unit: '尺', qty: 2, unit_price: 3000, amount: 6000,
      tab: '木作工程', customer_note: '', internal_note: '同事註', note: '同事註',
      catalog_key: '木作工程::側板層板', custom: false, addons: []
    }]
  }];
  ui.mountUnified(host, colleague, ctx);
  const merged = ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  assert.equal(merged.item, '門檻條');
  assert.equal(merged.internal_note, '同事註');
});

test('GB-56 an internal note that matches the customer note stays visible after save', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '踢腳', unit: '尺', qty: 2, unit_price: 100, amount: 200,
      tab: '木作工程', customer_note: '', internal_note: '現場再確認尺寸', note: '現場再確認尺寸',
      custom: true, addons: []
    }]
  }];
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async (op) => ({
      success: true,
      line: {
        line_id: 'L1', item: '踢腳', unit: '尺', qty: op.payload.qty, unit_price: 100,
        amount: Number(op.payload.qty) * 100, tab: '木作工程',
        customer_note: op.payload.customer_note,
        internal_note: op.payload.internal_note,
        note: op.payload.note,
        catalog_key: '', custom: true
      },
      staff: { quote: { draft_revision: 3, zones }, editable: true }
    }),
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.rowsFromZone(zones[0]));
  const live = () => ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  g.touchCell(ui.getUnifiedState().rows, 0, 'customer_note', '現場再確認尺寸');
  await ui.flushNow();
  assert.equal(live().internal_note, '現場再確認尺寸');
});

test('GB-56 deleting a row after a lost add reply removes the saved charge', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '層板', unit: '才', qty: 1, unit_price: 3300, amount: 3300,
      tab: '木作工程', customer_note: '', internal_note: '', custom: true, addons: []
    }]
  }];
  const saved = {
    Lnew: {
      line_id: 'Lnew', client_line_key: 'ck_lost_add_delete', item: '第二列', unit: '式',
      qty: 1, unit_price: 5000, amount: 5000, zone_id: 'zA'
    }
  };
  const deleted = [];
  const statuses = [];
  let pageRevision = 1;
  let serverRevision = 1;
  const row = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '第二列', unit: '式', qty: 1, unit_price: 5000,
    dirty: true, custom: true, client_line_key: 'ck_lost_add_delete'
  });
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    getDraftRevision: () => pageRevision,
    findAddedLine: async (key) => {
      const hit = Object.values(saved).find((line) => line.client_line_key === key);
      if (!hit) return null;
      return {
        line_id: hit.line_id,
        zone_id: hit.zone_id,
        draft_revision: serverRevision,
        lines: zones[0].lines.concat(Object.values(saved))
      };
    },
    adoptDraftRevision(rev) { pageRevision = rev; },
    saveOp: async (op) => {
      if (op.type === 'add') {
        serverRevision = 2;
        throw new Error('回應沒收到');
      }
      if (op.type === 'delete') {
        if (pageRevision !== serverRevision) {
          const err = new Error('別人剛改過這份報價');
          err.conflict = true;
          throw err;
        }
        deleted.push(op.line_id);
        delete saved[op.line_id];
        serverRevision = 3;
        pageRevision = 3;
        return { line_id: op.line_id };
      }
      return {};
    },
    onStatus(msg) { statuses.push(msg); },
    onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank(g.rowsFromZone(zones[0]).concat([row])));
  await ui.flushNow();
  const live = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_lost_add_delete');
  assert.equal(live.addUncertain, true);
  assert.equal(ui.removeUnifiedRow(live.row_id), true);
  await ui.flushNow();
  assert.deepEqual(deleted, ['Lnew']);
  assert.equal(saved.Lnew, undefined);
  assert.equal(ui.getUnifiedState().rows.some((r) => r.item === '第二列'), false);
  assert.equal(statuses.includes('已自動暫存'), true);
  assert.equal(pageRevision, 3);
});

test('GB-56 a lost-add delete stops when someone else saved in between', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '層板', unit: '才', qty: 1, unit_price: 3300, amount: 3300,
      tab: '木作工程', customer_note: '', internal_note: '', custom: true, addons: []
    }]
  }];
  const saved = {
    Lnew: {
      line_id: 'Lnew', client_line_key: 'ck_lost_add_colleague', item: '第二列', unit: '式',
      qty: 1, unit_price: 5000, amount: 5000, zone_id: 'zA', customer_note: '', internal_note: ''
    }
  };
  const colleague = {
    line_id: 'Lcol', client_line_key: 'ck_colleague', item: '同事新列', unit: '式',
    qty: 1, unit_price: 9000, amount: 9000, zone_id: 'zA', customer_note: '', internal_note: ''
  };
  const deleted = [];
  const statuses = [];
  let pageRevision = 1;
  let serverRevision = 1;
  const row = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '第二列', unit: '式', qty: 1, unit_price: 5000,
    dirty: true, custom: true, client_line_key: 'ck_lost_add_colleague'
  });
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    getDraftRevision: () => pageRevision,
    findAddedLine: async (key) => {
      const hit = saved[Object.keys(saved).find((id) => saved[id].client_line_key === key)];
      if (!hit) return null;
      return {
        line_id: hit.line_id,
        zone_id: hit.zone_id,
        draft_revision: serverRevision,
        lines: zones[0].lines.concat(Object.values(saved), [colleague])
      };
    },
    adoptDraftRevision(rev) { pageRevision = rev; },
    saveOp: async (op) => {
      if (op.type === 'add') {
        serverRevision = 2;
        throw new Error('回應沒收到');
      }
      if (op.type === 'delete') {
        deleted.push(op.line_id);
        return { line_id: op.line_id };
      }
      return {};
    },
    onStatus(msg) { statuses.push(msg); },
    onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank(g.rowsFromZone(zones[0]).concat([row])));
  await ui.flushNow();
  serverRevision = 3;
  const live = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_lost_add_colleague');
  assert.equal(ui.removeUnifiedRow(live.row_id), true);
  await ui.flushNow();
  assert.deepEqual(deleted, []);
  assert.equal(pageRevision, 1);
  assert.equal(saved.Lnew.line_id, 'Lnew');
  assert.equal(statuses.some((msg) => /別人剛改過/.test(msg)), true);
});

test('GB-56 a lost-add delete stops when a colleague renamed a row in between', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '層板', unit: '才', qty: 1, unit_price: 3300, amount: 3300,
      tab: '木作工程', customer_note: '', internal_note: '', custom: true, addons: []
    }]
  }];
  const saved = {
    Lnew: {
      line_id: 'Lnew', client_line_key: 'ck_lost_add_rename', item: '第二列', unit: '式',
      qty: 1, unit_price: 5000, amount: 5000, zone_id: 'zA'
    }
  };
  const deleted = [];
  const statuses = [];
  let pageRevision = 1;
  let serverRevision = 1;
  const row = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '第二列', unit: '式', qty: 1, unit_price: 5000,
    dirty: true, custom: true, client_line_key: 'ck_lost_add_rename'
  });
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    getDraftRevision: () => pageRevision,
    findAddedLine: async (key) => {
      const hit = Object.values(saved).find((line) => line.client_line_key === key);
      if (!hit) return null;
      return { line_id: hit.line_id, zone_id: hit.zone_id, draft_revision: serverRevision };
    },
    adoptDraftRevision(rev) { pageRevision = rev; },
    saveOp: async (op) => {
      if (op.type === 'add') {
        serverRevision = 2;
        throw new Error('回應沒收到');
      }
      if (op.type === 'delete' || op.type === 'update' || op.type === 'apply_layouts') {
        deleted.push(op.type);
        return { line_id: op.line_id };
      }
      return {};
    },
    onStatus(msg) { statuses.push(msg); },
    onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank(g.rowsFromZone(zones[0]).concat([row])));
  await ui.flushNow();
  zones[0].lines[0].item = '同事改名';
  serverRevision = 3;
  const live = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_lost_add_rename');
  assert.equal(ui.removeUnifiedRow(live.row_id), true);
  await ui.flushNow();
  assert.deepEqual(deleted, []);
  assert.equal(pageRevision, 1);
  assert.equal(zones[0].lines[0].item, '同事改名');
  assert.equal(statuses.some((msg) => /別人剛改過/.test(msg)), true);
});

test('GB-56 deleting one of two landed lost adds still removes that row', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '層板', unit: '才', qty: 1, unit_price: 3300, amount: 3300,
      tab: '木作工程', customer_note: '', internal_note: '', custom: true, addons: []
    }]
  }];
  const saved = {};
  const deleted = [];
  const statuses = [];
  let pageRevision = 1;
  let serverRevision = 1;
  const rowA = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '甲', unit: '式', qty: 1, unit_price: 300,
    dirty: true, custom: true, client_line_key: 'ck_lost_add_one_a'
  });
  const rowB = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '乙', unit: '式', qty: 3, unit_price: 300,
    dirty: true, custom: true, client_line_key: 'ck_lost_add_one_b'
  });
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true, trialEdit: true,
    getZones: () => zones, getFees: () => ({}),
    getDraftRevision: () => pageRevision,
    findAddedLine: async (key) => {
      const hit = Object.values(saved).find((line) => line.client_line_key === key);
      if (!hit) return null;
      return { line_id: hit.line_id, zone_id: hit.zone_id, draft_revision: serverRevision };
    },
    adoptDraftRevision(rev) { pageRevision = rev; },
    saveOp: async (op) => {
      if (op.type === 'add') {
        const existing = Object.values(saved).find((line) => line.client_line_key === op.client_line_key);
        if (existing) return { line_id: existing.line_id, duplicate: true, line: existing };
        const id = op.client_line_key === 'ck_lost_add_one_a' ? 'La' : 'Lb';
        saved[id] = {
          line_id: id, client_line_key: op.client_line_key, zone_id: 'zA',
          item: op.payload && op.payload.item, qty: op.payload && op.payload.qty
        };
        serverRevision += 1;
        throw new Error('回應沒收到');
      }
      if (op.type === 'delete') {
        if (pageRevision !== serverRevision) {
          const err = new Error('別人剛改過這份報價');
          err.conflict = true;
          throw err;
        }
        deleted.push(op.line_id);
        delete saved[op.line_id];
        serverRevision += 1;
        pageRevision = serverRevision;
        return { line_id: op.line_id };
      }
      return { line_id: op.line_id };
    },
    onStatus(msg) { statuses.push(msg); },
    onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank(g.rowsFromZone(zones[0]).concat([rowA, rowB])));
  await ui.flushNow();
  // 第一列回應沒收到後，第二列可能還沒送出。這裡把第二列也放到伺服器上，版本變成這台 + 2。
  if (!saved.Lb) {
    saved.Lb = { line_id: 'Lb', client_line_key: 'ck_lost_add_one_b', zone_id: 'zA', item: '乙', qty: 3 };
    serverRevision += 1;
    const liveB = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_lost_add_one_b');
    liveB.addUncertain = true;
  }
  assert.equal(serverRevision, 3);
  const live = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_lost_add_one_a');
  assert.equal(ui.removeUnifiedRow(live.row_id), true);
  await ui.flushNow();
  assert.deepEqual(deleted, ['La']);
  assert.equal(saved.La, undefined);
  assert.equal(saved.Lb.line_id, 'Lb');
  assert.equal(statuses.some((msg) => /別人剛改過/.test(msg)), false);
});

test('GB-56 a save finishing while Chinese text is composed does not redraw the sheet', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '踢腳板', unit: '尺', qty: 2, unit_price: 100, amount: 200,
      tab: '木作工程', customer_note: '', internal_note: '', custom: true, addons: []
    }]
  }];
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async (op) => ({
      line_id: op.line_id,
      line: { line_id: op.line_id, qty: 3, unit_price: 100, amount: 300, internal_note: '', customer_note: '' }
    }),
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.rowsFromZone(zones[0]));
  const st = ui.getUnifiedState();
  host.innerHTML = 'MARK';
  st.composing = true;
  const live = st.rows.find((r) => r.line_id === 'L1');
  live.qty = 3;
  live.dirty = true;
  await ui.flushNow();
  assert.equal(host.innerHTML, 'MARK');
  assert.equal(st.renderAfterCompose, true);
  assert.equal(ui.getUnifiedState().rows.find((r) => r.line_id === 'L1').amount, 300);
});

test('GB-56 a note typed while qty is saving still shows the new row amount', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '踢腳板', unit: '尺', qty: 2, unit_price: 100, amount: 200,
      tab: '木作工程', customer_note: '', internal_note: '', custom: true, addons: []
    }]
  }];
  const rows = g.rowsFromZone(zones[0]);
  let updates = 0;
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async (op) => {
      if (op.type === 'update') {
        updates += 1;
        if (updates === 1) {
          const live = ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
          live.internal_note = '先記一下';
          live.dirty = true;
        }
        const qty = Number(op.payload.qty);
        const price = Number(op.payload.unit_price);
        return {
          line_id: op.line_id,
          line: {
            line_id: op.line_id, qty, unit_price: price, amount: qty * price,
            internal_note: op.payload.internal_note, customer_note: op.payload.customer_note || ''
          }
        };
      }
      return { line_id: op.line_id };
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, rows);
  const live = ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  live.qty = 3;
  live.dirty = true;
  g.recalc(ui.getUnifiedState().rows, {});
  await ui.flushNow();
  const after = ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  const shown = g.recalc(ui.getUnifiedState().rows, {});
  assert.equal(updates, 2);
  assert.equal(Number(after.qty), 3);
  assert.equal(after.internal_note, '先記一下');
  assert.equal(after.amount, 300);
  assert.equal(shown.totals.pretax, 300);
});

test('GB-56 a note typed while a stored amount is saving keeps 12500', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'Lamt', item: '長料', unit: '式', qty: 1000, unit_price: 13, amount: 12500,
      tab: '木作工程', customer_note: '', internal_note: '', custom: true, addons: []
    }]
  }];
  const rows = g.rowsFromZone(zones[0]);
  let updates = 0;
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async (op) => {
      if (op.type === 'update') {
        updates += 1;
        if (updates === 1) {
          const live = ui.getUnifiedState().rows.find((r) => r.line_id === 'Lamt');
          live.customer_note = '含運';
          live.dirty = true;
        }
        return {
          line_id: op.line_id,
          line: {
            line_id: op.line_id, qty: 1000, unit_price: 13, amount: 12500,
            internal_note: op.payload.internal_note || '', customer_note: op.payload.customer_note || ''
          }
        };
      }
      return { line_id: op.line_id };
    },
    onStatus() {}, onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, rows);
  const live = ui.getUnifiedState().rows.find((r) => r.line_id === 'Lamt');
  live.internal_note = '先存備註';
  live.dirty = true;
  await ui.flushNow();
  const after = ui.getUnifiedState().rows.find((r) => r.line_id === 'Lamt');
  const shown = g.recalc(ui.getUnifiedState().rows, {});
  assert.equal(after.amount, 12500);
  assert.equal(shown.totals.pretax, 12500);
});

test('GB-56 undo after a refused lost-add delete does not adopt a colleague revision', async () => {
  const loaded = loadGridUi();
  const handlers = {};
  const host = Object.assign(loaded.host, {
    addEventListener(type, fn) { handlers[type] = fn; },
    contains() { return true; }
  });
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '原列', unit: '式', qty: 2, unit_price: 100, amount: 200,
      tab: '木作工程', customer_note: '', internal_note: '', custom: true, addons: []
    }]
  }];
  const saved = {
    Lnew: {
      line_id: 'Lnew', client_line_key: 'ck_lost_add_undo', item: '遺失列', unit: '式',
      qty: 1, unit_price: 5000, amount: 5000, zone_id: 'zA'
    }
  };
  const deleted = [];
  const statuses = [];
  let pageRevision = 1;
  let serverRevision = 1;
  let deleteAttempts = 0;
  const row = loaded.grid.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '遺失列', unit: '式', qty: 1, unit_price: 5000,
    dirty: true, custom: true, client_line_key: 'ck_lost_add_undo'
  });
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    getDraftRevision: () => pageRevision,
    findAddedLine: async (key) => {
      const hit = Object.values(saved).find((line) => line.client_line_key === key);
      if (!hit) return null;
      return { line_id: hit.line_id, zone_id: hit.zone_id, draft_revision: serverRevision };
    },
    adoptDraftRevision(rev) { pageRevision = rev; },
    saveOp: async (op) => {
      if (op.type === 'add') {
        serverRevision = 2;
        throw new Error('回應沒收到');
      }
      if (op.type === 'delete') {
        deleteAttempts += 1;
        if (deleteAttempts === 1) {
          zones[0].lines[0].qty = 9;
          zones[0].lines[0].amount = 900;
          serverRevision = 3;
        }
        if (pageRevision !== serverRevision) {
          const err = new Error('別人剛改過這份報價');
          err.conflict = true;
          throw err;
        }
        deleted.push(op.line_id);
        delete saved[op.line_id];
        serverRevision += 1;
        pageRevision = serverRevision;
        return { line_id: op.line_id };
      }
      if (op.type === 'update') {
        deleted.push('update');
        return { line_id: op.line_id };
      }
      return {};
    },
    onStatus(msg) { statuses.push(msg); },
    onTotals() {}
  };
  loaded.ui.mountUnified(host, zones, ctx, loaded.grid.ensureTrailingBlank(loaded.grid.rowsFromZone(zones[0]).concat([row])));
  await loaded.ui.flushNow();
  const live = loaded.ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_lost_add_undo');
  assert.equal(loaded.ui.removeUnifiedRow(live.row_id), true);
  await loaded.ui.flushNow();
  assert.equal(deleteAttempts, 1);
  assert.deepEqual(deleted, []);
  assert.equal(pageRevision, 2);
  handlers.click({ target: { closest: () => ({ getAttribute: (name) => (name === 'data-act' ? 'undo' : null) }) } });
  const restored = loaded.ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_lost_add_undo');
  assert.ok(restored, 'undo brings the lost-add row back');
  assert.equal(loaded.ui.removeUnifiedRow(restored.row_id), true);
  await loaded.ui.flushNow();
  assert.deepEqual(deleted, []);
  assert.equal(saved.Lnew.line_id, 'Lnew');
  assert.equal(zones[0].lines[0].qty, 9);
  assert.equal(pageRevision, 2);
  assert.equal(statuses.some((msg) => /別人剛改過/.test(msg)), true);
});

test('GB-56 a slow add reply after reload keeps the row that is still on the sheet', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '甲', unit: '式', qty: 2, unit_price: 100, amount: 200,
      tab: '木作工程', customer_note: '', internal_note: '', custom: true, addons: []
    }]
  }];
  const deleted = [];
  let releaseAdd;
  let addStarted = false;
  const addGate = new Promise((resolve) => { releaseAdd = resolve; });
  const row = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '丙', unit: '式', qty: 1, unit_price: 5000,
    dirty: true, custom: true, client_line_key: 'ck_slow_add_reload'
  });
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async (op) => {
      if (op.type === 'add') {
        addStarted = true;
        await addGate;
        return { line_id: 'Lslow', zone_id: 'zA' };
      }
      if (op.type === 'delete') {
        deleted.push(op.line_id);
        return { line_id: op.line_id };
      }
      return { line_id: op.line_id };
    },
    onStatus() {},
    onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank(g.rowsFromZone(zones[0]).concat([row])));
  const flushing = ui.flushNow();
  const startedAt = Date.now();
  while (!addStarted && Date.now() - startedAt < 1000) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(addStarted, true);
  zones[0].lines.push({
    line_id: 'Lslow', item: '丙', unit: '式', qty: 1, unit_price: 5000, amount: 5000,
    tab: '木作工程', client_line_key: 'ck_slow_add_reload', custom: true, addons: []
  });
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank(g.rowsFromZone(zones[0])));
  assert.notEqual(
    ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_slow_add_reload').row_id,
    row.row_id
  );
  releaseAdd();
  await flushing;
  await ui.flushNow();
  assert.deepEqual(deleted, []);
  assert.equal(ui.getUnifiedState().rows.some((r) => r.item === '丙' && r.line_id === 'Lslow'), true);
});

test('GB-56 deleting a row while its add is still saving still removes the saved line', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '甲', unit: '式', qty: 2, unit_price: 100, amount: 200,
      tab: '木作工程', customer_note: '', internal_note: '', custom: true, addons: []
    }]
  }];
  const deleted = [];
  let releaseAdd;
  let addStarted = false;
  const addGate = new Promise((resolve) => { releaseAdd = resolve; });
  const row = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '丙', unit: '式', qty: 1, unit_price: 5000,
    dirty: true, custom: true, client_line_key: 'ck_slow_add_delete'
  });
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async (op) => {
      if (op.type === 'add') {
        addStarted = true;
        await addGate;
        return { line_id: 'Ldel', zone_id: 'zA' };
      }
      if (op.type === 'delete') {
        deleted.push(op.line_id);
        return { line_id: op.line_id };
      }
      return { line_id: op.line_id };
    },
    onStatus() {},
    onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank(g.rowsFromZone(zones[0]).concat([row])));
  const flushing = ui.flushNow();
  const startedAt = Date.now();
  while (!addStarted && Date.now() - startedAt < 1000) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(addStarted, true);
  const live = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_slow_add_delete');
  assert.equal(ui.removeUnifiedRow(live.row_id), true);
  releaseAdd();
  await flushing;
  await ui.flushNow();
  assert.deepEqual(deleted, ['Ldel']);
  assert.equal(ui.getUnifiedState().rows.some((r) => r.item === '丙'), false);
});

test('GB-56 a late add reply after reload does not mark the reloaded row edited', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '甲', unit: '式', qty: 2, unit_price: 100, amount: 200,
      tab: '木作工程', customer_note: '', internal_note: '', custom: true, addons: []
    }]
  }];
  const updates = [];
  let releaseAdd;
  let addStarted = false;
  const addGate = new Promise((resolve) => { releaseAdd = resolve; });
  const row = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '丙', unit: '式', qty: 1, unit_price: 5000,
    dirty: true, custom: true, client_line_key: 'ck_late_add_base'
  });
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async (op) => {
      if (op.type === 'add') {
        addStarted = true;
        await addGate;
        return { line_id: 'Llate', zone_id: 'zA' };
      }
      if (op.type === 'update') updates.push(op);
      return { line_id: op.line_id };
    },
    onStatus() {},
    onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank(g.rowsFromZone(zones[0]).concat([row])));
  const flushing = ui.flushNow();
  const startedAt = Date.now();
  while (!addStarted && Date.now() - startedAt < 1000) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(addStarted, true);
  zones[0].lines.push({
    line_id: 'Llate', item: '丙', unit: '式', qty: 3, unit_price: 5000, amount: 15000,
    tab: '木作工程', client_line_key: 'ck_late_add_base', custom: true, addons: []
  });
  ui.mountUnified(host, zones, ctx, null);
  const reloaded = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_late_add_base');
  assert.equal(Number(reloaded.qty), 3);
  assert.equal(!!reloaded.dirty, false);
  releaseAdd();
  await flushing;
  await ui.flushNow();
  const after = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_late_add_base');
  assert.equal(Number(after.qty), 3);
  assert.equal(!!after.dirty, false);
  assert.equal(after.line_id, 'Llate');
  assert.equal(updates.length, 0);
  assert.equal(Number(after.base && after.base.qty), 3);
});

test('GB-56 deleting a slow add and then reloading still removes the saved line', async () => {
  const { ui, grid: g, host } = loadGridUi();
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '甲', unit: '式', qty: 2, unit_price: 100, amount: 200,
      tab: '木作工程', customer_note: '', internal_note: '', custom: true, addons: []
    }]
  }];
  const deleted = [];
  let releaseAdd;
  let addStarted = false;
  const addGate = new Promise((resolve) => { releaseAdd = resolve; });
  const row = g.blankRow({
    zone_id: 'zA', tab: '木作工程', item: '丙', unit: '式', qty: 1, unit_price: 5000,
    dirty: true, custom: true, client_line_key: 'ck_slow_add_reload_delete'
  });
  const ctx = {
    projectNo: '9901', version: 1, localOnly: false, editable: true,
    getZones: () => zones, getFees: () => ({}),
    saveOp: async (op) => {
      if (op.type === 'add') {
        addStarted = true;
        await addGate;
        return { line_id: 'Lgone', zone_id: 'zA' };
      }
      if (op.type === 'delete') {
        deleted.push(op.line_id);
        zones[0].lines = zones[0].lines.filter((line) => line.line_id !== op.line_id);
        return { line_id: op.line_id };
      }
      return { line_id: op.line_id };
    },
    onStatus() {},
    onTotals() {}
  };
  ui.mountUnified(host, zones, ctx, g.ensureTrailingBlank(g.rowsFromZone(zones[0]).concat([row])));
  const flushing = ui.flushNow();
  const startedAt = Date.now();
  while (!addStarted && Date.now() - startedAt < 1000) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(addStarted, true);
  const live = ui.getUnifiedState().rows.find((r) => r.client_line_key === 'ck_slow_add_reload_delete');
  assert.equal(ui.removeUnifiedRow(live.row_id), true);
  zones[0].lines.push({
    line_id: 'Lgone', item: '丙', unit: '式', qty: 1, unit_price: 5000, amount: 5000,
    tab: '木作工程', client_line_key: 'ck_slow_add_reload_delete', custom: true, addons: []
  });
  ui.mountUnified(host, zones, ctx, null);
  assert.equal(ui.getUnifiedState().rows.some((r) => r.item === '丙'), false);
  releaseAdd();
  await flushing;
  await ui.flushNow();
  assert.deepEqual(deleted, ['Lgone']);
  assert.equal(ui.getUnifiedState().rows.some((r) => r.item === '丙'), false);
});

test('GB-56 a late save reply older than the page does not roll the revision back', async () => {
  const start = mainJs.indexOf('function writeCall_(fn)');
  const end = mainJs.indexOf('\n  var conflictPending_', start);
  assert.ok(start > 0 && end > start);
  const fnSrc = mainJs.slice(start, end);
  const sandbox = {
    restoreChoicePending_: false,
    staffView: { quote: { draft_revision: 7 }, editable: true },
    draftRevision_() { return sandbox.staffView.quote.draft_revision; },
    CONFLICT_MSG: 'conflict',
    writeChain_: Promise.resolve(),
    Promise, Object, Number, isFinite
  };
  vm.runInNewContext(fnSrc + '\nthis.__writeCall = writeCall_;', sandbox);
  const res = await sandbox.__writeCall(async () => ({
    success: true,
    line: { line_id: 'L1', qty: 1 },
    staff: { quote: { draft_revision: 6 }, editable: true }
  }));
  assert.equal(res.success, true);
  assert.equal(res.line.line_id, 'L1');
  assert.equal(res.staff, undefined);
  assert.equal(sandbox.staffView.quote.draft_revision, 7);
});

test('GB-56 undo after a lost delete reply puts the row back in the quote', async () => {
  const loaded = loadGridUi();
  const handlers = {};
  const host = Object.assign(loaded.host, {
    addEventListener(type, fn) { handlers[type] = fn; },
    contains() { return true; }
  });
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [
      { line_id: 'L1', tab: '木作工程', item: '甲', unit: '式', qty: 1, unit_price: 100, addons: [] },
      { line_id: 'L2', tab: '木作工程', item: '乙', unit: '式', qty: 1, unit_price: 12500, addons: [] }
    ]
  }];
  let revision = 5;
  const adds = [];
  const ctx = reviewCtx(zones, async (op) => {
    if (op.type === 'delete') {
      zones[0].lines = zones[0].lines.filter((line) => line.line_id !== op.line_id);
      revision += 1;
      throw new Error('reply lost');
    }
    if (op.type === 'add') {
      adds.push(op);
      const line = {
        line_id: 'L2b', item: op.payload.item, unit: op.payload.unit, qty: op.payload.qty,
        unit_price: op.payload.unit_price, tab: op.payload.tab, addons: []
      };
      zones[0].lines.push(line);
      revision += 1;
      return { line_id: line.line_id, zone_id: 'zA' };
    }
    return { line_id: op.line_id };
  }, null, {
    getDraftRevision: () => revision,
    adoptDraftRevision: (rev) => { revision = Number(rev); },
    findSavedLine: async (lineId) => ({
      present: zones[0].lines.some((line) => line.line_id === lineId),
      draft_revision: revision
    })
  });
  const rows = zones[0].lines.map((line) => loaded.grid.blankRow(Object.assign({
    zone_id: 'zA', dirty: false, custom: true
  }, line)));
  loaded.ui.mountUnified(host, zones, ctx, loaded.grid.ensureTrailingBlank(rows));
  const yi = () => loaded.ui.getUnifiedState().rows.find((r) => r.item === '乙');
  handlers.click({ target: { closest: () => ({
    getAttribute(name) {
      if (name === 'data-act') return 'delete';
      if (name === 'data-row-id') return yi().row_id;
      return null;
    }
  }) } });
  await loaded.ui.flushNow();
  assert.equal(zones[0].lines.some((line) => line.item === '乙'), false);
  handlers.click({ target: { closest: () => ({ getAttribute: (name) => (name === 'data-act' ? 'undo' : null) }) } });
  await loaded.ui.flushNow();
  assert.equal(adds.length, 1);
  assert.equal(zones[0].lines.some((line) => line.item === '乙'), true);
  assert.equal(!!yi(), true);
  assert.equal(yi().line_id, 'L2b');
});

test('GB-56 undo while a delete is still saving puts the row back', async () => {
  const loaded = loadGridUi();
  const handlers = {};
  const host = Object.assign(loaded.host, {
    addEventListener(type, fn) { handlers[type] = fn; },
    contains() { return true; }
  });
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [
      { line_id: 'L1', tab: '木作工程', item: '甲', unit: '式', qty: 1, unit_price: 100, addons: [] },
      { line_id: 'L2', tab: '木作工程', item: '乙', unit: '式', qty: 1, unit_price: 12500, addons: [] }
    ]
  }];
  let releaseDelete;
  let deleteStarted = false;
  const deleteGate = new Promise((resolve) => { releaseDelete = resolve; });
  const adds = [];
  const ctx = reviewCtx(zones, async (op) => {
    if (op.type === 'delete') {
      deleteStarted = true;
      await deleteGate;
      zones[0].lines = zones[0].lines.filter((line) => line.line_id !== op.line_id);
      return { line_id: op.line_id };
    }
    if (op.type === 'add') {
      adds.push(op);
      zones[0].lines.push({
        line_id: 'L2b', item: op.payload.item, unit: op.payload.unit, qty: op.payload.qty,
        unit_price: op.payload.unit_price, tab: op.payload.tab, addons: []
      });
      return { line_id: 'L2b', zone_id: 'zA' };
    }
    if (op.type === 'apply_layouts') {
      const ids = (op.layouts && op.layouts[0] && op.layouts[0].line_ids) || [];
      if (ids.indexOf('L2') >= 0) throw new Error('排列必須剛好包含受影響空間的每一列');
      return {};
    }
    return { line_id: op.line_id };
  });
  const rows = zones[0].lines.map((line) => loaded.grid.blankRow(Object.assign({
    zone_id: 'zA', dirty: false, custom: true
  }, line)));
  loaded.ui.mountUnified(host, zones, ctx, loaded.grid.ensureTrailingBlank(rows));
  const yi = () => loaded.ui.getUnifiedState().rows.find((r) => r.item === '乙');
  handlers.click({ target: { closest: () => ({
    getAttribute(name) {
      if (name === 'data-act') return 'delete';
      if (name === 'data-row-id') return yi().row_id;
      return null;
    }
  }) } });
  const flushing = loaded.ui.flushNow();
  const startedAt = Date.now();
  while (!deleteStarted && Date.now() - startedAt < 1000) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(deleteStarted, true);
  handlers.click({ target: { closest: () => ({ getAttribute: (name) => (name === 'data-act' ? 'undo' : null) }) } });
  releaseDelete();
  await flushing;
  await loaded.ui.flushNow();
  assert.equal(adds.length, 1);
  assert.equal(!!yi(), true);
  assert.equal(yi().line_id, 'L2b');
  assert.equal(zones[0].lines.some((line) => line.item === '乙'), true);
});

test('GB-56 conflict reload does not autosave over a colleague quantity', async () => {
  const loaded = loadGridUi();
  const handlers = {};
  const host = Object.assign(loaded.host, {
    addEventListener(type, fn) { handlers[type] = fn; },
    contains() { return true; }
  });
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{ line_id: 'L1', tab: '木作工程', item: '層板', unit: '才', qty: 1, unit_price: 100, amount: 100, addons: [] }]
  }];
  const updates = [];
  const ctx = reviewCtx(zones, async (op) => {
    if (op.type === 'update') updates.push(op);
    return { line_id: op.line_id };
  });
  loaded.ui.mountUnified(host, zones, ctx, loaded.grid.ensureTrailingBlank(loaded.grid.rowsFromZone(zones[0])));
  const live = loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  live.qty = 2;
  live.dirty = true;
  loaded.ui.persistDraft();
  const colleague = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{ line_id: 'L1', tab: '木作工程', item: '層板', unit: '才', qty: 3, unit_price: 100, amount: 300, addons: [] }]
  }];
  loaded.ui.mountUnified(host, colleague, ctx, null);
  const merged = loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  assert.equal(Number(merged.qty), 3);
  assert.equal(merged.fieldConflicts[0].field, 'qty');
  assert.equal(Number(merged.fieldConflicts[0].local), 2);
  await loaded.ui.flushNow();
  assert.equal(updates.length, 0);
  assert.equal(Number(loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'L1').qty), 3);
  handlers.click({ target: { closest: () => ({
    getAttribute(name) {
      if (name === 'data-act') return 'keep-local';
      if (name === 'data-row-id') return merged.row_id;
      if (name === 'data-field') return 'qty';
      return null;
    }
  }) } });
  await loaded.ui.flushNow();
  assert.equal(updates.length, 1);
  assert.equal(Number(updates[0].payload.qty), 2);
});

test('GB-56 second conflict reload keeps the unchosen local quantity', async () => {
  const loaded = loadGridUi();
  const host = loaded.host;
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{ line_id: 'L1', tab: '木作工程', item: '層板', unit: '才', qty: 1, unit_price: 100, amount: 100, addons: [] }]
  }];
  const updates = [];
  const ctx = reviewCtx(zones, async (op) => {
    if (op.type === 'update') updates.push(op);
    return { line_id: op.line_id };
  });
  loaded.ui.mountUnified(host, zones, ctx, loaded.grid.ensureTrailingBlank(loaded.grid.rowsFromZone(zones[0])));
  const live = loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  live.qty = 2;
  live.customer_note = '這台說明';
  live.dirty = true;
  loaded.ui.persistDraft();
  const colleague = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [{ line_id: 'L1', tab: '木作工程', item: '層板', unit: '才', qty: 3, unit_price: 100, amount: 300, addons: [] }]
  }];
  loaded.ui.mountUnified(host, colleague, reviewCtx(colleague, ctx.saveOp), null);
  const first = loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  assert.equal(Number(first.qty), 3);
  assert.equal(Number(first.fieldConflicts[0].local), 2);
  loaded.ui.persistDraft();
  loaded.ui.mountUnified(host, colleague, reviewCtx(colleague, ctx.saveOp), null);
  const second = loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  assert.equal(Number(second.qty), 3);
  assert.ok(second.fieldConflicts && second.fieldConflicts.length, 'an unchosen conflict must survive a second reload');
  assert.equal(second.fieldConflicts[0].field, 'qty');
  assert.equal(Number(second.fieldConflicts[0].local), 2);
  assert.equal(Number(second.fieldConflicts[0].server), 3);
  assert.equal(second.customer_note, '這台說明');
  await loaded.ui.flushNow();
  assert.equal(updates.length, 0);
  assert.equal(loaded.ui.hasUnsyncedLocal(), true);
  assert.equal(Number(loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'L1').qty), 3);
});

test('GB-56 zone conflict keeps the colleague space until a choice is made', async () => {
  const loaded = loadGridUi();
  const handlers = {};
  const host = Object.assign(loaded.host, {
    addEventListener(type, fn) { handlers[type] = fn; },
    contains() { return true; }
  });
  const line = { line_id: 'L1', tab: '木作工程', item: '層板', unit: '才', qty: 1, unit_price: 100, amount: 100, addons: [] };
  const zones = [
    { zone_id: 'zA', name: '客廳', lines: [line] },
    { zone_id: 'zB', name: '主臥', lines: [] },
    { zone_id: 'zC', name: '書房', lines: [] }
  ];
  const sent = [];
  const save = async (op) => { sent.push(op); return { line_id: op.line_id }; };
  loaded.ui.mountUnified(host, zones, reviewCtx(zones, save), loaded.grid.ensureTrailingBlank(loaded.grid.rowsFromZone(zones[0])));
  const live = loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  live.zone_id = 'zB';
  live.customer_note = '改放主臥';
  live.dirty = true;
  loaded.ui.persistDraft();
  const colleague = [
    { zone_id: 'zA', name: '客廳', lines: [] },
    { zone_id: 'zB', name: '主臥', lines: [] },
    { zone_id: 'zC', name: '書房', lines: [line] }
  ];
  loaded.ui.holdAutosave(true);
  loaded.ui.mountUnified(host, colleague, reviewCtx(colleague, save), null);
  const merged = loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  assert.equal(merged.zone_id, 'zC', 'an unresolved zone conflict must stay in the colleague space');
  const zoneConflict = (merged.fieldConflicts || []).find((one) => one.field === 'zone_id');
  assert.ok(zoneConflict);
  assert.equal(zoneConflict.local, 'zB');
  assert.equal(zoneConflict.server, 'zC');
  loaded.ui.holdAutosave(false);
  await loaded.ui.flushNow();
  assert.equal(sent.some((op) => op.type === 'apply_layouts'), false);
  assert.equal(sent.some((op) => op.type === 'update'), false);
  assert.equal(loaded.ui.hasUnsyncedLocal(), true);
  loaded.ui.persistDraft();
  loaded.ui.mountUnified(host, colleague, reviewCtx(colleague, save), null);
  const again = loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  assert.equal(again.zone_id, 'zC');
  assert.equal((again.fieldConflicts || []).some((one) => one.field === 'zone_id' && one.local === 'zB'), true);
  handlers.click({ target: { closest: () => ({
    getAttribute(name) {
      if (name === 'data-act') return 'keep-server';
      if (name === 'data-row-id') return again.row_id;
      if (name === 'data-field') return 'zone_id';
      return null;
    }
  }) } });
  const chosen = loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  assert.equal(chosen.zone_id, 'zC', 'choosing the colleague value must restore the colleague space');
  assert.equal((chosen.fieldConflicts || []).some((one) => one.field === 'zone_id'), false);
});

test('GB-56 move-only reload keeps the colleague space until a choice is made', async () => {
  const loaded = loadGridUi();
  const host = loaded.host;
  const line = { line_id: 'L1', tab: '木作工程', item: '層板', unit: '才', qty: 1, unit_price: 100, amount: 100, addons: [] };
  const zones = [
    { zone_id: 'zA', name: '客廳', lines: [line] },
    { zone_id: 'zB', name: '主臥', lines: [] },
    { zone_id: 'zC', name: '書房', lines: [] }
  ];
  const sent = [];
  const save = async (op) => { sent.push(op); return { line_id: op.line_id }; };
  loaded.ui.mountUnified(host, zones, reviewCtx(zones, save), loaded.grid.ensureTrailingBlank(loaded.grid.rowsFromZone(zones[0])));
  const rows = loaded.ui.getUnifiedState().rows;
  const idx = rows.findIndex((r) => r.line_id === 'L1');
  const moved = loaded.grid.moveBlockTo(rows, idx, 'zB', null);
  assert.equal(moved.ok, true);
  assert.equal(rows.find((r) => r.line_id === 'L1').dirty, false);
  loaded.ui.persistDraft();
  const colleague = [
    { zone_id: 'zA', name: '客廳', lines: [] },
    { zone_id: 'zB', name: '主臥', lines: [] },
    { zone_id: 'zC', name: '書房', lines: [line] }
  ];
  loaded.ui.holdAutosave(true);
  loaded.ui.mountUnified(host, colleague, reviewCtx(colleague, save), null);
  const merged = loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'L1');
  assert.equal(merged.zone_id, 'zC', 'a move-only conflict must stay in the colleague space');
  assert.equal((merged.fieldConflicts || []).some((one) => one.field === 'zone_id' && one.local === 'zB' && one.server === 'zC'), true);
  loaded.ui.holdAutosave(false);
  await loaded.ui.flushNow();
  assert.equal(sent.some((op) => op.type === 'apply_layouts'), false);
  assert.equal(loaded.ui.hasUnsyncedLocal(), true);
  assert.equal(loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'L1').zone_id, 'zC');
});

test('GB-56 choosing the parent space moves the addon with it', async () => {
  const loaded = loadGridUi();
  const handlers = {};
  const host = Object.assign(loaded.host, {
    addEventListener(type, fn) { handlers[type] = fn; },
    contains() { return true; }
  });
  const parent = {
    line_id: 'P1', tab: '木作工程', item: '衣櫃', unit: '式', qty: 1, unit_price: 100, amount: 100,
    addons: [{ line_id: 'D1', tab: '木作工程', item: '抽屜', unit: '組', qty: 1, unit_price: 50, amount: 50 }]
  };
  const zones = [
    { zone_id: 'zA', name: '客廳', lines: [parent] },
    { zone_id: 'zB', name: '主臥', lines: [] },
    { zone_id: 'zC', name: '書房', lines: [] }
  ];
  const sent = [];
  const save = async (op) => { sent.push(op); return { line_id: op.line_id }; };
  loaded.ui.mountUnified(host, zones, reviewCtx(zones, save), loaded.grid.flattenZonesToRows(zones));
  const rows = loaded.ui.getUnifiedState().rows;
  const parentIdx = rows.findIndex((r) => r.line_id === 'P1');
  assert.equal(loaded.grid.moveBlockTo(rows, parentIdx, 'zB', null).ok, true);
  const liveParent = rows.find((r) => r.line_id === 'P1');
  const liveAddon = rows.find((r) => r.line_id === 'D1');
  liveParent.customer_note = '主項說明';
  liveParent.dirty = true;
  liveAddon.qty = 2;
  liveAddon.dirty = true;
  loaded.ui.persistDraft();
  const colleagueParent = Object.assign({}, parent, {
    customer_note: '',
    addons: [Object.assign({}, parent.addons[0], { qty: 1 })]
  });
  const colleague = [
    { zone_id: 'zA', name: '客廳', lines: [] },
    { zone_id: 'zB', name: '主臥', lines: [] },
    { zone_id: 'zC', name: '書房', lines: [colleagueParent] }
  ];
  loaded.ui.holdAutosave(true);
  loaded.ui.mountUnified(host, colleague, reviewCtx(colleague, save), null);
  const mergedParent = loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'P1');
  const mergedAddon = loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'D1');
  assert.equal(mergedParent.zone_id, 'zC');
  assert.equal(mergedAddon.zone_id, 'zC');
  assert.equal((mergedParent.fieldConflicts || []).some((one) => one.field === 'zone_id'), true);
  assert.equal((mergedAddon.fieldConflicts || []).some((one) => one.field === 'zone_id'), true);
  loaded.ui.holdAutosave(false);
  await loaded.ui.flushNow();
  assert.equal(sent.some((op) => op.type === 'apply_layouts'), false);
  handlers.click({ target: { closest: () => ({
    getAttribute(name) {
      if (name === 'data-act') return 'keep-local';
      if (name === 'data-row-id') return mergedParent.row_id;
      if (name === 'data-field') return 'zone_id';
      return null;
    }
  }) } });
  const chosenParent = loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'P1');
  const chosenAddon = loaded.ui.getUnifiedState().rows.find((r) => r.line_id === 'D1');
  assert.equal(chosenParent.zone_id, 'zB');
  assert.equal(chosenAddon.zone_id, 'zB');
  assert.equal((chosenParent.fieldConflicts || []).some((one) => one.field === 'zone_id'), false);
  assert.equal((chosenAddon.fieldConflicts || []).some((one) => one.field === 'zone_id'), false);
  await loaded.ui.flushNow();
  const layout = sent.find((op) => op.type === 'apply_layouts');
  assert.ok(layout, 'the chosen block move is saved together');
  const zb = layout.layouts.find((l) => l.zone_id === 'zB');
  const zc = layout.layouts.find((l) => l.zone_id === 'zC');
  assert.equal(zb.line_ids.includes('P1'), true);
  assert.equal(zb.line_ids.includes('D1'), true);
  assert.equal((zc.line_ids || []).includes('P1'), false);
  assert.equal((zc.line_ids || []).includes('D1'), false);
});

test('GB-56 reload after undo keeps a row the lost delete already removed', async () => {
  const loaded = loadGridUi();
  const handlers = {};
  const host = Object.assign(loaded.host, {
    addEventListener(type, fn) { handlers[type] = fn; },
    contains() { return true; }
  });
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [
      { line_id: 'L1', tab: '木作工程', item: '甲', unit: '式', qty: 1, unit_price: 100, addons: [] },
      { line_id: 'L2', tab: '木作工程', item: '乙', unit: '式', qty: 1, unit_price: 12500, addons: [] }
    ]
  }];
  const adds = [];
  const ctx = reviewCtx(zones, async (op) => {
    if (op.type === 'delete') {
      zones[0].lines = zones[0].lines.filter((line) => line.line_id !== op.line_id);
      throw new Error('reply lost');
    }
    if (op.type === 'add') {
      adds.push(op);
      zones[0].lines.push({
        line_id: 'L2b', item: op.payload.item, unit: op.payload.unit, qty: op.payload.qty,
        unit_price: op.payload.unit_price, tab: op.payload.tab, addons: []
      });
      return { line_id: 'L2b', zone_id: 'zA' };
    }
    return { line_id: op.line_id };
  }, null, {
    findSavedLine: async (lineId) => ({
      present: zones[0].lines.some((line) => line.line_id === lineId),
      draft_revision: 6
    })
  });
  const rows = zones[0].lines.map((line) => loaded.grid.blankRow(Object.assign({
    zone_id: 'zA', dirty: false, custom: true
  }, line)));
  loaded.ui.mountUnified(host, zones, ctx, loaded.grid.ensureTrailingBlank(rows));
  const yi = () => loaded.ui.getUnifiedState().rows.find((r) => r.item === '乙');
  handlers.click({ target: { closest: () => ({
    getAttribute(name) {
      if (name === 'data-act') return 'delete';
      if (name === 'data-row-id') return yi().row_id;
      return null;
    }
  }) } });
  await loaded.ui.flushNow();
  assert.equal(zones[0].lines.some((line) => line.item === '乙'), false);
  handlers.click({ target: { closest: () => ({ getAttribute: (name) => (name === 'data-act' ? 'undo' : null) }) } });
  loaded.ui.persistDraft();
  loaded.ui.mountUnified(host, zones, ctx, null);
  assert.equal(!!yi(), true);
  assert.equal(yi().line_id, '');
  await loaded.ui.flushNow();
  assert.equal(adds.length, 1);
  assert.equal(yi().line_id, 'L2b');
  assert.equal(zones[0].lines.some((line) => line.item === '乙'), true);
});

test('GB-56 reload without undo clears a delete the server already finished', async () => {
  const loaded = loadGridUi();
  const handlers = {};
  const host = Object.assign(loaded.host, {
    addEventListener(type, fn) { handlers[type] = fn; },
    contains() { return true; }
  });
  const zones = [{
    zone_id: 'zA',
    name: '客廳',
    lines: [
      { line_id: 'L1', tab: '木作工程', item: '甲', unit: '式', qty: 1, unit_price: 100, addons: [] },
      { line_id: 'L2', tab: '木作工程', item: '乙', unit: '式', qty: 1, unit_price: 100, addons: [] }
    ]
  }];
  const ctx = reviewCtx(zones, async (op) => {
    if (op.type === 'delete') {
      zones[0].lines = zones[0].lines.filter((line) => line.line_id !== op.line_id);
      throw new Error('reply lost');
    }
    return { line_id: op.line_id };
  });
  const rows = zones[0].lines.map((line) => loaded.grid.blankRow(Object.assign({
    zone_id: 'zA', dirty: false, custom: true
  }, line)));
  loaded.ui.mountUnified(host, zones, ctx, loaded.grid.ensureTrailingBlank(rows));
  const yi = () => loaded.ui.getUnifiedState().rows.find((r) => r.item === '乙');
  handlers.click({ target: { closest: () => ({
    getAttribute(name) {
      if (name === 'data-act') return 'delete';
      if (name === 'data-row-id') return yi().row_id;
      return null;
    }
  }) } });
  await loaded.ui.flushNow();
  loaded.ui.persistDraft();
  loaded.ui.mountUnified(host, zones, ctx, null);
  assert.equal(!!yi(), false);
  assert.equal((loaded.ui.getUnifiedState().uncertainDeletes || []).length, 0);
  assert.equal(loaded.ui.hasUnsyncedLocal(), false);
});
