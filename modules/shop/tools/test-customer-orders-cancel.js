/**
 * 客人訂單頁：要帶 LINE 身分；只能取消尚未成立的自己的單。
 * Run: node modules/shop/tools/test-customer-orders-cancel.js
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '../../..');
const html = fs.readFileSync(path.join(root, 'modules/shop/customer-orders.html'), 'utf8');
const apiJs = fs.readFileSync(path.join(root, 'shared/js/shop_api.js'), 'utf8');

assert(html.includes('取消訂單'), 'customer page has cancel');
assert(html.includes("ShopApi.cancelOrder(auth, o.order_number, 'customer')"), 'customer cancel sends auth and customer role');
assert(html.includes('ShopApi.canCancel(o)'), 'cancel button uses unpaid/unshipped rule');
assert(html.includes('SHOP_CUSTOMER_LIFF_ID'), 'customer page reads customer LIFF id');
assert(html.includes('不會退款'), 'page says cancel does not refund');
assert(apiJs.includes("action: 'shop_orders_mine'"), 'mine action is posted');
assert(apiJs.includes('staffIdentity_(auth)'), 'mine/cancel send LINE tokens');
assert(!html.includes("o.status === 'pending_payment'"), 'cancel is not limited to old pending_payment status');

console.log('ok: customer orders page cancels only with LINE auth');
