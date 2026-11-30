/**
 * 甘特存檔防呆：讀取失敗／空內容／與載入基準不一致時擋下，避免誤蓋舊排程。
 * 純函式，可單元測試。後端尚無正式版本鎖時，前端先用指紋擋明顯風險。
 */

/**
 * 穩定指紋：只取會影響工期／身分的欄位，順序無關。
 * @param {object[]|null|undefined} schedule
 * @returns {string}
 */
export function fingerprintSchedule(schedule) {
  const rows = Array.isArray(schedule) ? schedule : [];
  const lines = rows
    .map((r) =>
      [
        String(r['案號'] ?? r.projectId ?? ''),
        String(r['工種'] ?? r.trade ?? ''),
        String(r['任務項目'] ?? r.name ?? ''),
        String(r['預計開始日'] ?? r.plannedStart ?? ''),
        String(r['預計完成日'] ?? r.plannedEnd ?? ''),
        String(r['狀態'] ?? r.status ?? ''),
      ].join('\t')
    )
    .sort();
  return `${rows.length}|${lines.join('\n')}`;
}

/**
 * @param {{
 *   loadFailed?: boolean,
 *   baselineCount?: number,
 *   baselineFingerprint?: string,
 *   currentServerFingerprint?: string,
 *   outgoing?: object[]|null,
 * }} input
 * @returns {{ ok: true } | { ok: false, message: string, code: string }}
 */
export function guardSavePayload(input = {}) {
  if (input.loadFailed) {
    return {
      ok: false,
      code: 'load-failed',
      message: '讀取失敗時不能存檔，以免蓋掉舊資料',
    };
  }

  const outgoing = Array.isArray(input.outgoing) ? input.outgoing : [];
  const baselineCount = Number(input.baselineCount) || 0;

  if (baselineCount > 0 && outgoing.length === 0) {
    return {
      ok: false,
      code: 'empty-overwrite',
      message: '存檔內容是空的，已擋下以免蓋掉舊排程',
    };
  }

  const baseline = input.baselineFingerprint || '';
  const current = input.currentServerFingerprint || '';
  if (baseline && current && baseline !== current) {
    return {
      ok: false,
      code: 'stale-baseline',
      message: '資料可能已被其他人改過，請重新整理後再存',
    };
  }

  return { ok: true };
}
