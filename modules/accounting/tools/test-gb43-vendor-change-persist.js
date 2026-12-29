/**
 * GB-43：請款審核改廠商 — 預覽不可蓋掉已存快照；跑真實 AccountingVendorReviewPatch
 * Run: node modules/accounting/tools/test-gb43-vendor-change-persist.js
 */
var fs = require('fs');
var path = require('path');
var assert = require('assert');

var root = path.join(__dirname, '..', '..', '..');
var cacheBust = require('./lib/read-cache-bust');
var api = fs.readFileSync(path.join(root, 'shared/js/accounting_api.js'), 'utf8');
var review = fs.readFileSync(path.join(root, 'modules/accounting/ledger_review.html'), 'utf8');
var patchMod = require(path.join(root, 'shared/js/accounting_vendor_review_patch.js'));

assert(/vendorPaymentApprove:[\s\S]*if \(patch && patch\.vendor_id\) body\.vendor_id/.test(api),
  'approve API forwards vendor_id');
assert(/AccountingVendorReviewPatch/.test(review), 'ledger_review loads vendor review patch helper');
var patchVer = cacheBust.readCacheBustVersion(review, 'accounting_vendor_review_patch.js');
assert(patchVer, 'vendor review patch cache bust present');
assert(cacheBust.isPureNumericVersion(patchVer), 'patch pure digits (got v=' + patchVer + ')');
assert(cacheBust.parseNumericVersion(patchVer) >= 1, 'patch >= v1 (got v=' + patchVer + ')');
assert(/ensureSavedVendorSnapshot\(item\)/.test(review), 'bind ensures saved snapshot');
assert(/applyVendorPreviewFields\(item, hit\)/.test(review), 'preview uses helper');
assert(/buildVendorFieldsForPatch\(item, vid, vname\)/.test(review), 'readPatch uses helper');
assert(/markSavedVendorSnapshot\(item\)/.test(review), 'save/approve refresh snapshot');
assert(/function readPatchFromPanel\(panel, item\)/.test(review),
  'readPatchFromPanel accepts item');

// —— 真實函式：選廠商預覽後，儲存／核准 patch 仍要帶新 vendor ——
var item = {
  payment_request_id: 'PR_TEST',
  vendor_id: 'V_XO',
  party_name: '測試星曜假',
  bank_code: '017',
  account_no: '10309022805',
  account_name: '測試星曜假'
};
patchMod.ensureSavedVendorSnapshot(item);
assert.strictEqual(item._savedVendorId, 'V_XO');
assert.strictEqual(item._savedVendorName, '測試星曜假');

// 模擬「選廠商」預覽（會改 item.vendor_id，但不可動 _saved*）
patchMod.applyVendorPreviewFields(item, {
  vendor_id: 'V_YA',
  name: '測試耀興假',
  bank_code: '806',
  branch_name: '金華分行',
  account_no: '108102303017',
  account_name: '測試耀興假戶名'
});
assert.strictEqual(item.vendor_id, 'V_YA', 'preview updates live vendor_id');
assert.strictEqual(item._savedVendorId, 'V_XO', 'preview must not overwrite saved snapshot');
assert.strictEqual(item.party_name, '測試耀興假');
assert.strictEqual(item.bank_code, '806');

// 選廠商 → 儲存：面板 dataset 已是新 ID
var savePatch = patchMod.buildVendorFieldsForPatch(item, 'V_YA', '測試耀興假');
assert.strictEqual(savePatch.vendor_id, 'V_YA', 'select→save still sends new vendor_id');
assert.strictEqual(savePatch.vendor_name, '測試耀興假');

// 選廠商 → 面板核准：同樣依快照比對
var approvePatch = patchMod.buildVendorFieldsForPatch(item, 'V_YA', '測試耀興假');
assert.strictEqual(approvePatch.vendor_id, 'V_YA', 'select→approve still sends new vendor_id');

// 未改廠商：不送
var sameItem = {
  vendor_id: 'V_XO',
  party_name: '測試星曜假',
  _savedVendorId: 'V_XO',
  _savedVendorName: '測試星曜假'
};
var noChange = patchMod.buildVendorFieldsForPatch(sameItem, 'V_XO', '測試星曜假');
assert.strictEqual(noChange.vendor_id, undefined);
assert.strictEqual(noChange.vendor_name, undefined);

// 儲存成功後更新快照
item.vendor_id = 'V_YA';
item.party_name = '測試耀興假';
patchMod.markSavedVendorSnapshot(item);
assert.strictEqual(item._savedVendorId, 'V_YA');
var afterSave = patchMod.buildVendorFieldsForPatch(item, 'V_YA', '測試耀興假');
assert.strictEqual(afterSave.vendor_id, undefined, 'after save, same vendor not resent');

console.log('test-gb43-vendor-change-persist.js: OK');
