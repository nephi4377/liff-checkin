/**
 * GB-92 整批附件清單：建立工作、直傳、派出都帶同一批摘要，不含檔案內容。
 */
import { fileContentHash, fileContentSha256, looksLikeSha256Hex } from './lv2-assistant-file-hash.mjs';

function collectUrls(input = {}) {
  const urls = [];
  const add = (value) => {
    const url = String(value || '').trim();
    if (url && !urls.includes(url)) urls.push(url);
  };
  add(input.url);
  for (const extra of Array.isArray(input.urls) ? input.urls : []) add(extra);
  return urls;
}

export function serializeAttachFile(file = {}) {
  const filename = String(file.filename || file.name || '').trim();
  const size = Number(file.size_bytes || file.size || 0) || 0;
  const mime = String(file.mime || file.type || 'application/octet-stream');
  const contentHash = fileContentHash(file);
  const contentSha = fileContentSha256(file);
  const row = {
    filename,
    size_bytes: size,
    mime,
  };
  if (contentHash) row.content_hash = contentHash;
  if (contentSha) row.content_sha256 = contentSha;
  const fileId = String(file.file_id || file.id || '').trim();
  if (fileId) row.file_id = fileId;
  const ticketId = String(file.ticket_id || '').trim();
  if (ticketId) row.ticket_id = ticketId;
  return row;
}

export function buildAttachManifest(input = {}) {
  const urls = collectUrls(input);
  const files = (Array.isArray(input.files) ? input.files : [])
    .map((file) => serializeAttachFile(file))
    .filter((file) => file.filename || file.content_hash || file.content_sha256 || file.file_id);
  const fileIds = [];
  const addId = (value) => {
    const id = String(value || '').trim();
    if (id && !fileIds.includes(id)) fileIds.push(id);
  };
  addId(input.file_id);
  for (const extra of Array.isArray(input.file_ids) ? input.file_ids : []) addId(extra);
  for (const file of files) addId(file.file_id);
  return {
    url: urls[0] || '',
    urls,
    file_id: fileIds[0] || '',
    file_ids: fileIds,
    files,
  };
}

export function attachManifestHasIdentity(manifest = {}) {
  if (String(manifest.url || '').trim()) return true;
  if (Array.isArray(manifest.urls) && manifest.urls.length) return true;
  if (Array.isArray(manifest.file_ids) && manifest.file_ids.length) return true;
  if (Array.isArray(manifest.files) && manifest.files.length) return true;
  return false;
}

export function attachManifestPayload(input = {}) {
  const manifest = buildAttachManifest(input);
  if (!attachManifestHasIdentity(manifest)) return {};
  const payload = {};
  if (manifest.url) payload.url = manifest.url;
  if (manifest.urls.length) payload.urls = manifest.urls;
  if (manifest.file_id) payload.file_id = manifest.file_id;
  if (manifest.file_ids.length) payload.file_ids = manifest.file_ids;
  if (manifest.files.length) payload.files = manifest.files;
  return payload;
}

export function localFileIdentity(file = {}) {
  return {
    filename: String(file.filename || file.name || '').trim(),
    size_bytes: Number(file.size_bytes || file.size || 0) || 0,
    content_hash: fileContentHash(file),
    content_sha256: fileContentSha256(file),
  };
}

export function hashesMatch(left, right) {
  const a = String(left || '').trim().toLowerCase();
  const b = String(right || '').trim().toLowerCase();
  return looksLikeSha256Hex(a) && a === b;
}
