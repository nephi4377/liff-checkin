/**
 * GB-92 每筆工作獨立附件狀態（禁止單一全域 lastFileId 跨工作共用）
 */

export const MSG_REATTACH_INPUT_ZH =
  '此工作尚未登錄連結，請重新貼上公司 Dropbox 連結後再送出。';

/**
 * @param {object|null|undefined} job
 * @returns {string}
 */
export function resolveApprovedInputFileId(job) {
  const explicit = String(job?.approved_input_file_id || '').trim();
  if (explicit) return explicit;
  const ids = Array.isArray(job?.input_file_ids) ? job.input_file_ids : [];
  for (let i = ids.length - 1; i >= 0; i -= 1) {
    const id = String(ids[i] || '').trim();
    if (id) return id;
  }
  return '';
}

/**
 * 依工作快取已核准 file_id；永遠以該筆 job 的 API 欄位為準，不跨 job 沿用。
 */
export function createPerJobAttachFileStore() {
  /** @type {Map<string, string>} */
  const byJob = new Map();

  return {
    remember(jobId, fileId) {
      const jid = String(jobId || '').trim();
      const fid = String(fileId || '').trim();
      if (jid && fid) byJob.set(jid, fid);
    },
    forget(jobId) {
      byJob.delete(String(jobId || '').trim());
    },
    /**
     * @param {object|null|undefined} job
     * @returns {string}
     */
    syncFromJob(job) {
      const jid = String(job?.job_id || '').trim();
      if (!jid) return '';
      const approved = resolveApprovedInputFileId(job);
      if (approved) {
        byJob.set(jid, approved);
        return approved;
      }
      byJob.delete(jid);
      return '';
    },
    /**
     * @param {string|null|undefined} jobId
     * @param {object|null|undefined} [job]
     * @returns {string}
     */
    getForJob(jobId, job) {
      const jid = String(jobId || '').trim();
      const fromJob = job ? resolveApprovedInputFileId(job) : '';
      if (fromJob) {
        if (jid) byJob.set(jid, fromJob);
        return fromJob;
      }
      if (jid) byJob.delete(jid);
      return '';
    },
    /**
     * @param {object[]} jobs
     */
    syncAllFromJobs(jobs) {
      const seen = new Set();
      for (const job of jobs || []) {
        const jid = String(job?.job_id || '').trim();
        if (!jid) continue;
        seen.add(jid);
        this.syncFromJob(job);
      }
      for (const key of [...byJob.keys()]) {
        if (!seen.has(key)) byJob.delete(key);
      }
    },
  };
}