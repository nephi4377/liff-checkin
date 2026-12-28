/**
 * 官網商店訂單頁：空的登入票不能立刻放棄，過期要請主控台重新登入。
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const html = fs.readFileSync(path.join(__dirname, '../orders-line.html'), 'utf8');

assert(html.includes('function askHubOnce'), 'asks the hub one reply at a time');
assert(html.includes('var attempts = 4'), 'retries when the ticket is empty');
assert(html.includes('var sawEmpty = false'), 'an earlier empty reply still counts if the last try times out');
assert(html.includes('requestHubRelogin(true).then'), 'manual sign-in waits to see if it started');
assert(html.includes('access_token'), 'reads the still-valid LINE pass from the hub');
assert(html.includes('line_access_token'), 'sends that pass when the login ticket is empty');
assert(html.includes('訂單操作'), 'order actions have their own heading');
assert(html.includes('連到這位客人的 LINE'), 'the customer LINE entry is inside order actions');
assert(html.includes('請在下面補登'), 'missing LINE id asks staff to record it');
assert(html.includes('官網結帳通常不會自動帶'), 'missing LINE copy mentions website checkout');
assert(html.includes('ShopApi.guestLineOpenUrl'), 'a saved openable LINE id uses the shared open helper');
assert(html.includes('記下這位客人的 LINE'), 'staff can bind a missing guest LINE');
var appJs = fs.readFileSync(path.join(__dirname, '../../../spa/app.js'), 'utf8');
assert(appJs.includes('getAccessToken'), 'hub can read the LINE pass');
assert(appJs.includes('access_token: access'), 'hub sends the pass with the login reply');
var apiJs = fs.readFileSync(path.join(__dirname, '../../../shared/js/shop_api.js'), 'utf8');
assert(apiJs.includes('line_access_token'), 'order requests can carry the pass');
assert(apiJs.includes('if (auth && auth.line_access_token)'), 'the pass is sent even when a login ticket is also present');
assert(html.includes("'request_hub_liff_relogin'"), 'asks the hub to mint a new ticket');
assert(html.includes('正在重新登入'), 'tells the person a reopen will not refresh the ticket');
assert(!/finish\(e\.data\.token \|\| ''\)/.test(html), 'an empty reply must not end the wait immediately');

const script = html.split('<script>').pop().split('</script>')[0];
new Function(script);

console.log('ok: orders-line waits for a login ticket and can ask for a new one');
