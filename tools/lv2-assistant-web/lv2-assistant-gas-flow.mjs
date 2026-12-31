/**
 * GB-92 頁面控制器用 GAS 後端適配（與 in-memory flow 相同呼叫面）
 */
import { enrichJobWithRetentionView } from './lv2-assistant-contract.mjs';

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
      const res = await callAction('lv2_assistant_job_submit', {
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
      if (res.success === false) return { ...fail(res), job: res.job, dispatched: false };
      return {
        ok: true,
        job: res.job,
        replay: !!res.replay,
        dispatched: !!res.dispatched,
        bridge_payload: res.bridge_payload,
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

    async uploadPrepare(upload_kind) {
      const res = await callAction('lv2_assistant_upload_prepare', { upload_kind });
      if (res.success === false) return fail(res);
      return { ok: true, ...res };
    },

    async uploadCompanyFile({ job_id, filename, mime, size_bytes, content_base64 }) {
      const res = await callAction('lv2_assistant_file_upload', {
        job_id,
        filename,
        mime,
        size_bytes,
        content_base64,
      });
      if (res.success === false) return fail(res);
      return { ok: true, file_id: res.file_id, job: res.job };
    },
  };
}