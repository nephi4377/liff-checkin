/**
 * GB-21：廠商名冊快取 SWR／背景更新＋篩選區精簡（靜態契約）
 * Run: node modules/accounting/tools/test-gb21-vendor-roster-cache.js
 */
var fs = require('fs');
var path = require('path');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

var root = path.join(__dirname, '..', '..', '..');
var cache = fs.readFileSync(path.join(root, 'shared/js/accounting_cache.js'), 'utf8');
var vendors = fs.readFileSync(path.join(root, 'modules/accounting/vendors.html'), 'utf8');

assert(/revalidateInBackground/.test(cache), 'AccountingCache exposes revalidateInBackground');
assert(!/已有廠商 .* · 不再重抓/.test(cache), 'must not short-circuit SWR when vendors exist');
assert(/有廠商也要走 SWR/.test(cache) || /背景更新中/.test(cache), 'SWR path kept for cache hits');

assert(/softBackgroundRefresh/.test(vendors), 'vendors page soft background refresh');
assert(/AccountingCache\.revalidateInBackground/.test(vendors), 'page calls revalidateInBackground');
assert(/filterKw.*input|addEventListener\('input'/.test(vendors), 'keyword live filter');
assert(/filterTrade'\)\.addEventListener\('change'/.test(vendors), 'trade filter live');
assert(/filterCoop'\)\.addEventListener\('change'/.test(vendors), 'coop filter live');
assert(!/id="filterBtn"/.test(vendors), 'apply-filter button removed');
assert(/list-toolbar/.test(vendors), 'compact toolbar for tools');
assert(/進階／除錯：請款 UID 對照/.test(vendors), 'UID debug folded');
assert(/tag warn">待審核/.test(vendors), 'pending review uses warn tag');
assert(/AccountingCache\.clear\(session\)/.test(vendors), 'Drive sync clears cache before reload');
assert(/loadVendorList\(\{ force: true/.test(vendors), 'Drive sync force reloads list');
assert(/輸入即篩/.test(vendors), 'keyword placeholder hints live filter');
assert(/背景更新會重建選單/.test(vendors) || /sel\.value = prev/.test(vendors),
  'fillSelect preserves selection across enum refresh');

console.log('test-gb21-vendor-roster-cache.js: OK');
