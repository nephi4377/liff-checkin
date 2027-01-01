/**
 * GB-92 頁面控制器用 GAS 後端適配（與 in-memory flow 相同呼叫面）
 */
import { enrichJobWithRetentionView } from './lv2-assistant-contract.mjs';
import { attachManifestPayload, hashesMatch } from './lv2-assistant-attach-manifest.mjs';
import { looksLikeSha256Hex } from './lv2-assistant-file-hash.mjs';
import {
  FILE_TOO_LARGE_MESSAGE,
  UPLOAD_PREPARE_FAILED_MESSAGE,
  assertIssuedUploadUrl,
  assertPrepareHasNoSecrets,
  dropboxContentHashFile,
  filesNeedDirectUpload,
  isFileOverUploadLimit,
  localFileBlob,
  resolveIssuedUploadUrl,
  sha256FileHex,
  uploadFileToIssuedLink,
} from './lv2-assistant-direct-upload.mjs';
import { isSettledSubmitJob } from './lv2-assistant-submit-session.mjs';

function registeredInputFiles(job) {
  const rows = [];
  const seen = new Set();
  const push = (row) => {
    if (!row || typeof row !== 'object') return;
    const fileId = String(row.file_id || row.id || '').trim();
    const key = fileId || JSON.stringify(row);
    if (seen.has(key)) return;
    seen.add(key);
    rows.push(row);
  };
  if (Array.isArray(job?.input_files)) job.input_files.forEach(push);
  if (Array.isArray(job?.input_file_records)) job.input_file_records.forEach(push);
  return rows;
}

function registeredFileIdSet(job) {
  return new Set(
    (Array.isArray(job?.input_file_ids) ? job.input_file_ids : [])
      .map((id) => String(id || '').trim())
      .filter(Boolean),
  );
}

function recordLooksRegistered(rec) {
  if (!rec || typeof rec !== 'object') return false;
  if (rec.write_verified === false) return false;
  const status = String(rec.status || rec.state || '').trim().toLowerCase();
  if (status && ['pending', 'failed', 'rejected', 'unverified', 'missing'].includes(status)) {
    return false;
  }
  return true;
}

export function findRegisteredLocalFile(job, local = {}, usedIds = new Set()) {
  const jobId = String(job?.job_id || local.job_id || '').trim();
  const dropboxHash = String(local.content_hash || '').trim().toLowerCase();
  const digest = String(local.content_sha256 || '').trim().toLowerCase();
  const hasDropboxHash = looksLikeSha256Hex(dropboxHash);
  const hasDigest = looksLikeSha256Hex(digest);
  if (!jobId || (!hasDropboxHash && !hasDigest)) return null;
  const registeredIds = registeredFileIdSet(job);
  const size = Number(local.size_bytes || local.size || 0) || 0;
  const filename = String(local.filename || local.name || '').trim();
  const requester = String(job?.requester_user_id || local.requester_user_id || '').trim();
  for (const rec of registeredInputFiles(job)) {
    const fileId = String(rec.file_id || rec.id || '').trim();
    if (!fileId || usedIds.has(fileId) || !registeredIds.has(fileId)) continue;
    if (String(rec.job_id || jobId).trim() !== jobId) continue;
    if (String(rec.source || '').trim() !== 'company_staging') continue;
    if (!recordLooksRegistered(rec)) continue;
    const recHash = String(rec.content_hash || rec.dropbox_content_hash || '').trim().toLowerCase();
    const recSha = String(rec.content_sha256 || rec.sha256 || '').trim().toLowerCase();
    if (hasDropboxHash) {
      if (!hashesMatch(recHash, dropboxHash)) continue;
    } else if (!hashesMatch(recSha, digest)) {
      continue;
    }
    if (hasDigest && recSha && !hashesMatch(recSha, digest)) continue;
    const recSize = Number(rec.size_bytes || rec.size || 0) || 0;
    if (size && recSize && recSize !== size) continue;
    const recName = String(rec.filename || rec.name || '').trim();
    if (filename && recName && recName !== filename) continue;
    const uploader = String(rec.uploader_user_id || rec.requester_user_id || '').trim();
    if (requester && uploader && uploader !== requester) continue;
    return rec;
  }
  return null;
}

async function fileDigests(file = {}) {
  const blob = localFileBlob(file);
  const content_sha256 = String(file.content_sha256 || '').trim().toLowerCase()
    || (blob ? await sha256FileHex(blob) : '');
  const content_hash = String(file.content_hash || '').trim().toLowerCase()
    || (blob ? await dropboxContentHashFile(blob) : '');
  return { blob, content_sha256, content_hash };
}

function fail(res) {
  return {
    ok: false,
    code: res?.code || 'API_ERROR',
    message: res?.message || '請求失敗',
  };
}

const HASH_MISMATCH_REGISTER_MESSAGE = '檔案內容與送出前不一致，不能登錄';

function prepareLooksRecoveredWithoutUrl(res = {}) {
  if (res.recovered === true || res.already_present === true) return true;
  const fileId = String(res.file_id || '').trim();
  return !!fileId && !resolveIssuedUploadUrl(res);
}

function originalPrepareHash(input = {}, res = {}) {
  return String(
    input.content_hash
    || res.original_content_hash
    || res.ticket_content_hash
    || '',
  ).trim().toLowerCase();
}

async function resolveRecoveredJob(callAction, res, jobId) {
  if (res?.job && String(res.job.job_id || '').trim()) return res.job;
  const viewed = await callAction('lv2_assistant_job_get', { job_id: jobId });
  if (viewed.success === false) return null;
  return viewed.job || null;
}

async function verifyPrepareRecoveredSuccess(callAction, res, input = {}) {
  const jobId = String(input.job_id || res?.job?.job_id || '').trim();
  const originalHash = originalPrepareHash(input, res);
  const originalSha = String(input.content_sha256 || '').trim().toLowerCase();
  if (!jobId) {
    return { ok: false, code: 'UPLOAD_PREPARE_FAILED', message: UPLOAD_PREPARE_FAILED_MESSAGE };
  }
  if (!looksLikeSha256Hex(originalHash)) {
    return { ok: false, code: 'HASH_REQUIRED', message: '無法確認檔案內容，請重新選擇檔案' };
  }
  const ticketOriginal = String(res.original_content_hash || res.ticket_content_hash || '').trim().toLowerCase();
  if (ticketOriginal && !hashesMatch(ticketOriginal, originalHash)) {
    return { ok: false, code: 'HASH_MISMATCH', message: HASH_MISMATCH_REGISTER_MESSAGE };
  }
  const job = await resolveRecoveredJob(callAction, res, jobId);
  if (!job || String(job.job_id || '').trim() !== jobId) {
    return { ok: false, code: 'UPLOAD_PREPARE_FAILED', message: UPLOAD_PREPARE_FAILED_MESSAGE };
  }
  const fileId = String(res.file_id || '').trim();
  if (!fileId) {
    return { ok: false, code: 'UPLOAD_PREPARE_FAILED', message: UPLOAD_PREPARE_FAILED_MESSAGE };
  }
  const matched = findRegisteredLocalFile(job, {
    job_id: jobId,
    filename: input.filename,
    size_bytes: input.size_bytes,
    content_sha256: originalSha,
    content_hash: originalHash,
    requester_user_id: job.requester_user_id,
  });
  if (!matched || String(matched.file_id || matched.id || '').trim() !== fileId) {
    const rec = registeredInputFiles(job).find((row) => String(row.file_id || row.id || '').trim() === fileId);
    const recHash = String(rec?.content_hash || rec?.dropbox_content_hash || '').trim().toLowerCase();
    if (recHash && !hashesMatch(recHash, originalHash)) {
      return { ok: false, code: 'HASH_MISMATCH', message: HASH_MISMATCH_REGISTER_MESSAGE };
    }
    return { ok: false, code: 'HASH_MISMATCH', message: HASH_MISMATCH_REGISTER_MESSAGE };
  }
  if (!hashesMatch(matched.content_hash || matched.dropbox_content_hash, originalHash)) {
    return { ok: false, code: 'HASH_MISMATCH', message: HASH_MISMATCH_REGISTER_MESSAGE };
  }
  return { ok: true, file_id: fileId, job };
}

/**
 * @param {{ callAction: (action: string, body: Record<string, unknown>) => Promise<Record<string, unknown>> }} deps
 */
export function createLv2GasFlow(deps) {
  const callAction = deps.callAction;

  return {
    seedCaseAuth() {
      /* 案件清單由 GAS lv2_assistant_case_list 提供 */
    },

    async listCases() {
      const res = await callAction('lv2_assistant_case_list', {});
      if (res.success === false) return fail(res);
      return { ok: true, cases: Array.isArray(res.cases) ? res.cases : [] };
    },

    async createJob({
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
    }) {
      const preparedFiles = [];
      for (const file of Array.isArray(files) ? files : []) {
        const digests = await fileDigests(file);
        preparedFiles.push({
          ...file,
          filename: file.filename || file.name,
          mime: file.mime || file.type,
          size_bytes: file.size_bytes || file.size,
          content_sha256: digests.content_sha256,
          content_hash: digests.content_hash,
        });
      }
      const res = await callAction('lv2_assistant_job_create', {
        idempotency_key,
        instruction_text,
        task_type,
        project_id,
        shortcut_id,
        parent_job_id,
        ...attachManifestPayload({
          url,
          urls,
          files: preparedFiles.length ? preparedFiles : files,
          file_id,
          file_ids,
        }),
      });
      if (res.success === false) return fail(res);
      return { ok: true, job: res.job, replay: !!res.replay };
    },

    async submitChat({
      idempotency_key,
      instruction_text,
      task_type,
      project_id,
      shortcut_id,
      parent_job_id,
      url,
      urls,
      files,
    }) {
      if (filesNeedDirectUpload(files)) {
        return this.submitChatWithDirectUploads({
          idempotency_key,
          instruction_text,
          task_type,
          project_id,
          shortcut_id,
          parent_job_id,
          url,
          urls,
          files,
        });
      }
      const res = await callAction('lv2_assistant_job_submit', {
        idempotency_key,
        instruction_text,
        task_type,
        project_id,
        shortcut_id,
        parent_job_id,
        ...attachManifestPayload({ url, urls, files }),
      });
      if (res.success === false) return { ...fail(res), job: res.job, dispatched: false };
      return {
        ok: true,
        job: res.job,
        replay: !!res.replay,
        dispatched: !!res.dispatched,
        bridge_payload: res.bridge_payload,
      };
    },

    async submitChatWithDirectUploads({
      idempotency_key,
      instruction_text,
      task_type,
      project_id,
      shortcut_id,
      parent_job_id,
      url,
      urls,
      files,
    }) {
      const preparedFiles = [];
      for (const file of files || []) {
        const digests = await fileDigests(file);
        preparedFiles.push({
          ...file,
          filename: file.filename || file.name,
          mime: file.mime || file.type,
          size_bytes: file.size_bytes || file.size,
          content_sha256: digests.content_sha256,
          content_hash: digests.content_hash,
          file: digests.blob,
        });
      }
      const manifestInput = { url, urls, files: preparedFiles };
      const created = await this.createJob({
        idempotency_key,
        instruction_text,
        task_type,
        project_id,
        shortcut_id,
        parent_job_id,
        ...manifestInput,
      });
      if (!created.ok) return { ...created, dispatched: false };
      const jobId = created.job?.job_id;
      if (!jobId) {
        return { ok: false, code: 'MISSING_JOB', message: '找不到要附檔的工作', dispatched: false };
      }
      if (isSettledSubmitJob(created.job)) {
        return {
          ok: true,
          replay: true,
          dispatched: false,
          job: created.job,
        };
      }
      const liveView = await callAction('lv2_assistant_job_get', { job_id: jobId });
      const liveJob = liveView.success === false ? created.job : liveView.job;
      if (isSettledSubmitJob(liveJob)) {
        return {
          ok: true,
          replay: true,
          dispatched: false,
          job: liveJob,
        };
      }
      let currentJob = liveJob || created.job;
      const usedRegisteredIds = new Set();
      for (const file of preparedFiles) {
        const matched = findRegisteredLocalFile(currentJob, {
          job_id: jobId,
          filename: file.filename || file.name,
          size_bytes: file.size_bytes || file.size,
          content_sha256: file.content_sha256,
          content_hash: file.content_hash,
          requester_user_id: currentJob?.requester_user_id,
        }, usedRegisteredIds);
        if (matched) {
          usedRegisteredIds.add(String(matched.file_id || matched.id || '').trim());
          continue;
        }
        const uploaded = await this.uploadCompanyFile({
          job_id: jobId,
          filename: file.filename || file.name,
          mime: file.mime,
          size_bytes: file.size_bytes || file.size,
          file: file.file,
          content_sha256: file.content_sha256,
          content_hash: file.content_hash,
        });
        if (!uploaded.ok) return { ...uploaded, job: uploaded.job || currentJob || created.job, dispatched: false };
        const refreshed = await callAction('lv2_assistant_job_get', { job_id: jobId });
        currentJob = refreshed.success === false
          ? (uploaded.job || currentJob)
          : (refreshed.job || uploaded.job || currentJob);
      }
      const attachUrls = [];
      const addUrl = (value) => {
        const next = String(value || '').trim();
        if (next && !attachUrls.includes(next)) attachUrls.push(next);
      };
      addUrl(url);
      for (const extra of Array.isArray(urls) ? urls : []) addUrl(extra);
      for (const attachUrl of attachUrls) {
        const attached = await this.attachAuthorizedCompanyLink({
          job_id: jobId,
          url: attachUrl,
        });
        if (!attached.ok) return { ...attached, job: attached.job || created.job, dispatched: false };
      }
      const dispatched = await this.requestDispatch({
        job_id: jobId,
        idempotency_key: `${idempotency_key}:dispatch`,
        ...manifestInput,
      });
      const viewed = await callAction('lv2_assistant_job_get', { job_id: jobId });
      const job = viewed.success === false ? (dispatched.job || created.job) : viewed.job;
      if (!dispatched.ok) return { ...dispatched, job, dispatched: false };
      return {
        ok: true,
        replay: !!created.replay || !!dispatched.replay,
        dispatched: !!dispatched.dispatched,
        job,
        bridge_payload: dispatched.bridge_payload,
      };
    },

    async attachAuthorizedCompanyLink({ job_id, url, size_bytes }) {
      const res = await callAction('lv2_assistant_job_attach_input', {
        job_id,
        url,
        size_bytes: size_bytes ?? undefined,
      });
      if (res.success === false) return fail(res);
      return {
        ok: true,
        file_id: res.file_id,
        job: res.job,
      };
    },

    async requestDispatch({
      job_id,
      idempotency_key,
      file_id,
      file_ids,
      expected_size_bytes,
      url,
      urls,
      files,
    }) {
      const manifest = attachManifestPayload({ url, urls, files, file_id, file_ids });
      const res = await callAction('lv2_assistant_job_request_dispatch', {
        job_id,
        idempotency_key,
        expected_size_bytes,
        ...manifest,
      });
      if (res.success === false) return { ...fail(res), dispatched: false };
      return {
        ok: true,
        replay: !!res.replay,
        dispatched: !!res.dispatched,
        bridge_payload: res.bridge_payload,
      };
    },

    revokeJob({ job_id }) {
      return callAction('lv2_assistant_job_revoke', { job_id }).then((res) => {
        if (res.success === false) return fail(res);
        return { ok: true, job: res.job };
      });
    },

    async getJobView(viewerUserId, jobId, nowMs = Date.now()) {
      const res = await callAction('lv2_assistant_job_get', { job_id: jobId });
      if (res.success === false) return fail(res);
      const job = enrichJobWithRetentionView(res.job, nowMs);
      if (String(job.requester_user_id || '') !== String(viewerUserId || '')) {
        return { ok: false, code: 'SCOPE_DENIED', message: '只能查詢自己的工作' };
      }
      return { ok: true, job };
    },

    async listJobs(viewerUserId, nowMs = Date.now()) {
      const res = await callAction('lv2_assistant_job_list', {});
      if (res.success === false) return fail(res);
      const jobs = (res.jobs || []).map((j) => enrichJobWithRetentionView(j, nowMs));
      return { ok: true, jobs };
    },

    async uploadPrepare(input = {}) {
      const res = await callAction('lv2_assistant_upload_prepare', {
        upload_kind: input.upload_kind || 'temporary_upload_link',
        job_id: input.job_id,
        filename: input.filename,
        mime: input.mime,
        size_bytes: input.size_bytes,
        content_sha256: input.content_sha256,
        content_hash: input.content_hash,
      });
      if (res.success === false) return fail(res);
      const secretCheck = assertPrepareHasNoSecrets(res);
      if (!secretCheck.ok) return secretCheck;
      if (prepareLooksRecoveredWithoutUrl(res)) {
        const verified = await verifyPrepareRecoveredSuccess(callAction, res, input);
        if (!verified.ok) return verified;
        const safe = { ...res };
        delete safe.link;
        delete safe.temporary_upload_link;
        delete safe.upload_url;
        return {
          ok: true,
          ...safe,
          recovered: true,
          file_id: verified.file_id,
          job: verified.job,
        };
      }
      const urlCheck = assertIssuedUploadUrl(resolveIssuedUploadUrl(res));
      if (!urlCheck.ok) return urlCheck;
      const ticketId = String(res.ticket_id || res.upload_id || '').trim();
      if (!ticketId) {
        return { ok: false, code: 'UPLOAD_PREPARE_FAILED', message: UPLOAD_PREPARE_FAILED_MESSAGE };
      }
      const safe = { ...res };
      delete safe.link;
      delete safe.temporary_upload_link;
      return { ok: true, ...safe, upload_url: urlCheck.url, ticket_id: ticketId };
    },

    async uploadCompanyFile({ job_id, filename, mime, size_bytes, file, content_sha256, content_hash }) {
      const blob = localFileBlob({ file }) || file;
      const size = Number(size_bytes || blob?.size || 0) || 0;
      if (isFileOverUploadLimit(size)) {
        return { ok: false, code: 'FILE_TOO_LARGE', message: FILE_TOO_LARGE_MESSAGE };
      }
      if (!blob) {
        return { ok: false, code: 'MISSING_FILE', message: '剛才選的檔案要再選一次。' };
      }
      const digest = String(content_sha256 || '').trim().toLowerCase() || await sha256FileHex(blob);
      const dropboxHash = String(content_hash || '').trim().toLowerCase() || await dropboxContentHashFile(blob);
      if (!looksLikeSha256Hex(dropboxHash)) {
        return { ok: false, code: 'HASH_REQUIRED', message: '無法確認檔案內容，請重新選擇檔案' };
      }
      const prepared = await this.uploadPrepare({
        job_id,
        filename,
        mime,
        size_bytes: size,
        upload_kind: 'temporary_upload_link',
        content_sha256: digest,
        content_hash: dropboxHash,
      });
      if (!prepared.ok) {
        return {
          ok: false,
          code: prepared.code || 'UPLOAD_PREPARE_FAILED',
          message: prepared.message || UPLOAD_PREPARE_FAILED_MESSAGE,
        };
      }
      if (prepared.recovered === true) {
        const matched = findRegisteredLocalFile(prepared.job || {}, {
          job_id,
          filename,
          size_bytes: size,
          content_sha256: digest,
          content_hash: dropboxHash,
          requester_user_id: prepared.job?.requester_user_id,
        });
        if (!matched || !hashesMatch(matched.content_hash || matched.dropbox_content_hash, dropboxHash)) {
          return { ok: false, code: 'HASH_MISMATCH', message: HASH_MISMATCH_REGISTER_MESSAGE };
        }
        return {
          ok: true,
          file_id: prepared.file_id || matched.file_id || matched.id,
          job: prepared.job,
          recovered: true,
        };
      }
      const confirmBody = {
        job_id,
        filename,
        mime,
        size_bytes: size,
        ticket_id: prepared.ticket_id,
        content_sha256: digest,
        content_hash: dropboxHash,
      };
      const recoveredBeforePut = await recoverRegisteredUpload(callAction, confirmBody, {
        filename,
        size_bytes: size,
        content_sha256: digest,
        content_hash: dropboxHash,
      });
      if (recoveredBeforePut.ok) return recoveredBeforePut;
      if (isHardConfirmFailure(recoveredBeforePut)) return recoveredBeforePut;
      const preparedFileId = String(prepared.file_id || '').trim();
      if (prepared.recovered === true || prepared.already_present === true) {
        const recoveredPrepared = await recoverRegisteredUpload(callAction, {
          ...confirmBody,
          file_id: preparedFileId || undefined,
        }, {
          filename,
          size_bytes: size,
          content_sha256: digest,
          content_hash: dropboxHash,
        });
        if (recoveredPrepared.ok) return recoveredPrepared;
        if (isHardConfirmFailure(recoveredPrepared)) return recoveredPrepared;
      }
      const uploaded = await uploadFileToIssuedLink({
        uploadUrl: prepared.upload_url,
        file: blob,
        fetchImpl: deps.fetchImpl,
      });
      if (!uploaded.ok) {
        if (isLostOrConflictUpload(uploaded)) {
          const recoveredAfterLost = await recoverRegisteredUpload(callAction, confirmBody, {
            filename,
            size_bytes: size,
            content_sha256: digest,
            content_hash: dropboxHash,
          });
          if (recoveredAfterLost.ok) return recoveredAfterLost;
          if (isHardConfirmFailure(recoveredAfterLost)) return recoveredAfterLost;
        }
        return uploaded;
      }
      const remoteHash = String(uploaded.content_hash || '').trim().toLowerCase();
      if (remoteHash && remoteHash !== dropboxHash) {
        return { ok: false, code: 'HASH_MISMATCH', message: '檔案內容與送出前不一致，請再選一次。' };
      }
      const confirmed = await recoverRegisteredUpload(callAction, {
        ...confirmBody,
        file_id: uploaded.file_id || undefined,
      }, {
        filename,
        size_bytes: size,
        content_sha256: digest,
        content_hash: dropboxHash,
      });
      if (confirmed.ok) return confirmed;
      if (isLostOrConflictUpload(confirmed) || confirmed.code === 'FILE_UNKNOWN') {
        const recoveredAfterConfirmLost = await recoverRegisteredUpload(callAction, confirmBody, {
          filename,
          size_bytes: size,
          content_sha256: digest,
          content_hash: dropboxHash,
        });
        if (recoveredAfterConfirmLost.ok) return recoveredAfterConfirmLost;
        if (isHardConfirmFailure(recoveredAfterConfirmLost)) return recoveredAfterConfirmLost;
      }
      return confirmed;
    },
  };
}

const LOST_OR_CONFLICT_UPLOAD_CODES = new Set([
  'NETWORK',
  'TIMEOUT',
  'UPLOAD_FAILED',
  'UPLOAD_CONFLICT',
  'GAS_HTML_ERROR',
  'GAS_JSON_ERROR',
]);

function isLostOrConflictUpload(result) {
  return LOST_OR_CONFLICT_UPLOAD_CODES.has(String(result?.code || '').trim());
}

function isHardConfirmFailure(result) {
  const code = String(result?.code || '').trim();
  return [
    'HASH_MISMATCH',
    'HASH_REQUIRED',
    'SIZE_MISMATCH',
    'FILE_TOO_LARGE',
    'STAGING_NOT_ISOLATED',
    'STAGING_PATH_INVALID',
    'PERMISSION_UNVERIFIED',
    'CASE_AUTH_DENIED',
    'SCOPE_DENIED',
    'JOB_REVOKED',
    'TICKET_INVALID',
    'TICKET_EXPIRED',
  ].includes(code);
}

async function confirmDirectUpload(callAction, body) {
  const res = await callAction('lv2_assistant_file_upload', {
    job_id: body.job_id,
    filename: body.filename,
    mime: body.mime,
    size_bytes: body.size_bytes,
    ticket_id: body.ticket_id,
    file_id: body.file_id || undefined,
    content_sha256: body.content_sha256,
    content_hash: body.content_hash,
  });
  if (res.success === false) return fail(res);
  return { ok: true, file_id: res.file_id, job: res.job, recovered: !!res.recovered };
}

async function verifyConfirmedOriginalHash(callAction, confirmed, body, local) {
  if (!confirmed?.ok) return confirmed;
  const originalHash = String(local.content_hash || body.content_hash || '').trim().toLowerCase();
  if (!looksLikeSha256Hex(originalHash)) {
    return { ok: false, code: 'HASH_REQUIRED', message: '無法確認檔案內容，請重新選擇檔案' };
  }
  let job = confirmed.job;
  if (!job || !String(job.job_id || '').trim()) {
    const viewed = await callAction('lv2_assistant_job_get', { job_id: body.job_id });
    if (viewed.success === false) {
      return { ok: false, code: 'HASH_MISMATCH', message: HASH_MISMATCH_REGISTER_MESSAGE };
    }
    job = viewed.job;
  }
  const matched = findRegisteredLocalFile(job, {
    job_id: body.job_id,
    filename: local.filename,
    size_bytes: local.size_bytes,
    content_sha256: local.content_sha256,
    content_hash: originalHash,
    requester_user_id: job?.requester_user_id,
  });
  const fileId = String(confirmed.file_id || matched?.file_id || matched?.id || '').trim();
  if (!matched || (fileId && String(matched.file_id || matched.id || '').trim() !== fileId)) {
    return { ok: false, code: 'HASH_MISMATCH', message: HASH_MISMATCH_REGISTER_MESSAGE };
  }
  if (!hashesMatch(matched.content_hash || matched.dropbox_content_hash, originalHash)) {
    return { ok: false, code: 'HASH_MISMATCH', message: HASH_MISMATCH_REGISTER_MESSAGE };
  }
  return { ...confirmed, file_id: fileId || confirmed.file_id, job };
}

async function recoverRegisteredUpload(callAction, body, local) {
  const confirmed = await confirmDirectUpload(callAction, body);
  if (confirmed.ok) {
    if (confirmed.recovered) return verifyConfirmedOriginalHash(callAction, confirmed, body, local);
    return confirmed;
  }
  if (String(confirmed.code || '') !== 'TICKET_USED') return confirmed;
  const viewed = await callAction('lv2_assistant_job_get', { job_id: body.job_id });
  if (viewed.success === false) return confirmed;
  const matched = findRegisteredLocalFile(viewed.job, {
    job_id: body.job_id,
    filename: local.filename,
    size_bytes: local.size_bytes,
    content_sha256: local.content_sha256,
    content_hash: local.content_hash,
    requester_user_id: viewed.job?.requester_user_id,
  });
  if (!matched) return confirmed;
  return verifyConfirmedOriginalHash(callAction, {
    ok: true,
    file_id: matched.file_id || matched.id,
    job: viewed.job,
    recovered: true,
  }, body, local);
}
