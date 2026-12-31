import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  assertEmployeeCaseAuthorization,
  assertLv2PermissionForAction,
  assertJobScopedToUser,
  assertStagingFileReferenceAccess,
  buildBridgeJobSubmitPayload,
  evaluateIdempotencySubmit,
  evaluateSharedLinkMetadata,
  evaluateStagingRetentionMarkOnly,
  resolveUploadSessionAppendOffset,
  normalizeEmployeePermission,
  scanBridgePayloadForForbiddenBinary,
  scanInstructionForForbiddenRequests,
  STAGING_RETENTION_DAYS,
  validateControlledDropboxReference,
  validateUploadVerificationGate,
  LV2_FORBIDDEN_ACTIONS,
  assertPhase1AttachmentPolicy,
  evaluateJobProcessingTimeout,
  evaluateJobRevocation,
  recordAuditEvent,
  scanBrowserStorageForForbiddenCredentials,
  JOB_PROCESSING_TIMEOUT_MS_DEFAULT,
} from '../lv2-assistant-contract.mjs';

function gateCtx(overrides = {}) {
  return {
    job_id: 'gb92-j1',
    project_id: 'PRJ-SYNTH-A',
    authorized_project_ids: ['PRJ-SYNTH-A'],
    file_id: 'id:F1',
    expected_size_bytes: 100,
    verified_size_bytes: 100,
    upload_status: 'complete',
    owner_user_id: 'U1',
    uploader_user_id: 'U1',
    job_folder_path: '/添心內部/Lv2公務暫存/2026/PRJ-SYNTH-A/gb92-j1',
    file_parent_path: '/添心內部/Lv2公務暫存/2026/PRJ-SYNTH-A/gb92-j1/in',
    permission_verified: true,
    staging_acl_isolated: true,
    folder_members: ['tanxintainan002@gmail.com'],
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

test('上傳閘門：無逐案授權不派工', () => {
  const r = validateUploadVerificationGate(gateCtx({ authorized_project_ids: ['PRJ-OTHER'] }));
  assert.equal(r.code, 'CASE_AUTH_DENIED');
});

test('逐案授權：員工 A 可讀獲授權案件暫存參照', () => {
  const r = assertStagingFileReferenceAccess({
    viewer_user_id: 'U_A',
    project_id: 'PRJ-SYNTH-A',
    authorized_project_ids: ['PRJ-SYNTH-A'],
    fileRecord: { allowed_readers: ['U_A'] },
  });
  assert.equal(r.ok, true);
});

test('逐案授權：員工 A 無法讀無授權案件或他人檔案', () => {
  const noCase = assertStagingFileReferenceAccess({
    viewer_user_id: 'U_A',
    project_id: 'PRJ-SYNTH-B',
    authorized_project_ids: ['PRJ-SYNTH-A'],
    fileRecord: { allowed_readers: ['U_A'] },
  });
  assert.equal(noCase.code, 'CASE_AUTH_DENIED');
  const otherFile = assertStagingFileReferenceAccess({
    viewer_user_id: 'U_A',
    project_id: 'PRJ-SYNTH-A',
    authorized_project_ids: ['PRJ-SYNTH-A'],
    fileRecord: { allowed_readers: ['U_B'] },
  });
  assert.equal(otherFile.code, 'FILE_ACCESS_DENIED');
});

test('暫存滿 30 天僅標記待清、不刪正式案夾', () => {
  const oldMs = Date.now() - (STAGING_RETENTION_DAYS + 1) * 86_400_000;
  const staging = evaluateStagingRetentionMarkOnly({ created_at_ms: oldMs, zone: 'staging' });
  assert.equal(staging.cleanup_mark, 'pending_cleanup');
  assert.equal(staging.deleted, false);
  assert.equal(staging.touched_formal, false);
  const formal = evaluateStagingRetentionMarkOnly({
    created_at_ms: oldMs,
    zone: 'formal',
  });
  assert.equal(formal.cleanup_mark, null);
  assert.equal(formal.deleted, false);
});

test('assertEmployeeCaseAuthorization 拒絕空授權', () => {
  assert.equal(assertEmployeeCaseAuthorization({ employee_user_id: 'U1', project_id: 'P1' }).code, 'CASE_AUTH_DENIED');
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

test('第一期候選：拒絕瀏覽器直傳', () => {
  assert.equal(assertPhase1AttachmentPolicy({ upload_kind: 'authorized_link' }).ok, true);
  assert.equal(assertPhase1AttachmentPolicy({ upload_kind: 'upload_session' }).code, 'PHASE1_DIRECT_UPLOAD_DISABLED');
});

test('瀏覽器不可保存 Dropbox 服務憑證', () => {
  const r = scanBrowserStorageForForbiddenCredentials({ dropbox_access_token: 'sl.FAKE' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'BROWSER_SERVICE_CREDENTIAL_FORBIDDEN');
});

test('撤銷：僅本人可撤銷進行中工作', () => {
  const job = { requester_user_id: 'U1', status: 'awaiting_upload' };
  assert.equal(evaluateJobRevocation({ job, actor_user_id: 'U1' }).mode, 'revoked');
  assert.equal(evaluateJobRevocation({ job: { requester_user_id: 'U1', status: 'done' }, actor_user_id: 'U1' }).code, 'JOB_ALREADY_DONE');
  assert.equal(evaluateJobRevocation({ job, actor_user_id: 'U2' }).code, 'SCOPE_DENIED');
});

test('處理逾時 → timed_out', () => {
  const now = Date.now();
  const r = evaluateJobProcessingTimeout({
    status: 'processing',
    processing_started_at_ms: now - JOB_PROCESSING_TIMEOUT_MS_DEFAULT - 1,
    now_ms: now,
  });
  assert.equal(r.timed_out, true);
  assert.equal(r.status, 'timed_out');
});

test('稽核事件累積 seq', () => {
  const a = recordAuditEvent(null, { actor: 'U1', action: 'job_created' });
  assert.equal(a.seq, 1);
  const b = recordAuditEvent(a, { actor: 'system', action: 'dispatch_started' });
  assert.equal(b.seq, 2);
  assert.equal(b.events.length, 2);
});