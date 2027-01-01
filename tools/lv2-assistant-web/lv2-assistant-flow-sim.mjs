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
  isLv2UnspecifiedProjectId,
} from './lv2-assistant-contract.mjs';
import {
  resolveLv2JobCase,
  composeFollowUpInstruction,
  applyDraftOnlyInstruction,
  resolveShortcutTaskType,
} from './lv2-assistant-chat-logic.mjs';
import { resolveApprovedInputFileId } from './lv2-assistant-attach-state.mjs';
import { attachManifestHasIdentity, buildAttachManifest } from './lv2-assistant-attach-manifest.mjs';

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

function attachIdentityHash(input = {}) {
  return sha256(JSON.stringify(buildAttachManifest(input)));
}

function submitAttachKey(idemKey) {
  return `${String(idemKey || '').trim()}:submit-attach`;
}

function serializeFlowState(jobs, files, idemStore, caseAuthByEmployee, dispatchCount) {
  return {
    jobs: [...jobs.values()],
    files: [...files.values()],
    idem: [...idemStore.entries()],
    caseAuth: [...caseAuthByEmployee.entries()].map(([uid, set]) => [uid, [...set]]),
    dispatchCount,
  };
}

function hydrateFlowState(state, jobs, files, idemStore, caseAuthByEmployee) {
  jobs.clear();
  files.clear();
  idemStore.clear();
  caseAuthByEmployee.clear();
  for (const j of state?.jobs || []) {
    if (j?.job_id) jobs.set(j.job_id, j);
  }
  for (const f of state?.files || []) {
    if (f?.file_id) files.set(f.file_id, f);
  }
  for (const [k, v] of state?.idem || []) {
    idemStore.set(k, v);
  }
  for (const [uid, list] of state?.caseAuth || []) {
    caseAuthByEmployee.set(uid, new Set(list));
  }
  return Number(state?.dispatchCount) || 0;
}

export function createInMemoryLv2Flow(options = {}) {
  /** @type {Map<string, object>} */
  const jobs = new Map();
  /** @type {Map<string, object>} */
  const idemStore = new Map();
  /** @type {Map<string, object>} */
  const files = new Map();
  /** @type {Map<string, Set<string>>} employee_user_id -> project_id set */
  const caseAuthByEmployee = new Map();
  /** @type {Map<string, object[]>} */
  const caseMetaByEmployee = new Map();
  let dispatchCount = hydrateFlowState(options.initialState, jobs, files, idemStore, caseAuthByEmployee);
  let lock = Promise.resolve();
  const harness = {
    autoCompleteOnDispatch: !!options.autoCompleteOnDispatch,
    completeDelayMs: Number(options.completeDelayMs) || 120,
    buildSyntheticResultFileId:
      typeof options.buildSyntheticResultFileId === 'function'
        ? options.buildSyntheticResultFileId
        : (jobId) => `id:GB92-SYNTH-OUT-${jobId}`,
    onStateChange: typeof options.onStateChange === 'function' ? options.onStateChange : null,
  };

  function notifyStateChange() {
    if (harness.onStateChange) {
      harness.onStateChange(exportState());
    }
  }
  function exportState() {
    return serializeFlowState(jobs, files, idemStore, caseAuthByEmployee, dispatchCount);
  }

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

  function authorizedCases(userId) {
    const meta = caseMetaByEmployee.get(userId);
    if (Array.isArray(meta) && meta.length) return meta;
    return authorizedProjectIds(userId).map((project_id) => ({ project_id, project_name: project_id }));
  }

  function enrichJobClientRefs(job, now_ms) {
    if (!job) return job;
    const view = enrichJobWithRetentionView(job, now_ms ?? Date.now());
    const approved = resolveApprovedInputFileId(view);
    if (approved) view.approved_input_file_id = approved;
    view.input_files = (Array.isArray(view.input_file_ids) ? view.input_file_ids : []).map((fid) => {
      const rec = files.get(fid) || {};
      return {
        file_id: fid,
        job_id: view.job_id,
        source: rec.source || '',
        filename: rec.filename || '',
        size_bytes: Number(rec.size_bytes || 0) || 0,
        content_sha256: rec.content_sha256 || '',
        content_hash: rec.content_hash || '',
        write_verified: rec.write_verified !== false,
        status: rec.write_verified === false ? 'pending' : 'registered',
        uploader_user_id: rec.uploader_user_id || view.requester_user_id || '',
      };
    });
    view.input_file_records = view.input_files;
    const inFile = approved ? files.get(approved) : null;
    const inPath = inFile?.dropbox_path_display || inFile?.file_parent_path;
    if (inPath && String(inPath).includes('/Lv2公務暫存/')) {
      view.input_dropbox_path = inPath.startsWith('/') ? inPath : `/${inPath}`;
    }
    const folder = String(view.job_folder_path || '').trim();
    if (folder) view.output_dropbox_path = `${folder}/out`;
    const resultIds = Array.isArray(view.result_file_ids) ? view.result_file_ids : [];
    const resultFromLinks = Array.isArray(view.result_links) ? view.result_links : [];
    if (!resultFromLinks.length && resultIds.length) {
      view.result_links = resultIds.map((fid) => ({
        file_id: fid,
        dropbox_path: view.output_dropbox_path,
      }));
    } else if (resultFromLinks.length && view.output_dropbox_path) {
      view.result_links = resultFromLinks.map((link) => ({
        ...link,
        dropbox_path: link.dropbox_path || view.output_dropbox_path,
      }));
    }
    return view;
  }

  const api = {
    seedCaseAuth: (userId, projectIds, cases) => {
      const ids = Array.isArray(projectIds) ? projectIds : [];
      caseAuthByEmployee.set(userId, new Set(ids));
      const meta = Array.isArray(cases) && cases.length
        ? cases
        : ids.map((project_id) => ({ project_id, project_name: project_id }));
      caseMetaByEmployee.set(userId, meta);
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
    createJob: ({
      token,
      idempotency_key,
      instruction_text,
      task_type,
      project_id,
      shortcut_id,
      parent_job_id,
      url,
      urls,
      files,
      file_id,
      file_ids,
    }) =>
      withLock(async () => {
        const auth = verifyToken(token);
        if (!auth.ok) return auth;
        if (auth.permission < 2) return { ok: false, code: 'PERMISSION_TOO_LOW' };
        const userText = String(instruction_text || '').trim();
        const userCheck = scanInstructionForForbiddenRequests(userText);
        if (!userCheck.ok) return userCheck;
        let parent = null;
        if (parent_job_id) {
          parent = jobs.get(String(parent_job_id).trim());
          const scope = assertJobScopedToUser(parent, auth.user_id);
          if (!scope.ok) return scope;
          const parentStatus = String(parent.status || '').toLowerCase();
          if (!['done', 'failed', 'timed_out'].includes(parentStatus)) {
            return { ok: false, code: 'PARENT_NOT_READY', message: '上一則還沒完成，暫時不能追問' };
          }
        }
        const shortcut = resolveShortcutTaskType(shortcut_id);
        const resolvedType = String(task_type || shortcut.task_type || 'format_cleanup').trim();
        let composed = parent
          ? composeFollowUpInstruction({ parent, follow_up_text: userText })
          : userText;
        composed = applyDraftOnlyInstruction(composed, shortcut_id);
        const textCheck = scanInstructionForForbiddenRequests(composed);
        if (!textCheck.ok) return textCheck;
        const resolvedCase = resolveLv2JobCase({
          selected_project_id: project_id || (!isLv2UnspecifiedProjectId(parent?.project_id) ? parent.project_id : ''),
          instruction_text: userText,
          authorized_cases: authorizedCases(auth.user_id),
        });
        if (!resolvedCase.ok) return resolvedCase;
        if (!resolvedCase.case_unspecified && !authorizedProjectIds(auth.user_id).includes(resolvedCase.project_id)) {
          return { ok: false, code: 'CASE_AUTH_DENIED', message: '未獲此案件授權' };
        }
        if (resolvedCase.case_unspecified && !composed.includes('未指定案件')) {
          composed = `${composed}\n（未指定案件：內部工作）`;
        }
        const afterMark = scanInstructionForForbiddenRequests(composed);
        if (!afterMark.ok) return afterMark;
        const projectId = resolvedCase.project_id;
        const jobId = `gb92-${Date.now()}-${jobs.size + 1}`;
        const folder = `/添心內部/Lv2公務暫存/2026/${projectId}/${jobId}`;
        const payloadHash = sha256(JSON.stringify({
          instruction_text: composed,
          idempotency_key,
          parent_job_id: parent_job_id || '',
        }));
        const idem = evaluateIdempotencySubmit({
          idempotencyKey: idempotency_key,
          priorRecord: idemStore.get(idempotency_key),
          payloadHash,
          actorId: auth.user_id,
        });
        if (!idem.ok) return idem;
        const attachInput = { url, urls, files, file_id, file_ids };
        const attachKey = submitAttachKey(idempotency_key);
        if (attachManifestHasIdentity(buildAttachManifest(attachInput)) || idemStore.get(attachKey)) {
          const attachHash = attachIdentityHash(attachInput);
          const attachIdem = evaluateIdempotencySubmit({
            idempotencyKey: attachKey,
            priorRecord: idemStore.get(attachKey),
            payloadHash: attachHash,
            actorId: auth.user_id,
          });
          if (!attachIdem.ok) return attachIdem;
          if (attachIdem.mode === 'create') {
            idemStore.set(attachKey, {
              payload_hash: attachHash,
              actor_id: auth.user_id,
              item: { job_id: '' },
            });
          }
        }
        if (idem.mode === 'replay' && idem.item) {
          const live = jobs.get(idem.item.job_id) || idem.item;
          return { ok: true, job: live, replay: true };
        }
        const createdAt = Date.now();
        const job = {
          job_id: jobId,
          project_id: projectId,
          project_name: resolvedCase.project_name,
          case_unspecified: !!resolvedCase.case_unspecified,
          requester_user_id: auth.user_id,
          instruction_text: composed,
          user_instruction_text: userText,
          task_type: resolvedType,
          shortcut_id: shortcut.shortcut_id || undefined,
          parent_job_id: parent ? parent.job_id : undefined,
          thread_id: parent ? (parent.thread_id || parent.job_id) : jobId,
          job_folder_path: folder,
          created_at_ms: createdAt,
          idempotency_key,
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
        notifyStateChange();
        idemStore.set(idempotency_key, {
          payload_hash: payloadHash,
          actor_id: auth.user_id,
          item: job,
          dispatched: false,
        });
        const storedAttach = idemStore.get(attachKey);
        if (storedAttach) {
          storedAttach.item = { job_id: jobId };
          idemStore.set(attachKey, storedAttach);
        }
        return { ok: true, job, replay: false };
      }),
    attachAuthorizedCompanyLink: async ({ token, job_id, url, metadata, file_id, size_bytes = 1, filename, content_hash }) => {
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
      if (['processing', 'done', 'failed', 'timed_out'].includes(String(job.status || '').toLowerCase())) {
        return { ok: false, code: 'JOB_BUSY', message: '這則已經送出，不能再改附檔' };
      }
      const metaCheck = evaluateSharedLinkMetadata(metadata);
      if (!metaCheck.ok) return metaCheck;
      const fid = String(file_id || metadata?.id || '').trim();
      const urlCheck = validateControlledDropboxReference({ file_id: fid, url });
      if (!urlCheck.ok) return urlCheck;
      const readers = [auth.user_id];
      const storedName = String(filename || metadata?.filename || metadata?.name || 'doc.pdf').trim() || 'doc.pdf';
      files.set(fid, {
        file_id: fid,
        job_id,
        project_id: job.project_id,
        size_bytes: Number(size_bytes) || 1,
        job_folder_path: job.job_folder_path,
        file_parent_path: `${job.job_folder_path}/in`,
        dropbox_path_display: `${job.job_folder_path}/in/${storedName}`,
        filename: storedName,
        content_hash: String(content_hash || metadata?.content_hash || '').trim().toLowerCase(),
        content_sha256: '',
        write_verified: true,
        uploader_user_id: auth.user_id,
        allowed_readers: readers,
        source: 'authorized_link',
      });
      job.input_file_ids = [...(job.input_file_ids || [])];
      if (!job.input_file_ids.includes(fid) && job.input_file_ids.length >= 5) {
        return { ok: false, code: 'TOO_MANY_ATTACHMENTS', message: '一次最多附 5 個檔案或連結' };
      }
      if (!job.input_file_ids.includes(fid)) job.input_file_ids.push(fid);
      job.status = 'awaiting_upload';
      job.last_input_url = url;
      job.updated_at_ms = Date.now();
      job.audit = recordAuditEvent(job.audit, {
        actor: auth.user_id,
        action: 'input_link_attached',
        detail: fid,
      });
      jobs.set(job_id, job);
      notifyStateChange();
      return { ok: true, file_id: fid, job: enrichJobClientRefs(job) };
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
        source: sim_server_side ? 'company_staging' : 'authorized_link',
      });
      return { ok: true };
    },
    requestDispatch: ({ token, job_id, idempotency_key, file_id, file_ids, expected_size_bytes, url, urls, files: attachFiles }) =>
      withLock(async () => {
        const auth = verifyToken(token);
        if (!auth.ok) return auth;
        const job = jobs.get(job_id);
        const scope = assertJobScopedToUser(job, auth.user_id);
        if (!scope.ok) return scope;
        if (job.revoked_at_ms != null || job.status === 'revoked') {
          return { ok: false, code: 'JOB_REVOKED', message: '工作已撤銷' };
        }
        const submitKey = String(job.idempotency_key || '').trim();
        if (submitKey) {
          const attachKey = submitAttachKey(submitKey);
          const priorAttach = idemStore.get(attachKey);
          const dispatchAttach = { url, urls, files: attachFiles, file_id, file_ids };
          if (priorAttach && attachManifestHasIdentity(buildAttachManifest(dispatchAttach))) {
            if (priorAttach.payload_hash !== attachIdentityHash(dispatchAttach)) {
              return { ok: false, code: 'IDEMPOTENCY_CONFLICT', message: '這次內容和剛才不同，請重新送出' };
            }
          } else if (priorAttach && !attachManifestHasIdentity(buildAttachManifest(dispatchAttach))) {
            return { ok: false, code: 'IDEMPOTENCY_CONFLICT', message: '這次內容和剛才不同，請重新送出' };
          }
        }
        const links = [];
        const fileIds = [];
        for (const stored of job.input_file_ids || []) {
          const id = String(stored || '').trim();
          if (id && !fileIds.includes(id)) fileIds.push(id);
        }
        if (!fileIds.length && file_id) fileIds.push(String(file_id).trim());
        else if (file_id && !fileIds.includes(String(file_id).trim())) fileIds.push(String(file_id).trim());
        for (const currentFileId of fileIds) {
          const file = files.get(currentFileId);
          if (!file) return { ok: false, code: 'FILE_NOT_FOUND' };
          const dotAccess = assertDotFileAccess({
            employeeUserId: auth.user_id,
            fileRecord: file,
            elevated: false,
          });
          if (!dotAccess.ok) return dotAccess;
          const gate = validateUploadVerificationGate({
            job_id,
            file_id: currentFileId,
            project_id: job.project_id,
            authorized_project_ids: authorizedProjectIds(auth.user_id),
            allow_unspecified: isLv2UnspecifiedProjectId(job.project_id),
            expected_size_bytes: expected_size_bytes || file.size_bytes,
            verified_size_bytes: file.size_bytes,
            upload_status: 'complete',
            owner_user_id: auth.user_id,
            uploader_user_id: auth.user_id,
            job_folder_path: file.job_folder_path,
            file_parent_path: file.file_parent_path,
            permission_verified: true,
            staging_acl_isolated: true,
            folder_members: ['tanxintainan002@gmail.com'],
          });
          if (!gate.ok) return { ok: false, gate, dispatched: false };
          links.push({ kind: 'dropbox', file_id: currentFileId });
        }
        const built = buildBridgeJobSubmitPayload({
          job_id,
          idempotency_key,
          task_type: job.task_type,
          instruction_text: job.instruction_text,
          project_id: job.project_id,
          project_name: job.project_name || job.project_id,
          requester_name: auth.display_name || '',
          requester_user_id: auth.user_id,
          case_auth_verified: true,
          case_authority_source: 'lv2_permission_ge_2_active_cases',
          case_unspecified: !!job.case_unspecified || isLv2UnspecifiedProjectId(job.project_id),
          parent_job_id: job.parent_job_id,
          controlled_links: links,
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
        notifyStateChange();
        if (harness.autoCompleteOnDispatch) {
          const resultFileId = harness.buildSyntheticResultFileId(job_id);
          const completeDelay = harness.completeDelayMs;
          setTimeout(() => {
            files.set(resultFileId, {
              file_id: resultFileId,
              job_id,
              project_id: job.project_id,
              size_bytes: 64,
              job_folder_path: job.job_folder_path,
              file_parent_path: `${job.job_folder_path}/out`,
              allowed_readers: [auth.user_id],
            });
            job.status = 'done';
            job.updated_at_ms = Date.now();
            job.worker_summary_text = job.worker_summary_text || '（合成成果摘要）已完成模擬處理。';
            const outFolder = `${job.job_folder_path}/out`;
            job.result_file_ids = [resultFileId];
            job.output_dropbox_path = outFolder;
            job.result_links = [
              {
                file_id: resultFileId,
                dropbox_path: outFolder,
                preview_url: `/tools/lv2-assistant-web/harness/synth-dropbox-preview.html?job_id=${encodeURIComponent(job_id)}&kind=result`,
              },
            ];
            jobs.set(job_id, job);
            notifyStateChange();
          }, completeDelay);
        }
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
      if (rev.mode === 'revoked') {
        jobs.set(job_id, rev.job);
        notifyStateChange();
      }
      return rev;
    },
    listJobs(viewerUserId, now_ms) {
      const next = [];
      for (const job of jobs.values()) {
        const viewRes = this.getJobView(viewerUserId, job.job_id, now_ms);
        if (viewRes.ok) next.push(viewRes.job);
      }
      next.sort((a, b) => Number(b.created_at_ms || 0) - Number(a.created_at_ms || 0));
      return { ok: true, jobs: next };
    },
    exportState,
    hydrateState: (state) => {
      dispatchCount = hydrateFlowState(state, jobs, files, idemStore, caseAuthByEmployee);
      notifyStateChange();
      return { ok: true };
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
    /** harness／測試：直接改狀態（非正式 API） */
    simPatchJobStatus: ({ job_id, status, error_message, last_input_url }) => {
      const job = jobs.get(job_id);
      if (!job) return { ok: false, code: 'NOT_FOUND' };
      if (status) job.status = String(status);
      if (error_message != null) job.error_message = String(error_message);
      if (last_input_url != null) job.last_input_url = String(last_input_url);
      job.updated_at_ms = Date.now();
      jobs.set(job_id, job);
      notifyStateChange();
      return { ok: true, job };
    },
    getJobView: (viewerUserId, jobId, now_ms) => {
      const job = jobs.get(jobId);
      const scope = assertJobScopedToUser(job, viewerUserId);
      if (!scope.ok) return scope;
      let view = enrichJobClientRefs(job, now_ms);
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
      job.updated_at_ms = Date.now();
      job.result_links = [{ file_id: result_file_id }];
      jobs.set(job_id, job);
      notifyStateChange();
      return { ok: true, job };
    },
    dotReadFile: ({ employee_user_id, file_id, elevated }) =>
      assertDotFileAccess({
        employeeUserId: employee_user_id,
        fileRecord: files.get(file_id),
        elevated,
      }),
  };
  api.uploadCompanyFile = async (input) => {
    const jobId = String(input.job_id || '').trim();
    const liveBefore = jobs.get(jobId);
    const contentSha = String(input.content_sha256 || '').trim()
      || sha256(String(input.content_base64 || ''));
    if (liveBefore && ['processing', 'done', 'failed', 'timed_out', 'revoked'].includes(String(liveBefore.status || '').toLowerCase())) {
      return { ok: false, code: 'JOB_BUSY', message: '這則已經送出，不能再改附檔' };
    }
    if (liveBefore) {
      for (const existingId of liveBefore.input_file_ids || []) {
        const rec = files.get(existingId);
        const sameContent = rec && rec.source === 'company_staging' && (
          (contentSha && rec.content_sha256 === contentSha)
          || (!contentSha && rec.filename === String(input.filename || input.name || '')
            && Number(rec.size_bytes || 0) === Number(input.size_bytes || input.size || 0))
        );
        if (sameContent) {
          const viewed = api.getJobView(input.token?.user_id, jobId);
          return { ok: true, reused: true, file_id: existingId, job: viewed.ok ? viewed.job : liveBefore };
        }
      }
      if ((liveBefore.input_file_ids || []).length >= 5) {
        return { ok: false, code: 'TOO_MANY_ATTACHMENTS', message: '一次最多附 5 個檔案或連結' };
      }
    }
    const fid = String(input.file_id || `id:SIM-UP-${jobId}-${Date.now()}`);
    const uploaded = api.registerDropboxFile({
      token: input.token,
      job_id: jobId,
      file_id: fid,
      size_bytes: Number(input.size_bytes || input.size || 64) || 64,
      sim_server_side: true,
    });
    if (!uploaded.ok) return uploaded;
    const live = jobs.get(jobId);
    const rec = files.get(fid);
    if (rec) {
      rec.source = 'company_staging';
      rec.filename = String(input.filename || input.name || '');
      rec.content_sha256 = contentSha;
      rec.content_hash = String(input.content_hash || '').trim().toLowerCase();
      rec.size_bytes = Number(input.size_bytes || input.size || rec.size_bytes || 64) || 64;
      rec.write_verified = true;
      rec.uploader_user_id = liveBefore?.requester_user_id || '';
      files.set(fid, rec);
    }
    if (live) {
      live.input_file_ids = [...(live.input_file_ids || [])];
      if (!live.input_file_ids.includes(fid)) live.input_file_ids.push(fid);
      live.status = 'awaiting_upload';
      live.updated_at_ms = Date.now();
      jobs.set(jobId, live);
      notifyStateChange();
    }
    const viewed = api.getJobView(input.token?.user_id, jobId);
    return { ok: true, file_id: fid, job: viewed.ok ? viewed.job : live };
  };
  api.submitChat = async (input) => {
    const created = await api.createJob(input);
    if (!created.ok) return created;
    const jobId = created.job.job_id;
    const auth = created.job?.requester_user_id || input.token?.user_id;
    const attachKey = submitAttachKey(input.idempotency_key);
    const urls = [];
    const addUrl = (value) => {
      const url = String(value || '').trim();
      if (url && !urls.includes(url)) urls.push(url);
    };
    addUrl(input.url);
    for (const extra of Array.isArray(input.urls) ? input.urls : []) addUrl(extra);
    const attachHash = attachIdentityHash(input);
    if (attachManifestHasIdentity(buildAttachManifest(input)) || idemStore.get(attachKey)) {
      const attachIdem = evaluateIdempotencySubmit({
        idempotencyKey: attachKey,
        priorRecord: idemStore.get(attachKey),
        payloadHash: attachHash,
        actorId: auth,
      });
      if (!attachIdem.ok) {
        const viewed = api.getJobView(input.token?.user_id, jobId);
        return { ...attachIdem, job: viewed.ok ? viewed.job : created.job };
      }
      if (attachIdem.mode === 'create') {
        idemStore.set(attachKey, {
          payload_hash: attachHash,
          actor_id: auth,
          item: { job_id: jobId },
        });
      }
    }
    const current = jobs.get(jobId) || created.job;
    const alreadySent = ['processing', 'done', 'failed', 'timed_out', 'revoked'].includes(
      String(current.status || '').toLowerCase(),
    );
    let fileId = '';
    if (!alreadySent && Array.isArray(input.files)) {
      for (let i = 0; i < input.files.length; i++) {
        const file = input.files[i] || {};
        const fid = String(file.file_id || `id:SIM-UP-${jobId}-${i + 1}`);
        const liveNow = jobs.get(jobId) || current;
        if ((liveNow.input_file_ids || []).includes(fid)) {
          fileId = fid;
          continue;
        }
        const uploaded = api.registerDropboxFile({
          token: input.token,
          job_id: jobId,
          file_id: fid,
          size_bytes: Number(file.size_bytes || file.size || 64) || 64,
          sim_server_side: true,
        });
        if (!uploaded.ok) {
          const viewed = api.getJobView(input.token?.user_id, jobId);
          return { ...uploaded, job: viewed.ok ? viewed.job : current };
        }
        const rec = files.get(fid);
        if (rec) {
          rec.source = 'company_staging';
          rec.filename = String(file.filename || file.name || '');
          rec.content_sha256 = String(file.content_sha256 || '').trim()
            || sha256(String(file.content_base64 || file.base64 || ''));
          rec.content_hash = String(file.content_hash || '').trim().toLowerCase();
          files.set(fid, rec);
        }
        const live = jobs.get(jobId);
        live.input_file_ids = [...(live.input_file_ids || [])];
        if (!live.input_file_ids.includes(fid)) live.input_file_ids.push(fid);
        jobs.set(jobId, live);
        fileId = fid;
      }
    }
    if (!alreadySent) {
      for (let i = 0; i < urls.length; i++) {
        const attached = await api.attachAuthorizedCompanyLink({
          token: input.token,
          job_id: jobId,
          url: urls[i],
          metadata: input.metadata,
          file_id: i === 0 ? input.file_id : (input.file_ids && input.file_ids[i]) || `${input.file_id || 'id:SIM'}-${i + 1}`,
          size_bytes: input.size_bytes,
        });
        if (!attached.ok) {
          const viewed = api.getJobView(input.token?.user_id, jobId);
          return { ...attached, job: viewed.ok ? viewed.job : current };
        }
        fileId = attached.file_id || fileId;
      }
    }
    const dispatched = await api.requestDispatch({
      token: input.token,
      job_id: jobId,
      idempotency_key: `${input.idempotency_key}:dispatch`,
      file_id: input.file_id || (attachManifestHasIdentity(buildAttachManifest(input)) ? undefined : (fileId || undefined)),
      expected_size_bytes: input.size_bytes,
      url: input.url,
      urls: input.urls,
      files: input.files,
      file_ids: input.file_ids,
    });
    const viewed = api.getJobView(input.token?.user_id, jobId);
    if (!dispatched.ok) {
      return { ...dispatched, job: viewed.ok ? viewed.job : current };
    }
    if (alreadySent && viewed.ok) {
      return {
        ok: true,
        replay: true,
        dispatched: false,
        job: viewed.job,
        bridge_payload: dispatched.bridge_payload,
      };
    }
    return {
      ...dispatched,
      job: viewed.ok ? viewed.job : created.job,
    };
  };
  return api;
}