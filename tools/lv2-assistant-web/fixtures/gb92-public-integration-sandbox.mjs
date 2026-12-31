/**
 * GB-92 公開 CI 整合 fixture：契約對齊 Backend #542 vm，但不含 Backend_GAS 原始碼。
 * 本機完整 vm 仍用 BACKEND_GAS_ROOT + Backend 匯出的 gb92-gas-vm-sandbox。
 */
import { createInMemoryLv2Flow } from '../lv2-assistant-flow-sim.mjs';
import { evaluateJobProcessingTimeout } from '../lv2-assistant-contract.mjs';
import {
  TEST_USER,
  TEST_PROJECT,
  BRIDGE_KEY,
  GB92_SYNTH_PROJECT_B,
} from './gb92-synth-fixtures.mjs';

function makeSheet(headers) {
  return {
    headers,
    rows: [headers.slice()],
    getLastRow() {
      return this.rows.length;
    },
    getRange(row, column, numRows, numColumns) {
      const self = this;
      if (numRows === undefined) {
        return {
          getValue() {
            const line = self.rows[row - 1] || [];
            return line[column - 1] ?? '';
          },
          setValue(v) {
            while (self.rows.length < row) self.rows.push([]);
            if (!self.rows[row - 1]) self.rows[row - 1] = [];
            self.rows[row - 1][column - 1] = v;
          },
        };
      }
      const nr = numRows;
      const nc = numColumns;
      return {
        getValues() {
          const out = [];
          for (let i = 0; i < nr; i++) {
            const line = self.rows[row + i - 1] || [];
            const slice = [];
            for (let j = 0; j < nc; j++) slice.push(line[column - 1 + j] ?? '');
            out.push(slice);
          }
          return out;
        },
        setValues(vals) {
          for (let i = 0; i < vals.length; i++) {
            const r = row + i;
            while (self.rows.length < r) self.rows.push([]);
            self.rows[r - 1] = vals[i].slice();
          }
        },
      };
    },
    appendRow(row) {
      this.rows.push(row.slice());
    },
  };
}

export function parseGasJsonOutput(out) {
  if (out && typeof out.getContent === 'function') return JSON.parse(out.getContent());
  return out;
}

export function metaGet(tabs, key) {
  const sheet = tabs.meta;
  for (let r = 1; r < sheet.rows.length; r++) {
    if (sheet.rows[r][0] === key) return sheet.rows[r][1];
  }
  return '';
}

export function metaSet(tabs, key, value) {
  const sheet = tabs.meta;
  for (let r = 1; r < sheet.rows.length; r++) {
    if (sheet.rows[r][0] === key) {
      sheet.rows[r][1] = typeof value === 'string' ? value : JSON.stringify(value);
      return;
    }
  }
  sheet.appendRow([key, typeof value === 'string' ? value : JSON.stringify(value)]);
}

export function bindDropboxForJob(context, job, fileId, size = 100) {
  context._bindFileId = fileId;
  context._bindSize = size;
  context._jobFolder = job.job_folder_path;
}

export async function attachForJob(context, token, job, fileId = 'id:GB92F1', size = 100) {
  bindDropboxForJob(context, job, fileId, size);
  return parseGasJsonOutput(
    await context.handleLv2AssistantJobAttachInput_({
      ...token,
      job_id: job.job_id,
      url: 'https://www.dropbox.com/scl/fi/abc/doc.pdf?rlkey=z',
      file_id: fileId,
      size_bytes: size,
    }),
  );
}

export function loadLv2Sandbox(opts = {}) {
  const flow = createInMemoryLv2Flow();
  flow.seedCaseAuth(TEST_USER, [TEST_PROJECT]);

  const tabs = { meta: makeSheet(['key', 'value']) };
  const ss = { getSheetByName: (n) => tabs[n] || null };

  const auth = {
    ok: true,
    user_id: opts.userId || TEST_USER,
    permission: opts.permission ?? 3,
    display_name: '測試員',
  };

  const bridgeKey = opts.bridgeKey === undefined ? BRIDGE_KEY : opts.bridgeKey;
  const linkVisibility = opts.linkVisibility || 'team_only';
  const sharingFileId = opts.sharingFileId || 'id:GB92F1';

  const syncJobFromFlow = (jobId) => {
    const v = flow.getJob(auth.user_id, jobId);
    if (v.ok) context._jobs.set(jobId, { ...v.job });
  };

  const staff = () => ({
    verified: true,
    user_id: auth.user_id,
    profile_user_id: auth.user_id,
    permission: auth.permission,
    display_name: auth.display_name,
  });

  const jobFolder = (projectId, jobId) =>
    `/添心內部/Lv2公務暫存/2026/${projectId}/${jobId}`;

  const context = {
    _flow: flow,
    _tabs: tabs,
    _opts: opts,
    _jobs: new Map(),

    etGetMetaValue_(spreadsheet, key) {
      const raw = metaGet(tabs, key);
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return raw;
      }
    },

    lv2LoadJob_(_ss, jobId) {
      const stored = context._jobs.get(jobId);
      if (stored) return { ...stored };
      const v = flow.getJob(auth.user_id, jobId);
      return v.ok ? { ...v.job } : null;
    },

    lv2SaveJob_(_ss, job) {
      context._jobs.set(job.job_id, { ...job });
    },

    async handleLv2AssistantJobSubmit_(payload) {
      const created = await context.handleLv2AssistantJobCreate_(payload);
      if (!created || created.success === false) return created;
      let job = created.job;
      let fileId = '';
      const urls = [];
      if (payload.url) urls.push(payload.url);
      for (const extra of Array.isArray(payload.urls) ? payload.urls : []) {
        if (extra && !urls.includes(extra)) urls.push(extra);
      }
      for (const attachUrl of urls) {
        const attached = await context.handleLv2AssistantJobAttachInput_({
          ...payload,
          url: attachUrl,
          job_id: job.job_id,
        });
        if (!attached || attached.success === false) return { ...(attached || {}), job };
        fileId = attached.file_id || fileId;
        job = attached.job || job;
      }
      const dispatched = await context.handleLv2AssistantJobRequestDispatch_({
        ...payload,
        job_id: job.job_id,
        file_id: fileId || undefined,
        idempotency_key: `${payload.idempotency_key}:dispatch`,
      });
      const latest = context.lv2LoadJob_(ss, job.job_id) || job;
      if (!dispatched || dispatched.success === false) return { ...(dispatched || {}), job: latest };
      return {
        success: true,
        replay: !!created.replay && !!dispatched.replay,
        dispatched: !!dispatched.dispatched,
        job: latest,
        bridge_payload: dispatched.bridge_payload,
      };
    },

    async handleLv2AssistantJobCreate_(payload) {
      if ((auth.permission || 0) < 2) {
        return { success: false, message: '權限不足' };
      }
      const r = await flow.createJob({
        token: staff(),
        idempotency_key: payload.idempotency_key,
        instruction_text: payload.instruction_text,
        task_type: payload.task_type,
        project_id: payload.project_id,
        shortcut_id: payload.shortcut_id,
        parent_job_id: payload.parent_job_id,
      });
      if (!r.ok) return { success: false, code: r.code, message: r.message };
      syncJobFromFlow(r.job.job_id);
      const job = context._jobs.get(r.job.job_id);
      return { success: true, job, replay: !!r.replay };
    },

    handleLv2AssistantUploadPrepare_() {
      return { success: false, code: 'PHASE1_DIRECT_UPLOAD_DISABLED' };
    },

    async handleLv2AssistantJobAttachInput_(payload) {
      const job = context.lv2LoadJob_(ss, payload.job_id);
      if (!job) return { success: false, code: 'NOT_FOUND' };
      if (linkVisibility === 'public') {
        return { success: false, code: 'PUBLIC_LINK_FORBIDDEN' };
      }
      if (['processing', 'done', 'failed', 'timed_out', 'revoked'].includes(String(job.status || '').toLowerCase())) {
        return { success: false, code: 'JOB_BUSY', message: '這則已經送出，不能再改附檔' };
      }
      if ((job.input_file_ids || []).length >= 5 && !(job.input_file_ids || []).includes(payload.file_id || context._bindFileId || sharingFileId)) {
        return { success: false, code: 'TOO_MANY_ATTACHMENTS', message: '一次最多附 5 個檔案或連結' };
      }
      const fid = payload.file_id || context._bindFileId || sharingFileId;
      if (sharingFileId === 'id:GB92F2' && String(job.project_id) === TEST_PROJECT) {
        return {
          success: false,
          code: 'CASE_AUTH_DENIED',
          message: `/添心內部/正式案場/${GB92_SYNTH_PROJECT_B}/doc.pdf`,
        };
      }
      const meta = {
        id: fid,
        resolved: true,
        link_permissions: { requested_visibility: { '.tag': 'team_only' } },
      };
      const attach = await flow.attachAuthorizedCompanyLink({
        token: staff(),
        job_id: payload.job_id,
        url: payload.url,
        metadata: meta,
        file_id: fid,
        size_bytes: payload.size_bytes ?? context._bindSize ?? 100,
      });
      if (!attach.ok) return { success: false, code: attach.code, message: attach.message };
      syncJobFromFlow(payload.job_id);
      const merged = context._jobs.get(payload.job_id);
      return { success: true, file_id: attach.file_id, job: merged };
    },

    async handleLv2AssistantJobRequestDispatch_(payload) {
      const job = context.lv2LoadJob_(ss, payload.job_id);
      if (job?.status === 'revoked' || job?.revoked_at_ms) {
        return { success: false, code: 'JOB_REVOKED' };
      }
      const expectedSize =
        payload.expected_size_bytes != null ? payload.expected_size_bytes : (context._bindSize ?? 1);
      const disp = await flow.requestDispatch({
        token: staff(),
        job_id: payload.job_id,
        idempotency_key: payload.idempotency_key,
        file_id: payload.file_id,
        expected_size_bytes: expectedSize,
      });
      if (!disp.ok) return { success: false, code: disp.code, message: disp.message };
      syncJobFromFlow(payload.job_id);
      if (disp.dispatched && disp.bridge_payload) {
        metaSet(tabs, `lv2_bridge_outbox:${payload.job_id}`, {
          payload: disp.bridge_payload,
        });
      }
      return {
        success: true,
        dispatched: disp.dispatched,
        replay: !!disp.replay,
        bridge_payload: disp.bridge_payload,
      };
    },

    handleLv2AssistantCaseList_() {
      return {
        success: true,
        cases: [{ project_id: TEST_PROJECT, project_name: '合成案' }],
      };
    },

    handleLv2AssistantJobList_() {
      const jobs = [];
      for (const [id, j] of context._jobs.entries()) {
        if (j.requester_user_id !== auth.user_id) continue;
        let status = j.status;
        if (status === 'processing') {
          const to = evaluateJobProcessingTimeout({
            status,
            processing_started_at_ms: j.processing_started_at_ms,
            now_ms: Date.now(),
          });
          if (to.timed_out) {
            status = 'timed_out';
            const saved = { ...j, status };
            context._jobs.set(id, saved);
          }
        }
        jobs.push({ ...j, status });
      }
      return { success: true, jobs };
    },

    handleLv2AssistantJobGet_(payload) {
      const owner = context._jobs.get(payload.job_id);
      if (!owner) return { success: false, code: 'NOT_FOUND' };
      if (owner.requester_user_id !== auth.user_id) {
        return { success: false, code: 'SCOPE_DENIED' };
      }
      return { success: true, job: owner };
    },

    async handleLv2AssistantJobRevoke_(payload) {
      const rev = flow.revokeJob({ token: staff(), job_id: payload.job_id });
      if (!rev.ok) return { success: false, code: rev.code };
      syncJobFromFlow(payload.job_id);
      return { success: true, job: context._jobs.get(payload.job_id) };
    },

    handleLv2AssistantJobPatchFromBridge_(payload) {
      if (!bridgeKey) return { success: false, code: 'BRIDGE_NOT_CONFIGURED' };
      if (payload.lv2_assistant_bridge_key !== bridgeKey) {
        return { success: false, code: 'BRIDGE_NOT_CONFIGURED' };
      }
      const job = context._jobs.get(payload.job_id);
      if (!job) return { success: false, code: 'NOT_FOUND' };
      job.status = payload.status || 'done';
      if (payload.result_file_ids?.length) {
        job.result_links = payload.result_file_ids.map((file_id) => ({ file_id }));
      }
      context._jobs.set(payload.job_id, job);
      return { success: true, job };
    },
  };

  return { context, tabs, auth, ss };
}

export function backendGasAvailable() {
  return true;
}