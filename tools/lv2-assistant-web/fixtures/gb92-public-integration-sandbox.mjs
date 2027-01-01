/**
 * GB-92 公開 CI 整合 fixture：契約對齊 Backend #542 vm，但不含 Backend_GAS 原始碼。
 * 本機完整 vm 仍用 BACKEND_GAS_ROOT + Backend 匯出的 gb92-gas-vm-sandbox。
 */
import { createHash } from 'node:crypto';
import { createInMemoryLv2Flow } from '../lv2-assistant-flow-sim.mjs';
import { evaluateJobProcessingTimeout } from '../lv2-assistant-contract.mjs';
import {
  TEST_USER,
  TEST_PROJECT,
  BRIDGE_KEY,
  GB92_SYNTH_PROJECT_B,
} from './gb92-synth-fixtures.mjs';

export function dropboxContentHashFromBytes(bytes) {
  const raw = Buffer.from(
    Array.from(bytes || [], (b) => (Number(b) < 0 ? Number(b) + 256 : Number(b))),
  );
  const block = 4 * 1024 * 1024;
  if (!raw.length) return createHash('sha256').update(Buffer.alloc(0)).digest('hex');
  const parts = [];
  for (let i = 0; i < raw.length; i += block) {
    parts.push(createHash('sha256').update(raw.subarray(i, i + block)).digest());
  }
  return createHash('sha256').update(Buffer.concat(parts)).digest('hex');
}

function looksLikeSha256Hex(value) {
  return /^[0-9a-f]{64}$/.test(String(value || '').trim().toLowerCase());
}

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

export function bindDropboxForJob(context, job, fileId, size = 100, filename = 'doc.pdf') {
  context._bindFileId = fileId;
  context._bindSize = size;
  context._bindFilename = filename;
  context._bindContentHash = 'a'.repeat(64);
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

  const dropboxFiles = {};
  const tickets = new Map();
  const mergeClientJob = (jobId) => {
    const stored = context._jobs.get(jobId);
    const viewed = typeof flow.getJobView === 'function'
      ? flow.getJobView(auth.user_id, jobId)
      : flow.getJob(auth.user_id, jobId);
    if (!stored && !(viewed && viewed.ok)) return null;
    const base = viewed && viewed.ok ? { ...viewed.job } : { ...stored };
    if (stored) {
      if (stored.processing_started_at_ms) {
        base.processing_started_at_ms = stored.processing_started_at_ms;
      }
      if (['done', 'failed', 'timed_out', 'revoked'].includes(String(stored.status || ''))) {
        base.status = stored.status;
        if (stored.result_links) base.result_links = stored.result_links;
        if (stored.result_file_ids) base.result_file_ids = stored.result_file_ids;
        if (stored.worker_summary_text) base.worker_summary_text = stored.worker_summary_text;
      }
    }
    if (viewed && viewed.ok) {
      base.input_files = Array.isArray(viewed.job.input_files) ? viewed.job.input_files : [];
      base.input_file_records = Array.isArray(viewed.job.input_file_records)
        ? viewed.job.input_file_records
        : base.input_files;
    }
    context._jobs.set(jobId, base);
    return { ...base };
  };
  const syncJobFromFlow = (jobId) => {
    mergeClientJob(jobId);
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
      return mergeClientJob(jobId);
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
      for (const file of Array.isArray(payload.files) ? payload.files : []) {
        const sizeBytes = Number(file.size_bytes || file.size || 0) || 0;
        if (sizeBytes > 3 * 1024 * 1024) {
          return { success: false, code: 'FILE_TOO_LARGE', message: '這個檔案太大，請改貼 Dropbox 連結', job };
        }
        const b64 = String(file.content_base64 || file.base64 || '').trim();
        if (!b64) continue;
        const uploaded = await flow.uploadCompanyFile({
          token: staff(),
          job_id: job.job_id,
          filename: file.filename || file.name,
          mime: file.mime,
          size_bytes: sizeBytes,
          content_base64: b64,
          content_sha256: file.content_sha256,
          content_hash: file.content_hash,
        });
        if (!uploaded.ok) return { success: false, code: uploaded.code, message: uploaded.message, job };
        fileId = uploaded.file_id || fileId;
        job = uploaded.job || job;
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
        url: payload.url,
        urls: payload.urls,
        files: payload.files,
      });
      if (!r.ok) return { success: false, code: r.code, message: r.message };
      syncJobFromFlow(r.job.job_id);
      const job = context._jobs.get(r.job.job_id);
      return { success: true, job, replay: !!r.replay };
    },

    async handleLv2AssistantUploadPrepare_(payload = {}) {
      const kind = String(payload.upload_kind || '').trim().toLowerCase() || 'direct_bytes';
      if (kind !== 'temporary_upload_link') {
        return { success: false, code: 'PHASE1_DIRECT_UPLOAD_DISABLED' };
      }
      const job = context.lv2LoadJob_(ss, payload.job_id);
      if (!job) return { success: false, code: 'NOT_FOUND' };
      const sizeBytes = Number(payload.size_bytes || payload.size || 0) || 0;
      if (sizeBytes > 150 * 1024 * 1024) {
        return { success: false, code: 'FILE_TOO_LARGE', message: '這個檔案太大，請改貼 Dropbox 連結' };
      }
      const contentHash = String(payload.content_hash || '').trim().toLowerCase();
      const contentSha = String(payload.content_sha256 || '').trim().toLowerCase();
      if (!looksLikeSha256Hex(contentHash) && !looksLikeSha256Hex(contentSha)) {
        return { success: false, code: 'HASH_REQUIRED', message: '無法確認檔案內容，請重新選擇檔案' };
      }
      const dest = `${job.job_folder_path || jobFolder(job.project_id, job.job_id)}/in/${payload.filename || 'file'}`;
      const reusable = [...tickets.values()].find((ticket) => (
        ticket.job_id === job.job_id
        && !ticket.used
        && ticket.dest === dest
        && Number(ticket.size_bytes || 0) === sizeBytes
      ));
      if (reusable) {
        const originalHash = String(reusable.original_content_hash || reusable.content_hash || '').trim().toLowerCase();
        if (looksLikeSha256Hex(contentHash) && originalHash && contentHash !== originalHash) {
          return { success: false, code: 'HASH_MISMATCH', message: '檔案內容與送出前不一致，不能登錄' };
        }
        const meta = dropboxFiles[dest];
        if (meta) {
          const liveHash = String(meta.content_hash || '').trim().toLowerCase();
          if (!looksLikeSha256Hex(originalHash) || !looksLikeSha256Hex(liveHash) || liveHash !== originalHash) {
            return { success: false, code: 'HASH_MISMATCH', message: '檔案內容與送出前不一致，不能登錄' };
          }
          if (Number(meta.size || 0) !== sizeBytes) {
            return { success: false, code: 'SIZE_MISMATCH', message: '上傳大小與伺服器查核不一致' };
          }
          const uploaded = await flow.uploadCompanyFile({
            token: staff(),
            job_id: job.job_id,
            filename: payload.filename,
            mime: payload.mime,
            size_bytes: sizeBytes,
            file_id: meta.id,
            content_sha256: contentSha || reusable.content_sha256,
            content_hash: originalHash,
          });
          if (!uploaded.ok) return { success: false, code: uploaded.code, message: uploaded.message };
          reusable.used = true;
          reusable.file_id = meta.id;
          syncJobFromFlow(job.job_id);
          return {
            success: true,
            file_id: meta.id,
            recovered: true,
            job: context.lv2LoadJob_(ss, job.job_id),
          };
        }
      }
      const used = (job.input_file_ids || []).length + [...tickets.values()].filter((t) => t.job_id === job.job_id && !t.used).length;
      if (used >= 5) {
        return { success: false, code: 'TOO_MANY_ATTACHMENTS', message: '一次最多附 5 個檔案或連結' };
      }
      const ticketId = `ticket-${tickets.size + 1}`;
      tickets.set(ticketId, {
        ticket_id: ticketId,
        job_id: job.job_id,
        dest,
        size_bytes: sizeBytes,
        content_hash: contentHash,
        original_content_hash: contentHash,
        content_sha256: contentSha,
        used: false,
      });
      return {
        success: true,
        upload_url: `https://content.dropboxapi.com/apitul/1/${ticketId}`,
        ticket_id: ticketId,
        dest_path: dest,
      };
    },

    simulateDirectPutForTests_(destPath, bytes, fileId) {
      const stored = Array.from(bytes || []);
      const id = fileId || `id:DIR${Object.keys(dropboxFiles).length + 1}`;
      dropboxFiles[id] = {
        id,
        path_display: destPath,
        size: stored.length,
        bytes: stored,
        content_hash: dropboxContentHashFromBytes(stored),
      };
      dropboxFiles[destPath] = dropboxFiles[id];
      return {
        ok: true,
        id,
        path_display: destPath,
        size: stored.length,
        content_hash: dropboxFiles[id].content_hash,
      };
    },

    async handleLv2AssistantFileUpload_(payload = {}) {
      const b64 = String(payload.content_base64 || payload.base64 || '').trim();
      if (b64 && !String(payload.ticket_id || '').trim()) {
        const bytes = Buffer.from(b64, 'base64');
        if (bytes.length > 3 * 1024 * 1024) {
          return { success: false, code: 'FILE_TOO_LARGE', message: '這個檔案太大，請改貼 Dropbox 連結' };
        }
        const uploaded = await flow.uploadCompanyFile({
          token: staff(),
          job_id: payload.job_id,
          filename: payload.filename,
          mime: payload.mime,
          size_bytes: bytes.length,
          content_base64: b64,
          content_sha256: payload.content_sha256,
          content_hash: payload.content_hash,
        });
        if (!uploaded.ok) return { success: false, code: uploaded.code, message: uploaded.message };
        syncJobFromFlow(payload.job_id);
        return { success: true, file_id: uploaded.file_id, job: context._jobs.get(payload.job_id) };
      }
      const ticket = tickets.get(String(payload.ticket_id || '').trim());
      if (!ticket || ticket.job_id !== payload.job_id) {
        return { success: false, code: 'TICKET_INVALID', message: '這次上傳準備已失效，請重新選擇檔案' };
      }
      const meta = dropboxFiles[payload.file_id] || dropboxFiles[ticket.dest];
      if (!meta) return { success: false, code: 'FILE_UNKNOWN', message: '無法確認檔案' };
      const remoteHash = String(meta.content_hash || '').trim().toLowerCase();
      if (!looksLikeSha256Hex(remoteHash)) {
        return { success: false, code: 'HASH_MISMATCH', message: '無法確認檔案內容' };
      }
      const originalHash = String(ticket.original_content_hash || ticket.content_hash || '').trim().toLowerCase();
      const wantHash = String(payload.content_hash || '').trim().toLowerCase();
      if (!looksLikeSha256Hex(originalHash) || wantHash !== originalHash || wantHash !== remoteHash) {
        return { success: false, code: 'HASH_MISMATCH', message: '檔案內容與送出前不一致，不能登錄' };
      }
      const uploaded = await flow.uploadCompanyFile({
        token: staff(),
        job_id: payload.job_id,
        filename: payload.filename,
        mime: payload.mime,
        size_bytes: payload.size_bytes || meta.size,
        file_id: meta.id,
        content_sha256: payload.content_sha256 || ticket.content_sha256,
        content_hash: remoteHash,
      });
      if (!uploaded.ok) return { success: false, code: uploaded.code, message: uploaded.message };
      ticket.used = true;
      ticket.file_id = meta.id;
      syncJobFromFlow(payload.job_id);
      return { success: true, file_id: meta.id, job: context._jobs.get(payload.job_id) };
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
        filename: context._bindFilename || 'doc.pdf',
        content_hash: context._bindContentHash || 'a'.repeat(64),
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
        payload.expected_size_bytes != null
          ? payload.expected_size_bytes
          : (context._bindSize ?? undefined);
      const disp = await flow.requestDispatch({
        token: staff(),
        job_id: payload.job_id,
        idempotency_key: payload.idempotency_key,
        file_id: payload.file_id,
        expected_size_bytes: expectedSize,
        url: payload.url,
        urls: payload.urls,
        files: payload.files,
      });
      if (!disp.ok) {
        return {
          success: false,
          code: disp.code || disp.gate?.code,
          message: disp.message || disp.gate?.message,
        };
      }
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
      for (const id of [...context._jobs.keys()]) {
        const j = context.lv2LoadJob_(ss, id) || context._jobs.get(id);
        if (!j || j.requester_user_id !== auth.user_id) continue;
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
      const owner = context.lv2LoadJob_(ss, payload.job_id);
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