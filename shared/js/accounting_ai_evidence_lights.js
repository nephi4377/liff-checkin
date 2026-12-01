/**
 * 請款審核：同廠商近五筆排序＋手填 vs 圖／報價紅黃灰降噪（只改顯示分級）。
 * 紅＝真的可能付錯錢；黃＝小差異／需人眼核；灰＝系統讀不到資料（無法比對）。
 */
var AccountingAiEvidenceLights = (function () {
  /** 金額差額超過此絕對值（元）視為紅；與百分比取較大者 */
  var AMOUNT_DIFF_ABS_RED = 1000;
  /** 金額差額超過此比例視為紅（相對較大金額） */
  var AMOUNT_DIFF_PCT_RED = 0.03;

  var SEV_RANK = { red: 0, yellow: 1, green: 2, gray: 3 };

  function amountDiffThreshold(refAmt) {
    var base = Math.abs(parseInt(refAmt, 10) || 0);
    return Math.max(AMOUNT_DIFF_ABS_RED, Math.round(base * AMOUNT_DIFF_PCT_RED));
  }

  function amountDiffSeverity(handAmt, refAmt) {
    var a = Math.abs(parseInt(handAmt, 10) || 0);
    var b = Math.abs(parseInt(refAmt, 10) || 0);
    var diff = Math.abs(a - b);
    if (diff === 0) return 'green';
    var thr = amountDiffThreshold(Math.max(a, b));
    return diff > thr ? 'red' : 'yellow';
  }

  function parseMoney(s) {
    var m = String(s == null ? '' : s).replace(/[,，\s]/g, '').match(/-?\d+/);
    return m ? parseInt(m[0], 10) : NaN;
  }

  function rowBlob(r) {
    if (!r) return '';
    return [
      r.field, r.assistant, r.evidence, r.note, r.evidence_kind, r.detail, r.summary
    ].map(function (x) { return String(x == null ? '' : x); }).join('\n');
  }

  function isUnavailableCompareRow(r) {
    var blob = rowBlob(r);
    if (/缺本機報價快取/.test(blob)) return true;
    if (/quotes?\s*found\s*=?\s*false/i.test(blob)) return true;
    if (/OCR\s*未辨識案號|未辨識案號/.test(blob)) return true;
    if (/無法對客戶報價/.test(blob) && /缺本機|found\s*=?\s*false/i.test(blob)) return true;
    if (/missing_quote/i.test(blob) && /報價|quote/i.test(blob)) return true;
    return false;
  }

  function isProjectMissingRow(r) {
    var blob = rowBlob(r);
    return /手填案號在系統裡不存在|案號在系統裡不存在|系統無此案|找不到這個案號|案號不存在/.test(blob);
  }

  function isDuplicateSuspectRow(r) {
    if (!r) return false;
    if (String(r.evidence_kind || '') === 'history' &&
        /同金額且同分攤|重複請款/.test(String(r.note || '') + String(r.field || ''))) {
      return true;
    }
    return /請確認是否重複請款/.test(String(r.note || ''));
  }

  function isAmountField(r) {
    var f = String((r && r.field) || '');
    return /^金額/.test(f) || /amount_mismatch/i.test(String((r && r.note) || '') + String((r && r.detail) || ''));
  }

  function isItemField(r) {
    return /^品項/.test(String((r && r.field) || ''));
  }

  function remitSortKey(it) {
    return String(
      (it && (it.paid_at || it.updated_at || it.txn_date || it.request_date || it.doc_date)) || ''
    );
  }

  /**
   * 已匯款列依匯款／更新時間新→舊，再取近 N 筆。
   */
  function pickRecentPaidRemits(items, limit) {
    var paid = (items || []).filter(function (it) {
      return String(it.stage || '') === '已匯款' ||
        String(it.payment_status || '') === '已匯款';
    });
    paid.sort(function (a, b) {
      return remitSortKey(b).localeCompare(remitSortKey(a));
    });
    return paid.slice(0, limit || 5);
  }

  function cloneRow(r) {
    return {
      id: r.id,
      severity: String(r.severity || ''),
      field: String(r.field || ''),
      assistant: String(r.assistant == null ? '' : r.assistant),
      evidence: String(r.evidence == null ? '' : r.evidence),
      evidence_kind: String(r.evidence_kind || ''),
      note: String(r.note || '')
    };
  }

  function reclassifyRow(r) {
    var out = cloneRow(r);
    var sev = String(out.severity || '').toLowerCase();
    if (sev !== 'red' && sev !== 'yellow' && sev !== 'green' && sev !== 'gray') {
      sev = '';
    }
    out.severity = sev;

    if (isUnavailableCompareRow(out)) {
      out.severity = 'gray';
      return out;
    }
    if (isDuplicateSuspectRow(out) || isProjectMissingRow(out)) {
      out.severity = 'red';
      return out;
    }
    if (isAmountField(out)) {
      var hand = parseMoney(out.assistant);
      var ref = parseMoney(out.evidence);
      if (isFinite(hand) && isFinite(ref) && (hand > 0 || ref > 0)) {
        out.severity = amountDiffSeverity(hand, ref);
        if (out.severity === 'green') {
          out.note = out.note || '與請款圖一致';
        } else if (out.severity === 'yellow') {
          out.note = out.note || '手填金額與請款圖不同';
        } else if (out.severity === 'red') {
          out.note = out.note || '金額差異偏大，請確認是否付錯';
        }
      } else if (out.severity === 'red') {
        // 圖上無可讀金額等：不當成付錯紅燈
        out.severity = 'yellow';
      }
      return out;
    }
    if (isItemField(out) && out.severity === 'red') {
      out.severity = 'yellow';
      return out;
    }
    // 同金額／同分攤歷史：僅「同金額且同分攤」維持紅；其餘歷史維持黃
    if (String(out.evidence_kind || '') === 'history') {
      if (/同金額且同分攤|重複請款/.test(out.note + out.field)) out.severity = 'red';
      else if (out.severity === 'red') out.severity = 'yellow';
    }
    return out;
  }

  function dedupeKey(r) {
    var f = String(r.field || '');
    if (/^金額/.test(f)) return 'amount';
    if (/^品項/.test(f)) return 'item';
    if (/^附件/.test(f)) return 'attachment';
    if (/同金額／同分攤|重複請款/.test(f + String(r.note || ''))) return 'dup_both';
    if (/同金額疑慮/.test(f)) return 'dup_amount';
    if (/同分攤疑慮/.test(f)) return 'dup_split';
    if (r.severity === 'gray') return 'gray_unavailable';
    return String(r.evidence_kind || '') + '|' + f;
  }

  function severityRank(sev) {
    return Object.prototype.hasOwnProperty.call(SEV_RANK, sev) ? SEV_RANK[sev] : 9;
  }

  /**
   * 重分級、合併灰燈、同問題去重、紅→黃→綠→灰排序。
   */
  function normalizeEvidenceRows(rows) {
    var list = (rows || []).map(reclassifyRow);
    var grayBits = [];
    var kept = [];
    list.forEach(function (r) {
      if (r.severity === 'gray') {
        var tip = String(r.evidence || r.note || r.field || '').trim();
        if (tip && grayBits.indexOf(tip) < 0) grayBits.push(tip);
        return;
      }
      kept.push(r);
    });
    if (grayBits.length) {
      kept.push({
        id: 'GRAY',
        severity: 'gray',
        field: '無法比對',
        assistant: '—',
        evidence: grayBits.slice(0, 4).join('；') + (grayBits.length > 4 ? '…' : ''),
        evidence_kind: 'info',
        note: '系統讀不到資料，不是請款有錯'
      });
    }

    var best = {};
    var order = [];
    kept.forEach(function (r) {
      var key = dedupeKey(r);
      if (!Object.prototype.hasOwnProperty.call(best, key)) {
        best[key] = r;
        order.push(key);
        return;
      }
      var prev = best[key];
      if (severityRank(r.severity) < severityRank(prev.severity)) {
        best[key] = r;
      }
    });
    var out = order.map(function (k) { return best[k]; });
    out.sort(function (a, b) {
      var d = severityRank(a.severity) - severityRank(b.severity);
      if (d !== 0) return d;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });
    return out;
  }

  function countRed(rows) {
    return normalizeEvidenceRows(rows).filter(function (r) {
      return r.severity === 'red';
    }).length;
  }

  /**
   * 以降噪後列決定顯示色燈。有列時不以「後端偏紅」fallback，
   * 避免灰燈-only 仍當紅（橫幅綠、核准卻問偏紅）。
   */
  function displayColor(rows, fallback) {
    var list = normalizeEvidenceRows(rows || []);
    if (!list.length) return fallback || '';
    if (list.some(function (r) { return r.severity === 'red'; })) return 'red';
    if (list.some(function (r) { return r.severity === 'yellow'; })) return 'yellow';
    if (list.some(function (r) { return r.severity === 'green'; })) return 'green';
    // 僅灰／資訊列：系統讀不到≠高風險
    return 'green';
  }

  /** 後端偏紅但降噪後非紅時，換成人話標籤（與色燈一致） */
  function bannerLabelAfterNormalize(opts) {
    opts = opts || {};
    var origColor = String(opts.origColor || '');
    var color = String(opts.color || '');
    var label = String(opts.label || '');
    var rows = opts.rows || [];
    if (origColor !== 'red' || color === 'red') return label;
    var hasYellow = rows.some(function (r) { return r && r.severity === 'yellow'; });
    var hasGray = rows.some(function (r) { return r && r.severity === 'gray'; });
    if (color === 'yellow' || hasYellow) {
      return '有小差異可對照；無高風險紅列，可直接審';
    }
    if (hasGray) return '部分資料無法比對（灰列）；無高風險紅列，可直接審';
    return '對照無高風險差異，可直接審';
  }

  return {
    AMOUNT_DIFF_ABS_RED: AMOUNT_DIFF_ABS_RED,
    AMOUNT_DIFF_PCT_RED: AMOUNT_DIFF_PCT_RED,
    amountDiffThreshold: amountDiffThreshold,
    amountDiffSeverity: amountDiffSeverity,
    parseMoney: parseMoney,
    remitSortKey: remitSortKey,
    pickRecentPaidRemits: pickRecentPaidRemits,
    normalizeEvidenceRows: normalizeEvidenceRows,
    countRed: countRed,
    displayColor: displayColor,
    bannerLabelAfterNormalize: bannerLabelAfterNormalize
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = AccountingAiEvidenceLights;
}
