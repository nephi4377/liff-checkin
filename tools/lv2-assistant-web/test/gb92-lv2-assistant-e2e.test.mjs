import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryLv2Flow } from '../lv2-assistant-flow-sim.mjs';

function staffToken(userId, permission = 2) {
  return {
    verified: true,
    user_id: userId,
    profile_user_id: userId,
    permission,
    display_name: '測試員',
  };
}

function seedFlow(flow, userId, projects = ['PRJ-SYNTH-001']) {
  flow.seedCaseAuth(userId, projects);
}

function teamLinkMeta(fileId) {
  return {
    id: fileId,
    resolved: true,
    link_permissions: { requested_visibility: { '.tag': 'team_only' } },
  };
}

async function attachInputFile(flow, token, jobId, fileId, sizeBytes) {
  return flow.attachAuthorizedCompanyLink({
    token,
    job_id: jobId,
    url: 'https://www.dropbox.com/scl/fi/abc/doc.pdf?rlkey=zzz',
    metadata: teamLinkMeta(fileId),
    file_id: fileId,
    size_bytes: sizeBytes,
  });
}

test('E2E：驗證失敗時派工次數為 0', async () => {
  const flow = createInMemoryLv2Flow();
  const t = staffToken('U_a');
  seedFlow(flow, 'U_a');
  const created = await flow.createJob({
    token: t,
    idempotency_key: 'idem-e2e-1',
    instruction_text: '請摘要',
  });
  assert.equal(created.ok, true);
  const jobId = created.job.job_id;
  await attachInputFile(flow, t, jobId, 'id:F1', 50);
  const bad = await flow.requestDispatch({
    token: t,
    job_id: jobId,
    idempotency_key: 'dispatch-1',
    file_id: 'id:F1',
    expected_size_bytes: 99,
  });
  assert.equal(bad.ok, false);
  assert.equal(flow.getDispatchCount(), 0);
});

test('E2E：成功路徑派工一次並完成結果', async () => {
  const flow = createInMemoryLv2Flow();
  const t = staffToken('U_ok');
  seedFlow(flow, 'U_ok');
  const created = await flow.createJob({
    token: t,
    idempotency_key: 'idem-e2e-2',
    instruction_text: '請整理格式',
  });
  const jobId = created.job.job_id;
  await attachInputFile(flow, t, jobId, 'id:F2', 120);
  const disp = await flow.requestDispatch({
    token: t,
    job_id: jobId,
    idempotency_key: 'dispatch-2',
    file_id: 'id:F2',
    expected_size_bytes: 120,
  });
  assert.equal(disp.dispatched, true);
  assert.equal(flow.getDispatchCount(), 1);
  await flow.registerDropboxFile({
    token: t,
    job_id: jobId,
    file_id: 'id:OUT1',
    size_bytes: 80,
    sim_server_side: true,
  });
  const done = flow.completeJob({
    token: t,
    job_id: jobId,
    result_file_id: 'id:OUT1',
  });
  assert.equal(done.ok, true);
  assert.equal(done.job.status, 'done');
  const reread = flow.getJob('U_ok', jobId);
  assert.equal(reread.job.result_links[0].file_id, 'id:OUT1');
});

test('E2E：同時提交只派工一次', async () => {
  const flow = createInMemoryLv2Flow();
  const t = staffToken('U_race');
  seedFlow(flow, 'U_race');
  const created = await flow.createJob({
    token: t,
    idempotency_key: 'idem-e2e-race',
    instruction_text: '整理',
  });
  const jobId = created.job.job_id;
  await attachInputFile(flow, t, jobId, 'id:FR', 7);
  const params = {
    token: t,
    job_id: jobId,
    idempotency_key: 'dispatch-race',
    file_id: 'id:FR',
    expected_size_bytes: 7,
  };
  const [a, b] = await Promise.all([flow.requestDispatch(params), flow.requestDispatch(params)]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  const dispatched = Number(a.dispatched) + Number(b.dispatched);
  assert.equal(dispatched, 1);
  assert.equal(flow.getDispatchCount(), 1);
});

test('E2E：重複派工 idempotency 只派一次', async () => {
  const flow = createInMemoryLv2Flow();
  const t = staffToken('U_dup');
  seedFlow(flow, 'U_dup');
  const created = await flow.createJob({
    token: t,
    idempotency_key: 'idem-e2e-3',
    instruction_text: '擬稿',
  });
  const jobId = created.job.job_id;
  await attachInputFile(flow, t, jobId, 'id:F3', 10);
  const first = await flow.requestDispatch({
    token: t,
    job_id: jobId,
    idempotency_key: 'dispatch-dup',
    file_id: 'id:F3',
    expected_size_bytes: 10,
  });
  const second = await flow.requestDispatch({
    token: t,
    job_id: jobId,
    idempotency_key: 'dispatch-dup',
    file_id: 'id:F3',
    expected_size_bytes: 10,
  });
  assert.equal(first.dispatched, true);
  assert.equal(second.replay, true);
  assert.equal(flow.getDispatchCount(), 1);
});

test('E2E：他人無法讀取工作', async () => {
  const flow = createInMemoryLv2Flow();
  const t = staffToken('U_owner');
  seedFlow(flow, 'U_owner');
  const created = await flow.createJob({
    token: t,
    idempotency_key: 'idem-e2e-4',
    instruction_text: '查找文件',
  });
  const denied = flow.getJob('U_other', created.job.job_id);
  assert.equal(denied.code, 'SCOPE_DENIED');
});

test('E2E：Dot elevated 與無權讀檔皆拒絕', async () => {
  const flow = createInMemoryLv2Flow();
  const owner = staffToken('U_own');
  seedFlow(flow, 'U_own');
  const created = await flow.createJob({
    token: owner,
    idempotency_key: 'idem-e2e-5',
    instruction_text: '摘要',
  });
  const jobId = created.job.job_id;
  await attachInputFile(flow, owner, jobId, 'id:PRIV', 3);
  const noElev = flow.dotReadFile({ employee_user_id: 'U_own', file_id: 'id:PRIV', elevated: true });
  assert.equal(noElev.code, 'DOT_ELEVATION_FORBIDDEN');
  const other = flow.dotReadFile({ employee_user_id: 'U_stranger', file_id: 'id:PRIV', elevated: false });
  assert.equal(other.code, 'FILE_ACCESS_DENIED');
});

test('E2E：員工 A 可讀授權案件暫存、無法讀 B 或無授權', async () => {
  const flow = createInMemoryLv2Flow();
  seedFlow(flow, 'U_A', ['PRJ-CASE-A']);
  seedFlow(flow, 'U_B', ['PRJ-CASE-B']);
  const owner = staffToken('U_A');
  const created = await flow.createJob({
    token: owner,
    idempotency_key: 'idem-case-a',
    instruction_text: '摘要',
    project_id: 'PRJ-CASE-A',
  });
  const jobId = created.job.job_id;
  await attachInputFile(flow, owner, jobId, 'id:STAGE-A', 5);
  assert.equal(flow.readStagingFileRef({
    viewer_user_id: 'U_A',
    project_id: 'PRJ-CASE-A',
    file_id: 'id:STAGE-A',
  }).ok, true);
  assert.equal(flow.readStagingFileRef({
    viewer_user_id: 'U_B',
    project_id: 'PRJ-CASE-A',
    file_id: 'id:STAGE-A',
  }).code, 'CASE_AUTH_DENIED');
  assert.equal(flow.readStagingFileRef({
    viewer_user_id: 'U_A',
    project_id: 'PRJ-CASE-B',
    file_id: 'id:STAGE-A',
  }).code, 'CASE_AUTH_DENIED');
});

test('E2E：公開分享連結登錄被拒', async () => {
  const flow = createInMemoryLv2Flow();
  const t = staffToken('U_pub');
  seedFlow(flow, 'U_pub');
  const created = await flow.createJob({
    token: t,
    idempotency_key: 'idem-public-link',
    instruction_text: '摘要',
  });
  const bad = await flow.attachAuthorizedCompanyLink({
    token: t,
    job_id: created.job.job_id,
    url: 'https://www.dropbox.com/s/x',
    file_id: 'id:PUB',
    metadata: { resolved: true, link_permissions: { requested_visibility: { '.tag': 'public' } } },
  });
  assert.equal(bad.code, 'PUBLIC_LINK_FORBIDDEN');
});

test('E2E：撤銷後不可再派工', async () => {
  const flow = createInMemoryLv2Flow();
  const t = staffToken('U_rev');
  seedFlow(flow, 'U_rev');
  const created = await flow.createJob({
    token: t,
    idempotency_key: 'idem-revoke',
    instruction_text: '整理',
  });
  const jobId = created.job.job_id;
  await attachInputFile(flow, t, jobId, 'id:REV', 3);
  const rev = flow.revokeJob({ token: t, job_id: jobId });
  assert.equal(rev.ok, true);
  const disp = await flow.requestDispatch({
    token: t,
    job_id: jobId,
    idempotency_key: 'dispatch-after-revoke',
    file_id: 'id:REV',
    expected_size_bytes: 3,
  });
  assert.equal(disp.code, 'JOB_REVOKED');
  assert.equal(flow.getDispatchCount(), 0);
});

test('E2E：處理逾時標記 timed_out', async () => {
  const flow = createInMemoryLv2Flow();
  const t = staffToken('U_to');
  seedFlow(flow, 'U_to');
  const created = await flow.createJob({
    token: t,
    idempotency_key: 'idem-timeout',
    instruction_text: '查找',
  });
  const jobId = created.job.job_id;
  await attachInputFile(flow, t, jobId, 'id:TO', 2);
  await flow.requestDispatch({
    token: t,
    job_id: jobId,
    idempotency_key: 'dispatch-to',
    file_id: 'id:TO',
    expected_size_bytes: 2,
  });
  const started = Date.now() - 25 * 60 * 60 * 1000;
  const job = flow.getJob('U_to', jobId).job;
  job.processing_started_at_ms = started;
  const view = flow.applyProcessingTimeout({ job_id: jobId, now_ms: Date.now() });
  assert.equal(view.job.status, 'timed_out');
});

test('E2E：暫存逾 30 天僅 pending_cleanup 標記', async () => {
  const flow = createInMemoryLv2Flow();
  const t = staffToken('U_old');
  seedFlow(flow, 'U_old');
  const created = await flow.createJob({
    token: t,
    idempotency_key: 'idem-old',
    instruction_text: '擬稿',
  });
  const jobId = created.job.job_id;
  const job = flow.getJob('U_old', jobId).job;
  job.created_at_ms = Date.now() - 31 * 86_400_000;
  const view = flow.getJobView('U_old', jobId, Date.now());
  assert.equal(view.job.staging_cleanup_mark, 'pending_cleanup');
});

test('E2E：匿名 token 拒絕', async () => {
  const flow = createInMemoryLv2Flow();
  seedFlow(flow, 'U_anon');
  const r = await flow.createJob({
    token: { verified: false, user_id: 'U_anon', profile_user_id: 'U_anon', permission: 2 },
    idempotency_key: 'idem-anon',
    instruction_text: 'test',
  });
  assert.equal(r.code, 'AUTH_TOKEN_INVALID');
});

test('E2E：不可信賴 query uid（須 token）', async () => {
  const flow = createInMemoryLv2Flow();
  seedFlow(flow, 'U_fake');
  const r = await flow.createJob({
    token: { verified: false, user_id: 'U_fake', profile_user_id: 'U_fake', permission: 5 },
    idempotency_key: 'idem-bad-auth',
    instruction_text: 'test',
  });
  assert.equal(r.code, 'AUTH_TOKEN_INVALID');
});