/**
 * GB-92 隔離 HUB 殼層 + 合成聊天 UI 瀏覽器驗收（375px）
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
import {
  PERSONA_A,
  PERSONA_B,
  GB92_SYNTH_CONTROLLED_LINK,
  GB92_SYNTH_PROJECT_A,
  GB92_SYNTH_PROJECT_B,
} from '../harness/synthetic-personas.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const HARNESS = '/tools/lv2-assistant-web/harness';
const VIEWPORT = { width: 375, height: 812 };
const COOLDOWN_MS = 800;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css',
};

function startServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(ROOT, urlPath);
    if (!file.startsWith(ROOT)) {
      res.writeHead(403);
      return res.end();
    }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      file = path.join(file, 'index.html');
    }
    if (!fs.existsSync(file)) {
      res.writeHead(404);
      return res.end('404');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function shellUrl(base, persona, options = {}) {
  const q = new URLSearchParams({
    uid: persona.user_id,
    name: persona.display_name,
    permission: String(persona.permission),
    projects: persona.authorized_project_ids.join(','),
  });
  if (options.reset) q.set('gb92_reset', '1');
  return `${base}${HARNESS}/hub-shell.html?${q}`;
}

function attachDialogAcceptor(page) {
  const accept = (d) => d.accept();
  page.on('dialog', accept);
  return () => page.off('dialog', accept);
}

async function stubTailwind(context) {
  await context.route('https://cdn.tailwindcss.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/javascript', body: '/* tailwind stub */' }),
  );
}

async function assertNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => {
    const el = document.documentElement;
    return el.scrollWidth > el.clientWidth + 1;
  });
  assert.equal(overflow, false, '375px 視窗不應水平溢位');
}

async function simFrame(page) {
  const frame = page.frame({ url: /lv2-assistant-sim-ui/ });
  assert.ok(frame, 'iframe 應載入合成 UI');
  await frame.waitForSelector('#main:not(.hidden)', { timeout: 20000 });
  return frame;
}

async function submitChat(frame, { text, projectId, attach, shortcut } = {}) {
  if (shortcut || projectId) {
    await frame.locator('#more-options').evaluate((el) => { el.open = true; });
  }
  if (shortcut) {
    await frame.locator(`[data-shortcut-id="${shortcut}"]`).click();
  }
  if (projectId) {
    await frame.selectOption('#project_id', projectId);
  }
  await frame.fill('#instruction', text);
  if (attach) {
    await frame.locator('#btn-attach').click();
    await frame.locator('#attach-row').evaluate((el) => el.classList.remove('hidden'));
    await frame.fill('#dropbox_url', GB92_SYNTH_CONTROLLED_LINK);
    await frame.locator('#btn-add-link').click();
  }
  await frame.locator('#btn-submit').click();
  await frame.waitForFunction(() => {
    const s = document.getElementById('status')?.textContent || '';
    return s.includes('已送出') || s.includes('正在處理') || s.includes('已經完成')
      || s.includes('失敗') || s.includes('逾時') || s.includes('撤銷') || s.includes('擋') || s.includes('還不確定');
  }, null, { timeout: 8000 });
}

async function waitJobDone(frame, jobId) {
  await frame.waitForFunction(
    (jid) => {
      const row = document.querySelector(`#chat-thread [data-job-id="${jid}"]`);
      return row && (row.getAttribute('data-ui-bucket') === 'done' || (row.textContent || '').includes('已完成'));
    },
    jobId,
    { timeout: 12000 },
  );
}

test('瀏覽器：聊天一次送出（含附檔）到完成', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    attachDialogAcceptor(page);
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = await simFrame(page);
    await assertNoHorizontalOverflow(child);
    const submitBox = await child.locator('#btn-submit').boundingBox();
    assert.ok(submitBox, '送出鈕應可見');

    await child.evaluate((p) => {
      window.__gb92Harness.pendingFileId = p.input_file_id;
      window.__gb92Harness.pendingFileSize = p.input_size_bytes;
    }, PERSONA_A);
    await submitChat(child, {
      text: `請整理 ${GB92_SYNTH_PROJECT_A} 的會議重點`,
      attach: true,
    });
    const jobId = await child.evaluate(() => window.__gb92Harness.activeJobId);
    assert.ok(jobId.startsWith('gb92-'), 'job_id 格式應為合成前綴');
    await waitJobDone(child, jobId);
    const view = await child.evaluate((jid) => window.__gb92Harness.controller.getJobView(jid), jobId);
    assert.equal(view.job.project_id, GB92_SYNTH_PROJECT_A);
    assert.equal(view.job.status, 'done');
    const threadText = await child.locator('#chat-thread').innerText();
    assert.ok(threadText.includes('助理'));
    assert.ok(!threadText.includes('建立工作'));
    assert.ok(!threadText.includes('Dot'));
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：不選案件也可送出', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = await simFrame(page);
    await submitChat(child, { text: '幫我整理內部會議重點' });
    const jobId = await child.evaluate(() => window.__gb92Harness.activeJobId);
    const view = await child.evaluate((jid) => window.__gb92Harness.controller.getJobView(jid), jobId);
    assert.equal(view.job.project_id, 'unspecified');
    assert.equal(view.job.case_unspecified, true);
    const threadText = await child.locator('#chat-thread').innerText();
    assert.ok(threadText.includes('未指定案件'));
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：快捷寫報價單只產草稿類型', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = await simFrame(page);
    await submitChat(child, {
      text: `幫我寫 ${GB92_SYNTH_PROJECT_A} 客廳油漆報價`,
      shortcut: 'quote',
    });
    const jobId = await child.evaluate(() => window.__gb92Harness.activeJobId);
    const view = await child.evaluate((jid) => window.__gb92Harness.controller.getJobView(jid), jobId);
    assert.equal(view.job.task_type, 'draft_proposal');
    assert.match(view.job.instruction_text, /只產出報價草稿/);
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：完成後可繼續問', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = await simFrame(page);
    await submitChat(child, { text: `請摘要 ${GB92_SYNTH_PROJECT_A}`, shortcut: 'summarize' });
    const firstId = await child.evaluate(() => window.__gb92Harness.activeJobId);
    await waitJobDone(child, firstId);
    await child.locator(`[data-follow-job-id="${firstId}"]`).click();
    await child.waitForTimeout(COOLDOWN_MS + 80);
    await submitChat(child, { text: '再列三個重點' });
    const secondId = await child.evaluate(() => window.__gb92Harness.activeJobId);
    assert.notEqual(secondId, firstId);
    const view = await child.evaluate((jid) => window.__gb92Harness.controller.getJobView(jid), secondId);
    assert.equal(view.job.parent_job_id, firstId);
    assert.match(view.job.instruction_text, /【接續上一則】/);
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：員工乙權限隔離＋甲不可見乙案', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });

  try {
    const ctxA = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(ctxA);
    const pageA = await ctxA.newPage();
    await pageA.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const childA = await simFrame(pageA);
    await submitChat(childA, { text: `請整理 ${GB92_SYNTH_PROJECT_A}` });
    const jobA = await childA.evaluate(() => window.__gb92Harness.activeJobId);

    const ctxB = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(ctxB);
    const pageB = await ctxB.newPage();
    await pageB.goto(shellUrl(base, PERSONA_B, { reset: true }), { waitUntil: 'networkidle' });
    const childB = await simFrame(pageB);

    const denied = await childB.evaluate((jid) => window.__gb92Harness.controller.getJobView(jid), jobA);
    assert.equal(denied.ok, false);
    assert.ok(['SCOPE_DENIED', 'NOT_FOUND'].includes(denied.code));

    await submitChat(childB, { text: `請整理 ${GB92_SYNTH_PROJECT_B}` });
    const jobB = await childB.evaluate(() => window.__gb92Harness.activeJobId);
    const listText = await childB.locator('#chat-thread').innerText();
    assert.ok(listText.includes(GB92_SYNTH_PROJECT_B) || listText.includes(jobB));
    assert.ok(!listText.includes(jobA), '乙的清單不應出現甲的工作編號');
    await assertNoHorizontalOverflow(childB);
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：同源雙分頁共享 localStorage — 乙 SCOPE_DENIED（非空 store）', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);

    const pageA = await context.newPage();
    await pageA.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const childA = await simFrame(pageA);
    await submitChat(childA, { text: `請整理 ${GB92_SYNTH_PROJECT_A}` });
    const jobA = await childA.evaluate(() => window.__gb92Harness.activeJobId);

    const storeAfterA = await childA.evaluate(() => {
      const raw = localStorage.getItem('gb92-lv2-assistant-isolated-v1');
      if (!raw) return { ok: false, jobCount: 0 };
      const data = JSON.parse(raw);
      return { ok: true, jobCount: Array.isArray(data.jobs) ? data.jobs.length : 0 };
    });
    assert.ok(storeAfterA.ok && storeAfterA.jobCount >= 1, '甲分頁應寫入共享 store');

    const pageB = await context.newPage();
    await pageB.goto(shellUrl(base, PERSONA_B), { waitUntil: 'networkidle' });
    const childB = await simFrame(pageB);

    const sharedProof = await childB.evaluate(async (jid) => {
      const raw = localStorage.getItem('gb92-lv2-assistant-isolated-v1');
      const data = raw ? JSON.parse(raw) : null;
      const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
      const denied = await window.__gb92Harness.controller.getJobView(jid);
      return {
        jobCount: jobs.length,
        hasJobInStore: jobs.some((j) => j.job_id === jid),
        deniedCode: denied.ok ? null : denied.code,
      };
    }, jobA);

    assert.ok(sharedProof.jobCount >= 1);
    assert.equal(sharedProof.hasJobInStore, true);
    assert.equal(sharedProof.deniedCode, 'SCOPE_DENIED');
    const listText = await childB.locator('#chat-thread').innerText();
    assert.ok(!listText.includes(jobA), '乙清單不應出現甲 job_id');
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：附檔被拒後顯示待送出並可取消', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = await simFrame(page);
    await child.evaluate(() => {
      window.__gb92Harness.pendingPublic = true;
    });
    await child.fill('#instruction', `請整理 ${GB92_SYNTH_PROJECT_A}`);
    await child.locator('#btn-attach').click();
    await child.locator('#attach-row').evaluate((el) => el.classList.remove('hidden'));
    await child.fill('#dropbox_url', 'https://www.dropbox.com/s/public/file.pdf');
    await child.locator('#btn-add-link').click();
    await child.locator('#btn-submit').click();
    await child.waitForFunction(() => {
      const row = document.querySelector('#chat-thread [data-ui-bucket="awaiting_link"]');
      return !!row;
    }, null, { timeout: 8000 });
    const threadText = await child.locator('#chat-thread').innerText();
    assert.ok(threadText.includes('還沒送出'), '被拒附檔後應顯示還沒送出');
    assert.ok(!threadText.includes('處理中'), '未派出不應顯示處理中');
    assert.equal(await child.locator('[data-retry-job-id]').count(), 1);
    await child.locator('[data-cancel-job-id]').click();
    await child.waitForFunction(() => {
      const row = document.querySelector('#chat-thread [data-ui-bucket="revoked"]');
      return !!row;
    }, null, { timeout: 8000 });
    const after = await child.locator('#chat-thread').innerText();
    assert.ok(after.includes('已撤銷'));
    assert.equal(await child.evaluate(() => window.__gb92Harness.getDispatchCount()), 0);
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：回應遺失後重試只建立一筆工作', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = await simFrame(page);
    await child.evaluate(() => {
      const harness = window.__gb92Harness;
      harness.dropNextSubmitResponse = true;
      const flow = harness.flow;
      const origSubmit = flow.submitChat.bind(flow);
      const origList = flow.listJobs.bind(flow);
      let failListAfterDrop = false;
      flow.submitChat = async (input) => {
        const submitted = await origSubmit(input);
        failListAfterDrop = true;
        return submitted;
      };
      flow.listJobs = (viewerUserId, nowMs) => {
        if (failListAfterDrop) {
          failListAfterDrop = false;
          return { ok: false, code: 'NETWORK', message: '主控台暫時無法連線' };
        }
        return origList(viewerUserId, nowMs);
      };
    });
    const text = `請整理 ${GB92_SYNTH_PROJECT_A} 會議重點`;
    await submitChat(child, { text });
    const statusAfterDrop = await child.locator('#status').innerText();
    if (statusAfterDrop.includes('還不確定')) {
      await child.waitForTimeout(COOLDOWN_MS + 80);
      await child.locator('#btn-submit').click();
      await child.waitForFunction(() => {
        const s = document.getElementById('status')?.textContent || '';
        return s.includes('已送出') || s.includes('正在處理') || s.includes('已經完成')
          || s.includes('失敗') || s.includes('逾時') || s.includes('撤銷');
      }, null, { timeout: 8000 });
    }
    const items = await child.locator('#chat-thread [data-job-id]').count();
    assert.equal(items, 1, '回應遺失後重試只應產生一筆工作');
    assert.equal(await child.evaluate(() => window.__gb92Harness.getDispatchCount()), 1);
    const jobId = await child.evaluate(() => window.__gb92Harness.activeJobId
      || document.querySelector('#chat-thread [data-job-id]')?.getAttribute('data-job-id'));
    await waitJobDone(child, jobId);
    const view = await child.evaluate((jid) => window.__gb92Harness.controller.getJobView(jid), jobId);
    assert.equal(view.job.status, 'done');
    const replay = await child.evaluate(async ({ jid, instruction }) => {
      const current = await window.__gb92Harness.controller.getJobView(jid);
      return window.__gb92Harness.controller.submitChat({
        idempotency_key: current.job.idempotency_key,
        instruction_text: instruction,
      });
    }, { jid: jobId, instruction: text });
    assert.equal(replay.ok, true);
    assert.equal(replay.job.job_id, jobId);
    assert.equal(replay.job.status, 'done');
    assert.equal(await child.evaluate(() => window.__gb92Harness.getDispatchCount()), 1);
    assert.equal(await child.locator('#chat-thread [data-job-id]').count(), 1);
    await assertNoHorizontalOverflow(child);
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：重新整理可還原輸入草稿', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = await simFrame(page);
    await child.fill('#instruction', '幫我整理今天的會議重點');
    await child.locator('#btn-attach').click();
    await child.fill('#dropbox_url', GB92_SYNTH_CONTROLLED_LINK);
    await child.locator('#btn-add-link').click();
    await page.reload({ waitUntil: 'networkidle' });
    const restored = await simFrame(page);
    assert.equal(await restored.locator('#instruction').inputValue(), '幫我整理今天的會議重點');
    const listText = await restored.locator('#attach-list').innerText();
    assert.ok(listText.includes('dropbox.com'), '重新整理後應還原已加入的連結');
    await assertNoHorizontalOverflow(restored);
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：送出連點只計入一次', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = await simFrame(page);
    await child.fill('#instruction', `請整理 ${GB92_SYNTH_PROJECT_A}`);
    await child.locator('#btn-submit').dblclick({ delay: 20 });
    await child.waitForTimeout(500);
    const items = await child.locator('#chat-thread [data-job-id]').count();
    assert.equal(items, 1, '連點送出只應產生一筆工作');
    const after = await child.evaluate(() => window.__gb92Harness.getDispatchCount());
    assert.equal(after, 1, '連點送出只應派工一次');
    const btnText = await child.locator('#btn-submit').innerText();
    assert.notEqual(btnText, '處理中…', '完成後按鈕應恢復原文');
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：貼上連結未按加入仍會附上', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = await simFrame(page);
    await child.evaluate((p) => {
      window.__gb92Harness.pendingFileId = p.input_file_id;
      window.__gb92Harness.pendingFileSize = p.input_size_bytes;
    }, PERSONA_A);
    await child.fill('#instruction', `請整理 ${GB92_SYNTH_PROJECT_A} 的會議重點`);
    await child.locator('#btn-attach').click();
    await child.fill('#dropbox_url', GB92_SYNTH_CONTROLLED_LINK);
    await child.locator('#btn-submit').click();
    await child.waitForFunction(() => {
      const s = document.getElementById('status')?.textContent || '';
      return s.includes('已送出') || s.includes('正在處理') || s.includes('已經完成');
    }, null, { timeout: 8000 });
    const jobId = await child.evaluate(() => window.__gb92Harness.activeJobId);
    const view = await child.evaluate((jid) => window.__gb92Harness.controller.getJobView(jid), jobId);
    assert.ok((view.job.input_file_ids || []).length >= 1, '未按加入的連結仍應附上');
    assert.equal(await child.locator('#dropbox_url').inputValue(), '');
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：本機檔結果不明後重整不另開一筆', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = await simFrame(page);
    await child.evaluate(() => {
      const harness = window.__gb92Harness;
      harness.dropNextSubmitResponse = true;
      const flow = harness.flow;
      const origList = flow.listJobs.bind(flow);
      let failListAfterDrop = false;
      const origSubmit = flow.submitChat.bind(flow);
      flow.submitChat = async (input) => {
        const submitted = await origSubmit(input);
        failListAfterDrop = true;
        return submitted;
      };
      flow.listJobs = (viewerUserId, nowMs) => {
        if (failListAfterDrop) {
          failListAfterDrop = false;
          return { ok: false, code: 'NETWORK', message: '主控台暫時無法連線' };
        }
        return origList(viewerUserId, nowMs);
      };
    });
    await child.fill('#instruction', `請整理 ${GB92_SYNTH_PROJECT_A} 附件`);
    await child.locator('#btn-attach').click();
    await child.locator('#file-input').setInputFiles({
      name: 'note.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('hello-note'),
    });
    await child.locator('#btn-submit').click();
    await child.waitForFunction(() => {
      const s = document.getElementById('status')?.textContent || '';
      return s.includes('還不確定') || s.includes('再選一次');
    }, null, { timeout: 8000 });
    await page.goto(shellUrl(base, PERSONA_A), { waitUntil: 'networkidle' });
    const restored = await simFrame(page);
    const status = await restored.locator('#status').innerText();
    assert.match(status, /再選一次|還不確定/);
    const listText = await restored.locator('#attach-list').innerText();
    assert.match(listText, /note\.txt/);
    await restored.locator('#btn-submit').click();
    await restored.waitForFunction(() => {
      const s = document.getElementById('status')?.textContent || '';
      return s.includes('已送出') || s.includes('正在處理') || s.includes('已經完成')
        || s.includes('再選一次') || s.includes('還不確定');
    }, null, { timeout: 8000 });
    const afterMissing = await restored.locator('#status').innerText();
    if (afterMissing.includes('再選一次')) {
      await restored.locator('#file-input').setInputFiles({
        name: 'note.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('hello-note'),
      });
      await restored.locator('#btn-submit').click();
      await restored.waitForFunction(() => {
        const s = document.getElementById('status')?.textContent || '';
        return s.includes('已送出') || s.includes('正在處理') || s.includes('已經完成');
      }, null, { timeout: 8000 });
    }
    const count = await restored.locator('#chat-thread [data-job-id]').count();
    assert.equal(count, 1, '重整後再送不應另開一筆');
    assert.equal(await restored.evaluate(() => window.__gb92Harness.getDispatchCount()), 1);
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：檔案太大時請改貼連結', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = await simFrame(page);
    await child.locator('#btn-attach').click();
    await child.evaluate(() => {
      const input = document.getElementById('file-input');
      const file = new File(['x'], 'huge.bin', { type: 'application/octet-stream' });
      Object.defineProperty(file, 'size', { value: 150 * 1024 * 1024 + 1 });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      input.dispatchEvent(new Event('change'));
    });
    const status = await child.locator('#status').innerText();
    assert.equal(status, '這個檔案太大，請改貼 Dropbox 連結');
    assert.doesNotMatch(status, /FILE_TOO_LARGE|3 MB|error|code/i);
    const listText = await child.locator('#attach-list').innerText();
    assert.doesNotMatch(listText, /huge\.bin/);
    await assertNoHorizontalOverflow(child);
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：375px 失敗與完成句在泡泡內整句可讀', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = await simFrame(page);
    await submitChat(child, { text: '幫我整理今天的會議重點' });
    const jobId = await child.evaluate(() => window.__gb92Harness.activeJobId);
    await waitJobDone(child, jobId);
    const doneLayout = await child.evaluate(() => {
      const text = [...document.querySelectorAll('.lv2-bubble-text')]
        .find((el) => (el.textContent || '').includes('已完成模擬處理。') || (el.textContent || '').includes('已完成'));
      const bubble = text?.closest('.lv2-chat-bubble');
      const range = document.createRange();
      if (text?.firstChild) range.selectNodeContents(text);
      const rects = text?.firstChild ? [...range.getClientRects()] : [];
      const box = bubble?.getBoundingClientRect();
      return {
        overflow: bubble ? bubble.scrollWidth > bubble.clientWidth + 1 : true,
        lineLefts: rects.map((r) => Math.round(r.left)),
        bubbleLeft: box ? Math.round(box.left) : -1,
        bubbleRight: box ? Math.round(box.right) : -1,
        text: text?.textContent || '',
      };
    });
    assert.match(doneLayout.text, /已完成/);
    assert.equal(doneLayout.overflow, false);
    assert.ok(doneLayout.lineLefts.length >= 1);
    const doneMin = Math.min(...doneLayout.lineLefts);
    const doneMax = Math.max(...doneLayout.lineLefts);
    assert.ok(doneMax - doneMin <= 4, '完成句各行應從同一側開始');
    assert.ok(doneMin >= doneLayout.bubbleLeft - 1 && doneMax <= doneLayout.bubbleRight + 1);

    await child.evaluate(async (jid) => {
      window.__gb92Harness.simPatchJobStatus(jid, {
        status: 'failed',
        error_message: '處理失敗，請再送一次或換個說法。',
      });
      await window.__gb92Harness.renderJobs();
    }, jobId);
    const failLayout = await child.evaluate(() => {
      const text = [...document.querySelectorAll('.lv2-bubble-text')]
        .find((el) => (el.textContent || '').includes('處理失敗，請再送一次或換個說法。'));
      const bubble = text?.closest('.lv2-chat-bubble');
      const range = document.createRange();
      if (text?.firstChild) range.selectNodeContents(text);
      const rects = text?.firstChild ? [...range.getClientRects()] : [];
      const box = bubble?.getBoundingClientRect();
      return {
        overflow: bubble ? bubble.scrollWidth > bubble.clientWidth + 1 : true,
        lineLefts: rects.map((r) => Math.round(r.left)),
        bubbleLeft: box ? Math.round(box.left) : -1,
        bubbleRight: box ? Math.round(box.right) : -1,
        text: text?.textContent || '',
      };
    });
    assert.equal(failLayout.text, '處理失敗，請再送一次或換個說法。');
    assert.equal(failLayout.overflow, false);
    assert.ok(failLayout.lineLefts.length >= 1);
    const failMin = Math.min(...failLayout.lineLefts);
    const failMax = Math.max(...failLayout.lineLefts);
    assert.ok(failMax - failMin <= 4, '失敗句各行應從同一側開始');
    assert.ok(failMin >= failLayout.bubbleLeft - 1 && failMax <= failLayout.bubbleRight + 1);
    await assertNoHorizontalOverflow(page);
  } finally {
    await browser.close();
    server.close();
  }
});
