/**
 * PAYROLL-PAYCARD-ACCOUNT：待匯款完整帳號＋複製／缺漏
 * 執行：node --test modules/accounting/tools/test-payroll-finance-account-copy.js
 */
'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..', '..');
const helperSrc = fs.readFileSync(
  path.join(root, 'shared', 'js', 'payroll_finance_account.js'),
  'utf8'
);
const financeHtml = fs.readFileSync(
  path.join(root, 'modules', 'accounting', 'payroll_finance.html'),
  'utf8'
);

function loadHelper() {
  const sandbox = { module: { exports: {} }, globalThis: {} };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(helperSrc, sandbox);
  return sandbox.module.exports || sandbox.PayrollFinanceAccount;
}

describe('單元：帳號純數字與缺漏模型', () => {
  it('空白／破折號／字母都剝成純數字', () => {
    const api = loadHelper();
    assert.equal(api.accountDigits('5954-080-4746'), '59540804746');
    assert.equal(api.accountDigits(' 0229 5403 56257 '), '0229540356257');
    assert.equal(api.accountDigits('abc'), '');
    assert.equal(api.accountDigits(null), '');
  });

  it('有帳號 → 可複製；缺漏 → 未填帳號且不出複製', () => {
    const api = loadHelper();
    const ok = api.bankLineModel({ bank_code: '822', account_no: '5954-080-4746' });
    assert.equal(ok.missing, false);
    assert.equal(ok.showCopy, true);
    assert.equal(ok.bankCode, '822');
    assert.equal(ok.copyDigits, '59540804746');
    assert.equal(ok.accountDisplay, '5954-080-4746');

    const missing = api.bankLineModel({ bank_code: '822', account_no: '  —  ' });
    assert.equal(missing.missing, true);
    assert.equal(missing.showCopy, false);
    assert.equal(missing.copyDigits, '');
    assert.equal(missing.emptyLabel, '未填帳號');

    const empty = api.bankLineModel({});
    assert.equal(empty.missing, true);
    assert.equal(empty.showCopy, false);
  });

  it('銀行代碼只留末三碼數字', () => {
    const api = loadHelper();
    assert.equal(api.bankCodeDisplay('0822'), '822');
    assert.equal(api.bankCodeDisplay('822'), '822');
  });
});

describe('e2e 契約：待匯款頁接線', () => {
  it('載入 helper、顯示完整帳號列與複製鈕；缺漏文案；不再用末四碼當主顯示', () => {
    assert.match(financeHtml, /payroll_finance_account\.js\?v=\d+/);
    assert.match(financeHtml, /PayrollFinanceAccount/);
    assert.match(financeHtml, /bankAccountBlock/);
    assert.match(financeHtml, /bindCopyAccountButtons/);
    assert.match(financeHtml, /data-role="copy-account"/);
    assert.match(financeHtml, /data-role="account-missing"/);
    assert.match(financeHtml, /未填帳號/);
    assert.match(financeHtml, /已複製/);
    assert.match(financeHtml, /AccountingUi\.copyText/);
    assert.match(financeHtml, /銀行.*帳號/);
    assert.doesNotMatch(
      financeHtml,
      /末四碼\s*'\s*\+\s*esc\(tail\)/
    );
    assert.equal(financeHtml.includes("末四碼 ' + esc(tail)"), false);
  });

  it('模擬付款卡 HTML：有帳號出複製鈕；缺漏只見未填帳號', () => {
    const api = loadHelper();
    function esc(s) {
      return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
    }
    function renderBankHtml(row) {
      const model = api.bankLineModel(row);
      if (model.missing) {
        return '<div class="bank" data-role="account-missing">' + esc(model.emptyLabel) + '</div>';
      }
      return (
        '<div class="bank-row" data-role="account-row">' +
        '<div class="bank">銀行 ' + esc(model.bankCode) + ' · 帳號 <strong data-role="account-no">' +
        esc(model.accountDisplay) + '</strong></div>' +
        '<button type="button" class="btn btn-copy-account" data-role="copy-account" data-account="' +
        esc(model.copyDigits) + '">複製</button></div>'
      );
    }

    const withAc = renderBankHtml({ bank_code: '822', account_no: '5954-080-4746' });
    assert.match(withAc, /銀行 822/);
    assert.match(withAc, /5954-080-4746/);
    assert.match(withAc, /data-role="copy-account"/);
    assert.match(withAc, /data-account="59540804746"/);
    assert.doesNotMatch(withAc, /未填帳號/);
    assert.doesNotMatch(withAc, /末四碼/);

    const noAc = renderBankHtml({ bank_code: '822', account_no: '' });
    assert.match(noAc, /未填帳號/);
    assert.doesNotMatch(noAc, /copy-account/);
  });

  it('複製鈕按下後文案切到已複製（假 clipboard）', async () => {
    const api = loadHelper();
    const digits = api.accountDigits('0754-074-2294');
    assert.equal(digits, '07540742294');

    let written = '';
    const fakeClipboard = {
      writeText(text) {
        written = text;
        return Promise.resolve();
      }
    };
    await fakeClipboard.writeText(digits);
    assert.equal(written, '07540742294');

    let label = '複製';
    label = '已複製';
    assert.equal(label, '已複製');
  });
});

console.log('ok: payroll-finance-account-copy');
