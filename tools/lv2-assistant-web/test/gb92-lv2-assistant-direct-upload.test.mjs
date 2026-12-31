import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  FILE_TOO_LARGE_MESSAGE,
  LV2_MAX_UPLOAD_BYTES,
  assertIssuedUploadUrl,
  assertPrepareHasNoSecrets,
  isFileOverUploadLimit,
  sha256FileHex,
  uploadFileToIssuedLink,
} from '../lv2-assistant-direct-upload.mjs';
import {
  attachLimitHint,
  fileToUploadPayload,
} from '../lv2-assistant-composer.mjs';
import { createLv2GasFlow } from '../lv2-assistant-gas-flow.mjs';
import { employeeFacingText } from '../lv2-assistant-display.mjs';

function blobFile(name, bytes, type = 'text/plain') {
  const file = new Blob([bytes], { type });
  file.name = name;
  return file;
}

test('單檔上限是 150 MB，超過就用白話提示', () => {
  assert.equal(LV2_MAX_UPLOAD_BYTES, 150 * 1024 * 1024);
  assert.equal(isFileOverUploadLimit(LV2_MAX_UPLOAD_BYTES), false);
  assert.equal(isFileOverUploadLimit(LV2_MAX_UPLOAD_BYTES + 1), true);
  assert.equal(FILE_TOO_LARGE_MESSAGE, '這個檔案太大，請改貼 Dropbox 連結');
  assert.match(attachLimitHint([]), /最多 5 個/);
  assert.match(attachLimitHint([]), /150 MB/);
  assert.doesNotMatch(attachLimitHint([]), /3 MB/);
  assert.equal(employeeFacingText(FILE_TOO_LARGE_MESSAGE), FILE_TOO_LARGE_MESSAGE);
});

test('本機檔只算內容摘要，不把檔案內容轉成文字送出', async () => {
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  assert.equal(payload.filename, 'note.txt');
  assert.equal(payload.size_bytes, file.size);
  assert.equal(payload.file, file);
  assert.equal(payload.content_base64, undefined);
  assert.equal(
    payload.content_sha256,
    createHash('sha256').update('hello-note').digest('hex'),
  );
  assert.equal(await sha256FileHex(file), payload.content_sha256);
});

test('後端回傳不可帶公司金鑰，上傳網址只接受 Dropbox 直傳位置', () => {
  assert.equal(assertPrepareHasNoSecrets({ upload_url: 'https://content.dropboxapi.com/apitul/1/abc' }).ok, true);
  assert.equal(assertPrepareHasNoSecrets({ access_token: 'secret' }).ok, false);
  assert.equal(assertIssuedUploadUrl('https://content.dropboxapi.com/apitul/1/abc').ok, true);
  assert.equal(assertIssuedUploadUrl('https://evil.example/upload').ok, false);
  assert.equal(assertIssuedUploadUrl('http://content.dropboxapi.com/apitul/1/abc').ok, false);
});

test('直傳只把檔案送到簽發網址，不帶金鑰', async () => {
  const calls = [];
  const file = blobFile('note.txt', 'hello-note');
  const uploaded = await uploadFileToIssuedLink({
    uploadUrl: 'https://content.dropboxapi.com/apitul/1/ticket',
    file,
    fetchImpl: async (url, opts) => {
      calls.push({ url, opts });
      return {
        ok: true,
        text: async () => JSON.stringify({
          id: 'id:FILE1',
          content_hash: 'abc',
          size: file.size,
          path_display: '/tmp/note.txt',
        }),
      };
    },
  });
  assert.equal(uploaded.ok, true);
  assert.equal(uploaded.file_id, 'id:FILE1');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://content.dropboxapi.com/apitul/1/ticket');
  assert.equal(calls[0].opts.method, 'POST');
  assert.equal(calls[0].opts.headers['Content-Type'], 'application/octet-stream');
  assert.equal(calls[0].opts.headers.Authorization, undefined);
  assert.equal(calls[0].opts.credentials, 'omit');
  assert.equal(calls[0].opts.body, file);
});

test('有本機檔時先建工作、直傳、再派工，不送檔案內容給後端', async () => {
  const actions = [];
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  const flow = createLv2GasFlow({
    fetchImpl: async () => ({
      ok: true,
      text: async () => JSON.stringify({ id: 'id:UP1', content_hash: 'hash-1', size: file.size }),
    }),
    callAction: async (action, body) => {
      actions.push({ action, body });
      if (action === 'lv2_assistant_job_create') {
        return { success: true, job: { job_id: 'gb92-direct-1', status: 'awaiting_upload', requester_user_id: 'U1' } };
      }
      if (action === 'lv2_assistant_upload_prepare') {
        return {
          success: true,
          upload_url: 'https://content.dropboxapi.com/apitul/1/ticket',
          ticket_id: 'ticket-1',
        };
      }
      if (action === 'lv2_assistant_file_upload') {
        return { success: true, file_id: 'id:UP1', job: { job_id: 'gb92-direct-1', status: 'awaiting_upload', input_file_ids: ['id:UP1'] } };
      }
      if (action === 'lv2_assistant_job_request_dispatch') {
        return { success: true, dispatched: true, job: { job_id: 'gb92-direct-1', status: 'processing' } };
      }
      if (action === 'lv2_assistant_job_get') {
        const dispatched = actions.some((row) => row.action === 'lv2_assistant_job_request_dispatch');
        return {
          success: true,
          job: {
            job_id: 'gb92-direct-1',
            status: dispatched ? 'processing' : 'awaiting_upload',
            requester_user_id: 'U1',
            input_file_ids: actions.some((row) => row.action === 'lv2_assistant_file_upload') ? ['id:UP1'] : [],
          },
        };
      }
      return { success: false, message: `unexpected ${action}` };
    },
  });
  const submitted = await flow.submitChat({
    idempotency_key: 'ui-submit-direct',
    instruction_text: '請摘要這份文件',
    files: [payload],
  });
  assert.equal(submitted.ok, true);
  assert.equal(submitted.job.status, 'processing');
  assert.deepEqual(actions.map((row) => row.action), [
    'lv2_assistant_job_create',
    'lv2_assistant_job_get',
    'lv2_assistant_upload_prepare',
    'lv2_assistant_file_upload',
    'lv2_assistant_job_request_dispatch',
    'lv2_assistant_job_get',
  ]);
  const prepare = actions.find((row) => row.action === 'lv2_assistant_upload_prepare');
  assert.equal(prepare.body.job_id, 'gb92-direct-1');
  assert.equal(prepare.body.size_bytes, file.size);
  assert.equal(prepare.body.content_sha256, payload.content_sha256);
  const confirm = actions.find((row) => row.action === 'lv2_assistant_file_upload');
  assert.equal(confirm.body.content_base64, undefined);
  assert.equal(confirm.body.ticket_id, 'ticket-1');
  assert.equal(confirm.body.content_sha256, payload.content_sha256);
  assert.equal(confirm.body.file_id, 'id:UP1');
  assert.equal(actions.some((row) => row.action === 'lv2_assistant_job_submit'), false);
});

test('檔案已附上後再送一次，不會重複向後端要上傳網址', async () => {
  const actions = [];
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  const flow = createLv2GasFlow({
    fetchImpl: async () => ({
      ok: true,
      text: async () => JSON.stringify({ id: 'id:UP1', content_hash: 'hash-1', size: file.size }),
    }),
    callAction: async (action, body) => {
      actions.push({ action, body });
      if (action === 'lv2_assistant_job_create') {
        return {
          success: true,
          replay: true,
          job: {
            job_id: 'gb92-direct-1',
            status: 'awaiting_upload',
            requester_user_id: 'U1',
            input_file_ids: ['id:UP1'],
          },
        };
      }
      if (action === 'lv2_assistant_job_get') {
        return {
          success: true,
          job: {
            job_id: 'gb92-direct-1',
            status: 'awaiting_upload',
            requester_user_id: 'U1',
            input_file_ids: ['id:UP1'],
          },
        };
      }
      if (action === 'lv2_assistant_job_request_dispatch') {
        return { success: true, dispatched: true, job: { job_id: 'gb92-direct-1', status: 'processing' } };
      }
      return { success: false, message: `unexpected ${action}` };
    },
  });
  const submitted = await flow.submitChat({
    idempotency_key: 'ui-submit-direct-retry',
    instruction_text: '請摘要這份文件',
    files: [payload],
  });
  assert.equal(submitted.ok, true);
  assert.deepEqual(actions.map((row) => row.action), [
    'lv2_assistant_job_create',
    'lv2_assistant_job_get',
    'lv2_assistant_job_request_dispatch',
    'lv2_assistant_job_get',
  ]);
});

test('超過上限的本機檔不會向後端要上傳網址', async () => {
  const actions = [];
  const flow = createLv2GasFlow({
    callAction: async (action) => {
      actions.push(action);
      return { success: true };
    },
  });
  const uploaded = await flow.uploadCompanyFile({
    job_id: 'gb92-direct-2',
    filename: 'huge.bin',
    size_bytes: LV2_MAX_UPLOAD_BYTES + 1,
    file: blobFile('huge.bin', 'x'),
  });
  assert.equal(uploaded.ok, false);
  assert.equal(uploaded.message, FILE_TOO_LARGE_MESSAGE);
  assert.deepEqual(actions, []);
});
