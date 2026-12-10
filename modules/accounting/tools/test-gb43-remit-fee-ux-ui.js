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
assert(/accounting_api\.js\?v=107/.test(html), '廠商待匯款 api cache bust v=107');

if (fails) {
  console.error('failed:', fails);
  process.exit(1);
}
console.log('all passed');

