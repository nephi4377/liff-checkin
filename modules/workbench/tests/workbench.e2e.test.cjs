/**
 * 個人工作台 E2E：同一組假 LINE／假後端，舊打卡頁與工作台各按一次打卡，
 * 比對送到打卡後端的欄位、來源標記、離場說明與離線暫存完全一致；再驗派工區。
 * 需 playwright（CI：NODE_PATH 指向暫存安裝目錄）。WB_E2E_VIDEO_DIR 有值時錄影。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../../..');
const ATT_GAS = 'https://script.google.com/macros/s/AKfycbz5-DUPNNciVdvE5wrOogNgxYt8EpDZppAe9f2cUh8pW9y3i29fB6n0RA5r-A5KuAiz/exec';
const TODO_GAS = 'https://script.google.com/macros/s/AKfycbwbEVAfoO9eRzcUSfESIwih1Poub657h_9jz5UcqTXbxsDQOZ3mjLm1nHZfn_WM2K8/exec';
const SITE = { siteName: '測試案場', latitude: 25.0330, longitude: 121.5654 };
const ON_SITE = { latitude: 25.0331, longitude: 121.5655 };
const OFF_SITE = { latitude: 24.1477, longitude: 120.6736 };
const WB_LIFF = '2007974938-TestAbcd';
const VIDEO_DIR = process.env.WB_E2E_VIDEO_DIR || '';
const VIEWPORT = { width: 420, height: 900 };

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css' };

function startServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(ROOT, urlPath);
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const FAKE_ID_TOKEN = ['{"alg":"HS256"}', JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }), 'sig']
  .map((p, i) => (i < 2 ? Buffer.from(p).toString('base64url') : p)).join('.');

const LIFF_STUB = `
window.liff = {
  init: () => Promise.resolve(),
  isLoggedIn: () => true,
  login: () => {},
  getProfile: () => Promise.resolve({ userId: 'U_e2e_ende', displayName: '恩德' }),
  getIDToken: () => '${FAKE_ID_TOKEN}',
  isInClient: () => true,
  closeWindow: () => { window.__closed = true; }
};`;

const CURSOR_JS = `
(() => {
  const dot = document.createElement('div');
  dot.style.cssText = 'position:fixed;z-index:99999;width:18px;height:18px;border-radius:50%;background:rgba(239,68,68,.75);border:2px solid #fff;pointer-events:none;left:-40px;top:-40px;transition:left .08s,top .08s';
  const add = () => document.body && document.body.appendChild(dot);
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', add) : add();
  addEventListener('mousemove', (e) => { dot.style.left = (e.clientX - 9) + 'px'; dot.style.top = (e.clientY - 9) + 'px'; }, true);
})();`;

const TASKS = [
  { id: 'task-a', caseNo: '812', title: '浴室防水第二道', assigneeId: 'ops-ende', urgency: 'urgent', dueDate: '2026-12-15', detail: '注意排水孔' },
  { id: 'task-b', title: '倉庫整理', assigneeId: 'ops-ende' },
  { id: 'task-c', caseNo: '700', title: '別人的工作', assigneeId: 'ops-ayong' },
  { id: 'task-d', title: '已丟垃圾桶', assigneeId: 'ops-ende', trashedAt: 1 }
];

async function newPage(browser, opts = {}) {
  const ctxOpts = {
    viewport: VIEWPORT,
    geolocation: opts.geo || ON_SITE,
    permissions: ['geolocation'],
    locale: 'zh-TW',
    timezoneId: 'Asia/Taipei'
  };
  if (opts.video && VIDEO_DIR) ctxOpts.recordVideo = { dir: VIDEO_DIR, size: VIEWPORT };
  const context = opts.context || (await browser.newContext(ctxOpts));
  if (opts.video && VIDEO_DIR) await context.addInitScript(CURSOR_JS);
  const log = { checkins: [], reasons: [], todo: [], reports: [] };
  await context.route('https://cdn.tailwindcss.com/**', (r) =>
    process.env.WB_E2E_TAILWIND ? r.continue() : r.fulfill({ contentType: 'text/javascript', body: '' }));
  await context.route('**/modules/workbench/workbench-config.js*', (r) =>
    r.fulfill({ contentType: 'text/javascript', body: `window.WORKBENCH_CONFIG = { LIFF_ID: ${JSON.stringify(opts.configLiffId || '')} };` }));
  await context.route('https://static.line-scdn.net/**', (r) => r.fulfill({ contentType: 'text/javascript', body: LIFF_STUB }));
  await context.route(ATT_GAS + '**', async (r) => {
    const u = new URL(r.request().url());
    const q = Object.fromEntries(u.searchParams.entries());
    const keys = [...u.searchParams.keys()];
    const action = q.action;
    if (action === 'get_all_sites') return r.fulfill({ json: { success: true, data: [SITE] } });
    if (action === 'get_report') {
      log.reports.push(q);
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
      const punches = (opts.serverPunches || ['00:00']).map((time) => ({ time }));
      return r.fulfill({ json: { records: { U_e2e_ende: { dailyData: { [today]: { punches } } } } } });
    }
    if (action === 'update_off_site_reason') {
      log.reasons.push({ q, keys });
      return r.fulfill({ json: { success: true } });
    }
    log.checkins.push({ q, keys });
    if (opts.checkinFails) return r.abort('internetdisconnected');
    const onSite = !(opts.geo && opts.geo === OFF_SITE);
    return r.fulfill({ json: { status: 'success', message: '打卡成功！\n預計下班：17:30', onSite, offSiteAnomaly: '', offSiteReasonDisplay: '' } });
  });
  await context.route(TODO_GAS + '**', async (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    log.todo.push(body);
    if (opts.todoFails) return r.fulfill({ status: 500, body: 'boom' });
    if (body.action === 'todo_list') {
      return r.fulfill({ json: { success: true, tasks: TASKS, workers: [{ id: 'ops-ende', name: '恩德' }, { id: 'ops-ayong', name: '阿勇' }], deletedIds: [] } });
    }
    if (body.action === 'todo_update') {
      return r.fulfill({ json: { success: true, task: { ...TASKS.find((t) => t.id === body.task.id), ...body.task } } });
    }
    return r.fulfill({ json: { success: false, message: 'unknown' } });
  });
  const page = await context.newPage();
  if (process.env.WB_E2E_DEBUG) {
    page.on('console', (m) => console.log('[console]', m.text()));
    page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  }
  return { context, page, log };
}

async function punch(page) {
  const btn = page.locator('#checkin-button');
  await assert.doesNotReject(btn.waitFor({ state: 'visible' }));
  await page.waitForFunction(() => !document.getElementById('checkin-button').disabled, null, { timeout: 15000 });
  // 打卡鈕有脈動動畫，Playwright 判定「不穩定」；這裡只略過穩定檢查
  await btn.hover({ force: true });
  await btn.click({ force: true });
}

/** 比對時去掉每次都會變的值 */
function normalizeCheckin(entry) {
  const q = { ...entry.q };
  assert.match(String(q.clientTimestamp), /^\d{13}$/);
  assert.match(String(q.pageInstance), /^[a-z0-9]+-[a-z0-9]{1,6}$/);
  assert.match(String(q.offSiteAnomaly), /^(離場未填說明\+)?\[軌跡\]開頁@\d{2}:\d{2}/);
  q.clientTimestamp = '<ts>';
  q.pageInstance = '<pi>';
  q.offSiteAnomaly = String(q.offSiteAnomaly).replace(/\[軌跡\].*$/, '[軌跡]…');
  return { keys: entry.keys, q };
}

let server;
let base;
let browser;

test.before(async () => {
  server = await startServer();
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) server.close();
});

const OLD_URL = () => `${base}/modules/attendance/checkin.html`;
const WB_URL = (extra = '') => `${base}/modules/workbench/index.html?liffId=${WB_LIFF}${extra}`;

test('沒設定 LIFF：不開放打卡、說明清楚', async () => {
  const { context, page, log } = await newPage(browser);
  await page.goto(`${base}/modules/workbench/index.html`);
  await page.waitForFunction(() => document.getElementById('message').textContent.includes('LINE 登入還沒設定好'));
  assert.equal(await page.locator('#checkin-button').isDisabled(), true);
  assert.equal(log.checkins.length, 0);
  await context.close();
});

test('在案場打卡：送出欄位、順序、來源與舊打卡頁完全相同', async () => {
  const oldRun = await newPage(browser);
  await oldRun.page.goto(OLD_URL());
  await punch(oldRun.page);
  await oldRun.page.waitForFunction(() => document.getElementById('message').textContent.includes('打卡成功'));
  await oldRun.context.close();

  const wb = await newPage(browser);
  await wb.page.goto(WB_URL());
  await punch(wb.page);
  await wb.page.waitForFunction(() => document.getElementById('message').textContent.includes('打卡成功'));
  await wb.page.waitForTimeout(500);
  assert.equal(await wb.page.evaluate(() => window.__closed === true), false, '工作台不自動關窗');

  assert.equal(oldRun.log.checkins.length, 1);
  assert.equal(wb.log.checkins.length, 1);
  const a = normalizeCheckin(oldRun.log.checkins[0]);
  const b = normalizeCheckin(wb.log.checkins[0]);
  assert.deepEqual(b, a);
  assert.deepEqual(b.keys, ['userId', 'userName', 'lat', 'lon', 'clientTimestamp', 'pageInstance', 'offSiteAnomaly', 'source']);
  assert.equal(b.q.source, 'richmenu');
  assert.equal(b.q.userName, '恩德');
  await wb.context.close();
});

test('網址帶 source=hub 時，兩頁都標 hub', async () => {
  const runs = [];
  for (const url of [`${OLD_URL()}?source=hub`, WB_URL('&source=hub')]) {
    const r = await newPage(browser);
    await r.page.goto(url);
    await punch(r.page);
    await r.page.waitForFunction(() => document.getElementById('message').textContent.includes('打卡成功'));
    runs.push(r.log.checkins[0].q.source);
    await r.context.close();
  }
  assert.deepEqual(runs, ['hub', 'hub']);
});

test('離場打卡＋離場說明：兩次送出都與舊頁相同', async () => {
  const results = [];
  for (const url of [OLD_URL(), WB_URL()]) {
    const r = await newPage(browser, { geo: OFF_SITE });
    await r.page.goto(url);
    await punch(r.page);
    await r.page.locator('#offSitePanel').waitFor({ state: 'visible' });
    await r.page.locator('.off-site-chip', { hasText: '外勤／其他地點' }).click();
    await r.page.locator('#offSiteReasonNote').fill('去拿材料');
    await r.page.locator('#checkin-button').click({ force: true });
    await r.page.waitForFunction(() => document.getElementById('checkin-button').textContent.includes('打卡完成'));
    assert.equal(r.log.reasons.length, 1);
    const reason = { ...r.log.reasons[0].q };
    assert.match(reason.offSiteAnomaly, /^離場未填說明\+\[軌跡\]開頁@/);
    reason.offSiteAnomaly = reason.offSiteAnomaly.replace(/\[軌跡\].*$/, '[軌跡]…');
    reason.clientTimestamp = reason.clientTimestamp === r.log.checkins[0].q.clientTimestamp ? '<same-as-checkin>' : 'MISMATCH';
    results.push({ checkin: normalizeCheckin(r.log.checkins[0]), reasonKeys: r.log.reasons[0].keys, reason });
    await r.context.close();
  }
  assert.deepEqual(results[1], results[0]);
  assert.equal(results[1].reason.offSiteReasonTags, JSON.stringify(['外勤／其他地點']));
  assert.equal(results[1].reason.offSiteReasonNote, '去拿材料');
  assert.equal(results[1].checkin.q.offSiteAnomaly, '離場未填說明+[軌跡]…');
});

test('斷線時暫存：離線佇列內容與舊頁同格式、同一個暫存位置', async () => {
  const queues = [];
  for (const url of [OLD_URL(), WB_URL()]) {
    const r = await newPage(browser, { checkinFails: true });
    await r.page.goto(url);
    await punch(r.page);
    await r.page.waitForFunction(() => document.getElementById('message').textContent.includes('紀錄已暫存'), null, { timeout: 30000 });
    const q = await r.page.evaluate(() => JSON.parse(localStorage.getItem('checkin_offline_queue') || '[]'));
    assert.equal(q.length, 1);
    queues.push(Object.keys(q[0]));
    await r.context.close();
  }
  assert.deepEqual(queues[1], queues[0]);
});

test('派工：只列我的、可標完成、施工回報先說明一案；今日次數', async () => {
  const r = await newPage(browser, { video: true });
  await r.page.goto(WB_URL());
  const list = r.page.locator('#wb-task-list');
  await list.locator('[data-task="task-a"]').waitFor();
  const ids = await list.locator('[data-task]').evaluateAll((els) => els.map((e) => e.getAttribute('data-task')));
  assert.deepEqual(ids, ['task-a', 'task-b']);
  assert.match(await r.page.locator('#wb-dispatch-state').textContent(), /更新於 \d{2}:\d{2}/);
  await r.page.waitForFunction(() => /今天已打 1 次，最後 00:00/.test(document.getElementById('wb-today-text').textContent));

  const doneBtn = list.locator('[data-task="task-b"] button[data-act="toggle"]');
  await doneBtn.hover();
  await doneBtn.click();
  await r.page.locator('#wb-done-list [data-task="task-b"]').waitFor({ state: 'attached' });
  await r.page.locator('#wb-done-wrap summary').click();
  const upd = r.log.todo.find((b) => b.action === 'todo_update');
  assert.equal(upd.liff_id_token, FAKE_ID_TOKEN);
  assert.equal(upd.clientRole, 'worker');
  assert.deepEqual(Object.keys(upd.task), ['id', 'completed', 'completedAt']);
  assert.equal(upd.task.completed, true);

  const repBtn = list.locator('[data-task="task-a"] button[data-act="report"]');
  await repBtn.hover();
  await repBtn.click();
  await r.page.locator('#wb-report-sheet').waitFor({ state: 'visible' });
  assert.match(await r.page.locator('#wb-report-text').textContent(), /案號(是)? ?812.*只會歸到這一案/);
  await r.page.waitForTimeout(800);
  await r.page.locator('#wb-report-cancel').click();

  await punch(r.page);
  await r.page.waitForFunction(() => /今天已打 2 次/.test(document.getElementById('wb-today-text').textContent));
  await r.page.waitForTimeout(1200);
  assert.equal(await r.page.locator('#wb-appeal').getAttribute('href'), 'https://liff.line.me/2007974938-2nPKg3J0#/my-personal');
  const video = r.page.video();
  await r.context.close();
  if (video) process.env.WB_E2E_LAST_VIDEO = await video.path();
});

test('今日次數：雲端 0 筆、打一次卡顯示 1 次（不重複計）', async () => {
  const r = await newPage(browser, { serverPunches: [] });
  await r.page.goto(WB_URL());
  await r.page.waitForFunction(() => /已更新/.test(document.getElementById('wb-today-state').textContent));
  assert.equal(await r.page.locator('#wb-today-text').textContent(), '今天還沒打卡');
  await punch(r.page);
  await r.page.waitForFunction(() => document.getElementById('message').textContent.includes('打卡成功'));
  assert.match(await r.page.locator('#wb-today-text').textContent(), /^今天已打 1 次，最後 \d{2}:\d{2}$/);
  await r.context.close();
});

test('網址帶別的 channel 的 liffId：不開放打卡', async () => {
  const r = await newPage(browser);
  await r.page.goto(`${base}/modules/workbench/index.html?liffId=1234567890-EvilAbcd`);
  await r.page.waitForFunction(() => document.getElementById('message').textContent.includes('LINE 登入還沒設定好'));
  assert.equal(await r.page.evaluate(() => localStorage.getItem('checkin_user_profile_cache')), null);
  await r.context.close();
});

test('設定檔已填 LIFF ID：網址參數無效', async () => {
  const r = await newPage(browser, { configLiffId: '2007974938-CfgAbcd1' });
  await r.page.goto(WB_URL());
  await r.page.waitForFunction(() => document.getElementById('wb-today-text').textContent.length > 0);
  assert.equal(await r.page.evaluate(() => CONSTANTS.LIFF_ID), '2007974938-CfgAbcd1');
  await r.context.close();
});

test('打完卡、雲端已記到這筆後重開：仍是 1 次（跨分鐘不重算）', async () => {
  const r = await newPage(browser, { serverPunches: [] });
  await r.page.goto(WB_URL());
  await punch(r.page);
  await r.page.waitForFunction(() => document.getElementById('message').textContent.includes('打卡成功'));
  const sentMs = Number(r.log.checkins[0].q.clientTimestamp);
  // 最壞情況：雲端記的分鐘比本機紀錄早 1 分鐘
  const hm = new Date(sentMs - 60000 + 8 * 3600000).toISOString().slice(11, 16);
  await r.page.close();
  const r2 = await newPage(browser, { context: r.context, serverPunches: [hm] });
  await r2.page.goto(WB_URL());
  await r2.page.waitForFunction(() => /已更新/.test(document.getElementById('wb-today-state').textContent));
  assert.equal(await r2.page.locator('#wb-today-text').textContent(), `今天已打 1 次，最後 ${hm}`);
  assert.doesNotMatch(await r2.page.locator('#wb-today-note').textContent(), /寫入/);
  await r.context.close();
});

test('派工讀不到：打卡鈕照常可按，先顯示上次快取', async () => {
  const context = await browser.newContext({ viewport: VIEWPORT, geolocation: ON_SITE, permissions: ['geolocation'] });
  const first = await newPage(browser, { context });
  await first.page.goto(WB_URL());
  await first.page.locator('#wb-task-list [data-task="task-a"]').waitFor();
  await first.page.close();
  await context.unrouteAll({ behavior: 'ignoreErrors' });

  const second = await newPage(browser, { context, todoFails: true });
  await second.page.goto(WB_URL());
  await second.page.locator('#wb-task-list [data-task="task-a"]').waitFor();
  await second.page.waitForFunction(() => /更新失敗，先顯示上次內容/.test(document.getElementById('wb-dispatch-state').textContent));
  await second.page.waitForFunction(() => !document.getElementById('checkin-button').disabled, null, { timeout: 15000 });
  await context.close();
});
