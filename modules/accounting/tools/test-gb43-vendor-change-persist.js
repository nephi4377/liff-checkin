/**
 * GB-43：請款審核改廠商 → 僅真的變更時帶 vendor；儲存後同步匯款欄
 * Run: node modules/accounting/tools/test-gb43-vendor-change-persist.js
 */
var fs = require('fs');
var path = require('path');
var vm = require('vm');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

var root = path.join(__dirname, '..', '..', '..');
var api = fs.readFileSync(path.join(root, 'shared/js/accounting_api.js'), 'utf8');
var review = fs.readFileSync(path.join(root, 'modules/accounting/ledger_review.html'), 'utf8');

assert(/vendorPaymentApprove:[\s\S]*if \(patch && patch\.vendor_id\) body\.vendor_id/.test(api),
  'approve API forwards vendor_id');
assert(/vendorPaymentApprove:[\s\S]*if \(patch && patch\.vendor_name\) body\.vendor_name/.test(api),
  'approve API forwards vendor_name');

assert(/if \(data\.bank_code != null\) item\.bank_code = data\.bank_code/.test(review),
  'saveVendorContent keeps bank_code from response');
assert(/if \(data\.account_no != null\) item\.account_no = data\.account_no/.test(review),
  'saveVendorContent keeps account_no from response');
assert(/bank_code: item\.bank_code/.test(review) && /account_name: item\.account_name/.test(review),
  'listItems sync includes bank snapshot fields');
assert(/bankLine\.textContent = bankText/.test(review) || /p\.className = 'bank-line'/.test(review),
  'vendor combobox change refreshes bank-line preview');
assert(/accounting_api\.js\?v=114/.test(review), 'ledger_review cache-bust for api v114');

assert(/function readPatchFromPanel\(panel, item\)/.test(review),
  'readPatchFromPanel accepts item for change detection');
assert(/readPatchFromPanel\(panel, item\)/.test(review),
  'call sites pass item');
assert(/vid !== origVid/.test(review),
  'only sends vendor_id when changed');
assert(/!vid && vname && vname !== origName/.test(review),
  'name-only send only when display name changed without id');

// 抽出 readPatchFromPanel 中「是否帶廠商」邏輯做單元模擬
function buildVendorPatch(origVid, origName, vid, vname) {
  var patch = {};
  origVid = String(origVid || '').trim();
  origName = String(origName || '').trim();
  vid = String(vid || '').trim();
  vname = String(vname || '').trim();
  if (vid && vid !== origVid) {
    patch.vendor_id = vid;
    if (vname) patch.vendor_name = vname;
  } else if (!vid && vname && vname !== origName) {
    patch.vendor_name = vname;
  }
  return patch;
}

var same = buildVendorPatch('V_XO', '測試星曜假', 'V_XO', '測試星曜假');
assert(!same.vendor_id && !same.vendor_name, 'unchanged vendor omitted from patch');

var switched = buildVendorPatch('V_XO', '測試星曜假', 'V_YA', '測試耀興假');
assert(switched.vendor_id === 'V_YA' && switched.vendor_name === '測試耀興假',
  'real vendor change included');

var nameOnly = buildVendorPatch('V_XO', '測試星曜假', '', '手改顯示名');
assert(!nameOnly.vendor_id && nameOnly.vendor_name === '手改顯示名',
  'name-only change without id sends vendor_name only');

var sameIdDiffLabel = buildVendorPatch('V_XO', '測試星曜假', 'V_XO', '別名顯示');
assert(!sameIdDiffLabel.vendor_id && !sameIdDiffLabel.vendor_name,
  'same vendor_id does not resend even if label text differs');

console.log('test-gb43-vendor-change-persist.js: OK');
