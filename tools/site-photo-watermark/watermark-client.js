/**
 * 施工照壓字試用：純邏輯（可給 Node 測試與瀏覽器共用）
 * 契約對齊 tanxin-dev-kb docs/SPEC-site-photo-watermark-api.md
 */

export const STORAGE_KEYS = Object.freeze({
  apiBase: 'tx-site-wm-api-base',
  apiToken: 'tx-site-wm-api-token',
});

/** 前端先擋的上限（位元組）；服務端若更嚴會回錯誤 */
export const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

export const ALLOWED_MIME = Object.freeze([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

export const PRESETS = Object.freeze(['site-record', 'magazine']);

const DEFAULT_TIMEOUT_MS = 20000;

/** 台北時區今天 YYYY-MM-DD */
export function todayTaipeiDateString(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function normalizeApiBase(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  return s;
}

export function validateImageFile(file, limits = {}) {
  const maxBytes = limits.maxBytes ?? MAX_IMAGE_BYTES;
  const allowed = limits.allowedMime ?? ALLOWED_MIME;
  if (!file) {
    return { ok: false, code: 'no_file', message: '請先選一張照片（或用手機直接拍照）。' };
  }
  const type = String(file.type || '').toLowerCase();
  const name = String(file.name || '').toLowerCase();
  const extOk = /\.(jpe?g|png|webp|heic|heif)$/i.test(name);
  // 有明確 MIME 時以 MIME 為準；空 MIME（部分手機）才改看副檔名
  const mimeOk = type ? allowed.includes(type) || type.startsWith('image/') : extOk;
  if (!mimeOk) {
    return {
      ok: false,
      code: 'bad_type',
      message: '這不是常見的照片格式。請改用 JPG、PNG、或手機拍的照片再試。',
    };
  }
  if (typeof file.size === 'number' && file.size > maxBytes) {
    return {
      ok: false,
      code: 'too_large',
      message: `這張圖太大了（約 ${formatBytes(file.size)}）。請選小於 ${formatBytes(maxBytes)} 的照片，或先壓縮再試。`,
    };
  }
  if (typeof file.size === 'number' && file.size <= 0) {
    return { ok: false, code: 'empty', message: '選到的檔案是空的，請換一張照片。' };
  }
  return { ok: true };
}

export function formatBytes(n) {
  const num = Number(n) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * 組裝壓字表單欄位（不含檔案本體）
 */
export function buildWatermarkFields(input = {}) {
  const preset = PRESETS.includes(input.preset) ? input.preset : 'site-record';
  const date = String(input.date || '').trim() || todayTaipeiDateString();
  const fields = {
    preset,
    date,
    project_id: String(input.project_id ?? input.projectId ?? '').trim(),
    project_name: String(input.project_name ?? input.projectName ?? '').trim(),
    work_type: String(input.work_type ?? input.workType ?? '').trim(),
    caption: String(input.caption ?? '').trim(),
  };
  return fields;
}

/** 組 multipart FormData（瀏覽器／測試可用假 FormData） */
export function buildWatermarkFormData(file, fields, FormDataImpl = globalThis.FormData) {
  const fd = new FormDataImpl();
  const f = buildWatermarkFields(fields);
  fd.append('image', file, file && file.name ? file.name : 'photo.jpg');
  fd.append('preset', f.preset);
  fd.append('date', f.date);
  if (f.project_id) fd.append('project_id', f.project_id);
  if (f.project_name) fd.append('project_name', f.project_name);
  if (f.work_type) fd.append('work_type', f.work_type);
  if (f.caption) fd.append('caption', f.caption);
  return fd;
}

export function authHeaders(token) {
  const t = String(token || '').trim();
  if (!t) return {};
  return { Authorization: `Bearer ${t}` };
}

/**
 * 把各種失敗轉成老闆看得懂的話
 */
export function mapErrorToPlainMessage(errLike = {}) {
  const status = errLike.status;
  const code = errLike.code || errLike.name;
  const raw = String(errLike.message || errLike.bodyText || '').slice(0, 200);

  if (code === 'missing_api_base') {
    return '還沒填「壓字服務網址」。請向負責 TX03 通道的人要網址，貼在下方進階設定再試。';
  }
  if (code === 'AbortError' || code === 'timeout') {
    return '等太久沒回應（可能網路慢或服務忙）。請稍後再試；若一直如此，請告訴工程師服務可能卡住了。';
  }
  if (status === 401 || status === 403) {
    return '通關暗號不對，或沒有權限。請確認 Token 有填、有存好，再按一次「測試連線」。';
  }
  if (status === 413) {
    return '伺服器說圖太大了。請換較小的照片，或先壓縮後再試。';
  }
  if (status === 415) {
    return '伺服器不接受這個圖片格式。請改用 JPG 或 PNG。';
  }
  if (status === 404) {
    return '找不到壓字服務（網址可能少打或打錯）。請核對網址是否以正確路徑結尾，不要多加斜線亂碼。';
  }
  if (status >= 500 && status <= 599) {
    return '壓字服務自己出包了。請稍後再試；若持續失敗，請通知工程師查看服務。';
  }
  if (code === 'TypeError' || /Failed to fetch|NetworkError|Load failed/i.test(raw)) {
    return '連不上服務。常見原因：網址打錯、服務沒開、或瀏覽器「跨網域」擋下來了。請先按「測試連線」；若仍失敗，請確認 TX03 通道有開、且允許這個網站呼叫。';
  }
  if (code === 'not_image' || code === 'empty_body') {
    return '服務有回應，但沒有回傳可用的壓好字圖片。請通知工程師檢查服務設定。';
  }
  if (code === 'bad_health') {
    return '連線測試失敗：服務沒有回「正常」。請確認網址與 Token，或稍後再試。';
  }
  if (raw && !/^[A-Za-z0-9_.:\s-]+$/.test(raw)) {
    return raw;
  }
  if (raw) {
    return `壓字沒成功：${raw}`;
  }
  return '壓字沒成功，原因不明。請先按「測試連線」，或稍後再試。';
}

export function loadStoredSettings(storage = globalThis.localStorage) {
  try {
    return {
      apiBase: storage?.getItem?.(STORAGE_KEYS.apiBase) || '',
      apiToken: storage?.getItem?.(STORAGE_KEYS.apiToken) || '',
    };
  } catch {
    return { apiBase: '', apiToken: '' };
  }
}

export function saveStoredSettings({ apiBase, apiToken }, storage = globalThis.localStorage) {
  try {
    if (apiBase != null) storage?.setItem?.(STORAGE_KEYS.apiBase, String(apiBase).trim());
    if (apiToken != null) storage?.setItem?.(STORAGE_KEYS.apiToken, String(apiToken));
  } catch {
    /* 隱私模式等可能寫不進 */
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = globalThis.fetch) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...options, signal: ctrl.signal });
    return res;
  } catch (e) {
    if (e && (e.name === 'AbortError' || e.code === 20)) {
      const err = new Error('timeout');
      err.code = 'timeout';
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * GET /health
 */
export async function testHealth({ apiBase, apiToken, fetchImpl, timeoutMs } = {}) {
  const base = normalizeApiBase(apiBase);
  if (!base) {
    return { ok: false, code: 'missing_api_base', message: mapErrorToPlainMessage({ code: 'missing_api_base' }) };
  }
  const url = `${base}/health`;
  try {
    const res = await fetchWithTimeout(
      url,
      { method: 'GET', headers: { ...authHeaders(apiToken), Accept: 'application/json' } },
      timeoutMs ?? 10000,
      fetchImpl
    );
    let body = null;
    const text = await res.text();
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        code: 'bad_health',
        message: mapErrorToPlainMessage({ status: res.status, code: 'bad_health', bodyText: text }),
        body,
      };
    }
    const healthy = body && (body.ok === true || body.status === 'ok');
    if (!healthy) {
      return {
        ok: false,
        status: res.status,
        code: 'bad_health',
        message: mapErrorToPlainMessage({ code: 'bad_health' }),
        body,
      };
    }
    return {
      ok: true,
      version: body.version || body.ver || '',
      message: body.version ? `連線正常（版本 ${body.version}）` : '連線正常',
      body,
    };
  } catch (e) {
    return {
      ok: false,
      code: e.code || e.name || 'error',
      message: mapErrorToPlainMessage({ code: e.code || e.name, message: e.message }),
    };
  }
}

/**
 * POST /v1/watermark → Blob
 */
export async function requestWatermark({
  apiBase,
  apiToken,
  file,
  fields,
  fetchImpl,
  timeoutMs,
  FormDataImpl,
} = {}) {
  const base = normalizeApiBase(apiBase);
  if (!base) {
    const err = new Error(mapErrorToPlainMessage({ code: 'missing_api_base' }));
    err.code = 'missing_api_base';
    throw err;
  }
  const check = validateImageFile(file);
  if (!check.ok) {
    const err = new Error(check.message);
    err.code = check.code;
    throw err;
  }
  const fd = buildWatermarkFormData(file, fields, FormDataImpl);
  const url = `${base}/v1/watermark`;
  let res;
  try {
    res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { ...authHeaders(apiToken) },
        body: fd,
      },
      timeoutMs ?? DEFAULT_TIMEOUT_MS,
      fetchImpl
    );
  } catch (e) {
    const err = new Error(mapErrorToPlainMessage({ code: e.code || e.name, message: e.message }));
    err.code = e.code || e.name;
    throw err;
  }

  if (!res.ok) {
    let bodyText = '';
    try {
      bodyText = await res.text();
    } catch {
      bodyText = '';
    }
    const err = new Error(mapErrorToPlainMessage({ status: res.status, bodyText }));
    err.status = res.status;
    err.code = `http_${res.status}`;
    throw err;
  }

  const ctype = String(res.headers.get('content-type') || '').toLowerCase();
  const buf = await res.arrayBuffer();
  if (!buf || buf.byteLength === 0) {
    const err = new Error(mapErrorToPlainMessage({ code: 'empty_body' }));
    err.code = 'empty_body';
    throw err;
  }
  if (ctype && !ctype.startsWith('image/') && !ctype.includes('octet-stream')) {
    const err = new Error(mapErrorToPlainMessage({ code: 'not_image', bodyText: ctype }));
    err.code = 'not_image';
    throw err;
  }
  const mime = ctype.startsWith('image/') ? ctype.split(';')[0].trim() : 'image/jpeg';
  return {
    blob: new Blob([buf], { type: mime }),
    mime,
    size: buf.byteLength,
  };
}
