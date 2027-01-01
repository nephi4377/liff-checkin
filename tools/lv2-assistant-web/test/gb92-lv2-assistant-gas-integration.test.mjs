import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLv2GasFlow } from '../lv2-assistant-gas-flow.mjs';
import { Lv2AssistantPageController } from '../lv2-assistant-page-controller.mjs';
import {
  loadLv2Sandbox,
  parseGasJsonOutput,
  attachForJob,
  bindDropboxForJob,
  backendGasAvailable,
  TEST_USER,
  TEST_USER_B,
  TEST_PROJECT,
  BRIDGE_KEY,
} from './gb92-gas-vm-sandbox.mjs';
import { resolveApprovedInputFileId } from '../lv2-assistant-attach-state.mjs';
import { sha256FileHex } from '../lv2-assistant-direct-upload.mjs';
import { fileToUploadPayload } from '../lv2-assistant-composer.mjs';
import { integrationUsesPublicFixture } from './gb92-gas-vm-sandbox.mjs';

const token = { liff_id_token: 'good' };
const here = dirname(fileURLToPath(import.meta.url));
const gasIt = backendGasAvailable()
  ? test
  : (name, fn) => test.skip(name, fn);

function gasClient(context) {
  const map = {
    lv2_assistant_job_create: 'handleLv2AssistantJobCreate_',
    lv2_assistant_job_submit: 'handleLv2AssistantJobSubmit_',
    lv2_assistant_upload_prepare: 'handleLv2AssistantUploadPrepare_',
    lv2_assistant_file_upload: 'handleLv2AssistantFileUpload_',
    lv2_assistant_job_attach_input: 'handleLv2AssistantJobAttachInput_',
    lv2_assistant_job_request_dispatch: 'handleLv2AssistantJobRequestDispatch_',
    lv2_assistant_case_list: 'handleLv2AssistantCaseList_',
    lv2_assistant_job_list: 'handleLv2AssistantJobList_',
    lv2_assistant_job_get: 'handleLv2AssistantJobGet_',
    lv2_assistant_job_revoke: 'handleLv2AssistantJobRevoke_',
    lv2_assistant_job_patch_from_bridge: 'handleLv2AssistantJobPatchFromBridge_',
  };
  return async (action, body) =>
    parseGasJsonOutput(
      await Promise.resolve(context[map[action]]({ ...token, ...body })),
    );
}

function readOutbox(context, ss, jobId) {
  const raw = context.etGetMetaValue_(ss, `lv2_bridge_outbox:${jobId}`);
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  return JSON.parse(String(raw));
}

const READBACK_CONTRACT_PATH = join(here, '../fixtures/gb92-gas-job-readback-contract.json');
const RECOVER_CONTRACT_PATH = join(here, '../fixtures/gb92-gas-upload-recover-contract.json');

function loadReadbackContract() {
  return JSON.parse(readFileSync(READBACK_CONTRACT_PATH, 'utf8'));
}

function loadRecoverContract() {
  return JSON.parse(readFileSync(RECOVER_CONTRACT_PATH, 'utf8'));
}

function liveRecoverContract(res) {
  const rec = (res?.job?.input_files || [])[0] || {};
  return {
    success: res?.success === true,
    recovered: res?.recovered === true,
    file_id: res?.file_id,
    filename: rec.filename,
    size_bytes: rec.size_bytes,
    content_hash: rec.content_hash,
    content_sha256: rec.content_sha256,
    source: rec.source,
    status: rec.status,
    write_verified: rec.write_verified,
    records: Array.isArray(res?.job?.input_file_records) ? res.job.input_file_records.length : 0,
    files: Array.isArray(res?.job?.input_files) ? res.job.input_files.length : 0,
    has_upload_url: Object.prototype.hasOwnProperty.call(res || {}, 'upload_url') && !!res.upload_url,
    has_ticket_id: Object.prototype.hasOwnProperty.call(res || {}, 'ticket_id') && !!res.ticket_id,
    has_link: Object.prototype.hasOwnProperty.call(res || {}, 'link') && !!res.link,
    has_job: !!res?.job?.job_id,
  };
}

function gasFlowClient(context) {
  const call = gasClient(context);
  return async (action, body) => {
    const res = await call(action, body);
    if (
      action === 'lv2_assistant_upload_prepare'
      && res?.upload_url
      && !String(res.upload_url).includes('content.dropboxapi.com')
    ) {
      return { ...res, upload_url: 'https://content.dropboxapi.com/apitul/1/sandbox' };
    }
    return res;
  };
}

function liveReadbackContract(job) {
  const files = Array.isArray(job?.input_files) ? job.input_files : [];
  const records = Array.isArray(job?.input_file_records) ? job.input_file_records : [];
  const rec = files[0] || {};
  return {
    source: rec.source,
    status: rec.status,
    write_verified: rec.write_verified,
    file_id: rec.file_id,
    filename: rec.filename,
    size_bytes: rec.size_bytes,
    content_hash: rec.content_hash,
    content_sha256: rec.content_sha256,
    uploader_user_id: rec.uploader_user_id,
    records: records.length,
    files: files.length,
    has_url: Object.prototype.hasOwnProperty.call(rec, 'url'),
  };
}

test('前後端共用真實 GAS 回讀契約 fixture', () => {
  const fixture = loadReadbackContract();
  assert.equal(fixture.generated_from, 'lv2_assistant_job_get');
  assert.equal(fixture.contract.source, 'authorized_link');
  assert.equal(fixture.contract.status, 'registered');
  assert.equal(fixture.contract.write_verified, true);
  assert.equal(fixture.contract.file_id, 'id:GB92F1');
  assert.equal(fixture.contract.has_url, false);
  assert.equal(fixture.contract.records, 1);
  assert.equal(fixture.contract.files, 1);
});

test('前後端共用真實 GAS 找回上傳契約 fixture', () => {
  const fixture = loadRecoverContract();
  assert.equal(fixture.generated_from, 'lv2_assistant_upload_prepare');
  assert.equal(fixture.contract.success, true);
  assert.equal(fixture.contract.recovered, true);
  assert.equal(fixture.contract.file_id, 'id:LOST1');
  assert.equal(fixture.contract.has_upload_url, false);
  assert.equal(fixture.contract.has_ticket_id, false);
  assert.equal(fixture.contract.has_link, false);
  assert.equal(fixture.contract.has_job, true);
  assert.equal(fixture.contract.content_hash, '499340837e2f86282a4b65bdcbb4c4e71d9d7e1b543aa1fe3b59542a0689437e');
  const digest = createHash('sha256').update(JSON.stringify(fixture.contract)).digest('hex');
  assert.equal(digest, '49e605559e7d24f00b266476836851cb758edf2f82442ef803b1bb8a7b3a4cbe');
});

test('正式入口 index 不啟用 gb92_sim／127.0.0.1 自動模擬', () => {
  const html = readFileSync(join(here, '../../../modules/lv2-assistant/index.html'), 'utf8');
  assert.doesNotMatch(html, /gb92_sim\s*===/);
  assert.doesNotMatch(html, /forceSim/);
  assert.doesNotMatch(html, /127\.0\.0\.1/);
  assert.match(html, /lv2AssistantCall/);
  assert.match(html, /lv2_assistant_job_submit|submitChat/);
  assert.match(html, /btn-submit/);
  assert.doesNotMatch(html, /btn-create/);
  assert.doesNotMatch(html, /btn-dispatch/);
  assert.match(html, /bindPendingJobActions/);
  assert.doesNotMatch(html, /setInterval/);
});

gasIt('整合：Bridge outbox → patch → 前端 gas flow 回讀 done', async () => {
  const { context, ss } = loadLv2Sandbox();
  const callAction = gasClient(context);
  const flow = createLv2GasFlow({ callAction });
  const page = new Lv2AssistantPageController({ flow, backendMode: 'gas' });
  page.bootstrapFromHubProfile({
    user_id: TEST_USER,
    permission: 3,
    authorized_project_ids: [TEST_PROJECT],
  });
  const created = await page.createJob({
    idempotency_key: 'int-bridge-1',
    instruction_text: '請摘要',
    task_type: 'doc_summarize',
    project_id: TEST_PROJECT,
  });
  assert.equal(created.ok, true);
  const jobId = created.job.job_id;
  bindDropboxForJob(context, created.job, 'id:GB92F1', 100);
  const attach = await page.attachCompanyLink({
    job_id: jobId,
    url: 'https://www.dropbox.com/scl/fi/abc/doc.pdf',
  });
  assert.equal(attach.ok, true);
  const disp = await page.requestDispatch({
    job_id: jobId,
    idempotency_key: 'int-dispatch-1',
    file_id: attach.file_id,
  });
  assert.equal(disp.dispatched, true);
  const outbox = readOutbox(context, ss, jobId);
  assert.equal(outbox?.payload?.job_id, jobId);
  const patched = parseGasJsonOutput(
    await Promise.resolve(
      context.handleLv2AssistantJobPatchFromBridge_({
        lv2_assistant_bridge_key: BRIDGE_KEY,
        bridge_agent: { agent_id: 'agt_dot' },
        job_id: jobId,
        status: 'done',
        result_file_ids: ['id:OUT-GB92'],
      }),
    ),
  );
  assert.equal(patched.success, true);
  const view = await page.getJobView(jobId);
  assert.equal(view.ok, true);
  assert.equal(view.job.status, 'done');
});

gasIt('整合：權限 1 → PERMISSION_TOO_LOW', async () => {
  const { context } = loadLv2Sandbox({ permission: 1 });
  const r = await gasClient(context)('lv2_assistant_job_create', {
    idempotency_key: 'p1',
    instruction_text: 'x',
    task_type: 'doc_summarize',
    project_id: TEST_PROJECT,
  });
  assert.equal(r.success, false);
  assert.match(String(r.message || r.code || ''), /權限/);
});

gasIt('整合：跨案 Dropbox 路徑拒絕', async () => {
  const { context } = loadLv2Sandbox({ sharingFileId: 'id:GB92F2' });
  const call = gasClient(context);
  const created = await call('lv2_assistant_job_create', {
    idempotency_key: 'case-deny',
    instruction_text: '整理',
    task_type: 'format_cleanup',
    project_id: TEST_PROJECT,
  });
  const attach = await call('lv2_assistant_job_attach_input', {
    job_id: created.job.job_id,
    url: 'https://www.dropbox.com/scl/fi/x',
  });
  assert.ok(
    attach.code === 'CASE_AUTH_DENIED' || attach.code === 'STAGING_PATH_INVALID',
    `unexpected code ${attach.code}`,
  );
});

gasIt('整合：他人 job_get → SCOPE_DENIED', async () => {
  const { context, auth } = loadLv2Sandbox();
  const call = gasClient(context);
  const created = await call('lv2_assistant_job_create', {
    idempotency_key: 'scope-1',
    instruction_text: '請摘要',
    task_type: 'doc_summarize',
    project_id: TEST_PROJECT,
  });
  const jobId = created.job.job_id;
  auth.user_id = TEST_USER_B;
  const denied = await call('lv2_assistant_job_get', { job_id: jobId });
  assert.equal(denied.code, 'SCOPE_DENIED');
});

gasIt('整合：upload_prepare → PHASE1_DIRECT_UPLOAD_DISABLED', async () => {
  const { context } = loadLv2Sandbox();
  const res = await gasClient(context)('lv2_assistant_upload_prepare', { upload_kind: 'direct_bytes' });
  assert.equal(res.code, 'PHASE1_DIRECT_UPLOAD_DISABLED');
});

gasIt('整合：撤銷後派工 → JOB_REVOKED', async () => {
  const { context } = loadLv2Sandbox();
  const call = gasClient(context);
  const created = await call('lv2_assistant_job_create', {
    idempotency_key: 'rev-1',
    instruction_text: '擬稿',
    task_type: 'draft_proposal',
    project_id: TEST_PROJECT,
  });
  const job = created.job;
  await attachForJob(context, token, job);
  await call('lv2_assistant_job_revoke', { job_id: job.job_id });
  const disp = await call('lv2_assistant_job_request_dispatch', {
    job_id: job.job_id,
    file_id: 'id:GB92F1',
    idempotency_key: 'after-rev',
    expected_size_bytes: 100,
  });
  assert.equal(disp.code, 'JOB_REVOKED');
});

gasIt('整合：派工冪等', async () => {
  const { context } = loadLv2Sandbox();
  const call = gasClient(context);
  const created = await call('lv2_assistant_job_create', {
    idempotency_key: 'idem-int',
    instruction_text: '整理',
    task_type: 'format_cleanup',
    project_id: TEST_PROJECT,
  });
  const job = created.job;
  await attachForJob(context, token, job);
  const d1 = await call('lv2_assistant_job_request_dispatch', {
    job_id: job.job_id,
    file_id: 'id:GB92F1',
    idempotency_key: 'idem-d',
    expected_size_bytes: 100,
  });
  const d2 = await call('lv2_assistant_job_request_dispatch', {
    job_id: job.job_id,
    file_id: 'id:GB92F1',
    idempotency_key: 'idem-d',
    expected_size_bytes: 100,
  });
  assert.equal(d1.dispatched, true);
  assert.equal(d2.replay, true);
});

gasIt('整合：processing 逾時 → timed_out（list 持久化）', async () => {
  const { context, ss } = loadLv2Sandbox();
  const call = gasClient(context);
  const created = await call('lv2_assistant_job_create', {
    idempotency_key: 'to-1',
    instruction_text: '查找',
    task_type: 'doc_search_internal',
    project_id: TEST_PROJECT,
  });
  const job = created.job;
  await attachForJob(context, token, job);
  await call('lv2_assistant_job_request_dispatch', {
    job_id: job.job_id,
    file_id: 'id:GB92F1',
    idempotency_key: 'to-d',
    expected_size_bytes: 100,
  });
  const jobRaw = context.lv2LoadJob_(ss, job.job_id);
  jobRaw.processing_started_at_ms = Date.now() - 25 * 60 * 60 * 1000;
  context.lv2SaveJob_(ss, jobRaw);
  const listed = await call('lv2_assistant_job_list', {});
  const row = (listed.jobs || []).find((j) => j.job_id === job.job_id);
  assert.equal(row.status, 'timed_out');
});

gasIt('整合：processing 再貼連結會擋下且不改狀態', async () => {
  const { context } = loadLv2Sandbox();
  const call = gasClient(context);
  const job = (await call('lv2_assistant_job_create', {
    idempotency_key: 'no-reattach',
    instruction_text: '摘要',
    task_type: 'doc_summarize',
    project_id: TEST_PROJECT,
  })).job;
  await attachForJob(context, token, job);
  await call('lv2_assistant_job_request_dispatch', {
    job_id: job.job_id,
    file_id: 'id:GB92F1',
    idempotency_key: 'disp-na',
    expected_size_bytes: 100,
  });
  const mid = (await call('lv2_assistant_job_get', { job_id: job.job_id })).job;
  assert.equal(mid.status, 'processing');
  bindDropboxForJob(context, job, 'id:GB92F1', 100);
  const again = await attachForJob(context, token, job, 'id:GB92F1', 100);
  assert.equal(again.success, false);
  assert.equal(again.code, 'JOB_BUSY');
  const after = (await call('lv2_assistant_job_get', { job_id: job.job_id })).job;
  assert.equal(after.status, 'processing');
});

gasIt('整合：Bridge 未設定 → BRIDGE_NOT_CONFIGURED', async () => {
  const { context } = loadLv2Sandbox({ bridgeKey: '' });
  const res = parseGasJsonOutput(
    await Promise.resolve(
      context.handleLv2AssistantJobPatchFromBridge_({
        lv2_assistant_bridge_key: 'x',
        bridge_agent: { agent_id: 'agt_dot' },
        job_id: 'gb92-x',
        status: 'done',
      }),
    ),
  );
  assert.equal(res.code, 'BRIDGE_NOT_CONFIGURED');
});

gasIt('整合：未 await 的 getJobView 沒有 ok；await 後才拿得到已核准 file_id', async () => {
  const { context } = loadLv2Sandbox();
  const callAction = gasClient(context);
  const flow = createLv2GasFlow({ callAction });
  const page = new Lv2AssistantPageController({ flow, backendMode: 'gas' });
  page.bootstrapFromHubProfile({
    user_id: TEST_USER,
    permission: 3,
    authorized_project_ids: [TEST_PROJECT],
  });
  const created = await page.createJob({
    idempotency_key: 'await-view-1',
    instruction_text: '請摘要',
    task_type: 'doc_summarize',
    project_id: TEST_PROJECT,
  });
  assert.equal(created.ok, true);
  const jobId = created.job.job_id;
  bindDropboxForJob(context, created.job, 'id:GB92F1', 100);
  const attach = await page.attachCompanyLink({
    job_id: jobId,
    url: 'https://www.dropbox.com/scl/fi/abc/doc.pdf',
  });
  assert.equal(attach.ok, true);
  const pending = page.getJobView(jobId);
  assert.equal(typeof pending.then, 'function');
  assert.equal(pending.ok, undefined);
  const mistaken = pending.ok ? resolveApprovedInputFileId(pending.job) : '';
  assert.equal(mistaken, '');
  const view = await pending;
  assert.equal(view.ok, true);
  const approved = resolveApprovedInputFileId(view.job);
  assert.equal(approved, attach.file_id);
  const disp = await page.requestDispatch({
    job_id: jobId,
    idempotency_key: 'await-view-dispatch',
    file_id: approved,
  });
  assert.equal(disp.dispatched, true);
  assert.equal(disp.bridge_payload?.controlled_links?.[0]?.file_id, approved);
});

gasIt('整合：回應遺失後重試只建立一筆，完成後重送回原工作', async () => {
  const { context } = loadLv2Sandbox();
  const callAction = gasClient(context);
  const flow = createLv2GasFlow({ callAction });
  let dropOnce = true;
  let failListAfterDrop = false;
  const origSubmit = flow.submitChat.bind(flow);
  flow.submitChat = async (input) => {
    const submitted = await origSubmit(input);
    if (dropOnce) {
      dropOnce = false;
      failListAfterDrop = true;
      return { ok: false, code: 'TIMEOUT', message: '主控台 API 逾時' };
    }
    return submitted;
  };
  const origList = flow.listJobs.bind(flow);
  flow.listJobs = async (viewerUserId, nowMs) => {
    if (failListAfterDrop) {
      failListAfterDrop = false;
      return { ok: false, code: 'NETWORK', message: '主控台暫時無法連線' };
    }
    return origList(viewerUserId, nowMs);
  };
  const page = new Lv2AssistantPageController({ flow, backendMode: 'gas' });
  assert.equal(page.bootstrapFromHubProfile({
    user_id: TEST_USER,
    permission: 2,
    authorized_project_ids: [TEST_PROJECT],
  }).ok, true);
  const payload = {
    instruction_text: `請摘要 ${TEST_PROJECT}`,
    shortcut_id: 'summarize',
    task_type: 'doc_summarize',
    project_id: TEST_PROJECT,
  };
  const lost = await page.submitChat(payload);
  assert.equal(lost.ok, false);
  assert.equal(lost.ambiguous, true);
  const pending = page.pendingSubmitSession();
  assert.ok(pending?.key);
  const retry = await page.submitChat(payload);
  assert.equal(retry.ok, true);
  const listed = await callAction('lv2_assistant_job_list', {});
  assert.equal((listed.jobs || []).length, 1);
  const patched = await callAction('lv2_assistant_job_patch_from_bridge', {
    job_id: retry.job.job_id,
    status: 'done',
    worker_summary_text: '合成摘要完成',
    result_file_ids: ['id:OUT-GB92'],
    lv2_assistant_bridge_key: BRIDGE_KEY,
    bridge_agent: { agent_id: 'agt_dot' },
  });
  assert.equal(patched.success, true);
  const replay = await page.submitChat({ ...payload, idempotency_key: pending.key });
  assert.equal(replay.ok, true);
  assert.equal(replay.job.job_id, retry.job.job_id);
  assert.equal(replay.job.status, 'done');
});

gasIt('整合：聊天一次送出可不選案件', async () => {
  const { context } = loadLv2Sandbox();
  const call = gasClient(context);
  const submitted = await call('lv2_assistant_job_submit', {
    idempotency_key: 'gas-chat-unspec',
    instruction_text: '幫我整理內部會議重點',
  });
  assert.equal(submitted.success, true);
  assert.equal(submitted.job.project_id, 'unspecified');
  assert.equal(submitted.dispatched, true);
  assert.equal(submitted.bridge_payload.case_auth_verified, true);
});

function bytesOf(text) {
  return Array.from(new TextEncoder().encode(text));
}

function simulatePut(context, dest, bytes, fileId) {
  if (typeof context.simulateDirectPutForTests_ === 'function') {
    return context.simulateDirectPutForTests_(dest, bytes, fileId);
  }
  if (typeof context.lv2SimulateDirectDropboxPutForTests_ === 'function') {
    return context.lv2SimulateDirectDropboxPutForTests_(dest, bytes, fileId);
  }
  return null;
}

gasIt('整合：工作回讀帶逐檔來源、內容指紋與登錄狀態', async () => {
  const fixture = loadReadbackContract();
  const { context } = loadLv2Sandbox();
  const call = gasClient(context);
  const created = await call('lv2_assistant_job_create', {
    idempotency_key: 'manifest-view-1',
    instruction_text: '請摘要',
    task_type: 'doc_summarize',
    project_id: TEST_PROJECT,
  });
  assert.equal(created.success, true);
  const attach = await attachForJob(context, token, created.job, fixture.contract.file_id, fixture.contract.size_bytes);
  assert.equal(attach.success, true);
  const view = await call('lv2_assistant_job_get', { job_id: created.job.job_id });
  assert.equal(view.success, true);
  assert.ok(Array.isArray(view.job.input_files));
  assert.ok(Array.isArray(view.job.input_file_records));
  assert.deepEqual(liveReadbackContract(view.job), fixture.contract);
  const fileRec = view.job.input_files[0];
  const recordRec = view.job.input_file_records[0];
  assert.equal(fileRec.source, fixture.contract.source);
  assert.equal(fileRec.file_id, fixture.contract.file_id);
  assert.equal(fileRec.status, fixture.contract.status);
  assert.equal(recordRec.source, fixture.contract.source);
  assert.equal(recordRec.file_id, fixture.contract.file_id);
  assert.equal(recordRec.status, fixture.contract.status);
  assert.equal(recordRec.write_verified, fixture.contract.write_verified);
});

gasIt('整合：確認直傳以 Dropbox content_hash 為準，缺雜湊或前端不符都拒絕', async () => {
  const { context } = loadLv2Sandbox();
  const call = gasClient(context);
  const created = await call('lv2_assistant_job_create', {
    idempotency_key: 'content-hash-1',
    instruction_text: '請摘要這份文件',
    task_type: 'doc_summarize',
    project_id: TEST_PROJECT,
  });
  assert.equal(created.success, true);
  const text = 'hello-direct';
  const bytes = bytesOf(text);
  const file = new Blob([text], { type: 'text/plain' });
  file.name = 'note.txt';
  const payload = await fileToUploadPayload(file);
  const prepared = await call('lv2_assistant_upload_prepare', {
    upload_kind: 'temporary_upload_link',
    job_id: created.job.job_id,
    filename: 'note.txt',
    size_bytes: bytes.length,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  if (prepared.code === 'ISO_UPLOAD_LINK_BLOCKED' || prepared.code === 'PHASE1_DIRECT_UPLOAD_DISABLED') {
    if (integrationUsesPublicFixture()) {
      assert.fail(`公開 fixture 應能簽發上傳連結，實際 ${prepared.code}`);
    }
    return;
  }
  assert.equal(prepared.success, true);
  const dest = prepared.dest_path || `${created.job.job_folder_path}/in/note.txt`;
  const put = simulatePut(context, dest, bytes, 'id:HASH1');
  assert.ok(put?.ok);
  assert.equal(put.content_hash, payload.content_hash);

  if (integrationUsesPublicFixture()) {
    const missing = await call('lv2_assistant_file_upload', {
      job_id: created.job.job_id,
      ticket_id: prepared.ticket_id,
      file_id: put.id,
      size_bytes: bytes.length,
      content_sha256: payload.content_sha256,
    });
    assert.equal(missing.success, false);
    assert.equal(missing.code, 'HASH_MISMATCH');

    const liar = await call('lv2_assistant_file_upload', {
      job_id: created.job.job_id,
      ticket_id: prepared.ticket_id,
      file_id: put.id,
      size_bytes: bytes.length,
      filename: 'note.txt',
      content_sha256: payload.content_sha256,
      content_hash: 'c'.repeat(64),
    });
    assert.equal(liar.success, false);
    assert.equal(liar.code, 'HASH_MISMATCH');
  }

  const confirmed = await call('lv2_assistant_file_upload', {
    job_id: created.job.job_id,
    ticket_id: prepared.ticket_id,
    file_id: put.id,
    size_bytes: bytes.length,
    filename: 'note.txt',
    content_sha256: payload.content_sha256 || await sha256FileHex(file),
    content_hash: payload.content_hash,
  });
  if (integrationUsesPublicFixture()) {
    assert.equal(confirmed.success, true);
    const view = await call('lv2_assistant_job_get', { job_id: created.job.job_id });
    const rec = (view.job.input_file_records || view.job.input_files || [])[0];
    assert.equal(rec.content_hash, payload.content_hash);
    assert.equal(rec.source, 'company_staging');
    assert.equal(rec.status, 'registered');
  }
});

gasIt('整合：直傳結果不明時可只靠上傳準備核對暫存目標檔', async () => {
  const { context } = loadLv2Sandbox();
  const call = gasClient(context);
  const created = await call('lv2_assistant_job_create', {
    idempotency_key: 'lost-put-recover-1',
    instruction_text: '請摘要這份文件',
    task_type: 'doc_summarize',
    project_id: TEST_PROJECT,
  });
  assert.equal(created.success, true);
  const text = 'hello-direct';
  const bytes = bytesOf(text);
  const file = new Blob([text], { type: 'text/plain' });
  file.name = 'note.txt';
  const payload = await fileToUploadPayload(file);
  const prepared = await call('lv2_assistant_upload_prepare', {
    upload_kind: 'temporary_upload_link',
    job_id: created.job.job_id,
    filename: 'note.txt',
    size_bytes: bytes.length,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  if (prepared.code === 'ISO_UPLOAD_LINK_BLOCKED' || prepared.code === 'PHASE1_DIRECT_UPLOAD_DISABLED') {
    if (integrationUsesPublicFixture()) {
      assert.fail(`公開 fixture 應能簽發上傳連結，實際 ${prepared.code}`);
    }
    return;
  }
  assert.equal(prepared.success, true);
  const dest = prepared.dest_path || `${created.job.job_folder_path}/in/note.txt`;
  const put = simulatePut(context, dest, bytes, 'id:LOST1');
  assert.ok(put?.ok);
  const recovered = await call('lv2_assistant_file_upload', {
    job_id: created.job.job_id,
    ticket_id: prepared.ticket_id,
    size_bytes: bytes.length,
    filename: 'note.txt',
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  assert.equal(recovered.success, true);
  assert.equal(recovered.file_id, put.id);
});

gasIt('整合：暫存目標檔指紋被改過就不登錄', async () => {
  const { context } = loadLv2Sandbox();
  const call = gasClient(context);
  const created = await call('lv2_assistant_job_create', {
    idempotency_key: 'tampered-hash-1',
    instruction_text: '請摘要這份文件',
    task_type: 'doc_summarize',
    project_id: TEST_PROJECT,
  });
  assert.equal(created.success, true);
  const text = 'hello-direct';
  const bytes = bytesOf(text);
  const file = new Blob([text], { type: 'text/plain' });
  file.name = 'note.txt';
  const payload = await fileToUploadPayload(file);
  const prepared = await call('lv2_assistant_upload_prepare', {
    upload_kind: 'temporary_upload_link',
    job_id: created.job.job_id,
    filename: 'note.txt',
    size_bytes: bytes.length,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  if (prepared.code === 'ISO_UPLOAD_LINK_BLOCKED' || prepared.code === 'PHASE1_DIRECT_UPLOAD_DISABLED') {
    if (integrationUsesPublicFixture()) {
      assert.fail(`公開 fixture 應能簽發上傳連結，實際 ${prepared.code}`);
    }
    return;
  }
  assert.equal(prepared.success, true);
  const dest = prepared.dest_path || `${created.job.job_folder_path}/in/note.txt`;
  const tampered = bytesOf('xxxxx-direct');
  const put = simulatePut(context, dest, tampered, 'id:TAMPER1');
  assert.ok(put?.ok);
  const recovered = await call('lv2_assistant_file_upload', {
    job_id: created.job.job_id,
    ticket_id: prepared.ticket_id,
    file_id: put.id,
    size_bytes: bytes.length,
    filename: 'note.txt',
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  assert.equal(recovered.success, false);
  assert.equal(recovered.code, 'HASH_MISMATCH');
});

gasIt('整合：建立工作帶附件清單後，派出須帶同一批清單', async () => {
  const { context } = loadLv2Sandbox();
  const call = gasClient(context);
  const text = 'hello-direct';
  const bytes = bytesOf(text);
  const file = new Blob([text], { type: 'text/plain' });
  file.name = 'note.txt';
  const payload = await fileToUploadPayload(file);
  const files = [{
    filename: payload.filename,
    size_bytes: payload.size_bytes,
    mime: payload.mime,
    content_hash: payload.content_hash,
    content_sha256: payload.content_sha256,
  }];
  const created = await call('lv2_assistant_job_create', {
    idempotency_key: 'manifest-dispatch-1',
    instruction_text: '請摘要這份文件',
    task_type: 'doc_summarize',
    project_id: TEST_PROJECT,
    files,
  });
  assert.equal(created.success, true);
  const prepared = await call('lv2_assistant_upload_prepare', {
    upload_kind: 'temporary_upload_link',
    job_id: created.job.job_id,
    filename: 'note.txt',
    size_bytes: bytes.length,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  if (prepared.code === 'ISO_UPLOAD_LINK_BLOCKED' || prepared.code === 'PHASE1_DIRECT_UPLOAD_DISABLED') {
    if (integrationUsesPublicFixture()) {
      assert.fail(`公開 fixture 應能簽發上傳連結，實際 ${prepared.code}`);
    }
    return;
  }
  assert.equal(prepared.success, true);
  const dest = prepared.dest_path || `${created.job.job_folder_path}/in/note.txt`;
  const put = simulatePut(context, dest, bytes, 'id:MANIFEST1');
  assert.ok(put?.ok);
  const confirmed = await call('lv2_assistant_file_upload', {
    job_id: created.job.job_id,
    ticket_id: prepared.ticket_id,
    file_id: put.id,
    size_bytes: bytes.length,
    filename: 'note.txt',
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  assert.equal(confirmed.success, true);

  const mismatched = await call('lv2_assistant_job_request_dispatch', {
    job_id: created.job.job_id,
    idempotency_key: 'manifest-dispatch-1:dispatch-bad',
    file_id: put.id,
    files,
  });
  assert.equal(mismatched.success, false);
  assert.equal(mismatched.code, 'IDEMPOTENCY_CONFLICT');

  const dispatched = await call('lv2_assistant_job_request_dispatch', {
    job_id: created.job.job_id,
    idempotency_key: 'manifest-dispatch-1:dispatch',
    files,
  });
  assert.equal(dispatched.success, true);
  assert.equal(dispatched.dispatched, true);
});

gasIt('整合：重新整理後重試，準備上傳直接找回已在的檔且沒有網址', async () => {
  const fixture = loadRecoverContract();
  const { context } = loadLv2Sandbox();
  const call = gasClient(context);
  const created = await call('lv2_assistant_job_create', {
    idempotency_key: 'recover-prepare-refresh-1',
    instruction_text: '請摘要這份文件',
    task_type: 'doc_summarize',
    project_id: TEST_PROJECT,
  });
  assert.equal(created.success, true);
  const text = 'hello-direct';
  const bytes = bytesOf(text);
  const file = new Blob([text], { type: 'text/plain' });
  file.name = 'note.txt';
  const payload = await fileToUploadPayload(file);
  const prepared = await call('lv2_assistant_upload_prepare', {
    upload_kind: 'temporary_upload_link',
    job_id: created.job.job_id,
    filename: 'note.txt',
    size_bytes: bytes.length,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  if (prepared.code === 'ISO_UPLOAD_LINK_BLOCKED' || prepared.code === 'PHASE1_DIRECT_UPLOAD_DISABLED') {
    if (integrationUsesPublicFixture()) {
      assert.fail(`公開 fixture 應能簽發上傳連結，實際 ${prepared.code}`);
    }
    return;
  }
  assert.equal(prepared.success, true);
  const dest = prepared.dest_path || `${created.job.job_folder_path}/in/note.txt`;
  const put = simulatePut(context, dest, bytes, 'id:LOST1');
  assert.ok(put?.ok);
  const recovered = await call('lv2_assistant_upload_prepare', {
    upload_kind: 'temporary_upload_link',
    job_id: created.job.job_id,
    filename: 'note.txt',
    size_bytes: bytes.length,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  assert.deepEqual(liveRecoverContract(recovered), fixture.contract);
  assert.equal(recovered.upload_url, undefined);
  assert.equal(recovered.ticket_id, undefined);
});

gasIt('整合：重新整理後重試走前端流程，找回已在的檔且不再重傳', async () => {
  const { context } = loadLv2Sandbox();
  const call = gasClient(context);
  const created = await call('lv2_assistant_job_create', {
    idempotency_key: 'recover-prepare-flow-1',
    instruction_text: '請摘要這份文件',
    task_type: 'doc_summarize',
    project_id: TEST_PROJECT,
  });
  assert.equal(created.success, true);
  const text = 'hello-direct';
  const bytes = bytesOf(text);
  const file = new Blob([text], { type: 'text/plain' });
  file.name = 'note.txt';
  const payload = await fileToUploadPayload(file);
  const prepared = await call('lv2_assistant_upload_prepare', {
    upload_kind: 'temporary_upload_link',
    job_id: created.job.job_id,
    filename: 'note.txt',
    size_bytes: bytes.length,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  if (prepared.code === 'ISO_UPLOAD_LINK_BLOCKED' || prepared.code === 'PHASE1_DIRECT_UPLOAD_DISABLED') {
    if (integrationUsesPublicFixture()) {
      assert.fail(`公開 fixture 應能簽發上傳連結，實際 ${prepared.code}`);
    }
    return;
  }
  assert.equal(prepared.success, true);
  const dest = prepared.dest_path || `${created.job.job_folder_path}/in/note.txt`;
  const put = simulatePut(context, dest, bytes, 'id:LOST1');
  assert.ok(put?.ok);
  let putCount = 0;
  const flow = createLv2GasFlow({
    callAction: gasFlowClient(context),
    fetchImpl: async () => {
      putCount += 1;
      throw new Error('should not re-upload');
    },
  });
  const uploaded = await flow.uploadCompanyFile({
    job_id: created.job.job_id,
    filename: payload.filename,
    mime: payload.mime,
    size_bytes: payload.size_bytes,
    file,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  assert.equal(uploaded.ok, true, uploaded.message || uploaded.code);
  assert.equal(uploaded.file_id, 'id:LOST1');
  assert.equal(putCount, 0);
  const view = await call('lv2_assistant_job_get', { job_id: created.job.job_id });
  assert.equal((view.job.input_file_ids || []).includes('id:LOST1'), true);
});

gasIt('整合：準備上傳找回時指紋與原始清單不符就拒絕', async () => {
  const { context } = loadLv2Sandbox();
  const call = gasClient(context);
  const created = await call('lv2_assistant_job_create', {
    idempotency_key: 'recover-prepare-mismatch-1',
    instruction_text: '請摘要這份文件',
    task_type: 'doc_summarize',
    project_id: TEST_PROJECT,
  });
  assert.equal(created.success, true);
  const text = 'hello-direct';
  const bytes = bytesOf(text);
  const file = new Blob([text], { type: 'text/plain' });
  file.name = 'note.txt';
  const payload = await fileToUploadPayload(file);
  const prepared = await call('lv2_assistant_upload_prepare', {
    upload_kind: 'temporary_upload_link',
    job_id: created.job.job_id,
    filename: 'note.txt',
    size_bytes: bytes.length,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  if (prepared.code === 'ISO_UPLOAD_LINK_BLOCKED' || prepared.code === 'PHASE1_DIRECT_UPLOAD_DISABLED') {
    if (integrationUsesPublicFixture()) {
      assert.fail(`公開 fixture 應能簽發上傳連結，實際 ${prepared.code}`);
    }
    return;
  }
  assert.equal(prepared.success, true);
  const dest = prepared.dest_path || `${created.job.job_folder_path}/in/note.txt`;
  const put = simulatePut(context, dest, bytesOf('xxxxx-direct'), 'id:TAMPER1');
  assert.ok(put?.ok);
  const recovered = await call('lv2_assistant_upload_prepare', {
    upload_kind: 'temporary_upload_link',
    job_id: created.job.job_id,
    filename: 'note.txt',
    size_bytes: bytes.length,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  assert.equal(recovered.success, false);
  assert.equal(recovered.code, 'HASH_MISMATCH');
  const flow = createLv2GasFlow({
    callAction: gasFlowClient(context),
    fetchImpl: async () => {
      throw new Error('should not upload mismatched file');
    },
  });
  const uploaded = await flow.uploadCompanyFile({
    job_id: created.job.job_id,
    filename: payload.filename,
    mime: payload.mime,
    size_bytes: payload.size_bytes,
    file,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  assert.equal(uploaded.ok, false);
  assert.equal(uploaded.code, 'HASH_MISMATCH');
});

gasIt('整合：公開分享連結被拒', async () => {
  const { context } = loadLv2Sandbox({ linkVisibility: 'public' });
  const call = gasClient(context);
  const created = await call('lv2_assistant_job_create', {
    idempotency_key: 'pub-1',
    instruction_text: '摘要',
    task_type: 'doc_summarize',
    project_id: TEST_PROJECT,
  });
  const attach = await call('lv2_assistant_job_attach_input', {
    job_id: created.job.job_id,
    url: 'https://www.dropbox.com/scl/fi/x',
  });
  assert.equal(attach.code, 'PUBLIC_LINK_FORBIDDEN');
});