/** 日期檢查，規則與後端 EsignForm.js 的 efIsRealIsoDate_／efIsRealRocDate_ 相同。 */

function isRealDate(y, m, d) {
  if (!(m >= 1 && m <= 12 && d >= 1)) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}

export function isRealIsoDate(v) {
  const m = typeof v === 'string' && v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return !!m && Number(m[1]) >= 1900 && isRealDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** 委任書的民國年／月／日是三個文字欄；接受全形數字。 */
export function isRealRocDate(year, month, day) {
  const [y, m, d] = [year, month, day].map((v) => {
    const s = String(v ?? '')
      .trim()
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
    return /^\d{1,3}$/.test(s) ? Number(s) : NaN;
  });
  return y >= 1 && isRealDate(y + 1911, m, d);
}
