/**
 * GB-22：標記已匯款 EMAIL 草稿去重、原因標籤、全部成功不顯示、標記前清暫存
 * Run: node modules/accounting/tools/test-gb22-vendor-email-draft-dedupe.js
 */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');

function draftReasonLabel(reason) {
  return String(reason || '').trim() === 'unlinked' ? '未綁 LINE' : 'LINE 推播失敗';
}

function draftDedupeKey(d) {
  var who = (d && d.vendor_id)
    ? ('id:' + String(d.vendor_id))
    : ('n:' + String((d && d.vendor_name) || ''));
  return who + '|' + String((d && d.body) || '');
}

function dedupeVendorEmailDrafts(drafts) {
  var seen = {};
  var out = [];
  (drafts || []).forEach(function (d) {
    if (!d || !d.body) return;
    var key = draftDedupeKey(d);
    if (seen[key] != null) {
      var prev = out[seen[key]];
      if (d.reason === 'unlinked' && prev.reason !== 'unlinked') {
        prev.reason = 'unlinked';
        if (d.hint) prev.hint = d.hint;
      }
      return;
    }
    seen[key] = out.length;
    out.push({
      vendor_id: d.vendor_id || '',
      vendor_name: d.vendor_name || '',
      subject: d.subject || '',
      to: d.to || '',
      body: d.body,
      mailto_url: d.mailto_url || '',
      reason: d.reason || '',
      hint: d.hint || ''
    });
  });
  return out;
}

function collectVendorEmailDrafts(data) {
  var raw = [];
  function pushDraft(d, fallbackReason) {
    if (!d || !d.body) return;
    raw.push({
      vendor_id: d.vendor_id || '',
      vendor_name: d.vendor_name || '',
      subject: d.subject || '',
      to: d.to || '',
      body: d.body,
      mailto_url: d.mailto_url || '',
      reason: d.reason || fallbackReason || '',
      hint: d.hint || ''
    });
  }
  data = data || {};
  (data.email_drafts || []).forEach(function (d) { pushDraft(d); });
  (data.push_results || []).forEach(function (p) {
    if (p && p.email_draft && !p.ok) pushDraft(p.email_draft, 'notify_failed');
  });
  (data.unlinked_vendors || []).forEach(function (u) {
    if (u && u.email_draft) pushDraft(u.email_draft, 'unlinked');
  });
  return dedupeVendorEmailDrafts(raw);
}

function emailDraftsSectionCopy(drafts) {
  var hasUnlinked = (drafts || []).some(function (d) {
    return String(d.reason || '').trim() === 'unlinked';
  });
  var hasFailed = (drafts || []).some(function (d) {
    return String(d.reason || '').trim() !== 'unlinked';
  });
  if (hasUnlinked && hasFailed) {
    return {
      title: '匯款通知 — EMAIL 替代方案',
      sub: '以下廠商無法用 LINE 送達（未綁或推播失敗）。請用下方開信或複製內容手動寄給廠商（副本會計 nephihuang@gmail.com）。'
    };
  }
  if (hasUnlinked) {
    return {
      title: '匯款通知 — EMAIL 替代方案（未綁 LINE）',
      sub: '以下廠商名冊尚未綁 LINE，無法推播。請用下方開信或複製內容手動寄給廠商（副本會計 nephihuang@gmail.com）。'
    };
  }
  return {
    title: '匯款通知 — EMAIL 替代方案（LINE 推播失敗）',
    sub: '以下廠商 LINE 推播未送達。請用下方開信或複製內容手動寄給廠商（副本會計 nephihuang@gmail.com）。'
  };
}

var bodyA = '承信匯款通知正文';
var draftA = {
  vendor_id: 'V-CX',
  vendor_name: '承信',
  to: 'a@x.com',
  body: bodyA,
  reason: 'unlinked'
};
var draftADup = {
  vendor_id: 'V-CX',
  vendor_name: '承信',
  to: 'a@x.com',
  body: bodyA,
  reason: 'unlinked'
};
var draftB = {
  vendor_id: 'V-XD',
  vendor_name: '鑫德',
  to: 'b@x.com',
  body: '鑫德匯款通知正文',
  reason: 'notify_failed'
};
var draftC = {
  vendor_id: 'V-KL',
  vendor_name: '可麗',
  to: 'c@x.com',
  body: '可麗匯款通知正文',
  reason: 'unlinked'
};

// 三來源同廠商 → 只留一列（承信／鑫德／可麗各一）
var triSource = collectVendorEmailDrafts({
  email_drafts: [draftA, draftB, draftC],
  push_results: [
    { ok: false, email_draft: draftB },
    { ok: true, email_draft: { vendor_id: 'V-OK', vendor_name: '已送達', body: '不該出現', reason: 'notify_failed' } }
  ],
  unlinked_vendors: [
    { vendor_id: 'V-CX', email_draft: draftADup },
    { vendor_id: 'V-KL', email_draft: draftC }
  ]
});
assert.strictEqual(triSource.length, 3, '三家各一列，成功推播不進草稿');
assert.deepStrictEqual(
  triSource.map(function (d) { return d.vendor_name; }).sort(),
  ['可麗', '承信', '鑫德'],
  '三家名稱齊'
);
assert.strictEqual(
  triSource.filter(function (d) { return d.vendor_id === 'V-CX'; })[0].reason,
  'unlinked',
  '承信標未綁'
);
assert.strictEqual(
  triSource.filter(function (d) { return d.vendor_id === 'V-XD'; })[0].reason,
  'notify_failed',
  '鑫德標推播失敗'
);

assert.strictEqual(draftReasonLabel('unlinked'), '未綁 LINE');
assert.strictEqual(draftReasonLabel('notify_failed'), 'LINE 推播失敗');
assert.strictEqual(draftReasonLabel(''), 'LINE 推播失敗');

var onlyUnlinked = emailDraftsSectionCopy([{ reason: 'unlinked', body: 'x' }]);
assert.ok(onlyUnlinked.title.indexOf('未綁 LINE') >= 0, '僅未綁時標題標原因');
assert.ok(onlyUnlinked.sub.indexOf('尚未綁 LINE') >= 0, '僅未綁時說明');

var onlyFailed = emailDraftsSectionCopy([{ reason: 'notify_failed', body: 'x' }]);
assert.ok(onlyFailed.title.indexOf('LINE 推播失敗') >= 0, '僅失敗時標題標原因');
assert.ok(onlyFailed.sub.indexOf('推播未送達') >= 0, '僅失敗時說明');

var mixed = emailDraftsSectionCopy([
  { reason: 'unlinked', body: 'x' },
  { reason: 'notify_failed', body: 'y' }
]);
assert.strictEqual(mixed.title, '匯款通知 — EMAIL 替代方案', '混合時用中性標題');
assert.ok(mixed.sub.indexOf('未綁或推播失敗') >= 0, '混合說明含兩種原因');

var allOk = collectVendorEmailDrafts({
  email_drafts: [],
  push_results: [{ ok: true, email_draft: { vendor_id: 'V1', body: '不該顯示' } }],
  unlinked_vendors: []
});
assert.strictEqual(allOk.length, 0, '全部成功 → 無草稿區塊');

var noVendorId = dedupeVendorEmailDrafts([
  { vendor_name: '無名冊ID', body: '同內容' },
  { vendor_name: '無名冊ID', body: '同內容' },
  { vendor_name: '無名冊ID', body: '不同內容' }
]);
assert.strictEqual(noVendorId.length, 2, '無 vendor_id 時依名稱+內容去重');

// 同廠多筆不同正文：不可只留第一筆（Codex P1）
var sameVendorDiffBody = dedupeVendorEmailDrafts([
  { vendor_id: 'V-CX', vendor_name: '承信', body: '第一筆 $1000', reason: 'unlinked' },
  { vendor_id: 'V-CX', vendor_name: '承信', body: '第二筆 $2000', reason: 'unlinked' },
  { vendor_id: 'V-CX', vendor_name: '承信', body: '第一筆 $1000', reason: 'unlinked' }
]);
assert.strictEqual(sameVendorDiffBody.length, 2, '同廠不同匯款正文各留一列');
assert.ok(
  sameVendorDiffBody.some(function (d) { return d.body.indexOf('第一筆') >= 0; }) &&
  sameVendorDiffBody.some(function (d) { return d.body.indexOf('第二筆') >= 0; }),
  '兩筆不同正文都保留'
);

var html = fs.readFileSync(path.join(__dirname, '..', 'vendor_payment_finance.html'), 'utf8');
assert(html.indexOf('clearMarkResultPanels') >= 0, '標記前清結果面板');
assert(html.indexOf('collectVendorEmailDrafts') >= 0, '收草稿走去重收集');
assert(html.indexOf('dedupeVendorEmailDrafts') >= 0, '頁面有去重函式');
assert(html.indexOf('draftReasonLabel') >= 0, '列上標原因');
assert(html.indexOf("draftReasonLabel(d.reason)") >= 0, '渲染列使用原因標籤');
assert(html.indexOf('emailDraftsSectionCopy') >= 0, '標題依實際結果');
assert(html.indexOf('LINE 推播失敗或未綁定時') < 0, '不再用固定失敗口吻標題說明');
assert(html.indexOf('ui.clear();\n          clearMarkResultPanels();') >= 0 ||
  /ui\.clear\(\);\s*clearMarkResultPanels\(\);/.test(html),
  '標記開始先清上一批');
assert(html.indexOf('renderVendorEmailDrafts(allDrafts)') >= 0, '一律呼叫渲染（空則隱藏）');
assert(html.indexOf('if (allDrafts.length) renderVendorEmailDrafts') < 0, '不再只在有草稿時渲染');

console.log('test-gb22-vendor-email-draft-dedupe.js: OK');
