/**
 * 複製到 WP 內嵌腳本或本機預覽 index.html。
 * 勿將 secret key 放在前端；Turnstile 僅需 site key。
 */
window.TANXIN_CONSULT_CONFIG = {
  apiBaseUrl: 'https://tanxin-consult-intake.YOUR_SUBDOMAIN.workers.dev',
  turnstileSiteKey: '0x4AAAAAAAxxxxxxxxxxxxxxxx',
  lineUrl: 'https://lin.ee/2HMnY5u',
};