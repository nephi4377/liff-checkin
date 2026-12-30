import test from 'node:test';
import assert from 'node:assert/strict';
import { Lv2AssistantPageController } from '../lv2-assistant-page-controller.mjs';
import { STAGING_RETENTION_DAYS } from '../lv2-assistant-contract.mjs';
import {
  resolveLv2JobUiStatus,
  sanitizeDropboxHref,
  jobBlocksAttachActions,
  jobBlocksRevokeAction,
  resolveJobLinkHrefs,
  isIsolatedSynthDropboxPreviewHref,
} from '../lv2-assistant-display.mjs';

test('頁面控制器：權限 1 無法進入', () => {
  const c = new Lv2AssistantPageController();
  const r = c.bootstrapFromHubProfile({ user_id: 'U1', permission: 1 });
  assert.equal(r.code, 'PERMISSION_TOO_LOW');
});

test('頁面控制器：建立工作＋貼連結＋派工', async () => {
  const c = new Lv2AssistantPageController();
  assert.equal(c.bootstrapFromHubProfile({ user_id: 'U_PAGE', permission: 2 }).ok, true);
  const created = await c.createJob({
    idempotency_key: 'page-1',
    instruction_text: '請摘要',
    task_type: 'doc_summarize',
  });
  assert.equal(created.ok, true);
  const jobId = created.job.job_id;
  const fileId = 'id:PAGE-LINK';
  const attach = await c.attachCompanyLink({
    job_id: jobId,
    url: 'https://www.dropbox.com/scl/fi/x/a.pdf',
    file_id: fileId,
    metadata: {
      id: fileId,
      resolved: true,
      link_permissions: { requested_visibility: { '.tag': 'team_only' } },
    },
    size_bytes: 128,
  });
  assert.equal(attach.ok, true);
  const disp = await c.requestDispatch({
    job_id: jobId,
    idempotency_key: 'page-dispatch-1',
    file_id: fileId,
    expected_size_bytes: 128,
  });
  assert.equal(disp.dispatched, true);
  const view = await c.getJobView(jobId);
  assert.equal(view.ok, true);
  assert.equal(view.job.status, 'processing');
});

test('頁面控制器：不附檔也能派工', async () => {
  const c = new Lv2AssistantPageController();
  assert.equal(c.bootstrapFromHubProfile({ user_id: 'U_PAGE', permission: 2 }).ok, true);
  const created = await c.createJob({
    idempotency_key: 'page-nofile',
    instruction_text: '請摘要',
    task_type: 'doc_summarize',
  });
  assert.equal(created.ok, true);
  const disp = await c.requestDispatch({
    job_id: created.job.job_id,
    idempotency_key: 'page-dispatch-nofile',
  });
  assert.equal(disp.dispatched, true);
});

test('頁面控制器：暫存保留提示', () => {
  const c = new Lv2AssistantPageController();
  const hint = c.retentionHint();
  assert.equal(hint.days, STAGING_RETENTION_DAYS);
  assert.equal(hint.deletes_formal_folder, false);
});

test('顯示：五種 UI 狀態（含已登錄待送出）', () => {
  assert.deepEqual(resolveLv2JobUiStatus({ status: 'awaiting_upload', input_file_ids: [] }), {
    bucket: 'awaiting_link',
    labelZh: '待送出',
    dataStatus: 'awaiting_upload',
  });
  assert.deepEqual(resolveLv2JobUiStatus({ status: 'awaiting_upload', input_file_ids: ['id:X'] }).labelZh, '已登錄待送出');
  assert.equal(resolveLv2JobUiStatus({ status: 'revoked' }).labelZh, '已撤銷');
  assert.equal(resolveLv2JobUiStatus({ status: 'failed' }).labelZh, '執行失敗');
  assert.equal(resolveLv2JobUiStatus({ status: 'revoked' }).bucket, 'revoked');
  assert.equal(resolveLv2JobUiStatus({ status: 'failed' }).bucket, 'failed');
});

test('顯示：詳情不以去掉 rlkey 的 Dropbox URL 當可點連結', () => {
  const job = {
    job_id: 'j1',
    input_file_ids: ['id:IN-1'],
    last_input_url: 'https://www.dropbox.com/scl/fi/x/a.pdf?rlkey=secret&dl=0',
    result_links: [{ file_id: 'id:OUT-1', url: 'https://www.dropbox.com/scl/fi/y/b.pdf?rlkey=z' }],
  };
  const links = resolveJobLinkHrefs(job);
  assert.deepEqual(links.inputFileIds, ['id:IN-1']);
  assert.equal(links.inputPreviewHref, '');
  assert.equal(links.resultHrefs.length, 0);
  assert.equal(links.resultFileRefs[0].file_id, 'id:OUT-1');
  const preview = resolveJobLinkHrefs(
    {
      ...job,
      result_links: [{ preview_url: '/tools/lv2-assistant-web/harness/synth-dropbox-preview.html?job_id=j1' }],
    },
    {
      buildInputPreviewUrl: (j) =>
        `/tools/lv2-assistant-web/harness/synth-dropbox-preview.html?job_id=${j.job_id}&kind=input`,
    },
  );
  assert.ok(isIsolatedSynthDropboxPreviewHref(preview.inputPreviewHref));
  assert.equal(preview.resultHrefs.length, 1);
});

test('顯示：sanitizeDropboxHref 保留 dl=0、移除 rlkey', () => {
  const inUrl =
    'https://www.dropbox.com/scl/fi/abc/doc.pdf?rlkey=secret-key&dl=0';
  const out = sanitizeDropboxHref(inUrl);
  assert.ok(!out.includes('rlkey'), 'href 不可含 rlkey');
  assert.ok(out.includes('dl=0'), '應保留 dl=0');
});

test('終態按鈕：done／failed 禁用登錄與撤銷', () => {
  assert.equal(jobBlocksAttachActions({ status: 'done' }), true);
  assert.equal(jobBlocksRevokeAction({ status: 'done' }), true);
  assert.equal(jobBlocksAttachActions({ status: 'failed' }), true);
  assert.equal(jobBlocksRevokeAction({ status: 'failed' }), true);
  assert.equal(jobBlocksAttachActions({ status: 'processing' }), true);
  assert.equal(jobBlocksRevokeAction({ status: 'processing' }), false);
  assert.equal(jobBlocksAttachActions({ status: 'awaiting_upload', input_file_ids: ['id:X'] }), false);
});

test('頁面控制器：listJobs 失敗不偽裝成尚無工作', async () => {
  const c = new Lv2AssistantPageController({
    flow: {
      listJobs: async () => ({ ok: false, code: 'NETWORK', message: '主控台暫時無法連線' }),
    },
    backendMode: 'gas',
  });
  assert.equal(c.bootstrapFromHubProfile({ user_id: 'U_PAGE', permission: 2 }).ok, true);
  const r = await c.refreshJobViews();
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'NETWORK');
  assert.equal(r.jobs.length, 0);
});