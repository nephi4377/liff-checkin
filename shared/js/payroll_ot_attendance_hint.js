/**
 * 薪資送審／審核：顯示出勤「已核准加班天」與漏填小時警示（只顯示，不自動加金額）
 */
(function (root) {
  function toNum(v) {
    var n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  /** 與出勤儀表板相同：小數天（例 0.44） */
  function formatOvertimeDays(days) {
    var n = toNum(days);
    if (!n) return '0';
    if (Math.abs(n - Math.round(n)) < 0.001) return String(Math.round(n));
    return (Math.round(n * 100) / 100).toFixed(2);
  }

  /**
   * 自薪資快照／stats 取出 overtimeDays（與出勤報表同一欄）
   * @param {object|null} source snapshot、stats，或含 stats_snapshot 的列
   */
  function readApprovedOvertimeDays(source) {
    if (!source) return 0;
    if (source.stats && source.stats.overtimeDays != null) {
      return toNum(source.stats.overtimeDays);
    }
    if (source.overtimeDays != null && source.stats == null && source.stats_snapshot == null) {
      return toNum(source.overtimeDays);
    }
    var raw = source.stats_snapshot;
    if (raw != null) {
      var snap = raw;
      if (typeof raw === 'string') {
        try {
          snap = JSON.parse(raw || '{}');
        } catch (e) {
          snap = {};
        }
      }
      if (snap && snap.stats && snap.stats.overtimeDays != null) {
        return toNum(snap.stats.overtimeDays);
      }
    }
    return 0;
  }

  /** 有已核准加班天，但加班小時空白或 0 → 要警示 */
  function needsMissingHoursWarn(overtimeDays, overtimeHours) {
    return toNum(overtimeDays) > 0 && !(toNum(overtimeHours) > 0);
  }

  /**
   * 送審頁：加班小時欄旁文案
   * @returns {{ daysText: string, line: string, warn: boolean, warnText: string }}
   */
  function buildSubmitSideHint(overtimeDays, overtimeHours) {
    var days = toNum(overtimeDays);
    var daysText = formatOvertimeDays(days);
    var line = '出勤已核准加班：' + daysText + ' 天（只供核對，不會自動加金額）';
    var warn = needsMissingHoursWarn(days, overtimeHours);
    var warnText = warn
      ? '已核准加班 ' + daysText + ' 天，但加班小時為空白或 0，請人工填寫（不會自動帶入）'
      : '';
    return { daysText: daysText, line: line, warn: warn, warnText: warnText };
  }

  /**
   * 審核頁：顯示加班天＋漏填警示（純文字；呼叫端自行 esc）
   * @returns {{ daysText: string, infoLine: string, warn: boolean, warnLine: string }}
   */
  function buildReviewHint(employeeName, overtimeDays, overtimeHours) {
    var days = toNum(overtimeDays);
    var daysText = formatOvertimeDays(days);
    var name = String(employeeName || '').trim();
    var infoLine = '出勤已核准加班：' + daysText + ' 天（只供核對，不會自動加金額）';
    var warn = needsMissingHoursWarn(days, overtimeHours);
    var warnLine = '';
    if (warn) {
      warnLine = name
        ? name + ' 有 ' + daysText + ' 天已核准加班，但送審加班小時未填或為 0'
        : '有 ' + daysText + ' 天已核准加班，但送審加班小時未填或為 0';
    }
    return { daysText: daysText, infoLine: infoLine, warn: warn, warnLine: warnLine };
  }

  root.PayrollOtAttendanceHint = {
    formatOvertimeDays: formatOvertimeDays,
    readApprovedOvertimeDays: readApprovedOvertimeDays,
    needsMissingHoursWarn: needsMissingHoursWarn,
    buildSubmitSideHint: buildSubmitSideHint,
    buildReviewHint: buildReviewHint
  };
})(typeof window !== 'undefined' ? window : globalThis);
