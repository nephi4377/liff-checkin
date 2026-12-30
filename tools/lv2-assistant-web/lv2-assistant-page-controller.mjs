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

const SYNTH_PROJECTS_BY_USER = {
  __default: ['PRJ-SYNTH-001'],
};

export function resolveSyntheticProjects(userId, extra = []) {
  const base = SYNTH_PROJECTS_BY_USER[userId] || SYNTH_PROJECTS_BY_USER.__default;
  return [...new Set([...base, ...(extra || [])])];
}

export class Lv2AssistantPageController {
  constructor() {
    this.flow = createInMemoryLv2Flow();
    this.viewer = null;
    this.jobs = [];
  }

  assertBrowserSafe(storageSnapshot = {}) {
    return scanBrowserStorageForForbiddenCredentials(storageSnapshot);
  }

  bootstrapFromHubProfile(profile) {
    const perm = normalizeEmployeePermission(profile?.permission);
    if (!perm.ok || perm.permission < 2) {
      return { ok: false, code: 'PERMISSION_TOO_LOW', message: '權限須 ≥ 2' };
    }
    const userId = String(profile?.user_id || profile?.userId || '').trim();
    if (!userId) {
      return { ok: false, code: 'MISSING_USER', message: '缺少員工身分' };
    }
    const credentialScan = this.assertBrowserSafe(profile?.storage_snapshot || {});
    if (!credentialScan.ok) return credentialScan;
    const projects = resolveSyntheticProjects(userId, profile?.authorized_project_ids);
    this.flow.seedCaseAuth(userId, projects);
    this.viewer = {
      user_id: userId,
      permission: perm.permission,
      display_name: String(profile?.display_name || '員工'),
      authorized_project_ids: projects,
    };
    return { ok: true, viewer: this.viewer, task_types: GB92_TASK_TYPES };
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

  async createJob({ idempotency_key, instruction_text, task_type, project_id }) {
    const token = this.staffToken();
    if (!token) return { ok: false, code: 'NOT_BOOTSTRAPPED' };
    const created = await this.flow.createJob({
      token,
      idempotency_key,
      instruction_text,
      task_type,
      project_id: project_id || this.viewer.authorized_project_ids[0],
    });
    if (created.ok && created.job) this._rememberJob(created.job);
    return created;
  }

  async attachCompanyLink({ job_id, url, metadata, file_id, size_bytes = 128 }) {
    return this.flow.attachAuthorizedCompanyLink({
      token: this.staffToken(),
      job_id,
      url,
      metadata,
      file_id,
      size_bytes,
    });
  }

  async requestDispatch({ job_id, idempotency_key, file_id, expected_size_bytes }) {
    return this.flow.requestDispatch({
      token: this.staffToken(),
      job_id,
      idempotency_key,
      file_id,
      expected_size_bytes,
    });
  }

  revokeJob(job_id) {
    return this.flow.revokeJob({ token: this.staffToken(), job_id });
  }

  getJobView(job_id, now_ms) {
    return this.flow.getJobView(this.viewer?.user_id, job_id, now_ms);
  }

  refreshJobViews(now_ms = Date.now()) {
    if (!this.viewer) return [];
    this.jobs = this.jobs.map((j) => {
      const v = this.flow.getJobView(this.viewer.user_id, j.job_id, now_ms);
      return v.ok ? v.job : j;
    });
    return this.jobs;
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