import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  FILE_TOO_LARGE_MESSAGE,
  LV2_MAX_UPLOAD_BYTES,
  assertIssuedUploadUrl,
  assertPrepareHasNoSecrets,
  isFileOverUploadLimit,
  redactIssuedUploadUrl,
  dropboxContentHashFile,
  sha256FileHex,
  storageContainsIssuedUploadUrl,
  uploadFileToIssuedLink,
} from '../lv2-assistant-direct-upload.mjs';
import { dropboxContentHashFromBytes } from '../lv2-assistant-file-hash.mjs';
import { findRegisteredLocalFile } from '../lv2-assistant-gas-flow.mjs';
import { scanBrowserStorageForForbiddenCredentials } from '../lv2-assistant-contract.mjs';
import {
  attachLimitHint,
  fileToUploadPayload,
  writeComposerDraft,
} from '../lv2-assistant-composer.mjs';
import { createMemorySubmitStore, writeSubmitSession } from '../lv2-assistant-submit-session.mjs';
import { createLv2GasFlow } from '../lv2-assistant-gas-flow.mjs';
import { employeeFacingText } from '../lv2-assistant-display.mjs';

function blobFile(name, bytes, type = 'text/plain') {
  const file = new Blob([bytes], { type });
  file.name = name;
  return file;
}

test('單檔上限是 3 MB，超過就用白話提示', () => {
  assert.equal(LV2_MAX_UPLOAD_BYTES, 3 * 1024 * 1024);
  assert.equal(isFileOverUploadLimit(LV2_MAX_UPLOAD_BYTES), false);
  assert.equal(isFileOverUploadLimit(LV2_MAX_UPLOAD_BYTES + 1), true);
  assert.equal(FILE_TOO_LARGE_MESSAGE, '這個檔案太大，請改貼 Dropbox 連結');
  assert.match(attachLimitHint([]), /最多 5 個/);
  assert.match(attachLimitHint([]), /3 MB/);
  assert.doesNotMatch(attachLimitHint([]), /150 MB/);
  assert.equal(employeeFacingText(FILE_TOO_LARGE_MESSAGE), FILE_TOO_LARGE_MESSAGE);
});

test('3 MB 以內小檔會帶上檔案內容供後端轉傳', async () => {
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  assert.equal(payload.filename, 'note.txt');
  assert.equal(payload.size_bytes, file.size);
  assert.equal(payload.file, file);
  assert.equal(payload.content_base64, Buffer.from('hello-note').toString('base64'));
  assert.equal(
    payload.content_sha256,
    createHash('sha256').update('hello-note').digest('hex'),
  );
  assert.equal(await sha256FileHex(file), payload.content_sha256);
  assert.equal(payload.content_hash, await dropboxContentHashFile(file));
  assert.equal(
    payload.content_hash,
    await dropboxContentHashFromBytes(new TextEncoder().encode('hello-note')),
  );
  assert.notEqual(payload.content_hash, payload.content_sha256);
});

test('後端回傳不可帶公司金鑰，上傳網址只接受 Dropbox 直傳位置', () => {
  assert.equal(assertPrepareHasNoSecrets({ upload_url: 'https://content.dropboxapi.com/apitul/1/abc' }).ok, true);
  assert.equal(assertPrepareHasNoSecrets({ access_token: 'secret' }).ok, false);
  assert.equal(assertIssuedUploadUrl('https://content.dropboxapi.com/apitul/1/abc').ok, true);
  assert.equal(assertIssuedUploadUrl('https://content.dropbox.com/apitul/1/abc').ok, true);
  assert.equal(assertIssuedUploadUrl('https://evil.example/upload').ok, false);
  assert.equal(assertIssuedUploadUrl('http://content.dropboxapi.com/apitul/1/abc').ok, false);
  assert.equal(assertIssuedUploadUrl('https://content.dropboxapi.com/2/files/upload').ok, false);
  assert.equal(assertIssuedUploadUrl('https://api.dropboxapi.com/apitul/1/abc').ok, false);
  assert.equal(assertIssuedUploadUrl('https://www.dropbox.com/apitul/1/abc').ok, false);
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
  assert.equal(calls[0].opts.redirect, 'error');
  assert.equal(calls[0].opts.body, file);
});

test('直傳遇到轉址就停，不把檔案送到別處', async () => {
  const file = blobFile('note.txt', 'hello-note');
  const redirected = await uploadFileToIssuedLink({
    uploadUrl: 'https://content.dropboxapi.com/apitul/1/ticket',
    file,
    fetchImpl: async () => ({
      ok: true,
      redirected: true,
      url: 'https://evil.example/steal',
      text: async () => '',
    }),
  });
  assert.equal(redirected.ok, false);
  assert.equal(redirected.code, 'UPLOAD_REDIRECT_FORBIDDEN');
  const thrown = await uploadFileToIssuedLink({
    uploadUrl: 'https://content.dropboxapi.com/apitul/1/ticket',
    file,
    fetchImpl: async () => {
      const err = new TypeError('redirect mode is set to error');
      throw err;
    },
  });
  assert.equal(thrown.ok, false);
  assert.equal(thrown.code, 'UPLOAD_REDIRECT_FORBIDDEN');
});

test('短效上傳網址不留在草稿或送出紀錄，日誌也要遮掉', () => {
  const store = createMemorySubmitStore();
  writeComposerDraft(store, 'U_SYNTH_A', {
    instruction_text: '請整理會議重點',
    urls: ['https://www.dropbox.com/scl/fi/synth/a.pdf'],
  });
  writeSubmitSession(store, 'U_SYNTH_A', {
    key: 'ui-submit-synth',
    fingerprint: 'fp',
    payload: { instruction_text: '請整理會議重點', files: [{ filename: 'note.txt', content_sha256: 'a'.repeat(64) }] },
  });
  const bag = {
    draft: store.getItem('gb92-lv2-composer-draft:U_SYNTH_A'),
    session: store.getItem('gb92-lv2-submit-session:U_SYNTH_A'),
  };
  assert.equal(storageContainsIssuedUploadUrl(bag), false);
  assert.equal(scanBrowserStorageForForbiddenCredentials(bag).ok, true);
  assert.equal(
    scanBrowserStorageForForbiddenCredentials({
      leak: 'https://content.dropboxapi.com/apitul/1/secret-ticket',
    }).ok,
    false,
  );
  assert.equal(
    redactIssuedUploadUrl('failed https://content.dropboxapi.com/apitul/1/secret-ticket'),
    'failed [upload-link]',
  );
});

test('有本機小檔時一次送出，不向後端要上傳網址', async () => {
  const actions = [];
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  const flow = createLv2GasFlow({
    callAction: async (action, body) => {
      actions.push({ action, body });
      if (action === 'lv2_assistant_job_submit') {
        return { success: true, dispatched: true, job: { job_id: 'gb92-direct-1', status: 'processing' } };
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
  assert.deepEqual(actions.map((row) => row.action), ['lv2_assistant_job_submit']);
  assert.equal(actions[0].body.files[0].filename, 'note.txt');
  assert.equal(actions[0].body.files[0].content_base64, payload.content_base64);
  assert.equal(actions[0].body.files[0].file, undefined);
  assert.equal(actions.some((row) => row.action === 'lv2_assistant_upload_prepare'), false);
});

test('派出時若建立已帶附件清單，不可另外塞檔案編號', async () => {
  const actions = [];
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  const flow = createLv2GasFlow({
    callAction: async (action, body) => {
      actions.push({ action, body });
      return { success: true, dispatched: true, job: { job_id: 'gb92-direct-1', status: 'processing' } };
    },
  });
  const dispatched = await flow.requestDispatch({
    job_id: 'gb92-direct-1',
    idempotency_key: 'ui-dispatch-manifest',
    files: [payload],
  });
  assert.equal(dispatched.ok, true);
  assert.equal(actions[0].body.files[0].content_hash, payload.content_hash);
  assert.equal(actions[0].body.file_id, undefined);

  const withOriginalId = await flow.requestDispatch({
    job_id: 'gb92-direct-1',
    idempotency_key: 'ui-dispatch-manifest-id',
    file_id: 'id:ORIG1',
    url: 'https://www.dropbox.com/scl/fi/synth/company.pdf',
  });
  assert.equal(withOriginalId.ok, true);
  assert.equal(actions[1].body.file_id, 'id:ORIG1');
  assert.equal(actions[1].body.url, 'https://www.dropbox.com/scl/fi/synth/company.pdf');
});

function registeredLocal(filePayload, fileId = 'id:UP1') {
  return {
    file_id: fileId,
    job_id: 'gb92-direct-1',
    source: 'company_staging',
    filename: filePayload.filename,
    size_bytes: filePayload.size_bytes,
    content_sha256: filePayload.content_sha256,
    content_hash: filePayload.content_hash,
    write_verified: true,
    status: 'registered',
    uploader_user_id: 'U1',
  };
}

test('檔案已附上後再送一次，仍不向後端要上傳網址', async () => {
  const actions = [];
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  const liveJob = {
    job_id: 'gb92-direct-1',
    status: 'awaiting_upload',
    requester_user_id: 'U1',
    input_file_ids: ['id:UP1'],
    input_files: [registeredLocal(payload)],
  };
  const flow = createLv2GasFlow({
    callAction: async (action, body) => {
      actions.push({ action, body });
      if (action === 'lv2_assistant_job_submit') {
        return { success: true, replay: true, dispatched: true, job: { ...liveJob, status: 'processing' } };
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
  assert.deepEqual(actions.map((row) => row.action), ['lv2_assistant_job_submit']);
  assert.equal(actions.some((row) => row.action === 'lv2_assistant_upload_prepare'), false);
});

test('不可只因已有附檔筆數就跳過本機檔', async () => {
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  assert.equal(findRegisteredLocalFile({
    job_id: 'gb92-direct-1',
    requester_user_id: 'U1',
    input_file_ids: ['id:LINK1'],
  }, payload), null);
  assert.equal(findRegisteredLocalFile({
    job_id: 'gb92-direct-1',
    requester_user_id: 'U1',
    input_file_ids: ['id:LINK1'],
    input_files: [{
      file_id: 'id:LINK1',
      job_id: 'gb92-direct-1',
      source: 'authorized_link',
      filename: payload.filename,
      size_bytes: payload.size_bytes,
      content_sha256: payload.content_sha256,
      content_hash: payload.content_hash,
      write_verified: true,
    }],
  }, payload), null);
});

test('已有公司連結時，本機小檔仍一次送出且不向後端要上傳網址', async () => {
  const actions = [];
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  const flow = createLv2GasFlow({
    callAction: async (action, body) => {
      actions.push({ action, body });
      if (action === 'lv2_assistant_job_submit') {
        assert.equal(body.url, 'https://www.dropbox.com/scl/fi/synth/company.pdf');
        assert.equal(body.files[0].content_base64, payload.content_base64);
        return { success: true, dispatched: true, job: { job_id: 'gb92-direct-1', status: 'processing' } };
      }
      return { success: false, message: `unexpected ${action}` };
    },
  });
  const submitted = await flow.submitChat({
    idempotency_key: 'ui-submit-link-and-file',
    instruction_text: '請摘要這份文件',
    url: 'https://www.dropbox.com/scl/fi/synth/company.pdf',
    files: [payload],
  });
  assert.equal(submitted.ok, true);
  assert.equal(actions.some((row) => row.action === 'lv2_assistant_upload_prepare'), false);
  assert.deepEqual(actions.map((row) => row.action), ['lv2_assistant_job_submit']);
});

test('部分成功時一次送出仍不向後端要上傳網址', async () => {
  const actions = [];
  const payloadA = await fileToUploadPayload(blobFile('a.txt', 'aaa'));
  const payloadB = await fileToUploadPayload(blobFile('b.txt', 'bbb'));
  const flow = createLv2GasFlow({
    callAction: async (action, body) => {
      actions.push({ action, body });
      if (action === 'lv2_assistant_job_submit') {
        assert.equal(body.files.length, 2);
        return { success: true, dispatched: true, job: { job_id: 'gb92-direct-1', status: 'processing' } };
      }
      return { success: false, message: `unexpected ${action}` };
    },
  });
  const submitted = await flow.submitChat({
    idempotency_key: 'ui-submit-partial',
    instruction_text: '請摘要這兩份',
    files: [payloadA, payloadB],
  });
  assert.equal(submitted.ok, true);
  assert.equal(actions.filter((row) => row.action === 'lv2_assistant_upload_prepare').length, 0);
});

test('合成隔離：不同工作或不同員工的登錄紀錄不能拿來跳過', async () => {
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  const rec = registeredLocal(payload);
  assert.equal(findRegisteredLocalFile({
    job_id: 'gb92-other-job',
    requester_user_id: 'U1',
    input_file_ids: ['id:UP1'],
    input_files: [rec],
  }, payload), null);
  assert.equal(findRegisteredLocalFile({
    job_id: 'gb92-direct-1',
    requester_user_id: 'U_SYNTH_B',
    input_file_ids: ['id:UP1'],
    input_files: [{ ...rec, uploader_user_id: 'U_SYNTH_A' }],
  }, { ...payload, requester_user_id: 'U_SYNTH_B' }), null);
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

test('後端沒回完整逐檔清單時，不可假裝本機檔已登錄', async () => {
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  assert.equal(findRegisteredLocalFile({
    job_id: 'gb92-direct-1',
    requester_user_id: 'U1',
    input_file_ids: ['id:UP1'],
  }, payload), null);
  assert.equal(findRegisteredLocalFile({
    job_id: 'gb92-direct-1',
    requester_user_id: 'U1',
    input_file_ids: ['id:UP1'],
    input_files: [{
      file_id: 'id:UP1',
      job_id: 'gb92-direct-1',
      source: 'company_staging',
      filename: payload.filename,
      size_bytes: payload.size_bytes,
      content_sha256: payload.content_sha256,
      write_verified: true,
    }],
  }, payload), null);
  assert.equal(findRegisteredLocalFile({
    job_id: 'gb92-direct-1',
    requester_user_id: 'U1',
    input_file_ids: ['id:UP1'],
    input_file_records: [{
      ...registeredLocal(payload),
      write_verified: false,
      status: 'pending',
    }],
  }, payload), null);
});

test('內容指紋不符就不把舊登錄當成同一檔', async () => {
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  const other = await fileToUploadPayload(blobFile('note.txt', 'other-note'));
  assert.equal(findRegisteredLocalFile({
    job_id: 'gb92-direct-1',
    requester_user_id: 'U1',
    input_file_ids: ['id:UP1'],
    input_files: [registeredLocal(other)],
  }, payload), null);
});

test('小檔重送走後端轉傳，不向後端要上傳網址', async () => {
  const actions = [];
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  const flow = createLv2GasFlow({
    fetchImpl: async () => {
      throw new Error('should not upload to issued link');
    },
    callAction: async (action, body) => {
      actions.push({ action, body });
      if (action === 'lv2_assistant_file_upload') {
        assert.equal(body.ticket_id, undefined);
        assert.equal(body.content_base64, payload.content_base64);
        assert.equal(body.content_hash, payload.content_hash);
        return { success: true, file_id: 'id:UP1', job: { job_id: 'gb92-direct-1', input_file_ids: ['id:UP1'] } };
      }
      return { success: false, message: `unexpected ${action}` };
    },
  });
  const uploaded = await flow.uploadCompanyFile({
    job_id: 'gb92-direct-1',
    filename: payload.filename,
    mime: payload.mime,
    size_bytes: payload.size_bytes,
    file,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  assert.equal(uploaded.ok, true);
  assert.equal(uploaded.file_id, 'id:UP1');
  assert.equal(actions.filter((row) => row.action === 'lv2_assistant_upload_prepare').length, 0);
  assert.equal(actions.filter((row) => row.action === 'lv2_assistant_file_upload').length, 1);
});

test('重試時小檔仍走後端轉傳，不向後端要上傳網址', async () => {
  const actions = [];
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  const flow = createLv2GasFlow({
    fetchImpl: async () => {
      throw new Error('should not upload to issued link');
    },
    callAction: async (action, body) => {
      actions.push({ action, body });
      if (action === 'lv2_assistant_file_upload') {
        assert.equal(body.ticket_id, undefined);
        assert.equal(body.content_base64, payload.content_base64);
        return { success: true, file_id: 'id:UP1', reused: true, job: { job_id: 'gb92-direct-1', input_file_ids: ['id:UP1'] } };
      }
      return { success: false, message: `unexpected ${action}` };
    },
  });
  const uploaded = await flow.uploadCompanyFile({
    job_id: 'gb92-direct-1',
    filename: payload.filename,
    mime: payload.mime,
    size_bytes: payload.size_bytes,
    file,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  assert.equal(uploaded.ok, true);
  assert.equal(actions.some((row) => row.action === 'lv2_assistant_upload_prepare'), false);
  assert.equal(actions.some((row) => row.action === 'lv2_assistant_file_upload'), true);
});

test('後端回指紋不符時不登錄，也不向後端要上傳網址', async () => {
  const actions = [];
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  const flow = createLv2GasFlow({
    fetchImpl: async () => {
      throw new Error('should not upload to issued link');
    },
    callAction: async (action, body) => {
      actions.push({ action, body });
      if (action === 'lv2_assistant_file_upload') {
        assert.equal(body.content_hash, payload.content_hash);
        return { success: false, code: 'HASH_MISMATCH', message: '檔案內容與送出前不一致，不能登錄' };
      }
      return { success: false, message: `unexpected ${action}` };
    },
  });
  const uploaded = await flow.uploadCompanyFile({
    job_id: 'gb92-direct-1',
    filename: payload.filename,
    mime: payload.mime,
    size_bytes: payload.size_bytes,
    file,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  assert.equal(uploaded.ok, false);
  assert.equal(uploaded.code, 'HASH_MISMATCH');
  assert.equal(actions.some((row) => row.action === 'lv2_assistant_upload_prepare'), false);
  assert.equal(employeeFacingText(uploaded.message), '檔案內容與送出前不一致，不能登錄');
});

test('直傳遇到目標已有檔時改走核對，不把衝突碼給員工看', async () => {
  const file = blobFile('note.txt', 'hello-note');
  const conflicted = await uploadFileToIssuedLink({
    uploadUrl: 'https://content.dropboxapi.com/apitul/1/ticket',
    file,
    fetchImpl: async () => ({
      ok: false,
      status: 409,
      text: async () => 'conflict',
    }),
  });
  assert.equal(conflicted.ok, false);
  assert.equal(conflicted.code, 'UPLOAD_CONFLICT');
  assert.equal(employeeFacingText(conflicted.message), '檔案沒有傳成功，請再試一次。');
});

function recoveredPrepareResponse(payload, fileId = 'id:UP1') {
  const rec = {
    file_id: fileId,
    job_id: 'gb92-direct-1',
    source: 'company_staging',
    filename: payload.filename,
    size_bytes: payload.size_bytes,
    content_hash: payload.content_hash,
    content_sha256: payload.content_sha256,
    write_verified: true,
    status: 'registered',
  };
  return {
    success: true,
    file_id: fileId,
    recovered: true,
    job: {
      job_id: 'gb92-direct-1',
      requester_user_id: 'U1',
      input_file_ids: [fileId],
      input_files: [rec],
      input_file_records: [rec],
    },
  };
}

test('準備上傳入口關閉，即使後端仍可能簽發也不呼叫', async () => {
  const actions = [];
  const file = blobFile('note.txt', 'hello-note');
  const payload = await fileToUploadPayload(file);
  const flow = createLv2GasFlow({
    fetchImpl: async () => {
      throw new Error('should not upload to issued link');
    },
    callAction: async (action, body) => {
      actions.push({ action, body });
      if (action === 'lv2_assistant_upload_prepare') {
        return recoveredPrepareResponse(payload);
      }
      if (action === 'lv2_assistant_file_upload') {
        assert.equal(body.content_base64, payload.content_base64);
        return { success: true, file_id: 'id:UP1' };
      }
      return { success: false, message: `unexpected ${action}` };
    },
  });
  const prepared = await flow.uploadPrepare({
    job_id: 'gb92-direct-1',
    filename: payload.filename,
    mime: payload.mime,
    size_bytes: payload.size_bytes,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  assert.equal(prepared.ok, false);
  assert.equal(actions.length, 0);
  const uploaded = await flow.uploadCompanyFile({
    job_id: 'gb92-direct-1',
    filename: payload.filename,
    mime: payload.mime,
    size_bytes: payload.size_bytes,
    file,
    content_sha256: payload.content_sha256,
    content_hash: payload.content_hash,
  });
  assert.equal(uploaded.ok, true);
  assert.equal(actions.some((row) => row.action === 'lv2_assistant_upload_prepare'), false);
  assert.equal(actions.some((row) => row.action === 'lv2_assistant_file_upload'), true);
});

test('超過 5 項與超過 3 MB 都用白話擋下', () => {
  assert.equal(FILE_TOO_LARGE_MESSAGE, '這個檔案太大，請改貼 Dropbox 連結');
  assert.match(attachLimitHint([]), /最多 5 個/);
  assert.equal(employeeFacingText('一次最多附 5 個檔案或連結'), '一次最多附 5 個檔案或連結');
});
