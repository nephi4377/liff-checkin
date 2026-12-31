/**
 * GB-92 輸入草稿與附檔清單（重新整理後可還原文字與連結）
 */

export const LV2_MAX_ATTACH_COUNT = 5;
export const LV2_MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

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

export async function fileToUploadPayload(file) {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return {
    filename: file.name,
    mime: file.type || 'application/octet-stream',
    size_bytes: file.size,
    content_base64: btoa(binary),
  };
}
