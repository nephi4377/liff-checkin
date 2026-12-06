/**
 * Smoke：協助綁定待審必須走主控台身分，直開勿觸發 LINE Login callback
 * node modules/accounting/tools/test-assist-bind-hub-auth.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '..');
const repoRoot = path.join(root, '..', '..');
const review = fs.readFileSync(path.join(root, 'assist-bind-review.html'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const shell = fs.readFileSync(path.join(repoRoot, 'shared', 'js', 'accounting_shell.js'), 'utf8');
const spa = fs.readFileSync(path.join(repoRoot, 'spa', 'app.js'), 'utf8');

assert.match(review, /accounting_boot\.js/);
assert.match(review, /AccountingBoot\.run/);
assert.match(review, /initCustomerFinanceSession/);
assert.match(review, /shouldBlockLineLogin_/);
assert.match(review, /請從主控台開啟/);
assert.doesNotMatch(review, /liff\.login\s*\(/);
assert.match(indexHtml, /id="linkAssistBindReview"/);
assert.match(indexHtml, /linkAssistBindReview/);
assert.match(shell, /'assist-bind-review\.html':\s*'協助綁定待審'/);
assert.match(spa, /'#\/accounting\/assist-bind-review'/);
assert.match(spa, /route=assist-bind-review\.html/);

console.log('ok: assist-bind hub auth (no direct LINE login)');
