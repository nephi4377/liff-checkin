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
