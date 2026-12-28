/**
 * GB-43：廠商待匯款匯費預覽／送付才存（開關開時）
 */
var fs = require('fs');
var path = require('path');

var fails = 0;
function assert(cond, msg) {
  if (!cond) {
    fails++;
    console.error('FAIL:', msg);
  } else {
    console.log('OK:', msg);
  }
}

var cacheBust = require('./lib/read-cache-bust');
var html = fs.readFileSync(path.join(__dirname, '../vendor_payment_finance.html'), 'utf8');
var api = fs.readFileSync(path.join(__dirname, '../../../shared/js/accounting_api.js'), 'utf8');
var feat = fs.readFileSync(path.join(__dirname, '../../../shared/js/accounting_features.js'), 'utf8');

assert(/isPaymentRemitFeeUxEnabled/.test(html), '頁面檢查匯費 UX 開關');
assert(/collectRemitFeeById/.test(html), '收集本批匯費');
assert(/feeMismatchWarn/.test(html), '匯出／標記不一致警示');
assert(/lastExportFeeById/.test(html), '記住匯出時匯費');
assert(/sessionStorage/.test(html) && /gb43_last_export_fee_by_id/.test(html),
  '匯出匯費快照跨重新整理');
assert(/清單只預覽|付款步驟才存/.test(html), '預覽說明在程式註解');
assert(/remit_fee_by_id/.test(api), 'API export／mark 可帶 remit_fee_by_id');
assert(/PAYMENT_REMIT_FEE_UX_ENABLED\s*=\s*true/.test(feat), '前端匯費 UX 開關已開啟');
var apiVer = cacheBust.readCacheBustVersion(html, 'accounting_api.js');
assert(apiVer, '廠商待匯款 api cache bust present');
assert(cacheBust.isPureNumericVersion(apiVer), 'api pure digits (got v=' + apiVer + ')');
assert(cacheBust.parseNumericVersion(apiVer) >= 107, 'api >= v107 (got v=' + apiVer + ')');
var featVer = cacheBust.readCacheBustVersion(html, 'accounting_features.js');
assert(featVer, 'features cache bust present');
assert(cacheBust.isPureNumericVersion(featVer), 'features pure digits (got v=' + featVer + ')');
assert(cacheBust.parseNumericVersion(featVer) >= 2, 'features >= v2 (got v=' + featVer + ')');
// 單筆列上「標記已匯款」須走 runMarkPaid（含 remit_fee_by_id／promptRemitSchedule）
var okBtnIdx = html.indexOf("okBtn.textContent = '標記已匯款'");
assert(okBtnIdx >= 0, '有列上單筆標記按鈕');
var okHandler = html.slice(okBtnIdx, okBtnIdx + 450);
assert(/runMarkPaid\(\[row\.payment_request_id\]/.test(okHandler),
  '單筆標記改呼叫 runMarkPaid');
assert(/queue:\s*true/.test(okHandler) && /itemId:\s*row\.payment_request_id/.test(okHandler),
  '單筆標記帶 per-item queue');
assert(!/vendorPaymentMarkPaid\(session, \[row\.payment_request_id\]/.test(okHandler),
  '單筆不再直呼 API 省略匯費／排程');
assert(/function runMarkPaid/.test(html) && /promptRemitSchedule/.test(html) &&
  /remit_fee_by_id/.test(html), '批次 runMarkPaid 含排程與匯費');
assert(/runOpts\.queue\s*=\s*true/.test(html), 'runMarkPaid 把 queue 傳進 runAsync');

if (fails) {
  console.error('failed:', fails);
  process.exit(1);
}
console.log('all passed');

