/**
 * Batch 2C：客人財務入口顯示追加減明細＋確認後本機切到簽名（不重載洗掉）。
 * Run: node --test tools/test-customer-adj-portal.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'modules/accounting/customer-finance-portal.html'), 'utf8');
const feSpec = readFileSync(join(root, 'SPEC/25_客戶財務入口_SPEC.md'), 'utf8');

test('客人頁開啟追加減顯示開關', () => {
  assert.match(html, /var SHOW_CUSTOMER_ADJUSTMENTS\s*=\s*true/);
  assert.doesNotMatch(html, /var SHOW_CUSTOMER_ADJUSTMENTS\s*=\s*false/);
});

test('追加減區塊預設可見（非 hidden card）', () => {
  assert.match(html, /id="adjSection"/);
  const block = html.slice(html.indexOf('id="adjSection"') - 40, html.indexOf('id="adjSection"') + 80);
  assert.doesNotMatch(block, /class="card hidden"/);
  assert.match(block, /class="card"/);
});

test('明細表含類型與完整欄位', () => {
  assert.match(html, /<th>項次<\/th><th>項目<\/th><th>類型<\/th><th>單位<\/th><th>數量<\/th><th>總價<\/th><th>備註<\/th><th>狀態<\/th>/);
});

test('確認內容後本機切到簽名並清門戶快取，不整頁重載洗掉', () => {
  assert.match(html, /function showAdjSignLocally\(/);
  assert.match(html, /showAdjSignLocally\(adjId\)/);
  assert.match(html, /AccountingListCache\.invalidatePortalData\(session,\s*\$\('projectSelect'\)\.value\)/);
  const renderAdjStart = html.indexOf('function renderAdj(items)');
  const renderAdjEnd = html.indexOf('function renderRec(items)');
  assert.ok(renderAdjStart > 0 && renderAdjEnd > renderAdjStart);
  const confirmChunk = html.slice(renderAdjStart, renderAdjEnd);
  assert.match(confirmChunk, /cfAdjCustomerConfirm/);
  assert.match(confirmChunk, /showAdjSignLocally\(adjId\)/);
  assert.doesNotMatch(confirmChunk, /return loadData\(/);
});

test('簽名送出後強制重抓並清快取', () => {
  const signChunk = html.slice(html.indexOf("btnSubmitSign"), html.indexOf('function showMaterialBootFail'));
  assert.match(signChunk, /invalidatePortalData/);
  assert.match(signChunk, /loadData\(true\)/);
});

test('開簽名板先顯示再量畫布尺寸', () => {
  const bindStart = html.indexOf('function bindAdjSignButton');
  const bindEnd = html.indexOf('function showAdjSignLocally');
  assert.ok(bindStart > 0 && bindEnd > bindStart);
  const chunk = html.slice(bindStart, bindEnd);
  const showAt = chunk.indexOf("signModal').classList.remove('hidden')");
  const setupAt = chunk.indexOf('setupCanvas()');
  assert.ok(showAt >= 0 && setupAt >= 0);
  assert.ok(showAt < setupAt, 'must reveal signModal before setupCanvas');
});

test('SPEC 已改為客人頁顯示追加減', () => {
  assert.match(feSpec, /追加減.*顯示|顯示追加減/);
  assert.doesNotMatch(feSpec, /SHOW_CUSTOMER_ADJUSTMENTS = false/);
  assert.doesNotMatch(feSpec, /\*\*客人頁關掉\*\*/);
});
