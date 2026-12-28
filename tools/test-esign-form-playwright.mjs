/**
 * GB-95 esign-form Playwright：375px＋桌面、防連點、多表單渲染
 */
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdirSync, copyFileSync, accessSync, constants } from 'node:fs';
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';

const GOTO_OPTS = { waitUntil: 'domcontentloaded', timeout: 45_000 };
const FORM_VISIBLE_MS = 45_000;

function attachPreviewDebug(page, bucket) {
  page.on('console', (m) => bucket.push({ type: 'console', text: m.text() }));
  page.on('pageerror', (e) => bucket.push({ type: 'pageerror', text: e.message }));
  page.on('requestfailed', (r) =>
    bucket.push({
      type: 'requestfailed',
      url: r.url(),
      err: r.failure()?.errorText || '',
    })
  );
}

async function gotoPreview(page, base, templateId) {
  const url =
    base +
    '/modules/projects/esign-form.html?preview=1&template=' +
    encodeURIComponent(templateId);
  const debug = [];
  attachPreviewDebug(page, debug);
  await page.goto(url, GOTO_OPTS);
  try {
    await page.waitForSelector('#formRoot:not(.hidden)', { timeout: FORM_VISIBLE_MS });
  } catch (err) {
    const snap = await page.evaluate(() => ({
      href: location.href,
      hostname: location.hostname,
      search: location.search,
      status: document.getElementById('statusLine')?.textContent,
      statusTone: document.getElementById('statusLine')?.dataset?.tone,
      formHidden: document.getElementById('formRoot')?.classList.contains('hidden'),
    }));
    const extra = { snap, debug: debug.slice(0, 40) };
    err.message += '\n[esign preview debug] ' + JSON.stringify(extra);
    throw err;
  }
}

const require = createRequire(import.meta.url);
const root = path.resolve(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));

async function getChromium() {
  const fromEnv = process.env.PLAYWRIGHT_MODULE_PATH;
  const candidates = [
    () => (fromEnv ? require(fromEnv) : require('playwright')).chromium,
    () => require('playwright').chromium,
    () => require(path.join(root, 'node_modules', 'playwright')).chromium,
    () => require(path.join(root, '.pw-ci', 'node_modules', 'playwright')).chromium,
  ];
  for (const load of candidates) {
    try {
      return load();
    } catch (_) {
      /* try next */
    }
  }
  throw new Error('請先安裝 playwright（CI: npm install --no-save playwright@1.60.0）');
}

function contentType(file) {
  if (file.endsWith('.js')) return 'text/javascript';
  if (file.endsWith('.css')) return 'text/css';
  if (file.endsWith('.json')) return 'application/json';
  return 'text/html';
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function startStaticServer(opts = {}) {
  const server = createServer(async (req, res) => {
    try {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      if (opts.mockGas && u.pathname === '/mock-gas' && req.method === 'POST') {
        const raw = await readBody(req);
        let payload = {};
        try {
          payload = JSON.parse(raw || '{}');
        } catch (_) {
          res.writeHead(400).end('bad json');
          return;
        }
        const out = await opts.mockGas(payload, req);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(out));
        return;
      }
      const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      if (opts.mockGas && rel === 'shared/js/config.js') {
        const port = server.address().port;
        res.writeHead(200, { 'Content-Type': 'text/javascript' });
        res.end(
          `export const CONFIG = { GAS_WEB_APP_URL: 'http://127.0.0.1:${port}/mock-gas' };`
        );
        return;
      }
      let filePath = path.resolve(root, rel);
      if (filePath.endsWith(path.sep)) filePath += 'index.html';
      const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
      if (filePath !== root && !filePath.startsWith(rootWithSep)) {
        res.writeHead(403).end();
        return;
      }
      const data = await readFile(filePath);
      res.writeHead(200, { 'Content-Type': contentType(filePath) });
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: 'http://127.0.0.1:' + server.address().port };
}

async function drawSignature(page) {
  const canvas = page.locator('#signCanvas');
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('sign canvas missing');
  await page.mouse.move(box.x + 24, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 90, { steps: 8 });
  await page.mouse.move(box.x + 80, box.y + 30, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(80);
}

/** 觸控手勢簽名（給 hasTouch 視窗；不依賴 mouse）。 */
async function drawSignatureTouch(page) {
  const canvas = page.locator('#signCanvas');
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('sign canvas missing');
  const pathPts = [
    [24, 40],
    [72, 70],
    [120, 90],
    [90, 50],
    [50, 30],
  ];
  await canvas.evaluate((canvasEl, points) => {
    const rect = canvasEl.getBoundingClientRect();
    const fire = (type, clientX, clientY) => {
      const touch = new Touch({
        identifier: 1,
        target: canvasEl,
        clientX,
        clientY,
        pageX: clientX,
        pageY: clientY,
        radiusX: 2,
        radiusY: 2,
        rotationAngle: 0,
        force: 1,
      });
      const init = {
        bubbles: true,
        cancelable: true,
        touches: type === 'touchend' ? [] : [touch],
        targetTouches: type === 'touchend' ? [] : [touch],
        changedTouches: [touch],
      };
      canvasEl.dispatchEvent(new TouchEvent(type, init));
    };
    points.forEach((p, idx) => {
      const clientX = rect.left + p[0];
      const clientY = rect.top + p[1];
      if (idx === 0) fire('touchstart', clientX, clientY);
      else fire('touchmove', clientX, clientY);
    });
    const last = points[points.length - 1];
    fire('touchend', rect.left + last[0], rect.top + last[1]);
  }, pathPts);
  await page.waitForTimeout(80);
}

async function fillChangeOrderEditableFields(page) {
  await page.locator('[data-field-key="party_a_name"]').fill('測試業主');
  await page.locator('[data-field-key="form_date"]').fill('2026-12-29');
  await page.locator('[data-field-key="project_no"]').fill('80001');
  await page.locator('[data-field-key="project_address"]').fill('台南市測試路1號');
}

async function assertChangeOrderLinesPrefilledReadonly(page) {
  const repeater = page.locator('[data-repeater-key="change_lines"]');
  await repeater.waitFor({ state: 'visible' });
  const editableCells = await repeater.locator('.cell-inp').count();
  assert.equal(editableCells, 0, '異動明細應為公司預填唯讀');
  const itemRo = repeater.locator('.ro-cell[data-col="item_name"]').first();
  await itemRo.waitFor({ state: 'visible' });
  const itemText = (await itemRo.textContent()) || '';
  assert.ok(itemText.trim().length > 0, '預覽應帶入預填明細');
  const totalRo = page.locator('[data-field-key="change_total_amount"]');
  await totalRo.waitFor({ state: 'visible' });
  assert.equal(await totalRo.getAttribute('readonly'), '', '總計應唯讀');
}

function acceptanceNoticeLines() {
  const p = path.join(
    root,
    'modules/projects/data/esign-forms/acceptance-checklist-2026-1229.json'
  );
  const tpl = JSON.parse(readFileSync(p, 'utf8'));
  return tpl.acceptance_notices || [];
}

const previewTemplates = [
  { id: 'startup-mandate', label: '委任書' },
  { id: 'change-order', label: '異動單' },
  { id: 'acceptance-checklist', label: '驗收清單' },
  { id: 'quote-confirmation-v32', label: '估價確認' },
];

// CI runner：避免多個 Chromium 同時啟動導致 30s 逾時
describe('esign-form playwright', { concurrency: 1 }, () => {
for (const viewport of [
  { name: 'mobile375', width: 375, height: 740 },
  { name: 'desktop', width: 1024, height: 720 },
]) {
  for (const tpl of previewTemplates) {
    test(`render ${tpl.id} @ ${viewport.name}`, async () => {
      const chromium = await getChromium();
      const { server, base } = await startStaticServer();
      const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
      try {
        const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } });
        await gotoPreview(page, base, tpl.id);
        const overflow = await page.evaluate(() => {
          const w = document.documentElement;
          return w.scrollWidth > w.clientWidth + 2;
        });
        assert.equal(overflow, false, 'horizontal overflow');
        const btnBox = await page.locator('#btnSubmit').boundingBox();
        assert.ok(btnBox, 'submit visible');
        const signBox = await page.locator('#signSection').boundingBox();
        assert.ok(signBox && signBox.height > 10, 'sign section not covered away');
      } finally {
        await browser.close();
        server.close();
      }
    });
  }
}

test('change-order 填寫＋預覽送出鎖定（防連點）', async () => {
  const chromium = await getChromium();
  const { server, base } = await startStaticServer();
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await gotoPreview(page, base, 'change-order');
    await assertChangeOrderLinesPrefilledReadonly(page);
    await fillChangeOrderEditableFields(page);
    await drawSignature(page);
    const btn = page.locator('#btnSubmit');
    await btn.click();
    await page.waitForFunction(() => document.getElementById('btnSubmit').disabled, null, {
      timeout: 8000,
    });
    assert.match(await btn.textContent(), /送出中/);
    const statusWhileLocked = await page.locator('#statusLine').textContent();
    await btn.click({ force: true, timeout: 100 }).catch(() => {});
    const statusAfterSpam = await page.locator('#statusLine').textContent();
    assert.equal(statusWhileLocked, statusAfterSpam, '鎖定中連點不應改變狀態');
  } finally {
    await browser.close();
    server.close();
  }
});

test('quote-confirmation 金額欄位唯讀', async () => {
  const chromium = await getChromium();
  const { server, base } = await startStaticServer();
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 720 } });
    await gotoPreview(page, base, 'quote-confirmation-v32');
    await page.waitForSelector('[data-field-key="quote_total_amount"]');
    const ro = await page.locator('[data-field-key="quote_total_amount"]').getAttribute('readonly');
    assert.equal(ro, '');
    const editable = await page.locator('[data-repeater-key="quote_lines"] .cell-inp').count();
    assert.equal(editable, 0);
  } finally {
    await browser.close();
    server.close();
  }
});

test('sign pad touch-action none on .sign-wrap', async () => {
  const chromium = await getChromium();
  const { server, base } = await startStaticServer();
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await gotoPreview(page, base, 'change-order');
    const touch = await page.evaluate(() => {
      const wrap = document.querySelector('.sign-wrap');
      const canvas = document.querySelector('#signCanvas');
      return {
        wrap: wrap ? getComputedStyle(wrap).touchAction : '',
        canvas: canvas ? getComputedStyle(canvas).touchAction : '',
      };
    });
    assert.equal(touch.wrap, 'none');
    assert.ok(['none', 'auto', 'pan-x pan-y'].includes(touch.canvas) || touch.wrap === 'none');
  } finally {
    await browser.close();
    server.close();
  }
});

test('acceptance-checklist 客戶頁四句驗收說明皆顯示', async () => {
  const chromium = await getChromium();
  const { server, base } = await startStaticServer();
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 740 } });
    await gotoPreview(page, base, 'acceptance-checklist');
    await page.waitForSelector('[data-testid="acceptance-notices"]');
    for (const line of acceptanceNoticeLines()) {
      await page.getByText(line, { exact: true }).waitFor({ state: 'visible' });
    }
    assert.equal(
      await page.locator('[data-testid="acceptance-notices"] .notice-line').count(),
      4
    );
  } finally {
    await browser.close();
    server.close();
  }
});

test('漏填必填：紅框並捲至第一個缺漏欄', async () => {
  const chromium = await getChromium();
  const { server, base } = await startStaticServer();
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 420 } });
    await gotoPreview(page, base, 'change-order');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.locator('#btnSubmit').click();
    await page.waitForSelector('label.field.invalid');
    const snap = await page.evaluate(() => {
      const wrap = document.querySelector('label.field.invalid');
      const inp = wrap && (wrap.querySelector('input') || wrap);
      if (!inp || !wrap) return { ok: false };
      const r = inp.getBoundingClientRect();
      const vh = window.innerHeight;
      return {
        ok: true,
        invalid: wrap.classList.contains('invalid'),
        inView: r.top >= -2 && r.bottom <= vh + 2,
        key: inp.getAttribute && inp.getAttribute('data-field-key'),
      };
    });
    assert.ok(snap.ok && snap.invalid, '應標示 invalid');
    assert.ok(snap.inView, '第一個缺漏欄應捲入視窗');
    assert.match(await page.locator('#statusLine').textContent(), /必填|紅框/);
  } finally {
    await browser.close();
    server.close();
  }
});

test('acceptance-checklist 驗收說明＋無缺失可預覽送出', async () => {
  const chromium = await getChromium();
  const { server, base } = await startStaticServer();
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 740 } });
    await gotoPreview(page, base, 'acceptance-checklist');
    await page.waitForSelector('[data-testid="acceptance-notices"]');
    await page.locator('[data-field-key="project_no"]').fill('7701');
    await page.locator('[data-field-key="party_a_name"]').fill('測試屋主');
    await page.locator('[data-field-key="party_a_phone"]').fill('0912000111');
    await page.locator('[data-field-key="party_a_address"]').fill('台南市測試路2號');
    await page.locator('[data-field-key="inspector_name"]').fill('王檢');
    await page.locator('[data-field-key="checklist_date"]').fill('2026-12-29');
    await page.locator('[data-field-key="no_defect"]').check();
    await drawSignature(page);
    await page.locator('#btnSubmit').click();
    await page.waitForFunction(() => /預覽：欄位與簽名完成/.test(document.getElementById('statusLine').textContent || ''), null, {
      timeout: 8000,
    });
  } finally {
    await browser.close();
    server.close();
  }
});

test('acceptance-checklist 草稿 sessionStorage 重整保留', async () => {
  const chromium = await getChromium();
  const { server, base } = await startStaticServer();
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await gotoPreview(page, base, 'acceptance-checklist');
    await page.locator('[data-field-key="project_no"]').fill('draft-8801');
    await page.waitForTimeout(400);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-field-key="project_no"]');
    const val = await page.locator('[data-field-key="project_no"]').inputValue();
    assert.equal(val, 'draft-8801');
  } finally {
    await browser.close();
    server.close();
  }
});

test('acceptance-checklist 明細輸入游標不彈尾', async () => {
  const chromium = await getChromium();
  const { server, base } = await startStaticServer();
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await gotoPreview(page, base, 'acceptance-checklist');
    const cell = page.locator('[data-repeater-key="defect_lines"] .cell-inp[data-col="location"]').first();
    await cell.click();
    await cell.fill('客廳');
    await page.evaluate(() => {
      const el = document.querySelector(
        '[data-repeater-key="defect_lines"] .cell-inp[data-col="location"]'
      );
      el.focus();
      el.setSelectionRange(1, 1);
    });
    await cell.type('x', { delay: 30 });
    const caret = await page.evaluate(() => {
      const el = document.querySelector(
        '[data-repeater-key="defect_lines"] .cell-inp[data-col="location"]'
      );
      return { start: el.selectionStart, end: el.selectionEnd, val: el.value };
    });
    assert.equal(caret.val, '客x廳');
    assert.ok(caret.start > 0 && caret.start < caret.val.length);
  } finally {
    await browser.close();
    server.close();
  }
});

function screenshotOutputDir() {
  const candidates = [
    process.env.ESIGN_SCREENSHOT_DIR,
    path.join(root, '.ci-screenshots'),
    path.join('/tmp', 'esign-screenshots'),
  ].filter(Boolean);
  for (const dir of candidates) {
    try {
      mkdirSync(dir, { recursive: true });
      return dir;
    } catch {
      /* try next */
    }
  }
  const fallback = path.join('/tmp', 'esign-screenshots');
  mkdirSync(fallback, { recursive: true });
  return fallback;
}

async function saveShot(page, filename) {
  const artifactPath = path.join(screenshotOutputDir(), filename);
  await page.screenshot({ path: artifactPath, fullPage: true });
  const storeMedia =
    '/cursor/stores/bc-f41e53ba-92dd-445c-ac73-43b568c44a6a/media';
  try {
    accessSync(path.dirname(storeMedia), constants.W_OK);
    mkdirSync(storeMedia, { recursive: true });
    copyFileSync(artifactPath, path.join(storeMedia, filename));
  } catch {
    /* GitHub Actions：不可寫 store，僅保留 workspace／tmp */
  }
  try {
    const artifacts = '/opt/cursor/artifacts';
    mkdirSync(artifacts, { recursive: true });
    copyFileSync(artifactPath, path.join(artifacts, filename));
  } catch {
    /* optional cloud agent artifacts */
  }
}

async function assertSignatureVisible(page) {
  const stats = await page.evaluate(() => {
    const c = document.getElementById('signCanvas');
    if (!c) return { ok: false };
    const ctx = c.getContext('2d');
    const w = c.width;
    const h = c.height;
    let dark = 0;
    const img = ctx.getImageData(0, 0, w, h).data;
    for (let i = 0; i < img.length; i += 4) {
      if (img[i] + img[i + 1] + img[i + 2] < 720) dark += 1;
    }
    return { ok: dark > 40, dark };
  });
  assert.ok(stats.ok, 'signature strokes visible on canvas');
}

function resolvePdfJsModule() {
  const candidates = [
    process.env.PLAYWRIGHT_MODULE_PATH
      ? path.join(
          path.dirname(process.env.PLAYWRIGHT_MODULE_PATH),
          '..',
          'pdfjs-dist',
          'legacy',
          'build',
          'pdf.mjs'
        )
      : '',
    path.join(root, '.pw-ci', 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.mjs'),
    path.join(root, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.mjs'),
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      accessSync(p, constants.R_OK);
      return pathToFileURL(p).href;
    } catch {
      /* next */
    }
  }
  throw new Error('pdfjs-dist not found for PDF text probe');
}

async function extractPdfPageTexts(pdfBuf) {
  const pdfjs = await import(resolvePdfJsModule());
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdfBuf) }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    pages.push(tc.items.map((x) => x.str).join(''));
  }
  return { pages, numPages: doc.numPages };
}

/** A4 高度（px，96dpi）下檢查區塊是否被分頁切開。 */
async function assertPrintLayoutNoSplits(page) {
  const result = await page.evaluate(() => {
    const pageHeightPx = (297 / 25.4) * 96;
    function spanEl(el, label) {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const top = r.top + window.scrollY;
      const bottom = r.bottom + window.scrollY;
      const topPage = Math.floor(top / pageHeightPx);
      const bottomPage = Math.floor(Math.max(bottom - 1, top) / pageHeightPx);
      return { sel: label, topPage, bottomPage, height: r.height, top, bottom };
    }
    const spans = [
      spanEl(document.querySelector('.sig-print'), '.sig-print'),
      spanEl(document.querySelector('.sig-print img.sig-img'), '.sig-print img'),
      spanEl(document.querySelector('.sig-print p'), '.sig-print p'),
    ].filter(Boolean);
    return {
      pageHeightPx,
      scrollHeight: document.documentElement.scrollHeight,
      spans,
    };
  });
  assert.ok(result.scrollHeight > result.pageHeightPx * 1.4, 'multi-page print height');
  for (const s of result.spans) {
    assert.equal(
      s.topPage,
      s.bottomPage,
      `${s.sel} must not be cut across a page break (pages ${s.topPage}–${s.bottomPage})`
    );
  }
  return result;
}

const SYN_RECORD = '00000000-0000-4000-8000-000000000101';
const SYN_TOKEN = 'syn-token-batch3-a';

function syntheticChangeOrderFormView() {
  return {
    success: true,
    form: {
      record_id: SYN_RECORD,
      template_id: 'change-order',
      contract_content_hash: 'aaaabbbbccccddddeeeeffff00001111222233334444555566667777',
      locked: false,
      prefilled: {
        change_lines: [
          {
            item_name: '合成明細',
            unit: '式',
            qty: '1',
            unit_price: '1000',
            subtotal: '1000',
            note: '',
          },
        ],
        change_total_amount: '1000',
      },
      template: {
        template_id: 'change-order',
        title: '工程異動單',
      },
    },
  };
}

async function gotoSyntheticSignPage(page, base) {
  const url =
    base +
    '/modules/projects/esign-form.html?record_id=' +
    encodeURIComponent(SYN_RECORD) +
    '&token=' +
    encodeURIComponent(SYN_TOKEN);
  await page.goto(url, GOTO_OPTS);
  await page.waitForSelector('#formRoot:not(.hidden)', { timeout: FORM_VISIBLE_MS });
}

test('real submit: double-click sends exactly one synthetic receipt', async () => {
  const chromium = await getChromium();
  let submitCalls = 0;
  const { server, base } = await startStaticServer({
    mockGas: async (payload) => {
      if (payload.action === 'esign_form_get') {
        return syntheticChangeOrderFormView();
      }
      if (payload.action === 'esign_form_submit') {
        submitCalls += 1;
        return {
          success: true,
          form: {
            status: 'signed',
            locked: true,
            party_a_signed_at: '2026-12-29T10:00:00+08:00',
          },
        };
      }
      return { success: false, message: 'unknown action' };
    },
  });
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await gotoSyntheticSignPage(page, base);
    await fillChangeOrderEditableFields(page);
    await drawSignature(page);
    const btn = page.locator('#btnSubmit');
    await btn.click();
    await btn.click({ force: true, timeout: 50 }).catch(() => {});
    await page.waitForFunction(
      () => /已送出|感謝/.test(document.getElementById('doneMsg')?.textContent || ''),
      null,
      { timeout: 12_000 }
    );
    assert.equal(submitCalls, 1, 'only one backend submit');
  } finally {
    await browser.close();
    server.close();
  }
});

test('real submit: failure then retry succeeds once', async () => {
  const chromium = await getChromium();
  let submitCalls = 0;
  const { server, base } = await startStaticServer({
    mockGas: async (payload) => {
      if (payload.action === 'esign_form_get') {
        return syntheticChangeOrderFormView();
      }
      if (payload.action === 'esign_form_submit') {
        submitCalls += 1;
        if (submitCalls === 1) {
          return { success: false, message: '合成暫時失敗' };
        }
        return {
          success: true,
          form: {
            status: 'signed',
            locked: true,
            party_a_signed_at: '2026-12-29T10:05:00+08:00',
          },
        };
      }
      return { success: false, message: 'unknown action' };
    },
  });
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await gotoSyntheticSignPage(page, base);
    await fillChangeOrderEditableFields(page);
    await drawSignature(page);
    await page.locator('#btnSubmit').click();
    await page.waitForFunction(
      () => /合成暫時失敗/.test(document.getElementById('statusLine')?.textContent || ''),
      null,
      { timeout: 10_000 }
    );
    assert.equal(await page.locator('#btnSubmit').isDisabled(), false);
    await page.locator('#btnSubmit').click();
    await page.waitForFunction(
      () => /已送出|感謝/.test(document.getElementById('doneMsg')?.textContent || ''),
      null,
      { timeout: 12_000 }
    );
    assert.equal(submitCalls, 2);
  } finally {
    await browser.close();
    server.close();
  }
});

for (const width of [375, 390]) {
  test(`touch signing screenshot @ ${width}px — synthetic open, submit enabled`, async () => {
    const chromium = await getChromium();
    const { server, base } = await startStaticServer({
      mockGas: async (payload) => {
        if (payload.action === 'esign_form_get') return syntheticChangeOrderFormView();
        return { success: false, message: 'noop' };
      },
    });
    const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    try {
      const page = await browser.newPage({
        viewport: { width, height: 820 },
        hasTouch: true,
      });
      await gotoSyntheticSignPage(page, base);
      await fillChangeOrderEditableFields(page);
      await drawSignatureTouch(page);
      await assertSignatureVisible(page);
      assert.equal(await page.locator('#btnSubmit').isDisabled(), false, 'submit enabled before capture');
      const overflow = await page.evaluate(() => {
        const w = document.documentElement;
        return w.scrollWidth > w.clientWidth + 2;
      });
      assert.equal(overflow, false);
      const signBox = await page.locator('#signSection').boundingBox();
      assert.ok(signBox && signBox.height > 10);
      await saveShot(page, `esign-touch-sign-${width}px.png`);
    } finally {
      await browser.close();
      server.close();
    }
  });
}

test('print PDF: signature block stays on one page (avoid-break)', async () => {
  const chromium = await getChromium();
  const engineUrl = pathToFileURL(
    path.join(root, 'modules/projects/js/esign-form-engine.js')
  ).href;
  const { buildPrintHtml } = await import(engineUrl);
  const tplPath = path.join(
    root,
    'modules/projects/data/esign-forms/change-order-2026-1229.json'
  );
  const tpl = JSON.parse(readFileSync(tplPath, 'utf8'));
  const lines = [];
  for (let i = 0; i < 36; i++) {
    lines.push({
      item_name: '合成工程項目' + String(i + 1),
      unit: '式',
      qty: '1',
      unit_price: '1200',
      subtotal: '1200',
      note: '長文備註填充以迫使分頁',
    });
  }
  const answers = {
    party_a_name: '王測試',
    form_date: '115/12/29',
    project_no: '80099',
    project_address: '台南市東區測試路1號',
    change_lines: lines,
    change_total_amount: String(1200 * lines.length),
    roc_year: '115',
    roc_month: '12',
    roc_day: '29',
  };
  const tinySig =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  let inner = buildPrintHtml(tpl, answers, tinySig, '2026-12-29T10:00:00+08:00');
  inner = inner.replace(
    '<div class="avoid-break sig-print">',
    '<div class="avoid-break sig-print"><span style="font-family:Helvetica,Arial,sans-serif;font-size:11pt">OWNER_SIGN_CLOSING</span>'
  );
  inner = inner.replace(
    '簽署時間（台北）',
    '<span style="font-family:Helvetica,Arial,sans-serif;font-size:10pt">SIGNED_TIME_TPE</span>簽署時間（台北）'
  );
  const formHtml = readFileSync(
    path.join(root, 'modules/projects/esign-form.html'),
    'utf8'
  );
  const printCss = formHtml.match(/@media print\s*\{[\s\S]*?\n    \}/)?.[0] || '';
  const fullHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>
    @page { size: A4; margin: 12mm; }
    body{font-family:"Microsoft JhengHei",sans-serif;margin:0;padding:12px}
    ${printCss.replace('@media print', '@media all')}
    #printArea{display:block !important}
    </style></head><body><div id="printArea">${inner}</div></body></html>`;

  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent(fullHtml, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });
    await assertPrintLayoutNoSplits(page);
    const pdfBuf = await page.pdf({ format: 'A4', printBackground: true });
    const { pages, numPages } = await extractPdfPageTexts(pdfBuf);
    assert.ok(numPages >= 2, 'expected multi-page PDF');
    const fullText = pages.join('\n');
    assert.match(fullText, /OWNER_SIGN_CLOSING/);
    assert.match(fullText, /SIGNED_TIME_TPE/);
    const closingPages = pages
      .map((text, i) => ({ text, i }))
      .filter((p) => /OWNER_SIGN_CLOSING|SIGNED_TIME_TPE/.test(p.text));
    assert.ok(closingPages.length >= 1, 'signature block markers in PDF text');
    const blockPage = closingPages[closingPages.length - 1].text;
    assert.match(blockPage, /OWNER_SIGN_CLOSING/);
    assert.match(blockPage, /SIGNED_TIME_TPE/);
    assert.equal(
      pages.filter((p) => p.includes('SIGNED_TIME_TPE')).length,
      1,
      'signed-time marker must not split across pages'
    );
  } finally {
    await browser.close();
  }
});

test('startup-mandate 第六條無重複靜態方框', async () => {
  const chromium = await getChromium();
  const { server, base } = await startStaticServer();
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await gotoPreview(page, base, 'startup-mandate');
    const bodyText = await page.locator('.article').filter({ hasText: '如何得知' }).locator('.body').textContent();
    assert.doesNotMatch(bodyText || '', /□ Facebook/);
    const checks = await page.locator('input[data-field-key^="referral_"][type="checkbox"]').count();
    assert.ok(checks >= 5);
  } finally {
    await browser.close();
    server.close();
  }
});
}); // describe playwright serial