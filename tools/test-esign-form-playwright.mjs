/**
 * GB-95 esign-form Playwright：375px＋桌面、防連點、多表單渲染
 */
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

async function startStaticServer() {
  const server = createServer(async (req, res) => {
    try {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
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