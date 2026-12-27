/**
 * GB-90：施工回報上傳照片畫質（僅 reportV3 使用，勿共用至報價／選材等）
 * 長邊 ≤1920px、JPEG quality 0.82、無硬 KB 上限、小圖不放大、保留 EXIF（含拍攝時間）
 */

export const CONSTRUCTION_REPORT_PHOTO_MAX_LONG_EDGE = 1920;
export const CONSTRUCTION_REPORT_PHOTO_JPEG_QUALITY = 0.82;

/** 舊版（GB-90 前）前端壓縮參數，供對照測試與文件說明 */
export const LEGACY_REPORT_V3_COMPRESS_OPTIONS = Object.freeze({
  maxSizeMB: 0.4,
  maxWidthOrHeight: 1280,
});

export class ConstructionReportPhotoError extends Error {
  /**
   * @param {string} code
   * @param {string} message 使用者可讀（繁中）
   * @param {{ transient?: boolean, cause?: Error }} [meta]
   */
  constructor(code, message, meta = {}) {
    super(message);
    this.name = 'ConstructionReportPhotoError';
    this.code = code;
    this.transient = meta.transient === true;
    if (meta.cause) this.cause = meta.cause;
  }
}

/**
 * @param {number} w
 * @param {number} h
 * @param {number} maxLongEdge
 * @returns {{ width: number, height: number, scaled: boolean }}
 */
export function computeScaledDimensions(w, h, maxLongEdge = CONSTRUCTION_REPORT_PHOTO_MAX_LONG_EDGE) {
  const width = Math.max(1, Math.round(Number(w) || 1));
  const height = Math.max(1, Math.round(Number(h) || 1));
  const longEdge = Math.max(width, height);
  if (longEdge <= maxLongEdge) {
    return { width, height, scaled: false };
  }
  const scale = maxLongEdge / longEdge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scaled: true,
  };
}

/**
 * EXIF orientation 1–8 時，顯示用的寬高（交換 5–8）
 * @returns {{ width: number, height: number }}
 */
export function displayDimensionsForOrientation(width, height, orientation) {
  const o = Number(orientation) || 1;
  const swap = o >= 5 && o <= 8;
  return swap ? { width: height, height: width } : { width, height };
}

/**
 * @param {{ width: number, height: number }} dims 已校正方向後的寬高
 * @param {number} orientation
 */
export function shouldPassthroughJpeg(dims, orientation = 1) {
  const o = Number(orientation) || 1;
  if (o !== 1) return false;
  const w = Number(dims?.width) || 0;
  const h = Number(dims?.height) || 0;
  if (!w || !h) return false;
  return Math.max(w, h) <= CONSTRUCTION_REPORT_PHOTO_MAX_LONG_EDGE;
}

/** @param {File|{ name?: string, type?: string }} file */
export function classifyConstructionReportImageFile(file) {
  const type = String(file?.type || '').toLowerCase();
  const name = String(file?.name || '').toLowerCase();
  if (type === 'image/heic' || type === 'image/heif' || /\.(heic|heif)$/i.test(name)) {
    return 'heic';
  }
  if (type === 'image/png' || /\.png$/i.test(name)) return 'png';
  if (type === 'image/jpeg' || type === 'image/jpg' || /\.jpe?g$/i.test(name)) return 'jpeg';
  if (type === 'image/webp' || /\.webp$/i.test(name)) return 'webp';
  if (type.startsWith('image/')) return 'other_image';
  return 'unsupported';
}

export function buildConstructionReportCompressionOptions(overrides = {}) {
  return {
    maxWidthOrHeight: CONSTRUCTION_REPORT_PHOTO_MAX_LONG_EDGE,
    initialQuality: CONSTRUCTION_REPORT_PHOTO_JPEG_QUALITY,
    maxSizeMB: Number.POSITIVE_INFINITY,
    fileType: 'image/jpeg',
    preserveExif: true,
    ...overrides,
  };
}

/**
 * 從 JPEG 二進位讀 SOF 尺寸（不 decode 全圖）
 * @param {Uint8Array} bytes
 * @returns {{ width: number, height: number } | null}
 */
export function readJpegDimensionsFromBytes(bytes) {
  if (!bytes || bytes.length < 4) return null;
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = bytes[i + 1];
    if (marker === 0xd9 || marker === 0xda) break;
    const len = (bytes[i + 2] << 8) + bytes[i + 3];
    if (len < 2 || i + 2 + len > bytes.length) break;
    const isSof =
      marker === 0xc0 ||
      marker === 0xc1 ||
      marker === 0xc2 ||
      marker === 0xc3 ||
      marker === 0xc5 ||
      marker === 0xc6 ||
      marker === 0xc7 ||
      marker === 0xc9 ||
      marker === 0xca ||
      marker === 0xcb ||
      marker === 0xcd ||
      marker === 0xce ||
      marker === 0xcf;
    if (isSof && i + 7 < bytes.length) {
      const height = (bytes[i + 5] << 8) + bytes[i + 6];
      const width = (bytes[i + 7] << 8) + bytes[i + 8];
      if (width > 0 && height > 0) return { width, height };
    }
    i += 2 + len;
  }
  return null;
}

/**
 * @param {Uint8Array} bytes
 * @returns {number|null} 1–8 或 null
 */
export function readExifOrientationFromBytes(bytes) {
  if (!bytes || bytes.length < 4) return null;
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = bytes[i + 1];
    if (marker === 0xd9) break;
    const len = (bytes[i + 2] << 8) + bytes[i + 3];
    if (len < 2 || i + 2 + len > bytes.length) break;
    if (marker === 0xe1 && i + 12 < bytes.length) {
      const exif = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
      if (exif !== 'Exif') return null;
      const tiff = i + 10;
      const little = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49;
      const big = bytes[tiff] === 0x4d && bytes[tiff + 1] === 0x4d;
      if (!little && !big) return null;
      const read16 = (off) =>
        little ? bytes[off] | (bytes[off + 1] << 8) : (bytes[off] << 8) | bytes[off + 1];
      const read32 = (off) =>
        little
          ? bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16) | (bytes[off + 3] << 24)
          : (bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3];
      const ifd0 = tiff + read32(tiff + 4);
      if (ifd0 + 2 > bytes.length) return null;
      const n = read16(ifd0);
      for (let t = 0; t < n; t += 1) {
        const ent = ifd0 + 2 + t * 12;
        if (ent + 12 > bytes.length) break;
        const tag = read16(ent);
        if (tag === 0x0112) {
          const val = read16(ent + 8);
          if (val >= 1 && val <= 8) return val;
          return 1;
        }
      }
      return 1;
    }
    i += 2 + len;
  }
  return null;
}

function humanFormatMessage(file, kind) {
  const name = file?.name || '照片';
  if (kind === 'unsupported' || kind === 'other_image') {
    return new ConstructionReportPhotoError(
      'unsupported_format',
      `「${name}」不是支援的照片格式。請改用 JPG、PNG、HEIC（iPhone 原圖）或 WebP，再試一次。`,
    );
  }
  return null;
}

function isLikelyTransientCompressionError(err) {
  const msg = String(err?.message || err || '');
  return /worker|Worker|memory|Memory|abort|Abort|busy/i.test(msg);
}

function getPiexif() {
  return typeof globalThis !== 'undefined' ? globalThis.piexif : null;
}

function uint8ToJpegDataUrl(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:image/jpeg;base64,${btoa(binary)}`;
}

function dataUrlToUint8Array(dataUrl) {
  const base64 = dataUrl.split(',')[1] || '';
  const raw = atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) arr[i] = raw.charCodeAt(i);
  return arr;
}

/**
 * 從來源 JPEG 讀取拍攝時間（供重編碼後寫回 EXIF）。
 * @param {Uint8Array} bytes
 * @returns {{ dateTimeOriginal: string, orientation: number } | null}
 */
export function extractJpegShootingExif(bytes) {
  if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const piexif = getPiexif();
  if (!piexif) return null;
  try {
    const exifObj = piexif.load(uint8ToJpegDataUrl(bytes));
    const dateTimeOriginal =
      exifObj.Exif?.[piexif.ExifIFD.DateTimeOriginal] || exifObj['0th']?.[piexif.ImageIFD.DateTime] || null;
    const orientation = exifObj['0th']?.[piexif.ImageIFD.Orientation] || 1;
    if (!dateTimeOriginal) return { dateTimeOriginal: null, orientation };
    return { dateTimeOriginal, orientation };
  } catch {
    return null;
  }
}

/**
 * canvas 輸出後寫回 DateTimeOriginal，並將 Orientation 設為 1（像素已由 createImageBitmap 轉正）。
 * @param {File|Blob} encodedFile
 * @param {{ dateTimeOriginal?: string | null }} captureMeta
 */
export async function applyShootingExifToJpegFile(encodedFile, captureMeta) {
  if (!captureMeta?.dateTimeOriginal) return encodedFile;
  const piexif = getPiexif();
  if (!piexif) return encodedFile;
  const bytes = new Uint8Array(await encodedFile.arrayBuffer());
  const exifObj = { '0th': {}, Exif: {}, GPS: {}, '1st': {}, thumbnail: null };
  exifObj['0th'][piexif.ImageIFD.Orientation] = 1;
  exifObj['0th'][piexif.ImageIFD.DateTime] = captureMeta.dateTimeOriginal;
  exifObj.Exif[piexif.ExifIFD.DateTimeOriginal] = captureMeta.dateTimeOriginal;
  const exifBytes = piexif.dump(exifObj);
  const outDataUrl = piexif.insert(exifBytes, uint8ToJpegDataUrl(bytes));
  const outBytes = dataUrlToUint8Array(outDataUrl);
  const blob = new Blob([outBytes], { type: 'image/jpeg' });
  return outputFileFromBlob(blob, encodedFile);
}

/** @param {File|Blob} file */
export function readShootingExifFromJpegFile(file) {
  return file.arrayBuffer().then((ab) => extractJpegShootingExif(new Uint8Array(ab)));
}

function outputFileFromBlob(blob, sourceFile) {
  const base = String(sourceFile?.name || 'photo.jpg').replace(/\.[^.]+$/, '') || 'photo';
  const outName = `${base}.jpg`;
  const lastModified = typeof sourceFile?.lastModified === 'number' ? sourceFile.lastModified : Date.now();
  try {
    return new File([blob], outName, { type: 'image/jpeg', lastModified });
  } catch {
    blob.name = outName;
    return blob;
  }
}

async function loadHtmlImageFromFile(file) {
  if (typeof URL === 'undefined' || typeof Image === 'undefined') {
    throw new Error('Image element fallback unavailable');
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Image element decode failed'));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * 在 canvas 上依 EXIF orientation（2–8）繪製；canvas 尺寸應為縮放後的「顯示」寬高。
 * @param {CanvasRenderingContext2D} ctx
 * @param {HTMLImageElement} img
 * @param {number} orientation
 * @param {number} canvasWidth
 * @param {number} canvasHeight
 */
export function drawImageWithExifOrientation(ctx, img, orientation, canvasWidth, canvasHeight) {
  const o = Number(orientation) || 1;
  ctx.save();
  switch (o) {
    case 2:
      ctx.translate(canvasWidth, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(img, 0, 0, canvasWidth, canvasHeight);
      break;
    case 3:
      ctx.translate(canvasWidth, canvasHeight);
      ctx.rotate(Math.PI);
      ctx.drawImage(img, 0, 0, canvasWidth, canvasHeight);
      break;
    case 4:
      ctx.translate(0, canvasHeight);
      ctx.scale(1, -1);
      ctx.drawImage(img, 0, 0, canvasWidth, canvasHeight);
      break;
    case 5:
      ctx.rotate(0.5 * Math.PI);
      ctx.scale(1, -1);
      ctx.drawImage(img, 0, 0, canvasHeight, canvasWidth);
      break;
    case 6:
      ctx.rotate(0.5 * Math.PI);
      ctx.translate(0, -canvasHeight);
      ctx.drawImage(img, 0, 0, canvasHeight, canvasWidth);
      break;
    case 7:
      ctx.rotate(0.5 * Math.PI);
      ctx.translate(canvasWidth, -canvasHeight);
      ctx.scale(-1, 1);
      ctx.drawImage(img, 0, 0, canvasHeight, canvasWidth);
      break;
    case 8:
      ctx.rotate(-0.5 * Math.PI);
      ctx.translate(-canvasWidth, 0);
      ctx.drawImage(img, 0, 0, canvasHeight, canvasWidth);
      break;
    default:
      ctx.drawImage(img, 0, 0, canvasWidth, canvasHeight);
  }
  ctx.restore();
}

/**
 * WebKit／舊版 WebView 備援：HTMLImageElement + EXIF 方向手動轉正（可測、非實機保證）。
 * @param {File|Blob} file
 * @param {{ quality?: number, maxLongEdge?: number, orientation?: number }} [options]
 */
export async function encodeConstructionReportPhotoViaImageElement(file, options = {}) {
  const quality = options.quality ?? CONSTRUCTION_REPORT_PHOTO_JPEG_QUALITY;
  const maxLongEdge = options.maxLongEdge ?? CONSTRUCTION_REPORT_PHOTO_MAX_LONG_EDGE;
  const orientation = options.orientation ?? 1;
  const img = await loadHtmlImageFromFile(file);
  const natW = Math.max(1, img.naturalWidth || img.width || 1);
  const natH = Math.max(1, img.naturalHeight || img.height || 1);
  const disp = displayDimensionsForOrientation(natW, natH, orientation);
  const { width, height } = computeScaledDimensions(disp.width, disp.height, maxLongEdge);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('canvas 2d unavailable');
  if (orientation === 1) {
    ctx.drawImage(img, 0, 0, width, height);
  } else {
    drawImageWithExifOrientation(ctx, img, orientation, width, height);
  }
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('JPEG encode failed'))),
      'image/jpeg',
      quality,
    );
  });
  return outputFileFromBlob(blob, file);
}

/**
 * 單次 canvas JPEG（0.82），不走 browser-image-compression 的「輸出大於原檔則降 quality」迴圈。
 * createImageBitmap 會套用 EXIF 方向；失敗時改 Image + EXIF 手動轉正。
 * @param {File|Blob} file
 * @param {{ quality?: number, maxLongEdge?: number, forceImageElementFallback?: boolean }} [options]
 * @returns {Promise<File|Blob>}
 */
export async function encodeConstructionReportPhotoToJpeg(file, options = {}) {
  const quality = options.quality ?? CONSTRUCTION_REPORT_PHOTO_JPEG_QUALITY;
  const maxLongEdge = options.maxLongEdge ?? CONSTRUCTION_REPORT_PHOTO_MAX_LONG_EDGE;
  let orientation = 1;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    orientation = readExifOrientationFromBytes(bytes) || 1;
  } catch {
    orientation = 1;
  }

  const useBitmap =
    !options.forceImageElementFallback && typeof createImageBitmap === 'function';
  if (useBitmap) {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const { width, height } = computeScaledDimensions(bitmap.width, bitmap.height, maxLongEdge);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) throw new Error('canvas 2d unavailable');
        ctx.drawImage(bitmap, 0, 0, width, height);
        const blob = await new Promise((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('JPEG encode failed'))),
            'image/jpeg',
            quality,
          );
        });
        return outputFileFromBlob(blob, file);
      } finally {
        bitmap.close();
      }
    } catch (e) {
      console.warn('[GB-90] createImageBitmap 失敗，改用 Image 備援', e);
    }
  }

  return encodeConstructionReportPhotoViaImageElement(file, { quality, maxLongEdge, orientation });
}

/**
 * @param {File} file
 * @param {{
 *   shouldCompress?: boolean,
 *   encodeToJpeg?: (file: File) => Promise<File|Blob>,
 *   readBytes?: (file: File) => Promise<Uint8Array>,
 * }} [opts]
 * @returns {Promise<File|Blob>}
 */
export async function prepareConstructionReportPhoto(file, opts = {}) {
  const shouldCompress = opts.shouldCompress !== false;
  if (!file) {
    throw new ConstructionReportPhotoError('no_file', '請選擇至少一張照片。');
  }
  if (!shouldCompress) return file;

  const kind = classifyConstructionReportImageFile(file);
  const formatErr = humanFormatMessage(file, kind);
  if (formatErr) throw formatErr;

  const readBytes =
    opts.readBytes ||
    (async (f) => new Uint8Array(await f.arrayBuffer()));
  const bytes = await readBytes(file);
  const orientation = readExifOrientationFromBytes(bytes) || 1;
  const shootingExif = kind === 'jpeg' ? extractJpegShootingExif(bytes) : null;

  if (kind === 'jpeg') {
    const raw = readJpegDimensionsFromBytes(bytes);
    if (raw) {
      const disp = displayDimensionsForOrientation(raw.width, raw.height, orientation);
      if (shouldPassthroughJpeg(disp, orientation)) {
        return file;
      }
    }
  }

  const encodeToJpeg =
    opts.encodeToJpeg ||
    (async (f) => {
      const encoded = await encodeConstructionReportPhotoToJpeg(f);
      return applyShootingExifToJpegFile(encoded, shootingExif);
    });

  try {
    return await encodeToJpeg(file);
  } catch (e1) {
    if (isLikelyTransientCompressionError(e1)) {
      console.warn('[GB-90] 照片編碼失敗，重試一次', e1);
      try {
        return await encodeToJpeg(file);
      } catch (e2) {
        e1 = e2;
      }
    }
    const transient = isLikelyTransientCompressionError(e1);
    let hint = '請換一張或稍後再試；失敗時已填內容與照片會留在本機。';
    if (kind === 'heic') {
      hint =
        '若您用的是電腦版瀏覽器，可能無法直接讀 HEIC。請在手機相簿先「儲存成 JPG」或改用 iPhone／Android 的 LINE 內建相簿選圖再試。';
    }
    throw new ConstructionReportPhotoError(
      kind === 'heic' ? 'heic_convert_failed' : 'compress_failed',
      `照片「${file.name}」處理失敗：${e1?.message || '未知錯誤'}。${hint}`,
      { cause: e1, transient },
    );
  }
}

/** 舊版極速回報壓縮（僅測試／對照用，正式上傳請勿呼叫） */
export function buildLegacyReportV3CompressionOptions() {
  return { ...LEGACY_REPORT_V3_COMPRESS_OPTIONS, useWebWorker: true };
}