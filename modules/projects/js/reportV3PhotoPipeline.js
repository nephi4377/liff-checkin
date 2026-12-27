/**
 * GB-90：reportV3 相片上傳管線（storage 路徑、GAS payload、mock 可注入）
 * 不發正式 Firebase／GAS；reportV3.html 與測試共用。
 */

/** @param {string} name */
export function sanitizeStorageFileSegment(name) {
  const base = String(name || '').replace(/[^a-zA-Z0-9.\-_]/g, '') || 'photo.jpg';
  return base;
}

/**
 * Firebase Storage 物件檔名（前綴時間＋亂數＋處理後檔名）
 * @param {File|Blob} processedFile
 * @param {number} idx
 * @param {number} [now]
 */
export function buildFirebaseStorageFileName(processedFile, idx, now = Date.now()) {
  const safeName = sanitizeStorageFileSegment(processedFile?.name);
  return `${now}_${idx}_${Math.random().toString(36).slice(2, 8)}_${safeName}`;
}

/**
 * @param {string} projectId
 * @param {string} batchId
 * @param {File|Blob} processedFile
 * @param {number} idx
 */
export function buildReportsStoragePath(projectId, batchId, processedFile, idx) {
  const fileName = buildFirebaseStorageFileName(processedFile, idx);
  return `reports/${projectId}/${batchId}/${fileName}`;
}

/**
 * Base64 純資料 → 與 MIME 一致的 data URL（後端 FirebaseHandler 會解析）
 * @param {string} mime
 * @param {string} base64Payload
 */
export function wrapBase64AsDataUrl(mime, base64Payload) {
  const m = mime || 'image/jpeg';
  const raw = String(base64Payload || '').replace(/^data:[^;]+;base64,/, '');
  return `data:${m};base64,${raw}`;
}

/**
 * @param {{ file: File, isProblem?: boolean }} photoInfo
 * @param {File|Blob} processedFile
 * @param {{ firebaseURL?: string, base64Payload?: string | null }} upload
 */
export function buildProcessedPhotoGasPayload(photoInfo, processedFile, upload = {}) {
  const mime = processedFile.type || 'image/jpeg';
  const name = processedFile.name || 'photo.jpg';
  const original = photoInfo?.file?.name || '';
  const payload = {
    name,
    type: mime,
    data: upload.base64Payload != null ? wrapBase64AsDataUrl(mime, upload.base64Payload) : null,
    isProblem: !!photoInfo?.isProblem,
    firebaseURL: upload.firebaseURL || '',
  };
  if (original && original !== name) {
    payload.originalFileName = original;
  }
  return payload;
}

/**
 * @param {string} source
 * @param {string} message
 * @returns {HTMLLIElement}
 */
export function createSafeErrorListItem(source, message) {
  const listItem = document.createElement('li');
  const strong = document.createElement('strong');
  strong.textContent = `[${String(source)}]`;
  listItem.appendChild(strong);
  listItem.appendChild(document.createTextNode(` ${String(message)}`));
  return listItem;
}

/**
 * 單張相片：壓縮 → Firebase（可 mock）→ 失敗則 Base64
 * @param {{ file: File, isProblem?: boolean }} photoInfo
 * @param {number} idx
 * @param {{
 *   shouldCompress: boolean,
 *   projectId: string,
 *   batchId: string,
 *   compress: (file: File, shouldCompress: boolean) => Promise<File|Blob>,
 *   uploadFirebase: (storagePath: string, processedFile: File|Blob) => Promise<{ firebaseURL: string }>,
 *   readBase64: (file: File|Blob) => Promise<string>,
 *   onFirebaseOk?: (processedFile: File|Blob) => void,
 *   onFirebaseFail?: (photoInfo: { file: File }, err: Error) => void,
 * }} deps
 */
export async function processSingleConstructionReportPhoto(photoInfo, idx, deps) {
  const processedFile = await deps.compress(photoInfo.file, deps.shouldCompress);
  const storagePath = buildReportsStoragePath(deps.projectId, deps.batchId, processedFile, idx);

  let firebaseURL = '';
  let base64Payload = null;

  try {
    const { firebaseURL: url } = await deps.uploadFirebase(storagePath, processedFile);
    firebaseURL = url;
    deps.onFirebaseOk?.(processedFile);
  } catch (fbError) {
    deps.onFirebaseFail?.(photoInfo, fbError);
    try {
      base64Payload = await deps.readBase64(processedFile);
    } catch (readErr) {
      const err = new Error(
        `照片「${photoInfo.file.name}」已處理但無法轉成備援格式，請換一張或稍後再試。（${readErr?.message || '讀取失敗'}）`,
      );
      err.code = 'base64_read_failed';
      throw err;
    }
  }

  return buildProcessedPhotoGasPayload(photoInfo, processedFile, { firebaseURL, base64Payload });
}