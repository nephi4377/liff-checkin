/**
 * GB-20：同廠商近五筆匯款日期排序＋對照表紅黃灰降噪
 * node modules/accounting/tools/test-gb20-vendor-review-lights.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}

var root = path.resolve(__dirname, '../../..');
var modPath = path.join(root, 'shared/js/accounting_ai_evidence_lights.js');
assert(fs.existsSync(modPath), 'shared module exists');

var src = fs.readFileSync(modPath, 'utf8');
var sandbox = { console: console, module: { exports: {} }, exports: {} };
vm.runInNewContext(src, sandbox);
var L = sandbox.AccountingAiEvidenceLights || sandbox.module.exports;
assert(L && typeof L.normalizeEvidenceRows === 'function', 'exports normalizeEvidenceRows');
assert(typeof L.pickRecentPaidRemits === 'function', 'exports pickRecentPaidRemits');
assert(L.AMOUNT_DIFF_ABS_RED === 1000, 'ABS red threshold 1000');
assert(L.AMOUNT_DIFF_PCT_RED === 0.03, 'PCT red threshold 3%');

// —— 金額分級 ——
assert(L.amountDiffSeverity(37060, 36960) === 'yellow', '37060 vs 36960 → yellow (diff 100)');
assert(L.amountDiffSeverity(37060, 32060) === 'red', '37060 vs 32060 → red (diff 5000)');
assert(L.amountDiffSeverity(10000, 10000) === 'green', 'exact match → green');
assert(L.amountDiffSeverity(10000, 8900) === 'red', 'diff 1100 > max(1000,300) → red');
assert(L.amountDiffSeverity(100000, 97500) === 'yellow', 'diff 2500 < 3% of 100000 → yellow');

// —— 近五筆：新到舊 ——
var remits = L.pickRecentPaidRemits([
  { stage: '已匯款', amount: 1, updated_at: '2026-10-01 10:00:00', request_date: '2026-09-01' },
  { stage: '待匯款', amount: 9, updated_at: '2026-11-30 10:00:00' },
  { stage: '已匯款', amount: 2, paid_at: '2026-11-20 12:00:00', request_date: '2026-08-01' },
  { payment_status: '已匯款', amount: 3, txn_date: '2026-11-10', request_date: '2026-07-01' },
  { stage: '已匯款', amount: 4, updated_at: '2026-11-05 08:00:00' },
  { stage: '已匯款', amount: 5, updated_at: '2026-09-01 08:00:00' },
  { stage: '已匯款', amount: 6, updated_at: '2026-08-01 08:00:00' }
], 5);
assert(remits.length === 5, 'pick 5 paid only');
assert(remits.every(function (r) {
  return String(r.stage || '') === '已匯款' || String(r.payment_status || '') === '已匯款';
}), 'only paid stages');
assert(
  remits.map(function (r) { return r.amount; }).join(',') === '2,3,4,1,5',
  'newest remittance first: got ' + remits.map(function (r) { return r.amount; }).join(',')
);

// —— 截圖場景：783/784/792 缺快取＋金額小差 → 0 紅、1 黃、灰合併 ——
var shotRows = [
  {
    id: 'E1', severity: 'red', field: '報價 · 案783', assistant: '水電 $12300',
    evidence: '缺本機報價快取', evidence_kind: 'quote', note: '無法對客戶報價'
  },
  {
    id: 'E2', severity: 'red', field: '報價 · 案784', assistant: '水電 $12300',
    evidence: '缺本機報價快取', evidence_kind: 'quote', note: '無法對客戶報價'
  },
  {
    id: 'E3', severity: 'red', field: '報價 · 案792', assistant: '水電 $12460',
    evidence: '缺本機報價快取', evidence_kind: 'quote', note: '無法對客戶報價'
  },
  {
    id: 'E4', severity: 'red', field: '報價', assistant: '水電',
    evidence: 'quotes found=false', evidence_kind: 'llm', note: 'missing_quote'
  },
  {
    id: 'E5', severity: 'yellow', field: '金額', assistant: '$37060', evidence: '$36960',
    evidence_kind: 'ocr', note: '手填金額與請款圖不同'
  },
  {
    id: 'E6', severity: 'yellow', field: '品項', assistant: '水電工程', evidence: '（圖上無品項文字）',
    evidence_kind: 'ocr', note: '請對圖核對品項'
  }
];
var norm = L.normalizeEvidenceRows(shotRows);
var reds = norm.filter(function (r) { return r.severity === 'red'; });
var yellows = norm.filter(function (r) { return r.severity === 'yellow'; });
var grays = norm.filter(function (r) { return r.severity === 'gray'; });
assert(reds.length === 0, 'screenshot case: 0 red (got ' + reds.length + ')');
assert(yellows.some(function (r) { return String(r.field).indexOf('金額') === 0; }), 'screenshot: amount yellow');
assert(yellows.filter(function (r) { return String(r.field).indexOf('金額') === 0; }).length === 1,
  'screenshot: only one amount yellow');
assert(grays.length === 1, 'screenshot: gray rows merged to 1 (got ' + grays.length + ')');
assert(/無法比對/.test(grays[0].field || grays[0].note || ''), 'gray labeled 無法比對');
assert(norm[0].severity === 'yellow' || norm[0].severity === 'red', 'actionable lights before gray');
assert(norm[norm.length - 1].severity === 'gray', 'gray last');

// —— 差 5,000 應出紅 ——
var bigDiff = L.normalizeEvidenceRows([
  {
    id: 'E1', severity: 'yellow', field: '金額', assistant: '$37060', evidence: '$32060',
    evidence_kind: 'ocr', note: '手填金額與請款圖不同'
  },
  {
    id: 'E2', severity: 'red', field: '報價 · 案783', assistant: 'x', evidence: '缺本機報價快取',
    evidence_kind: 'quote', note: '無法對客戶報價'
  }
]);
assert(bigDiff.some(function (r) {
  return r.severity === 'red' && String(r.field).indexOf('金額') === 0;
}), 'diff 5000 → amount red');
assert(!bigDiff.some(function (r) {
  return r.severity === 'yellow' && String(r.field).indexOf('金額') === 0;
}), 'amount not also yellow when red');
assert(bigDiff.filter(function (r) { return r.severity === 'gray'; }).length === 1,
  'missing quote still gray when amount is red');

// —— 真紅：案號不存在、疑似重複 ——
var realRed = L.normalizeEvidenceRows([
  {
    id: 'E1', severity: 'yellow', field: '案號', assistant: '99999', evidence: '—',
    evidence_kind: 'llm', note: '手填案號在系統裡不存在'
  },
  {
    id: 'E2', severity: 'red', field: '同金額／同分攤疑慮', assistant: '$37060',
    evidence: '先前 vpay_x', evidence_kind: 'history', note: '同廠商有同金額且同分攤紀錄，請確認是否重複請款'
  }
]);
assert(realRed.filter(function (r) { return r.severity === 'red'; }).length === 2, 'project missing + dup stay red');

// —— OCR 未辨識案號 → 灰 ——
var ocrGray = L.normalizeEvidenceRows([
  {
    id: 'E1', severity: 'red', field: '案號', assistant: '783', evidence: '（圖上無）',
    evidence_kind: 'ocr', note: 'OCR 未辨識案號'
  }
]);
assert(ocrGray.length === 1 && ocrGray[0].severity === 'gray', 'OCR 未辨識案號 → gray');

// —— Codex P2：灰燈-only 不因 fallback 仍當紅 ——
var grayOnlyRaw = [{
  id: 'E1', severity: 'red', field: '報價 · 案783', assistant: 'x',
  evidence: '缺本機報價快取', evidence_kind: 'quote', note: '無法對客戶報價'
}];
assert(L.displayColor(grayOnlyRaw, 'red') === 'green', 'gray-only displayColor → green (not red fallback)');
assert(L.countRed(grayOnlyRaw) === 0, 'gray-only countRed 0');
var grayLabel = L.bannerLabelAfterNormalize({
  origColor: 'red',
  color: 'green',
  label: '高風險，請核對紅列',
  rows: L.normalizeEvidenceRows(grayOnlyRaw)
});
assert(/無法比對|無高風險/.test(grayLabel), 'gray-only banner label refreshed: ' + grayLabel);

// —— Codex P2：降噪成黃時也要換標籤（不能留「請核對紅列」）——
var yellowLabel = L.bannerLabelAfterNormalize({
  origColor: 'red',
  color: 'yellow',
  label: '高風險，請核對紅列',
  rows: norm
});
assert(/小差異|無高風險紅列/.test(yellowLabel), 'yellow banner label refreshed: ' + yellowLabel);
assert(!/請核對紅列/.test(yellowLabel), 'old red label cleared when yellow');

// —— 頁面接線煙測 ——
var review = fs.readFileSync(path.join(root, 'modules/accounting/ledger_review.html'), 'utf8');
assert(/accounting_ai_evidence_lights\.js/.test(review), 'ledger_review loads lights module');
assert(/AccountingAiEvidenceLights/.test(review), 'ledger_review uses AccountingAiEvidenceLights');
assert(/normalizeEvidenceRows/.test(review), 'ledger_review normalizes evidence rows');
assert(/pickRecentPaidRemits/.test(review), 'ledger_review uses sorted remits helper');
assert(/sev-gray|is-gray|severity === 'gray'/.test(review), 'ledger_review renders gray severity');
assert(/bannerLabelAfterNormalize/.test(review), 'banner uses shared label helper');
assert(/aiDisplayColor\(item\)/.test(review) && /aiPreauditDisagrees/.test(review),
  'disagree path shares aiDisplayColor');

console.log('\nAll GB-20 vendor review lights checks passed.');
