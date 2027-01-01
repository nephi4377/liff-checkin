/**
 * GB-92 輸入草稿與附檔清單（重新整理後可還原文字與連結）
 */

import {
  FILE_TOO_LARGE_MESSAGE,
  LV2_MAX_ATTACH_COUNT,
  LV2_MAX_UPLOAD_BYTES,
  isFileOverUploadLimit,
  dropboxContentHashFile,
  sha256FileHex,
} from './lv2-assistant-direct-upload.mjs';
import { bytesToBase64, readFileBytes } from './lv2-assistant-file-hash.mjs';

export {
  FILE_TOO_LARGE_MESSAGE,
  LV2_MAX_ATTACH_COUNT,
  LV2_MAX_UPLOAD_BYTES,
  isFileOverUploadLimit,
};

const DRAFT_PREFIX = 'gb92-lv2-composer-draft:';

export function composerDraftKey(userId) {
  return `${DRAFT_PREFIX}${String(userId || '').trim() || 'anon'}`;
}

export function readComposerDraft(store, userId) {
  if (!store) return null;
  try {
    const raw = store.getItem(composerDraftKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeComposerDraft(store, userId, draft) {
  if (!store) return;
  store.setItem(composerDraftKey(userId), JSON.stringify(draft || {}));
}

export function clearComposerDraft(store, userId) {
  if (!store) return;
  store.removeItem(composerDraftKey(userId));
}

export function formatFileSizeZh(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function attachLimitHint(items = []) {
  const count = Array.isArray(items) ? items.length : 0;
  return `最多 ${LV2_MAX_ATTACH_COUNT} 個，單一檔案不超過 3 MB。已選 ${count} 個。`;
}

export function canAddAttach(items, nextCount = 1) {
  return (Array.isArray(items) ? items.length : 0) + nextCount <= LV2_MAX_ATTACH_COUNT;
}

export function collectSubmitAttachPayload(items = []) {
  const urls = [];
  const files = [];
  for (const item of items || []) {
    if (item?.kind === 'link' && item.url) urls.push(String(item.url).trim());
    if (item?.kind === 'file' && item.file) files.push(item);
  }
  return {
    url: urls[0] || undefined,
    urls: urls.length ? urls : undefined,
    files: files.length ? files : undefined,
  };
}

export function attachItemLabel(item = {}) {
  if (item.kind === 'file' || item.kind === 'file-missing') {
    const size = formatFileSizeZh(item.size);
    const name = String(item.name || '檔案');
    return item.kind === 'file-missing' ? `${name}（${size}）— 請再選一次` : `${name}（${size}）`;
  }
  return String(item.url || '');
}

export function includePendingDropboxLink(items = [], rawUrl) {
  const url = String(rawUrl || '').trim();
  const list = Array.isArray(items) ? items.slice() : [];
  if (!url) return { ok: true, items: list, consumed: false };
  if (list.some((item) => item?.kind === 'link' && String(item.url || '').trim() === url)) {
    return { ok: true, items: list, consumed: true };
  }
  if (!canAddAttach(list)) {
    return {
      ok: false,
      items: list,
      consumed: false,
      message: '一次最多附 5 個檔案或連結。剛才貼上的連結還沒加入，請先移除一個再送出。',
    };
  }
  list.push({ kind: 'link', url });
  return { ok: true, items: list, consumed: true };
}

export function pendingPayloadAttachItems(payload = {}) {
  const urls = [];
  const pushUrl = (value) => {
    const url = String(value || '').trim();
    if (url && !urls.includes(url)) urls.push(url);
  };
  pushUrl(payload.url);
  for (const extra of payload.urls || []) pushUrl(extra);
  const items = urls.map((url) => ({ kind: 'link', url }));
  for (const file of payload.files || []) {
    items.push({
      kind: 'file-missing',
      name: String(file?.filename || file?.name || '檔案'),
      size: Number(file?.size_bytes || file?.size || 0) || 0,
    });
  }
  return items;
}

export function replaceMissingAttachFile(items = [], file) {
  const list = Array.isArray(items) ? items.slice() : [];
  if (!file) return { items: list, replaced: false };
  const idx = list.findIndex((item) => item?.kind === 'file-missing'
    && String(item.name || '') === String(file.name || '')
    && Number(item.size || 0) === Number(file.size || 0));
  if (idx >= 0) {
    list[idx] = { kind: 'file', file, name: file.name, size: file.size };
    return { items: list, replaced: true };
  }
  return { items: list, replaced: false };
}

export function hasUnrestoredAttachFiles(items = []) {
  return (Array.isArray(items) ? items : []).some((item) => item?.kind === 'file-missing');
}

export async function fileToUploadPayload(file) {
  const size = Number(file?.size || 0) || 0;
  if (isFileOverUploadLimit(size)) {
    const err = new Error(FILE_TOO_LARGE_MESSAGE);
    err.code = 'FILE_TOO_LARGE';
    throw err;
  }
  const bytes = await readFileBytes(file);
  const content_sha256 = await sha256FileHex(file);
  const content_hash = await dropboxContentHashFile(file);
  return {
    filename: file.name,
    mime: file.type || 'application/octet-stream',
    size_bytes: size,
    content_sha256,
    content_hash,
    content_base64: bytes ? bytesToBase64(bytes) : '',
    file,
  };
}
