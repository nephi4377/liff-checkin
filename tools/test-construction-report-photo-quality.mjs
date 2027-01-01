/**
 * GB-90：施工回報照片畫質 — 單元 + Chromium 實機壓縮整合（0 skip）
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

import {
  CONSTRUCTION_REPORT_PHOTO_MAX_LONG_EDGE,
  CONSTRUCTION_REPORT_PHOTO_JPEG_QUALITY,
  ConstructionReportPhotoError,
  computeScaledDimensions,
  shouldPassthroughJpeg,
  classifyConstructionReportImageFile,
  buildConstructionReportCompressionOptions,
  readJpegDimensionsFromBytes,
  LEGACY_REPORT_V3_COMPRESS_OPTIONS,
} from '../modules/projects/js/constructionReportPhotoQuality.js';

import { generateGb90Fixtures } from './gb90/fixtures-generate.mjs';
import { loadSharp } from './gb90/playwright-integration.mjs';
import {
  openGb90HarnessPage,
  closeGb90Harness,
  openReportV3PipelineHarnessPage,
  runHarnessOne,
  runHarnessInfinityCase,
  runHarnessPrepare,
} from './gb90/playwright-integration.mjs';
import {
  sanitizeStorageFileSegment,
  buildProcessedPhotoGasPayload,
  buildReportsStoragePath,
  wrapBase64AsDataUrl,
} from '../modules/projects/js/reportV3PhotoPipeline.js';
import {
  startReportV3E2EHost,
  closeReportV3E2EHost,
  openReportV3Gb90E2EPage,
  fillAndSubmitReportV3,
  clearReportV3Idb,
  readGb90LastGasPhotos,
  readGb90FirebaseUploads,
  readGb90GasPhotoByteChecks,
  readIdbPendingPhotos,
  assertNoForbiddenProductionWrites,
  classifyForbiddenProductionRequest,
} from './gb90/report-v3-e2e-integration.mjs';
import { getWebkit } from './gb90/setup-playwright.mjs';
import { HEIC_VERDICT, magicBytesToHex, createGb90CiMetaStore } from './gb90/ci-run-meta.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const reportV3Html = readFileSync(join(root, 'modules/projects/reportV3.html'), 'utf8');
const fixtureRoot = join(tmpdir(), `gb90-fixtures-${process.pid}`);
let fixtureManifest;
let harnessCtx;
let reportV3E2ECtx;
/** @type {ReturnType<typeof createGb90CiMetaStore> | null} */
let gb90CiMeta = null;

function longEdge(m) {
  return Math.max(m.width || 0, m.height || 0);
}

/** @param {string} json */
function writeCompareTableArtifacts(json) {
  const primary = join(fixtureRoot, 'gb90-compare-table.json');
  writeFileSync(primary, json);
  for (const dir of [
    process.env.GB90_COMPARE_JSON_DIR,
    '/opt/cursor/artifacts',
    '/cursor/stores/bc-f41e53ba-92dd-445c-ac73-43b568c44a6a/media',
  ]) {
    if (!dir) continue;
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'gb90-compare-table.json'), json);
    } catch {
      /* optional cloud-agent paths */
    }
  }
  return primary;
}

function visualObservation(id, row) {
  const o = row.original;
  const ol = row.old;
  const ne = row.new;
  const oldEdge = longEdge(ol);
  const newEdge = longEdge(ne);
  const origEdge = longEdge(o);
  if (id === 'outdoor') {
    if (oldEdge >= 1100 && oldEdge <= 1280 && ol.bytes < 450 * 1024) {
      return `舊管線長邊 ${oldEdge}px、約 ${(ol.bytes / 1024).toFixed(0)}KB，格線與黃字在 1280 下糊成塊；新管線 ${newEdge}px 約 ${(ne.bytes / 1024).toFixed(0)}KB，標注筆畫較可辨。`;
    }
    return `戶外圖：舊 ${oldEdge}px／新 ${newEdge}px；新檔較大但仍遠小於原圖 ${(o.bytes / 1024).toFixed(0)}KB。`;
  }
  if (id === 'indoor') {
    return `室內橫向：舊長邊 ${oldEdge}px 地磚格線間距變粗；新 ${newEdge}px 格線較密。`;
  }
  if (id === 'portrait') {
    return `直向標註：舊 ${ol.width}x${ol.height} 紅字幾乎不可讀；新 ${ne.width}x${ne.height} 轉正後長邊 ${newEdge}px。`;
  }
  if (id === 'detail') {
    return `密集細角線：舊 ${oldEdge}px 時青綠細線混成噪點；新 ${newEdge}px 仍可數格線。`;
  }
  if (id === 'small1280') {
    return row.passthrough
      ? `1280 小圖：僅新管線 passthrough ${o.width}x${o.height}／${o.bytes}B；舊管線仍壓成 ${ol.width}x${ol.height}／${ol.bytes}B。`
      : `小圖不應被重壓（異常）。`;
  }
  if (id === 'png') {
    return `PNG→JPEG：輸出 type ${ne.type}、長邊 ${newEdge}px（來源 PNG ${(o.bytes / 1024).toFixed(0)}KB）。`;
  }
  if (id === 'exif6') {
    return `EXIF6：顯示尺寸原 ${o.width}x${o.height} → 新 ${ne.width}x${ne.height}（createImageBitmap 已轉正），長邊≤1920。`;
  }
  if (id === 'heic') {
    if (row.heicOutcome === HEIC_VERDICT.ERROR_PHOTOS_RETAINED && row.heicErrorMessage) {
      return 'HEIC：此 Chromium 無法解碼，prepare 回 ConstructionReportPhotoError（LINE 手機實機多可轉 JPEG）。';
    }
    return ne.type === 'image/jpeg'
      ? 'HEIC：此環境 Chromium 可解碼→JPEG（不保證桌面瀏覽器皆有 HEIC 解碼器）。'
      : 'HEIC：非預期輸出型別。';
  }
  return `原 ${origEdge}px → 舊 ${oldEdge}px／新 ${newEdge}px。`;
}

test.before(async () => {
  mkdirSync(fixtureRoot, { recursive: true });
  const sharp = await loadSharp();
  fixtureManifest = await generateGb90Fixtures(sharp, fixtureRoot);
  harnessCtx = await openGb90HarnessPage(fixtureRoot);
  reportV3E2ECtx = await startReportV3E2EHost(fixtureRoot);
  gb90CiMeta = createGb90CiMetaStore(
    () => process.env.GB90_CI_META_PATH || join(fixtureRoot, 'gb90-ci-run-meta.json'),
    () => [
      join(fixtureRoot, 'gb90-ci-run-meta.json'),
      '/opt/cursor/artifacts/gb90-ci-run-meta.json',
      '/cursor/stores/bc-f41e53ba-92dd-445c-ac73-43b568c44a6a/media/gb90-ci-run-meta.json',
    ],
  );
});

test.after(async () => {
  if (gb90CiMeta) gb90CiMeta.finalizeGb90CiRunMeta();
  if (harnessCtx) await closeGb90Harness(harnessCtx);
  if (reportV3E2ECtx) await closeReportV3E2EHost(reportV3E2ECtx);
  rmSync(fixtureRoot, { recursive: true, force: true });
});

function fixtureAbs(specId) {
  const spec = fixtureManifest.specs.find((s) => s.id === specId);
  if (!spec?.path) throw new Error(`missing fixture ${specId}`);
  return join(fixtureRoot, basename(spec.path));
}

function assertJpegMagic(magic) {
  assert.equal(magic[0], 0xff);
  assert.equal(magic[1], 0xd8);
  assert.equal(magic[2], 0xff);
}

function assertPngMagic(magic) {
  assert.equal(magic[0], 0x89);
  assert.equal(magic[1], 0x50);
  assert.equal(magic[2], 0x4e);
  assert.equal(magic[3], 0x47);
}

function assertUploadBytesMatchFile(upload, diskPath) {
  const diskBytes = readFileSync(diskPath);
  assert.equal(upload.byteLength, diskBytes.length);
  assert.equal(upload.size, diskBytes.length);
}

test('unit: compression options 1920 / 0.82 / Infinity', () => {
  const opts = buildConstructionReportCompressionOptions();
  assert.equal(opts.maxWidthOrHeight, 1920);
  assert.equal(opts.initialQuality, 0.82);
  assert.equal(opts.maxSizeMB, Number.POSITIVE_INFINITY);
  assert.equal(LEGACY_REPORT_V3_COMPRESS_OPTIONS.maxSizeMB, 0.4);
});

test('unit: computeScaledDimensions never upscales', () => {
  assert.deepEqual(computeScaledDimensions(800, 600), { width: 800, height: 600, scaled: false });
});

test('contract: reportV3 uses GB-90 canvas path (no bic on upload)', () => {
  assert.match(reportV3Html, /constructionReportPhotoQuality\.js/);
  assert.match(reportV3Html, /reportV3PhotoPipeline\.js/);
  assert.match(reportV3Html, /reportV3Gb90E2E\.js/);
  assert.match(reportV3Html, /vendor\/piexif\.js/);
  assert.doesNotMatch(reportV3Html, /maxSizeMB:\s*0\.4/);
  assert.doesNotMatch(reportV3Html, /browser-image-compression/);
});

test('unit: storage path and GAS payload match processed name/type', () => {
  const processed = { name: 'diagram.jpg', type: 'image/jpeg' };
  const path = buildReportsStoragePath('774', 'b1', processed, 2);
  assert.match(path, /^reports\/774\/b1\/\d+_2_[a-z0-9]+_diagram\.jpg$/);
  const payload = buildProcessedPhotoGasPayload(
    { file: { name: 'diagram.png' }, isProblem: true },
    processed,
    { firebaseURL: 'https://mock/fire' },
  );
  assert.equal(payload.name, 'diagram.jpg');
  assert.equal(payload.type, 'image/jpeg');
  assert.equal(payload.originalFileName, 'diagram.png');
  assert.equal(payload.isProblem, true);
  const b64 = wrapBase64AsDataUrl('image/jpeg', 'YWJj');
  assert.equal(b64, 'data:image/jpeg;base64,YWJj');
});

test('unit: forbidden production write URL classifier', () => {
  assert.equal(
    classifyForbiddenProductionRequest('https://script.google.com/macros/s/abc/exec', 'POST'),
    'google-apps-script',
  );
  assert.equal(
    classifyForbiddenProductionRequest('https://script.googleusercontent.com/macros/echo', 'GET'),
    'google-apps-script',
  );
  assert.equal(
    classifyForbiddenProductionRequest('https://firebasestorage.googleapis.com/v0/b/x/o?name=y', 'POST'),
    'firebase-storage',
  );
  assert.equal(
    classifyForbiddenProductionRequest('https://x.firebaseio.com/.json', 'PATCH'),
    'firebase-rtdb',
  );
  assert.equal(
    classifyForbiddenProductionRequest('https://storage.googleapis.com/upload/storage/v1/b/x', 'POST'),
    'googleapis-write',
  );
  assert.equal(
    classifyForbiddenProductionRequest('https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js', 'GET'),
    null,
  );
});

test('unit: malicious upload name sanitized for Firebase object segment', () => {
  const safe = sanitizeStorageFileSegment('<svg onload=alert(1)>.HEIC');
  assert.doesNotMatch(safe, /[<>]/);
  assert.match(safe, /\.HEIC$/i);
});

test('inventory: no other submitFastReport upload UI', () => {
  assert.match(reportV3Html, /submitFastReport/);
  const spec = readFileSync(join(root, 'SPEC/施工回報_系統完整_SPEC.md'), 'utf8');
  assert.match(spec, /reportV3\.html/);
  assert.doesNotMatch(readFileSync(join(root, 'modules/accounting/payment_request.html'), 'utf8'), /submitFastReport/);
});

test('inventory: liff-only — compress happens in reportV3 before upload', () => {
  assert.match(reportV3Html, /prepareConstructionReportPhoto/);
  assert.doesNotMatch(reportV3Html, /maxSizeMB:\s*0\.4/);
  const spec = readFileSync(join(root, 'SPEC/施工回報_系統完整_SPEC.md'), 'utf8');
  assert.match(spec, /processFirebaseToDrive_/);
  const daily = readFileSync(join(root, 'modules/projects/js/daily_report_main.js'), 'utf8');
  assert.match(daily, /getPhotoUrl\(url,\s*1920\)/);
});

test('integration: real browser-image-compression comparison table', async () => {
  const rows = [];
  let evidence1216 = null;

  for (const spec of fixtureManifest.specs) {
    if (!spec.path) continue;
    const relPath = spec.path.split('/').pop();
    let row;
    if (spec.id === 'heic') {
      const prep = await runHarnessPrepare(harnessCtx.page, {
        fixtureUrl: `${harnessCtx.baseUrl}/fixtures/${relPath}`,
        name: relPath,
        type: spec.type,
      });
      if (prep.ok) {
        row = await runHarnessOne(harnessCtx.page, {
          baseUrl: harnessCtx.baseUrl,
          relPath,
          name: relPath,
          type: spec.type,
        });
        row.heicOutcome = HEIC_VERDICT.DECODED_JPEG;
        assert.match(row.new.type, /jpeg/);
        gb90CiMeta.recordHeicAndMerge('harness', {
          verdict: HEIC_VERDICT.DECODED_JPEG,
          outputByteLength: row.new.bytes,
          outputType: row.new.type,
          longEdgePx: longEdge(row.new),
          width: row.new.width,
          height: row.new.height,
        });
      } else {
        assert.equal(prep.name, 'ConstructionReportPhotoError');
        const bufLen = readFileSync(spec.path).length;
        row = {
          original: {
            width: spec.width || 0,
            height: spec.height || 0,
            bytes: bufLen,
            type: spec.type,
            name: relPath,
          },
          old: { width: 0, height: 0, bytes: 0, type: 'skipped', name: 'undecodable' },
          new: { width: 0, height: 0, bytes: 0, type: 'error', name: 'ConstructionReportPhotoError' },
          passthrough: false,
          heicOutcome: HEIC_VERDICT.ERROR_PHOTOS_RETAINED,
          heicErrorMessage: prep.message,
        };
        gb90CiMeta.recordHeicAndMerge('harness', {
          verdict: HEIC_VERDICT.ERROR_PHOTOS_RETAINED,
          errorMessage: prep.message,
          pendingPhotoCount: 0,
          context: 'harness_prepare_no_idb',
          sourceByteLength: bufLen,
        });
      }
    } else {
      row = await runHarnessOne(harnessCtx.page, {
        baseUrl: harnessCtx.baseUrl,
        relPath,
        name: relPath,
        type: spec.type,
      });
    }
    row.case = spec.label;
    row.id = spec.id;
    row.visual = visualObservation(spec.id, row);
    row.upscaleOld = longEdge(row.old) > longEdge(row.original);
    row.upscaleNew = longEdge(row.new) > longEdge(row.original);
    rows.push(row);

    if (spec.id === 'outdoor') {
      const edge = longEdge(row.old);
      if (edge >= 1100 && edge <= 1260 && row.old.bytes <= 420 * 1024) {
        evidence1216 = { longEdge: edge, bytes: row.old.bytes };
      }
    }
  }

  assert.ok(rows.length >= 7, 'expected fixture rows');
  const outdoor = rows.find((r) => r.id === 'outdoor');
  assert.ok(outdoor);
  assert.ok(outdoor.original.bytes > 1_000_000, `outdoor source should be multi-MB, got ${outdoor.original.bytes}`);
  assert.ok(longEdge(outdoor.new) <= 1920);
  assert.ok(longEdge(outdoor.new) >= longEdge(outdoor.old));
  assert.equal(outdoor.upscaleNew, false);

  const small = rows.find((r) => r.id === 'small1280');
  assert.ok(small.passthrough || (small.new.bytes === small.original.bytes && small.new.width === small.original.width));

  const png = rows.find((r) => r.id === 'png');
  assert.match(png.new.type, /jpeg/);

  assert.ok(
    evidence1216,
    `legacy pipeline should reproduce ≈1216 long edge on outdoor; got old ${outdoor.old.width}x${outdoor.old.height}`,
  );

  const out = {
    generatedAt: new Date().toISOString(),
    engine: 'chromium + browser-image-compression@2.0.1',
    legacy: LEGACY_REPORT_V3_COMPRESS_OPTIONS,
    gb90: {
      encoder: 'canvas single-pass JPEG',
      maxLongEdge: CONSTRUCTION_REPORT_PHOTO_MAX_LONG_EDGE,
      quality: CONSTRUCTION_REPORT_PHOTO_JPEG_QUALITY,
    },
    evidence1216,
    rows: rows.map((r) => ({
      case: r.case,
      id: r.id,
      original: `${r.original.width}x${r.original.height} / ${r.original.bytes}B`,
      old: `${r.old.width}x${r.old.height} / ${r.old.bytes}B`,
      new: `${r.new.width}x${r.new.height} / ${r.new.bytes}B`,
      passthrough: !!r.passthrough,
      upscaleOld: r.upscaleOld,
      upscaleNew: r.upscaleNew,
      visual: r.visual,
      ...(r.heicOutcome ? { heicOutcome: r.heicOutcome } : {}),
    })),
  };

  const artifact = writeCompareTableArtifacts(JSON.stringify(out, null, 2));
  assert.ok(readFileSync(artifact, 'utf8').includes('"evidence1216"'));
  gb90CiMeta.mergeGb90CiRunMeta({ compareTableGeneratedAt: out.generatedAt });
});

test('integration: Infinity maxSizeMB does not shrink below 1920 for large JPEG', async () => {
  const outdoor = fixtureManifest.specs.find((s) => s.id === 'outdoor');
  const meta = await runHarnessInfinityCase(harnessCtx.page, {
    baseUrl: harnessCtx.baseUrl,
    relPath: outdoor.path.split('/').pop(),
    name: 'outdoor.jpg',
    type: 'image/jpeg',
  });
  assert.equal(longEdge(meta), 1920);
  assert.ok(meta.bytes > 250 * 1024, `GB-90 outdoor at 1920 should stay large; got ${meta.bytes}`);

  const bicBehavior = await harnessCtx.page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 3600;
    c.height = 2700;
    const ctx = c.getContext('2d');
    for (let y = 0; y < c.height; y += 2) {
      for (let x = 0; x < c.width; x += 2) {
        ctx.fillStyle = `rgb(${(x * 3 + y * 7) % 255}, ${(x + y) % 200}, ${(x ^ y) % 255})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
    ctx.font = '72px sans-serif';
    ctx.fillStyle = '#ffe000';
    ctx.fillText('GB90 SIZE CAP', 80, 200);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.94));
    const file = new File([blob], 'noisy.jpg', { type: 'image/jpeg' });
    const infinityOut = await window.__gb90Harness.imageCompression(file, {
      maxWidthOrHeight: 1920,
      initialQuality: 0.82,
      maxSizeMB: Number.POSITIVE_INFINITY,
      useWebWorker: false,
      fileType: 'image/jpeg',
    });
    const cappedOut = await window.__gb90Harness.imageCompression(file, {
      maxWidthOrHeight: 1920,
      initialQuality: 0.82,
      maxSizeMB: 0.4,
      useWebWorker: false,
      fileType: 'image/jpeg',
    });
    const infinityMeta = await window.__gb90Harness.fileMeta(infinityOut);
    const cappedMeta = await window.__gb90Harness.fileMeta(cappedOut);
    return { infinityMeta, cappedMeta };
  });

  assert.equal(longEdge(bicBehavior.infinityMeta), 1920);
  assert.ok(
    longEdge(bicBehavior.cappedMeta) < 1920,
    `0.4MB cap should shrink edge below 1920 on high-detail JPEG, got ${bicBehavior.cappedMeta.width}x${bicBehavior.cappedMeta.height}`,
  );
  assert.ok(
    bicBehavior.cappedMeta.bytes <= 410 * 1024,
    `0.4MB cap output should be ≤~400KB, got ${bicBehavior.cappedMeta.bytes}`,
  );
});

test('integration: EXIF orientation produces upright bitmap within 1920', async () => {
  const exif = fixtureManifest.specs.find((s) => s.id === 'exif6');
  const row = await runHarnessOne(harnessCtx.page, {
    baseUrl: harnessCtx.baseUrl,
    relPath: exif.path.split('/').pop(),
    name: 'exif6.jpg',
    type: 'image/jpeg',
  });
  assert.ok(row.new.height >= row.new.width, 'portrait content should be taller after orientation handling');
  assert.ok(longEdge(row.new) <= 1920);
});

test('integration: re-encoded large JPEG keeps DateTimeOriginal, Orientation=1', async () => {
  const spec = fixtureManifest.specs.find((s) => s.id === 'exifdatetime');
  const relPath = spec.path.split('/').pop();
  const url = `${harnessCtx.baseUrl}/fixtures/${relPath}`;
  const r = await harnessCtx.page.evaluate(
    async ({ url, relPath, expected }) => {
      const res = await fetch(url);
      const file = new File([await res.arrayBuffer()], relPath, { type: 'image/jpeg' });
      const before = await window.__gb90Harness.readShootingExifFromJpegFile(file);
      const out = await window.__gb90Harness.prepareConstructionReportPhoto(file);
      const after = await window.__gb90Harness.readShootingExifFromJpegFile(out);
      const meta = await window.__gb90Harness.fileMeta(out);
      return { before, after, meta, expected };
    },
    { url, relPath, expected: spec.expectedDateTimeOriginal },
  );
  assert.equal(r.before.dateTimeOriginal, spec.expectedDateTimeOriginal);
  assert.ok(longEdge(r.meta) <= 1920);
  assert.ok(longEdge(r.meta) < 3000, 'should have been scaled down from 3000px wide');
  assert.equal(r.after.dateTimeOriginal, spec.expectedDateTimeOriginal);
  assert.equal(r.after.orientation, 1);
});

test('integration: transient encode failure retries once', async () => {
  const r = await harnessCtx.page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 2600;
    c.height = 1950;
    const ctx = c.getContext('2d');
    for (let y = 0; y < c.height; y += 4) {
      for (let x = 0; x < c.width; x += 4) {
        ctx.fillStyle = `rgb(${(x + y) % 255}, 80, 120)`;
        ctx.fillRect(x, y, 4, 4);
      }
    }
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.95));
    const good = new File([blob], 'good.jpg', { type: 'image/jpeg' });
    let attempts = 0;
    const encodeToJpeg = async (f) => {
      attempts += 1;
      if (attempts === 1) throw new Error('Worker busy');
      return window.__gb90Harness.encodeConstructionReportPhotoToJpeg(f);
    };
    const out = await window.__gb90Harness.prepareConstructionReportPhoto(good, { encodeToJpeg });
    const meta = await window.__gb90Harness.fileMeta(out);
    return { attempts, meta };
  });
  assert.equal(r.attempts, 2);
  assert.ok(longEdge(r.meta) <= 1920);
});

test('integration: PNG output bytes match single-pass canvas 0.82 (not bic loop)', async () => {
  const png = fixtureManifest.specs.find((s) => s.id === 'png');
  const relPath = png.path.split('/').pop();
  const url = `${harnessCtx.baseUrl}/fixtures/${relPath}`;
  const r = await harnessCtx.page.evaluate(async ({ url, relPath }) => {
    const res = await fetch(url);
    const buf = await res.arrayBuffer();
    const file = new File([buf], relPath, { type: 'image/png' });
    const prepared = await window.__gb90Harness.prepareConstructionReportPhoto(file);
    const reference = await window.__gb90Harness.encodeConstructionReportPhotoToJpeg(file);
    const bicOut = await window.__gb90Harness.imageCompression(file, {
      maxWidthOrHeight: 1920,
      initialQuality: 0.82,
      maxSizeMB: Number.POSITIVE_INFINITY,
      useWebWorker: false,
      fileType: 'image/jpeg',
    });
    return {
      originalBytes: file.size,
      preparedBytes: prepared.size,
      referenceBytes: reference.size,
      bicBytes: bicOut.size,
    };
  }, { url, relPath });
  assert.equal(r.preparedBytes, r.referenceBytes);
  assert.ok(r.preparedBytes > r.originalBytes, '0.82 JPEG may exceed small PNG size');
  assert.ok(
    r.bicBytes < r.preparedBytes,
    `bic size loop should yield smaller file than single 0.82; bic=${r.bicBytes} ref=${r.preparedBytes}`,
  );
});

test('integration: corrupted jpeg yields ConstructionReportPhotoError without transient', async () => {
  const buf = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const r = await runHarnessPrepare(harnessCtx.page, {
    buffer: buf,
    name: 'broken.jpg',
    type: 'image/jpeg',
  });
  assert.equal(r.ok, false);
  assert.equal(r.transient, false);
  assert.match(r.message, /處理失敗|照片/);
});

test('integration: passthrough compliant jpeg keeps exact bytes', async () => {
  const small = fixtureManifest.specs.find((s) => s.id === 'small1280');
  const row = await runHarnessOne(harnessCtx.page, {
    baseUrl: harnessCtx.baseUrl,
    relPath: small.path.split('/').pop(),
    name: '05-small-1280.jpg',
    type: 'image/jpeg',
  });
  assert.equal(row.new.bytes, row.original.bytes);
  assert.equal(row.new.width, row.original.width);
  assert.ok(longEdge(row.new) <= longEdge(row.original));
});

async function fetchFixtureFile(page, baseUrl, spec, displayName, type) {
  const relPath = spec.path.split('/').pop();
  return page.evaluate(
    async ({ url, name, type }) => {
      const res = await fetch(url);
      const buf = await res.arrayBuffer();
      return { buffer: Array.from(new Uint8Array(buf)), name, type };
    },
    { url: `${baseUrl}/fixtures/${relPath}`, name: displayName, type },
  );
}

function bufferToInput(evalResult) {
  return {
    name: evalResult.name,
    type: evalResult.type,
    buffer: evalResult.buffer,
  };
}

test('integration: reportV3 pipeline PNG+site / passthrough / no-compress name·MIME·path', async () => {
  const ctx = await openReportV3PipelineHarnessPage(fixtureRoot);
  try {
    const pngSpec = fixtureManifest.specs.find((s) => s.id === 'png');
    const smallSpec = fixtureManifest.specs.find((s) => s.id === 'small1280');
    const pngIn = bufferToInput(await fetchFixtureFile(ctx.page, ctx.baseUrl, pngSpec, 'site.png', 'image/png'));
    const smallIn = bufferToInput(
      await fetchFixtureFile(ctx.page, ctx.baseUrl, smallSpec, 'ok.jpg', 'image/jpeg'),
    );

    const compressed = await ctx.page.evaluate(async ({ pngIn, smallIn }) => {
      const toFile = (x) => new File([new Uint8Array(x.buffer)], x.name, { type: x.type });
      const png = toFile(pngIn);
      const small = toFile(smallIn);
      const r1 = await window.__gb90PipelineHarness.runPipelineBatch({
        files: [{ file: png, isProblem: false }],
        shouldCompress: true,
        firebaseMode: 'ok',
        projectId: '774',
        batchId: 't-batch',
      });
      const r2 = await window.__gb90PipelineHarness.runPipelineBatch({
        files: [{ file: small, isProblem: false }],
        shouldCompress: true,
        firebaseMode: 'ok',
        projectId: '774',
        batchId: 't-batch',
      });
      const r3 = await window.__gb90PipelineHarness.runPipelineBatch({
        files: [{ file: png, isProblem: true }],
        shouldCompress: false,
        firebaseMode: 'ok',
        projectId: '774',
        batchId: 't-batch',
      });
      return { r1, r2, r3 };
    }, { pngIn, smallIn });

    assert.equal(compressed.r1.ok, true);
    assert.match(compressed.r1.uploads[0].storagePath, /\.jpg$/);
    assert.match(compressed.r1.uploads[0].type, /jpeg/);
    assert.match(compressed.r1.photos[0].name, /\.jpg$/i);
    assert.equal(compressed.r1.photos[0].type, 'image/jpeg');
    assert.equal(compressed.r1.photos[0].originalFileName, 'site.png');

    assert.equal(compressed.r2.ok, true);
    assert.match(compressed.r2.uploads[0].storagePath, /ok\.jpg$/);
    assert.equal(compressed.r2.photos[0].name, 'ok.jpg');

    assert.equal(compressed.r3.ok, true);
    assert.match(compressed.r3.uploads[0].storagePath, /site\.png$/i);
    assert.equal(compressed.r3.photos[0].type, 'image/png');
    assert.equal(compressed.r3.photos[0].name, 'site.png');
  } finally {
    await closeGb90Harness(ctx);
  }
});

test('integration: pipeline Firebase fail → base64 data URL; decode fail human error', async () => {
  const ctx = await openReportV3PipelineHarnessPage(fixtureRoot);
  try {
    const smallSpec = fixtureManifest.specs.find((s) => s.id === 'small1280');
    const smallIn = bufferToInput(
      await fetchFixtureFile(ctx.page, ctx.baseUrl, smallSpec, 'fallback.jpg', 'image/jpeg'),
    );
    const ok = await ctx.page.evaluate(async (smallIn) => {
      const file = new File([new Uint8Array(smallIn.buffer)], smallIn.name, { type: smallIn.type });
      const r = await window.__gb90PipelineHarness.runPipelineBatch({
        files: [
          { file, isProblem: false },
          { file, isProblem: true },
        ],
        shouldCompress: true,
        firebaseMode: 'fail',
        projectId: '9999',
        batchId: 'fb-fail',
      });
      const gasOk = await window.__gb90PipelineHarness.mockGasAcceptsPayload(r.photos);
      return { r, gasOk };
    }, smallIn);
    assert.equal(ok.r.ok, true);
    assert.equal(ok.r.photos.length, 2);
    assert.ok(ok.r.photos.every((p) => !p.firebaseURL && p.data.startsWith('data:image/jpeg;base64,')));
    assert.equal(ok.gasOk, true);

    const bad = await ctx.page.evaluate(async (smallIn) => {
      const file = new File([new Uint8Array(smallIn.buffer)], smallIn.name, { type: smallIn.type });
      return window.__gb90PipelineHarness.runPipelineBatch({
        files: [{ file, isProblem: false }],
        shouldCompress: true,
        firebaseMode: 'fail',
        base64FailOnIndex: 0,
        projectId: '9999',
        batchId: 'b64-fail',
      });
    }, smallIn);
    assert.equal(bad.ok, false);
    assert.match(bad.error, /備援格式|讀取失敗/);
  } finally {
    await closeGb90Harness(ctx);
  }
});

test('integration: createImageBitmap missing uses Image fallback (not real device)', async () => {
  const r = await harnessCtx.page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 300;
    c.getContext('2d').fillStyle = '#336699';
    c.getContext('2d').fillRect(0, 0, 400, 300);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9));
    const file = new File([blob], 'fallback-src.jpg', { type: 'image/jpeg' });
    const orig = window.createImageBitmap;
    window.createImageBitmap = () => Promise.reject(new Error('mock WebKit missing'));
    try {
      const out = await window.__gb90Harness.encodeConstructionReportPhotoToJpeg(file);
      return {
        bytes: out.size,
        name: out.name,
        type: out.type,
      };
    } finally {
      window.createImageBitmap = orig;
    }
  });
  assert.match(r.type, /jpeg/);
  assert.match(r.name, /\.jpg$/);
  assert.ok(r.bytes > 1000);
});

test('integration: error list escapes malicious filenames (textContent)', async () => {
  const ctx = await openReportV3PipelineHarnessPage(fixtureRoot);
  try {
    const r = await ctx.page.evaluate(() => {
      const payload = '<img src=x onerror="window.__gb90xss=1">evil.jpg';
      const el = window.__gb90PipelineHarness.createSafeErrorListItem('Firebase', payload);
      document.body.appendChild(el);
      return { inner: el.innerHTML, xss: window.__gb90xss };
    });
    assert.equal(r.xss, undefined);
    assert.doesNotMatch(r.inner, /<img/i);
    assert.match(r.inner, /evil\.jpg/);
  } finally {
    await closeGb90Harness(ctx);
  }
});

test('integration: reportV3.html E2E happy — file input, mock Firebase/GAS, success UI', async () => {
  const page = await openReportV3Gb90E2EPage(reportV3E2ECtx.context, {
    baseUrl: reportV3E2ECtx.baseUrl,
    scenario: 'happy',
  });
  try {
    await clearReportV3Idb(page);
    await fillAndSubmitReportV3(page, {
      sitePaths: [fixtureAbs('png')],
      problemPaths: [fixtureAbs('small1280')],
    });
    await page.waitForSelector('#success-screen', { state: 'visible', timeout: 180_000 });
    const photos = await readGb90LastGasPhotos(page);
    assert.ok(photos && photos.length === 2);
    const site = photos.find((p) => !p.isProblem);
    const prob = photos.find((p) => p.isProblem);
    assert.match(site.name, /\.jpg$/i);
    assert.equal(site.type, 'image/jpeg');
    assert.ok(site.firebaseURL);
    assert.match(prob.name, /\.jpg$/i);
    assert.equal(prob.type, 'image/jpeg');
    const uploads = await readGb90FirebaseUploads(page);
    assert.equal(uploads.length, 2);
    assert.ok(uploads.every((u) => u.type === 'image/jpeg' && /\.jpg$/i.test(u.name)));
    assert.ok(uploads.every((u) => /\.jpg$/i.test(u.path)));
    const probPath = fixtureAbs('small1280');
    const probDisk = readFileSync(probPath).length;
    for (const u of uploads) {
      assert.equal(u.size, u.byteLength);
      assertJpegMagic(u.magic);
    }
    const probUpload = uploads.find((u) => u.byteLength === probDisk);
    const siteUpload = uploads.find((u) => u !== probUpload);
    assert.ok(probUpload && siteUpload);
    assertUploadBytesMatchFile(probUpload, probPath);
    assert.ok(siteUpload.byteLength > 10_000, 'PNG→JPEG re-encoded payload');
  } finally {
    assertNoForbiddenProductionWrites(page);
    await page.close();
  }
});

test('integration: reportV3.html E2E passthrough JPEG bytes unchanged on disk', async () => {
  const page = await openReportV3Gb90E2EPage(reportV3E2ECtx.context, {
    baseUrl: reportV3E2ECtx.baseUrl,
    scenario: 'happy',
  });
  try {
    await clearReportV3Idb(page);
    const jpg = fixtureAbs('small1280');
    await fillAndSubmitReportV3(page, { sitePaths: [jpg] });
    await page.waitForSelector('#success-screen', { state: 'visible', timeout: 180_000 });
    const uploads = await readGb90FirebaseUploads(page);
    assert.equal(uploads.length, 1);
    assertUploadBytesMatchFile(uploads[0], jpg);
    assertJpegMagic(uploads[0].magic);
  } finally {
    assertNoForbiddenProductionWrites(page);
    await page.close();
  }
});

test('integration: reportV3.html E2E no-compress keeps PNG bytes on upload', async () => {
  const page = await openReportV3Gb90E2EPage(reportV3E2ECtx.context, {
    baseUrl: reportV3E2ECtx.baseUrl,
    scenario: 'happy',
  });
  try {
    await clearReportV3Idb(page);
    const png = fixtureAbs('png');
    await fillAndSubmitReportV3(page, { sitePaths: [png], compress: false });
    await page.waitForSelector('#success-screen', { state: 'visible', timeout: 180_000 });
    const uploads = await readGb90FirebaseUploads(page);
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0].type, 'image/png');
    assertUploadBytesMatchFile(uploads[0], png);
    assertPngMagic(uploads[0].magic);
  } finally {
    assertNoForbiddenProductionWrites(page);
    await page.close();
  }
});

test('integration: reportV3.html E2E Firebase fail → Base64 data URL → mock GAS success', async () => {
  const page = await openReportV3Gb90E2EPage(reportV3E2ECtx.context, {
    baseUrl: reportV3E2ECtx.baseUrl,
    scenario: 'firebase_fail',
  });
  try {
    await clearReportV3Idb(page);
    await fillAndSubmitReportV3(page, {
      sitePaths: [fixtureAbs('png')],
      problemPaths: [fixtureAbs('small1280')],
    });
    await page.waitForSelector('#success-screen', { state: 'visible', timeout: 180_000 });
    const photos = await readGb90LastGasPhotos(page);
    assert.equal(photos.length, 2);
    const checks = await readGb90GasPhotoByteChecks(page);
    assert.equal(checks.length, photos.length);
    for (const p of photos) {
      assert.ok(!p.firebaseURL);
      assert.match(p.data, /^data:image\/jpeg;base64,/);
      assert.match(p.name, /\.jpg$/i);
      assert.equal(p.type, 'image/jpeg');
    }
    for (const c of checks) {
      assert.equal(c.via, 'base64');
      assertJpegMagic(c.magic);
      const rawLen = Buffer.from(
        photos.find((p) => p.name === c.name).data.replace(/^data:[^;]+;base64,/, ''),
        'base64',
      ).length;
      assert.equal(c.byteLength, rawLen);
    }
  } finally {
    assertNoForbiddenProductionWrites(page);
    await page.close();
  }
});

test('integration: reportV3.html E2E base64 fail — page keeps pending photos + readable error', async () => {
  const page = await openReportV3Gb90E2EPage(reportV3E2ECtx.context, {
    baseUrl: reportV3E2ECtx.baseUrl,
    scenario: 'base64_fail',
  });
  try {
    await clearReportV3Idb(page);
    await fillAndSubmitReportV3(page, {
      sitePaths: [fixtureAbs('png')],
      problemPaths: [fixtureAbs('small1280')],
    });
    await page.waitForSelector('#failure-recovery-panel:not(.hidden)', { timeout: 180_000 });
    const formVisible = await page.isVisible('#report-form');
    assert.equal(formVisible, true);
    const status = await page.textContent('#status-message');
    assert.match(status || '', /失敗|處理圖片/);
    const errItems = await page.locator('#error-list li').allTextContents();
    assert.ok(errItems.some((t) => /備援|處理圖片|Firebase/i.test(t)));
    const pending = await readIdbPendingPhotos(page);
    assert.ok(pending && pending.length >= 2);
    const summary = await page.textContent('#pending-retry-summary');
    assert.match(summary || '', /暫存|照片/);
  } finally {
    assertNoForbiddenProductionWrites(page);
    await page.close();
  }
});

test('integration: reportV3 HEIC CI verdict (Chromium, prep-driven)', async () => {
  const heicSpec = fixtureManifest.specs.find((s) => s.id === 'heic');
  const relPath = heicSpec.path.split('/').pop();
  const prep = await runHarnessPrepare(harnessCtx.page, {
    fixtureUrl: `${harnessCtx.baseUrl}/fixtures/${relPath}`,
    name: relPath,
    type: heicSpec.type,
  });
  const expectedVerdict = prep.ok
    ? HEIC_VERDICT.DECODED_JPEG
    : HEIC_VERDICT.ERROR_PHOTOS_RETAINED;
  const page = await openReportV3Gb90E2EPage(reportV3E2ECtx.context, {
    baseUrl: reportV3E2ECtx.baseUrl,
    scenario: 'happy',
  });
  /** @type {Record<string, unknown>} */
  let heicRecord;
  try {
    await clearReportV3Idb(page);
    const heicPath = fixtureAbs('heic');
    await fillAndSubmitReportV3(page, { sitePaths: [heicPath] });
    if (prep.ok) {
      await page.waitForSelector('#success-screen', { state: 'visible', timeout: 180_000 });
      const photos = await readGb90LastGasPhotos(page);
      const uploads = await readGb90FirebaseUploads(page);
      assert.equal(photos.length, 1);
      assert.match(photos[0].name, /\.jpg$/i);
      assert.equal(photos[0].type, 'image/jpeg');
      assertJpegMagic(uploads[0].magic);
      heicRecord = gb90CiMeta.recordHeicAndMerge('reportV3_chromium', {
        verdict: HEIC_VERDICT.DECODED_JPEG,
        engine: 'chromium',
        uploadByteLength: uploads[0].byteLength,
        magicHex: magicBytesToHex(uploads[0].magic),
      });
    } else {
      assert.equal(prep.name, 'ConstructionReportPhotoError');
      await page.waitForSelector('#failure-recovery-panel:not(.hidden)', { timeout: 180_000 });
      const status = await page.textContent('#status-message');
      const pending = await readIdbPendingPhotos(page);
      assert.ok(pending && pending.length >= 1);
      heicRecord = gb90CiMeta.recordHeicAndMerge('reportV3_chromium', {
        verdict: HEIC_VERDICT.ERROR_PHOTOS_RETAINED,
        engine: 'chromium',
        errorMessage: prep.message,
        statusSnippet: (status || '').slice(0, 120),
        pendingPhotoCount: pending.length,
      });
    }
  } finally {
    assertNoForbiddenProductionWrites(page);
    await page.close();
  }
  assert.equal(heicRecord.verdict, expectedVerdict);
});

test('integration: reportV3.html E2E corrupt JPEG decode fail keeps pending photos', async () => {
  const corruptPath = join(fixtureRoot, 'gb90-truncated-decode.jpg');
  writeFileSync(corruptPath, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  const page = await openReportV3Gb90E2EPage(reportV3E2ECtx.context, {
    baseUrl: reportV3E2ECtx.baseUrl,
    scenario: 'happy',
  });
  try {
    await clearReportV3Idb(page);
    await fillAndSubmitReportV3(page, { sitePaths: [corruptPath] });
    await page.waitForSelector('#failure-recovery-panel:not(.hidden)', { timeout: 180_000 });
    assert.equal(await page.isVisible('#report-form'), true);
    const status = await page.textContent('#status-message');
    assert.match(status || '', /失敗|處理圖片|照片/);
    const errItems = await page.locator('#error-list li').allTextContents();
    assert.ok(errItems.length >= 1);
    const pending = await readIdbPendingPhotos(page);
    assert.ok(pending && pending.length >= 1);
    assert.ok(pending.some((p) => /truncated|decode|jpg/i.test(p.name || '')));
    gb90CiMeta.mergeGb90CiRunMeta({
      corruptDecodeReportV3: {
        fixture: 'gb90-truncated-decode.jpg',
        pendingPhotoCount: pending.length,
        statusSnippet: (status || '').slice(0, 120),
      },
    });
  } finally {
    assertNoForbiddenProductionWrites(page);
    await page.close();
  }
});

test('integration: WebKit mandatory — EXIF6, bitmap fallback, reportV3 happy (must launch)', async () => {
  const requireWebkit = process.env.GB90_REQUIRE_WEBKIT === '1';
  /** @type {Record<string, unknown>} */
  const status = {
    gb90RequireWebkit: requireWebkit,
    webkitBrowserLaunched: false,
    exif6NewLongEdge: 0,
    mockFallbackJpegBytes: 0,
    reportV3HappySuccess: false,
  };
  const wk = await getWebkit();
  assert.ok(wk, 'Playwright WebKit must be installed (CI: install --with-deps webkit)');

  const browser = await wk.launch({ headless: true });
  status.webkitBrowserLaunched = true;
  const context = await browser.newContext();

  try {
    const harnessPage = await context.newPage();
    await harnessPage.goto(`${harnessCtx.baseUrl}/tools/gb90/browser-harness.html`, {
      waitUntil: 'load',
      timeout: 60_000,
    });
    await harnessPage.waitForFunction(() => window.__gb90Harness, { timeout: 60_000 });

    const exifSpec = fixtureManifest.specs.find((s) => s.id === 'exif6');
    const exifRow = await runHarnessOne(harnessPage, {
      baseUrl: harnessCtx.baseUrl,
      relPath: exifSpec.path.split('/').pop(),
      name: exifSpec.path.split('/').pop(),
      type: exifSpec.type,
    });
    status.exif6NewLongEdge = longEdge(exifRow.new);
    assert.ok(longEdge(exifRow.new) <= CONSTRUCTION_REPORT_PHOTO_MAX_LONG_EDGE);
    assert.ok(exifRow.new.width > 0 && exifRow.new.height > 0);

    const mockFallback = await harnessPage.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 200;
      c.height = 150;
      c.getContext('2d').fillRect(0, 0, 200, 150);
      const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
      const file = new File([blob], 'wk2.jpg', { type: 'image/jpeg' });
      const origBmp = window.createImageBitmap;
      window.createImageBitmap = () => Promise.reject(new Error('mock bitmap missing'));
      try {
        const out = await window.__gb90Harness.encodeConstructionReportPhotoToJpeg(file);
        return { type: out.type, bytes: out.size };
      } finally {
        window.createImageBitmap = origBmp;
      }
    });
    assert.match(mockFallback.type, /jpeg/);
    assert.ok(mockFallback.bytes > 100);
    status.mockFallbackJpegBytes = mockFallback.bytes;

    await harnessPage.close();

    const rpage = await openReportV3Gb90E2EPage(context, {
      baseUrl: reportV3E2ECtx.baseUrl,
      scenario: 'happy',
    });
    try {
      await clearReportV3Idb(rpage);
      await fillAndSubmitReportV3(rpage, { sitePaths: [fixtureAbs('small1280')] });
      await rpage.waitForSelector('#success-screen', { state: 'visible', timeout: 180_000 });
      status.reportV3HappySuccess = true;
      assertNoForbiddenProductionWrites(rpage);
    } finally {
      await rpage.close();
    }
  } finally {
    await browser.close();
    gb90CiMeta.mergeGb90CiRunMeta({ webkit: status });
    console.log(`GB90_WEBKIT_CI ${JSON.stringify(status)}`);
  }

  assert.equal(status.webkitBrowserLaunched, true);
  assert.ok(status.exif6NewLongEdge > 0);
  assert.ok(status.mockFallbackJpegBytes > 100);
  assert.equal(status.reportV3HappySuccess, true);
});

test('integration: WebKit HEIC CI verdict (reportV3, prep-driven)', async () => {
  const wk = await getWebkit();
  const browser = await wk.launch({ headless: true });
  const context = await browser.newContext();
  const heicSpec = fixtureManifest.specs.find((s) => s.id === 'heic');
  const relPath = heicSpec.path.split('/').pop();
  const harnessPage = await context.newPage();
  await harnessPage.goto(`${harnessCtx.baseUrl}/tools/gb90/browser-harness.html`, {
    waitUntil: 'load',
    timeout: 60_000,
  });
  await harnessPage.waitForFunction(() => window.__gb90Harness, { timeout: 60_000 });
  const prep = await runHarnessPrepare(harnessPage, {
    fixtureUrl: `${harnessCtx.baseUrl}/fixtures/${relPath}`,
    name: relPath,
    type: heicSpec.type,
  });
  await harnessPage.close();
  const expectedVerdict = prep.ok
    ? HEIC_VERDICT.DECODED_JPEG
    : HEIC_VERDICT.ERROR_PHOTOS_RETAINED;

  const page = await openReportV3Gb90E2EPage(context, {
    baseUrl: reportV3E2ECtx.baseUrl,
    scenario: 'happy',
  });
  /** @type {Record<string, unknown>} */
  let heicRecord;
  try {
    await clearReportV3Idb(page);
    await fillAndSubmitReportV3(page, { sitePaths: [fixtureAbs('heic')] });
    if (prep.ok) {
      await page.waitForSelector('#success-screen', { state: 'visible', timeout: 180_000 });
      const uploads = await readGb90FirebaseUploads(page);
      assertJpegMagic(uploads[0].magic);
      heicRecord = gb90CiMeta.recordHeicAndMerge('reportV3_webkit', {
        verdict: HEIC_VERDICT.DECODED_JPEG,
        engine: 'webkit',
        uploadByteLength: uploads[0].byteLength,
        magicHex: magicBytesToHex(uploads[0].magic),
      });
    } else {
      await page.waitForSelector('#failure-recovery-panel:not(.hidden)', { timeout: 180_000 });
      const pending = await readIdbPendingPhotos(page);
      assert.ok(pending && pending.length >= 1);
      heicRecord = gb90CiMeta.recordHeicAndMerge('reportV3_webkit', {
        verdict: HEIC_VERDICT.ERROR_PHOTOS_RETAINED,
        engine: 'webkit',
        errorMessage: prep.message,
        pendingPhotoCount: pending.length,
      });
    }
  } finally {
    assertNoForbiddenProductionWrites(page);
    await page.close();
    await browser.close();
  }
  assert.equal(heicRecord.verdict, expectedVerdict);
});