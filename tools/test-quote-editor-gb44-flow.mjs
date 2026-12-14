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
