/**
 * 官網新訂單紅泡泡：只算還沒報價的新單。待匯款不算。
 * Run: node modules/shop/tools/test-new-order-badge.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const root = path.join(__dirname, '../../..');
const apiJs = fs.readFileSync(path.join(root, 'shared/js/shop_api.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'modules/shop/orders-line.html'), 'utf8');
const dashJs = fs.readFileSync(path.join(root, 'spa/Dashboard.js'), 'utf8');
const appJs = fs.readFileSync(path.join(root, 'spa/app.js'), 'utf8');

function loadApi(search) {
  const sandbox = {
    window: {},
    location: { search: search || '' },
    console: console
  };
  sandbox.global = sandbox;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(apiJs, sandbox);
  return sandbox.ShopApi;
}

const ShopApi = loadApi('?shop_mock=1');
assert(ShopApi && typeof ShopApi.countNewUnprocessed === 'function', 'can count new unprocessed orders');

assert.strictEqual(ShopApi.isNewUnprocessed({
  stage: 'awaiting_quote',
  quoted: false,
  established: false,
  woo_status: 'processing'
}), true, 'unquoted processing order is a new unprocessed order');

assert.strictEqual(ShopApi.isNewUnprocessed({
  stage: 'awaiting_transfer',
  quoted: true,
  established: false,
  woo_status: 'on-hold'
}), false, 'quoted waiting-for-transfer is already handled');

assert.strictEqual(ShopApi.isNewUnprocessed({
  stage: 'established',
  established: true,
  quoted: true,
  woo_status: 'processing'
}), false, 'established order is not new');

assert.strictEqual(ShopApi.isNewUnprocessed({
  stage: 'cancelled',
  woo_status: 'cancelled'
}), false, 'cancelled order is not new');
assert.strictEqual(ShopApi.canCancel({
  stage: 'awaiting_quote',
  quoted: false,
  established: false,
  woo_status: 'processing'
}), true, 'unquoted order can be cancelled instead of quoted');

assert.strictEqual(ShopApi.countNewUnprocessed([
  { stage: 'awaiting_quote', quoted: false },
  { stage: 'awaiting_transfer', quoted: true },
  { stage: 'established', established: true }
]), 1, 'count only unquoted orders');

ShopApi.listOrdersStaff({}).then(function (res) {
  const orders = (res.data && res.data.orders) || [];
  assert.ok(ShopApi.countNewUnprocessed(orders) >= 1, 'default mock has a new unprocessed order');

  const doneApi = loadApi('?shop_mock=done');
  return doneApi.listOrdersStaff({}).then(function (doneRes) {
    const doneOrders = (doneRes.data && doneRes.data.orders) || [];
    assert.strictEqual(doneApi.countNewUnprocessed(doneOrders), 0, 'done mock has no new unprocessed order');
    assert.ok(doneOrders.length > 0, 'done mock still lists remaining orders');
  });
}).then(function () {
  assert(html.includes('id="new-order-badge"'), 'order list has a red badge slot');
  assert(html.includes('.new-order-badge[hidden]'), 'hidden badge stays invisible even with flex display');
  assert(html.includes('有新訂單還沒處理'), 'order list says there is a new unprocessed order');
  assert(html.includes('ShopApi.countNewUnprocessed'), 'order list uses the shared count');
  assert(dashJs.includes('data-testid="hub-shop-new-order-badge"'), 'hub card has a red badge');
  assert(dashJs.includes('有新訂單還沒處理'), 'hub card says there is a new unprocessed order');
  assert(appJs.includes('refreshShopNewOrders'), 'hub refreshes the new-order count');
  assert(appJs.includes(':shopNewOrderCount="shopNewOrderCount"'), 'hub passes the count to the card');
  console.log('ok: new order badge counts unquoted orders only');
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
