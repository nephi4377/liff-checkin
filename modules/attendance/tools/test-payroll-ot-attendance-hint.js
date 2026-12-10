/**
 * 薪資加班天顯示／漏填警示（假資料）
 * 執行：node --test modules/attendance/tools/test-payroll-ot-attendance-hint.js
 */
'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..', '..');
const helperSrc = fs.readFileSync(
  path.join(root, 'shared', 'js', 'payroll_ot_attendance_hint.js'),
  'utf8'
);
const panelSrc = fs.readFileSync(
  path.join(root, 'modules', 'attendance', 'payroll_review_panel.js'),
  'utf8'
);
const htmlSrc = fs.readFileSync(
  path.join(root, 'modules', 'attendance', 'attendance_report.html'),
  'utf8'
);
const reviewHtml = fs.readFileSync(
  path.join(root, 'modules', 'accounting', 'payroll_review.html'),
  'utf8'
);

function loadHelper() {
  const sandbox = {};
  vm.runInNewContext(helperSrc, sandbox);
  return sandbox.PayrollOtAttendanceHint;
}

describe('formatOvertimeDays', () => {
  it('顯示 0.44 與整數天', () => {
    const api = loadHelper();
    assert.equal(api.formatOvertimeDays(0.44), '0.44');
    assert.equal(api.formatOvertimeDays(1), '1');
    assert.equal(api.formatOvertimeDays(0), '0');
    assert.equal(api.formatOvertimeDays(null), '0');
  });
});

describe('readApprovedOvertimeDays', () => {
  it('自 snapshot.stats 讀取（與出勤儀表板同一欄）', () => {
    const api = loadHelper();
    assert.equal(api.readApprovedOvertimeDays({ stats: { overtimeDays: 0.44 } }), 0.44);
    assert.equal(
      api.readApprovedOvertimeDays({
        stats_snapshot: JSON.stringify({ stats: { overtimeDays: 0.44 } })
      }),
      0.44
    );
    assert.equal(api.readApprovedOvertimeDays({}), 0);
  });
});

describe('needsMissingHoursWarn／buildSubmitSideHint', () => {
  it('有加班天且小時空白或 0 → 警示；有填小時 → 不警示', () => {
    const api = loadHelper();
    assert.equal(api.needsMissingHoursWarn(0.44, 0), true);
    assert.equal(api.needsMissingHoursWarn(0.44, ''), true);
    assert.equal(api.needsMissingHoursWarn(0.44, null), true);
    assert.equal(api.needsMissingHoursWarn(0.44, 3.5), false);
    assert.equal(api.needsMissingHoursWarn(0, 0), false);

    const warn = api.buildSubmitSideHint(0.44, 0);
    assert.equal(warn.warn, true);
    assert.match(warn.line, /0\.44/);
    assert.match(warn.warnText, /空白或 0/);
    assert.doesNotMatch(warn.warnText, /自動加金額|自動計算金額/);
    assert.match(warn.line, /不會自動加金額/);

    const ok = api.buildSubmitSideHint(0.44, 3.5);
    assert.equal(ok.warn, false);
    assert.equal(ok.warnText, '');
  });

  it('絕不從天數推算小時或金額', () => {
    const api = loadHelper();
    const h = api.buildSubmitSideHint(0.44, 0);
    assert.equal(Object.prototype.hasOwnProperty.call(h, 'suggestedHours'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(h, 'amount'), false);
    assert.doesNotMatch(JSON.stringify(h), /3\.52/);
    assert.doesNotMatch(h.warnText, /元|應付|試算/);
  });
});

describe('buildReviewHint', () => {
  it('審核頁含姓名與漏填警示文案', () => {
    const api = loadHelper();
    const h = api.buildReviewHint('測試員工甲', 0.44, 0);
    assert.equal(h.warn, true);
    assert.match(h.warnLine, /測試員工甲/);
    assert.match(h.warnLine, /0\.44/);
    assert.match(h.infoLine, /不會自動加金額/);
  });
});

describe('頁面接入契約', () => {
  it('送審 HTML 有加班小時旁提示節點', () => {
    assert.match(htmlSrc, /id="payroll-ot-attendance-hint"/);
    assert.match(htmlSrc, /payroll_ot_attendance_hint\.js\?v=/);
  });

  it('送審面板呼叫提示 helper、不把加班天寫進 overtimeHours', () => {
    assert.match(panelSrc, /PayrollOtAttendanceHint/);
    assert.match(panelSrc, /buildSubmitSideHint|readApprovedOvertimeDays/);
    assert.doesNotMatch(
      panelSrc,
      /overtimeHours\s*=\s*[^\n]*overtimeDays|overtimeDays\s*\*\s*8/
    );
  });

  it('審核頁載入 helper 並顯示出勤加班天／漏填警示', () => {
    assert.match(reviewHtml, /payroll_ot_attendance_hint\.js\?v=/);
    assert.match(reviewHtml, /PayrollOtAttendanceHint/);
    assert.match(reviewHtml, /buildReviewHint|readApprovedOvertimeDays/);
  });
});
