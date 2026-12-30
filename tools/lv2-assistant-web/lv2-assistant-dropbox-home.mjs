/**
 * 公司 Dropbox「首頁路徑」連結（無 rlkey／憑證；靠員工本人 Dropbox 登入權限）
 */

export const DROPBOX_HOME_ACCESS_NOTE_ZH =
  '需以公司授權 Dropbox 帳號開啟，若無權限請洽管理員確認案件／暫存區權限。';

const STAGING_PATH_MARKERS = ['/Lv2公務暫存/', '/_work_staging/', '/工作暫存/'];

/**
 * @param {string} path
 * @returns {string}
 */
export function normalizeCompanyDropboxPath(path) {
  const raw = String(path || '').trim();
  if (!raw || /:\/\/|rlkey|access_token|oauth_token/i.test(raw)) return '';
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`;
  const inStaging = STAGING_PATH_MARKERS.some((m) => withSlash.includes(m));
  const inCompany = withSlash.startsWith('/添心設計/') || withSlash.startsWith('/添心內部/');
  if (!inStaging && !inCompany) return '';
  return withSlash;
}

/**
 * @param {string} dropboxPath
 * @returns {string}
 */
export function buildDropboxHomeHref(dropboxPath) {
  const normalized = normalizeCompanyDropboxPath(dropboxPath);
  if (!normalized) return '';
  const segments = normalized.split('/').filter(Boolean).map((s) => encodeURIComponent(s));
  return `https://www.dropbox.com/home/${segments.join('/')}`;
}