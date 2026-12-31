/**
 * GB-92 頁面控制器用 GAS 後端適配（與 in-memory flow 相同呼叫面）
 */
import { enrichJobWithRetentionView } from './lv2-assistant-contract.mjs';
import {
  FILE_TOO_LARGE_MESSAGE,
  UPLOAD_PREPARE_FAILED_MESSAGE,
  assertIssuedUploadUrl,
  assertPrepareHasNoSecrets,
  filesNeedDirectUpload,
  isFileOverUploadLimit,
  localFileBlob,
  resolveIssuedUploadUrl,
  sha256FileHex,
  uploadFileToIssuedLink,
} from './lv2-assistant-direct-upload.mjs';
import { isSettledSubmitJob } from './lv2-assistant-submit-session.mjs';

function fail(res) {
  return {
    ok: false,
    code: res?.code || 'API_ERROR',
    message: res?.message || '請求失敗',
  };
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

    async createJob({ idempotency_key, instruction_text, task_type, project_id, shortcut_id, parent_job_id }) {
      const res = await callAction('lv2_assistant_job_create', {
        idempotency_key,
        instruction_text,
        task_type,
        project_id,
        shortcut_id,
        parent_job_id,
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
        url,
        urls,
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
      const created = await this.createJob({
        idempotency_key,
        instruction_text,
        task_type,
        project_id,
        shortcut_id,
        parent_job_id,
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
      let skipUploaded = Array.isArray(liveJob?.input_file_ids) ? liveJob.input_file_ids.length : 0;
      for (const file of files || []) {
        if (skipUploaded > 0) {
          skipUploaded -= 1;
          continue;
        }
        const uploaded = await this.uploadCompanyFile({
          job_id: jobId,
          filename: file.filename || file.name,
          mime: file.mime,
          size_bytes: file.size_bytes || file.size,
          file: localFileBlob(file),
          content_sha256: file.content_sha256,
        });
        if (!uploaded.ok) return { ...uploaded, job: uploaded.job || liveJob || created.job, dispatched: false };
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

    async requestDispatch({ job_id, idempotency_key, file_id, expected_size_bytes }) {
      const res = await callAction('lv2_assistant_job_request_dispatch', {
        job_id,
        idempotency_key,
        file_id,
        expected_size_bytes,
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
      });
      if (res.success === false) return fail(res);
      const secretCheck = assertPrepareHasNoSecrets(res);
      if (!secretCheck.ok) return secretCheck;
      const urlCheck = assertIssuedUploadUrl(resolveIssuedUploadUrl(res));
      if (!urlCheck.ok) return urlCheck;
      const ticketId = String(res.ticket_id || res.upload_id || '').trim();
      if (!ticketId) {
        return { ok: false, code: 'UPLOAD_PREPARE_FAILED', message: UPLOAD_PREPARE_FAILED_MESSAGE };
      }
      return { ok: true, ...res, upload_url: urlCheck.url, ticket_id: ticketId };
    },

    async uploadCompanyFile({ job_id, filename, mime, size_bytes, file, content_sha256 }) {
      const blob = localFileBlob({ file }) || file;
      const size = Number(size_bytes || blob?.size || 0) || 0;
      if (isFileOverUploadLimit(size)) {
        return { ok: false, code: 'FILE_TOO_LARGE', message: FILE_TOO_LARGE_MESSAGE };
      }
      if (!blob) {
        return { ok: false, code: 'MISSING_FILE', message: '剛才選的檔案要再選一次。' };
      }
      const digest = String(content_sha256 || '').trim().toLowerCase() || await sha256FileHex(blob);
      const prepared = await this.uploadPrepare({
        job_id,
        filename,
        mime,
        size_bytes: size,
        upload_kind: 'temporary_upload_link',
        content_sha256: digest,
      });
      if (!prepared.ok) {
        return {
          ok: false,
          code: prepared.code || 'UPLOAD_PREPARE_FAILED',
          message: prepared.message || UPLOAD_PREPARE_FAILED_MESSAGE,
        };
      }
      const uploaded = await uploadFileToIssuedLink({
        uploadUrl: prepared.upload_url,
        file: blob,
        fetchImpl: deps.fetchImpl,
      });
      if (!uploaded.ok) return uploaded;
      const res = await callAction('lv2_assistant_file_upload', {
        job_id,
        filename,
        mime,
        size_bytes: size,
        ticket_id: prepared.ticket_id,
        file_id: uploaded.file_id || undefined,
        content_sha256: digest,
      });
      if (res.success === false) return fail(res);
      return { ok: true, file_id: res.file_id, job: res.job };
    },
  };
}