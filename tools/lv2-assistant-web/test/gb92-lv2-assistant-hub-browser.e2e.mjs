/**
 * GB-92 隔離 HUB 殼層 + 合成 UI 瀏覽器驗收（375px、防連點、雙合成身分）
 * 對齊 agent_live_test_channel 原則：僅 harness、無正式 API／無真客戶。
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

async function assertPrimaryButtonsVisible(page) {
  for (const id of ['btn-create', 'btn-attach', 'btn-dispatch']) {
    const box = await page.locator(`#${id}`).boundingBox();
    assert.ok(box, `#${id} 應可見`);
    assert.ok(box.y >= 0 && box.y + box.height <= VIEWPORT.height + 2, `#${id} 不應被裁切出視窗`);
  }
}

async function runPersonaFlow(page, persona) {
  await page.evaluate((p) => {
    window.__gb92Harness.pendingFileId = p.input_file_id;
    window.__gb92Harness.pendingFileSize = p.input_size_bytes;
  }, persona);

  await page.locator('#btn-create').click();
  await page.waitForSelector('#attach-panel:not(.hidden)');
  await page.waitForTimeout(COOLDOWN_MS + 80);
  await page.fill('#dropbox_url', GB92_SYNTH_CONTROLLED_LINK);
  await page.locator('#btn-attach').click();
  await page.waitForFunction(() => {
    const s = document.getElementById('status')?.textContent || '';
    return s.includes('登錄') || s.includes('連結');
  });
  const jobId = await page.evaluate(() => window.__gb92Harness.activeJobId);
  assert.ok(jobId, '應有 activeJobId');
  await page.waitForFunction(
    async (jid) => {
      const v = await window.__gb92Harness?.controller?.getJobView(jid);
      if (v?.ok && v.job?.input_file_ids?.length) return true;
      const row = document.querySelector(`#job-list [data-job-id="${jid}"]`);
      return row && row.getAttribute('data-ui-bucket') === 'link_logged';
    },
    jobId,
    { timeout: 12000 },
  );

  await page.waitForTimeout(COOLDOWN_MS + 120);
  await page.locator('#btn-dispatch').click();
  await page.waitForFunction(
    (jid) => {
      const row = document.querySelector(`#job-list [data-job-id="${jid}"]`);
      return row && (row.textContent.includes('處理中') || row.textContent.includes('完成'));
    },
    jobId,
    { timeout: 8000 },
  );

  await page.waitForFunction(
    (jid) => {
      const row = document.querySelector(`#job-list [data-job-id="${jid}"]`);
      return row && row.textContent.includes('完成');
    },
    jobId,
    { timeout: 12000 },
  );

  await page.locator(`#job-list [data-job-id="${jobId}"]`).click();
  const detailHasResult = await page.waitForFunction(() => {
    const d = document.getElementById('job-detail');
    return (
      d &&
      d.textContent.includes('成果連結') &&
      (d.querySelector('a[href*="synth-dropbox-preview"]') ||
        d.querySelector('a[href*="dropbox.com/home"]'))
    );
  });
  assert.ok(detailHasResult);
  return jobId;
}

/** 甲分頁：建單＋登錄連結（狀態「已登錄待送出」），不派工 */
async function createJobLinkLoggedOnly(page, persona) {
  await page.evaluate((p) => {
    window.__gb92Harness.pendingFileId = p.input_file_id;
    window.__gb92Harness.pendingFileSize = p.input_size_bytes;
  }, persona);
  await page.locator('#btn-create').click();
  await page.waitForSelector('#attach-panel:not(.hidden)');
  await page.waitForTimeout(COOLDOWN_MS + 80);
  await page.fill('#dropbox_url', GB92_SYNTH_CONTROLLED_LINK);
  await page.locator('#btn-attach').click();
  await page.waitForFunction(() => {
    const s = document.getElementById('status')?.textContent || '';
    return s.includes('登錄') || s.includes('連結');
  });
  const jobId = await page.evaluate(() => window.__gb92Harness.activeJobId);
  assert.ok(jobId, '應有 activeJobId');
  await page.waitForFunction(
    (jid) => {
      const row = document.querySelector(`#job-list [data-job-id="${jid}"]`);
      if (!row) return false;
      const text = row.textContent || '';
      return text.includes('已登錄待送出') && !text.includes('awaiting_upload');
    },
    jobId,
    { timeout: 12000 },
  );
  const rowAttrs = await page.evaluate((jid) => {
    const row = document.querySelector(`#job-list [data-job-id="${jid}"]`);
    return row
      ? { dataStatus: row.getAttribute('data-status'), uiBucket: row.getAttribute('data-ui-bucket') }
      : null;
  }, jobId);
  assert.equal(rowAttrs?.dataStatus, 'awaiting_upload', 'data-status 仍為英文枚舉');
  assert.equal(rowAttrs?.uiBucket, 'link_logged');
  return jobId;
}

async function simFrame(page) {
  const frame = page.frame({ url: /lv2-assistant-sim-ui/ });
  assert.ok(frame, 'iframe 應載入合成 UI');
  await frame.waitForSelector('#main:not(.hidden)', { timeout: 20000 });
  return frame;
}

test('瀏覽器：員工甲完整流程（HUB 登入→連結→派工→Bridge→done）', async (t) => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    attachDialogAcceptor(page);
    page.on('pageerror', (err) => {
      page.__gb92Errors = page.__gb92Errors || [];
      page.__gb92Errors.push(String(err));
    });
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const childPage = page.frame({ url: /lv2-assistant-sim-ui/ });
    assert.ok(childPage, 'iframe 應載入合成 UI');

    await childPage.waitForSelector('#main:not(.hidden)', { timeout: 20000 });
    await assertNoHorizontalOverflow(childPage);
    await assertPrimaryButtonsVisible(childPage);

    const jobId = await runPersonaFlow(childPage, PERSONA_A);
    assert.ok(jobId.startsWith('gb92-'), 'job_id 格式應為合成前綴');
    const view = await childPage.evaluate((jid) => window.__gb92Harness.controller.getJobView(jid), jobId);
    assert.equal(view.job.project_id, GB92_SYNTH_PROJECT_A);
    assert.equal(view.job.status, 'done');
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
    attachDialogAcceptor(pageA);
    await pageA.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const childA = pageA.frame({ url: /lv2-assistant-sim-ui/ });
    await childA.waitForSelector('#main:not(.hidden)', { timeout: 20000 });
    const jobA = await runPersonaFlow(childA, PERSONA_A);

    const ctxB = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(ctxB);
    const pageB = await ctxB.newPage();
    attachDialogAcceptor(pageB);
    await pageB.goto(shellUrl(base, PERSONA_B, { reset: true }), { waitUntil: 'networkidle' });
    const childB = pageB.frame({ url: /lv2-assistant-sim-ui/ });
    await childB.waitForSelector('#main:not(.hidden)', { timeout: 20000 });

    const denied = await childB.evaluate((jid) => window.__gb92Harness.controller.getJobView(jid), jobA);
    assert.equal(denied.ok, false);
    assert.ok(
      ['SCOPE_DENIED', 'NOT_FOUND'].includes(denied.code),
      `乙不可讀甲工作（隔離記憶體）實際: ${denied.code}`,
    );

    const jobB = await runPersonaFlow(childB, PERSONA_B);

    const listText = await childB.locator('#job-list').innerText();
    assert.ok(listText.includes(GB92_SYNTH_PROJECT_B));
    assert.ok(listText.includes(jobB));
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
    attachDialogAcceptor(pageA);
    await pageA.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const childA = await simFrame(pageA);
    await assertNoHorizontalOverflow(childA);

    const jobA = await createJobLinkLoggedOnly(childA, PERSONA_A);

    const storeAfterA = await childA.evaluate(() => {
      const raw = localStorage.getItem('gb92-lv2-assistant-isolated-v1');
      if (!raw) return { ok: false, jobCount: 0 };
      const data = JSON.parse(raw);
      return { ok: true, jobCount: Array.isArray(data.jobs) ? data.jobs.length : 0 };
    });
    assert.ok(storeAfterA.ok && storeAfterA.jobCount >= 1, '甲分頁應寫入共享 store');

    const pageB = await context.newPage();
    attachDialogAcceptor(pageB);
    await pageB.goto(shellUrl(base, PERSONA_B), { waitUntil: 'networkidle' });
    const childB = await simFrame(pageB);
    await assertNoHorizontalOverflow(childB);

    const sharedProof = await childB.evaluate(async (jid) => {
      const raw = localStorage.getItem('gb92-lv2-assistant-isolated-v1');
      const data = raw ? JSON.parse(raw) : null;
      const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
      const hasJobInStore = jobs.some((j) => j.job_id === jid);
      const denied = await window.__gb92Harness.controller.getJobView(jid);
      return {
        jobCount: jobs.length,
        hasJobInStore,
        deniedCode: denied.ok ? null : denied.code,
      };
    }, jobA);

    assert.ok(sharedProof.jobCount >= 1, '乙分頁應讀到非空共享 store');
    assert.equal(sharedProof.hasJobInStore, true, 'store 內應含甲建立的 job');
    assert.equal(
      sharedProof.deniedCode,
      'SCOPE_DENIED',
      '乙直查甲 job 應 SCOPE_DENIED（非僅 NOT_FOUND／空 store）',
    );

    const listText = await childB.locator('#job-list').innerText();
    assert.ok(!listText.includes(jobA), '乙清單不應出現甲 job_id');
    assert.ok(!listText.includes('awaiting_upload'), '乙清單 UI 不應露出英文 awaiting_upload');
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：派工連點只計入一次', async () => {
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
    const child = page.frame({ url: /lv2-assistant-sim-ui/ });
    await child.waitForSelector('#main:not(.hidden)', { timeout: 20000 });
    await child.evaluate((p) => {
      window.__gb92Harness.pendingFileId = p.input_file_id;
      window.__gb92Harness.pendingFileSize = p.input_size_bytes;
    }, PERSONA_A);
    await child.locator('#btn-create').click();
    await child.waitForSelector('#attach-panel:not(.hidden)');
    await child.waitForTimeout(COOLDOWN_MS + 120);
    await child.fill('#dropbox_url', GB92_SYNTH_CONTROLLED_LINK);
    await child.locator('#btn-attach').click();
    await child.waitForFunction(() => {
      const s = document.getElementById('status')?.textContent || '';
      return s.includes('登錄') || s.includes('連結');
    });
    await child.waitForTimeout(COOLDOWN_MS + 120);
    await child.locator('#btn-dispatch').dblclick({ delay: 20 });
    await child.waitForTimeout(400);
    const after = await child.evaluate(() => window.__gb92Harness.getDispatchCount());
    assert.equal(after, 1, '連點派工只應計入一次');
    assert.equal(await child.locator('#btn-dispatch').isDisabled(), true, '派工後 processing 應禁用再次送出');
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：撤銷確認後禁用登錄／送出／再次撤銷', async () => {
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
    const child = page.frame({ url: /lv2-assistant-sim-ui/ });
    await child.waitForSelector('#main:not(.hidden)', { timeout: 20000 });
    await child.locator('#btn-create').click();
    await child.waitForSelector('#attach-panel:not(.hidden)');
    await child.waitForTimeout(COOLDOWN_MS + 80);
    const jobId = await child.evaluate(() => window.__gb92Harness.activeJobId);
    await child.locator('#btn-revoke').click();
    await child.waitForFunction(
      (jid) => {
        const row = document.querySelector(`#job-list [data-job-id="${jid}"]`);
        return row && row.textContent.includes('已撤銷');
      },
      jobId,
      { timeout: 8000 },
    );
    assert.equal(await child.locator('#btn-attach').isDisabled(), true);
    assert.equal(await child.locator('#btn-dispatch').isDisabled(), true);
    assert.equal(await child.locator('#btn-revoke').isDisabled(), true);
    await child.waitForTimeout(COOLDOWN_MS + 120);
    await child.locator('#btn-create').click();
    await child.waitForFunction(
      () => document.querySelectorAll('#job-list li[data-job-id]').length >= 2,
      { timeout: 8000 },
    );
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：done 終態禁用登錄／送出／撤銷', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = page.frame({ url: /lv2-assistant-sim-ui/ });
    await child.waitForSelector('#main:not(.hidden)', { timeout: 20000 });
    await child.locator('#btn-create').click();
    await child.waitForSelector('#attach-panel:not(.hidden)');
    const jobId = await child.evaluate(() => window.__gb92Harness.activeJobId);
    await child.evaluate(async (jid) => {
      window.__gb92Harness.simPatchJobStatus(jid, { status: 'done' });
      await window.__gb92Harness.renderJobs();
    }, jobId);
    await child.waitForFunction(
      (jid) => {
        const row = document.querySelector(`#job-list [data-job-id="${jid}"]`);
        return row && row.textContent.includes('完成');
      },
      jobId,
      { timeout: 5000 },
    );
    assert.equal(await child.locator('#btn-attach').isDisabled(), true);
    assert.equal(await child.locator('#btn-dispatch').isDisabled(), true);
    assert.equal(await child.locator('#btn-revoke').isDisabled(), true);
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：詳情顯示 file_id、不以 dropbox.com 當輸入可點連結', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = page.frame({ url: /lv2-assistant-sim-ui/ });
    await child.waitForSelector('#main:not(.hidden)', { timeout: 20000 });
    await child.evaluate((p) => {
      window.__gb92Harness.pendingFileId = p.input_file_id;
      window.__gb92Harness.pendingFileSize = p.input_size_bytes;
    }, PERSONA_A);
    await child.locator('#btn-create').click();
    await child.waitForSelector('#attach-panel:not(.hidden)');
    await child.waitForTimeout(COOLDOWN_MS + 120);
    await child.fill('#dropbox_url', GB92_SYNTH_CONTROLLED_LINK);
    await child.locator('#btn-attach').click();
    await child.waitForFunction(() => {
      const s = document.getElementById('status')?.textContent || '';
      return s.includes('登錄') || s.includes('連結');
    });
    await child.waitForTimeout(COOLDOWN_MS + 120);
    const detail = await child.evaluate(() => document.getElementById('job-detail')?.innerHTML || '');
    assert.ok(detail.includes(PERSONA_A.input_file_id), '詳情應顯示輸入 file_id');
    assert.ok(detail.includes('不保存也不回傳 rlkey'), '應顯示白話說明');
    assert.ok(!detail.includes('開啟輸入連結'), '不可再以「開啟輸入連結」呈現');
    assert.ok(!/href="[^"]*dropbox\.com/i.test(detail), '詳情不可含 dropbox.com 可點 href');
    assert.ok(detail.includes('synth-dropbox-preview'), 'harness 可連隔離預覽');
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：failed 終態禁用按鈕且標籤區分執行失敗', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = page.frame({ url: /lv2-assistant-sim-ui/ });
    await child.waitForSelector('#main:not(.hidden)', { timeout: 20000 });
    await child.locator('#btn-create').click();
    await child.waitForSelector('#attach-panel:not(.hidden)');
    const jobId = await child.evaluate(() => window.__gb92Harness.activeJobId);
    await child.evaluate(async (jid) => {
      window.__gb92Harness.simPatchJobStatus(jid, {
        status: 'failed',
        error_message: '合成 Dot 失敗',
      });
      await window.__gb92Harness.renderJobs();
    }, jobId);
    await child.waitForFunction(
      (jid) => {
        const row = document.querySelector(`#job-list [data-job-id="${jid}"]`);
        const detail = document.getElementById('job-detail');
        return (
          row &&
          row.textContent.includes('執行失敗') &&
          detail &&
          detail.textContent.includes('合成 Dot 失敗')
        );
      },
      jobId,
      { timeout: 5000 },
    );
    assert.equal(await child.locator('#btn-attach').isDisabled(), true);
    assert.equal(await child.locator('#btn-dispatch').isDisabled(), true);
    assert.equal(await child.locator('#btn-revoke').isDisabled(), true);
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：切換工作不共用 file_id；刷新還原；無連結要求重登錄', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });
  const FILE_A = 'id:GB92-SWITCH-A';
  const FILE_B = 'id:GB92-SWITCH-B';

  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = page.frame({ url: /lv2-assistant-sim-ui/ });
    await child.waitForSelector('#main:not(.hidden)', { timeout: 20000 });

    async function createAndAttach(fileId) {
      await child.evaluate((fid) => {
        window.__gb92Harness.pendingFileId = fid;
        window.__gb92Harness.pendingFileSize = 100;
      }, fileId);
      await child.locator('#btn-create').click();
      await child.waitForSelector('#attach-panel:not(.hidden)');
      await child.waitForTimeout(COOLDOWN_MS + 80);
      await child.fill('#dropbox_url', GB92_SYNTH_CONTROLLED_LINK);
      await child.locator('#btn-attach').click();
      await child.waitForFunction(() => {
        const s = document.getElementById('status')?.textContent || '';
        return s.includes('登錄') || s.includes('連結');
      });
      const jobId = await child.evaluate(() => window.__gb92Harness.activeJobId);
      await child.waitForFunction(
        async ({ jid, fid }) => {
          const v = await window.__gb92Harness.controller.getJobView(jid);
          const ids = v?.ok && Array.isArray(v.job?.input_file_ids) ? v.job.input_file_ids : [];
          return ids.includes(fid);
        },
        { jid: jobId, fid: fileId },
        { timeout: 12000 },
      );
      await child.waitForTimeout(COOLDOWN_MS + 120);
      return jobId;
    }

    const jobA = await createAndAttach(FILE_A);
    const jobsBeforeB = await child.locator('#job-list li[data-job-id]').count();
    const jobB = await createAndAttach(FILE_B);
    assert.notEqual(jobA, jobB, '兩筆工作應有不同 job_id');
    assert.equal(
      await child.locator('#job-list li[data-job-id]').count(),
      jobsBeforeB + 1,
      '應成功建立第二筆工作',
    );

    await child.locator(`#job-list [data-job-id="${jobB}"]`).click();
    await child.waitForFunction((jid) => window.__gb92Harness.activeJobId === jid, jobB);
    let dispatchId = await child.evaluate(() => window.__gb92Harness.getDispatchFileId());
    assert.equal(dispatchId, FILE_B, '選 B 時 dispatch 應為 B 的 file_id');

    await child.locator(`#job-list [data-job-id="${jobA}"]`).click();
    await child.waitForFunction((jid) => window.__gb92Harness.activeJobId === jid, jobA);
    dispatchId = await child.evaluate(() => window.__gb92Harness.getDispatchFileId());
    assert.equal(dispatchId, FILE_A, '切回 A 應還原 A 的 file_id');

    await child.locator('#btn-refresh').click();
    await child.waitForTimeout(COOLDOWN_MS + 200);
    await child.waitForFunction((jid) => window.__gb92Harness.activeJobId === jid, jobA);
    dispatchId = await child.evaluate(() => window.__gb92Harness.getDispatchFileId());
    assert.equal(dispatchId, FILE_A, '刷新後仍應還原 A 的 file_id');

    await child.locator('#btn-create').click();
    await child.waitForSelector('#attach-panel:not(.hidden)');
    const jobEmpty = await child.evaluate(() => window.__gb92Harness.activeJobId);
    await child.locator(`#job-list [data-job-id="${jobEmpty}"]`).click();
    await child.waitForTimeout(COOLDOWN_MS + 120);
    dispatchId = await child.evaluate(() => window.__gb92Harness.getDispatchFileId());
    assert.equal(dispatchId, '', '未登錄連結的工作應無 file_id');
    await child.locator('#btn-dispatch').click();
    await child.waitForFunction(() => {
      const s = document.getElementById('status')?.textContent || '';
      return s.includes('已送出處理') || s.includes('處理中');
    });
  } finally {
    await browser.close();
    server.close();
  }
});

test('瀏覽器：建立工作連點只送出一筆', async () => {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    await stubTailwind(context);
    const page = await context.newPage();
    await page.goto(shellUrl(base, PERSONA_A, { reset: true }), { waitUntil: 'networkidle' });
    const child = page.frame({ url: /lv2-assistant-sim-ui/ });
    await child.waitForSelector('#main:not(.hidden)', { timeout: 20000 });

    await child.locator('#btn-create').dblclick({ delay: 20 });
    await child.waitForTimeout(500);
    const items = await child.locator('#job-list li[data-job-id]').count();
    assert.equal(items, 1, '連點建立只應產生一筆工作');
    const btnText = await child.locator('#btn-create').innerText();
    assert.notEqual(btnText, '處理中…', '完成後按鈕應恢復原文');
  } finally {
    await browser.close();
    server.close();
  }
});