/**
 * 通用線上簽署表格 API（GB-95，對齊 Backend_GAS EsignForm.js）
 */
import { CONFIG } from '/shared/js/config.js';

function gasUrl() {
  return String(CONFIG.GAS_WEB_APP_URL || '').trim();
}

async function postAction(action, body) {
  const url = gasUrl();
  if (!url) throw new Error('尚未設定後端網址');
  const payload = Object.assign({ action }, body || {});
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
    redirect: 'follow',
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error('後端回應格式異常');
  }
  return data;
}

export const EsignFormApi = {
  templates(authBody) {
    return postAction('esign_form_templates', authBody);
  },
  createLink(authBody) {
    return postAction('esign_form_create_link', authBody);
  },
  list(authBody) {
    return postAction('esign_form_list', authBody);
  },
  get(body) {
    return postAction('esign_form_get', body);
  },
  submit(body) {
    return postAction('esign_form_submit', body);
  },
};