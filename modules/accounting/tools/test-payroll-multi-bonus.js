/**
 * PAYROLL-MULTI-BONUS：多筆獎金 helpers／審核頁契約（假資料）
 * 執行：node --test modules/accounting/tools/test-payroll-multi-bonus.js
 */
'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..', '..');
const helperSrc = fs.readFileSync(
  path.join(root, 'shared', 'js', 'payroll_multi_bonus.js'),
  'utf8'
);
const reviewHtml = fs.readFileSync(
  path.join(root, 'modules', 'accounting', 'payroll_review.html'),
  'utf8'
);

function loadHelper() {
  const sandbox = { URLSearchParams, location: { search: '' } };
  vm.runInNewContext(helperSrc, sandbox);
  return sandbox.PayrollMultiBonus;
}

describe('multiBonus 開關', () => {
  it('?multiBonus=1 才啟用；預設關閉', () => {
    const api = loadHelper();
    assert.equal(api.isEnabled(''), false);
    assert.equal(api.isEnabled('foo=1'), false);
    assert.equal(api.isEnabled('multiBonus=1'), true);
    assert.equal(api.isEnabled('?multiBonus=1&x=2'), true);
    assert.equal(api.isEnabled('multiBonus=0'), false);
  });
});

describe('舊單欄讀入／加總／核准 payload', () => {
  it('舊單一獎金欄變第一筆', () => {
    const api = loadHelper();
    const rows = api.rowsFromExisting({
      bonus_amount: 100,
      bonus_category: 'video',
      bonus_note: '假短片'
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].category, 'video');
    assert.equal(rows[0].amount, 100);
    assert.equal(rows[0].note, '假短片');
  });

  it('bonus_items 優先於單欄', () => {
    const api = loadHelper();
    const rows = api.rowsFromExisting({
      bonus_amount: 999,
      bonus_category: 'other',
      bonus_items: [
        { category: 'license', amount: 30, note: 'a' },
        { category: 'close', amount: 70, note: 'b' }
      ]
    });
    assert.equal(rows.length, 2);
    assert.equal(api.sumAmounts(rows), 100);
  });

  it('0／1／3 筆實發試算；1 筆 payload 與現行一致', () => {
    const api = loadHelper();
    assert.equal(api.calcFinalAmount({
      estimatedNet: 1000,
      deductionDelta: 0,
      bonusSum: 0,
      otherDeduction: 0,
      bonusTax: 0,
      nhi: 0
    }), 1000);

    const one = api.buildApproveFields([{ category: 'video', amount: 100, note: '假' }]);
    assert.equal(one.bonus_amount, 100);
    assert.equal(one.bonus_category, 'video');
    assert.equal(one.bonus_note, '假');
    assert.equal(one.bonus_items, null);

    assert.equal(api.calcFinalAmount({
      estimatedNet: 1000,
      deductionDelta: 50,
      bonusSum: 100,
      otherDeduction: 20,
      bonusTax: 5,
      nhi: 2
    }), 1123);

    const three = api.buildApproveFields([
      { category: 'license', amount: 30, note: '證' },
      { category: 'close', amount: 40, note: '' },
      { category: 'performance', amount: 30, note: '業' }
    ], { labelOf: (c) => ({ license: '證照加給', close: '結案', performance: '業績' }[c] || c) });
    assert.equal(three.bonus_amount, 100);
    assert.equal(three.bonus_items.length, 3);
    assert.match(three.bonus_note, /證照加給 30/);
    assert.equal(api.validateRows([
      { category: '', amount: 10, note: '' }
    ]), '有填獎金金額時請選擇獎金類別');
    assert.equal(api.validateRows([
      { category: 'video', amount: 10, note: '' }
    ]), '');
  });
});

describe('審核頁契約', () => {
  it('引入 payroll_multi_bonus 並以 MULTI_BONUS 開關多筆 UI', () => {
    assert.match(reviewHtml, /payroll_multi_bonus\.js/);
    assert.match(reviewHtml, /MULTI_BONUS/);
    assert.match(reviewHtml, /data-add-bonus/);
    assert.match(reviewHtml, /＋新增一筆獎金/);
    assert.match(reviewHtml, /bonus_items/);
    assert.match(reviewHtml, /multiBonus=1/);
  });

  it('掛卡後會 renumber＋recalcFinalAmount（讀回獎金立刻反映實發）', () => {
    assert.match(
      reviewHtml,
      /renumberBonusRows\(prId\);\s*\n\s*recalcFinalAmount\(prId\);/
    );
  });
});
