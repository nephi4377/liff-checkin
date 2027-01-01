/**
 * GB-90：僅本機 E2E（127.0.0.1 / localhost + ?gb90E2E=1）啟用 mock，禁止打正式 GAS。
 * 正式 Firebase／GAS 網路寫入由 Playwright `attachGb90ProductionWriteGuard` 一致封鎖（含 happy）。
 */

/** @returns {boolean} */
export function isReportV3Gb90E2EHost() {
  try {
    const h = window.location.hostname;
    return h === '127.0.0.1' || h === 'localhost';
  } catch {
    return false;
  }
}

/** @returns {string | null} */
export function getReportV3Gb90E2EScenario() {
  if (!isReportV3Gb90E2EHost()) return null;
  try {
    if (new URLSearchParams(window.location.search).get('gb90E2E') !== '1') return null;
    return new URLSearchParams(window.location.search).get('gb90Scenario') || 'happy';
  } catch {
    return null;
  }
}

/**
 * 合併進 window.__REPORT_V3_CONFIG__（在 inline script 尾端呼叫）
 */
export function applyReportV3Gb90E2EConfigPatch() {
  const scenario = getReportV3Gb90E2EScenario();
  if (!scenario) return false;
  const cfg = window.__REPORT_V3_CONFIG__;
  if (!cfg) return false;
  cfg.ENABLE_LOCAL_TEST_BYPASS = true;
  cfg.GB90_E2E = true;
  cfg.GB90_E2E_SCENARIO = scenario;
  cfg.GAS_WEB_APP_URL = `${window.location.origin}/gb90-mock/gas`;
  return true;
}