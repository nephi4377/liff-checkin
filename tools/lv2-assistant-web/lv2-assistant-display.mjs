/**
 * GB-92 Lv2 助理 — UI 顯示（繁中）；API／data-* 仍用英文枚舉。
 */
import {
  buildDropboxHomeHref,
  DROPBOX_HOME_ACCESS_NOTE_ZH,
  normalizeCompanyDropboxPath,
} from './lv2-assistant-dropbox-home.mjs';
import { resolveApprovedInputFileId } from './lv2-assistant-attach-state.mjs';

export const LV2_TASK_TYPE_LABELS_ZH = Object.freeze({
  doc_search_internal: '內部文件搜尋',
  doc_summarize: '文件摘要',
  format_cleanup: '格式整理',
  draft_proposal: '草擬提案',
  confirm_pending_data: '待確認資料核對',
});

/** @typedef {'awaiting_link'|'link_logged'|'processing'|'done'|'failed'|'revoked'|'timed_out'} Lv2UiBucket */

/**
 * @param {object} job
 * @returns {{ bucket: Lv2UiBucket, labelZh: string, dataStatus: string }}
 */
export function resolveLv2JobUiStatus(job) {
  const status = String(job?.status || '').toLowerCase();
  const hasInput = Array.isArray(job?.input_file_ids) && job.input_file_ids.length > 0;

  if (status === 'revoked') {
    return { bucket: 'revoked', labelZh: '已撤銷', dataStatus: 'revoked' };
  }
  if (status === 'failed') {
    return { bucket: 'failed', labelZh: '執行失敗', dataStatus: 'failed' };
  }
  if (status === 'timed_out') {
    return { bucket: 'timed_out', labelZh: '處理逾時', dataStatus: 'timed_out' };
  }
  if (status === 'done') {
    return { bucket: 'done', labelZh: '完成', dataStatus: 'done' };
  }
  if (status === 'processing') {
    return { bucket: 'processing', labelZh: '處理中', dataStatus: 'processing' };
  }
  if (status === 'awaiting_upload' && hasInput) {
    return { bucket: 'link_logged', labelZh: '已登錄待送出', dataStatus: 'awaiting_upload' };
  }
  return { bucket: 'awaiting_link', labelZh: '待送出', dataStatus: 'awaiting_upload' };
}

export function taskTypeLabelZh(taskType) {
  const key = String(taskType || '').trim();
  return LV2_TASK_TYPE_LABELS_ZH[key] || key || '—';
}

const TAIPEI_TZ = 'Asia/Taipei';

export function formatTaipeiDateTime(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '—';
  return new Intl.DateTimeFormat('zh-TW', {
    timeZone: TAIPEI_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(n));
}

/**
 * 僅用於 UI 顯示 href：移除權限類 query（含 rlkey），不寫回後端。
 * 正式開檔靠後端已解析的 file_id／受控預覽，不依賴頁面上帶 rlkey 的分享連結。
 */
export function sanitizeDropboxHref(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(raw);
    for (const key of [...u.searchParams.keys()]) {
      if (/^(token|access_token|auth|key|rlkey)$/i.test(key)) {
        u.searchParams.delete(key);
      }
    }
    return u.toString();
  } catch (e) {
    return raw.split('?')[0] || raw;
  }
}

export function jobIsRevoked(job) {
  const s = String(job?.status || '').toLowerCase();
  return s === 'revoked' || job?.revoked_at_ms != null;
}

const LV2_TERMINAL_STATUSES = Object.freeze(['done', 'failed', 'revoked', 'timed_out']);

export function jobIsTerminalStatus(job) {
  const s = String(job?.status || '').toLowerCase();
  return LV2_TERMINAL_STATUSES.includes(s) || jobIsRevoked(job);
}

/** 終態或處理中：不可再登錄連結／送出派工 */
export function jobBlocksAttachActions(job) {
  if (!job) return false;
  const s = String(job.status || '').toLowerCase();
  if (jobIsRevoked(job)) return true;
  if (s === 'processing' || jobIsTerminalStatus(job)) return true;
  return false;
}

/** 終態：撤銷亦不可再點 */
export function jobBlocksRevokeAction(job) {
  if (!job) return false;
  return jobIsTerminalStatus(job);
}

export function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

/** 僅允許 harness 隔離預覽頁，不可當成真實 Dropbox 分享連結 */
export function isIsolatedSynthDropboxPreviewHref(href) {
  const raw = String(href || '').trim();
  if (!raw) return false;
  return /synth-dropbox-preview\.html/i.test(raw);
}

export function resolveJobInputFileIds(job) {
  const ids = Array.isArray(job?.input_file_ids)
    ? job.input_file_ids.map((x) => String(x).trim()).filter(Boolean)
    : [];
  return ids;
}

export { resolveApprovedInputFileId };

const INPUT_DROPBOX_ACCESS_NOTE_ZH =
  '開檔要靠公司已授權的位置。';

const EMPLOYEE_TECHNICAL_RE =
  /job_id|冪等|idempotency|payload_hash|task_type|file_id|metadata|LIFF|liff_id_token|\btoken\b|\bAPI\b|Dropbox|Bridge|Lv2|Dot|processing|timed_out|revoked|awaiting_upload|CLIENT_SIM|PERMISSION_|AUTH|NETWORK|TIMEOUT|GAS_|rlkey|憑證|模擬登入|伺服器查證|工作編號|≥\s*\d/i;

export function employeeFacingText(message, fallback = '這次沒有完成。請再試一次。') {
  const text = String(message || '').trim();
  if (!text) return fallback;
  if (/^[A-Z][A-Z0-9_]+$/.test(text)) return fallback;
  if (text === '這個檔案太大，請改貼 Dropbox 連結') return text;
  if (text === '現在無法附上這個檔案，請改貼 Dropbox 連結') return text;
  if (EMPLOYEE_TECHNICAL_RE.test(text)) {
    if (/登入|過期|身分|驗證/.test(text)) return '登入已過期，請重新整理主控台或重新登入。';
    return fallback;
  }
  return text;
}

/**
 * @param {object} job
 * @param {{ buildInputPreviewUrl?: (job: object) => string, buildResultPreviewUrl?: (job: object, link: object) => string }} [opts]
 */
export function resolveJobLinkHrefs(job, opts = {}) {
  const inputFileIds = resolveJobInputFileIds(job);
  let inputPreviewHref = '';
  if (typeof opts.buildInputPreviewUrl === 'function') {
    const candidate = String(opts.buildInputPreviewUrl(job) || '').trim();
    if (isIsolatedSynthDropboxPreviewHref(candidate)) inputPreviewHref = candidate;
  }
  const results = Array.isArray(job?.result_links) ? job.result_links : [];
  const resultHrefs = [];
  const resultFileRefs = [];
  const defaultOutPath = normalizeCompanyDropboxPath(job?.output_dropbox_path);
  results.forEach((link, i) => {
    const homePath =
      normalizeCompanyDropboxPath(link?.dropbox_path) ||
      defaultOutPath;
    const homeHref = buildDropboxHomeHref(homePath);
    if (homeHref) {
      resultHrefs.push({ label: i === 0 ? '開啟成果' : `開啟成果 ${i + 1}`, href: homeHref });
      return;
    }
    const label = `成果連結 ${i + 1}`;
    if (link?.preview_url && isIsolatedSynthDropboxPreviewHref(link.preview_url)) {
      resultHrefs.push({ label, href: link.preview_url });
      return;
    }
    if (typeof opts.buildResultPreviewUrl === 'function') {
      const built = String(opts.buildResultPreviewUrl(job, link) || '').trim();
      if (isIsolatedSynthDropboxPreviewHref(built)) {
        resultHrefs.push({ label, href: built });
        return;
      }
    }
    const fid = String(link?.file_id || '').trim();
    if (fid) resultFileRefs.push({ label, file_id: fid });
  });
  if (!resultHrefs.length && defaultOutPath && String(job?.status || '').toLowerCase() === 'done') {
    const href = buildDropboxHomeHref(defaultOutPath);
    if (href) resultHrefs.push({ label: '開啟成果', href });
  }
  const resultAccessNoteZh = resultHrefs.some((h) => h.href.includes('dropbox.com/home'))
    ? DROPBOX_HOME_ACCESS_NOTE_ZH
    : '';
  return {
    inputFileIds,
    inputPreviewHref,
    inputAccessNoteZh: INPUT_DROPBOX_ACCESS_NOTE_ZH,
    resultHrefs,
    resultFileRefs,
    resultAccessNoteZh,
  };
}

export function buildJobStatusMessage(job) {
  const status = String(job?.status || '').toLowerCase();
  if (status === 'revoked') return job?.revoke_reason || job?.error_message || '工作已撤銷';
  if (status === 'failed') return job?.error_message || '處理失敗';
  if (status === 'timed_out') return job?.error_message || '處理逾時';
  return '';
}