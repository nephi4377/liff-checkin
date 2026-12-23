/**
 * 官網已完結／已取消的單，員工頁不可再出現確認收款。
 * 未付款即使超過天數，仍可報價或確認收款。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const html = fs.readFileSync(path.join(__dirname, '../orders-line.html'), 'utf8');
const apiJs = fs.readFileSync(path.join(__dirname, '../../../shared/js/shop_api.js'), 'utf8');
const appJs = fs.readFileSync(path.join(__dirname, '../../../spa/app.js'), 'utf8');

assert(html.includes('26.12.23.2-new-order-badge'), 'orders page build is bumped');
assert(!html.includes("woo === 'processing' ||"), 'unpaid processing from Woo is not treated as finished');
assert(html.includes("woo === 'completed'"), 'completed from Woo is still treated as finished');
assert(
  html.indexOf("woo === 'refunded'") < html.indexOf("o.stage === 'established'"),
  'refunded or cancelled Woo status wins over established'
);
assert(!html.includes("return 'expired'"), 'unpaid age no longer becomes a dead expired card');
assert(apiJs.includes('仍可報價或確認收款'), 'overdue unpaid copy still allows staff work');
assert(!html.includes('不能再確認收款') && !apiJs.includes('不能再確認收款'), 'expired copy no longer blocks confirm');
assert(html.includes("stage === 'awaiting_transfer' && (!ShopApi.canMarkPaid || ShopApi.canMarkPaid(o))"), 'confirm button also asks ShopApi');
assert(html.includes('記下這位客人的 LINE'), 'staff can record a missing guest LINE');
assert(html.includes('官網結帳通常不會自動帶'), 'missing LINE copy explains website checkout');
assert(html.includes("var lineContact = String(o.line_contact || '').trim()"), 'LINE open button can use a saved contact handle');
assert(html.includes('若要打開聊天，請再補登'), 'system id still asks for an openable LINE handle');
assert(!/stage === 'established'[\s\S]{0,120}btnLine\.disabled/.test(html), 'finished stage alone does not disable LINE');
assert(appJs.includes('orders-line.html?v=26.12.23.2'), 'hub iframe cache key bumped');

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
assert.strictEqual(ShopApi.canMarkPaid(oldUnpaidProcessing), false, 'old unquoted unpaid still needs a quote first');
assert.strictEqual(ShopApi.canQuote(oldUnpaidProcessing), true, 'old unpaid processing can still quote');
assert.strictEqual(ShopApi.expireInfo(oldUnpaidProcessing).expired, true, 'old unpaid processing is overdue');
assert.strictEqual(String(oldUnpaidProcessing.line_user_id || ''), '', 'live-like website order has no LINE id');

const oldQuoted = {
  order_number: '37474',
  status: 'awaiting_transfer',
  stage: 'awaiting_transfer',
  quoted: true,
  established: false,
  woo_status: 'processing',
  created_at: '2026-12-12T14:01:51Z'
};
assert.strictEqual(ShopApi.canMarkPaid(oldQuoted), true, 'old quoted unpaid can still confirm');
assert.strictEqual(ShopApi.canQuote(oldQuoted), false, 'old quoted unpaid cannot quote again');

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

const paidProcessing = {
  order_number: '91',
  status: 'paid',
  stage: 'established',
  quoted: true,
  established: true,
  woo_status: 'processing',
  created_at: new Date(Date.now() - 10 * 86400 * 1000).toISOString()
};
assert.strictEqual(ShopApi.canMarkPaid(paidProcessing), false, 'paid order cannot mark paid again');
assert.strictEqual(ShopApi.canQuote(paidProcessing), false, 'paid order cannot quote');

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

const expiredQuoted = {
  order_number: '77',
  status: 'expired',
  stage: 'expired',
  quoted: true,
  established: false,
  expired: true,
  woo_status: 'on-hold',
  created_at: new Date(Date.now() - 9 * 86400 * 1000).toISOString()
};
assert.strictEqual(ShopApi.canMarkPaid(expiredQuoted), true, 'overdue quoted unpaid can still confirm');
assert.strictEqual(ShopApi.expireInfo(expiredQuoted).expired, true);

const cancelled = {
  order_number: '66',
  status: 'awaiting_quote',
  quoted: false,
  woo_status: 'cancelled',
  created_at: new Date().toISOString()
};
assert.strictEqual(ShopApi.canQuote(cancelled), false, 'cancelled cannot quote');
assert.strictEqual(ShopApi.canMarkPaid(cancelled), false, 'cancelled cannot confirm');

assert.strictEqual(ShopApi.guestLineOpenUrl(''), '');
assert.strictEqual(ShopApi.guestLineOpenUrl('@uis9604v'), 'https://line.me/R/ti/p/%40uis9604v');
assert.strictEqual(ShopApi.guestLineOpenUrl('U' + 'a'.repeat(32)), '', 'system user id does not open a fake personal chat');
assert.strictEqual(ShopApi.guestLineOpenUrl('guest.line'), 'https://line.me/R/ti/p/~guest.line');

console.log('ok: unpaid orders stay operable; finished and cancelled stay locked');
