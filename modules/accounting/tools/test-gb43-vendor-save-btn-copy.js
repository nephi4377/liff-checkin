/**
 * GB-43：廠商名冊儲存鍵改名／移位（勿貼在 LINE 綁定旁）
 * Run: node modules/accounting/tools/test-gb43-vendor-save-btn-copy.js
 */
var fs = require('fs');
var path = require('path');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

var vendors = fs.readFileSync(path.join(__dirname, '../vendors.html'), 'utf8');

assert(/id="vendorSaveActions"/.test(vendors), 'save actions block has id');
assert(/更新廠商資料/.test(vendors), 'edit mode label is 更新廠商資料');
assert(/儲存廠商資料/.test(vendors), 'create mode label is 儲存廠商資料');
assert(/isEdit \? '更新廠商資料' : '儲存廠商資料'/.test(vendors),
  'setFormMode uses 更新／儲存廠商資料');

var saveIdx = vendors.indexOf('id="vendorSaveActions"');
var lineIdx = vendors.indexOf('LINE 身份綁定');
assert(saveIdx > 0 && lineIdx > saveIdx, 'vendor save actions sit above LINE binding section');
assert(/上方按鈕只存名稱、匯款帳戶等廠商資料/.test(vendors),
  'hint clarifies save vs LINE binding');
assert(!/\$\('saveBtn'\)\.textContent = isEdit \? '更新' : '儲存'/.test(vendors),
  'old short 更新／儲存 labels removed');

console.log('test-gb43-vendor-save-btn-copy.js: OK');
