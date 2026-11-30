/**
 * 台灣國定假日 2025–2027（前端設定檔備援）。
 * 後端若有 holidays 陣列，工作天計算可優先用後端日期；畫面名稱仍用本表對照。
 * 週六算上班；週日與本表日期不算工作天。
 */

/** @type {Readonly<Record<string, string>>} */
export const TW_HOLIDAY_NAMES = Object.freeze({
  // —— 2025 ——
  '2025-01-01': '開國紀念日',
  '2025-01-27': '春節彈性放假',
  '2025-01-28': '除夕',
  '2025-01-29': '春節',
  '2025-01-30': '春節',
  '2025-01-31': '春節',
  '2025-02-28': '和平紀念日',
  '2025-04-03': '兒童節補假',
  '2025-04-04': '兒童節／清明',
  '2025-05-01': '勞動節',
  '2025-05-30': '端午節',
  '2025-10-06': '中秋節',
  '2025-10-10': '國慶日',
  // —— 2026 ——
  '2026-01-01': '開國紀念日',
  '2026-02-14': '春節彈性放假',
  '2026-02-16': '除夕',
  '2026-02-17': '春節',
  '2026-02-18': '春節',
  '2026-02-19': '春節',
  '2026-02-20': '春節補假',
  '2026-02-27': '和平紀念日補假',
  '2026-02-28': '和平紀念日',
  '2026-04-03': '兒童節',
  '2026-04-05': '清明',
  '2026-04-06': '清明連假補假',
  '2026-05-01': '勞動節',
  '2026-06-19': '端午節',
  '2026-09-25': '中秋節',
  '2026-10-09': '國慶補假',
  '2026-10-10': '國慶日',
  // —— 2027 ——
  '2027-01-01': '開國紀念日',
  '2027-02-05': '春節彈性放假',
  '2027-02-06': '除夕',
  '2027-02-07': '春節',
  '2027-02-08': '春節',
  '2027-02-09': '春節',
  '2027-02-10': '春節補假',
  '2027-02-28': '和平紀念日',
  '2027-04-04': '兒童節',
  '2027-04-05': '清明',
  '2027-05-01': '勞動節',
  '2027-06-09': '端午節',
  '2027-09-15': '中秋節',
  '2027-10-10': '國慶日',
  '2027-10-11': '國慶補假',
});

/** @type {ReadonlySet<string>} */
export const TW_HOLIDAYS_2025_2027 = new Set(Object.keys(TW_HOLIDAY_NAMES));

/**
 * @param {string} dateStr YYYY-MM-DD
 * @returns {string|null}
 */
export function holidayName(dateStr) {
  if (!dateStr) return null;
  return TW_HOLIDAY_NAMES[dateStr] || null;
}

/**
 * 表頭短名（空間有限）。
 * @param {string} dateStr
 * @returns {string}
 */
export function holidayShortName(dateStr) {
  const full = holidayName(dateStr);
  if (!full) return '';
  if (full.includes('春節')) return '春節';
  if (full.includes('清明')) return '清明';
  if (full.includes('兒童')) return '兒童';
  if (full.includes('國慶')) return '國慶';
  if (full.includes('和平')) return '和平';
  if (full.includes('勞動')) return '勞動';
  if (full.includes('端午')) return '端午';
  if (full.includes('中秋')) return '中秋';
  if (full.includes('除夕')) return '除夕';
  if (full.includes('開國')) return '元旦';
  if (full.length <= 2) return full;
  return full.slice(0, 2);
}

/**
 * @param {Iterable<string>|null|undefined} extra
 * @param {{ preferBackendOnly?: boolean }} [opts]
 *   preferBackendOnly=true 且 extra 有內容時，只用後端清單（不再聯集內建）。
 * @returns {Set<string>}
 */
export function buildHolidaySet(extra, opts = {}) {
  const list = extra ? [...extra].filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) : [];
  if (opts.preferBackendOnly && list.length > 0) {
    return new Set(list);
  }
  const set = new Set(TW_HOLIDAYS_2025_2027);
  for (const d of list) set.add(d);
  return set;
}
