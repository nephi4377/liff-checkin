/**
 * GB-92 送出識別：結果不明時沿用同一把 key，改內容才換新意圖。
 */
import { fileContentHash, fileContentSha256 } from './lv2-assistant-file-hash.mjs';

const STORAGE_PREFIX = 'gb92-lv2-submit-session:';
const AMBIGUOUS_CODES = new Set([
  'TIMEOUT',
  'NETWORK',
  'GAS_HTML_ERROR',
  'GAS_JSON_ERROR',
]);
const SETTLED_STATUSES = new Set(['processing', 'done', 'failed', 'timed_out', 'revoked']);

export function fingerprintSubmitIntent(input = {}) {
  return JSON.stringify({
    instruction_text: String(input.instruction_text || '').trim(),
    task_type: String(input.task_type || '').trim(),
    project_id: String(input.project_id || '').trim(),
    shortcut_id: String(input.shortcut_id || '').trim(),
    parent_job_id: String(input.parent_job_id || '').trim(),
    url: String(input.url || '').trim(),
    urls: Array.isArray(input.urls) ? input.urls.map((u) => String(u || '').trim()).filter(Boolean) : [],
    file_id: String(input.file_id || '').trim(),
    files: Array.isArray(input.files)
      ? input.files.map((file) => ({
        filename: String(file?.filename || file?.name || ''),
        size_bytes: Number(file?.size_bytes || file?.size || 0) || 0,
        content_sha256: fileContentSha256(file),
        content_hash: fileContentHash(file),
      }))
      : [],
  });
}

export function mintSubmitIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ui-submit-${crypto.randomUUID()}`;
  }
  return `ui-submit-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function isAmbiguousSubmitFailure(result) {
  if (!result || result.ok) return false;
  const code = String(result.code || '').trim();
  if (AMBIGUOUS_CODES.has(code)) return true;
  return !code;
}

export function isSettledSubmitJob(job) {
  return SETTLED_STATUSES.has(String(job?.status || '').toLowerCase());
}

export function findJobBySubmitKey(jobs, key, jobId) {
  const list = Array.isArray(jobs) ? jobs : [];
  const idem = String(key || '').trim();
  const id = String(jobId || '').trim();
  if (idem) {
    const byKey = list.find((job) => String(job?.idempotency_key || '') === idem);
    if (byKey) return byKey;
  }
  if (id) return list.find((job) => String(job?.job_id || '') === id) || null;
  return null;
}

function snapshotPayload(input = {}) {
  return {
    instruction_text: String(input.instruction_text || '').trim(),
    task_type: String(input.task_type || '').trim(),
    project_id: String(input.project_id || '').trim(),
    shortcut_id: String(input.shortcut_id || '').trim(),
    parent_job_id: String(input.parent_job_id || '').trim(),
    url: String(input.url || '').trim(),
    urls: Array.isArray(input.urls) ? input.urls.map((u) => String(u || '').trim()).filter(Boolean) : [],
    file_id: String(input.file_id || '').trim(),
    files: Array.isArray(input.files)
      ? input.files.map((file) => ({
        filename: String(file?.filename || file?.name || ''),
        size_bytes: Number(file?.size_bytes || file?.size || 0) || 0,
        content_sha256: fileContentSha256(file),
        content_hash: fileContentHash(file),
      }))
      : [],
  };
}

export function createMemorySubmitStore() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

export function resolveSubmitStore(explicit) {
  if (explicit) return explicit;
  try {
    if (typeof sessionStorage !== 'undefined') return sessionStorage;
  } catch {
    /* node / blocked storage */
  }
  return createMemorySubmitStore();
}

export function submitSessionStorageKey(userId) {
  return `${STORAGE_PREFIX}${String(userId || '').trim() || 'anon'}`;
}

export function readSubmitSession(store, userId) {
  if (!store) return null;
  try {
    const raw = store.getItem(submitSessionStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.key || !parsed.fingerprint) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeSubmitSession(store, userId, session) {
  if (!store || !session) return;
  store.setItem(submitSessionStorageKey(userId), JSON.stringify(session));
}

export function clearSubmitSession(store, userId) {
  if (!store) return;
  store.removeItem(submitSessionStorageKey(userId));
}

/**
 * Same content reuses the pending key. Changed content is a new intent.
 * An explicit caller key is kept when it matches the pending session.
 */
export function resolveSubmitIdentity({
  store,
  userId,
  input = {},
} = {}) {
  const fingerprint = fingerprintSubmitIntent(input);
  const explicitKey = String(input.idempotency_key || '').trim();
  const pending = readSubmitSession(store, userId);
  if (pending && pending.fingerprint === fingerprint) {
    const key = pending.key;
    const session = {
      ...pending,
      key,
      fingerprint,
      payload: snapshotPayload(input),
      status: pending.status || 'unknown',
    };
    writeSubmitSession(store, userId, session);
    return { key, fingerprint, reused: true, session };
  }
  const key = explicitKey || mintSubmitIdempotencyKey();
  const session = {
    key,
    fingerprint,
    payload: snapshotPayload(input),
    job_id: '',
    status: 'in_flight',
  };
  writeSubmitSession(store, userId, session);
  return { key, fingerprint, reused: !!pending, session };
}

export function markSubmitSessionJob(store, userId, jobId) {
  const pending = readSubmitSession(store, userId);
  if (!pending) return null;
  const next = { ...pending, job_id: String(jobId || '').trim(), status: pending.status || 'unknown' };
  writeSubmitSession(store, userId, next);
  return next;
}

export function pendingRetryDispatchKey(job) {
  const jobId = String(job?.job_id || '').trim();
  const submitKey = String(job?.idempotency_key || '').trim();
  if (submitKey) return `${submitKey}:dispatch`;
  return jobId ? `pending-retry-${jobId}` : '';
}

function fileContentDigest(file = {}) {
  return String(fileContentSha256(file) || '').trim().toLowerCase();
}

function fileDigestList(files) {
  return (Array.isArray(files) ? files : []).map((file) => fileContentDigest(file));
}

function sameDigestMultiset(left, right) {
  if (left.some((value) => !value) || right.some((value) => !value)) return false;
  if (left.length !== right.length) return false;
  const a = left.slice().sort();
  const b = right.slice().sort();
  return a.every((value, idx) => value === b[idx]);
}

/**
 * 三種附件狀態，一律比內容摘要，不看筆數：
 * - unreselected：上次有檔，這次完全沒重選
 * - restored：內容摘要完全相同
 * - changed：有重選但內容不同、缺摘要、或多或少
 * - none：兩邊都沒檔
 */
export function pendingSubmitFileRestoreState(pending, input = {}) {
  const wanted = Array.isArray(pending?.payload?.files) ? pending.payload.files : [];
  const got = Array.isArray(input.files) ? input.files : [];
  if (!wanted.length && !got.length) return 'none';
  if (wanted.length && !got.length) return 'unreselected';
  if (!wanted.length && got.length) return 'changed';
  const wantedDigests = fileDigestList(wanted);
  const gotDigests = fileDigestList(got);
  if (sameDigestMultiset(wantedDigests, gotDigests)) return 'restored';
  return 'changed';
}

export function pendingSubmitFilesNeedReselect(pending, input = {}) {
  return pendingSubmitFileRestoreState(pending, input) === 'unreselected';
}

export function pendingSubmitFilesMatch(pending, input = {}) {
  const state = pendingSubmitFileRestoreState(pending, input);
  return state === 'restored' || state === 'none';
}

export function fingerprintSubmitIntentWithoutFiles(input = {}) {
  return fingerprintSubmitIntent({ ...input, files: [] });
}

export const FILES_NEED_RESELECT_MESSAGE = '剛才選的檔案重新整理後要再選一次。再按送出仍是同一筆，不會另外開一筆。';
