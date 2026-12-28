/**
 * GB-92 隔離假資料：端到端流程模擬（無真實 GAS／Dropbox／Bridge）
 */
import {
  assertDotFileAccess,
  assertJobScopedToUser,
  assertPhase1AttachmentPolicy,
  assertStagingFileReferenceAccess,
  buildBridgeJobSubmitPayload,
  enrichJobWithRetentionView,
  evaluateIdempotencySubmit,
  evaluateJobProcessingTimeout,
  evaluateJobRevocation,
  evaluateSharedLinkMetadata,
  evaluateStagingRetentionMarkOnly,
  recordAuditEvent,
  scanInstructionForForbiddenRequests,
  validateControlledDropboxReference,
  validateUploadVerificationGate,
} from './lv2-assistant-contract.mjs';

/** 瀏覽器 harness 可載入；Node 整合測試用相同確定性雜湊 */
function sha256(text) {
  let h = 2166136261;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const hex = (h >>> 0).toString(16).padStart(8, '0');
  return (hex + hex + hex + hex).slice(0, 64);
}

export function createInMemoryLv2Flow() {
  /** @type {Map<string, object>} */
  const jobs = new Map();
  /** @type {Map<string, object>} */
  const idemStore = new Map();
  /** @type {Map<string, object>} */
  const files = new Map();
  /** @type {Map<string, Set<string>>} employee_user_id -> project_id set */
  const caseAuthByEmployee = new Map();
  let dispatchCount = 0;
  let lock = Promise.resolve();

  function withLock(fn) {
    const run = lock.then(fn);
    lock = run.catch(() => {});
    return run;
  }

  function verifyToken(token) {
    if (!token || typeof token !== 'object' || token.verified !== true) {
      return { ok: false, code: 'AUTH_TOKEN_INVALID', message: '須以 LIFF token 由後端驗證' };
    }
    if (token.user_id !== token.profile_user_id) {
      return { ok: false, code: 'AUTH_MISMATCH', message: 'token 與員工表不一致' };
    }
    return {
      ok: true,
      user_id: String(token.user_id),
      permission: Number(token.permission),
      display_name: String(token.display_name || ''),
    };
  }

  function authorizedProjectIds(userId) {
    const set = caseAuthByEmployee.get(userId);
    return set ? [...set] : [];
  }

  return {
    seedCaseAuth: (userId, projectIds) => {
      caseAuthByEmployee.set(userId, new Set(projectIds));
      return { ok: true };
    },
    getDispatchCount: () => dispatchCount,
    readStagingFileRef: ({ viewer_user_id, project_id, file_id }) => {
      const file = files.get(file_id);
      return assertStagingFileReferenceAccess({
        viewer_user_id,
        project_id,
        authorized_project_ids: authorizedProjectIds(viewer_user_id),
        fileRecord: file,
      });
    },
    evaluateRetention: (ctx) => evaluateStagingRetentionMarkOnly(ctx),
    getJob: (viewerUserId, jobId) => {
      const job = jobs.get(jobId);
      const scope = assertJobScopedToUser(job, viewerUserId);
      if (!scope.ok) return scope;
      return { ok: true, job };
    },
    createJob: ({ token, idempotency_key, instruction_text, task_type = 'doc_summarize', project_id }) =>
      withLock(async () => {
        const auth = verifyToken(token);
        if (!auth.ok) return auth;
        if (auth.permission < 2) return { ok: false, code: 'PERMISSION_TOO_LOW' };
        const textCheck = scanInstructionForForbiddenRequests(instruction_text);
        if (!textCheck.ok) return textCheck;
        const projectId = String(project_id || 'PRJ-SYNTH-001').trim();
        const authProjects = authorizedProjectIds(auth.user_id);
        if (!authProjects.includes(projectId)) {
          return { ok: false, code: 'CASE_AUTH_DENIED', message: '未獲此案件授權' };
        }
        const jobId = `gb92-${Date.now()}-${jobs.size + 1}`;
        const folder = `/添心內部/Lv2公務暫存/2026/${projectId}/${jobId}`;
        const payloadHash = sha256(JSON.stringify({ instruction_text, idempotency_key }));
        const idem = evaluateIdempotencySubmit({
          idempotencyKey: idempotency_key,
          priorRecord: idemStore.get(idempotency_key),
          payloadHash,
          actorId: auth.user_id,
        });
        if (!idem.ok) return idem;
        if (idem.mode === 'replay' && idem.item) {
          return { ok: true, job: idem.item, replay: true };
        }
        const createdAt = Date.now();
        const job = {
          job_id: jobId,
          project_id: projectId,
          requester_user_id: auth.user_id,
          instruction_text,
          task_type,
          job_folder_path: folder,
          created_at_ms: createdAt,
          status: 'awaiting_upload',
          result_links: [],
          input_file_ids: [],
          audit: recordAuditEvent(null, {
            at_ms: createdAt,
            actor: auth.user_id,
            action: 'job_created',
            detail: projectId,
          }),
        };
        jobs.set(jobId, job);
        idemStore.set(idempotency_key, {
          payload_hash: payloadHash,
          actor_id: auth.user_id,
          item: job,
          dispatched: false,
        });
        return { ok: true, job, replay: false };
      }),
    attachAuthorizedCompanyLink: async ({ token, job_id, url, metadata, file_id, size_bytes = 1 }) => {
      const policy = assertPhase1AttachmentPolicy({ upload_kind: 'authorized_link' });
      if (!policy.ok) return policy;
      const auth = verifyToken(token);
      if (!auth.ok) return auth;
      const job = jobs.get(job_id);
      const scope = assertJobScopedToUser(job, auth.user_id);
      if (!scope.ok) return scope;
      if (job.revoked_at_ms != null || job.status === 'revoked') {
        return { ok: false, code: 'JOB_REVOKED', message: '工作已撤銷' };
      }
      const metaCheck = evaluateSharedLinkMetadata(metadata);
      if (!metaCheck.ok) return metaCheck;
      const fid = String(file_id || metadata?.id || '').trim();
      const urlCheck = validateControlledDropboxReference({ file_id: fid, url });
      if (!urlCheck.ok) return urlCheck;
      const readers = [auth.user_id];
      files.set(fid, {
        file_id: fid,
        job_id,
        project_id: job.project_id,
        size_bytes: Number(size_bytes) || 1,
        job_folder_path: job.job_folder_path,
        file_parent_path: `${job.job_folder_path}/in`,
        allowed_readers: readers,
        source: 'authorized_link',
      });
      job.input_file_ids = [...(job.input_file_ids || []), fid];
      job.status = 'awaiting_upload';
      job.audit = recordAuditEvent(job.audit, {
        actor: auth.user_id,
        action: 'input_link_attached',
        detail: fid,
      });
      jobs.set(job_id, job);
      return { ok: true, file_id: fid };
    },
    registerDropboxFile: ({ token, job_id, file_id, size_bytes, allowed_readers, sim_server_side }) => {
      if (!sim_server_side) {
        const policy = assertPhase1AttachmentPolicy({ upload_kind: 'direct_bytes' });
        if (!policy.ok) return policy;
      }
      const auth = verifyToken(token);
      if (!auth.ok) return auth;
      const job = jobs.get(job_id);
      if (!job || job.requester_user_id !== auth.user_id) {
        return { ok: false, code: 'SCOPE_DENIED' };
      }
      const readers = Array.isArray(allowed_readers) && allowed_readers.length
        ? allowed_readers
        : [auth.user_id];
      files.set(file_id, {
        file_id,
        job_id,
        project_id: job.project_id,
        size_bytes,
        job_folder_path: job.job_folder_path,
        file_parent_path: `${job.job_folder_path}/in`,
        allowed_readers: readers,
      });
      return { ok: true };
    },
    requestDispatch: ({ token, job_id, idempotency_key, file_id, expected_size_bytes }) =>
      withLock(async () => {
        const auth = verifyToken(token);
        if (!auth.ok) return auth;
        const job = jobs.get(job_id);
        const scope = assertJobScopedToUser(job, auth.user_id);
        if (!scope.ok) return scope;
        if (job.revoked_at_ms != null || job.status === 'revoked') {
          return { ok: false, code: 'JOB_REVOKED', message: '工作已撤銷' };
        }
        const file = files.get(file_id);
        if (!file) return { ok: false, code: 'FILE_NOT_FOUND' };
        const dotAccess = assertDotFileAccess({
          employeeUserId: auth.user_id,
          fileRecord: file,
          elevated: false,
        });
        if (!dotAccess.ok) return dotAccess;
        const gate = validateUploadVerificationGate({
          job_id,
          file_id,
          project_id: job.project_id,
          authorized_project_ids: authorizedProjectIds(auth.user_id),
          expected_size_bytes,
          verified_size_bytes: file.size_bytes,
          upload_status: 'complete',
          owner_user_id: auth.user_id,
          uploader_user_id: auth.user_id,
          job_folder_path: file.job_folder_path,
          file_parent_path: file.file_parent_path,
          permission_verified: true,
          staging_acl_isolated: true,
          folder_members: ['company_service'],
        });
        if (!gate.ok) return { ok: false, gate, dispatched: false };
        const built = buildBridgeJobSubmitPayload({
          job_id,
          idempotency_key,
          task_type: job.task_type,
          instruction_text: job.instruction_text,
          controlled_links: [{ kind: 'dropbox', file_id }],
        });
        if (!built.ok) return built;
        const idemKey = `dispatch:${idempotency_key}`;
        const payloadHash = sha256(JSON.stringify(built.payload));
        const idem = evaluateIdempotencySubmit({
          idempotencyKey: idemKey,
          priorRecord: idemStore.get(idemKey),
          payloadHash,
          actorId: auth.user_id,
        });
        if (!idem.ok) return idem;
        if (idem.mode === 'replay') {
          return { ok: true, replay: true, dispatched: false, bridge_payload: built.payload };
        }
        dispatchCount += 1;
        idemStore.set(idemKey, { payload_hash: payloadHash, actor_id: auth.user_id, item: { job_id } });
        const startedAt = Date.now();
        job.status = 'processing';
        job.processing_started_at_ms = startedAt;
        job.audit = recordAuditEvent(job.audit, {
          at_ms: startedAt,
          actor: auth.user_id,
          action: 'dispatch_started',
          detail: idempotency_key,
        });
        jobs.set(job_id, job);
        return { ok: true, replay: false, dispatched: true, bridge_payload: built.payload };
      }),
    revokeJob: ({ token, job_id }) => {
      const auth = verifyToken(token);
      if (!auth.ok) return auth;
      const job = jobs.get(job_id);
      const rev = evaluateJobRevocation({
        job,
        actor_user_id: auth.user_id,
      });
      if (!rev.ok) return rev;
      if (rev.mode === 'revoked') jobs.set(job_id, rev.job);
      return rev;
    },
    applyProcessingTimeout: ({ job_id, now_ms }) => {
      const job = jobs.get(job_id);
      if (!job) return { ok: false, code: 'NOT_FOUND' };
      const to = evaluateJobProcessingTimeout({
        status: job.status,
        processing_started_at_ms: job.processing_started_at_ms,
        now_ms,
      });
      if (!to.ok) return to;
      if (to.timed_out) {
        job.status = 'timed_out';
        job.audit = recordAuditEvent(job.audit, {
          at_ms: Number(now_ms ?? Date.now()),
          actor: 'system',
          action: 'processing_timed_out',
        });
        jobs.set(job_id, job);
      }
      return { ok: true, job: enrichJobWithRetentionView(job, now_ms) };
    },
    getJobView: (viewerUserId, jobId, now_ms) => {
      const job = jobs.get(jobId);
      const scope = assertJobScopedToUser(job, viewerUserId);
      if (!scope.ok) return scope;
      let view = enrichJobWithRetentionView(job, now_ms);
      if (view.status === 'processing') {
        const to = evaluateJobProcessingTimeout({
          status: view.status,
          processing_started_at_ms: view.processing_started_at_ms,
          now_ms,
        });
        if (to.timed_out) {
          view = { ...view, status: 'timed_out' };
        }
      }
      return { ok: true, job: view };
    },
    completeJob: ({ token, job_id, result_file_id, employee_user_id_for_acl }) => {
      const auth = verifyToken(token);
      if (!auth.ok) return auth;
      const job = jobs.get(job_id);
      const scope = assertJobScopedToUser(job, auth.user_id);
      if (!scope.ok) return scope;
      const file = files.get(result_file_id);
      const dotAccess = assertDotFileAccess({
        employeeUserId: employee_user_id_for_acl || job.requester_user_id,
        fileRecord: file,
        elevated: false,
      });
      if (!dotAccess.ok) return dotAccess;
      job.status = 'done';
      job.result_links = [{ file_id: result_file_id }];
      jobs.set(job_id, job);
      return { ok: true, job };
    },
    dotReadFile: ({ employee_user_id, file_id, elevated }) =>
      assertDotFileAccess({
        employeeUserId: employee_user_id,
        fileRecord: files.get(file_id),
        elevated,
      }),
  };
}