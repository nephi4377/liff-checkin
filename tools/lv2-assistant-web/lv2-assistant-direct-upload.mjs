/**
 * GB-92 本機檔直傳：向後端要一次性上傳網址，瀏覽器把檔案直接送到 Dropbox。
 * 公司金鑰不下到這頁。
 */

export const LV2_MAX_ATTACH_COUNT = 5;
export const LV2_MAX_UPLOAD_BYTES = 150 * 1024 * 1024;
export const FILE_TOO_LARGE_MESSAGE = '這個檔案太大，請改貼 Dropbox 連結';
export const UPLOAD_FAILED_MESSAGE = '檔案沒有傳成功，請再試一次。';
export const UPLOAD_PREPARE_FAILED_MESSAGE = '現在無法附上這個檔案，請稍後再試。';

const DROPBOX_UPLOAD_HOSTS = new Set([
  'content.dropboxapi.com',
  'content.dropbox.com',
]);
const DROPBOX_UPLOAD_PATH_PREFIX = '/apitul/';
const ISSUED_UPLOAD_URL_RE = /https:\/\/content\.dropbox(?:api)?\.com\/apitul\/[^\s"'\\]*/gi;

const SECRET_KEY_RE = /^(access_token|refresh_token|dropbox_access_token|dropbox_refresh_token|dropbox_app_secret|dropbox_app_key|company_dropbox_service_token|dropbox_team_token|oauth_token|authorization|app_secret|client_secret)$/i;

export function isFileOverUploadLimit(size) {
  return Number(size) > LV2_MAX_UPLOAD_BYTES;
}

export function collectPrepareSecrets(value, found = []) {
  if (!value || typeof value !== 'object') return found;
  if (Array.isArray(value)) {
    for (const item of value) collectPrepareSecrets(item, found);
    return found;
  }
  for (const [key, nested] of Object.entries(value)) {
    if (SECRET_KEY_RE.test(key) && nested != null && String(nested).trim()) {
      found.push(key);
    } else if (nested && typeof nested === 'object') {
      collectPrepareSecrets(nested, found);
    }
  }
  return found;
}

export function resolveIssuedUploadUrl(prepare = {}) {
  const raw = String(
    prepare.upload_url
    || prepare.link
    || prepare.temporary_upload_link
    || '',
  ).trim();
  return raw;
}

export function assertIssuedUploadUrl(rawUrl) {
  const urlText = String(rawUrl || '').trim();
  if (!urlText) {
    return { ok: false, code: 'UPLOAD_URL_MISSING', message: UPLOAD_PREPARE_FAILED_MESSAGE };
  }
  let parsed;
  try {
    parsed = new URL(urlText);
  } catch {
    return { ok: false, code: 'UPLOAD_URL_INVALID', message: UPLOAD_PREPARE_FAILED_MESSAGE };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, code: 'UPLOAD_URL_INVALID', message: UPLOAD_PREPARE_FAILED_MESSAGE };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, code: 'UPLOAD_URL_INVALID', message: UPLOAD_PREPARE_FAILED_MESSAGE };
  }
  if (!DROPBOX_UPLOAD_HOSTS.has(parsed.hostname)) {
    return { ok: false, code: 'UPLOAD_URL_INVALID', message: UPLOAD_PREPARE_FAILED_MESSAGE };
  }
  const path = String(parsed.pathname || '');
  if (!path.startsWith(DROPBOX_UPLOAD_PATH_PREFIX) || path.includes('..')) {
    return { ok: false, code: 'UPLOAD_URL_INVALID', message: UPLOAD_PREPARE_FAILED_MESSAGE };
  }
  for (const key of parsed.searchParams.keys()) {
    if (/token|secret|authorization|key/i.test(key)) {
      return { ok: false, code: 'UPLOAD_URL_INVALID', message: UPLOAD_PREPARE_FAILED_MESSAGE };
    }
  }
  return { ok: true, url: parsed.toString() };
}

export function redactIssuedUploadUrl(text) {
  return String(text || '').replace(ISSUED_UPLOAD_URL_RE, '[upload-link]');
}

export function storageContainsIssuedUploadUrl(bag) {
  if (!bag || typeof bag !== 'object') return false;
  for (const value of Object.values(bag)) {
    if (typeof value === 'string' && /https:\/\/content\.dropbox(?:api)?\.com\/apitul\//i.test(value)) {
      return true;
    }
  }
  return false;
}

export function assertPrepareHasNoSecrets(prepare = {}) {
  const secrets = collectPrepareSecrets(prepare);
  if (secrets.length) {
    return { ok: false, code: 'UPLOAD_SECRET_LEAK', message: UPLOAD_PREPARE_FAILED_MESSAGE };
  }
  return { ok: true };
}

export async function sha256FileHex(file) {
  if (!file) return '';
  const buf = typeof file.arrayBuffer === 'function'
    ? await file.arrayBuffer()
    : file;
  const bytes = buf instanceof ArrayBuffer ? buf : buf?.buffer;
  if (!bytes) return '';
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const { sha256Hex } = await import('./lv2-assistant-file-hash.mjs');
  const view = new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < view.length; i++) binary += String.fromCharCode(view[i]);
  return sha256Hex(binary);
}

export async function uploadFileToIssuedLink({
  uploadUrl,
  file,
  fetchImpl = globalThis.fetch,
  timeoutMs = 10 * 60 * 1000,
} = {}) {
  const allowed = assertIssuedUploadUrl(uploadUrl);
  if (!allowed.ok) return allowed;
  if (!file) {
    return { ok: false, code: 'MISSING_FILE', message: UPLOAD_FAILED_MESSAGE };
  }
  if (typeof fetchImpl !== 'function') {
    return { ok: false, code: 'UPLOAD_FAILED', message: UPLOAD_FAILED_MESSAGE };
  }
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(allowed.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
      credentials: 'omit',
      redirect: 'error',
      signal: controller?.signal,
    });
    if (res.redirected) {
      return { ok: false, code: 'UPLOAD_REDIRECT_FORBIDDEN', message: UPLOAD_FAILED_MESSAGE };
    }
    if (res.url) {
      const finalUrl = assertIssuedUploadUrl(res.url);
      if (!finalUrl.ok) {
        return { ok: false, code: 'UPLOAD_REDIRECT_FORBIDDEN', message: UPLOAD_FAILED_MESSAGE };
      }
    }
    const text = await res.text();
    if (!res.ok) {
      return { ok: false, code: 'UPLOAD_FAILED', message: UPLOAD_FAILED_MESSAGE };
    }
    let meta = {};
    try {
      meta = text ? JSON.parse(text) : {};
    } catch {
      meta = {};
    }
    return {
      ok: true,
      file_id: String(meta.id || meta.file_id || '').trim(),
      content_hash: String(meta.content_hash || '').trim(),
      size_bytes: Number(meta.size) || Number(file.size) || 0,
      path_display: String(meta.path_display || meta.path_lower || '').trim(),
    };
  } catch (e) {
    const name = e && e.name;
    const detail = redactIssuedUploadUrl(e && e.message);
    if (name === 'AbortError') {
      return { ok: false, code: 'TIMEOUT', message: '等候太久，請再試一次' };
    }
    if (/redirect/i.test(detail) || /redirect/i.test(String(name || ''))) {
      return { ok: false, code: 'UPLOAD_REDIRECT_FORBIDDEN', message: UPLOAD_FAILED_MESSAGE };
    }
    return { ok: false, code: 'NETWORK', message: '連線失敗，請稍後再試' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function localFileBlob(file = {}) {
  return file.file || file.blob || null;
}

export function filesNeedDirectUpload(files = []) {
  return (Array.isArray(files) ? files : []).some((file) => !!localFileBlob(file));
}
