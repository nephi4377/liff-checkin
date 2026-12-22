/**
 * 報價編輯器：試算表式填寫（格子、貼上、加購、即時小計、自動暫存計畫）
 * 客人列不得含單價。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const grid = require(join(root, 'modules/projects/js/quote-editor-grid.js'));
const gridUi = readFileSync(join(root, 'modules/projects/js/quote-editor-grid-ui.js'), 'utf8');
const editorHtml = readFileSync(join(root, 'modules/projects/quote-editor.html'), 'utf8');
const viewHtml = readFileSync(join(root, 'modules/projects/quote-view.html'), 'utf8');

function filled(extra) {
  return grid.blankRow(Object.assign({
    tab: '木作工程',
    item: '層板',
    unit: '才',
    qty: 2,
    unit_price: 500,
    dirty: true,
    custom: true
  }, extra || {}));
}

test('always keeps one blank row; typing in it adds another', () => {
  const rows = grid.ensureTrailingBlank([]);
  assert.equal(rows.length, 1);
  assert.equal(grid.isBlank(rows[0]), true);
  const typed = grid.touchCell(rows, 0, 'item', '衣櫃');
  assert.equal(typed.added, true);
  assert.equal(rows.length, 2);
  assert.equal(grid.isBlank(rows[1]), true);
  const again = grid.touchCell(rows, 0, 'unit', '尺');
  assert.equal(again.added, false);
  assert.equal(rows.length, 2);
});

test('Enter moves down; Enter on the empty bottom row does not stack blanks', () => {
  const rows = grid.ensureTrailingBlank([filled()]);
  assert.equal(rows.length, 2);
  const ontoBlank = grid.commitEnter(rows, 0);
  assert.equal(ontoBlank.added, false);
  assert.equal(ontoBlank.next, 1);
  assert.equal(rows.length, 2);
  const stay = grid.commitEnter(rows, 1);
  assert.equal(stay.added, false);
  assert.equal(stay.next, 1);
  assert.equal(rows.length, 2);
  rows[1].item = '已打字';
  const grown = grid.commitEnter(rows, 1);
  assert.equal(grown.added, true);
  assert.equal(grown.next, 2);
  assert.equal(grid.isBlank(rows[2]), true);
});

test('Tab and arrows move between cells and stop at the edges', () => {
  const bounds = { rows: 2, cols: grid.COLS.length };
  const tab = grid.moveCell({ row: 0, col: 0 }, 'Tab', bounds);
  assert.deepEqual({ row: tab.row, col: tab.col }, { row: 0, col: 1 });
  const wrap = grid.moveCell({ row: 0, col: grid.COLS.length - 1 }, 'Tab', bounds);
  assert.deepEqual({ row: wrap.row, col: wrap.col }, { row: 1, col: 0 });
  const back = grid.moveCell({ row: 1, col: 0 }, 'ShiftTab', bounds);
  assert.deepEqual({ row: back.row, col: back.col }, { row: 0, col: grid.COLS.length - 1 });
  const down = grid.moveCell({ row: 0, col: 2 }, 'ArrowDown', bounds);
  assert.equal(down.row, 1);
  assert.equal(down.col, 2);
  const enter = grid.moveCell({ row: 0, col: 3 }, 'Enter', bounds);
  assert.equal(enter.row, 1);
  assert.equal(enter.col, 3);
  const stuck = grid.moveCell({ row: 0, col: 0 }, 'ArrowUp', bounds);
  assert.equal(stuck.moved, false);
  assert.equal(stuck.row, 0);
  const last = grid.moveCell({ row: 1, col: 1 }, 'Enter', bounds);
  assert.equal(last.moved, false);
  assert.equal(last.needRow, true);
});

test('paste tab-separated rows, including a header, and keep one blank row', () => {
  const rows = grid.ensureTrailingBlank([filled({ item: '原有' })]);
  const text = '工種\t品名\t單位\t數量\t單價\t說明\n' +
    '油漆工程\t天花板\t坪\t10\t1,650\t水泥漆\n' +
    '水電工程\t插座\t個\t3\t450\t';
  const applied = grid.applyClipboard(rows, 1, 0, text);
  assert.equal(applied.count, 2);
  assert.equal(rows[1].tab, '油漆工程');
  assert.equal(rows[1].item, '天花板');
  assert.equal(rows[1].unit, '坪');
  assert.equal(rows[1].qty, '10');
  assert.equal(rows[1].unit_price, '1650');
  assert.equal(rows[2].item, '插座');
  assert.equal(grid.isBlank(rows[rows.length - 1]), true);
  assert.equal(rows.filter(grid.isBlank).length, 1);
});

test('paste starts at the focused column when there is no header', () => {
  const rows = grid.ensureTrailingBlank([]);
  const itemCol = grid.COLS.indexOf('item');
  assert.equal(grid.COLS[0], 'zone_id');
  grid.applyClipboard(rows, 0, itemCol, '抽屜組\t組\t1\t1200');
  assert.equal(rows[0].item, '抽屜組');
  assert.equal(rows[0].unit, '組');
  assert.equal(rows[0].qty, '1');
  assert.equal(rows[0].unit_price, '1200');
  assert.equal(rows[0].tab, '');
});

test('catalog suggestion fills unit and price and stays editable', () => {
  const catalog = [{
    item: '開門高衣櫃-D60H240內',
    unit: '尺',
    price: 6100,
    tab: '木作工程',
    note: '含門片',
    catalog_key: '木作工程::開門高衣櫃-D60H240內',
    note: '基本尺是1.5尺',
    cost_unit: 9999,
    likely_cabinet: true
  }, {
    item: '矽酸鈣天花板',
    unit: '坪',
    price: 1650,
    tab: '油漆工程',
    catalog_key: '油漆工程::矽酸鈣天花板'
  }];
  assert.deepEqual(grid.suggestItems(catalog, '', '', 8), []);
  const tabAll = grid.suggestItems(catalog, '', '木作工程', 8);
  assert.equal(tabAll.length, 1);
  assert.equal(tabAll[0].item, '開門高衣櫃-D60H240內');
  const hits = grid.suggestItems(catalog, '衣櫃', '', 8);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].item, '開門高衣櫃-D60H240內');
  assert.equal('cost_unit' in hits[0], false);
  assert.equal(grid.suggestItems(catalog, '衣', '油漆工程', 8).length, 0);
  const row = grid.blankRow({ item: '衣', note: '先寫的說明' });
  grid.applyCatalogHit(row, hits[0]);
  assert.equal(row.unit, '尺');
  assert.equal(row.unit_price, 6100);
  assert.equal(row.tab, '木作工程');
  assert.equal(row.catalog_key, '木作工程::開門高衣櫃-D60H240內');
  assert.equal(row.note, '先寫的說明');
  const fresh = grid.blankRow();
  grid.applyCatalogHit(fresh, hits[0]);
  assert.equal(fresh.note, '基本尺是1.5尺');
  assert.equal(fresh.internal_note, '基本尺是1.5尺');
  assert.equal(grid.toPayload(fresh, [fresh]).internal_note, '基本尺是1.5尺');
  grid.applyCatalogHit(fresh, { item: '矽酸鈣天花板', unit: '坪', price: 1650, tab: '油漆工程', note: 'AB膠', catalog_key: '油漆工程::矽酸鈣天花板' });
  assert.equal(fresh.internal_note, 'AB膠');
  fresh.internal_note = '自己寫的';
  grid.applyCatalogHit(fresh, hits[0]);
  assert.equal(fresh.internal_note, '自己寫的');
  grid.touchCell([row, grid.blankRow()], 0, 'unit_price', '5000');
  assert.equal(row.unit_price, '5000');
  assert.equal(row.catalog_price, 6100);
});

test('live line, trade, and grand totals round to integer yuan', () => {
  const cab = filled({
    item: '開門高衣櫃',
    unit: '尺',
    qty: 1.5,
    unit_price: 6100,
    is_cabinet: true
  });
  const addon = grid.blankRow({
    parent_row_id: cab.row_id,
    depth: 1,
    tab: '木作工程',
    item: '抽屜組',
    unit: '組',
    qty: 1,
    unit_price: 1200
  });
  const paint = filled({
    tab: '油漆工程',
    item: '天花板',
    unit: '坪',
    qty: 10,
    unit_price: 1650
  });
  const rows = [cab, addon, paint];
  const out = grid.recalc(rows, { measure: 3000, startup: 10000, planning: 0 });
  assert.equal(cab.amount, 9150);
  assert.equal(addon.amount, 1200);
  assert.equal(cab.line_subtotal, 10350);
  assert.equal(out.zone_subtotal, 26850);
  assert.equal(out.groups[0].tab, '木作工程');
  assert.equal(out.groups[0].subtotal, 10350);
  assert.equal(out.groups[1].tab, '油漆工程');
  assert.equal(out.groups[1].subtotal, 16500);
  assert.equal(out.totals.pretax, 26850);
  assert.equal(out.totals.tax, 1343);
  assert.equal(out.totals.with_tax, 28193);
  assert.equal(out.totals.payable, 15193);
});

test('addon row is indented under the cabinet and keeps custom name, qty, price', () => {
  const cab = filled({ item: '開門高衣櫃', unit: '尺', is_cabinet: true, line_id: 'cab1' });
  const rows = grid.ensureTrailingBlank([cab]);
  const added = grid.addAddonRow(rows, 0);
  assert.equal(added.index, 1);
  const child = rows[1];
  assert.equal(child.depth, 1);
  assert.equal(child.parent_row_id, cab.row_id);
  assert.equal(child.parent_line_id, 'cab1');
  assert.equal(child.custom, true);
  assert.equal(child.unit, '組');
  grid.touchCell(rows, 1, 'item', '特殊五金');
  grid.touchCell(rows, 1, 'qty', '2');
  grid.touchCell(rows, 1, 'unit_price', '300');
  assert.equal(rows[1].item, '特殊五金');
  assert.equal(rows[1].qty, '2');
  assert.equal(rows[1].unit_price, '300');
  assert.equal(grid.isBlank(rows[rows.length - 1]), true);
  const plain = filled({ item: '插座' });
  const no = grid.addAddonRow([plain], 0);
  assert.equal(no.index, -1);
});

test('delete, insert, and move keep addon children with the cabinet', () => {
  const cab = filled({ item: '開門高衣櫃', is_cabinet: true });
  const ad = grid.blankRow({
    parent_row_id: cab.row_id, depth: 1, item: '拉籃', unit: '組', qty: 1, unit_price: 800, tab: '木作工程'
  });
  const other = filled({ item: '天花板', tab: '油漆工程' });
  const rows = grid.ensureTrailingBlank([cab, ad, other]);
  const moved = grid.moveRow(rows, 0, 1);
  assert.equal(moved[0].item, '天花板');
  assert.equal(moved[1].item, '開門高衣櫃');
  assert.equal(moved[2].item, '拉籃');
  assert.equal(moved[2].parent_row_id, cab.row_id);
  const back = grid.moveRow(moved, 1, -1);
  assert.equal(back[0].item, '開門高衣櫃');
  assert.equal(back[1].item, '拉籃');
  const inserted = grid.insertBelow(back, 0);
  assert.equal(grid.isBlank(inserted.rows[inserted.index]), true);
  assert.ok(inserted.index > 1);
  const doomed = grid.ensureTrailingBlank([
    filled({ item: '開門高衣櫃', is_cabinet: true, row_id: 'keep' }),
  ]);
  const child = grid.blankRow({
    parent_row_id: 'keep', depth: 1, item: '抽屜', unit: '組', qty: 1, unit_price: 100, tab: '木作工程'
  });
  doomed.splice(1, 0, child);
  const removed = grid.deleteRow(doomed, 0);
  assert.equal(removed.removed.items.length, 2);
  assert.equal(doomed.some((r) => r.item === '抽屜'), false);
  grid.undoDelete(doomed, removed.removed);
  assert.equal(doomed[0].item, '開門高衣櫃');
  assert.equal(doomed[1].item, '抽屜');
  const only = grid.ensureTrailingBlank([]);
  const nope = grid.deleteRow(only, 0);
  assert.equal(nope.removed, null);
  assert.equal(only.length, 1);
});

test('picked addon item hangs under the cabinet', () => {
  const cab = filled({ item: '開門高衣櫃', unit: '尺', is_cabinet: true, line_id: 'cab1' });
  const row = filled({ item: '抽屜組-標準', tab: '木作工程', unit: '組' });
  const rows = grid.ensureTrailingBlank([cab, row]);
  const placed = grid.placeAddonIfNeeded(rows, 1);
  assert.equal(placed.moved, true);
  assert.equal(rows[1].item, '抽屜組-標準');
  assert.equal(rows[1].parent_line_id, 'cab1');
  assert.equal(rows[1].depth, 1);
});

test('autosave plan adds, updates, blocks a price change without a reason, and skips blanks', () => {
  const parent = filled({
    item: '自訂櫃', unit: '尺', qty: 2, unit_price: 1000, custom: true, dirty: true
  });
  const child = grid.blankRow({
    parent_row_id: parent.row_id,
    depth: 1,
    tab: '木作工程',
    item: '特殊五金',
    unit: '組',
    qty: 1,
    unit_price: 400,
    custom: true,
    dirty: true
  });
  const saved = filled({
    line_id: 'l-saved',
    item: '插座',
    unit: '個',
    qty: 2,
    unit_price: 300,
    saved_unit_price: 300,
    dirty: false,
    custom: true
  });
  const changed = filled({
    line_id: 'l-price',
    item: '門片',
    unit: '才',
    qty: 1,
    unit_price: 900,
    saved_unit_price: 700,
    catalog_key: '木作工程::門片',
    custom: false,
    dirty: true,
    price_override_reason: ''
  });
  const rows = grid.ensureTrailingBlank([parent, child, saved, changed]);
  const plan = grid.autosavePlan(rows, { serverLineIds: ['l-saved', 'l-price', 'l-gone'] });
  const types = plan.ops.map((op) => op.type);
  assert.equal(types[0], 'add');
  assert.equal(plan.ops[0].payload.custom, true);
  assert.equal(plan.ops[0].payload.price_override_reason, '自訂項');
  assert.equal(types[1], 'wait');
  assert.equal(types.includes('update'), false);
  assert.ok(types.includes('blocked'));
  assert.deepEqual(plan.localDeletes, ['l-gone']);
  parent.line_id = 'cab-new';
  const plan2 = grid.autosavePlan(rows, { serverLineIds: ['l-saved', 'l-price', 'cab-new'] });
  const childOp = plan2.ops.filter((op) => op.payload && op.payload.item === '特殊五金')[0];
  assert.equal(childOp.type, 'add');
  assert.equal(childOp.payload.parent_line_id, 'cab-new');
  assert.equal(childOp.payload.price_override_reason, '特殊五金自填');
  changed.price_override_reason = '客人要求';
  saved.qty = 4;
  saved.dirty = true;
  const plan3 = grid.autosavePlan(rows, { serverLineIds: ['l-saved', 'l-price', 'cab-new'] });
  const upd = plan3.ops.filter((op) => op.row_id === saved.row_id)[0];
  assert.equal(upd.type, 'update');
  assert.equal(upd.payload.qty, 4);
  const priced = plan3.ops.filter((op) => op.row_id === changed.row_id)[0];
  assert.equal(priced.type, 'update');
  assert.equal(priced.payload.price_override_reason, '客人要求');
});

test('autosave plan asks the server to delete and to save a new order', () => {
  const first = filled({ line_id: 'l-a', item: '甲', unit: '式', qty: 1, unit_price: 100, dirty: false, custom: true, zone_id: 'z1' });
  const second = filled({ line_id: 'l-b', item: '乙', unit: '式', qty: 1, unit_price: 200, dirty: false, custom: true, zone_id: 'z1' });
  const moved = grid.ensureTrailingBlank([second, first]);
  const plan = grid.autosavePlan(moved, { serverLineIdsByZone: { z1: ['l-a', 'l-b'] } });
  const layout = plan.ops.filter((op) => op.type === 'apply_layouts')[0];
  assert.ok(layout);
  assert.deepEqual(layout.layouts[0].line_ids, ['l-b', 'l-a']);
  assert.deepEqual(plan.localDeletes, []);

  const same = grid.autosavePlan(grid.ensureTrailingBlank([first, second]), { serverLineIdsByZone: { z1: ['l-a', 'l-b'] } });
  assert.equal(same.ops.some((op) => op.type === 'apply_layouts'), false);

  const afterDelete = grid.deleteRow(grid.ensureTrailingBlank([first, second]), 0);
  const planDel = grid.autosavePlan(afterDelete.rows, { serverLineIdsByZone: { z1: ['l-a', 'l-b'] } });
  const del = planDel.ops.filter((op) => op.type === 'delete');
  assert.deepEqual(del.map((op) => op.line_id), ['l-a']);
  const left = planDel.ops.filter((op) => op.type === 'apply_layouts')[0];
  assert.ok(left);
  assert.deepEqual(left.layouts[0].line_ids, ['l-b']);

  const localOnly = filled({ line_id: 'local-temp', item: '只在這台', unit: '式', qty: 1, unit_price: 1, dirty: false, custom: true, zone_id: 'z1' });
  const skipLocal = grid.autosavePlan(grid.ensureTrailingBlank([localOnly, second]), { serverLineIdsByZone: { z1: ['l-b'] } });
  assert.equal(skipLocal.ops.some((op) => op.type === 'delete' && op.line_id === 'local-temp'), false);
  assert.equal(skipLocal.ops.some((op) => op.type === 'apply_layouts'), false);
});

test('GB-44 drop onto addon anchors to whole cabinet block (no split)', () => {
  const cabA = filled({
    line_id: 'cabA', item: '衣櫃A', unit: '尺', qty: 1, unit_price: 1000,
    zone_id: 'z1', is_cabinet: true, dirty: false, custom: true
  });
  const adA = filled({
    line_id: 'adA', item: '抽屜A', unit: '組', qty: 1, unit_price: 100,
    zone_id: 'z1', parent_row_id: cabA.row_id, parent_line_id: 'cabA', depth: 1,
    dirty: false, custom: true
  });
  const cabB = filled({
    line_id: 'cabB', item: '衣櫃B', unit: '尺', qty: 1, unit_price: 2000,
    zone_id: 'z1', is_cabinet: true, dirty: false, custom: true
  });
  const adB = filled({
    line_id: 'adB', item: '抽屜B', unit: '組', qty: 1, unit_price: 200,
    zone_id: 'z1', parent_row_id: cabB.row_id, parent_line_id: 'cabB', depth: 1,
    dirty: false, custom: true
  });
  // A 在 B 後面；拖到 B 的加購列 → 應對齊 B 整塊之前，不可變成 cabB, cabA, adA, adB
  const rows = grid.ensureTrailingBlank([cabB, adB, cabA, adA]);
  const res = grid.moveBlockTo(rows, 2, 'z1', adB.row_id);
  assert.equal(res.ok, true);
  assert.equal(res.moved, true);
  const ids = rows.filter((r) => !grid.isBlank(r)).map((r) => r.line_id);
  assert.deepEqual(ids, ['cabA', 'adA', 'cabB', 'adB']);
  assert.equal(ids.indexOf('cabB') + 1, ids.indexOf('adB'));
  assert.equal(ids.indexOf('cabA') + 1, ids.indexOf('adA'));
});

test('GB-44 after emptying a zone, autosave still sends that zone layout', () => {
  const a = filled({
    line_id: 'l-a', item: '甲', unit: '式', qty: 1, unit_price: 100,
    dirty: false, custom: true, zone_id: 'zA'
  });
  const b = filled({
    line_id: 'l-b', item: '乙', unit: '式', qty: 1, unit_price: 200,
    dirty: false, custom: true, zone_id: 'zB'
  });
  const rows = grid.ensureTrailingBlank([a, b]);
  // 模擬存檔成功後重畫：serverIds 已對齊
  const serverIdsByZone = { zA: ['l-a'], zB: ['l-b'] };
  // 把 zA 最後一項搬到 zB（搬空來源區）
  const moved = grid.moveBlockTo(rows, 0, 'zB', null);
  assert.equal(moved.ok, true);
  const plan = grid.autosavePlan(rows, {
    serverLineIdsByZone: serverIdsByZone,
    knownZoneIds: ['zA', 'zB']
  });
  const lay = plan.ops.filter((op) => op.type === 'apply_layouts')[0];
  assert.ok(lay, 'must send apply_layouts');
  const byZ = Object.fromEntries(lay.layouts.map((l) => [l.zone_id, l.line_ids]));
  assert.deepEqual(byZ.zA, []);
  assert.deepEqual(byZ.zB, ['l-b', 'l-a']);

  // 模擬存檔成功重畫後 serverIds 已更新，再把 zB 最後一項搬光
  const serverAfter = { zA: [], zB: ['l-b', 'l-a'] };
  let idxA = -1;
  rows.forEach((r, i) => { if (r && r.line_id === 'l-a') idxA = i; });
  const moved2 = grid.moveBlockTo(rows, idxA, 'zA', null);
  assert.equal(moved2.ok, true);
  let idxB = -1;
  rows.forEach((r, i) => { if (r && r.line_id === 'l-b') idxB = i; });
  const moved3 = grid.moveBlockTo(rows, idxB, 'zA', null);
  assert.equal(moved3.ok, true);
  const plan2 = grid.autosavePlan(rows, {
    serverLineIdsByZone: serverAfter,
    knownZoneIds: ['zA', 'zB']
  });
  const lay2 = plan2.ops.filter((op) => op.type === 'apply_layouts')[0];
  assert.ok(lay2);
  const byZ2 = Object.fromEntries(lay2.layouts.map((l) => [l.zone_id, l.line_ids]));
  assert.deepEqual(byZ2.zB, []);
  assert.ok(byZ2.zA.indexOf('l-a') >= 0);
  assert.ok(byZ2.zA.indexOf('l-b') >= 0);
});

test('GB-44 moveRow stops at zone boundary; same-zone still works', () => {
  const a = filled({
    line_id: 'a', item: '甲', unit: '式', qty: 1, unit_price: 1,
    dirty: false, custom: true, zone_id: 'z1'
  });
  const b = filled({
    line_id: 'b', item: '乙', unit: '式', qty: 1, unit_price: 1,
    dirty: false, custom: true, zone_id: 'z1'
  });
  const c = filled({
    line_id: 'c', item: '丙', unit: '式', qty: 1, unit_price: 1,
    dirty: false, custom: true, zone_id: 'z2'
  });
  const rows = grid.ensureTrailingBlank([a, b, c]);
  grid.moveRow(rows, 1, 1);
  assert.equal(grid.getLastMoveRowResult().blocked, 'zone-boundary');
  assert.equal(rows[0].line_id, 'a');
  assert.equal(rows[1].line_id, 'b');
  grid.moveRow(rows, 1, -1);
  assert.equal(grid.getLastMoveRowResult().moved, true);
  assert.equal(rows[0].line_id, 'b');
  assert.equal(rows[1].line_id, 'a');
});

test('GB-44 moveBlockTo keeps cabinet addons together across zones; totals unchanged', () => {
  const fees = { measure: 1000, startup: 2000, planning: 500 };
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
  const rows = grid.ensureTrailingBlank([cab, ad, paint]);
  grid.recalc(rows, fees);
  const before = grid.recalc(rows, fees);
  const pretax0 = before.zone_subtotal;
  const totals0 = before.totals;

  const res = grid.moveBlockTo(rows, 0, 'zB', null);
  assert.equal(res.ok, true);
  assert.equal(res.moved, true);
  assert.equal(rows[0].line_id, 'p1');
  assert.equal(rows[1].line_id, 'cab1');
  assert.equal(rows[2].line_id, 'ad1');
  assert.equal(rows[1].zone_id, 'zB');
  assert.equal(rows[2].zone_id, 'zB');
  assert.equal(rows[2].parent_line_id, 'cab1');

  const after = grid.recalc(rows, fees);
  assert.equal(after.zone_subtotal, pretax0);
  assert.equal(after.totals.pretax, totals0.pretax);
  assert.equal(after.totals.tax, totals0.tax);
  assert.equal(after.totals.with_tax, totals0.with_tax);
  assert.equal(after.totals.payable, totals0.payable);

  const layouts = grid.layoutsFromRows(rows, { includeZoneIds: ['zA', 'zB'] });
  const byZ = Object.fromEntries(layouts.map((l) => [l.zone_id, l.line_ids]));
  assert.deepEqual(byZ.zA, []);
  assert.deepEqual(byZ.zB, ['p1', 'cab1', 'ad1']);

  const plan = grid.autosavePlan(rows, {
    serverLineIdsByZone: { zA: ['cab1', 'ad1'], zB: ['p1'] }
  });
  const lay = plan.ops.filter((op) => op.type === 'apply_layouts')[0];
  assert.ok(lay);
  assert.equal(lay.layouts.length, 2);
});

test('customer lines keep unit, qty, and amount, never unit price', () => {
  const cab = filled({
    item: '開門高衣櫃', unit: '尺', qty: 1.5, unit_price: 6100, is_cabinet: true, line_id: 'c1'
  });
  const ad = grid.blankRow({
    parent_row_id: cab.row_id,
    parent_line_id: 'c1',
    depth: 1,
    item: '抽屜',
    unit: '組',
    qty: 1,
    unit_price: 1200,
    tab: '木作工程'
  });
  grid.recalc([cab, ad], {});
  const lines = grid.toCustomerLines([cab, ad, grid.blankRow()]);
  const text = JSON.stringify(lines);
  assert.equal(text.includes('unit_price'), false);
  assert.equal(text.includes('catalog_price'), false);
  assert.equal(lines[0].unit, '尺');
  assert.equal(lines[0].qty, 1.5);
  assert.equal(lines[0].amount, 9150);
  assert.equal(lines[0].addons[0].item, '抽屜');
  assert.equal(lines[0].addons[0].amount, 1200);
  assert.equal(lines[0].line_subtotal, 10350);
});

test('local draft keeps unsaved rows and hides rows removed on this browser', () => {
  const zone = {
    zone_id: 'z1',
    name: '客廳',
    lines: [{
      line_id: 'l1',
      item: '層板',
      unit: '才',
      qty: 1,
      unit_price: 100,
      amount: 100,
      tab: '木作工程',
      addons: []
    }, {
      line_id: 'l2',
      item: '要拿掉',
      unit: '式',
      qty: 1,
      unit_price: 50,
      amount: 50,
      tab: '其他',
      addons: []
    }]
  };
  const serverRows = grid.rowsFromZone(zone);
  assert.equal(grid.isBlank(serverRows[serverRows.length - 1]), true);
  const localRows = serverRows.map((r) => Object.assign({}, r));
  const kept = localRows.filter((r) => r.line_id === 'l1')[0];
  kept.item = '層板改名';
  kept.dirty = true;
  const extra = filled({ item: '還沒存', line_id: '' });
  const merged = grid.mergeLocal(serverRows, localRows.concat([extra]), ['l2']);
  assert.equal(merged.some((r) => r.line_id === 'l2'), false);
  assert.equal(merged.some((r) => r.item === '層板改名'), true);
  assert.equal(merged.some((r) => r.item === '還沒存'), true);
  assert.equal(grid.isBlank(merged[merged.length - 1]), true);
});

test('GB-48 a cabinet whose note mentions 抽屜 is never hung under itself', () => {
  // 品名像櫃子、備註又提到抽屜：以前會把自己當成自己的櫃子，永遠存不進去
  const tv = filled({ item: '電視矮櫃', unit: '尺', note: '含抽屜1', line_id: '' });
  const rows = grid.ensureTrailingBlank([tv]);
  const alone = grid.placeAddonIfNeeded(rows, 0);
  assert.equal(alone.moved, false);
  assert.equal(rows[0].parent_row_id, '');
  assert.equal(rows[0].depth, 0);

  const cab = filled({ item: '開門高衣櫃', unit: '尺', is_cabinet: true, line_id: 'cab1' });
  const tv2 = filled({ item: '電視矮櫃', unit: '尺', note: '含抽屜1', line_id: '' });
  const rows2 = grid.ensureTrailingBlank([cab, tv2]);
  grid.placeAddonIfNeeded(rows2, 1);
  rows2.forEach((r) => {
    if (r.parent_row_id) assert.notEqual(r.parent_row_id, r.row_id);
  });
});

test('GB-48 rows that are typed but cannot be saved yet are reported, not called saved', () => {
  const ok = filled({ item: '層板', line_id: 'l1', dirty: false });
  const noPrice = filled({ item: '客製鐵件', unit: '式', qty: 1, unit_price: '' });
  const noUnit = filled({ item: '玻璃隔間', unit: '', qty: 2, unit_price: 3000 });
  const onlyTrade = grid.blankRow({ tab: '木作工程', zone_id: 'z1' });
  const rows = grid.ensureTrailingBlank([ok, noPrice, noUnit, onlyTrade]);
  const list = grid.incompleteRows(rows);
  assert.equal(list.length, 2);
  assert.equal(list[0].item, '客製鐵件');
  assert.equal(list[0].missing.join(','), '單價');
  assert.equal(list[1].missing.join(','), '單位');
  const msg = grid.incompleteMessage(rows);
  assert.match(msg, /有 2 列還沒存進報價/);
  assert.match(msg, /客製鐵件/);
  assert.equal(grid.incompleteMessage(grid.ensureTrailingBlank([ok, onlyTrade])), '');
});

test('GB-48 unsaved rows restored from an earlier visit get fresh row ids', () => {
  const zone = {
    zone_id: 'z1',
    name: '客廳',
    lines: [
      { line_id: 'l1', item: '層板', unit: '才', qty: 1, unit_price: 100, amount: 100, tab: '木作工程', addons: [] },
      { line_id: 'l2', item: '開門高衣櫃', unit: '尺', qty: 2, unit_price: 6100, amount: 12200, tab: '木作工程', is_cabinet: true, addons: [] }
    ]
  };
  const serverRows = grid.rowsFromZone(zone);
  const serverIds = serverRows.map((r) => r.row_id);
  // 上次留在這台的未存列：列號剛好和這次伺服器列撞號，還指著「上次的」櫃子列號
  const staleParent = { row_id: 'old-cab', line_id: 'l2', item: '開門高衣櫃' };
  const staleChild = filled({ item: '抽屜', unit: '組', qty: 1, unit_price: 1200, line_id: '', depth: 1 });
  staleChild.row_id = serverIds[0];
  staleChild.parent_row_id = 'old-cab';
  const staleSelf = filled({ item: '電視矮櫃', unit: '尺', line_id: '', depth: 1 });
  staleSelf.row_id = serverIds[1];
  staleSelf.parent_row_id = serverIds[1];
  const merged = grid.mergeLocal(serverRows, [staleParent, staleChild, staleSelf], []);
  const ids = merged.map((r) => r.row_id);
  assert.equal(new Set(ids).size, ids.length, 'row ids must be unique after merge');
  const child = merged.filter((r) => r.item === '抽屜')[0];
  assert.equal(child.parent_line_id, 'l2');
  assert.equal(child.parent_row_id, '');
  const self = merged.filter((r) => r.item === '電視矮櫃')[0];
  assert.equal(self.parent_row_id, '');
  assert.equal(self.parent_line_id, '');
  assert.equal(self.depth, 0);
});

// ---- GB-48 試用（網址 trial=edit）：每列帶固定編號，同品項的兩列不會被當成重複 ----

const CABINET = { tab: '木作工程', item: '開門高衣櫃-D60H240內', unit: '尺', unit_price: 6100, catalog_key: '木作工程::開門高衣櫃-D60H240內', catalog_price: 6100, custom: false, zone_id: 'z1' };

test('GB-48 E9: every unsaved row gets its own fixed key; two cabinets of the same item stay two rows', () => {
  const left = filled(Object.assign({}, CABINET, { qty: 8 }));
  const right = filled(Object.assign({}, CABINET, { qty: 6 }));
  const saved = filled({ line_id: 'l-old', dirty: false, item: '層板' });
  const rows = grid.ensureTrailingBlank([left, right, saved]);

  // 沒發編號（現用版本）：送出的新增不帶編號欄位
  const plain = grid.autosavePlan(rows, {}).ops.filter((op) => op.type === 'add');
  assert.equal(plain.length, 2);
  plain.forEach((op) => assert.equal('client_line_key' in op, false));

  assert.equal(grid.ensureClientLineKeys(rows), 2);
  assert.match(left.client_line_key, /^[A-Za-z0-9_-]{8,64}$/, 'must match what the backend accepts');
  assert.notEqual(left.client_line_key, right.client_line_key, 'same item, still two different rows');
  assert.equal(saved.client_line_key, undefined, 'rows already in the quote are left alone');
  assert.equal(rows[rows.length - 1].client_line_key, undefined, 'the empty bottom row gets no key');

  const keys = [left.client_line_key, right.client_line_key];
  assert.equal(grid.ensureClientLineKeys(rows), 0, 'asking again must not change the keys');
  assert.deepEqual([left.client_line_key, right.client_line_key], keys);

  const adds = grid.autosavePlan(rows, {}).ops.filter((op) => op.type === 'add');
  assert.deepEqual(adds.map((op) => op.client_line_key), keys);
  assert.deepEqual(adds.map((op) => op.payload.qty), [8, 6]);
  assert.equal(adds[0].payload.catalog_key, adds[1].payload.catalog_key);

  // 兩列不小心拿到同一個編號：後面那列換新的，前面那列不動
  right.client_line_key = left.client_line_key;
  assert.equal(grid.ensureClientLineKeys(rows), 1);
  assert.equal(left.client_line_key, keys[0]);
  assert.notEqual(right.client_line_key, left.client_line_key);
});

test('GB-48 E9: after a reload, a row the backend already has is recognised by its key instead of shown twice', () => {
  const key = 'ck_0123456789abcdef0123456789abcdef';
  const zone = {
    zone_id: 'z1',
    name: '客廳',
    lines: [
      { line_id: 'l-cab', client_line_key: key, catalog_key: CABINET.catalog_key, item: CABINET.item, unit: '尺', qty: 8, unit_price: 6100, amount: 48800, tab: '木作工程', is_cabinet: true, addons: [] },
      { line_id: 'l-other', item: '層板', unit: '才', qty: 1, unit_price: 100, amount: 100, tab: '木作工程', addons: [] }
    ]
  };
  const localCab = filled(Object.assign({}, CABINET, { qty: '8', client_line_key: key, is_cabinet: true }));
  localCab.row_id = 'old-cab';
  const localDrawer = filled({ item: '特殊五金', unit: '式', qty: 1, unit_price: 500, depth: 1, client_line_key: 'ck_drawer_0001' });
  localDrawer.parent_row_id = 'old-cab';
  // 同品項的第二座櫃子，還沒存：不能被第一座吃掉
  const localSecond = filled(Object.assign({}, CABINET, { qty: 6, client_line_key: 'ck_second_0002' }));

  const merged = grid.mergeLocal(grid.rowsFromZone(zone), [localCab, localDrawer, localSecond], []);
  const cabs = merged.filter((r) => r.item === CABINET.item);
  assert.equal(cabs.length, 2, 'one saved cabinet + one still-unsaved cabinet');
  const adopted = cabs.find((r) => r.client_line_key === key);
  assert.equal(adopted.line_id, 'l-cab');
  assert.equal(adopted.dirty, false, 'nothing changed since it was saved');
  const second = cabs.find((r) => r.client_line_key === 'ck_second_0002');
  assert.equal(second.line_id || '', '');
  assert.equal(second.qty, 6);
  const drawer = merged.find((r) => r.item === '特殊五金');
  assert.equal(drawer.parent_line_id, 'l-cab', 'the add-on typed under it follows the saved cabinet');
  assert.equal(merged.indexOf(drawer), merged.indexOf(adopted) + 1);

  const adds = grid.autosavePlan(merged, { serverLineIdsByZone: { z1: ['l-cab', 'l-other'] } }).ops;
  assert.deepEqual(adds.filter((op) => op.type === 'add').map((op) => op.client_line_key), ['ck_drawer_0001', 'ck_second_0002']);
  assert.equal(adds.some((op) => op.type === 'delete'), false);

  // 那次送出之後這台又改了數量：字留著，標成還沒存，之後走「更新」而不是再新增
  const editedLocal = Object.assign({}, localCab, { qty: 9, customer_note: '左牆' });
  grid.rememberBase(Object.assign({}, localCab, { qty: 8 }));
  editedLocal.base = Object.assign({}, localCab.base);
  const merged2 = grid.mergeLocal(grid.rowsFromZone(zone), [editedLocal], []);
  const kept = merged2.find((r) => r.line_id === 'l-cab');
  assert.equal(kept.qty, 9);
  assert.equal(kept.customer_note, '左牆');
  assert.equal(kept.dirty, true);
  assert.equal(merged2.filter((r) => r.item === CABINET.item).length, 1);
  const ops2 = grid.autosavePlan(merged2, { serverLineIdsByZone: { z1: ['l-cab', 'l-other'] } }).ops;
  assert.deepEqual(ops2.map((op) => op.type), ['update']);

  // 沒有編號的列（現用版本）照舊：不做任何認回
  const noKey = Object.assign({}, localCab);
  delete noKey.client_line_key;
  const merged3 = grid.mergeLocal(grid.rowsFromZone(zone), [noKey], []);
  assert.equal(merged3.filter((r) => r.item === CABINET.item).length, 2);

  // 送出時數量是 8，回應沒收到。同事改成 4 並加了說明。這台沒再改，重載要留同事的
  const sentBase = Object.assign({}, localCab, { qty: 8 });
  grid.rememberBase(sentBase);
  const colleagueZone = {
    zone_id: 'z1',
    name: '客廳',
    lines: [
      { line_id: 'l-cab', client_line_key: key, catalog_key: CABINET.catalog_key, item: CABINET.item, unit: '尺', qty: 4, unit_price: 6100, amount: 24400, tab: '木作工程', customer_note: '同事改的', is_cabinet: true, addons: [] }
    ]
  };
  const mergedColleague = grid.mergeLocal(grid.rowsFromZone(colleagueZone), [sentBase], []);
  const keptColleague = mergedColleague.find((r) => r.line_id === 'l-cab');
  assert.equal(Number(keptColleague.qty), 4);
  assert.equal(keptColleague.customer_note, '同事改的');
  assert.equal(keptColleague.dirty, false);

  const editedAfterSend = Object.assign({}, sentBase, { qty: 9, base: Object.assign({}, sentBase.base) });
  const mergedMine = grid.mergeLocal(grid.rowsFromZone(colleagueZone), [editedAfterSend], []);
  const mineHit = mergedMine.find((r) => r.line_id === 'l-cab');
  assert.equal(Number(mineHit.qty), 4);
  assert.equal(mineHit.fieldConflicts[0].field, 'qty');
  assert.equal(Number(mineHit.fieldConflicts[0].local), 9);

  const movedZone = {
    zone_id: 'z1',
    name: '客廳',
    lines: [
      { line_id: 'l-cab', client_line_key: key, catalog_key: CABINET.catalog_key, item: CABINET.item, unit: '尺', qty: 4, unit_price: 6100, amount: 24400, tab: '木作工程', customer_note: '同事搬來', is_cabinet: true, addons: [] }
    ]
  };
  const blankZoneLocal = Object.assign({}, sentBase, { zone_id: '', base: Object.assign({}, sentBase.base, { zone_id: '' }) });
  const mergedMove = grid.mergeLocal(grid.rowsFromZone(movedZone), [blankZoneLocal], []);
  assert.equal(mergedMove.find((r) => r.line_id === 'l-cab').zone_id, 'z1');
  const payload = grid.toPayload(filled({ qty: '１', unit_price: '1,200' }), []);
  assert.equal(payload.qty, 1);
  assert.equal(payload.unit_price, 1200);
  const catalogPayload = grid.toPayload(filled({
    customer_note: '白色',
    internal_note: '',
    note: 'AB膠/二批/二面漆'
  }), []);
  assert.equal(catalogPayload.note, 'AB膠/二批/二面漆');
  const loaded = grid.rowsFromZone({
    zone_id: 'z1',
    name: '客廳',
    lines: [{
      line_id: 'p1', item: '矽酸鈣/石膏天花板-水泥漆', unit: '坪', qty: 1, unit_price: 1650, amount: 1650,
      tab: '油漆工程', customer_note: '白色', note: 'AB膠/二批/二面漆', addons: []
    }]
  }).find((r) => r.line_id === 'p1');
  assert.equal(loaded.note, 'AB膠/二批/二面漆');
  assert.equal(grid.toPayload(loaded, []).note, 'AB膠/二批/二面漆');
  const cleared = grid.rowsFromZone({
    zone_id: 'z1',
    name: '客廳',
    lines: [{
      line_id: 'n1', item: '層板', unit: '才', qty: 1, unit_price: 100, amount: 100,
      tab: '木作工程', customer_note: '', internal_note: '向師傅殺價', note: '向師傅殺價', addons: []
    }]
  }).find((r) => r.line_id === 'n1');
  cleared.internal_note = '';
  assert.equal(grid.toPayload(cleared, []).internal_note, '');
  assert.equal(grid.toPayload(cleared, []).note, '');
  const picked = grid.blankRow();
  grid.applyCatalogHit(picked, {
    item: '矽酸鈣/石膏天花板-水泥漆',
    unit: '坪',
    price: 1650,
    tab: '油漆工程',
    note: 'AB膠/二批/二面漆',
    catalog_key: '油漆工程::矽酸鈣/石膏天花板-水泥漆'
  });
  grid.touchCell([picked], 0, 'internal_note', '');
  assert.equal(picked.internal_note, '');
  assert.equal(String(picked.note || ''), '');
  assert.equal(grid.toPayload(picked, [picked]).internal_note, '');
  assert.equal(grid.toPayload(picked, [picked]).note, '');
  picked.qty = 2;
  assert.equal(grid.toPayload(picked, [picked]).note, '');
});

test('GB-56 clearing an unsaved catalog note one character at a time does not send the old spec', () => {
  const spec = '基本尺是1.5尺';
  const row = grid.blankRow();
  grid.applyCatalogHit(row, {
    item: '側板層板',
    unit: '尺',
    price: 3000,
    tab: '木作工程',
    note: spec,
    catalog_key: '木作工程::側板層板'
  });
  for (let n = spec.length - 1; n >= 0; n--) {
    grid.touchCell([row], 0, 'internal_note', spec.slice(0, n));
  }
  assert.equal(row.internal_note, '');
  assert.equal(String(row.note || ''), '');
  assert.equal(grid.toPayload(row, [row]).note, '');
  assert.equal(grid.toPayload(row, [row]).internal_note, '');
  row.internal_note = '自己寫的';
  row.note = spec;
  grid.touchCell([row], 0, 'internal_note', '');
  assert.equal(grid.toPayload(row, [row]).note, '');
});

test('GB-56 a stored amount stays on the page until qty or unit price changes', () => {
  const rows = grid.rowsFromZone({
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'Lamt', item: '長料', unit: '式', qty: 1000, unit_price: 13, amount: 12500,
      tab: '木作工程', customer_note: '', internal_note: '', custom: true, addons: []
    }]
  });
  const shown = grid.recalc(rows, {});
  assert.equal(rows.find((r) => r.line_id === 'Lamt').amount, 12500);
  assert.equal(shown.totals.pretax, 12500);
  const live = rows.find((r) => r.line_id === 'Lamt');
  live.qty = 1001;
  const changed = grid.recalc(rows, {});
  assert.equal(live.amount, 13013);
  assert.equal(changed.totals.pretax, 13013);
});

test('GB-56 clearing a note after re-pick or rename does not send the earlier catalog spec', () => {
  const wardrobe = '基本尺是1.5尺';
  const row = grid.blankRow();
  const rows = [row, grid.blankRow()];
  grid.applyCatalogHit(row, {
    item: '衣櫃A', unit: '尺', price: 3000, tab: '木作工程',
    note: wardrobe, catalog_key: '木作工程::衣櫃A'
  });
  grid.touchCell(rows, 0, 'internal_note', '自己寫的');
  grid.applyCatalogHit(row, {
    item: '踢腳板', unit: '尺', price: 500, tab: '木作工程',
    note: '', catalog_key: '木作工程::踢腳板'
  });
  grid.touchCell(rows, 0, 'internal_note', '');
  grid.touchCell(rows, 0, 'qty', 1);
  assert.equal(row.internal_note, '');
  assert.equal(String(row.note || ''), '');
  assert.equal(grid.toPayload(row, rows).note, '');
  assert.equal(grid.toPayload(row, rows).internal_note, '');

  const renamed = grid.blankRow();
  const renamedRows = [renamed, grid.blankRow()];
  grid.applyCatalogHit(renamed, {
    item: '天花漆', unit: '坪', price: 800, tab: '油漆工程',
    note: '二批二面', catalog_key: '油漆工程::天花漆'
  });
  grid.touchCell(renamedRows, 0, 'internal_note', '自己寫的');
  grid.touchCell(renamedRows, 0, 'item', '天花漆特');
  grid.touchCell(renamedRows, 0, 'internal_note', '');
  assert.equal(renamed.internal_note, '');
  assert.equal(String(renamed.note || ''), '');
  assert.equal(grid.toPayload(renamed, renamedRows).note, '');
});

test('editor page wires the sheet; customer page still has no unit price column', () => {
  assert.match(editorHtml, /quote-editor-grid\.js/);
  assert.match(editorHtml, /quote-editor-grid-ui\.js/);
  assert.match(editorHtml, /同一張表/);
  assert.match(gridUi, /mountUnified/);
  assert.match(gridUi, /zone_id/);
  assert.match(gridUi, /＋新空間/);
  assert.match(editorHtml, /（自填）/);
  assert.match(gridUi, /data-suggest-custom/);
  assert.match(gridUi, /（自填）/);
  assert.match(gridUi, /ensureZoneForRow/);
  assert.match(gridUi, /btn-row-delete/);
  assert.match(gridUi, /btn-row-insert/);
  assert.match(gridUi, /btn-row-up/);
  assert.match(gridUi, /btn-row-down/);
  assert.match(gridUi, /btn-addon-add/);
  assert.match(gridUi, /＋加購/);
  assert.match(gridUi, /paste/);
  assert.match(gridUi, /自動暫存/);
  assert.match(gridUi, /op.type === 'delete'/);
  assert.match(gridUi, /apply_layouts/);
  assert.match(gridUi, /moveBlockTo/);
  assert.match(gridUi, /zone-section-head/);
  assert.match(gridUi, /data-act="move-to"/);
  assert.match(gridUi, /drag-handle/);
  assert.match(gridUi, /knownZoneIds/);
  assert.match(gridUi, /flushQueued/);
  assert.match(gridUi, /reviveRowsForServer/);
  assert.match(gridUi, /qe-zone-picker/);
  assert.match(gridUi, /zone-boundary/);
  assert.match(gridUi, /isTypingTarget/);
  assert.match(gridUi, /moveBlockTo\(st\.rows, idx, el\.value/);
  assert.match(gridUi, /prev\.undoStack/);
  assert.match(gridUi, /serverIdsByZone\[zone\.zone_id\] = collectIds/);
  assert.match(gridUi, /stampSavedLine/);
  assert.match(gridUi, /pruneStaleZoneRefs/);
  assert.match(editorHtml, /qe-zone-picker/);
  assert.match(readFileSync(join(root, 'shared/js/accounting_api.js'), 'utf8'), /quote_editor_apply_zone_layouts/);
  assert.match(readFileSync(join(root, 'modules/projects/js/quote-editor-main.js'), 'utf8'), /apply_layouts/);
  assert.match(readFileSync(join(root, 'modules/projects/js/quote-editor-main.js'), 'utf8'), /op\.type !== 'apply_layouts'/);
  assert.match(readFileSync(join(root, 'modules/projects/js/quote-editor-main.js'), 'utf8'), /stampSavedLine_/);
  assert.match(readFileSync(join(root, 'modules/projects/js/quote-editor-main.js'), 'utf8'), /別人剛改過這份報價/);
  assert.match(readFileSync(join(root, 'modules/projects/js/quote-editor-main.js'), 'utf8'), /err\.conflict = true/);
  assert.doesNotMatch(gridUi, /QUOTE_EDITOR_ENABLED/);
  assert.doesNotMatch(readFileSync(join(root, 'modules/projects/js/quote-editor-grid.js'), 'utf8'), /QUOTE_EDITOR_ENABLED/);
  assert.doesNotMatch(viewHtml, /<th>單價<\/th>/);
  assert.match(viewHtml, /金額/);
});

test('GB-56 parseNum keeps 1,200 / fullwidth / 元; negative price is not persistable', () => {
  assert.equal(grid.parseNum('1,200'), 1200);
  assert.equal(grid.parseNum('１２００'), 1200);
  assert.equal(grid.parseNum('1200元'), 1200);
  assert.equal(grid.parseNum('１，２００'), 1200);
  assert.equal(grid.parseNum('NT$1,200'), 1200);
  assert.equal(grid.roundMoney('1,200'), 1200);
  assert.equal(grid.roundMoney('１２００'), 1200);
  const row = filled({ unit_price: -5, qty: 1 });
  assert.match(grid.incompleteMessage([row]), /單價不可為負數/);
});

test('GB-56 line_id stays after reorder and local restore; inspection export protects accepted rows', () => {
  const a = filled({ line_id: 'L-a', item: '甲', zone_id: 'z1', dirty: false });
  const b = filled({ line_id: 'L-b', item: '乙', zone_id: 'z1', dirty: false });
  const rows = [a, b];
  grid.moveRow(rows, 0, 1);
  assert.equal(rows.find((r) => r.item === '甲').line_id, 'L-a');
  const restoredLocal = grid.blankRow({ line_id: 'L-a', item: '甲改', zone_id: 'z1', dirty: true });
  restoredLocal.base = { line_id: 'L-a', item: '甲', zone_id: 'z1' };
  const restored = grid.mergeLocal(
    [grid.blankRow({ line_id: 'L-a', item: '甲', zone_id: 'z1' })],
    [restoredLocal],
    []
  );
  const kept = restored.find((r) => r.line_id === 'L-a');
  assert.equal(kept.line_id, 'L-a');
  assert.equal(kept.item, '甲改');

  const quote = { quote_id: 'q1', version: 1, draft_revision: 3, project_no: '999', status: 'draft' };
  const handoff = grid.inspectionHandoff(quote, [
    filled({ line_id: 'L-a', item: '甲', zone_id: 'z1', origin_type: 'contract', qty: 2, unit_price: 500 })
  ]);
  assert.equal(handoff.quote_id, 'q1');
  assert.equal(handoff.draft_revision, 3);
  assert.equal(handoff.items[0].line_id, 'L-a');
  assert.equal(handoff.items[0].inspection_key, 'L-a');
  assert.equal(handoff.items[0].origin_type, 'contract');
  const keptAmount = grid.inspectionHandoff(quote, [
    filled({
      line_id: 'L-amt', item: '泥作', zone_id: 'z1', qty: 1000, unit_price: 13,
      saved_qty: 1000, saved_unit_price: 13, saved_amount: 12500, amount: 12500
    })
  ]);
  assert.equal(keptAmount.items[0].price, 12500);
  const changedQty = grid.inspectionHandoff(quote, [
    filled({
      line_id: 'L-amt', item: '泥作', zone_id: 'z1', qty: 1001, unit_price: 13,
      saved_qty: 1000, saved_unit_price: 13, saved_amount: 12500
    })
  ]);
  assert.equal(changedQty.items[0].price, 13013);
  const merged = grid.mergeInspectionHandoff(
    [{ inspection_key: 'L-a', line_id: 'L-a', name: '已驗收名稱', qty: 9, price: 1, completion_percent: 80, verification: { is_ok: true }, status: 'DONE', status_logs: ['kept'] }],
    handoff
  );
  assert.equal(merged[0].verification.is_ok, true);
  assert.equal(merged[0].completion_percent, 80);
  assert.equal(merged[0].name, '已驗收名稱');
  assert.equal(merged[0].qty, 9);
  assert.equal(merged[0].price, 1);
  assert.deepEqual(merged[0].status_logs, ['kept']);
  const statusOnly = grid.mergeInspectionHandoff(
    [{ inspection_key: 'L-a', line_id: 'L-a', name: '已完工名稱', qty: 4, price: 9, completion_percent: '100%', status: 'COMPLETED' }],
    handoff
  );
  assert.equal(statusOnly[0].name, '已完工名稱');
  assert.equal(statusOnly[0].qty, 4);
  assert.equal(statusOnly[0].price, 9);
  assert.equal(statusOnly[0].accepted_locked, true);
  const noKey = grid.mergeInspectionHandoff(
    [
      { name: '沒編號但已驗收', qty: 2, price: 8, verification: { is_ok: true } },
      { inspection_key: 'L-a', line_id: 'L-a', name: '先出現但未驗收', qty: 1, price: 1 },
      { inspection_key: 'L-a', line_id: 'L-a', name: '後出現且已驗收', qty: 7, price: 3, verification: { is_ok: true } }
    ],
    handoff
  );
  assert.ok(noKey.some((row) => row.name === '沒編號但已驗收' && row.accepted_locked));
  assert.equal(noKey.find((row) => row.line_id === 'L-a').name, '後出現且已驗收');
});

test('GB-56 conflict reload keeps only the fields this browser changed', () => {
  const zone = {
    zone_id: 'z1',
    name: '客廳',
    lines: [{
      line_id: 'l1', item: '層板', unit: '才', qty: 1, unit_price: 100, amount: 100,
      tab: '木作工程', customer_note: '', addons: []
    }]
  };
  const localRows = grid.rowsFromZone(zone).map((r) => Object.assign({}, r, { base: r.base ? Object.assign({}, r.base) : r.base }));
  const edited = localRows.find((r) => r.line_id === 'l1');
  edited.customer_note = '左牆';
  edited.dirty = true;
  const colleague = grid.rowsFromZone({
    zone_id: 'z1',
    name: '客廳',
    lines: [{
      line_id: 'l1', item: '層板', unit: '才', qty: 4, unit_price: 250, amount: 1000,
      tab: '木作工程', customer_note: '', addons: []
    }]
  });
  const merged = grid.mergeLocal(colleague, localRows, []);
  const hit = merged.find((r) => r.line_id === 'l1');
  assert.equal(hit.customer_note, '左牆');
  assert.equal(Number(hit.qty), 4);
  assert.equal(Number(hit.unit_price), 250);
  assert.equal(hit.dirty, true);
  const update = grid.autosavePlan(merged, { serverLineIdsByZone: { z1: ['l1'] } }).ops.find((op) => op.type === 'update');
  assert.equal(Number(update.payload.qty), 4);
  assert.equal(Number(update.payload.unit_price), 250);
  assert.equal(update.payload.customer_note, '左牆');

  const localQty = grid.rowsFromZone(zone).map((r) => Object.assign({}, r, { base: r.base ? Object.assign({}, r.base) : r.base }));
  const qtyRow = localQty.find((r) => r.line_id === 'l1');
  qtyRow.qty = 2;
  qtyRow.dirty = true;
  const mergedQty = grid.mergeLocal(colleague, localQty, []);
  const keptQty = mergedQty.find((r) => r.line_id === 'l1');
  assert.equal(Number(keptQty.qty), 4);
  assert.equal(Number(keptQty.unit_price), 250);
  assert.equal(keptQty.fieldConflicts.length, 1);
  assert.equal(keptQty.fieldConflicts[0].field, 'qty');
  assert.equal(Number(keptQty.fieldConflicts[0].local), 2);
  assert.equal(Number(keptQty.fieldConflicts[0].server), 4);
  assert.equal(grid.autosavePlan(mergedQty, { serverLineIdsByZone: { z1: ['l1'] } }).ops.some((op) => op.type === 'update'), false);
  assert.equal(grid.chooseFieldConflict(keptQty, 'qty', 'local'), true);
  assert.equal(Number(keptQty.qty), 2);
  assert.equal(!!keptQty.dirty, true);
  assert.equal(keptQty.fieldConflicts, undefined);

  const againLocal = Object.assign({}, keptQty, {
    qty: 4,
    dirty: true,
    fieldConflicts: [{ field: 'qty', local: 2, server: 4 }],
    base: Object.assign({}, keptQty.base)
  });
  againLocal.customer_note = '這台說明';
  const mergedAgain = grid.mergeLocal(colleague, [againLocal], []);
  const keptAgain = mergedAgain.find((r) => r.line_id === 'l1');
  assert.equal(Number(keptAgain.qty), 4);
  assert.equal(keptAgain.fieldConflicts.length, 1);
  assert.equal(Number(keptAgain.fieldConflicts[0].local), 2);
  assert.equal(Number(keptAgain.fieldConflicts[0].server), 4);
  assert.equal(grid.autosavePlan(mergedAgain, { serverLineIdsByZone: { z1: ['l1'] } }).ops.some((op) => op.type === 'update'), false);
  assert.equal(grid.chooseFieldConflict(keptAgain, 'qty', 'server'), true);
  assert.equal(Number(keptAgain.qty), 4);

  const zoneStart = grid.rowsFromZone({
    zone_id: 'zA',
    name: '客廳',
    lines: [{
      line_id: 'l1', item: '層板', unit: '才', qty: 1, unit_price: 100, amount: 100,
      tab: '木作工程', customer_note: '', addons: []
    }]
  });
  const zoneLocal = zoneStart.map((r) => Object.assign({}, r, { base: r.base ? Object.assign({}, r.base) : r.base }));
  const zoneRow = zoneLocal.find((r) => r.line_id === 'l1');
  zoneRow.zone_id = 'zB';
  zoneRow.customer_note = '改放主臥';
  zoneRow.dirty = true;
  const zoneServer = grid.rowsFromZone({
    zone_id: 'zC',
    name: '書房',
    lines: [{
      line_id: 'l1', item: '層板', unit: '才', qty: 1, unit_price: 100, amount: 100,
      tab: '木作工程', customer_note: '', addons: []
    }]
  });
  const zoneMerged = grid.mergeLocal(zoneServer, zoneLocal, []);
  const zoneHit = zoneMerged.find((r) => r.line_id === 'l1');
  assert.equal(zoneHit.zone_id, 'zC');
  assert.equal(zoneHit.fieldConflicts.some((one) => one.field === 'zone_id' && one.local === 'zB' && one.server === 'zC'), true);
  zoneHit.zone_id = 'zB';
  const zonePlan = grid.autosavePlan(zoneMerged, {
    serverLineIdsByZone: { zA: [], zB: [], zC: ['l1'] },
    knownZoneIds: ['zA', 'zB', 'zC']
  });
  assert.equal(zonePlan.ops.some((op) => op.type === 'apply_layouts'), false);
  assert.equal(zonePlan.ops.some((op) => op.type === 'update'), false);
  assert.equal(grid.chooseFieldConflict(zoneHit, 'zone_id', 'server'), true);
  assert.equal(zoneHit.zone_id, 'zC');

  const moveOnlyLocal = zoneStart.map((r) => Object.assign({}, r, { base: r.base ? Object.assign({}, r.base) : rememberBaseCopy(r) }));
  function rememberBaseCopy(row) {
    return { zone_id: row.zone_id, tab: row.tab, item: row.item, unit: row.unit, qty: row.qty, unit_price: row.unit_price, customer_note: row.customer_note, internal_note: row.internal_note, price_override_reason: row.price_override_reason, catalog_key: row.catalog_key, custom: row.custom };
  }
  const moveOnlyRow = moveOnlyLocal.find((r) => r.line_id === 'l1');
  moveOnlyRow.zone_id = 'zB';
  moveOnlyRow.moved = true;
  moveOnlyRow.dirty = false;
  const moveOnlyMerged = grid.mergeLocal(zoneServer, moveOnlyLocal, []);
  const moveOnlyHit = moveOnlyMerged.find((r) => r.line_id === 'l1');
  assert.equal(moveOnlyHit.zone_id, 'zC');
  assert.equal((moveOnlyHit.fieldConflicts || []).some((one) => one.field === 'zone_id' && one.local === 'zB' && one.server === 'zC'), true);
  const moveOnlyPlan = grid.autosavePlan(moveOnlyMerged, {
    serverLineIdsByZone: { zA: [], zB: [], zC: ['l1'] },
    knownZoneIds: ['zA', 'zB', 'zC']
  });
  assert.equal(moveOnlyPlan.ops.some((op) => op.type === 'apply_layouts'), false);

  const moved = grid.rowsFromZone({
    zone_id: 'z1',
    name: '客廳',
    lines: [{
      line_id: 'l1', item: '層板', unit: '才', qty: 9, unit_price: 3500, amount: 31500,
      tab: '木作工程', customer_note: '同事改的說明', addons: []
    }]
  });
  const stale = grid.blankRow({
    line_id: 'l1', zone_id: 'z1', tab: '木作工程', item: '層板', unit: '才',
    qty: 4, unit_price: 3200, customer_note: '', dirty: true
  });
  delete stale.base;
  const staleMerged = grid.mergeLocal(moved, [stale], []);
  const staleHit = staleMerged.find((r) => r.line_id === 'l1');
  assert.equal(Number(staleHit.qty), 9);
  assert.equal(Number(staleHit.unit_price), 3500);
  assert.equal(staleHit.customer_note, '同事改的說明');
  assert.equal(!!staleHit.dirty, false);

  const sameRev = grid.blankRow({
    line_id: 'l1', zone_id: 'z1', tab: '木作工程', item: '層板', unit: '才',
    qty: 2, unit_price: 100, customer_note: '', dirty: true
  });
  delete sameRev.base;
  const sameMerged = grid.mergeLocal(colleague, [sameRev], [], { draftRevision: 3, serverRevision: 3 });
  const sameHit = sameMerged.find((r) => r.line_id === 'l1');
  assert.equal(Number(sameHit.qty), 2);
  assert.equal(Number(sameHit.unit_price), 100);
});

test('GB-56 renaming a catalog line drops the old catalog key and leftover minimum note', () => {
  const row = grid.blankRow();
  grid.applyCatalogHit(row, {
    item: '側板層板', unit: '尺', price: 3000, tab: '木作工程',
    note: '基本尺是1.5尺', catalog_key: '木作工程::側板層板', likely_cabinet: true
  });
  row.qty = 2;
  row.line_id = 'L1';
  grid.touchCell([row, grid.blankRow()], 0, 'item', '踢腳板');
  assert.equal(row.item, '踢腳板');
  assert.equal(row.catalog_key, '');
  assert.equal(row.custom, true);
  assert.equal(row.internal_note, '');
  assert.equal(grid.toPayload(row, [row]).catalog_key, '');
  assert.equal(grid.toPayload(row, [row]).internal_note, '');
  row.internal_note = '自己寫的';
  row.catalog_note = '基本尺是1.5尺';
  row.catalog_key = '木作工程::側板層板';
  grid.touchCell([row, grid.blankRow()], 0, 'item', '線板');
  assert.equal(row.internal_note, '自己寫的');

  grid.rememberCatalog([{ tab: '木作工程', item: '側板層板', note: '基本尺是1.5尺', catalog_key: '木作工程::側板層板' }]);
  const reloaded = grid.blankRow({
    line_id: 'L2', tab: '木作工程', item: '側板層板', unit: '尺', qty: 2, unit_price: 3000,
    catalog_key: '木作工程::側板層板', internal_note: '基本尺是1.5尺', note: '基本尺是1.5尺', custom: false
  });
  delete reloaded.catalog_note;
  grid.touchCell([reloaded, grid.blankRow()], 0, 'item', '門檻條');
  assert.equal(reloaded.catalog_key, '');
  assert.equal(reloaded.internal_note, '');
  assert.equal(grid.toPayload(reloaded, [reloaded]).internal_note, '');
});

test('GB-56 reloading then switching catalog item replaces the previous catalog spec', () => {
  grid.rememberCatalog([
    { tab: '木作工程', item: '側板層板', note: '基本尺是1.5尺', catalog_key: '木作工程::側板層板' },
    { tab: '木作工程', item: '線板', note: '白色噴漆', catalog_key: '木作工程::線板' }
  ]);
  const row = grid.blankRow({
    line_id: 'L1', tab: '木作工程', item: '側板層板', unit: '尺', qty: 2, unit_price: 3000,
    catalog_key: '木作工程::側板層板', internal_note: '基本尺是1.5尺', note: '', custom: false
  });
  grid.applyCatalogHit(row, {
    item: '線板', unit: '尺', price: 120, tab: '木作工程',
    note: '白色噴漆', catalog_key: '木作工程::線板'
  });
  assert.equal(row.internal_note, '白色噴漆');
  assert.equal(grid.toPayload(row, [row]).internal_note, '白色噴漆');
});

test('GB-56 a later self-cleared note is not restored just because the item was renamed earlier', () => {
  const server = [{
    line_id: 'L1', zone_id: 'z1', tab: '木作工程', item: '門檻條', unit: '尺',
    qty: 2, unit_price: 2500, customer_note: '', internal_note: '裝在衣櫃旁', note: '裝在衣櫃旁',
    catalog_key: '', custom: true
  }];
  const local = grid.blankRow({
    line_id: 'L1', zone_id: 'z1', tab: '木作工程', item: '門檻條', unit: '尺',
    qty: 2, unit_price: 3000, customer_note: '', internal_note: '', note: '',
    catalog_key: '', custom: true, dirty: true,
    catalog_restore: { key: '木作工程::側板層板', item: '側板層板', tab: '木作工程', note: '基本尺是1.5尺', cleared: true }
  });
  local.base = {
    zone_id: 'z1', tab: '木作工程', item: '門檻條', unit: '尺', qty: 2, unit_price: 3000,
    customer_note: '', internal_note: '裝在衣櫃旁', price_override_reason: '', catalog_key: '', custom: true
  };
  const merged = grid.mergeLocal(server, [local], []);
  const hit = merged.find((r) => r.line_id === 'L1');
  assert.equal(hit.internal_note, '');
  assert.equal(Number(hit.unit_price), 2500);
});

test('GB-56 a catalog spec filled by the system does not overwrite a colleague note', () => {
  const server = [{
    line_id: 'L1', zone_id: 'z1', tab: '木作工程', item: '側板層板', unit: '尺',
    qty: 2, unit_price: 3000, customer_note: '', internal_note: '同事註', note: '同事註',
    catalog_key: '木作工程::側板層板', custom: false
  }];
  const local = grid.blankRow({
    line_id: 'L1', zone_id: 'z1', tab: '木作工程', item: '線板', unit: '尺',
    qty: 2, unit_price: 120, customer_note: '', internal_note: '白色噴漆', note: '白色噴漆',
    catalog_key: '木作工程::線板', custom: false, dirty: true, note_auto: 'filled'
  });
  local.base = {
    zone_id: 'z1', tab: '木作工程', item: '側板層板', unit: '尺', qty: 2, unit_price: 3000,
    customer_note: '', internal_note: '基本尺是1.5尺', price_override_reason: '',
    catalog_key: '木作工程::側板層板', custom: false
  };
  const merged = grid.mergeLocal(server, [local], []);
  const hit = merged.find((r) => r.line_id === 'L1');
  assert.equal(hit.item, '線板');
  assert.equal(hit.internal_note, '同事註');
});

test('GB-56 typing a catalog item name back restores the catalog note', () => {
  grid.rememberCatalog([{ tab: '木作工程', item: '側板層板', note: '基本尺是1.5尺', catalog_key: '木作工程::側板層板' }]);
  const reloaded = grid.blankRow({
    line_id: 'L3', tab: '木作工程', item: '側板層板', unit: '尺', qty: 2, unit_price: 3000,
    catalog_key: '木作工程::側板層板', internal_note: '基本尺是1.5尺', note: '基本尺是1.5尺', custom: false
  });
  delete reloaded.catalog_note;
  const rows = [reloaded, grid.blankRow()];
  grid.touchCell(rows, 0, 'item', '側板層');
  assert.equal(reloaded.internal_note, '');
  grid.touchCell(rows, 0, 'item', '側板層板');
  assert.equal(reloaded.item, '側板層板');
  assert.equal(reloaded.catalog_key, '木作工程::側板層板');
  assert.equal(reloaded.internal_note, '基本尺是1.5尺');
  assert.equal(grid.toPayload(reloaded, rows).internal_note, '基本尺是1.5尺');
});

test('GB-56 typing a catalog item name back does not restore a note that was already cleared', () => {
  grid.rememberCatalog([{ tab: '木作工程', item: '側板層板', note: '基本尺是1.5尺', catalog_key: '木作工程::側板層板' }]);
  const reloaded = grid.blankRow({
    line_id: 'L4', tab: '木作工程', item: '側板層板', unit: '尺', qty: 2, unit_price: 3000,
    catalog_key: '木作工程::側板層板', internal_note: '', note: '', custom: false
  });
  delete reloaded.catalog_note;
  const rows = [reloaded, grid.blankRow()];
  grid.touchCell(rows, 0, 'item', '側板層');
  grid.touchCell(rows, 0, 'item', '側板層板');
  assert.equal(reloaded.catalog_key, '木作工程::側板層板');
  assert.equal(reloaded.internal_note, '');
  assert.equal(grid.toPayload(reloaded, rows).internal_note, '');
});

test('GB-56 changing a customer note does not send the old customer text as an internal note', () => {
  const row = grid.blankRow({
    line_id: 'L5', tab: '木作工程', item: '踢腳', unit: '尺', qty: 3, unit_price: 100,
    customer_note: '裝在衣櫃旁', internal_note: '', note: '裝在衣櫃旁', custom: true
  });
  grid.rememberBase(row);
  const rows = [row, grid.blankRow()];
  grid.touchCell(rows, 0, 'customer_note', '靠牆');
  assert.equal(row.internal_note, '');
  assert.equal(grid.toPayload(row, rows).note, '');
  assert.equal(grid.toPayload(row, rows).internal_note, '');
});

test('GB-56 reload keeps a system-filled spec when the row already has a customer note', () => {
  const zone = {
    zone_id: 'z1',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '踢腳板', unit: '尺', qty: 2, unit_price: 100, amount: 200,
      customer_note: '白色', internal_note: '', note: '白色', custom: true
    }]
  };
  const server = grid.rowsFromZone(zone);
  const loaded = server.find((r) => r.line_id === 'L1');
  assert.equal(loaded.note, '白色');
  assert.equal(loaded.internal_note, '');
  const local = grid.blankRow({
    line_id: 'L1', zone_id: 'z1', tab: '木作工程', item: '收邊條', unit: '尺', qty: 2, unit_price: 100,
    customer_note: '白色', internal_note: '含收邊', note: '含收邊',
    custom: false, dirty: true, note_auto: 'filled'
  });
  local.base = {
    zone_id: 'z1', tab: '木作工程', item: '踢腳板', unit: '尺', qty: 2, unit_price: 100,
    customer_note: '白色', internal_note: '', price_override_reason: '', catalog_key: '', custom: true
  };
  const merged = grid.mergeLocal(server, [local], []);
  const hit = merged.find((r) => r.line_id === 'L1');
  assert.equal(hit.item, '收邊條');
  assert.equal(hit.internal_note, '含收邊');
  assert.equal(hit.note_auto, 'filled');
});

test('GB-56 a second conflict still yields a system-filled spec to the colleague note', () => {
  const firstServer = grid.rowsFromZone({
    zone_id: 'z1',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '側板層板', unit: '尺', qty: 3, unit_price: 3000, amount: 9000,
      customer_note: '', internal_note: '基本尺是1.5尺', note: '基本尺是1.5尺',
      catalog_key: '木作工程::側板層板', custom: false
    }]
  });
  const local = grid.blankRow({
    line_id: 'L1', zone_id: 'z1', tab: '木作工程', item: '線板', unit: '尺', qty: 2, unit_price: 120,
    customer_note: '', internal_note: '白色噴漆', note: '白色噴漆',
    catalog_key: '木作工程::線板', custom: false, dirty: true, note_auto: 'filled'
  });
  local.base = {
    zone_id: 'z1', tab: '木作工程', item: '側板層板', unit: '尺', qty: 2, unit_price: 3000,
    customer_note: '', internal_note: '基本尺是1.5尺', price_override_reason: '',
    catalog_key: '木作工程::側板層板', custom: false
  };
  const once = grid.mergeLocal(firstServer, [local], []);
  const kept = once.find((r) => r.line_id === 'L1');
  assert.equal(kept.internal_note, '白色噴漆');
  assert.equal(kept.note_auto, 'filled');
  const secondServer = grid.rowsFromZone({
    zone_id: 'z1',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '側板層板', unit: '尺', qty: 3, unit_price: 3000, amount: 9000,
      customer_note: '', internal_note: '同事註', note: '同事註',
      catalog_key: '木作工程::側板層板', custom: false
    }]
  });
  const twice = grid.mergeLocal(secondServer, once, []);
  const hit = twice.find((r) => r.line_id === 'L1');
  assert.equal(hit.item, '線板');
  assert.equal(hit.internal_note, '同事註');
});

test('GB-56 switching catalog item keeps a saved hand-typed internal note', () => {
  grid.rememberCatalog([
    { tab: '木作工程', item: '側板層板', note: '基本尺是1.5尺', catalog_key: '木作工程::側板層板' },
    { tab: '木作工程', item: '收邊條', note: '含收邊', catalog_key: '木作工程::收邊條' }
  ]);
  const row = grid.blankRow({
    line_id: 'L1', tab: '木作工程', item: '側板層板', unit: '尺', qty: 2, unit_price: 3000,
    catalog_key: '木作工程::側板層板', catalog_note: '基本尺是1.5尺',
    internal_note: '客戶指定霧面', note: '客戶指定霧面', custom: false
  });
  grid.applyCatalogHit(row, {
    item: '收邊條', unit: '尺', price: 80, tab: '木作工程',
    note: '含收邊', catalog_key: '木作工程::收邊條'
  });
  assert.equal(row.internal_note, '客戶指定霧面');
  assert.equal(grid.toPayload(row, [row]).internal_note, '客戶指定霧面');
});

test('GB-56 picking the same catalog item twice still yields to a colleague note', () => {
  grid.rememberCatalog([
    { tab: '木作工程', item: '收邊條', note: '含收邊', catalog_key: '木作工程::收邊條' }
  ]);
  const row = grid.blankRow({
    line_id: 'L1', zone_id: 'z1', tab: '木作工程', item: '踢腳板', unit: '尺', qty: 2, unit_price: 100,
    customer_note: '', internal_note: '', note: '', custom: true
  });
  grid.rememberBase(row);
  grid.applyCatalogHit(row, {
    item: '收邊條', unit: '尺', price: 80, tab: '木作工程',
    note: '含收邊', catalog_key: '木作工程::收邊條'
  });
  assert.equal(row.internal_note, '含收邊');
  assert.equal(row.note_auto, 'filled');
  grid.applyCatalogHit(row, {
    item: '收邊條', unit: '尺', price: 80, tab: '木作工程',
    note: '含收邊', catalog_key: '木作工程::收邊條'
  });
  assert.equal(row.internal_note, '含收邊');
  assert.equal(row.note_auto, 'filled');
  const server = grid.rowsFromZone({
    zone_id: 'z1',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '踢腳板', unit: '尺', qty: 2, unit_price: 100, amount: 200,
      customer_note: '', internal_note: '同事註', note: '同事註', custom: true
    }]
  });
  const merged = grid.mergeLocal(server, [row], []);
  const hit = merged.find((r) => r.line_id === 'L1');
  assert.equal(hit.item, '收邊條');
  assert.equal(hit.internal_note, '同事註');
});

test('GB-56 retyping the item name then picking it again still yields to a colleague note', () => {
  grid.rememberCatalog([
    { tab: '木作工程', item: '收邊條', note: '含收邊', catalog_key: '木作工程::收邊條' }
  ]);
  const row = grid.blankRow({
    line_id: 'L1', zone_id: 'z1', tab: '木作工程', item: '踢腳板', unit: '尺', qty: 2, unit_price: 100,
    customer_note: '', internal_note: '', note: '', custom: true
  });
  grid.rememberBase(row);
  const rows = [row, grid.blankRow()];
  grid.applyCatalogHit(row, {
    item: '收邊條', unit: '尺', price: 80, tab: '木作工程',
    note: '含收邊', catalog_key: '木作工程::收邊條'
  });
  grid.touchCell(rows, 0, 'item', '收邊');
  grid.touchCell(rows, 0, 'item', '收邊條');
  assert.equal(row.internal_note, '含收邊');
  assert.equal(row.note_auto, 'restored');
  grid.applyCatalogHit(row, {
    item: '收邊條', unit: '尺', price: 80, tab: '木作工程',
    note: '含收邊', catalog_key: '木作工程::收邊條'
  });
  assert.equal(row.internal_note, '含收邊');
  assert.equal(row.note_auto, 'restored');
  const server = grid.rowsFromZone({
    zone_id: 'z1',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '踢腳板', unit: '尺', qty: 2, unit_price: 100, amount: 200,
      customer_note: '', internal_note: '同事註', note: '同事註', custom: true
    }]
  });
  const merged = grid.mergeLocal(server, [row], []);
  const hit = merged.find((r) => r.line_id === 'L1');
  assert.equal(hit.item, '收邊條');
  assert.equal(hit.internal_note, '同事註');
});

test('GB-56 renaming after a catalog item with no spec still yields to a colleague note', () => {
  grid.rememberCatalog([
    { tab: '木作工程', item: '收邊條', note: '含收邊', catalog_key: '木作工程::收邊條' },
    { tab: '木作工程', item: '踢腳板', note: '', catalog_key: '木作工程::踢腳板' }
  ]);
  const row = grid.blankRow({
    line_id: 'L1', zone_id: 'z1', tab: '木作工程', item: '收邊條', unit: '尺', qty: 2, unit_price: 80,
    customer_note: '', internal_note: '含收邊', note: '含收邊',
    catalog_key: '木作工程::收邊條', catalog_note: '含收邊', custom: false
  });
  grid.rememberBase(row);
  const rows = [row, grid.blankRow()];
  grid.applyCatalogHit(row, {
    item: '踢腳板', unit: '尺', price: 100, tab: '木作工程',
    note: '', catalog_key: '木作工程::踢腳板'
  });
  assert.equal(row.internal_note, '');
  assert.equal(row.note_auto, 'cleared');
  grid.touchCell(rows, 0, 'item', '踢腳板加高');
  assert.equal(row.internal_note, '');
  assert.equal(row.note_auto, 'cleared');
  const server = grid.rowsFromZone({
    zone_id: 'z1',
    name: '客廳',
    lines: [{
      line_id: 'L1', item: '收邊條', unit: '尺', qty: 2, unit_price: 80, amount: 160,
      customer_note: '', internal_note: '同事註', note: '同事註',
      catalog_key: '木作工程::收邊條', custom: false
    }]
  });
  const merged = grid.mergeLocal(server, [row], []);
  const hit = merged.find((r) => r.line_id === 'L1');
  assert.equal(hit.item, '踢腳板加高');
  assert.equal(hit.internal_note, '同事註');
});

test('GB-56 editor page has four sync states, restore choice, retry and beforeunload', () => {
  const main = readFileSync(join(root, 'modules/projects/js/quote-editor-main.js'), 'utf8');
  assert.match(editorHtml, /id="syncState"/);
  assert.match(editorHtml, /未同步草稿|syncState/);
  assert.match(editorHtml, /btnRestoreDraft/);
  assert.match(editorHtml, /btnDiscardDraft/);
  assert.match(editorHtml, /btnRetrySync/);
  assert.match(editorHtml, /btnExportInspection/);
  assert.match(gridUi, /beforeunload/);
  assert.match(gridUi, /saved_at/);
  assert.match(gridUi, /source_revision/);
  assert.match(main, /request_id/);
  assert.match(main, /再試一次同步|btnRetrySync/);
});
