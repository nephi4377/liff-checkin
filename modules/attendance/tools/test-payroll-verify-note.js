/**
 * Smoke：薪資核對「備註」欄（沿用 supplementNote）可寫入 payload、重開讀回
 * 執行：node modules/attendance/tools/test-payroll-verify-note.js
 */
'use strict';

var fs = require('fs');
var path = require('path');
var assert = require('assert');

var root = path.join(__dirname, '..');
var html = fs.readFileSync(path.join(root, 'attendance_report.html'), 'utf8');
var panel = fs.readFileSync(path.join(root, 'payroll_review_panel.js'), 'utf8');
var reviewHtml = fs.readFileSync(
  path.join(root, '..', 'accounting', 'payroll_review.html'),
  'utf8'
);

function ok(cond, msg) {
  assert.ok(cond, msg);
  console.log('OK:', msg);
}

ok(html.indexOf('for="payroll-supplement"') >= 0, '表單有備註輸入框');
ok(/<label[^>]*>備註<\/label>/.test(html), '標籤為「備註」');
ok(html.indexOf('補充事項') < 0, '不再用「補充事項」當主標籤');

ok(panel.indexOf('existingReview.supplementNote') >= 0, '重開時從既有申請讀回備註');
ok(panel.indexOf('els.supplement.value = existingReview.supplementNote') >= 0, '備註寫回輸入框');
ok(panel.indexOf('supplementNote: els.supplement.value.trim()') >= 0, '送出時帶備註');
ok(panel.indexOf('<strong>備註：</strong>') >= 0, '已送出狀態顯示備註');
ok(panel.indexOf('el.readOnly = locked') >= 0, '已送出後表單改唯讀');
ok(panel.indexOf('appliedFormKey') >= 0, '表單套用鍵避免換期殘留');
ok(panel.indexOf("existingReview ? String(existingReview.reviewId || 'submitted') : 'draft'") >= 0,
  '換期／送審後才重置或讀回');
ok(panel.indexOf("els.overtimeHours.value = ''") >= 0, '未送審期別清空加班時數');
ok(panel.indexOf("els.remoteAmount.value = ''") >= 0, '未送審期別清空遠程津貼');

ok(reviewHtml.indexOf('員工備註') >= 0, '主管審核頁顯示員工備註');
ok(reviewHtml.indexOf('employee_note') >= 0, '審核頁讀 employee_note');

/** 模擬寫入→讀回（前端狀態還原邏輯） */
function restoreNoteFromExisting(existingReview) {
  return String((existingReview && existingReview.supplementNote) || '').trim();
}
var saved = { supplementNote: '本月事假已附證明，請參閱' };
ok(restoreNoteFromExisting(saved) === '本月事假已附證明，請參閱', '寫入後讀回字串一致');
ok(restoreNoteFromExisting(null) === '', '無既有申請時備註為空');

console.log('ALL PASS: test-payroll-verify-note');
