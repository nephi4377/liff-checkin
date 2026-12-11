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

function loadGridUi() {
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
    setTimeout,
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
