/**
 * GB-92 第一期候選頁面控制器（合成後端；正式 GAS 接上前皆走此模擬）
 */
import { createInMemoryLv2Flow } from './lv2-assistant-flow-sim.mjs';
import {
  GB92_TASK_TYPES,
  STAGING_RETENTION_DAYS,
  normalizeEmployeePermission,
  scanBrowserStorageForForbiddenCredentials,
} from './lv2-assistant-contract.mjs';
import {
  clearSubmitSession,
  FILES_NEED_RESELECT_MESSAGE,
  findJobBySubmitKey,
  fingerprintSubmitIntent,
  fingerprintSubmitIntentWithoutFiles,
  isAmbiguousSubmitFailure,
  isSettledSubmitJob,
  markSubmitSessionJob,
  pendingRetryDispatchKey,
  pendingSubmitFileRestoreState,
  readSubmitSession,
  resolveSubmitIdentity,
  resolveSubmitStore,
} from './lv2-assistant-submit-session.mjs';
import { findRegisteredLocalFile } from './lv2-assistant-gas-flow.mjs';

const SYNTH_PROJECTS_BY_USER = {
  __default: ['PRJ-SYNTH-GB92'],
};

export function resolveSyntheticProjects(userId, extra = []) {
  const base = SYNTH_PROJECTS_BY_USER[userId] || SYNTH_PROJECTS_BY_USER.__default;
  return [...new Set([...base, ...(extra || [])])];
}

export class Lv2AssistantPageController {
  /**
   * @param {{ flow?: import('./lv2-assistant-flow-sim.mjs').InMemoryLv2Flow }} [options]
   */
  constructor(options = {}) {
    this.flow = options.flow ?? createInMemoryLv2Flow();
    this.viewer = null;
    this.jobs = [];
    this.backendMode = options.backendMode || (options.flow ? 'custom' : 'sim');
    this.submitStore = resolveSubmitStore(options.submitStore);
  }

  assertBrowserSafe(storageSnapshot = {}) {
    return scanBrowserStorageForForbiddenCredentials(storageSnapshot);
  }

  bootstrapFromHubProfile(profile) {
    const perm = normalizeEmployeePermission(profile?.permission);
    if (!perm.ok || perm.permission < 2) {
      return { ok: false, code: 'PERMISSION_TOO_LOW', message: '這個功能目前不能使用' };
    }
    const userId = String(profile?.user_id || profile?.userId || '').trim();
    if (!userId) {
      return { ok: false, code: 'MISSING_USER', message: '缺少員工身分' };
    }
    const credentialScan = this.assertBrowserSafe(profile?.storage_snapshot || {});
    if (!credentialScan.ok) return credentialScan;
    const projects =
      Array.isArray(profile?.authorized_project_ids) && profile.authorized_project_ids.length
        ? [...new Set(profile.authorized_project_ids.map((p) => String(p).trim()).filter(Boolean))]
        : this.backendMode === 'sim'
          ? resolveSyntheticProjects(userId, profile?.authorized_project_ids)
          : [];
    if (typeof this.flow.seedCaseAuth === 'function') {
      this.flow.seedCaseAuth(userId, projects);
    }
    this.viewer = {
      user_id: userId,
      permission: perm.permission,
      display_name: String(profile?.display_name || '員工'),
      authorized_project_ids: projects,
      authorized_cases: projects.map((project_id) => ({ project_id, project_name: project_id })),
    };
    return { ok: true, viewer: this.viewer, task_types: GB92_TASK_TYPES };
  }

  applyAuthorizedCases(cases) {
    if (!this.viewer) return { ok: false, code: 'NOT_BOOTSTRAPPED' };
    const list = Array.isArray(cases) ? cases : [];
    const normalized = [];
    const seen = new Set();
    for (const row of list) {
      const projectId = String(row?.project_id || row || '').trim();
      if (!projectId || seen.has(projectId)) continue;
      seen.add(projectId);
      normalized.push({
        project_id: projectId,
        project_name: String(row?.project_name || projectId).trim() || projectId,
      });
    }
    this.viewer.authorized_cases = normalized;
    this.viewer.authorized_project_ids = normalized.map((c) => c.project_id);
    if (typeof this.flow.seedCaseAuth === 'function') {
      this.flow.seedCaseAuth(this.viewer.user_id, this.viewer.authorized_project_ids, normalized);
    }
    return { ok: true, viewer: this.viewer };
  }

  staffToken() {
    if (!this.viewer) return null;
    return {
      verified: true,
      user_id: this.viewer.user_id,
      profile_user_id: this.viewer.user_id,
      permission: this.viewer.permission,
      display_name: this.viewer.display_name,
    };
  }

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
    const token = this.staffToken();
    if (!token) return { ok: false, code: 'NOT_BOOTSTRAPPED' };
    const created = await this.flow.createJob({
      token,
      idempotency_key,
      instruction_text,
      task_type,
      project_id: project_id || '',
      shortcut_id,
      parent_job_id,
      url,
      urls,
      files,
      file_id,
      file_ids,
    });
    if (created.ok && created.job) this._rememberJob(created.job);
    return created;
  }

  pendingSubmitSession() {
    if (!this.viewer) return null;
    return readSubmitSession(this.submitStore, this.viewer.user_id);
  }

  async reconcilePendingSubmit(session) {
    if (!session) return { ok: true, job: null };
    const listed = await this.refreshJobViews();
    const fromList = listed.ok
      ? findJobBySubmitKey(listed.jobs, session.key, session.job_id)
      : findJobBySubmitKey(this.jobs, session.key, session.job_id);
    if (fromList) return { ok: true, job: fromList, listed };
    if (session.job_id) {
      const viewed = await this.getJobView(session.job_id);
      if (viewed.ok && viewed.job) return { ok: true, job: viewed.job, listed };
    }
    return { ok: listed.ok, job: null, listed, error: listed.ok ? null : listed.error };
  }

  async submitChat(input = {}) {
    const token = this.staffToken();
    if (!token) return { ok: false, code: 'NOT_BOOTSTRAPPED' };
    const pendingBefore = this.pendingSubmitSession();
    const fileState = pendingSubmitFileRestoreState(pendingBefore, input);
    const filesNeedReselect = fileState === 'unreselected';
    if (pendingBefore) {
      const prior = await this.reconcilePendingSubmit(pendingBefore);
      if (prior.job) {
        markSubmitSessionJob(this.submitStore, this.viewer.user_id, prior.job.job_id);
        const coreMatch = fingerprintSubmitIntentWithoutFiles(input)
          === fingerprintSubmitIntentWithoutFiles(pendingBefore.payload || {});
        const samePendingIntent = coreMatch && (fileState === 'restored' || fileState === 'none' || filesNeedReselect);
        if (isSettledSubmitJob(prior.job) && samePendingIntent) {
          this._rememberJob(prior.job);
          clearSubmitSession(this.submitStore, this.viewer.user_id);
          return {
            ok: true,
            replay: true,
            dispatched: false,
            job: prior.job,
          };
        }
      }
      if (filesNeedReselect) {
        return {
          ok: false,
          code: 'FILES_NEED_RESELECT',
          message: FILES_NEED_RESELECT_MESSAGE,
          ambiguous: true,
        };
      }
    }
    const identity = resolveSubmitIdentity({
      store: this.submitStore,
      userId: this.viewer.user_id,
      input,
    });
    const payload = { ...input, idempotency_key: identity.key };
    const reconciled = await this.reconcilePendingSubmit(identity.session);
    if (reconciled.job) {
      markSubmitSessionJob(this.submitStore, this.viewer.user_id, reconciled.job.job_id);
      if (isSettledSubmitJob(reconciled.job)) {
        this._rememberJob(reconciled.job);
        clearSubmitSession(this.submitStore, this.viewer.user_id);
        return {
          ok: true,
          replay: true,
          dispatched: false,
          job: reconciled.job,
        };
      }
    }

    let submitted;
    if (typeof this.flow.submitChat === 'function') {
      submitted = await this.flow.submitChat({
        token,
        ...payload,
      });
    } else {
      const created = await this.createJob(payload);
      if (!created.ok) {
        submitted = created;
      } else {
        const jobId = created.job.job_id;
        const urls = [];
        if (payload.url) urls.push(payload.url);
        for (const extra of Array.isArray(payload.urls) ? payload.urls : []) {
          if (extra && !urls.includes(extra)) urls.push(extra);
        }
        for (const attachUrl of urls) {
          const attached = await this.attachCompanyLink({
            job_id: jobId,
            url: attachUrl,
            metadata: payload.metadata,
            file_id: payload.file_id,
            size_bytes: payload.size_bytes,
          });
          if (!attached.ok) {
            submitted = { ...attached, job: created.job };
            break;
          }
        }
        if (!submitted) {
          const dispatched = await this.requestDispatch({
            job_id: jobId,
            idempotency_key: `${payload.idempotency_key}:dispatch`,
            file_id: payload.file_id || undefined,
            file_ids: payload.file_ids,
            expected_size_bytes: payload.size_bytes,
            url: payload.url,
            urls: payload.urls,
            files: payload.files,
          });
          const latest = await this.getJobView(jobId);
          submitted = {
            ...dispatched,
            job: latest.ok ? latest.job : created.job,
          };
        }
      }
    }

    if (submitted?.job?.job_id) {
      this._rememberJob(submitted.job);
      markSubmitSessionJob(this.submitStore, this.viewer.user_id, submitted.job.job_id);
    }
    if (submitted?.ok) {
      clearSubmitSession(this.submitStore, this.viewer.user_id);
      return submitted;
    }
    if (isAmbiguousSubmitFailure(submitted)) {
      const after = await this.reconcilePendingSubmit({
        ...identity.session,
        job_id: submitted?.job?.job_id || identity.session.job_id,
      });
      if (after.job && isSettledSubmitJob(after.job)) {
        this._rememberJob(after.job);
        clearSubmitSession(this.submitStore, this.viewer.user_id);
        return { ok: true, replay: true, dispatched: false, job: after.job };
      }
      return {
        ...(submitted || { ok: false, code: 'NETWORK', message: '送出結果不明' }),
        ambiguous: true,
        idempotency_key: identity.key,
      };
    }
    return submitted;
  }

  async attachCompanyLink({ job_id, url, metadata, file_id, size_bytes = 128 }) {
    const base = {
      token: this.staffToken(),
      job_id,
      url,
    };
    if (this.backendMode === 'gas') {
      return this.flow.attachAuthorizedCompanyLink({
        ...base,
        size_bytes: size_bytes === 128 ? undefined : size_bytes,
      });
    }
    const attached = await this.flow.attachAuthorizedCompanyLink({
      ...base,
      metadata,
      file_id,
      size_bytes,
    });
    if (attached.ok) {
      const viewed = attached.job
        ? { ok: true, job: attached.job }
        : await Promise.resolve(this.flow.getJobView(this.viewer?.user_id, job_id));
      const jobRef = viewed?.job;
      if (jobRef) this._rememberJob(jobRef);
    }
    return attached;
  }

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
    return this.flow.requestDispatch({
      token: this.staffToken(),
      job_id,
      idempotency_key,
      file_id,
      file_ids,
      url,
      urls,
      files,
      expected_size_bytes:
        this.backendMode === 'gas' && expected_size_bytes === undefined
          ? undefined
          : expected_size_bytes,
    });
  }

  async retryPendingChat({ job_id, url, urls, files, metadata, file_id, size_bytes } = {}) {
    const token = this.staffToken();
    if (!token) return { ok: false, code: 'NOT_BOOTSTRAPPED' };
    const jobId = String(job_id || '').trim();
    if (!jobId) return { ok: false, code: 'MISSING_JOB', message: '找不到要重送的工作' };
    const viewed = await this.getJobView(jobId);
    if (!viewed.ok) return viewed;
    if (String(viewed.job.status || '').toLowerCase() === 'revoked') {
      return { ok: false, code: 'JOB_REVOKED', message: '工作已撤銷', job: viewed.job };
    }
    if (isSettledSubmitJob(viewed.job)) {
      this._rememberJob(viewed.job);
      return { ok: true, replay: true, dispatched: false, job: viewed.job };
    }
    const attachUrls = [];
    const addUrl = (value) => {
      const next = String(value || '').trim();
      if (next && !attachUrls.includes(next)) attachUrls.push(next);
    };
    addUrl(url);
    for (const extra of Array.isArray(urls) ? urls : []) addUrl(extra);
    for (let i = 0; i < attachUrls.length; i++) {
      const attached = await this.attachCompanyLink({
        job_id: jobId,
        url: attachUrls[i],
        metadata,
        file_id: i === 0 ? file_id : undefined,
        size_bytes,
      });
      if (!attached.ok) return { ...attached, job: (await this.getJobView(jobId)).job };
    }
    if (Array.isArray(files) && files.length && typeof this.flow.uploadCompanyFile === 'function') {
      const usedRegisteredIds = new Set();
      let currentJob = viewed.job;
      for (const file of files) {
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
        const uploaded = await this.flow.uploadCompanyFile({
          token,
          job_id: jobId,
          filename: file.filename || file.name,
          mime: file.mime,
          size_bytes: file.size_bytes || file.size,
          file: file.file || file.blob,
          content_sha256: file.content_sha256,
          content_hash: file.content_hash,
        });
        if (!uploaded.ok) return { ...uploaded, job: (await this.getJobView(jobId)).job };
        const refreshed = await this.getJobView(jobId);
        if (refreshed.ok) currentJob = refreshed.job;
      }
    }
    const latestView = await this.getJobView(jobId);
    if (!latestView.ok) return latestView;
    if (isSettledSubmitJob(latestView.job)) {
      this._rememberJob(latestView.job);
      return { ok: true, replay: true, dispatched: false, job: latestView.job };
    }
    const approved = latestView.job.approved_input_file_id
      || (Array.isArray(latestView.job.input_file_ids) ? latestView.job.input_file_ids[0] : '');
    const dispatchKey = pendingRetryDispatchKey(latestView.job) || `pending-retry-${jobId}`;
    const dispatched = await this.requestDispatch({
      job_id: jobId,
      idempotency_key: dispatchKey,
      file_id: file_id || (!url && !(Array.isArray(urls) && urls.length) && !(Array.isArray(files) && files.length)
        ? (approved || undefined)
        : undefined),
      expected_size_bytes: size_bytes,
      url,
      urls,
      files,
    });
    const latest = await this.getJobView(jobId);
    if (latest.ok) this._rememberJob(latest.job);
    if (!dispatched.ok && latest.ok && isSettledSubmitJob(latest.job)
      && ['JOB_ALREADY_DONE', 'JOB_BUSY'].includes(String(dispatched.code || ''))) {
      return { ok: true, replay: true, dispatched: false, job: latest.job };
    }
    return {
      ...dispatched,
      job: latest.ok ? latest.job : latestView.job,
    };
  }

  async revokeJob(job_id) {
    return this.flow.revokeJob({ token: this.staffToken(), job_id });
  }

  getJobView(job_id, now_ms) {
    return Promise.resolve(this.flow.getJobView(this.viewer?.user_id, job_id, now_ms));
  }

  /**
   * @returns {Promise<{ ok: boolean, jobs: object[], error?: { code: string, message: string } }>}
   */
  async refreshJobViews(now_ms = Date.now()) {
    if (!this.viewer) {
      return { ok: false, jobs: [], error: { code: 'NO_VIEWER', message: '尚未登入' } };
    }
    if (typeof this.flow.listJobs === 'function') {
      const listed = await this.flow.listJobs(this.viewer.user_id, now_ms);
      if (listed.ok && Array.isArray(listed.jobs)) {
        this.jobs = listed.jobs;
        this.lastJobListError = null;
        return { ok: true, jobs: this.jobs };
      }
      const error = {
        code: listed.code || 'LIST_FAILED',
        message: listed.message || '無法載入工作清單',
      };
      this.lastJobListError = error;
      return { ok: false, jobs: this.jobs, error };
    }
    const next = [];
    for (const j of this.jobs) {
      const v =
        typeof this.flow.getJobView === 'function'
          ? await Promise.resolve(this.flow.getJobView(this.viewer.user_id, j.job_id, now_ms))
          : { ok: false };
      next.push(v.ok ? v.job : j);
    }
    this.jobs = next;
    this.lastJobListError = null;
    return { ok: true, jobs: this.jobs };
  }

  _rememberJob(job) {
    const idx = this.jobs.findIndex((j) => j.job_id === job.job_id);
    if (idx >= 0) this.jobs[idx] = job;
    else this.jobs.unshift(job);
  }

  retentionHint() {
    return {
      days: STAGING_RETENTION_DAYS,
      mark: 'pending_cleanup',
      deletes_formal_folder: false,
    };
  }
}