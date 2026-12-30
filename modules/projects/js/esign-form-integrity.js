/** 已簽表單能不能列印：依後端核對結果分級。認不得的狀態一律當成未能驗證，不給列印。 */

const CONTACT = '請聯絡添心同仁';

/**
 * @returns {{level:'ok'|'ack'|'block', message:string}}
 * ok＝可直接列印；ack＝客人確認「未經驗證」後才能列印，且印出來有標示；block＝不能列印
 */
export function signedGate(form) {
  const status = form.integrity_status;
  if (form.signature_status === 'mismatch') {
    return { level: 'block', message: '簽名檔和簽署時不同，不能列印，' + CONTACT };
  }
  if (status === 'mismatch') {
    return { level: 'block', message: '這份內容和簽署時的紀錄不符，不能列印，' + CONTACT };
  }
  const noSignature = form.signature_status !== 'ok' || !form.signature_data_url;
  if (status === 'verified' && !noSignature) return { level: 'ok', message: '' };
  if (status === 'verified' || status === 'unavailable') {
    return { level: 'block', message: '暫時讀不到原簽名，無法核對，請重新整理；仍不行' + CONTACT };
  }
  if (status === 'unverified') {
    const base = '未能驗證原始內容：這是較早簽署的紀錄，當時沒有保存核對用的摘要。';
    if (noSignature) return { level: 'block', message: base + '目前也讀不到原簽名，' + CONTACT + '人工覆核' };
    return { level: 'ack', message: base + '如需確認，' + CONTACT + '人工覆核' };
  }
  if (status === 'no_snapshot') {
    return {
      level: 'block',
      message: '未能驗證原始內容：這份紀錄沒有保存簽署當時的條文，畫面上的條文是依範本還原的，不能列印，' + CONTACT + '人工覆核',
    };
  }
  return { level: 'block', message: '未能驗證原始內容，不能列印，' + CONTACT + '人工覆核' };
}

export const UNVERIFIED_PRINT_MARK = '未能驗證原始內容，僅供參考';

/** 在列印內容加上核對結果。digest 只接受 64 位十六進位。 */
export function withPrintMark(html, level, digest) {
  if (level === 'ok') {
    const d = /^[0-9a-f]{64}$/.test(String(digest || '')) ? digest : '';
    return html + (d ? '<p class="print-digest">完整性摘要（SHA-256）：' + d + '</p>' : '');
  }
  const mark = '<p class="print-mark">' + UNVERIFIED_PRINT_MARK + '</p>';
  return '<div class="print-watermark">' + UNVERIFIED_PRINT_MARK + '</div>' + mark + html + mark;
}
