import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FILE_TOO_LARGE_MESSAGE,
  LV2_MAX_UPLOAD_BYTES,
  filesNeedDirectUpload,
  isFileOverUploadLimit,
} from '../lv2-assistant-direct-upload.mjs';
import { fileToUploadPayload } from '../lv2-assistant-composer.mjs';
import { createLv2GasFlow } from '../lv2-assistant-gas-flow.mjs';
import { Lv2AssistantPageController } from '../lv2-assistant-page-controller.mjs';
import { employeeFacingText } from '../lv2-assistant-display.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DROPBOX_URL = 'https://www.dropbox.com/scl/fi/synth/company.pdf';

function blobFile(name, bytes, type = 'text/plain') {
  const file = new Blob([bytes], { type });
  file.name = name;
  return file;
}

function countPrepare(actions) {
  return actions.filter((row) => row.action === 'lv2_assistant_upload_prepare').length;
}

function mockFlow(handler) {
  const actions = [];
  const flow = createLv2GasFlow({
    callAction: async (action, body) => {
      actions.push({ action, body });
      return handler(action, body, actions);
    },
  });
  return { flow, actions };
}

test('單檔上限改回 3 MB，超過就用白話提示', () => {
  assert.equal(LV2_MAX_UPLOAD_BYTES, 3 * 1024 * 1024);
  assert.equal(isFileOverUploadLimit(LV2_MAX_UPLOAD_BYTES), false);
  assert.equal(isFileOverUploadLimit(LV2_MAX_UPLOAD_BYTES + 1), true);
  assert.equal(FILE_TOO_LARGE_MESSAGE, '這個檔案太大，請改貼 Dropbox 連結');
  assert.equal(employeeFacingText(FILE_TOO_LARGE_MESSAGE), FILE_TOO_LARGE_MESSAGE);
  assert.equal(filesNeedDirectUpload([{ file: blobFile('note.txt', 'x') }]), false);
});

test('正式頁選檔與送出入口會擋超過 3 MB 的本機檔', () => {
  const html = readFileSync(join(here, '../../../modules/lv2-assistant/index.html'), 'utf8');
  assert.match(html, /isFileOverUploadLimit\(file\.size\)/);
  assert.match(html, /FILE_TOO_LARGE_MESSAGE/);
  assert.match(html, /isFileOverUploadLimit\(item\.file\?\.size \|\| item\.size\)/);
  assert.match(html, /fileToUploadPayload/);
  assert.doesNotMatch(html, /lv2_assistant_upload_prepare|temporary_upload_link|150 MB/);
});

test('小檔送出內容帶檔案內容，超過 3 MB 不轉成送出內容', async () => {
  const small = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(small);
  assert.equal(payload.filename, 'note.txt');
  assert.ok(payload.content_base64);
  assert.equal(Buffer.from(payload.content_base64, 'base64').toString(), 'hello-note');
  const huge = blobFile('huge.bin', 'x');
  Object.defineProperty(huge, 'size', { value: LV2_MAX_UPLOAD_BYTES + 1 });
  await assert.rejects(() => fileToUploadPayload(huge), (err) => {
    assert.equal(err.message, FILE_TOO_LARGE_MESSAGE);
    return true;
  });
});

test('送出入口：不附檔不向後端要上傳網址', async () => {
  const { flow, actions } = mockFlow((action) => {
    if (action === 'lv2_assistant_job_submit') {
      return { success: true, dispatched: true, job: { job_id: 'gb92-none', status: 'processing' } };
    }
    return { success: false, message: `unexpected ${action}` };
  });
  const submitted = await flow.submitChat({
    idempotency_key: 'closed-none',
    instruction_text: '請整理會議重點',
  });
  assert.equal(submitted.ok, true);
  assert.equal(countPrepare(actions), 0);
  assert.deepEqual(actions.map((row) => row.action), ['lv2_assistant_job_submit']);
});

test('送出入口：貼公司 Dropbox 連結不向後端要上傳網址', async () => {
  const { flow, actions } = mockFlow((action, body) => {
    if (action === 'lv2_assistant_job_submit') {
      assert.equal(body.url, DROPBOX_URL);
      return { success: true, dispatched: true, job: { job_id: 'gb92-link', status: 'processing' } };
    }
    return { success: false, message: `unexpected ${action}` };
  });
  const submitted = await flow.submitChat({
    idempotency_key: 'closed-link',
    instruction_text: '請摘要這份文件',
    url: DROPBOX_URL,
    urls: [DROPBOX_URL],
  });
  assert.equal(submitted.ok, true);
  assert.equal(countPrepare(actions), 0);
  assert.deepEqual(actions.map((row) => row.action), ['lv2_assistant_job_submit']);
});

test('送出入口：3 MB 以內小檔走一次送出，不向後端要上傳網址', async () => {
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  const { flow, actions } = mockFlow((action, body) => {
    if (action === 'lv2_assistant_job_submit') {
      assert.equal(body.files[0].filename, 'note.txt');
      assert.equal(body.files[0].content_base64, payload.content_base64);
      assert.equal(body.files[0].file, undefined);
      return { success: true, dispatched: true, job: { job_id: 'gb92-small', status: 'processing' } };
    }
    return { success: false, message: `unexpected ${action}` };
  });
  const submitted = await flow.submitChat({
    idempotency_key: 'closed-small',
    instruction_text: '請摘要這份文件',
    files: [payload],
  });
  assert.equal(submitted.ok, true);
  assert.equal(countPrepare(actions), 0);
  assert.equal(actions.some((row) => row.action === 'lv2_assistant_job_create'), false);
  assert.deepEqual(actions.map((row) => row.action), ['lv2_assistant_job_submit']);
});

test('送出入口：超過 3 MB 不向後端要上傳網址', async () => {
  const file = blobFile('huge.bin', 'x');
  Object.defineProperty(file, 'size', { value: LV2_MAX_UPLOAD_BYTES + 1 });
  const { flow, actions } = mockFlow(() => ({ success: true }));
  const submitted = await flow.submitChat({
    idempotency_key: 'closed-huge',
    instruction_text: '請摘要這份文件',
    files: [{ filename: 'huge.bin', size_bytes: LV2_MAX_UPLOAD_BYTES + 1, file }],
  });
  assert.equal(submitted.ok, false);
  assert.equal(submitted.message, FILE_TOO_LARGE_MESSAGE);
  assert.equal(employeeFacingText(submitted.message), FILE_TOO_LARGE_MESSAGE);
  assert.equal(countPrepare(actions), 0);
  assert.deepEqual(actions, []);
});

test('準備上傳入口關閉，呼叫次數為零', async () => {
  const { flow, actions } = mockFlow(() => ({ success: true, upload_url: 'https://content.dropboxapi.com/apitul/1/ticket' }));
  const prepared = await flow.uploadPrepare({
    job_id: 'gb92-closed',
    filename: 'note.txt',
    size_bytes: 10,
    upload_kind: 'temporary_upload_link',
  });
  assert.equal(prepared.ok, false);
  assert.equal(countPrepare(actions), 0);
  assert.deepEqual(actions, []);
});

test('檔案上傳入口：小檔走小檔上傳，不向後端要上傳網址', async () => {
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  const { flow, actions } = mockFlow((action, body) => {
    if (action === 'lv2_assistant_file_upload') {
      assert.equal(body.content_base64, payload.content_base64);
      assert.equal(body.ticket_id, undefined);
      return { success: true, file_id: 'id:SMALL1' };
    }
    return { success: false, message: `unexpected ${action}` };
  });
  const uploaded = await flow.uploadCompanyFile({
    job_id: 'gb92-file',
    filename: payload.filename,
    mime: payload.mime,
    size_bytes: payload.size_bytes,
    file,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  assert.equal(uploaded.ok, true);
  assert.equal(countPrepare(actions), 0);
  assert.deepEqual(actions.map((row) => row.action), ['lv2_assistant_file_upload']);
});

test('重試入口：小檔重送走小檔上傳，不向後端要上傳網址', async () => {
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  const liveJob = {
    job_id: 'gb92-retry',
    status: 'awaiting_upload',
    requester_user_id: 'U_CLOSED',
    input_file_ids: [],
    input_files: [],
  };
  const { flow, actions } = mockFlow((action, body) => {
    if (action === 'lv2_assistant_job_get') {
      const uploaded = actions.some((row) => row.action === 'lv2_assistant_file_upload');
      const dispatched = actions.some((row) => row.action === 'lv2_assistant_job_request_dispatch');
      return {
        success: true,
        job: {
          ...liveJob,
          status: dispatched ? 'processing' : 'awaiting_upload',
          input_file_ids: uploaded ? ['id:SMALL1'] : [],
          input_files: uploaded ? [{
            file_id: 'id:SMALL1',
            job_id: 'gb92-retry',
            source: 'company_staging',
            filename: payload.filename,
            size_bytes: payload.size_bytes,
            content_sha256: payload.content_sha256,
            content_hash: payload.content_hash,
            write_verified: true,
            status: 'registered',
            uploader_user_id: 'U_CLOSED',
          }] : [],
        },
      };
    }
    if (action === 'lv2_assistant_file_upload') {
      assert.equal(body.content_base64, payload.content_base64);
      assert.equal(body.ticket_id, undefined);
      return { success: true, file_id: 'id:SMALL1', job: { ...liveJob, input_file_ids: ['id:SMALL1'] } };
    }
    if (action === 'lv2_assistant_job_request_dispatch') {
      return { success: true, dispatched: true, job: { ...liveJob, status: 'processing' } };
    }
    return { success: false, message: `unexpected ${action}` };
  });
  const page = new Lv2AssistantPageController({ flow, backendMode: 'gas' });
  assert.equal(page.bootstrapFromHubProfile({
    user_id: 'U_CLOSED',
    permission: 2,
    authorized_project_ids: ['PRJ-SYNTH-GB92'],
  }).ok, true);
  const retried = await page.retryPendingChat({
    job_id: 'gb92-retry',
    files: [payload],
  });
  assert.equal(retried.ok, true, retried.message || retried.code);
  assert.equal(countPrepare(actions), 0);
  assert.equal(actions.some((row) => row.action === 'lv2_assistant_file_upload'), true);
});
