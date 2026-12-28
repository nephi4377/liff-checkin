/**
 * GB-92 權限二（Lv2）設計助理內部公務網頁 — 第一期合約（純函式、假資料／隔離測試用）
 * 對齊 SPEC/GB-92_LV2_ASSISTANT_WEB_PHASE1.md
 */

export const GB92_TASK_ID = 'gb-lv2-assistant-web-20261228';
export const GB92_BRIDGE_AGENT_DOT = 'agt_dot';

/** Checkin「權限」欄：2＝一般（本專案稱 Lv2／權限二） */
export const LV2_PERMISSION = 2;

export const LV2_ALLOWED_ACTIONS = Object.freeze([
  'doc_search_internal',
  'doc_summarize',
  'format_cleanup',
  'draft_proposal',
  'confirm_pending_data',
  'job_submit',
  'job_list_own',
  'job_get_own',
  'dropbox_staging_upload',
  'dropbox_link_existing',
]);

export const LV2_FORBIDDEN_ACTIONS = Object.freeze([
  'pii_export',
  'payroll_read',
  'hr_sensitive_read',
  'external_send',
  'batch_overwrite',
  'delete_production_file',
  'permission_change',
  'deploy',
  'bridge_binary_attach',
  'dot_admin_token',
  'full_kb_unscoped',
]);

const FORBIDDEN_SET = new Set(LV2_FORBIDDEN_ACTIONS);

const BINARY_KEY_HINTS = /^(attachment|attachments|file_bytes|binary|blob|content_base64|data_url|image_data)$/i;
const DATA_URL_RE = /^data:[^;]+;base64,/i;
const BASE64_BLOB_RE = /^[A-Za-z0-9+/=\s]{200,}$/;

/**
 * @param {number} permission Checkin permission 1–5
 * @param {string} action
 * @returns {{ ok: boolean, code?: string, message?: string }}
 */
export function assertLv2PermissionForAction(permission, action) {
  const perm = Number(permission);
  const act = String(action || '').trim();
  if (!act) {
    return { ok: false, code: 'INVALID_ACTION', message: '缺少 action' };
  }
  if (FORBIDDEN_SET.has(act)) {
    return { ok: false, code: 'LV2_FORBIDDEN', message: '權限二不可執行此操作' };
  }
  if (perm < LV2_PERMISSION) {
    return { ok: false, code: 'PERMISSION_TOO_LOW', message: '權限不足（需權限 ≥ 2）' };
  }
  if (perm > LV2_PERMISSION && LV2_ALLOWED_ACTIONS.includes(act)) {
    return { ok: true };
  }
  if (perm === LV2_PERMISSION && LV2_ALLOWED_ACTIONS.includes(act)) {
    return { ok: true };
  }
  if (perm === LV2_PERMISSION) {
    return { ok: false, code: 'LV2_SCOPE', message: '權限二不在本期允許清單' };
  }
  return { ok: true };
}

/**
 * 溝通橋 payload：禁止 binary／base64／data URL（遞迴掃描）
 * @returns {{ ok: boolean, code?: string, path?: string, message?: string }}
 */
export function scanBridgePayloadForForbiddenBinary(value, path = '$') {
  if (value == null) return { ok: true };
  if (typeof value === 'string') {
    const s = value.trim();
    if (DATA_URL_RE.test(s)) {
      return { ok: false, code: 'BRIDGE_BINARY_FORBIDDEN', path, message: '溝通橋不可帶 data URL' };
    }
    if (s.length >= 200 && BASE64_BLOB_RE.test(s)) {
      return { ok: false, code: 'BRIDGE_BINARY_FORBIDDEN', path, message: '溝通橋不可帶疑似 base64 內容' };
    }
    return { ok: true };
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const sub = scanBridgePayloadForForbiddenBinary(value[i], `${path}[${i}]`);
      if (!sub.ok) return sub;
    }
    return { ok: true };
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (BINARY_KEY_HINTS.test(k)) {
        return { ok: false, code: 'BRIDGE_BINARY_FORBIDDEN', path: `${path}.${k}`, message: '溝通橋不可帶二進位欄位' };
      }
      const sub = scanBridgePayloadForForbiddenBinary(v, `${path}.${k}`);
      if (!sub.ok) return sub;
    }
    return { ok: true };
  }
  return { ok: true };
}

/**
 * 組裝允許的溝通橋工作提交（僅文字、編號、受控連結、中繼資料）
 */
export function buildBridgeJobSubmitPayload(input) {
  const jobId = String(input.job_id || '').trim();
  const idempotencyKey = String(input.idempotency_key || '').trim();
  const instruction = String(input.instruction_text || '').trim();
  const links = Array.isArray(input.controlled_links) ? input.controlled_links : [];
  if (!jobId) return { ok: false, code: 'INVALID_ARGUMENT', message: '缺少 job_id' };
  if (!idempotencyKey) return { ok: false, code: 'INVALID_ARGUMENT', message: '缺少 idempotency_key' };
  if (!instruction) return { ok: false, code: 'INVALID_ARGUMENT', message: '缺少 instruction_text' };
  const payload = {
    task_ref: GB92_TASK_ID,
    job_id: jobId,
    idempotency_key: idempotencyKey,
    instruction_text: instruction,
    controlled_links: links.map((l) => ({
      kind: String(l.kind || 'dropbox'),
      file_id: l.file_id ? String(l.file_id) : undefined,
      url: l.url ? String(l.url) : undefined,
      label: l.label ? String(l.label) : undefined,
    })),
    bridge_agent: { agent_id: GB92_BRIDGE_AGENT_DOT, display_name: 'Dot' },
  };
  const scan = scanBridgePayloadForForbiddenBinary(payload);
  if (!scan.ok) return scan;
  return { ok: true, payload };
}

/**
 * Dropbox 直傳後驗證閘門（fail-closed）：未完成驗證不得派工
 */
export function validateUploadVerificationGate(ctx) {
  const jobId = String(ctx.job_id || '').trim();
  const fileId = String(ctx.file_id || '').trim();
  const sizeBytes = Number(ctx.size_bytes);
  const status = String(ctx.upload_status || '').trim().toLowerCase();
  const ownerUserId = String(ctx.owner_user_id || '').trim();
  const uploaderUserId = String(ctx.uploader_user_id || '').trim();
  const permissionVerified = !!ctx.permission_verified;

  if (!jobId) return gateFail('MISSING_JOB_ID', '缺少工作編號');
  if (!fileId || !fileId.startsWith('id:')) return gateFail('INVALID_FILE_ID', '檔案 ID 無效');
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return gateFail('INVALID_SIZE', '檔案大小未驗證');
  if (status !== 'complete') return gateFail('UPLOAD_INCOMPLETE', '上傳未完成');
  if (!ownerUserId || !uploaderUserId) return gateFail('MISSING_USER', '缺少身分');
  if (ownerUserId !== uploaderUserId) return gateFail('OWNER_MISMATCH', '上傳者與目錄擁有者不符');
  if (!permissionVerified) return gateFail('PERMISSION_UNVERIFIED', '權限無法核實');
  return { ok: true, dispatch_allowed: true };
}

function gateFail(code, message) {
  return { ok: false, code, message, dispatch_allowed: false };
}

/**
 * 去重／防重派（對齊 bridge idempotency 語意）
 */
export function evaluateIdempotencySubmit({ idempotencyKey, priorRecord, payloadHash, actorId }) {
  const key = String(idempotencyKey || '').trim();
  if (!key) return { ok: false, code: 'MISSING_IDEMPOTENCY', message: '缺少 idempotency_key' };
  if (!priorRecord) return { ok: true, mode: 'create' };
  const prevHash = String(priorRecord.payload_hash || '');
  const prevActor = String(priorRecord.actor_id || '');
  if (prevHash && prevHash !== payloadHash) {
    return { ok: false, code: 'IDEMPOTENCY_CONFLICT', message: 'idempotency_key 已用於不同內容' };
  }
  if (prevActor && prevActor !== actorId) {
    return { ok: false, code: 'IDEMPOTENCY_CONFLICT', message: 'idempotency_key 已用於不同操作者' };
  }
  return { ok: true, mode: 'replay', item: priorRecord.item || null };
}

/** 員工只能讀自己的工作（fail-closed） */
export function assertJobScopedToUser(job, viewerUserId) {
  if (!job || typeof job !== 'object') {
    return { ok: false, code: 'NOT_FOUND', message: '找不到工作' };
  }
  const owner = String(job.requester_user_id || job.owner_user_id || '').trim();
  const viewer = String(viewerUserId || '').trim();
  if (!owner || !viewer || owner !== viewer) {
    return { ok: false, code: 'SCOPE_DENIED', message: '只能查詢自己的工作' };
  }
  return { ok: true };
}