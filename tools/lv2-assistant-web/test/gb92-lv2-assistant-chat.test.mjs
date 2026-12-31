import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveLv2JobCase,
  resolveShortcutTaskType,
  applyDraftOnlyInstruction,
  composeFollowUpInstruction,
  groupJobsIntoThreads,
} from '../lv2-assistant-chat-logic.mjs';
import { createInMemoryLv2Flow } from '../lv2-assistant-flow-sim.mjs';
import { Lv2AssistantPageController } from '../lv2-assistant-page-controller.mjs';
import { renderChatThreads } from '../lv2-assistant-chat-ui.mjs';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CASES = [
  { project_id: '9997', project_name: '測試用 請勿傳客' },
  { project_id: 'PRJ-SYNTH-001', project_name: '合成案甲' },
];

function staffToken(userId, permission = 2) {
  return {
    verified: true,
    user_id: userId,
    profile_user_id: userId,
    permission,
    display_name: '測試員',
  };
}

test('聊天：不選案件且文字無比對，當成未指定案件', () => {
  const r = resolveLv2JobCase({
    selected_project_id: '',
    instruction_text: '幫我整理會議重點',
    authorized_cases: CASES,
  });
  assert.equal(r.ok, true);
  assert.equal(r.project_id, 'unspecified');
  assert.equal(r.case_unspecified, true);
});

test('聊天：不選案件但文字含唯一案號，自動指定', () => {
  const r = resolveLv2JobCase({
    selected_project_id: '',
    instruction_text: '請摘要 9997 的文件',
    authorized_cases: CASES,
  });
  assert.equal(r.project_id, '9997');
  assert.equal(r.case_unspecified, false);
});

test('聊天：不選無權案件', () => {
  const r = resolveLv2JobCase({
    selected_project_id: '8888',
    instruction_text: '摘要',
    authorized_cases: CASES,
  });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'CASE_AUTH_DENIED');
});

test('聊天：寫報價單對應草擬提案且只產草稿', () => {
  const s = resolveShortcutTaskType('quote');
  assert.equal(s.task_type, 'draft_proposal');
  assert.equal(s.draft_only, true);
  const text = applyDraftOnlyInstruction('客廳油漆報價', 'quote');
  assert.match(text, /只產出報價草稿/);
  assert.match(text, /客廳油漆報價/);
});

test('聊天：追問組成含上一則需求與結果', () => {
  const text = composeFollowUpInstruction({
    parent: {
      user_instruction_text: '請摘要',
      worker_summary_text: '已完成摘要',
    },
    follow_up_text: '再補三點',
  });
  assert.match(text, /【接續上一則】/);
  assert.match(text, /上一則需求：請摘要/);
  assert.match(text, /上一則結果：已完成摘要/);
  assert.match(text, /這一則：再補三點/);
});

test('聊天：一次送出可不選案件並派工', async () => {
  const flow = createInMemoryLv2Flow();
  flow.seedCaseAuth('U_CHAT', ['9997'], CASES.slice(0, 1));
  const submitted = await flow.submitChat({
    token: staffToken('U_CHAT'),
    idempotency_key: 'chat-unspec',
    instruction_text: '幫我整理內部會議重點',
  });
  assert.equal(submitted.ok, true);
  assert.equal(submitted.job.project_id, 'unspecified');
  assert.equal(submitted.job.case_unspecified, true);
  assert.equal(submitted.job.status, 'processing');
  assert.match(submitted.job.instruction_text, /未指定案件/);
  assert.equal(submitted.bridge_payload.case_auth_verified, true);
  assert.equal(submitted.bridge_payload.case_unspecified, true);
  assert.equal(flow.getDispatchCount(), 1);
});

test('聊天：快捷寫報價單只派草稿類型', async () => {
  const flow = createInMemoryLv2Flow();
  flow.seedCaseAuth('U_QUOTE', ['9997'], CASES.slice(0, 1));
  const submitted = await flow.submitChat({
    token: staffToken('U_QUOTE'),
    idempotency_key: 'chat-quote',
    instruction_text: '幫我寫 9997 客廳油漆報價',
    shortcut_id: 'quote',
  });
  assert.equal(submitted.ok, true);
  assert.equal(submitted.job.task_type, 'draft_proposal');
  assert.equal(submitted.job.project_id, '9997');
  assert.match(submitted.job.instruction_text, /只產出報價草稿/);
});

test('聊天：完成後追問會帶上一則上下文', async () => {
  const flow = createInMemoryLv2Flow();
  flow.seedCaseAuth('U_FOLLOW', ['9997'], CASES.slice(0, 1));
  const first = await flow.submitChat({
    token: staffToken('U_FOLLOW'),
    idempotency_key: 'chat-follow-1',
    instruction_text: '請摘要 9997',
    shortcut_id: 'summarize',
  });
  assert.equal(first.ok, true);
  const job = flow.getJob('U_FOLLOW', first.job.job_id).job;
  job.status = 'done';
  job.worker_summary_text = '合成摘要完成';
  const follow = await flow.submitChat({
    token: staffToken('U_FOLLOW'),
    idempotency_key: 'chat-follow-2',
    instruction_text: '再列三個重點',
    parent_job_id: first.job.job_id,
  });
  assert.equal(follow.ok, true);
  assert.equal(follow.job.parent_job_id, first.job.job_id);
  assert.equal(follow.job.thread_id, first.job.thread_id || first.job.job_id);
  assert.match(follow.job.instruction_text, /【接續上一則】/);
  assert.match(follow.job.instruction_text, /合成摘要完成/);
  assert.match(follow.job.instruction_text, /再列三個重點/);
  const threads = groupJobsIntoThreads([
    flow.getJobView('U_FOLLOW', first.job.job_id).job,
    follow.job,
  ]);
  assert.equal(threads.length, 1);
  assert.equal(threads[0].jobs.length, 2);
});

test('頁面控制器：submitChat 一次送出', async () => {
  const c = new Lv2AssistantPageController();
  assert.equal(c.bootstrapFromHubProfile({
    user_id: 'U_PAGE_CHAT',
    permission: 2,
    authorized_project_ids: ['9997'],
  }).ok, true);
  c.applyAuthorizedCases([{ project_id: '9997', project_name: '測試用 請勿傳客' }]);
  const r = await c.submitChat({
    idempotency_key: 'page-chat-1',
    instruction_text: '請整理格式',
  });
  assert.equal(r.ok, true);
  assert.equal(r.job.status, 'processing');
});

test('聊天畫面：未派出的工作顯示待送出並可重試或取消', () => {
  const container = { innerHTML: '' };
  renderChatThreads(container, [{
    job_id: 'gb92-pending-1',
    status: 'awaiting_upload',
    instruction_text: '請整理會議重點',
    input_file_ids: [],
    project_id: 'unspecified',
    case_unspecified: true,
  }]);
  assert.match(container.innerHTML, /還沒送出/);
  assert.match(container.innerHTML, /再送一次/);
  assert.match(container.innerHTML, /取消/);
  assert.doesNotMatch(container.innerHTML, /處理中/);
});

test('聊天泡泡文字獨立換行，整句可讀', () => {
  const container = { innerHTML: '' };
  renderChatThreads(container, [{
    job_id: 'gb92-wrap-1',
    status: 'failed',
    instruction_text: '幫我整理今天的會議重點',
    error_message: '處理失敗，請再送一次或換個說法。',
    input_file_ids: [],
    project_id: 'unspecified',
    case_unspecified: true,
  }]);
  assert.match(container.innerHTML, /class="lv2-bubble-text">處理失敗，請再送一次或換個說法。<\/div>/);
  assert.doesNotMatch(container.innerHTML, /lv2-chat-bubble[^"]*whitespace-pre-wrap/);
  renderChatThreads(container, [{
    job_id: 'gb92-wrap-2',
    status: 'done',
    instruction_text: '幫我整理今天的會議重點',
    worker_summary_text: '已完成模擬處理。',
    input_file_ids: [],
    project_id: 'unspecified',
    case_unspecified: true,
  }]);
  assert.match(container.innerHTML, /class="lv2-bubble-text">已完成模擬處理。<\/div>/);
});

test('正式頁與 harness：輪詢等當次刷新結束再排下一次', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const formal = readFileSync(join(here, '../../../modules/lv2-assistant/index.html'), 'utf8');
  const harness = readFileSync(join(here, '../harness/lv2-assistant-sim-ui.html'), 'utf8');
  for (const html of [formal, harness]) {
    assert.match(html, /setTimeout/);
    assert.doesNotMatch(html, /setInterval/);
    assert.match(html, /refreshSeq/);
  }
});

test('正式頁與 harness：結果不明時不重產送出識別', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const formal = readFileSync(join(here, '../../../modules/lv2-assistant/index.html'), 'utf8');
  const harness = readFileSync(join(here, '../harness/lv2-assistant-sim-ui.html'), 'utf8');
  const controllerSrc = readFileSync(join(here, '../lv2-assistant-page-controller.mjs'), 'utf8');
  for (const html of [formal, harness]) {
    assert.doesNotMatch(html, /ui-submit-\$\{Date\.now\(\)\}/);
    assert.match(html, /submitChat\(/);
    assert.match(html, /剛才送出的結果還不確定/);
    assert.match(html, /includePendingDropboxLink/);
    assert.match(html, /pendingPayloadAttachItems/);
  }
  assert.doesNotMatch(controllerSrc, /ui-retry-\$\{jobId\}-\$\{Date\.now\(\)\}/);
  assert.match(controllerSrc, /reconcilePendingSubmit/);
  assert.match(controllerSrc, /pendingRetryDispatchKey/);
});

test('送出識別：結果不明沿用同一把 key，改內容才換新', async () => {
  const { createMemorySubmitStore, fingerprintSubmitIntent, resolveSubmitIdentity } = await import(
    '../lv2-assistant-submit-session.mjs'
  );
  const store = createMemorySubmitStore();
  const first = resolveSubmitIdentity({
    store,
    userId: 'U_KEY',
    input: { instruction_text: '請摘要 9997' },
  });
  const retry = resolveSubmitIdentity({
    store,
    userId: 'U_KEY',
    input: { instruction_text: '請摘要 9997' },
  });
  assert.equal(retry.key, first.key);
  assert.equal(retry.reused, true);
  const changed = resolveSubmitIdentity({
    store,
    userId: 'U_KEY',
    input: { instruction_text: '請改整理格式' },
  });
  assert.notEqual(changed.key, first.key);
  assert.notEqual(fingerprintSubmitIntent({ instruction_text: '請摘要 9997' }), fingerprintSubmitIntent({ instruction_text: '請改整理格式' }));
});

test('頁面控制器：回應遺失後重試只建立一筆，完成後重送回原工作', async () => {
  const flow = createInMemoryLv2Flow();
  flow.seedCaseAuth('U_LOST', ['9997'], CASES.slice(0, 1));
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
  flow.listJobs = (viewerUserId, nowMs) => {
    if (failListAfterDrop) {
      failListAfterDrop = false;
      return { ok: false, code: 'NETWORK', message: '主控台暫時無法連線' };
    }
    return origList(viewerUserId, nowMs);
  };

  const c = new Lv2AssistantPageController({ flow, backendMode: 'sim' });
  assert.equal(c.bootstrapFromHubProfile({
    user_id: 'U_LOST',
    permission: 2,
    authorized_project_ids: ['9997'],
  }).ok, true);
  c.applyAuthorizedCases([{ project_id: '9997', project_name: '測試用 請勿傳客' }]);

  const payload = {
    instruction_text: '請摘要 9997',
    shortcut_id: 'summarize',
    task_type: 'doc_summarize',
  };
  const lost = await c.submitChat(payload);
  assert.equal(lost.ok, false);
  assert.equal(lost.ambiguous, true);
  const pending = c.pendingSubmitSession();
  assert.ok(pending?.key, '結果不明時應留下原送出識別');

  const retry = await c.submitChat(payload);
  assert.equal(retry.ok, true);
  assert.ok(retry.job?.job_id);
  const listed = await c.refreshJobViews();
  assert.equal(listed.jobs.length, 1, '重試後只應有一筆工作');
  assert.equal(flow.getDispatchCount(), 1, '重試後只應派工一次');
  assert.equal(retry.job.idempotency_key, pending.key);

  const live = flow.getJob('U_LOST', retry.job.job_id).job;
  live.status = 'done';
  live.worker_summary_text = '合成摘要完成';
  const replay = await c.submitChat({
    ...payload,
    idempotency_key: pending.key,
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.job.job_id, retry.job.job_id);
  assert.equal(replay.job.status, 'done');
  assert.equal(flow.getDispatchCount(), 1);

  const pendingRetry = await c.retryPendingChat({ job_id: retry.job.job_id });
  assert.equal(pendingRetry.ok, true);
  assert.equal(pendingRetry.job.job_id, retry.job.job_id);
  assert.equal(pendingRetry.job.status, 'done');
  assert.equal(flow.getDispatchCount(), 1);
});

test('附檔：送出前會帶上尚未加入的連結', async () => {
  const { includePendingDropboxLink } = await import('../lv2-assistant-composer.mjs');
  const added = includePendingDropboxLink([], 'https://www.dropbox.com/scl/fi/abc/a.pdf');
  assert.equal(added.ok, true);
  assert.equal(added.items[0].url, 'https://www.dropbox.com/scl/fi/abc/a.pdf');
  const full = includePendingDropboxLink(
    [1, 2, 3, 4, 5].map((n) => ({ kind: 'link', url: `https://example.com/${n}` })),
    'https://www.dropbox.com/scl/fi/abc/a.pdf',
  );
  assert.equal(full.ok, false);
  assert.match(full.message, /還沒加入/);
});

test('頁面控制器：本機檔結果不明後重整，缺檔不另開一筆', async () => {
  const { createMemorySubmitStore } = await import('../lv2-assistant-submit-session.mjs');
  const flow = createInMemoryLv2Flow();
  flow.seedCaseAuth('U_FILE', ['9997'], CASES.slice(0, 1));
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
  flow.listJobs = (viewerUserId, nowMs) => {
    if (failListAfterDrop) {
      failListAfterDrop = false;
      return { ok: false, code: 'NETWORK', message: '主控台暫時無法連線' };
    }
    return origList(viewerUserId, nowMs);
  };
  const store = createMemorySubmitStore();
  const c = new Lv2AssistantPageController({ flow, backendMode: 'sim', submitStore: store });
  assert.equal(c.bootstrapFromHubProfile({
    user_id: 'U_FILE',
    permission: 2,
    authorized_project_ids: ['9997'],
  }).ok, true);
  c.applyAuthorizedCases([{ project_id: '9997', project_name: '測試用 請勿傳客' }]);
  const payload = {
    instruction_text: '請摘要這份文件',
    shortcut_id: 'summarize',
    task_type: 'doc_summarize',
    files: [{ filename: 'note.txt', size_bytes: 4, mime: 'text/plain', content_base64: 'dGVzdA==' }],
  };
  const lost = await c.submitChat(payload);
  assert.equal(lost.ok, false);
  assert.equal(lost.ambiguous, true);
  const pending = c.pendingSubmitSession();
  assert.equal(pending?.payload?.files?.[0]?.filename, 'note.txt');

  const missing = await c.submitChat({
    instruction_text: payload.instruction_text,
    shortcut_id: payload.shortcut_id,
    task_type: payload.task_type,
  });
  if (missing.ok) {
    assert.equal(missing.replay, true);
  } else {
    assert.equal(missing.code, 'FILES_NEED_RESELECT');
    const retry = await c.submitChat(payload);
    assert.equal(retry.ok, true);
  }
  const listed = await c.refreshJobViews();
  assert.equal(listed.jobs.length, 1, '缺檔重送不應另開一筆');
  assert.equal(flow.getDispatchCount(), 1);
});

test('送出識別：三種附件狀態都比內容摘要，不看筆數', async () => {
  const { pendingSubmitFileRestoreState } = await import('../lv2-assistant-submit-session.mjs');
  const pending = {
    payload: {
      files: [
        { filename: 'a.txt', size_bytes: 4, content_base64: 'YWFhYQ==' },
        { filename: 'b.txt', size_bytes: 4, content_base64: 'YmJiYg==' },
      ],
    },
  };
  assert.equal(pendingSubmitFileRestoreState(pending, {}), 'unreselected');
  assert.equal(pendingSubmitFileRestoreState(pending, {
    files: [
      { filename: 'a.txt', size_bytes: 4, content_base64: 'YWFhYQ==' },
      { filename: 'b.txt', size_bytes: 4, content_base64: 'YmJiYg==' },
    ],
  }), 'restored');
  assert.equal(pendingSubmitFileRestoreState(pending, {
    files: [{ filename: 'a.txt', size_bytes: 4, content_base64: 'YWFhYQ==' }],
  }), 'changed');
  assert.equal(pendingSubmitFileRestoreState(pending, {
    files: [
      { filename: 'a.txt', size_bytes: 4, content_base64: 'YWFhYQ==' },
      { filename: 'b.txt', size_bytes: 4, content_base64: 'Y2NjYw==' },
    ],
  }), 'changed');
});

test('送出識別：同名同大小但內容不同不算同一筆', async () => {
  const { fingerprintSubmitIntent, pendingSubmitFilesMatch } = await import(
    '../lv2-assistant-submit-session.mjs'
  );
  const a = {
    instruction_text: '請摘要這份文件',
    files: [{ filename: 'note.txt', size_bytes: 4, content_base64: 'YWFhYQ==' }],
  };
  const b = {
    instruction_text: '請摘要這份文件',
    files: [{ filename: 'note.txt', size_bytes: 4, content_base64: 'YmJiYg==' }],
  };
  assert.notEqual(fingerprintSubmitIntent(a), fingerprintSubmitIntent(b));
  assert.equal(pendingSubmitFilesMatch({ payload: a }, b), false);
  assert.equal(pendingSubmitFilesMatch({ payload: a }, a), true);
});

test('頁面控制器：已完成工作重選同名同大小不同內容不回放舊結果', async () => {
  const { createMemorySubmitStore } = await import('../lv2-assistant-submit-session.mjs');
  const flow = createInMemoryLv2Flow();
  flow.seedCaseAuth('U_HASH', ['9997'], CASES.slice(0, 1));
  let dropOnce = true;
  const origSubmit = flow.submitChat.bind(flow);
  flow.submitChat = async (input) => {
    const submitted = await origSubmit(input);
    if (dropOnce) {
      dropOnce = false;
      return { ok: false, code: 'TIMEOUT', message: '主控台 API 逾時' };
    }
    return submitted;
  };
  let failListAfterDrop = false;
  const origList = flow.listJobs.bind(flow);
  flow.listJobs = (viewerUserId, nowMs) => {
    if (failListAfterDrop) {
      failListAfterDrop = false;
      return { ok: false, code: 'NETWORK', message: '主控台暫時無法連線' };
    }
    return origList(viewerUserId, nowMs);
  };
  flow.submitChat = async (input) => {
    const submitted = await origSubmit(input);
    if (dropOnce) {
      dropOnce = false;
      failListAfterDrop = true;
      return { ok: false, code: 'TIMEOUT', message: '主控台 API 逾時' };
    }
    return submitted;
  };
  const store = createMemorySubmitStore();
  const c = new Lv2AssistantPageController({ flow, backendMode: 'sim', submitStore: store });
  assert.equal(c.bootstrapFromHubProfile({
    user_id: 'U_HASH',
    permission: 2,
    authorized_project_ids: ['9997'],
  }).ok, true);
  const firstPayload = {
    instruction_text: '請摘要這份文件',
    shortcut_id: 'summarize',
    task_type: 'doc_summarize',
    files: [{ filename: 'note.txt', size_bytes: 4, mime: 'text/plain', content_base64: 'YWFhYQ==' }],
  };
  const lost = await c.submitChat(firstPayload);
  assert.equal(lost.ok, false);
  assert.ok(c.pendingSubmitSession()?.key);
  const listedAfterLost = await c.refreshJobViews();
  assert.equal(listedAfterLost.jobs.length, 1);
  const live = flow.getJob('U_HASH', listedAfterLost.jobs[0].job_id).job;
  live.status = 'done';
  live.worker_summary_text = '合成摘要完成';
  const replaySame = await c.submitChat(firstPayload);
  assert.equal(replaySame.ok, true);
  assert.equal(replaySame.replay, true);
  assert.equal(replaySame.job.job_id, listedAfterLost.jobs[0].job_id);

  const store2 = createMemorySubmitStore();
  const flow2 = createInMemoryLv2Flow();
  flow2.seedCaseAuth('U_HASH2', ['9997'], CASES.slice(0, 1));
  let dropOnce2 = true;
  let failListAfterDrop2 = false;
  const origSubmit2 = flow2.submitChat.bind(flow2);
  const origList2 = flow2.listJobs.bind(flow2);
  flow2.listJobs = (viewerUserId, nowMs) => {
    if (failListAfterDrop2) {
      failListAfterDrop2 = false;
      return { ok: false, code: 'NETWORK', message: '主控台暫時無法連線' };
    }
    return origList2(viewerUserId, nowMs);
  };
  flow2.submitChat = async (input) => {
    const submitted = await origSubmit2(input);
    if (dropOnce2) {
      dropOnce2 = false;
      failListAfterDrop2 = true;
      return { ok: false, code: 'TIMEOUT', message: '主控台 API 逾時' };
    }
    return submitted;
  };
  const c2 = new Lv2AssistantPageController({ flow: flow2, backendMode: 'sim', submitStore: store2 });
  assert.equal(c2.bootstrapFromHubProfile({
    user_id: 'U_HASH2',
    permission: 2,
    authorized_project_ids: ['9997'],
  }).ok, true);
  const lost2 = await c2.submitChat(firstPayload);
  assert.equal(lost2.ok, false);
  const listed2 = await c2.refreshJobViews();
  const live2 = flow2.getJob('U_HASH2', listed2.jobs[0].job_id).job;
  live2.status = 'done';
  live2.worker_summary_text = '合成摘要完成';
  const changed = await c2.submitChat({
    ...firstPayload,
    files: [{ filename: 'note.txt', size_bytes: 4, mime: 'text/plain', content_base64: 'YmJiYg==' }],
  });
  assert.equal(changed.ok, true);
  assert.notEqual(changed.replay, true);
  assert.notEqual(changed.job.job_id, listed2.jobs[0].job_id);
  assert.equal((await c2.refreshJobViews()).jobs.length, 2);
});

test('頁面控制器：附件部分不同不可回放舊工作', async () => {
  const { createMemorySubmitStore } = await import('../lv2-assistant-submit-session.mjs');
  const flow = createInMemoryLv2Flow();
  flow.seedCaseAuth('U_PART', ['9997'], CASES.slice(0, 1));
  let dropOnce = true;
  let failListAfterDrop = false;
  const origSubmit = flow.submitChat.bind(flow);
  const origList = flow.listJobs.bind(flow);
  flow.listJobs = (viewerUserId, nowMs) => {
    if (failListAfterDrop) {
      failListAfterDrop = false;
      return { ok: false, code: 'NETWORK', message: '主控台暫時無法連線' };
    }
    return origList(viewerUserId, nowMs);
  };
  flow.submitChat = async (input) => {
    const submitted = await origSubmit(input);
    if (dropOnce) {
      dropOnce = false;
      failListAfterDrop = true;
      return { ok: false, code: 'TIMEOUT', message: '等候太久，請再試一次' };
    }
    return submitted;
  };
  const store = createMemorySubmitStore();
  const c = new Lv2AssistantPageController({ flow, backendMode: 'sim', submitStore: store });
  assert.equal(c.bootstrapFromHubProfile({
    user_id: 'U_PART',
    permission: 2,
    authorized_project_ids: ['9997'],
  }).ok, true);
  const firstPayload = {
    instruction_text: '請摘要這兩份文件',
    shortcut_id: 'summarize',
    task_type: 'doc_summarize',
    files: [
      { filename: 'a.txt', size_bytes: 4, mime: 'text/plain', content_base64: 'YWFhYQ==' },
      { filename: 'b.txt', size_bytes: 4, mime: 'text/plain', content_base64: 'YmJiYg==' },
    ],
  };
  const lost = await c.submitChat(firstPayload);
  assert.equal(lost.ok, false);
  const listed = await c.refreshJobViews();
  assert.equal(listed.jobs.length, 1);
  const live = flow.getJob('U_PART', listed.jobs[0].job_id).job;
  live.status = 'done';
  live.worker_summary_text = '合成摘要完成';
  const partial = await c.submitChat({
    ...firstPayload,
    files: [{ filename: 'a.txt', size_bytes: 4, mime: 'text/plain', content_base64: 'YWFhYQ==' }],
  });
  assert.equal(partial.ok, true);
  assert.notEqual(partial.replay, true);
  assert.notEqual(partial.job.job_id, listed.jobs[0].job_id);
  assert.equal((await c.refreshJobViews()).jobs.length, 2);
});

test('頁面控制器：原送出未建成時缺檔要再選，重選後仍同一筆', async () => {
  const { createMemorySubmitStore } = await import('../lv2-assistant-submit-session.mjs');
  const flow = createInMemoryLv2Flow();
  flow.seedCaseAuth('U_FILE2', ['9997'], CASES.slice(0, 1));
  const origSubmit = flow.submitChat.bind(flow);
  let blockCreate = true;
  flow.submitChat = async (input) => {
    if (blockCreate) {
      blockCreate = false;
      return { ok: false, code: 'TIMEOUT', message: '主控台 API 逾時' };
    }
    return origSubmit(input);
  };
  const store = createMemorySubmitStore();
  const c = new Lv2AssistantPageController({ flow, backendMode: 'sim', submitStore: store });
  assert.equal(c.bootstrapFromHubProfile({
    user_id: 'U_FILE2',
    permission: 2,
    authorized_project_ids: ['9997'],
  }).ok, true);
  const payload = {
    instruction_text: '請摘要這份文件',
    shortcut_id: 'summarize',
    task_type: 'doc_summarize',
    files: [{ filename: 'note.txt', size_bytes: 4, mime: 'text/plain', content_base64: 'dGVzdA==' }],
  };
  const lost = await c.submitChat(payload);
  assert.equal(lost.ok, false);
  assert.equal((await c.refreshJobViews()).jobs.length, 0);
  const missing = await c.submitChat({
    instruction_text: payload.instruction_text,
    shortcut_id: payload.shortcut_id,
    task_type: payload.task_type,
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'FILES_NEED_RESELECT');
  assert.equal((await c.refreshJobViews()).jobs.length, 0);
  const retry = await c.submitChat(payload);
  assert.equal(retry.ok, true);
  assert.equal((await c.refreshJobViews()).jobs.length, 1);
  assert.equal(flow.getDispatchCount(), 1);
});

test('聊天：完成後重送同一把 key 回目前工作', async () => {
  const flow = createInMemoryLv2Flow();
  flow.seedCaseAuth('U_REPLAY', ['9997'], CASES.slice(0, 1));
  const payload = {
    token: staffToken('U_REPLAY'),
    idempotency_key: 'chat-replay-done',
    instruction_text: '請摘要 9997',
    shortcut_id: 'summarize',
  };
  const first = await flow.submitChat(payload);
  assert.equal(first.ok, true);
  const job = flow.getJob('U_REPLAY', first.job.job_id).job;
  job.status = 'done';
  job.worker_summary_text = '合成摘要完成';
  const replay = await flow.submitChat(payload);
  assert.equal(replay.ok, true);
  assert.equal(replay.job.status, 'done');
  assert.equal(replay.job.job_id, first.job.job_id);
});
