/**
 * 報價編輯器：試算表式填寫（格子、貼上、加購、即時小計、自動暫存計畫）
 * 客人列不得含單價。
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
const gridSrc = readFileSync(join(root, 'modules/projects/js/quote-editor-grid.js'), 'utf8');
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

// ---- GB-53 R3：基本尺提示、待定價、稅額與合計、內部備註邊界（純邏輯）----

test('GB-53 R3 基本尺提示：只在被補到 1.5 且數量還是 1.5 時顯示；改過數量、沒標記、未帶 qty_min 的邊界', () => {
  assert.equal(grid.qtyMinHint({ qty_min_applied: true, qty_min: 1.5, qty: 1.5 }), '未滿基本尺，以 1.5 尺計');
  assert.equal(grid.qtyMinHint({ qty_min_applied: true, qty: '1.5' }), '未滿基本尺，以 1.5 尺計', 'qty_min 沒帶時以 1.5 為準，數量字串也算');
  assert.equal(grid.qtyMinHint({ qty_min_applied: true, qty_min: 1.5, qty: 2 }), '', '數量改掉就不再提示');
  assert.equal(grid.qtyMinHint({ qty_min_applied: true, qty_min: 1.5, qty: 1 }), '', '還沒存回來的 1 不顯示');
  assert.equal(grid.qtyMinHint({ qty_min_applied: false, qty: 1.5 }), '', '本來就輸入 1.5 不提示');
  assert.equal(grid.qtyMinHint({ qty: 1.5 }), '');
  assert.equal(grid.qtyMinHint(null), '');
});

test('GB-53 R3 待定價：只有試用開關開著、有品名、單價是 0 才標；有價、空白單價、沒品名都不標', () => {
  try {
    grid.setAllowZeroPrice(true);
    const zero = filled({ item: '床架', unit: '組', qty: 1, unit_price: 0 });
    assert.equal(grid.isPricePending(zero), true);
    assert.equal(grid.pendingLabel(zero), '待定價');
    assert.equal(grid.pendingLabel(filled({ unit_price: '0' })), '待定價', '字串 0 也算');
    assert.equal(grid.pendingLabel(filled({ unit_price: 500 })), '');
    assert.equal(grid.isPricePending(filled({ unit_price: '' })), false, '還沒填單價不是待定價');
    assert.equal(grid.pendingLabel(filled({ item: '  ', unit_price: 0 })), '', '沒品名不標');
    assert.equal(grid.isPricePending(filled({ unit_price: '', catalog_key: '木作工程::床架', catalog_price: 0 })), true, '價目表本來就沒價');
    assert.equal(grid.isPricePending(filled({ unit_price: '', catalog_key: '木作工程::層板', catalog_price: 500 })), false);
    grid.setAllowZeroPrice(false);
    assert.equal(grid.isPricePending(zero), false, '目前版本（開關關）不標待定價');
    assert.equal(grid.pendingLabel(zero), '');
  } finally {
    grid.setAllowZeroPrice(false);
  }
});

test('GB-53 R3 合計：待定價 0 元列金額為 0、列數照算；稅額 5% 四捨五入、含稅與應付逐項對得上', () => {
  const rows = [
    filled({ tab: '木作工程', item: '開門高衣櫃', unit: '尺', qty: 1.5, unit_price: 6100 }),
    filled({ tab: '木作工程', item: '床架', unit: '組', qty: 1, unit_price: 0 }),
    filled({ tab: '其他', item: '現場加做', unit: '式', qty: 3, unit_price: 0 }),
    filled({ tab: '其他', item: '清運', unit: '式', qty: 1, unit_price: 1001 }),
  ];
  const out = grid.recalc(rows, {});
  assert.deepEqual(rows.map((r) => r.amount), [9150, 0, 0, 1001]);
  assert.equal(out.zone_subtotal, 10151);
  assert.deepEqual(out.groups.map((g) => [g.tab, g.subtotal, g.line_count]), [['木作工程', 9150, 2], ['其他', 1001, 2]]);
  assert.equal(out.totals.pretax, 10151);
  assert.equal(out.totals.tax, 508, '507.55 進位');
  assert.equal(out.totals.with_tax, 10659);
  assert.equal(out.totals.payable, 10659);
  assert.equal(out.totals.pretax + out.totals.tax, out.totals.with_tax);

  assert.deepEqual(['tax', 'with_tax'].map((k) => grid.totalsFromPretax(0)[k]), [0, 0], '全部待定價時稅額與總計為 0');
  assert.equal(grid.totalsFromPretax(10).tax, 1, '0.5 進位');
  assert.equal(grid.totalsFromPretax(9).tax, 0, '0.45 捨去');
  assert.equal(grid.totalsFromPretax(1650).tax, 83);
  assert.equal(grid.totalsFromPretax(1650).with_tax, 1733);
  const fees = grid.totalsFromPretax(1000, { measure: 500, startup: 400, planning: 300 });
  assert.equal(fees.deducted, 1200);
  assert.equal(fees.payable, 0, '已收費用超過含稅總額，應付不會是負數');
});

test('GB-53 R3 對客行：待定價列保留、金額 0；內部備註、改價原因、成本不進對客資料', () => {
  const rows = [
    filled({ item: '層板', qty: 2, unit_price: 500, customer_note: '白色', internal_note: '內部秘密', price_override_reason: '內部改價', cost_unit: 137 }),
    filled({ item: '床架', unit: '組', qty: 1, unit_price: 0, internal_note: '內部秘密-待報價' }),
  ];
  grid.recalc(rows, {});
  const lines = grid.toCustomerLines(rows);
  assert.equal(lines.length, 2);
  assert.equal(lines[1].amount, 0);
  assert.equal(lines[0].customer_note, '白色');
  const text = JSON.stringify(lines);
  assert.equal(/內部|internal_note|price_override_reason|cost_unit|137|unit_price/.test(text), false);
});

test('GB-53 R3 AI 助理前端：不讀也不送內部備註、成本、改價原因（報價內容由後端白名單組字）', () => {
  const aiSrc = readFileSync(join(root, 'modules/projects/js/quote-editor-ai.js'), 'utf8');
  assert.doesNotMatch(aiSrc, /internal_note|cost_unit|vendor_price|price_override_reason/);
});

test('GB-60 sheet layout: row menu, no per-row zone select, amount and trade columns', () => {
  assert.match(gridUi, /btn-row-more/);
  assert.match(gridUi, /aria-label="這列的操作"/);
  assert.match(gridUi, />插入</);
  assert.match(gridUi, /移到其他空間/);
  assert.match(gridUi, /var moveItem = child/);
  assert.match(editorHtml, /ai-panel\.is-collapsed[\s\S]*left:\s*1rem/);
  assert.match(gridUi, /新增櫃體加購/);
  assert.match(gridUi, />上移</);
  assert.match(gridUi, />下移</);
  assert.match(gridUi, />刪除</);
  assert.match(gridUi, /desktopDragEnabled/);
  assert.match(gridUi, /drag-handle/);
  assert.doesNotMatch(gridUi, /data-field="zone_id"/);
  assert.doesNotMatch(gridUi, /aria-label="空間"/);
  assert.match(gridUi, /colspan="11"/);
  assert.doesNotMatch(gridUi, /<th class="col-zone">空間<\/th>/);
  assert.match(gridUi, /<th class="col-amt">小計<\/th>/);
  assert.match(editorHtml, /AI 助理/);
  assert.match(editorHtml, /ai-panel\.is-collapsed/);
  assert.match(editorHtml, /position:\s*fixed/);
  assert.match(editorHtml, /td\.amt[\s\S]*white-space:\s*nowrap/);
  assert.match(editorHtml, /td\.col-tab[\s\S]*min-width:\s*7\.6rem/);
  assert.match(editorHtml, /th\.col-unit[\s\S]*max-width:\s*3\.4rem/);
  assert.match(editorHtml, /\.layout \{ display: block/);
  assert.doesNotMatch(editorHtml, /grid-template-columns: minmax\(0, 1fr\) minmax\(0, 320px\)/);
});

function loadGridUiKeyboardHarness() {
  const focusLog = [];
  const keydownHandlers = [];
  const store = new Map();
  const interactive = new Map();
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
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(String(k), String(v)); },
      removeItem: (k) => { store.delete(k); }
    },
    matchMedia: () => ({ matches: true }),
    document: {
      activeElement: null,
      body: { classList: { add() {}, remove() {}, contains() { return false; } } },
      addEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      createElement: (tag) => ({
        tagName: String(tag).toUpperCase(),
        style: {},
        className: '',
        hidden: false,
        children: [],
        setAttribute() {},
        getAttribute() { return null; },
        addEventListener() {},
        appendChild(c) { this.children.push(c); return c; },
        remove() {},
        focus() { focusLog.push({ kind: 'created', tag }); }
      }),
      elementFromPoint() { return null; }
    },
    window: null,
    globalThis: null,
    module: { exports: {} },
    exports: {}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const host = {
    classList: { add() {}, remove() {}, contains() { return false; } },
    _html: '',
    parentElement: { querySelector() { return null; } },
    getBoundingClientRect: () => ({ top: 0, left: 0, right: 900, bottom: 600, width: 900, height: 600 }),
    contains(el) { return interactive.has(el); },
    querySelectorAll() { return []; },
    appendChild() {},
    addEventListener(type, fn) {
      if (type === 'keydown') keydownHandlers.push(fn);
    },
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = v; },
    querySelector(sel) {
      if (interactive.has(sel)) return interactive.get(sel);
      return null;
    }
  };
  vm.runInNewContext(gridSrc, sandbox, { filename: 'quote-editor-grid.js' });
  vm.runInNewContext(gridUi, sandbox, { filename: 'quote-editor-grid-ui.js' });
  const ui = sandbox.QuoteEditorGridUi;
  const gridApi = sandbox.QuoteEditorGrid;

  function cellQuery(rowId, field) {
    return '[data-row-id="' + rowId + '"][data-field="' + field + '"]';
  }

  function registerRowControls(st, zoneId) {
    interactive.clear();
    focusLog.length = 0;
    st.rows.forEach((row) => {
      gridApi.COLS.forEach((field) => {
        if (field === 'zone_id') return;
        const screenField = field;
        const el = {
          tagName: field === 'tab' ? 'SELECT' : 'INPUT',
          value: '',
          getAttribute(name) {
            if (name === 'data-row-id') return row.row_id;
            if (name === 'data-field') return screenField;
            return null;
          },
          focus() {
            focusLog.push({ kind: 'cell', rowId: row.row_id, field: screenField });
            sandbox.document.activeElement = this;
          },
          setSelectionRange() {}
        };
        interactive.set(cellQuery(row.row_id, screenField), el);
        interactive.set(el, el);
        const more = {
          tagName: 'BUTTON',
          className: 'btn-row-more',
          getAttribute(name) {
            if (name === 'data-row-id') return row.row_id;
            return null;
          },
          focus() {
            focusLog.push({ kind: 'more', rowId: row.row_id });
            sandbox.document.activeElement = this;
          }
        };
        interactive.set('.btn-row-more[data-row-id="' + row.row_id + '"]', more);
        interactive.set(more, more);
      });
    });
    const collapse = {
      tagName: 'BUTTON',
      className: 'zone-collapse',
      focus() {
        focusLog.push({ kind: 'zoneCollapse', zoneId });
        sandbox.document.activeElement = this;
      }
    };
    const head = { querySelector(sel) { return sel === '.zone-collapse' ? collapse : null; } };
    interactive.set('tr.zone-section-head[data-zone-id="' + zoneId + '"]', head);
    interactive.set(collapse, collapse);
  }

  function fireKeydown(el, key, opts = {}) {
    const e = {
      key,
      shiftKey: !!opts.shiftKey,
      isComposing: false,
      keyCode: 0,
      ctrlKey: false,
      metaKey: false,
      target: el,
      preventDefault() { e.defaultPrevented = true; }
    };
    keydownHandlers.forEach((fn) => fn(e));
    return e;
  }

  return { ui, gridApi, host, focusLog, registerRowControls, fireKeydown, cellQuery, sandbox };
}

test('GB-60 keyboard nav: Tab from last cell focuses row menu; Shift+Tab from first trade focuses zone collapse', () => {
  const h = loadGridUiKeyboardHarness();
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [] }];
  const row = filled({ zone_id: 'zA', tab: '木作工程', item: '層板' });
  const ctx = {
    projectNo: '9901',
    version: 1,
    localOnly: false,
    editable: true,
    getZones: () => zones,
    getFees: () => ({}),
    saveOp: async () => ({}),
    onStatus() {},
    onTotals() {}
  };
  h.ui.mountUnified(h.host, zones, ctx, grid.ensureTrailingBlank([row]));
  const st = h.ui.getUnifiedState();
  h.registerRowControls(st, 'zA');
  const lastField = grid.COLS[grid.COLS.length - 1];
  const lastCell = h.host.querySelector(h.cellQuery(row.row_id, lastField));
  h.fireKeydown(lastCell, 'Tab');
  assert.equal(h.focusLog.at(-1).kind, 'more');
  assert.equal(h.focusLog.at(-1).rowId, row.row_id);

  const tabCell = h.host.querySelector(h.cellQuery(row.row_id, 'tab'));
  h.focusLog.length = 0;
  h.fireKeydown(tabCell, 'Tab', { shiftKey: true });
  assert.deepEqual(h.focusLog.at(-1), { kind: 'zoneCollapse', zoneId: 'zA' });

  h.focusLog.length = 0;
  h.fireKeydown(tabCell, 'ArrowLeft');
  assert.deepEqual(h.focusLog.at(-1), { kind: 'zoneCollapse', zoneId: 'zA' });
});

test('GB-60 keyboard nav: Shift+Tab from trade on second row focuses previous row last cell', () => {
  const h = loadGridUiKeyboardHarness();
  const zones = [{ zone_id: 'zA', name: '客廳', lines: [] }];
  const a = filled({ zone_id: 'zA', tab: '木作工程', item: '甲' });
  const b = filled({ zone_id: 'zA', tab: '油漆工程', item: '乙' });
  const ctx = {
    projectNo: '9901',
    version: 1,
    localOnly: false,
    editable: true,
    getZones: () => zones,
    getFees: () => ({}),
    saveOp: async () => ({}),
    onStatus() {},
    onTotals() {}
  };
  h.ui.mountUnified(h.host, zones, ctx, grid.ensureTrailingBlank([a, b]));
  const st = h.ui.getUnifiedState();
  h.registerRowControls(st, 'zA');
  const dataRows = st.rows.filter((r) => !grid.isBlank(r));
  const secondTab = h.host.querySelector(h.cellQuery(dataRows[1].row_id, 'tab'));
  h.fireKeydown(secondTab, 'Tab', { shiftKey: true });
  const hit = h.focusLog.at(-1);
  assert.equal(hit.kind, 'cell');
  assert.equal(hit.rowId, dataRows[0].row_id);
  assert.equal(hit.field, grid.COLS[grid.COLS.length - 1]);
});
