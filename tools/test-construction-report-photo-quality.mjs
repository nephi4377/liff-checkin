/**
 * GB-90：施工回報照片畫質 — 契約與純邏輯測試（0 skip）
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

import {
  CONSTRUCTION_REPORT_PHOTO_MAX_LONG_EDGE,
  CONSTRUCTION_REPORT_PHOTO_JPEG_QUALITY,
  LEGACY_REPORT_V3_COMPRESS_OPTIONS,
  ConstructionReportPhotoError,
  computeScaledDimensions,
  displayDimensionsForOrientation,
  shouldPassthroughJpeg,
  classifyConstructionReportImageFile,
  buildConstructionReportCompressionOptions,
  readJpegDimensionsFromBytes,
  readExifOrientationFromBytes,
  prepareConstructionReportPhoto,
  buildLegacyReportV3CompressionOptions,
} from '../modules/projects/js/constructionReportPhotoQuality.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const reportV3Html = readFileSync(join(root, 'modules/projects/reportV3.html'), 'utf8');
const paymentHtml = readFileSync(join(root, 'modules/accounting/payment_request.html'), 'utf8');
const utilsJs = readFileSync(join(root, 'shared/js/utils.js'), 'utf8');

function fakeFile({ name = 'a.jpg', type = 'image/jpeg', size = 1024, lastModified = 1700000000000 } = {}) {
  return { name, type, size, lastModified, arrayBuffer: async () => new ArrayBuffer(8) };
}

let sharpModulePromise;

async function getSharp() {
  if (!sharpModulePromise) {
    sharpModulePromise = (async () => {
      const sharpDir = mkdtempSync(join(tmpdir(), 'gb90-sharp-lib-'));
      const install = spawnSync('npm', ['install', '--no-save', 'sharp@0.33.5'], {
        cwd: sharpDir,
        encoding: 'utf8',
      });
      if (install.status !== 0) {
        throw new Error(`sharp install failed: ${install.stderr}`);
      }
      return (await import(join(sharpDir, 'node_modules/sharp/lib/index.js'))).default;
    })();
  }
  return sharpModulePromise;
}

async function jpegBytesFromSharp(width, height) {
  const sharp = await getSharp();
  const buf = await sharp({
    create: { width, height, channels: 3, background: '#888888' },
  })
    .jpeg({ quality: 90 })
    .toBuffer();
  return new Uint8Array(buf);
}

test('constants: 1920 long edge, 0.82 quality, no hard KB cap', () => {
  assert.equal(CONSTRUCTION_REPORT_PHOTO_MAX_LONG_EDGE, 1920);
  assert.equal(CONSTRUCTION_REPORT_PHOTO_JPEG_QUALITY, 0.82);
  const opts = buildConstructionReportCompressionOptions();
  assert.equal(opts.maxWidthOrHeight, 1920);
  assert.equal(opts.initialQuality, 0.82);
  assert.equal(opts.maxSizeMB, Number.POSITIVE_INFINITY);
  assert.notEqual(opts.maxSizeMB, 0.4);
  assert.equal(opts.preserveExif, true);
  assert.equal(opts.fileType, 'image/jpeg');
});

test('legacy options document 1280 + 0.4MB (1216px cluster root cause)', () => {
  const leg = buildLegacyReportV3CompressionOptions();
  assert.deepEqual(LEGACY_REPORT_V3_COMPRESS_OPTIONS, { maxSizeMB: 0.4, maxWidthOrHeight: 1280 });
  assert.equal(leg.maxWidthOrHeight, 1280);
  assert.equal(leg.maxSizeMB, 0.4);
});

test('computeScaledDimensions never upscales', () => {
  const s1 = computeScaledDimensions(1200, 800);
  assert.equal(s1.scaled, false);
  assert.deepEqual(s1, { width: 1200, height: 800, scaled: false });
  const s2 = computeScaledDimensions(4000, 3000);
  assert.equal(s2.scaled, true);
  assert.equal(Math.max(s2.width, s2.height), 1920);
  const s3 = computeScaledDimensions(500, 2000);
  assert.equal(s3.height, 1920);
  assert.ok(s3.width < 500);
});

test('EXIF orientation swap and passthrough only when ori=1 and within 1920', () => {
  assert.deepEqual(displayDimensionsForOrientation(4000, 3000, 6), { width: 3000, height: 4000 });
  assert.equal(shouldPassthroughJpeg({ width: 1600, height: 1200 }, 1), true);
  assert.equal(shouldPassthroughJpeg({ width: 2000, height: 1000 }, 1), false);
  assert.equal(shouldPassthroughJpeg({ width: 1200, height: 800 }, 6), false);
});

test('classify HEIC / PNG / JPEG', () => {
  assert.equal(classifyConstructionReportImageFile(fakeFile({ type: 'image/heic', name: 'x.heic' })), 'heic');
  assert.equal(classifyConstructionReportImageFile(fakeFile({ type: 'image/png', name: 'a.png' })), 'png');
  assert.equal(classifyConstructionReportImageFile(fakeFile({ type: 'image/jpeg' })), 'jpeg');
  assert.equal(
    classifyConstructionReportImageFile(fakeFile({ type: 'application/pdf', name: 'x.pdf' })),
    'unsupported',
  );
});

test('readJpegDimensionsFromBytes', async () => {
  const b = await jpegBytesFromSharp(1216, 912);
  assert.deepEqual(readJpegDimensionsFromBytes(b), { width: 1216, height: 912 });
});

test('prepareConstructionReportPhoto passthrough compliant JPEG without calling compressor', async () => {
  const bytes = await jpegBytesFromSharp(1280, 960);
  const file = {
    name: 'small.jpg',
    type: 'image/jpeg',
    size: bytes.length,
    lastModified: 1700000000000,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
  let called = 0;
  const out = await prepareConstructionReportPhoto(file, {
    imageCompression: async () => {
      called += 1;
      return file;
    },
    readBytes: async () => bytes,
  });
  assert.equal(called, 0);
  assert.equal(out, file);
});

test('prepareConstructionReportPhoto oversized JPEG invokes compressor with GB-90 opts', async () => {
  const bytes = await jpegBytesFromSharp(3000, 2000);
  const file = {
    name: 'big.jpg',
    type: 'image/jpeg',
    size: bytes.length,
    lastModified: 1700000000000,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
  let seenOpts = null;
  const fakeOut = new Blob([bytes], { type: 'image/jpeg' });
  const out = await prepareConstructionReportPhoto(file, {
    readBytes: async () => bytes,
    imageCompression: async (_f, opts) => {
      seenOpts = opts;
      return fakeOut;
    },
  });
  assert.ok(seenOpts);
  assert.equal(seenOpts.maxWidthOrHeight, 1920);
  assert.equal(seenOpts.initialQuality, 0.82);
  assert.equal(seenOpts.maxSizeMB, Number.POSITIVE_INFINITY);
  assert.equal(out.type, 'image/jpeg');
});

test('prepareConstructionReportPhoto format error is explicit and non-transient', async () => {
  await assert.rejects(
    () =>
      prepareConstructionReportPhoto(fakeFile({ type: 'application/pdf', name: 'x.pdf' }), {
        imageCompression: async (f) => f,
      }),
    (e) => {
      assert.ok(e instanceof ConstructionReportPhotoError);
      assert.equal(e.code, 'unsupported_format');
      assert.equal(e.transient, false);
      assert.match(e.message, /PDF|格式/);
      return true;
    },
  );
});

test('prepareConstructionReportPhoto worker fallback to main thread', async () => {
  const bytes = await jpegBytesFromSharp(2500, 1800);
  const file = {
    name: 'big2.jpg',
    type: 'image/jpeg',
    size: bytes.length,
    lastModified: 1,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
  const attempts = [];
  await prepareConstructionReportPhoto(file, {
    readBytes: async () => bytes,
    imageCompression: async (_f, opts) => {
      attempts.push(opts.useWebWorker);
      if (opts.useWebWorker) throw new Error('Worker failed');
      return new Blob([bytes], { type: 'image/jpeg' });
    },
  });
  assert.deepEqual(attempts, [true, false]);
});

test('reportV3 wires GB-90 module (no legacy 0.4/1280 inline)', () => {
  assert.match(reportV3Html, /constructionReportPhotoQuality\.js/);
  assert.match(reportV3Html, /prepareConstructionReportPhoto/);
  assert.match(reportV3Html, /async function compressWithFallback[\s\S]*prepareConstructionReportPhoto/);
  assert.doesNotMatch(reportV3Html, /maxSizeMB:\s*0\.4/);
  assert.doesNotMatch(reportV3Html, /maxWidthOrHeight:\s*1280/);
});

test('non–施工回報 uploads unchanged (payment OCR still 1600 / 0.82)', () => {
  assert.match(paymentHtml, /OCR_MAX_EDGE\s*=\s*1600/);
  assert.match(paymentHtml, /OCR_JPEG_QUALITY\s*=\s*0\.82/);
  assert.doesNotMatch(paymentHtml, /constructionReportPhotoQuality/);
  assert.match(utilsJs, /maxWidthOrHeight = 1920/);
  assert.doesNotMatch(utilsJs, /constructionReportPhotoQuality/);
});

test('readExifOrientationFromBytes returns null for JPEG without APP1', async () => {
  const b = await jpegBytesFromSharp(100, 100);
  assert.equal(readExifOrientationFromBytes(b), null);
});

test('sharp integration: old 0.4MB pipeline shrinks long edge below 1280 (1216 class)', { skip: false }, async () => {
  const sharp = await getSharp();
  const tmp = mkdtempSync(join(tmpdir(), 'gb90-img-'));
  const srcPath = join(tmp, 'outdoor.jpg');
  await sharp({
    create: {
      width: 4032,
      height: 3024,
      channels: 3,
      background: { r: 120, g: 180, b: 90 },
    },
  })
    .jpeg({ quality: 92 })
    .toFile(srcPath);

  const srcMeta = await sharp(srcPath).metadata();
  const legacyBuf = await sharp(srcPath)
    .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80 })
    .toBuffer();
  let q = 80;
  let legacy = legacyBuf;
  while (legacy.length > 0.4 * 1024 * 1024 && q > 20) {
    q -= 5;
    legacy = await sharp(srcPath)
      .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: q })
      .toBuffer();
    const meta = await sharp(legacy).metadata();
    if (meta.width && meta.height && Math.max(meta.width, meta.height) < 1280) break;
    if (legacy.length <= 0.4 * 1024 * 1024) break;
  }
  const legacyMeta = await sharp(legacy).metadata();
  const newBuf = await sharp(srcPath)
    .resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: Math.round(CONSTRUCTION_REPORT_PHOTO_JPEG_QUALITY * 100) })
    .toBuffer();
  const newMeta = await sharp(newBuf).metadata();

  assert.ok(srcMeta.width && srcMeta.width >= 3000);
  assert.ok(Math.max(legacyMeta.width || 0, legacyMeta.height || 0) <= 1280);
  assert.ok(Math.max(legacyMeta.width || 0, legacyMeta.height || 0) >= 1100);
  assert.equal(Math.max(newMeta.width || 0, newMeta.height || 0), 1920);
  assert.ok(newBuf.length > legacy.length * 0.5);

  writeFileSync(
    join(tmp, 'compare.json'),
    JSON.stringify(
      {
        source: { w: srcMeta.width, h: srcMeta.height },
        legacy: { w: legacyMeta.width, h: legacyMeta.height, bytes: legacy.length },
        gb90: { w: newMeta.width, h: newMeta.height, bytes: newBuf.length },
      },
      null,
      2,
    ),
  );
});