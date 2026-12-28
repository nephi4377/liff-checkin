import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  assertLv2PermissionForAction,
  assertJobScopedToUser,
  buildBridgeJobSubmitPayload,
  evaluateIdempotencySubmit,
  normalizeEmployeePermission,
  scanBridgePayloadForForbiddenBinary,
  scanInstructionForForbiddenRequests,
  validateControlledDropboxReference,
  validateUploadVerificationGate,
  LV2_FORBIDDEN_ACTIONS,
} from '../lv2-assistant-contract.mjs';

test('normalizeEmployeePermission 拒絕 NaN 與超出 1–5', () => {
  assert.equal(normalizeEmployeePermission(NaN).ok, false);
  assert.equal(normalizeEmployeePermission('x').ok, false);
  assert.equal(normalizeEmployeePermission(0).ok, false);
  assert.equal(normalizeEmployeePermission(6).ok, false);
});

test('權限矩陣：Lv2 允許本期動作', () => {
  assert.equal(assertLv2PermissionForAction(2, 'doc_summarize').ok, true);
});

test('權限矩陣：Lv2 阻擋禁止動作', () => {
  for (const action of LV2_FORBIDDEN_ACTIONS) {
    const r = assertLv2PermissionForAction(2, action);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'LV2_FORBIDDEN');
  }
});

test('權限矩陣：權限 5 對未知動作仍拒絕', () => {
  const r = assertLv2PermissionForAction(5, 'admin_wipe_all');
  assert.equal(r.ok, false);
  assert.equal(r.code, 'UNKNOWN_ACTION');
});

test('權限矩陣：權限 1 不可進入', () => {
  const r = assertLv2PermissionForAction(1, 'job_list_own');
  assert.equal(r.code, 'PERMISSION_TOO_LOW');
});

test('說明文字拒絕個資／外傳等需求', () => {
  assert.equal(scanInstructionForForbiddenRequests('請整理摘要').ok, true);
  assert.equal(scanInstructionForForbiddenRequests('請寄給客戶這份稿').ok, false);
  assert.equal(scanInstructionForForbiddenRequests('查薪資條').code, 'INSTRUCTION_FORBIDDEN');
});

test('buildBridgeJobSubmitPayload 拒絕未知欄位與附件', () => {
  assert.equal(buildBridgeJobSubmitPayload({ attachment: 'x' }).code, 'BRIDGE_BINARY_FORBIDDEN');
  assert.equal(buildBridgeJobSubmitPayload({ job_id: 'j', idempotency_key: 'i', instruction_text: 'ok', extra: 1 }).code, 'UNKNOWN_FIELD');
});

test('buildBridgeJobSubmitPayload 拒絕文字內 data URL', () => {
  const r = buildBridgeJobSubmitPayload({
    job_id: 'j',
    idempotency_key: 'i',
    instruction_text: 'see data:text/plain;base64,QUFB',
  });
  assert.equal(r.ok, false);
});

test('受控連結拒絕匿名 dl=1', () => {
  const r = validateControlledDropboxReference({
    url: 'https://dl.dropboxusercontent.com/s/abc/file.pdf?dl=1',
  });
  assert.equal(r.code, 'PUBLIC_LINK_FORBIDDEN');
});

test('上傳閘門：大小不一致 fail-closed', () => {
  const r = validateUploadVerificationGate({
    job_id: 'gb92-j1',
    file_id: 'id:F1',
    expected_size_bytes: 100,
    verified_size_bytes: 99,
    upload_status: 'complete',
    owner_user_id: 'U1',
    uploader_user_id: 'U1',
    job_folder_path: '/添心內部/Lv2公務暫存/2026/gb92-j1',
    file_parent_path: '/添心內部/Lv2公務暫存/2026/gb92-j1/in',
    permission_verified: true,
  });
  assert.equal(r.code, 'SIZE_MISMATCH');
});

test('上傳閘門：permission_verified 必須嚴格 true', () => {
  const r = validateUploadVerificationGate({
    job_id: 'gb92-j1',
    file_id: 'id:F1',
    expected_size_bytes: 100,
    verified_size_bytes: 100,
    upload_status: 'complete',
    owner_user_id: 'U1',
    uploader_user_id: 'U1',
    job_folder_path: '/添心內部/Lv2公務暫存/2026/gb92-j1',
    file_parent_path: '/添心內部/Lv2公務暫存/2026/gb92-j1/in',
    permission_verified: 'yes',
  });
  assert.equal(r.code, 'PERMISSION_UNVERIFIED');
});

test('去重：prior 缺 hash 拒絕', () => {
  const r = evaluateIdempotencySubmit({
    idempotencyKey: 'k',
    priorRecord: { actor_id: 'U1' },
    payloadHash: 'abc',
    actorId: 'U1',
  });
  assert.equal(r.code, 'CORRUPT_IDEMPOTENCY_RECORD');
});

test('去重：相同 idempotency 回放', () => {
  const hash = createHash('sha256').update('same').digest('hex');
  const r = evaluateIdempotencySubmit({
    idempotencyKey: 'idem-1',
    priorRecord: { payload_hash: hash, actor_id: 'Ulv2test', item: { job_id: 'j1' } },
    payloadHash: hash,
    actorId: 'Ulv2test',
  });
  assert.equal(r.mode, 'replay');
});

test('員工只能查自己的工作', () => {
  assert.equal(assertJobScopedToUser({ requester_user_id: 'U_a' }, 'U_a').ok, true);
  assert.equal(assertJobScopedToUser({ requester_user_id: 'U_a' }, 'U_b').code, 'SCOPE_DENIED');
});

test('溝通橋 payload 禁帶 Uint8Array', () => {
  const r = scanBridgePayloadForForbiddenBinary(new Uint8Array([1, 2, 3]));
  assert.equal(r.ok, false);
});