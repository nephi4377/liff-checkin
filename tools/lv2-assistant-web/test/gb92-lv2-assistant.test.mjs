import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  assertLv2PermissionForAction,
  assertJobScopedToUser,
  buildBridgeJobSubmitPayload,
  evaluateIdempotencySubmit,
  scanBridgePayloadForForbiddenBinary,
  validateUploadVerificationGate,
  LV2_FORBIDDEN_ACTIONS,
} from '../lv2-assistant-contract.mjs';

test('權限矩陣：Lv2 允許本期動作', () => {
  assert.equal(assertLv2PermissionForAction(2, 'doc_summarize').ok, true);
  assert.equal(assertLv2PermissionForAction(2, 'job_submit').ok, true);
});

test('權限矩陣：Lv2 阻擋禁止動作', () => {
  for (const action of LV2_FORBIDDEN_ACTIONS) {
    const r = assertLv2PermissionForAction(2, action);
    assert.equal(r.ok, false, action);
    assert.equal(r.code, 'LV2_FORBIDDEN');
  }
});

test('權限矩陣：權限 1 不可進入 Lv2 入口動作', () => {
  const r = assertLv2PermissionForAction(1, 'job_list_own');
  assert.equal(r.ok, false);
  assert.equal(r.code, 'PERMISSION_TOO_LOW');
});

test('溝通橋 payload 禁帶 binary 欄位', () => {
  const r = scanBridgePayloadForForbiddenBinary({ instruction_text: 'ok', attachment: 'x' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'BRIDGE_BINARY_FORBIDDEN');
});

test('溝通橋 payload 禁帶 data URL', () => {
  const r = scanBridgePayloadForForbiddenBinary({
    note: 'data:image/png;base64,AAAA',
  });
  assert.equal(r.ok, false);
});

test('buildBridgeJobSubmitPayload 僅輸出允許欄位且通過掃描', () => {
  const built = buildBridgeJobSubmitPayload({
    job_id: 'gb92-job-fake-001',
    idempotency_key: 'idem-fake-001',
    instruction_text: '請摘要這份內部文件',
    controlled_links: [{ kind: 'dropbox', file_id: 'id:FAKE123', label: 'spec.pdf' }],
  });
  assert.equal(built.ok, true);
  assert.ok(built.payload.controlled_links[0].file_id);
  assert.equal(scanBridgePayloadForForbiddenBinary(built.payload).ok, true);
});

test('上傳驗證閘門 fail-closed：未完成不得派工', () => {
  const r = validateUploadVerificationGate({
    job_id: 'gb92-job-fake-001',
    file_id: 'id:FAKE123',
    size_bytes: 1024,
    upload_status: 'uploading',
    owner_user_id: 'Ulv2test',
    uploader_user_id: 'Ulv2test',
    permission_verified: true,
  });
  assert.equal(r.ok, false);
  assert.equal(r.dispatch_allowed, false);
  assert.equal(r.code, 'UPLOAD_INCOMPLETE');
});

test('上傳驗證閘門：權限未核實不得派工', () => {
  const r = validateUploadVerificationGate({
    job_id: 'gb92-job-fake-001',
    file_id: 'id:FAKE123',
    size_bytes: 1024,
    upload_status: 'complete',
    owner_user_id: 'Ulv2test',
    uploader_user_id: 'Ulv2test',
    permission_verified: false,
  });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'PERMISSION_UNVERIFIED');
});

test('上傳驗證閘門：通過後才允許派工', () => {
  const r = validateUploadVerificationGate({
    job_id: 'gb92-job-fake-001',
    file_id: 'id:FAKE123',
    size_bytes: 2048,
    upload_status: 'complete',
    owner_user_id: 'Ulv2test',
    uploader_user_id: 'Ulv2test',
    permission_verified: true,
  });
  assert.equal(r.ok, true);
  assert.equal(r.dispatch_allowed, true);
});

test('去重防重派：相同 idempotency 回放', () => {
  const hash = createHash('sha256').update('same').digest('hex');
  const r = evaluateIdempotencySubmit({
    idempotencyKey: 'idem-1',
    priorRecord: { payload_hash: hash, actor_id: 'Ulv2test', item: { job_id: 'j1' } },
    payloadHash: hash,
    actorId: 'Ulv2test',
  });
  assert.equal(r.ok, true);
  assert.equal(r.mode, 'replay');
});

test('去重防重派：不同內容衝突', () => {
  const r = evaluateIdempotencySubmit({
    idempotencyKey: 'idem-1',
    priorRecord: { payload_hash: 'aaa', actor_id: 'Ulv2test' },
    payloadHash: 'bbb',
    actorId: 'Ulv2test',
  });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'IDEMPOTENCY_CONFLICT');
});

test('員工只能查自己的工作', () => {
  assert.equal(assertJobScopedToUser({ requester_user_id: 'U_a' }, 'U_a').ok, true);
  const denied = assertJobScopedToUser({ requester_user_id: 'U_a' }, 'U_b');
  assert.equal(denied.ok, false);
  assert.equal(denied.code, 'SCOPE_DENIED');
});