/**
 * GB-43：accounting_features 開關已開＋快捷鈕
 */
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var cacheBust = require('./lib/read-cache-bust');
var featPath = path.join(__dirname, '../../../shared/js/accounting_features.js');
var src = fs.readFileSync(featPath, 'utf8');
var sandbox = { window: {}, console: console };
vm.createContext(sandbox);
vm.runInContext(src, sandbox, { filename: 'accounting_features.js' });
var F = sandbox.AccountingFeatures;

var fails = 0;
function assert(cond, msg) {
  if (!cond) {
    fails++;
    console.error('FAIL:', msg);
  } else {
    console.log('OK:', msg);
  }
}

assert(!!F, 'AccountingFeatures 存在');
assert(F.isPaymentScheduledNotifyEnabled() === true, '排程通知開關已開啟');
assert(F.isPaymentRemitFeeUxEnabled() === true, '匯費 UX 開關已開啟');
assert(F.getPaymentNotifyQuickHours().length === 3, '三個快捷鈕');
assert(F.buildNotifyAt('2026-12-15', 9, 0) === '2026-12-15T09:00:00', '組 notify_at');
assert(F.buildNotifyAt('2026-12-15', 15, 30) === '2026-12-15T15:30:00', '15:30');

var payrollHtml = fs.readFileSync(path.join(__dirname, '../payroll_finance.html'), 'utf8');
var vendorHtml = fs.readFileSync(path.join(__dirname, '../vendor_payment_finance.html'), 'utf8');
assert(payrollHtml.indexOf('accounting_features.js') >= 0, '薪資頁載入 features');
assert(vendorHtml.indexOf('accounting_features.js') >= 0, '廠商頁載入 features');
assert(payrollHtml.indexOf('promptRemitSchedule') >= 0, '薪資頁呼叫排程提示');
assert(vendorHtml.indexOf('promptRemitSchedule') >= 0, '廠商頁呼叫排程提示');
function assertMinVer(html, asset, minVer, label) {
  var v = cacheBust.readCacheBustVersion(html, asset);
  assert(v, label + ' present');
  assert(cacheBust.isPureNumericVersion(v), label + ' pure digits (got v=' + v + ')');
  assert(cacheBust.parseNumericVersion(v) >= minVer, label + ' >= v' + minVer + ' (got v=' + v + ')');
}
assertMinVer(payrollHtml, 'accounting_api.js', 106, '薪資頁 api cache bust');
assertMinVer(vendorHtml, 'accounting_api.js', 107, '廠商頁 api cache bust（匯費批）');
assertMinVer(payrollHtml, 'accounting_features.js', 2, '薪資頁 features cache bust');
assertMinVer(vendorHtml, 'accounting_features.js', 2, '廠商頁 features cache bust');
assert(/runMarkPaid\(\[row\.payment_request_id\]/.test(vendorHtml),
  '單筆標記走 runMarkPaid（含排程／匯費）');
assert(/queue:\s*true[\s\S]{0,120}itemId:\s*row\.payment_request_id/.test(vendorHtml),
  '單筆標記保留 per-item queue');
assert(/runOpts\.queue\s*=\s*true/.test(vendorHtml) || /opts\.queue/.test(vendorHtml),
  'runMarkPaid 可傳 queue 給 runAsync');

var api = fs.readFileSync(path.join(__dirname, '../../../shared/js/accounting_api.js'), 'utf8');
assert(api.indexOf('options.remit_date') >= 0 && api.indexOf('options.notify_at') >= 0,
  'API 可帶 remit_date／notify_at');

if (fails) {
  console.error('failed:', fails);
  process.exit(1);
}
console.log('all passed');

