/**
 * GB-46：施工照壓字試用頁 — 表單組裝、錯誤對應、/health 邏輯（假 API）
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';

import {
  todayTaipeiDateString,
  normalizeApiBase,
  validateApiBase,
  validateImageFile,
  formatBytes,
  buildWatermarkFields,
  buildWatermarkFormData,
  authHeaders,
  mapErrorToPlainMessage,
  parseApiErrorBody,
  testHealth,
  requestWatermark,
  STORAGE_KEYS,
  MAX_IMAGE_BYTES,
  loadStoredSettings,
  saveStoredSettings,
  DEFAULT_API_BASE,
} from './site-photo-watermark/watermark-client.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pageHtml = readFileSync(join(root, 'tools/site-photo-watermark/index.html'), 'utf8');
const appJs = readFileSync(join(root, 'tools/site-photo-watermark/app.js'), 'utf8');
const clientJs = readFileSync(join(root, 'tools/site-photo-watermark/watermark-client.js'), 'utf8');

function fakeFile({ name = 'a.jpg', type = 'image/jpeg', size = 1024 } = {}) {
  return { name, type, size };
}

/** 最小可用的假 FormData（只記錄 append） */
class FakeFormData {
  constructor() {
    this.entries = [];
  }
  append(k, v, filename) {
    this.entries.push({ k, v, filename });
  }
  get(k) {
    const hit = this.entries.find((e) => e.k === k);
    return hit ? hit.v : null;
  }
  getAll(k) {
    return this.entries.filter((e) => e.k === k).map((e) => e.v);
  }
}

test('page is standalone internal tool with noindex', () => {
  assert.match(pageHtml, /noindex/);
  assert.match(pageHtml, /施工照壓字試用/);
  assert.match(pageHtml, /site-record/);
  assert.match(pageHtml, /magazine/);
  assert.match(pageHtml, /fieldApiBase/);
  assert.match(pageHtml, /fieldApiToken/);
  assert.match(pageHtml, /btnHealth/);
  assert.match(pageHtml, /TX03/);
  assert.match(pageHtml, /type="module"\s+src="\.\/app\.js"/);
  // busy overlay 用 display:flex，必須有 [hidden] 規則否則會擋全頁點擊
  assert.match(pageHtml, /\[hidden\]\s*\{\s*display:\s*none\s*!important/);
  assert.match(pageHtml, /id="busyOverlay"[^>]*hidden/);
  // 手機需可選相簿：不可強制 capture=environment
  assert.doesNotMatch(pageHtml, /capture\s*=/);
  assert.match(pageHtml, /id="advancedSettings"/);
  assert.match(appJs, /advanced\.open\s*=\s*true/);
});

test('token must not be hardcoded in source', () => {
  assert.doesNotMatch(clientJs, /Bearer\s+[A-Za-z0-9_-]{16,}/);
  assert.doesNotMatch(appJs, /Bearer\s+[A-Za-z0-9_-]{16,}/);
  assert.doesNotMatch(pageHtml, /sk-[A-Za-z0-9]+/);
  assert.match(clientJs, /STORAGE_KEYS/);
  assert.equal(STORAGE_KEYS.apiToken, 'tx-site-wm-api-token');
});

test('todayTaipeiDateString returns YYYY-MM-DD', () => {
  const s = todayTaipeiDateString(new Date('2026-12-13T16:00:00Z'));
  assert.match(s, /^\d{4}-\d{2}-\d{2}$/);
  // 2026-12-13 16:00Z = 2026-12-14 00:00 Taipei
  assert.equal(s, '2026-12-14');
});

test('validateApiBase requires http(s) and blocks mixed content', () => {
  assert.equal(normalizeApiBase(' https://example.com/wm/ '), 'https://example.com/wm');
  assert.equal(normalizeApiBase(''), '');
  assert.equal(validateApiBase('ftp://x').ok, false);
  assert.equal(validateApiBase('not-a-url').ok, false);
  assert.equal(validateApiBase('https://ok.example').ok, true);
  const mixed = validateApiBase('http://evil.example', { pageProtocol: 'https:' });
  assert.equal(mixed.ok, false);
  assert.equal(mixed.code, 'insecure_api_base');
  assert.match(mixed.message, /https|擋/);
  // 本機 http 在 https 頁仍允許（本機測試）
  assert.equal(validateApiBase('http://127.0.0.1:8088', { pageProtocol: 'https:' }).ok, true);
});

test('validateImageFile checks type and size', () => {
  assert.equal(validateImageFile(null).ok, false);
  assert.equal(validateImageFile(fakeFile({ type: 'application/pdf' })).ok, false);
  assert.equal(validateImageFile(fakeFile({ size: MAX_IMAGE_BYTES + 1 })).code, 'too_large');
  assert.equal(validateImageFile(fakeFile({ size: 0 })).ok, false);
  assert.equal(validateImageFile(fakeFile()).ok, true);
  // 服務端拒絕 HEIC；前端先擋
  assert.equal(validateImageFile(fakeFile({ name: 'x.HEIC', type: '' })).code, 'unsupported_format');
  assert.equal(validateImageFile(fakeFile({ name: 'x.heic', type: 'image/heic' })).code, 'unsupported_format');
  assert.equal(validateImageFile(fakeFile({ name: 'x.webp', type: 'image/webp' })).ok, true);
});

test('formatBytes human readable', () => {
  assert.equal(formatBytes(500), '500 B');
  assert.match(formatBytes(2048), /KB/);
  assert.match(formatBytes(3 * 1024 * 1024), /MB/);
});

test('buildWatermarkFields assembles API params', () => {
  const f = buildWatermarkFields({
    preset: 'magazine',
    date: '2026-12-13',
    projectId: '812',
    projectName: '測試案',
    workType: '木作工程',
    caption: '牆面打底',
  });
  assert.deepEqual(f, {
    preset: 'magazine',
    date: '2026-12-13',
    project_id: '812',
    project_name: '測試案',
    work_type: '木作工程',
    caption: '牆面打底',
  });
  const fallback = buildWatermarkFields({ preset: 'nope' });
  assert.equal(fallback.preset, 'site-record');
  assert.match(fallback.date, /^\d{4}-\d{2}-\d{2}$/);
});

test('buildWatermarkFormData includes image and fields', () => {
  const file = fakeFile({ name: 'shot.jpg' });
  const fd = buildWatermarkFormData(
    file,
    { preset: 'site-record', date: '2026-01-02', project_id: '1', project_name: 'A' },
    FakeFormData
  );
  assert.equal(fd.get('preset'), 'site-record');
  assert.equal(fd.get('date'), '2026-01-02');
  assert.equal(fd.get('project_id'), '1');
  assert.equal(fd.get('project_name'), 'A');
  assert.ok(fd.get('image'));
  assert.equal(fd.get('work_type'), null);
});

test('authHeaders uses Bearer + X-Api-Token and omits when empty', () => {
  assert.deepEqual(authHeaders(''), {});
  assert.deepEqual(authHeaders('  abc  '), {
    Authorization: 'Bearer abc',
    'X-Api-Token': 'abc',
  });
});

test('parseApiErrorBody and mapErrorToPlainMessage cover PR #60 codes', () => {
  const parsed = parseApiErrorBody(
    JSON.stringify({ ok: false, error: 'unsupported_format', message: '不支援 HEIC' })
  );
  assert.equal(parsed.code, 'unsupported_format');
  assert.match(mapErrorToPlainMessage({ code: 'missing_api_base' }), /TX03|網址/);
  assert.match(mapErrorToPlainMessage({ status: 401, code: 'unauthorized' }), /通關暗號|權限/);
  assert.match(mapErrorToPlainMessage({ status: 413, code: 'too_large' }), /太大/);
  assert.match(mapErrorToPlainMessage({ status: 415, code: 'unsupported_format' }), /HEIC|JPG|PNG/);
  assert.match(mapErrorToPlainMessage({ status: 504, code: 'timeout' }), /服務端自己掐斷/);
  assert.match(mapErrorToPlainMessage({ code: 'client_timeout' }), /等太久|網路慢/);
  assert.match(mapErrorToPlainMessage({ code: 'AbortError' }), /等太久|網路慢/);
  assert.doesNotMatch(mapErrorToPlainMessage({ code: 'client_timeout' }), /服務端自己掐斷/);
  assert.match(mapErrorToPlainMessage({ status: 501, code: 'preset_not_implemented' }), /還沒做好|版型/);
  assert.match(mapErrorToPlainMessage({ status: 503, code: 'server_misconfigured' }), /設定|Token|工程師/);
  assert.match(mapErrorToPlainMessage({ code: 'missing_image' }), /沒有收到|選圖/);
  assert.match(mapErrorToPlainMessage({ code: 'param_too_long' }), /太長/);
  assert.match(mapErrorToPlainMessage({ code: 'TypeError', message: 'Failed to fetch' }), /跨網域|連不上/);
  assert.match(mapErrorToPlainMessage({ status: 500, code: 'internal_error' }), /出包|服務/);
  assert.match(mapErrorToPlainMessage({ code: 'not_image' }), /沒有回傳/);
  assert.match(
    mapErrorToPlainMessage({
      status: 400,
      bodyText: JSON.stringify({ ok: false, error: 'bad_image', message: '無法解碼' }),
    }),
    /打不開|損毀|JPG/
  );
});

test('default API base is watermark.tanxin.space when storage empty', () => {
  const storage = { getItem: () => null, setItem: () => {} };
  const loaded = loadStoredSettings(storage);
  assert.equal(loaded.apiBase, DEFAULT_API_BASE);
  assert.equal(DEFAULT_API_BASE, 'https://watermark.tanxin.space');
});

test('localStorage settings round-trip without printing token in URL helpers', () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };
  saveStoredSettings({ apiBase: 'https://wm.example', apiToken: 'secret-token' }, storage);
  const loaded = loadStoredSettings(storage);
  assert.equal(loaded.apiBase, 'https://wm.example');
  assert.equal(loaded.apiToken, 'secret-token');
  assert.doesNotMatch(appJs, /searchParams.*[Tt]oken|location\.href.*[Tt]oken/);
});

test('testHealth against fake server (no auth header)', async () => {
  let sawAuth = false;
  let sawApiToken = false;
  const server = createServer((req, res) => {
    if (req.url === '/health') {
      if (req.headers.authorization) sawAuth = true;
      if (req.headers['x-api-token']) sawApiToken = true;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, version: 'test-1' }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  // 即使呼叫端誤傳 token，client 也不應帶到 /health
  const ok = await testHealth({ apiBase: base, apiToken: 'should-not-send' });
  assert.equal(ok.ok, true);
  assert.equal(ok.version, 'test-1');
  assert.equal(sawAuth, false);
  assert.equal(sawApiToken, false);

  const missing = await testHealth({ apiBase: '' });
  assert.equal(missing.ok, false);
  assert.match(missing.message, /網址|TX03/);

  const badUrl = await testHealth({ apiBase: 'ftp://x' });
  assert.equal(badUrl.ok, false);
  assert.match(badUrl.message, /http|https|網址/);

  await new Promise((r) => server.close(r));
});

test('requestWatermark posts multipart and accepts image body', async () => {
  const jpeg = Buffer.from([
    0xff, 0xd8, 0xff, 0xd9, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07,
  ]);
  let sawAuth = false;
  let sawMultipart = false;

  const server = createServer(async (req, res) => {
    if (req.method === 'POST' && req.url === '/v1/watermark') {
      sawAuth = req.headers.authorization === 'Bearer good';
      sawMultipart = String(req.headers['content-type'] || '').includes('multipart/form-data');
      const chunks = [];
      for await (const c of req) chunks.push(c);
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      res.end(jpeg);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  // Node 18+ has Blob/File/FormData
  const file = new File([jpeg], 'in.jpg', { type: 'image/jpeg' });
  const out = await requestWatermark({
    apiBase: base,
    apiToken: 'good',
    file,
    fields: { preset: 'site-record', date: '2026-12-13', project_id: '812', project_name: '案' },
  });
  assert.ok(out.blob);
  assert.equal(out.mime, 'image/jpeg');
  assert.ok(out.size > 0);
  assert.equal(sawAuth, true);
  assert.equal(sawMultipart, true);

  await new Promise((r) => server.close(r));
});

test('requestWatermark maps 401 to plain message', async () => {
  const server = createServer((req, res) => {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end('{"error":"unauthorized"}');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const file = new File([Buffer.from('abc')], 'a.jpg', { type: 'image/jpeg' });
  await assert.rejects(
    () =>
      requestWatermark({
        apiBase: `http://127.0.0.1:${port}`,
        apiToken: 'x',
        file,
        fields: { date: '2026-12-13' },
      }),
    (err) => {
      assert.match(String(err.message), /通關暗號|權限/);
      return true;
    }
  );
  await new Promise((r) => server.close(r));
});
