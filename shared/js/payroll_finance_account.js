/**
 * 薪資待匯款付款卡：銀行帳號顯示／複製（純邏輯，供頁面與單元測試共用）
 */
(function (root) {
  'use strict';

  function accountDigits(accountNo) {
    return String(accountNo == null ? '' : accountNo).replace(/\D/g, '');
  }

  function bankCodeDisplay(bankCode) {
    return String(bankCode == null ? '' : bankCode).replace(/\D/g, '').slice(-3);
  }

  /**
   * @param {{ bank_code?: string, account_no?: string }} row
   * @returns {{
   *   missing: boolean,
   *   bankCode: string,
   *   accountDisplay: string,
   *   copyDigits: string,
   *   showCopy: boolean,
   *   emptyLabel: string
   * }}
   */
  function bankLineModel(row) {
    row = row || {};
    var digits = accountDigits(row.account_no);
    var code = bankCodeDisplay(row.bank_code);
    if (!digits) {
      return {
        missing: true,
        bankCode: code,
        accountDisplay: '',
        copyDigits: '',
        showCopy: false,
        emptyLabel: '未填帳號'
      };
    }
    var raw = String(row.account_no || '').trim();
    return {
      missing: false,
      bankCode: code,
      accountDisplay: raw || digits,
      copyDigits: digits,
      showCopy: true,
      emptyLabel: ''
    };
  }

  var api = {
    accountDigits: accountDigits,
    bankCodeDisplay: bankCodeDisplay,
    bankLineModel: bankLineModel
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.PayrollFinanceAccount = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
