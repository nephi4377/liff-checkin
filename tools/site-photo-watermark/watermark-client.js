/**
 * 施工照壓字試用：純邏輯（可給 Node 測試與瀏覽器共用）
 * 契約對齊 tanxin-dev-kb PR #60 / tools/site-photo-watermark（以服務端為準）
 */

export const STORAGE_KEYS = Object.freeze({
  apiBase: 'tx-site-wm-api-base',
  apiToken: 'tx-site-wm-api-token',
});

/** 正式 TX03 具名 Tunnel 預設網址（可被本機儲存覆寫） */
export const DEFAULT_API_BASE = 'https://watermark.tanxin.space';

/** 前端先擋的上限（位元組）；與服務端預設 WATERMARK_MAX_UPLOAD_BYTES 對齊 */
export const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

/** 服務端第一期接受 JPEG／PNG／WebP；HEIC 會回 415 unsupported_format */
export const ALLOWED_MIME = Object.freeze([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export const PRESETS = Object.freeze(['site-record', 'magazine']);

/** 服務端預設限時 15 秒；前端略留緩衝 */
const DEFAULT_TIMEOUT_MS = 20000;

/** 服務端穩定錯誤碼 → 白話（PR #60） */
const SERVER_ERROR_PLAIN = Object.freeze({
  unauthorized: '通關暗號不對，或沒有權限。請確認 Token 有填、有存好，再按一次「測試連線」。',
  missing_image: '沒有收到照片。請重新選圖後再試。',
  unknown_preset: '選到的版型服務端不認識。請改選「施工紀錄版」或「美照／遊記版」。',
  preset_not_implemented: '這個版型還沒做好。請改選「施工紀錄版」或「美照／遊記版」。',
  bad_image: '照片打不開或已損毀。請換一張 JPG／PNG／WebP 再試。',
  unsupported_format: '這個格式服務端不收（例如 iPhone HEIC）。請先轉成 JPG 或 PNG 再上傳。',
  too_large: '伺服器說圖太大了。請換較小的照片，或先壓縮後再試。',
  param_too_long: '有一欄文字太長了。請把案名、工程名或短說明縮短一點再試。',
  timeout: '壓字逾時（服務端自己掐斷了）。請稍後再試，或換較小的圖。',
  client_timeout: '等太久沒回應（可能網路慢或服務忙）。請稍後再試；若一直如此，請告訴工程師服務可能卡住了。',
  server_misconfigured: '壓字服務設定不完整（常見是沒設 Token）。請通知工程師檢查服務環境。',
  internal_error: '壓字服務自己出包了。請稍後再試；若持續失敗，請通知工程師查看服務。',
});

/** 台北時區今天 YYYY-MM-DD */
export function todayTaipeiDateString(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * 驗 API 網址：必須是 http/https；https 頁面填非本機 http 會被瀏覽器擋。
 * @returns {{ ok: boolean, base: string, code?: string, message?: string }}
 */
export function validateApiBase(raw, opts = {}) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return {
      ok: false,
      base: '',
      code: 'missing_api_base',
      message: '還沒填「壓字服務網址」。請向負責 TX03 通道的人要網址，貼在進階設定再試。',
    };
  }
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return {
      ok: false,
      base: '',
      code: 'bad_api_base',
      message: '網址格式不對。請貼完整網址，開頭要是 https:// 或 http://。',
    };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return {
      ok: false,
      base: '',
      code: 'bad_api_base',
      message: '網址開頭只能是 https:// 或 http://，其他協定不支援。',
    };
  }
  const pageProtocol =
    opts.pageProtocol ||
    (typeof globalThis.location !== 'undefined' ? globalThis.location.protocol : '');
  const host = String(url.hostname || '').toLowerCase();
  const isLocal = host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
  if (pageProtocol === 'https:' && url.protocol === 'http:' && !isLocal) {
    return {
      ok: false,
      base: '',
      code: 'insecure_api_base',
      message:
        '這個網頁是安全連線（https），但你填的服務網址是 http，瀏覽器會直接擋下。請改填 https 網址（或改在本機 http 測試）。',
    };
  }
  return { ok: true, base: trimmed };
}

/** @deprecated 請優先用 validateApiBase；此函式僅回傳通過驗證的 base 字串 */
export function normalizeApiBase(raw, opts = {}) {
  const v = validateApiBase(raw, opts);
  return v.ok ? v.base : '';
}

export function validateImageFile(file, limits = {}) {
  const maxBytes = limits.maxBytes ?? MAX_IMAGE_BYTES;
  const allowed = limits.allowedMime ?? ALLOWED_MIME;
  if (!file) {
    return { ok: false, code: 'no_file', message: '請先選一張照片（或用手機直接拍照）。' };
  }
  const type = String(file.type || '').toLowerCase();
  const name = String(file.name || '').toLowerCase();
  if (
    type === 'image/heic' ||
    type === 'image/heif' ||
    /\.(heic|heif)$/i.test(name)
  ) {
    return {
      ok: false,
      code: 'unsupported_format',
      message: SERVER_ERROR_PLAIN.unsupported_format,
    };
  }
  const extOk = /\.(jpe?g|png|webp)$/i.test(name);
  // 有明確 MIME 時以白名單為準；空 MIME（部分手機）才改看副檔名
  const mimeOk = type ? allowed.includes(type) : extOk;
  if (!mimeOk) {
    return {
      ok: false,
      code: 'bad_type',
      message: '這不是常見的照片格式。請改用 JPG、PNG 或 WebP。',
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
  // 服務端接受 Authorization: Bearer 或 X-Api-Token；兩者都帶較穩
  return {
    Authorization: `Bearer ${t}`,
    'X-Api-Token': t,
  };
}

/** 解析服務端 JSON 錯誤本體（PR #60：{ ok, error, message, details? }） */
export function parseApiErrorBody(bodyText) {
  if (!bodyText) return null;
  try {
    const j = typeof bodyText === 'string' ? JSON.parse(bodyText) : bodyText;
    if (!j || typeof j !== 'object') return null;
    const code = j.error || (j.detail && j.detail.error) || '';
    const message =
      j.message ||
      (j.detail && (j.detail.message || (typeof j.detail === 'string' ? j.detail : ''))) ||
      '';
    return {
      code: String(code || ''),
      message: String(message || ''),
      raw: j,
    };
  } catch {
    return null;
  }
}

/**
 * 把各種失敗轉成老闆看得懂的話
 */
export function mapErrorToPlainMessage(errLike = {}) {
  const status = errLike.status;
  const parsed = errLike.parsed || parseApiErrorBody(errLike.bodyText);
  const code = errLike.code || (parsed && parsed.code) || errLike.name;
  const serverMsg = (parsed && parsed.message) || '';
  const raw = String(errLike.message || serverMsg || errLike.bodyText || '').slice(0, 200);

  if (code === 'missing_api_base') {
    return '還沒填「壓字服務網址」。請向負責 TX03 通道的人要網址，貼在進階設定再試。';
  }
  if (code === 'bad_api_base' || code === 'insecure_api_base') {
    return raw || '網址不正確，請改填完整的 https:// 或 http:// 網址。';
  }
  // 前端自己掐斷（fetch Abort）≠ 服務端 504 timeout
  if (code === 'client_timeout' || code === 'AbortError') {
    return SERVER_ERROR_PLAIN.client_timeout;
  }
  if (status === 504 || code === 'timeout') {
    return SERVER_ERROR_PLAIN.timeout;
  }
  if (code && SERVER_ERROR_PLAIN[code]) {
    return SERVER_ERROR_PLAIN[code];
  }
  if (status === 401 || status === 403) {
    return SERVER_ERROR_PLAIN.unauthorized;
  }
  if (status === 413) {
    return SERVER_ERROR_PLAIN.too_large;
  }
  if (status === 415) {
    return SERVER_ERROR_PLAIN.unsupported_format;
  }
  if (status === 501) {
    return SERVER_ERROR_PLAIN.preset_not_implemented;
  }
  if (status === 503) {
    return SERVER_ERROR_PLAIN.server_misconfigured;
  }
  if (status === 404) {
    return '找不到壓字服務（網址可能少打或打錯）。請核對網址是否以正確路徑結尾，不要多加斜線亂碼。';
  }
  if (status >= 500 && status <= 599) {
    return SERVER_ERROR_PLAIN.internal_error;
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
  // 服務端已給中文 message 時優先採用
  if (serverMsg && /[\u4e00-\u9fff]/.test(serverMsg)) {
    return serverMsg;
  }
  if (raw && /[\u4e00-\u9fff]/.test(raw)) {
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
      apiBase: storage?.getItem?.(STORAGE_KEYS.apiBase) || DEFAULT_API_BASE,
      apiToken: storage?.getItem?.(STORAGE_KEYS.apiToken) || '',
    };
  } catch {
    return { apiBase: DEFAULT_API_BASE, apiToken: '' };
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
      const err = new Error(SERVER_ERROR_PLAIN.client_timeout);
      err.code = 'client_timeout';
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * GET /health（無需 Token；契約：不帶授權標頭）
 */
export async function testHealth({ apiBase, fetchImpl, timeoutMs } = {}) {
  const validated = validateApiBase(apiBase);
  if (!validated.ok) {
    return {
      ok: false,
      code: validated.code,
      message: validated.message || mapErrorToPlainMessage({ code: validated.code }),
    };
  }
  const url = `${validated.base}/health`;
  try {
    const res = await fetchWithTimeout(
      url,
      { method: 'GET', headers: { Accept: 'application/json' } },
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
  const validated = validateApiBase(apiBase);
  if (!validated.ok) {
    const err = new Error(validated.message || mapErrorToPlainMessage({ code: validated.code }));
    err.code = validated.code || 'missing_api_base';
    throw err;
  }
  const check = validateImageFile(file);
  if (!check.ok) {
    const err = new Error(check.message);
    err.code = check.code;
    throw err;
  }
  const fd = buildWatermarkFormData(file, fields, FormDataImpl);
  const url = `${validated.base}/v1/watermark`;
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
    const code = e.code || e.name;
    const err = new Error(mapErrorToPlainMessage({ code, message: e.message }));
    err.code = code;
    throw err;
  }

  if (!res.ok) {
    let bodyText = '';
    try {
      bodyText = await res.text();
    } catch {
      bodyText = '';
    }
    const parsed = parseApiErrorBody(bodyText);
    const err = new Error(
      mapErrorToPlainMessage({ status: res.status, bodyText, parsed, code: parsed?.code })
    );
    err.status = res.status;
    err.code = (parsed && parsed.code) || `http_${res.status}`;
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
