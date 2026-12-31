/**
 * GB-92 內部公務助理 — project-console `lv2_assistant_*`（LIFF token，不信網址參數）
 */
import { CONFIG } from './config.js';

const DEFAULT_TIMEOUT_MS = 90_000;

export function parseLv2AssistantGasResponse(res, text) {
  const trimmed = String(text || '').trim();
  if (!trimmed || trimmed.charAt(0) === '<') {
    return {
      success: false,
      code: 'GAS_HTML_ERROR',
      message: `主控台 API 異常（HTTP ${res && res.status})`,
    };
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return { success: false, code: 'GAS_JSON_ERROR', message: '主控台 API JSON 解析失敗' };
  }
}

/**
 * @param {string} action lv2_assistant_* action
 * @param {Record<string, unknown>} payload
 * @param {{ apiUrl?: string, liffToken?: string, timeoutMs?: number }} [opts]
 */
export async function lv2AssistantCall(action, payload, opts = {}) {
  const apiUrl = opts.apiUrl || CONFIG.GAS_WEB_APP_URL;
  const body = { action, ...(payload || {}) };
  if (opts.liffToken) body.liff_id_token = opts.liffToken;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    return parseLv2AssistantGasResponse(res, text);
  } catch (e) {
    const name = e && e.name;
    if (name === 'AbortError') {
      return { success: false, code: 'TIMEOUT', message: '主控台 API 逾時' };
    }
    return { success: false, code: 'NETWORK', message: (e && e.message) || '網路錯誤' };
  } finally {
    clearTimeout(timer);
  }
}

export function mapLv2GasFailure(res) {
  if (!res || res.success !== false) return null;
  return {
    ok: false,
    code: res.code || 'API_ERROR',
    message: res.message || '請求失敗',
  };
}