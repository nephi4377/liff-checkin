/**
 * 員工訂單頁可以取消尚未成立的單；取消後紅泡泡不算這筆。
 * Run: node modules/shop/tools/test-orders-line-cancel.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const root = path.join(__dirname, '../../..');
const html = fs.readFileSync(path.join(root, 'modules/shop/orders-line.html'), 'utf8');
const apiJs = fs.readFileSync(path.join(root, 'shared/js/shop_api.js'), 'utf8');
const appJs = fs.readFileSync(path.join(root, 'spa/app.js'), 'utf8');

assert(html.includes('取消訂單'), 'staff page has a cancel button label');
assert(html.includes('確定要取消訂單'), 'cancel asks for confirmation first');
assert(html.includes('取消中…'), 'cancel button shows it is working');
assert(html.includes("ShopApi.cancelOrder(auth, o.order_number, 'staff')"), 'staff cancel uses the staff role');
assert(html.includes('shop_orders_changed'), 'successful cancel tells the hub to refresh');
assert(html.includes('notifyHubOrdersChanged'), 'hub badge refresh is triggered after cancel');
assert(appJs.includes("type === 'shop_orders_changed'"), 'hub listens for order changes');
assert(appJs.includes('refreshShopNewOrders()'), 'hub refreshes the new-order count');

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
assert(typeof ShopApi.canCancel === 'function', 'canCancel exists');

assert.strictEqual(ShopApi.canCancel({
  stage: 'awaiting_quote',
  status: 'awaiting_quote',
  quoted: false,
  established: false,
  woo_status: 'processing'
}), true, 'awaiting quote can cancel');

assert.strictEqual(ShopApi.canCancel({
  stage: 'awaiting_transfer',
  status: 'awaiting_transfer',
  quoted: true,
  established: false,
  woo_status: 'on-hold'
}), true, 'awaiting transfer can cancel');

assert.strictEqual(ShopApi.canCancel({
  stage: 'established',
  status: 'paid',
  established: true,
  woo_status: 'processing'
}), false, 'established cannot cancel');

assert.strictEqual(ShopApi.canCancel({
  stage: 'cancelled',
  status: 'cancelled',
  woo_status: 'cancelled'
}), false, 'already cancelled cannot cancel again');

ShopApi.listOrdersStaff({}).then(function (res) {
  const orders = (res.data && res.data.orders) || [];
  const before = ShopApi.countNewUnprocessed(orders);
  assert.ok(before >= 1, 'mock list starts with a new unprocessed order');
  const target = orders.filter(function (o) { return ShopApi.canQuote(o); })[0];
  assert.ok(target, 'found a quote-stage mock order');
  return ShopApi.cancelOrder({}, target.order_number, 'staff').then(function (cancelled) {
    assert.strictEqual(cancelled.success, true, 'staff mock cancel succeeds');
    assert.strictEqual(cancelled.data.order.stage, 'cancelled');
    assert.strictEqual(cancelled.data.order.status_label, '已取消');
    return ShopApi.listOrdersStaff({}).then(function (afterRes) {
      const after = (afterRes.data && afterRes.data.orders) || [];
      const afterCount = ShopApi.countNewUnprocessed(after);
      assert.strictEqual(afterCount, before - 1, 'cancelled quote-stage order leaves the red badge count');
      assert.strictEqual(ShopApi.isNewUnprocessed(cancelled.data.order), false, 'cancelled order is not a new order');
      const paid = after.filter(function (o) { return o.stage === 'established' || o.established; })[0];
      if (!paid) return;
      return ShopApi.cancelOrder({}, paid.order_number, 'staff').then(function (blocked) {
        assert.strictEqual(blocked.success, false, 'established mock order cannot cancel');
      });
    });
  });
}).then(function () {
  console.log('ok: staff can cancel unpaid orders and the badge ignores cancelled orders');
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
