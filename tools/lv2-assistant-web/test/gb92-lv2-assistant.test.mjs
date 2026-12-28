import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  assertLv2PermissionForAction,
  assertJobScopedToUser,
  buildBridgeJobSubmitPayload,
  evaluateIdempotencySubmit,
  evaluateSharedLinkMetadata,
  resolveUploadSessionAppendOffset,
  normalizeEmployeePermission,
  scanBridgePayloadForForbiddenBinary,
  scanInstructionForForbiddenRequests,
  validateControlledDropboxReference,
  validateUploadVerificationGate,
  LV2_FORBIDDEN_ACTIONS,
} from '../lv2-assistant-contract.mjs';

function gateCtx(overrides = {}) {
  return {
    job_id: 'gb92-j1',
    file_id: 'id:F1',
    expected_size_bytes: 100,
    verified_size_bytes: 100,
    upload_status: 'complete',
    owner_user_id: 'U1',
    uploader_user_id: 'U1',
    job_folder_path: '/添心內部/Lv2公務暫存/2026/gb92-j1',
    file_parent_path: '/添心內部/Lv2公務暫存/2026/gb92-j1/in',
    permission_verified: true,
    dropbox_account_id: 'dbx:U1',
    dropbox_binding_verified: true,
    staging_acl_isolated: true,
    folder_members: ['dbx:U1'],
    ...overrides,
  };
}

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
    task_type: 'doc_summarize',
    instruction_text: 'see data:text/plain;base64,QUFB',
  });
  assert.equal(r.ok, false);
});

test('buildBridgeJobSubmitPayload 拒絕連結未知欄位', () => {
  const r = buildBridgeJobSubmitPayload({
    job_id: 'j',
    idempotency_key: 'i',
    task_type: 'doc_summarize',
    instruction_text: 'ok',
    controlled_links: [{ file_id: 'id:X', sneaky: true }],
  });
  assert.equal(r.code, 'UNKNOWN_FIELD');
});

test('受控連結以 file_id 為主', () => {
  assert.equal(validateControlledDropboxReference({ file_id: 'id:OK' }).ok, true);
  const noId = validateControlledDropboxReference({
    url: 'https://www.dropbox.com/scl/fi/abc/file.pdf?rlkey=zzz',
  });
  assert.equal(noId.code, 'FILE_ID_REQUIRED');
});

test('sharing metadata 拒絕公開連結', () => {
  assert.equal(
    evaluateSharedLinkMetadata({ link_permissions: { requested_visibility: { '.tag': 'public' } } }).code,
    'PUBLIC_LINK_FORBIDDEN',
  );
  assert.equal(evaluateSharedLinkMetadata(null).code, 'LINK_METADATA_MISSING');
  assert.equal(
    evaluateSharedLinkMetadata({ link_permissions: { requested_visibility: { '.tag': 'team_only' } } }).ok,
    true,
  );
});

test('上傳閘門：大小不一致 fail-closed', () => {
  const r = validateUploadVerificationGate(gateCtx({ verified_size_bytes: 99 }));
  assert.equal(r.code, 'SIZE_MISMATCH');
});

test('上傳閘門：無 Dropbox 對照不派工', () => {
  const r = validateUploadVerificationGate(gateCtx({ dropbox_binding_verified: false }));
  assert.equal(r.code, 'DROPBOX_BINDING_UNVERIFIED');
});

test('上傳閘門：permission_verified 必須嚴格 true', () => {
  const r = validateUploadVerificationGate(gateCtx({ permission_verified: 'yes' }));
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

test('upload_session offset 錯誤可續傳', () => {
  assert.equal(resolveUploadSessionAppendOffset({ correct_offset: 4096 }).resume_offset, 4096);
  assert.equal(resolveUploadSessionAppendOffset({}).ok, false);
});

test('溝通橋 payload 禁帶 Uint8Array', () => {
  const r = scanBridgePayloadForForbiddenBinary(new Uint8Array([1, 2, 3]));
  assert.equal(r.ok, false);
});