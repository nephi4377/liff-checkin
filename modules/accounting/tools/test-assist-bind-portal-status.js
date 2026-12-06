/**
 * Smoke：協助綁定審核結果改綁定頁查詢（portal_status），非會計 reply 佇列。
 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '..');
const portal = fs.readFileSync(path.join(root, 'customer-finance-portal.html'), 'utf8');
const api = fs.readFileSync(path.join(root, '..', '..', 'shared', 'js', 'accounting_api.js'), 'utf8');
const review = fs.readFileSync(path.join(root, 'assist-bind-review.html'), 'utf8');

assert.match(api, /client_portal_assist_bind_my_status/);
assert.match(api, /cfAssistBindMyStatus/);
assert.match(portal, /cfAssistBindMyStatus/);
assert.match(portal, /assistStatusCard/);
assert.match(portal, /審核結果請回本/);
assert.doesNotMatch(portal, /審核結果會以官方 LINE 回覆您/);
assert.match(review, /回「綁定頁」查看狀態/);
assert.doesNotMatch(review, /系統會 reply 該客人/);
assert.match(review, /請從主控台開啟/);
assert.match(review, /AccountingBoot\.run/);

console.log('ok: assist-bind portal status contract');
