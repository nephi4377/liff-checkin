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
assert(html.includes("'request_hub_liff_relogin'"), 'asks the hub to mint a new ticket');
assert(html.includes('正在重新登入'), 'tells the person a reopen will not refresh the ticket');
assert(!/finish\(e\.data\.token \|\| ''\)/.test(html), 'an empty reply must not end the wait immediately');

const script = html.split('<script>').pop().split('</script>')[0];
new Function(script);

console.log('ok: orders-line waits for a login ticket and can ask for a new one');
