/**
 * 官網已完結／已取消／已到期的單，員工頁不可再出現確認收款。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const html = fs.readFileSync(path.join(__dirname, '../orders-line.html'), 'utf8');
const apiJs = fs.readFileSync(path.join(__dirname, '../../../shared/js/shop_api.js'), 'utf8');
const appJs = fs.readFileSync(path.join(__dirname, '../../../spa/app.js'), 'utf8');

assert(html.includes('26.12.22.1-unpaid-processing'), 'orders page build is bumped');
assert(!html.includes("woo === 'processing' ||"), 'unpaid processing from Woo is not treated as finished');
assert(html.includes("woo === 'completed'"), 'completed from Woo is still treated as finished');
assert(
  html.indexOf("woo === 'refunded'") < html.indexOf("o.stage === 'established'"),
  'refunded or cancelled Woo status wins over established'
);
assert(html.includes("stage === 'expired'"), 'expired stage has its own label');
assert(html.includes('不能再確認收款'), 'expired copy no longer offers confirm');
assert(html.includes("stage === 'awaiting_transfer' && (!ShopApi.canMarkPaid || ShopApi.canMarkPaid(o))"), 'confirm button also asks ShopApi');
assert(html.includes('官網結帳通常不會自動帶'), 'missing LINE copy explains website checkout');
assert(html.includes("var lineUid = String(o.line_user_id || '').trim()"), 'LINE button keys off recorded id only');
assert(!/stage === 'established'[\s\S]{0,120}btnLine\.disabled/.test(html), 'finished stage alone does not disable LINE');
assert(appJs.includes('orders-line.html?v=26.12.22.1'), 'hub iframe cache key bumped');

const sandbox = {
  window: {},
  location: { search: '?shop_mock=1' },
  console: console
};
sandbox.global = sandbox;
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(apiJs, sandbox);
const ShopApi = sandbox.ShopApi;
assert(ShopApi, 'ShopApi loaded');

const unpaidProcessing = {
  order_number: '37475',
  status: 'awaiting_transfer',
  stage: 'awaiting_transfer',
  quoted: true,
  established: false,
  woo_status: 'processing',
  created_at: new Date(Date.now() - 20 * 3600 * 1000).toISOString()
};
assert.strictEqual(ShopApi.canMarkPaid(unpaidProcessing), true, 'quoted unpaid processing can mark paid');
assert.strictEqual(ShopApi.canQuote(unpaidProcessing), false, 'quoted unpaid processing cannot quote again');
assert.strictEqual(ShopApi.expireInfo(unpaidProcessing).expires, true, 'unpaid processing still counts down');

const oldUnpaidProcessing = Object.assign({}, unpaidProcessing, {
  order_number: '28652',
  quoted: false,
  status: 'awaiting_quote',
  stage: 'awaiting_quote',
  created_at: '2026-11-10T09:06:00Z'
});
assert.strictEqual(ShopApi.canMarkPaid(oldUnpaidProcessing), false, 'old unpaid processing cannot confirm');
assert.strictEqual(ShopApi.canQuote(oldUnpaidProcessing), false, 'old unpaid processing cannot quote');
assert.strictEqual(ShopApi.expireInfo(oldUnpaidProcessing).expired, true, 'old unpaid processing is expired');
assert.strictEqual(String(oldUnpaidProcessing.line_user_id || ''), '', 'live-like website order has no LINE id');

const finished = {
  order_number: '90',
  status: 'paid',
  stage: 'established',
  quoted: true,
  established: true,
  woo_status: 'completed',
  created_at: new Date(Date.now() - 10 * 86400 * 1000).toISOString()
};
assert.strictEqual(ShopApi.canMarkPaid(finished), false, 'completed cannot mark paid');
assert.strictEqual(ShopApi.canQuote(finished), false, 'completed cannot quote');
assert.strictEqual(ShopApi.expireInfo(finished).expires, false, 'finished order is not shown as unpaid-expiring');
const finishedWithLine = Object.assign({}, finished, { line_user_id: 'U_LIVE_CUSTOMER' });
assert.strictEqual(!!String(finishedWithLine.line_user_id || '').trim(), true, 'recorded LINE stays usable after finished');

const hold = {
  order_number: '88',
  status: 'awaiting_transfer',
  stage: 'awaiting_transfer',
  quoted: true,
  established: false,
  woo_status: 'on-hold',
  created_at: new Date(Date.now() - 20 * 3600 * 1000).toISOString()
};
assert.strictEqual(ShopApi.canMarkPaid(hold), true, 'recent on-hold quoted order can still confirm');

const expired = {
  order_number: '77',
  status: 'awaiting_transfer',
  stage: 'awaiting_transfer',
  quoted: true,
  established: false,
  woo_status: 'on-hold',
  created_at: new Date(Date.now() - 9 * 86400 * 1000).toISOString()
};
assert.strictEqual(ShopApi.canMarkPaid(expired), false, 'expired unpaid cannot confirm');
assert.strictEqual(ShopApi.expireInfo(expired).expired, true);

const cancelled = {
  order_number: '66',
  status: 'awaiting_quote',
  quoted: false,
  woo_status: 'cancelled',
  created_at: new Date().toISOString()
};
assert.strictEqual(ShopApi.canQuote(cancelled), false, 'cancelled cannot quote');
assert.strictEqual(ShopApi.canMarkPaid(cancelled), false, 'cancelled cannot confirm');

console.log('ok: closed, finished, and expired shop orders hide confirm');
