/**
 * PAYROLL-MULTI-BONUS：薪資審核多筆獎金 helpers（假資料友善）
 * 開關：URL ?multiBonus=1 才啟用多筆 UI；預設維持單筆。
 */
(function (root) {
  function isEnabled(search) {
    try {
      var raw = search;
      if (raw == null) {
        if (typeof location !== 'undefined' && location && location.search) raw = location.search;
        else raw = '';
      }
      var q = String(raw || '');
      if (q.charAt(0) === '?') q = q.slice(1);
      var params = new URLSearchParams(q);
      return params.get('multiBonus') === '1';
    } catch (e) {
      return false;
    }
  }

  function roundAmt(v) {
    return Math.max(0, Math.round(Number(v) || 0));
  }

  function emptyRow() {
    return { category: '', amount: 0, note: '' };
  }

  /**
   * 讀入列／快照：有 bonus_items 用多筆；否則舊單欄變第一筆。
   * alwaysAtLeastOne：給編輯 UI 至少留一列空白。
   */
  function rowsFromExisting(row, opts) {
    var o = opts || {};
    var src = row || {};
    var items = src.bonus_items || src.bonusItems || null;
    var out = [];
    if (items && items.length) {
      for (var i = 0; i < items.length; i++) {
        var it = items[i] || {};
        out.push({
          category: String(it.category != null ? it.category : (it.bonus_category || '')).trim(),
          amount: roundAmt(it.amount != null ? it.amount : it.bonus_amount),
          note: String(it.note != null ? it.note : (it.bonus_note || '')).trim()
        });
      }
    } else {
      var amt = roundAmt(src.bonus_amount != null ? src.bonus_amount : src.bonusAmount);
      var cat = String(
        src.bonus_category != null ? src.bonus_category : (src.bonusCategory || '')
      ).trim();
      var note = String(
        src.bonus_note != null ? src.bonus_note : (src.bonusNote || '')
      ).trim();
      if (amt > 0 || cat || note) {
        out.push({ category: cat, amount: amt, note: note });
      }
    }
    if (o.alwaysAtLeastOne && !out.length) out.push(emptyRow());
    return out;
  }

  function sumAmounts(rows) {
    var sum = 0;
    (rows || []).forEach(function (r) {
      sum += roundAmt(r && r.amount);
    });
    return sum;
  }

  function composeNote(rows, labelOf) {
    var parts = [];
    (rows || []).forEach(function (r) {
      var amt = roundAmt(r && r.amount);
      if (amt <= 0) return;
      var cat = String(r.category || '').trim();
      var label = '';
      if (typeof labelOf === 'function') label = labelOf(cat) || cat;
      else label = cat;
      var bit = (label || '獎金') + ' ' + amt;
      var n = String(r.note || '').trim();
      if (n) bit += '（' + n + '）';
      parts.push(bit);
    });
    return parts.join('；');
  }

  /**
   * 組核准 payload。
   * 0 筆：金額 0。
   * 1 筆：只送單欄（與現行完全一致，不帶 bonus_items）。
   * ≥2 筆：送 bonus_items＋加總金額；bonus_note 為明細彙總（可覆寫）。
   */
  function buildApproveFields(rows, opts) {
    var o = opts || {};
    var cleaned = [];
    (rows || []).forEach(function (r) {
      var amt = roundAmt(r && r.amount);
      if (amt <= 0) return;
      cleaned.push({
        category: String(r.category || '').trim(),
        amount: amt,
        note: String(r.note || '').trim()
      });
    });
    if (!cleaned.length) {
      return {
        bonus_amount: 0,
        bonus_category: '',
        bonus_note: String(o.bonusNote || '').trim(),
        bonus_items: null
      };
    }
    if (cleaned.length === 1) {
      return {
        bonus_amount: cleaned[0].amount,
        bonus_category: cleaned[0].category,
        bonus_note: cleaned[0].note,
        bonus_items: null
      };
    }
    var note = String(o.bonusNote != null ? o.bonusNote : '').trim();
    if (!note) note = composeNote(cleaned, o.labelOf);
    return {
      bonus_amount: sumAmounts(cleaned),
      bonus_category: '',
      bonus_note: note,
      bonus_items: cleaned
    };
  }

  /** 有金額卻缺類別 → 錯誤訊息；通過回 '' */
  function validateRows(rows) {
    var list = rows || [];
    for (var i = 0; i < list.length; i++) {
      var amt = roundAmt(list[i] && list[i].amount);
      if (amt > 0 && !String(list[i].category || '').trim()) {
        return '有填獎金金額時請選擇獎金類別';
      }
    }
    return '';
  }

  /**
   * 實發試算：est + 減項回沖 + 獎金加總 − 其他扣款 − 獎金所得稅 − 補充保費
   */
  function calcFinalAmount(input) {
    var est = Math.round(Number(input && input.estimatedNet) || 0);
    var delta = Math.round(Number(input && input.deductionDelta) || 0);
    var bonus = roundAmt(input && input.bonusSum);
    var otherDed = roundAmt(input && input.otherDeduction);
    var bonusTax = roundAmt(input && input.bonusTax);
    var nhi = roundAmt(input && input.nhi);
    return Math.max(0, est + delta + bonus - otherDed - bonusTax - nhi);
  }

  root.PayrollMultiBonus = {
    isEnabled: isEnabled,
    emptyRow: emptyRow,
    rowsFromExisting: rowsFromExisting,
    sumAmounts: sumAmounts,
    composeNote: composeNote,
    buildApproveFields: buildApproveFields,
    validateRows: validateRows,
    calcFinalAmount: calcFinalAmount
  };
})(typeof window !== 'undefined' ? window : globalThis);
