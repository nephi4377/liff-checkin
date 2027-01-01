/**
 * 產生含細節、文字、噪點的測試圖（非純色小檔）
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));

let piexifNode;

async function loadPiexifNode() {
  if (piexifNode) return piexifNode;
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const d = mkdtempSync(join(tmpdir(), 'gb90-piexif-'));
  const r = spawnSync('npm', ['install', '--no-save', 'piexifjs@1.0.6'], { cwd: d, stdio: 'ignore' });
  if (r.status !== 0) throw new Error('piexif install failed');
  const { createRequire } = await import('node:module');
  piexifNode = createRequire(join(d, 'package.json'))('piexifjs/piexif');
  return piexifNode;
}

/** @param {string} jpegPath */
function stampExifDateTimeOriginal(jpegPath, piexif, { dateTimeOriginal, orientation = 1 }) {
  const data = readFileSync(jpegPath);
  const dataUrl = `data:image/jpeg;base64,${data.toString('base64')}`;
  const exifObj = { '0th': {}, Exif: {}, GPS: {}, '1st': {}, thumbnail: null };
  exifObj['0th'][piexif.ImageIFD.Orientation] = orientation;
  exifObj['0th'][piexif.ImageIFD.DateTime] = dateTimeOriginal;
  exifObj.Exif[piexif.ExifIFD.DateTimeOriginal] = dateTimeOriginal;
  const inserted = piexif.insert(piexif.dump(exifObj), dataUrl);
  writeFileSync(jpegPath, Buffer.from(inserted.split(',')[1], 'base64'));
}

/** @param {import('sharp')} sharp */
function fineGridSvg(w, h, stroke = 'rgba(255,255,255,0.22)') {
  const lines = [];
  for (let x = 0; x < w; x += 24) {
    lines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${h}" stroke="${stroke}" stroke-width="1"/>`);
  }
  for (let y = 0; y < h; y += 24) {
    lines.push(`<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="${stroke}" stroke-width="1"/>`);
  }
  return lines.join('');
}

/** @param {import('sharp')} sharp */
export async function generateGb90Fixtures(sharp, outDir) {
  mkdirSync(outDir, { recursive: true });
  const piexif = await loadPiexifNode();

  async function noiseBuffer(w, h) {
    const buf = Buffer.alloc(w * h * 3);
    for (let i = 0; i < buf.length; i++) buf[i] = (i * 17 + (i >> 3)) & 0xff;
    return buf;
  }

  const specs = [];

  // 1 戶外：高解析、暖色漸層＋細格＋標注
  {
    const w = 4032;
    const h = 3024;
    const svg = Buffer.from(
      `<svg width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#3a5f8f"/><stop offset="100%" stop-color="#c47b3a"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>${fineGridSvg(w, h)}<text x="140" y="320" font-size="110" fill="#ffe566" font-family="sans-serif">戶外 scaffolding A-12</text><text x="140" y="480" font-size="72" fill="white">GB90 outdoor fixture</text></svg>`,
    );
    const path = join(outDir, '01-outdoor-4032.jpg');
    await sharp(await noiseBuffer(w, h), { raw: { width: w, height: h, channels: 3 } })
      .composite([{ input: svg, top: 0, left: 0 }])
      .jpeg({ quality: 100, mozjpeg: true, chromaSubsampling: '4:4:4' })
      .toFile(path);
    specs.push({ id: 'outdoor', label: '戶外高解析＋標注', path, type: 'image/jpeg' });
  }

  // 2 室內橫向
  {
    const w = 3264;
    const h = 2448;
    const svg = Buffer.from(
      `<svg width="${w}" height="${h}"><rect width="100%" height="100%" fill="#e8dfd0"/>${fineGridSvg(w, h, 'rgba(60,40,20,0.18)')}<rect x="200" y="400" width="1200" height="800" fill="#cbb8a0" stroke="#333" stroke-width="8"/><text x="240" y="520" font-size="96" fill="#222">室內地坪施工</text></svg>`,
    );
    const path = join(outDir, '02-indoor-landscape.jpg');
    await sharp(await noiseBuffer(w, h), { raw: { width: w, height: h, channels: 3 } })
      .composite([{ input: svg, top: 0, left: 0 }])
      .jpeg({ quality: 97, mozjpeg: true })
      .toFile(path);
    specs.push({ id: 'indoor', label: '室內橫向＋地坪標注', path, type: 'image/jpeg' });
  }

  // 3 直向標註
  {
    const w = 3024;
    const h = 4032;
    const svg = Buffer.from(
      `<svg width="${w}" height="${h}"><rect width="100%" height="100%" fill="#d5e4f2"/>${fineGridSvg(w, h)}<text x="120" y="300" font-size="100" fill="#b91c1c" transform="rotate(-90 120 300)">直向 PIPE-標註</text></svg>`,
    );
    const path = join(outDir, '03-portrait-annotate.jpg');
    await sharp(await noiseBuffer(w, h), { raw: { width: w, height: h, channels: 3 } })
      .composite([{ input: svg, top: 0, left: 0 }])
      .jpeg({ quality: 97, mozjpeg: true })
      .toFile(path);
    specs.push({ id: 'portrait', label: '直向標註文字', path, type: 'image/jpeg' });
  }

  // 4 密集細節（細線＋小字）
  {
    const w = 2800;
    const h = 2100;
    const svg = Buffer.from(
      `<svg width="${w}" height="${h}"><rect width="100%" height="100%" fill="#111"/>${fineGridSvg(w, h, 'rgba(0,255,180,0.35)')}<text x="50" y="80" font-size="48" fill="#0fa">密集角線材 角料間距檢查</text></svg>`,
    );
    const path = join(outDir, '04-detail-dense.jpg');
    await sharp(await noiseBuffer(w, h), { raw: { width: w, height: h, channels: 3 } })
      .composite([{ input: svg, top: 0, left: 0 }])
      .jpeg({ quality: 99, mozjpeg: true })
      .toFile(path);
    specs.push({ id: 'detail', label: '密集細節／角線', path, type: 'image/jpeg' });
  }

  // 5 小圖 <1920
  {
    const w = 1280;
    const h = 960;
    const path = join(outDir, '05-small-1280.jpg');
    await sharp(await noiseBuffer(w, h), { raw: { width: w, height: h, channels: 3 } })
      .jpeg({ quality: 88, mozjpeg: true })
      .toFile(path);
    specs.push({ id: 'small1280', label: '小於1920小圖', path, type: 'image/jpeg' });
  }

  // 6 PNG 轉 JPEG
  {
    const w = 2400;
    const h = 1800;
    const path = join(outDir, '06-png-source.png');
    const svg = Buffer.from(`<svg width="${w}" height="${h}"><rect width="100%" height="100%" fill="#6366f1"/>${fineGridSvg(w, h)}<text x="80" y="200" font-size="80" fill="white">PNG source</text></svg>`);
    await sharp(await noiseBuffer(w, h), { raw: { width: w, height: h, channels: 3 } })
      .composite([{ input: svg, top: 0, left: 0 }])
      .png()
      .toFile(path);
    specs.push({ id: 'png', label: 'PNG 來源', path, type: 'image/png' });
  }

  // 7 EXIF orientation 6（感應器直拍、檔案仍橫向像素）
  {
    const w = 4000;
    const h = 3000;
    const path = join(outDir, '07-exif-orientation-6.jpg');
    const svg = Buffer.from(`<svg width="${w}" height="${h}"><rect width="100%" height="100%" fill="#0d9488"/>${fineGridSvg(w, h)}<text x="200" y="400" font-size="120" fill="white">TOP should be up after fix</text></svg>`);
    await sharp(await noiseBuffer(w, h), { raw: { width: w, height: h, channels: 3 } })
      .composite([{ input: svg, top: 0, left: 0 }])
      .jpeg({ quality: 95, mozjpeg: true })
      .withMetadata({ orientation: 6 })
      .toFile(path);
    specs.push({ id: 'exif6', label: 'EXIF orientation 6', path, type: 'image/jpeg' });
  }

  // 8 大圖 JPEG + DateTimeOriginal（長邊>1920，測重編碼後 EXIF）
  {
    const w = 3000;
    const h = 2000;
    const path = join(outDir, '09-exif-datetime-large.jpg');
    const svg = Buffer.from(
      `<svg width="${w}" height="${h}"><rect width="100%" height="100%" fill="#4c1d95"/>${fineGridSvg(w, h)}<text x="120" y="260" font-size="96" fill="#f5f3ff">EXIF datetime fixture</text></svg>`,
    );
    await sharp(await noiseBuffer(w, h), { raw: { width: w, height: h, channels: 3 } })
      .composite([{ input: svg, top: 0, left: 0 }])
      .jpeg({ quality: 96, mozjpeg: true })
      .toFile(path);
    const expectedDateTimeOriginal = '2023:06:15 14:30:00';
    stampExifDateTimeOriginal(path, piexif, { dateTimeOriginal: expectedDateTimeOriginal, orientation: 1 });
    specs.push({
      id: 'exifdatetime',
      label: '大圖 JPEG＋DateTimeOriginal',
      path,
      type: 'image/jpeg',
      expectedDateTimeOriginal,
    });
  }

  // 9 HEIC（repo 內建樣本，ImageMagick 產生）
  {
    const path = join(outDir, '08-source.heic');
    writeFileSync(path, readFileSync(join(__dir, 'fixtures', 'minimal.heic')));
    const heicMeta = await sharp(path).metadata();
    specs.push({
      id: 'heic',
      label: 'HEIC 來源（實檔）',
      path,
      type: 'image/heic',
      width: heicMeta.width,
      height: heicMeta.height,
    });
  }

  const manifest = { generatedAt: new Date().toISOString(), specs };
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}