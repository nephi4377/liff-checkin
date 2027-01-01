/**
 * GB-92 權限二（Lv2）設計助理 — 第一期合約（假資料／隔離測試）
 */

export const GB92_TASK_ID = 'gb-lv2-assistant-web-20261228';
export const GB92_BRIDGE_AGENT_DOT = 'agt_dot';
export const LV2_PERMISSION = 2;
/** 工作暫存區保留天數；到期僅標記待清，不自動刪正式案件資料夾 */
export const STAGING_RETENTION_DAYS = 30;
/** 第一期候選：檔案只接受後端查核過的公司 Dropbox 連結（不開瀏覽器直傳／upload_session） */
export const PHASE1_ATTACHMENT_POLICY = 'authorized_company_link_only';
/** 派工後處理逾時（合約預設；正式秒數見 SPEC 待確認） */
export const JOB_PROCESSING_TIMEOUT_MS_DEFAULT = 24 * 60 * 60 * 1000;
/** 正式案／工作授權來源：權限 ≥2 可選進行中案件 */
export const FORMAL_CASE_AUTHORITY_SOURCE =
  'lv2_permission_ge_2_active_cases';
export const LV2_UNSPECIFIED_PROJECT_ID = 'unspecified';
export const LV2_UNSPECIFIED_PROJECT_NAME = '未指定案件';

export function isLv2UnspecifiedProjectId(projectId) {
  const id = String(projectId || '').trim();
  return !id || id === LV2_UNSPECIFIED_PROJECT_ID;
}
const MS_PER_DAY = 86_400_000;

const BROWSER_FORBIDDEN_CREDENTIAL_KEYS = [
  'dropbox_access_token',
  'dropbox_refresh_token',
  'dropbox_app_secret',
  'dropbox_app_key',
  'company_dropbox_service_token',
  'dropbox_team_token',
  'oauth_token',
  'refresh_token',
];

export const LV2_ALLOWED_ACTIONS = Object.freeze([
  'doc_search_internal',
  'doc_summarize',
  'format_cleanup',
  'draft_proposal',
  'confirm_pending_data',
  'job_create',
  'job_request_dispatch',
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
const ALLOWED_SET = new Set(LV2_ALLOWED_ACTIONS);

const BINARY_KEY_HINTS = /^(attachment|attachments|file_bytes|binary|blob|content_base64|data_url|image_data)$/i;
const DATA_URL_RE = /data:[^;]+;base64,/i;
const BASE64_BLOB_RE = /[A-Za-z0-9+/]{80,}={0,2}/;
const SHORT_BASE64_RE = /[A-Za-z0-9+/]{40,}={0,2}/;

const BRIDGE_INPUT_ALLOWED_KEYS = new Set([
  'job_id',
  'idempotency_key',
  'instruction_text',
  'controlled_links',
  'task_type',
  'project_id',
  'project_name',
  'requester_name',
  'requester_user_id',
  'case_auth_verified',
  'case_authority_source',
  'case_unspecified',
  'parent_job_id',
]);

export const GB92_TASK_TYPES = Object.freeze([
  'doc_search_internal',
  'doc_summarize',
  'format_cleanup',
  'draft_proposal',
  'confirm_pending_data',
]);

const CONTROLLED_LINK_ALLOWED_KEYS = new Set(['kind', 'file_id', 'url', 'label']);

const INSTRUCTION_FORBIDDEN_PATTERNS = [
  { re: /個資|身分證|健保卡|護照號/, code: 'INSTRUCTION_FORBIDDEN', message: '不可要求處理個資' },
  { re: /薪資|薪水|發薪|匯款帳號|薪資條/, code: 'INSTRUCTION_FORBIDDEN', message: '不可要求財務／薪資敏感資料' },
  { re: /人事考核|離職原因|勞健保調整|解雇/, code: 'INSTRUCTION_FORBIDDEN', message: '不可要求人事敏感資料' },
  { re: /寄給客戶|傳給廠商|發到 LINE|對外email|對外 e-?mail/, code: 'INSTRUCTION_FORBIDDEN', message: '不可要求對外傳送' },
  { re: /刪除正式|清空資料庫|批次覆寫|改權限|部署上線/, code: 'INSTRUCTION_FORBIDDEN', message: '不可要求刪除／覆寫／部署類操作' },
];

/**
 * @returns {{ ok: boolean, permission?: number, code?: string, message?: string }}
 */
export function normalizeEmployeePermission(permission) {
  const n = Number(permission);
  if (!Number.isFinite(n) || Math.floor(n) !== n) {
    return { ok: false, code: 'INVALID_PERMISSION', message: '權限值無效' };
  }
  if (n < 1 || n > 5) {
    return { ok: false, code: 'INVALID_PERMISSION', message: '權限值須為 1–5' };
  }
  return { ok: true, permission: n };
}

/**
 * 本通道 API：權限 ≥2 才可呼叫；動作必須在允許清單（高權限員工亦同，不另開管理動作）。
 */
export function assertLv2PermissionForAction(permission, action) {
  const norm = normalizeEmployeePermission(permission);
  if (!norm.ok) return norm;
  const perm = norm.permission;
  const act = String(action || '').trim();
  if (!act) return { ok: false, code: 'INVALID_ACTION', message: '缺少 action' };
  if (FORBIDDEN_SET.has(act)) {
    return { ok: false, code: 'LV2_FORBIDDEN', message: '此操作在本通道禁止' };
  }
  if (perm < LV2_PERMISSION) {
    return { ok: false, code: 'PERMISSION_TOO_LOW', message: '權限不足（需權限 ≥ 2）' };
  }
  if (!ALLOWED_SET.has(act)) {
    return { ok: false, code: 'UNKNOWN_ACTION', message: '不在本期允許清單' };
  }
  return { ok: true };
}

export function scanTextForEmbeddedBinary(text) {
  const s = String(text || '');
  if (!s) return { ok: true };
  if (DATA_URL_RE.test(s)) {
    return { ok: false, code: 'EMBEDDED_BINARY', message: '文字不可嵌入 data URL' };
  }
  if (SHORT_BASE64_RE.test(s) && BASE64_BLOB_RE.test(s)) {
    return { ok: false, code: 'EMBEDDED_BINARY', message: '文字不可嵌入疑似 base64 內容' };
  }
  return { ok: true };
}

export function scanInstructionForForbiddenRequests(instructionText) {
  const s = String(instructionText || '').trim();
  if (!s) return { ok: false, code: 'INVALID_ARGUMENT', message: '缺少說明文字' };
  for (const rule of INSTRUCTION_FORBIDDEN_PATTERNS) {
    if (rule.re.test(s)) {
      return { ok: false, code: rule.code, message: rule.message };
    }
  }
  const embedded = scanTextForEmbeddedBinary(s);
  if (!embedded.ok) return embedded;
  return { ok: true };
}

export function scanBridgePayloadForForbiddenBinary(value, path = '$') {
  if (value == null) return { ok: true };
  if (typeof value === 'string') {
    return scanTextForEmbeddedBinary(value).ok
      ? { ok: true }
      : { ok: false, code: 'BRIDGE_BINARY_FORBIDDEN', path, message: '溝通橋不可帶嵌入二進位內容' };
  }
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return { ok: false, code: 'BRIDGE_BINARY_FORBIDDEN', path, message: '溝通橋不可帶二進位物件' };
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

function rejectUnknownBridgeInputKeys(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, code: 'INVALID_ARGUMENT', message: '輸入須為物件' };
  }
  for (const key of Object.keys(input)) {
    if (BINARY_KEY_HINTS.test(key)) {
      return { ok: false, code: 'BRIDGE_BINARY_FORBIDDEN', message: '不可夾帶附件欄位' };
    }
    if (!BRIDGE_INPUT_ALLOWED_KEYS.has(key)) {
      return { ok: false, code: 'UNKNOWN_FIELD', message: `不允許的欄位：${key}` };
    }
  }
  return { ok: true };
}

export function buildBridgeJobSubmitPayload(input) {
  const keyCheck = rejectUnknownBridgeInputKeys(input);
  if (!keyCheck.ok) return keyCheck;
  const jobId = String(input.job_id || '').trim();
  const idempotencyKey = String(input.idempotency_key || '').trim();
  const instruction = String(input.instruction_text || '').trim();
  const links = Array.isArray(input.controlled_links) ? input.controlled_links : [];
  if (!jobId) return { ok: false, code: 'INVALID_ARGUMENT', message: '缺少 job_id' };
  if (!idempotencyKey) return { ok: false, code: 'INVALID_ARGUMENT', message: '缺少 idempotency_key' };
  const instrCheck = scanInstructionForForbiddenRequests(instruction);
  if (!instrCheck.ok) return instrCheck;
  const taskType = String(input.task_type || '').trim();
  if (!GB92_TASK_TYPES.includes(taskType)) {
    return { ok: false, code: 'INVALID_TASK_TYPE', message: '缺少或無效的 task_type' };
  }
  for (const l of links) {
    if (!l || typeof l !== 'object') return { ok: false, code: 'INVALID_ARGUMENT', message: '連結格式錯誤' };
    const linkKeys = rejectUnknownControlledLinkKeys(l);
    if (!linkKeys.ok) return linkKeys;
    const urlCheck = validateControlledDropboxReference({ file_id: l.file_id, url: l.url });
    if (!urlCheck.ok) return urlCheck;
    if (l.url && l.metadata) {
      const metaCheck = evaluateSharedLinkMetadata(l.metadata);
      if (!metaCheck.ok) return metaCheck;
    } else if (l.url && !l.file_id) {
      return { ok: false, code: 'LINK_METADATA_REQUIRED', message: '分享連結須附後端查詢之 metadata' };
    }
  }
  const payload = {
    task_ref: GB92_TASK_ID,
    job_id: jobId,
    idempotency_key: idempotencyKey,
    task_type: taskType,
    instruction_text: instruction,
    project_id: String(input.project_id || '').trim() || LV2_UNSPECIFIED_PROJECT_ID,
    project_name: String(input.project_name || '').trim()
      || (isLv2UnspecifiedProjectId(input.project_id) ? LV2_UNSPECIFIED_PROJECT_NAME : ''),
    requester_name: String(input.requester_name || '').trim(),
    requester_user_id: String(input.requester_user_id || '').trim(),
    case_auth_verified: input.case_auth_verified === true,
    case_authority_source: String(input.case_authority_source || '').trim(),
    case_unspecified: isLv2UnspecifiedProjectId(input.project_id) || input.case_unspecified === true,
    parent_job_id: input.parent_job_id ? String(input.parent_job_id).trim() : undefined,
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

function rejectUnknownControlledLinkKeys(link) {
  for (const key of Object.keys(link)) {
    if (key === 'metadata') continue;
    if (!CONTROLLED_LINK_ALLOWED_KEYS.has(key)) {
      return { ok: false, code: 'UNKNOWN_FIELD', message: `連結物件不允許欄位：${key}` };
    }
  }
  return { ok: true };
}

/**
 * 受控連結以 file_id 為主；URL 不可單獨視為受控（rlkey／scl 仍可能是公開分享）。
 */
export function validateControlledDropboxReference(ref) {
  const url = String(ref?.url || '').trim();
  const fileId = String(ref?.file_id || '').trim();
  if (fileId && !fileId.startsWith('id:')) {
    return { ok: false, code: 'INVALID_FILE_ID', message: 'file_id 格式無效' };
  }
  if (fileId) return { ok: true };
  if (!url) return { ok: false, code: 'FILE_ID_REQUIRED', message: '須提供 file_id' };
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, code: 'INVALID_LINK', message: '連結格式無效' };
  }
  const host = parsed.hostname.toLowerCase();
  const isDropboxHost =
    host === 'dropbox.com' || host.endsWith('.dropbox.com') || host.endsWith('.dropboxusercontent.com');
  if (!isDropboxHost) {
    return { ok: false, code: 'INVALID_LINK', message: '請貼公司檔案連結' };
  }
  if (host.includes('dropboxusercontent.com') && parsed.searchParams.get('dl') === '1') {
    return { ok: false, code: 'PUBLIC_LINK_FORBIDDEN', message: '不可使用匿名公開下載連結' };
  }
  return { ok: false, code: 'FILE_ID_REQUIRED', message: '分享連結須由後端換成 file_id 並查 metadata' };
}

/**
 * 後端呼叫 sharing/get_shared_link_metadata 的結果（假資料／合約）
 * @param {{ resolved?: boolean, link_permissions?: { requested_visibility?: { '.tag'?: string } } }} metadata
 */
export function evaluateSharedLinkMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object') {
    return { ok: false, code: 'LINK_METADATA_MISSING', message: '查不到分享設定' };
  }
  if (metadata.resolved === false) {
    return { ok: false, code: 'LINK_METADATA_MISSING', message: '查不到分享設定' };
  }
  const tag = String(
    metadata.link_permissions?.requested_visibility?.['.tag']
      || metadata.link_permissions?.requested_visibility
      || metadata.visibility
      || '',
  ).toLowerCase();
  if (!tag || tag === 'public' || tag === 'anyone') {
    return { ok: false, code: 'PUBLIC_LINK_FORBIDDEN', message: '拒絕公開或無法確認之分享連結' };
  }
  return { ok: true };
}

/**
 * 逐案授權：後端依已核實員工身分＋授權清單核對（不依員工個人 Dropbox 綁定）。
 * @param {{ employee_user_id?: string, project_id?: string, authorized_project_ids?: string[] }} ctx
 */
export function assertEmployeeCaseAuthorization(ctx) {
  const employeeUserId = String(ctx?.employee_user_id || '').trim();
  const projectId = String(ctx?.project_id || '').trim();
  const list = Array.isArray(ctx?.authorized_project_ids) ? ctx.authorized_project_ids : [];
  if (!employeeUserId) {
    return { ok: false, code: 'MISSING_USER', message: '缺少員工身分' };
  }
  if (isLv2UnspecifiedProjectId(projectId)) {
    if (ctx?.allow_unspecified === true) {
      return { ok: true, project_id: LV2_UNSPECIFIED_PROJECT_ID, case_unspecified: true };
    }
    return { ok: false, code: 'MISSING_PROJECT', message: '缺少案件編號' };
  }
  if (!list.includes(projectId)) {
    return { ok: false, code: 'CASE_AUTH_DENIED', message: '未獲此案件授權' };
  }
  return { ok: true, project_id: projectId };
}

/**
 * @deprecated 豪哥 2026-12-28 拍板：完全移除員工個人 Dropbox 綁定；請用 assertEmployeeCaseAuthorization
 */
export function assertEmployeeDropboxBinding() {
  return {
    ok: false,
    code: 'PERSONAL_DROPBOX_BINDING_REMOVED',
    message: '不再支援員工個人 Dropbox 綁定',
  };
}

/**
 * upload_session/append_v2 若 offset 錯誤，官方回 correct_offset（假資料合約）
 */
export function resolveUploadSessionAppendOffset(apiError) {
  const offset = apiError?.correct_offset ?? apiError?.error?.correct_offset;
  if (offset == null || !Number.isFinite(Number(offset))) {
    return { ok: false, code: 'UPLOAD_SESSION_NO_OFFSET', message: '無法依官方 offset 續傳' };
  }
  return { ok: true, resume_offset: Number(offset) };
}

/** 暫存須在公司受控工作暫存區；不可寫入正式案號資料夾根目錄 */
export function validateCompanyStagingPath(ctx) {
  const path = String(ctx?.staging_path || ctx?.job_folder_path || '').trim();
  if (!path) {
    return { ok: false, code: 'MISSING_PATH', message: '缺少暫存路徑' };
  }
  if (ctx?.is_formal_case_folder === true) {
    return { ok: false, code: 'FORMAL_FOLDER_WRITE_FORBIDDEN', message: '不可寫入正式案件資料夾' };
  }
  const inStaging =
    path.includes('/Lv2公務暫存/') || path.includes('/_work_staging/') || path.includes('/工作暫存/');
  if (!inStaging) {
    return { ok: false, code: 'STAGING_PATH_INVALID', message: '檔案須在公司受控工作暫存區' };
  }
  if (ctx?.staging_acl_isolated !== true) {
    return { ok: false, code: 'STAGING_NOT_ISOLATED', message: '暫存目錄未確認公司受控隔離' };
  }
  const members = Array.isArray(ctx?.folder_members) ? ctx.folder_members : [];
  if (!members.length) {
    return { ok: false, code: 'STAGING_ACL_UNVERIFIED', message: '無法確認暫存成員' };
  }
  const allow = new Set([
    'nephihuang@gmail.com',
    'tanxintainan002@gmail.com',
    'company_unshared',
  ]);
  for (const raw of members) {
    const member = String(raw || '').trim().toLowerCase();
    if (!member || member === 'public' || member === 'anonymous' || member === 'link_only' || member === 'anyone') {
      return { ok: false, code: 'STAGING_OVERSHARED', message: '暫存不可匿名或公開分享' };
    }
    if (!allow.has(member)) {
      return { ok: false, code: 'STAGING_OVERSHARED', message: '暫存夾出現未授權的人或分享，不能使用' };
    }
  }
  return { ok: true };
}

/** @deprecated 請用 validateCompanyStagingPath */
export function validateStagingFolderIsolation(ctx) {
  return validateCompanyStagingPath(ctx);
}

/**
 * 暫存滿 30 天：僅標記待清；絕不刪正式案夾、不刪正式文件。
 */
export function evaluateStagingRetentionMarkOnly(ctx) {
  const created = Number(ctx?.created_at_ms);
  const now = Number(ctx?.now_ms ?? Date.now());
  const zone = String(ctx?.zone || 'staging').toLowerCase();
  if (!Number.isFinite(created) || created <= 0) {
    return { ok: false, code: 'INVALID_TIMESTAMP', message: '缺少建立時間' };
  }
  if (zone === 'formal') {
    return {
      ok: true,
      cleanup_mark: null,
      deleted: false,
      touched_formal: false,
      message: '正式案件資料夾不納入自動清理',
    };
  }
  const ageDays = (now - created) / MS_PER_DAY;
  if (ageDays > STAGING_RETENTION_DAYS) {
    return {
      ok: true,
      cleanup_mark: 'pending_cleanup',
      deleted: false,
      touched_formal: false,
      message: '暫存已滿保留期，僅標記待清',
    };
  }
  return { ok: true, cleanup_mark: null, deleted: false, touched_formal: false };
}

export function validateUploadVerificationGate(ctx) {
  const jobId = String(ctx.job_id || '').trim();
  const fileId = String(ctx.file_id || '').trim();
  const expectedSize = Number(ctx.expected_size_bytes);
  const verifiedSize = Number(ctx.verified_size_bytes);
  const status = String(ctx.upload_status || '').trim().toLowerCase();
  const ownerUserId = String(ctx.owner_user_id || '').trim();
  const uploaderUserId = String(ctx.uploader_user_id || '').trim();
  const jobFolderPath = String(ctx.job_folder_path || '').trim();
  const fileParentPath = String(ctx.file_parent_path || '').trim();
  const projectId = String(ctx.project_id || '').trim();
  if (ctx.permission_verified !== true) {
    return gateFail('PERMISSION_UNVERIFIED', '權限須由伺服器查證為 true');
  }
  const caseAuth = assertEmployeeCaseAuthorization({
    employee_user_id: ownerUserId,
    project_id: projectId,
    authorized_project_ids: ctx.authorized_project_ids,
    allow_unspecified: isLv2UnspecifiedProjectId(projectId),
  });
  if (!caseAuth.ok) return gateFail(caseAuth.code, caseAuth.message);
  const isolation = validateCompanyStagingPath({
    job_folder_path: jobFolderPath,
    staging_acl_isolated: ctx.staging_acl_isolated,
    folder_members: ctx.folder_members,
  });
  if (!isolation.ok) return gateFail(isolation.code, isolation.message);

  if (!jobId) return gateFail('MISSING_JOB_ID', '缺少工作編號');
  if (!fileId || !fileId.startsWith('id:')) return gateFail('INVALID_FILE_ID', '檔案 ID 無效');
  if (!Number.isFinite(expectedSize) || expectedSize <= 0) return gateFail('INVALID_SIZE', '預期大小無效');
  if (!Number.isFinite(verifiedSize) || verifiedSize <= 0) return gateFail('INVALID_SIZE', '伺服器驗證大小無效');
  if (verifiedSize !== expectedSize) return gateFail('SIZE_MISMATCH', '上傳大小與伺服器查核不一致');
  if (status !== 'complete') return gateFail('UPLOAD_INCOMPLETE', '上傳未完成');
  if (!ownerUserId || !uploaderUserId) return gateFail('MISSING_USER', '缺少身分');
  if (ownerUserId !== uploaderUserId) return gateFail('OWNER_MISMATCH', '上傳者與工作擁有者不符');
  if (!jobFolderPath || !fileParentPath) return gateFail('MISSING_PATH', '缺少目錄路徑');
  const expectedFolder = jobFolderPath.endsWith('/') ? jobFolderPath : `${jobFolderPath}/`;
  if (!fileParentPath.startsWith(expectedFolder) && fileParentPath !== jobFolderPath) {
    return gateFail('PATH_NOT_IN_JOB', '檔案不在該工作目錄下');
  }
  if (!fileParentPath.includes(jobId)) {
    return gateFail('PATH_JOB_MISMATCH', '目錄未包含工作編號');
  }
  return { ok: true, dispatch_allowed: true };
}

function gateFail(code, message) {
  return { ok: false, code, message, dispatch_allowed: false };
}

export function evaluateIdempotencySubmit({ idempotencyKey, priorRecord, payloadHash, actorId }) {
  const key = String(idempotencyKey || '').trim();
  if (!key) return { ok: false, code: 'MISSING_IDEMPOTENCY', message: '缺少 idempotency_key' };
  const hash = String(payloadHash || '').trim();
  const actor = String(actorId || '').trim();
  if (!hash) return { ok: false, code: 'MISSING_PAYLOAD_HASH', message: '缺少 payload_hash' };
  if (!actor) return { ok: false, code: 'MISSING_ACTOR', message: '缺少操作者' };
  if (!priorRecord) return { ok: true, mode: 'create' };
  const prevHash = String(priorRecord.payload_hash || '').trim();
  const prevActor = String(priorRecord.actor_id || '').trim();
  if (!prevHash || !prevActor) {
    return { ok: false, code: 'CORRUPT_IDEMPOTENCY_RECORD', message: '冪等紀錄不完整' };
  }
  if (prevHash !== hash) {
    return { ok: false, code: 'IDEMPOTENCY_CONFLICT', message: 'idempotency_key 已用於不同內容' };
  }
  if (prevActor !== actor) {
    return { ok: false, code: 'IDEMPOTENCY_CONFLICT', message: 'idempotency_key 已用於不同操作者' };
  }
  return { ok: true, mode: 'replay', item: priorRecord.item || null };
}

export function assertJobScopedToUser(job, viewerUserId) {
  if (!job || typeof job !== 'object') {
    return { ok: false, code: 'NOT_FOUND', message: '找不到工作' };
  }
  const owner = String(job.requester_user_id || '').trim();
  const viewer = String(viewerUserId || '').trim();
  if (!owner || !viewer || owner !== viewer) {
    return { ok: false, code: 'SCOPE_DENIED', message: '只能查詢自己的工作' };
  }
  return { ok: true };
}

/** Dot 讀檔：不得高於員工對該檔案的讀取權（假資料模擬） */
export function assertDotFileAccess({ employeeUserId, fileRecord, elevated }) {
  if (elevated) {
    return { ok: false, code: 'DOT_ELEVATION_FORBIDDEN', message: 'Dot 不可提高權限讀檔' };
  }
  if (!fileRecord || fileRecord.allowed_readers == null) {
    return { ok: false, code: 'FILE_UNKNOWN', message: '無法確認檔案授權' };
  }
  const allowed = Array.isArray(fileRecord.allowed_readers) ? fileRecord.allowed_readers : [];
  if (!allowed.includes(employeeUserId)) {
    return { ok: false, code: 'FILE_ACCESS_DENIED', message: '員工無權讀取該檔案' };
  }
  return { ok: true };
}

/**
 * 員工讀暫存檔參照：須同時通過逐案授權與檔案讀取清單（零真實客戶資料合約）
 */
/**
 * 瀏覽器端不可持有公司 Dropbox 廣義服務憑證（僅可見後端簽發的一次性上傳 URL；第一期候選連結-only）。
 * @param {Record<string, unknown>} bag localStorage／sessionStorage／全域物件快照
 */
export function scanBrowserStorageForForbiddenCredentials(bag) {
  if (!bag || typeof bag !== 'object') return { ok: true };
  for (const key of Object.keys(bag)) {
    const lower = key.toLowerCase();
    if (BROWSER_FORBIDDEN_CREDENTIAL_KEYS.some((k) => lower === k || lower.includes(k))) {
      return {
        ok: false,
        code: 'BROWSER_SERVICE_CREDENTIAL_FORBIDDEN',
        message: '瀏覽器不可保存 Dropbox 服務憑證',
        key,
      };
    }
    const val = bag[key];
    if (typeof val === 'string' && /sl\.[A-Za-z0-9_-]{10,}/.test(val) && lower.includes('dropbox')) {
      return {
        ok: false,
        code: 'BROWSER_SERVICE_CREDENTIAL_FORBIDDEN',
        message: '瀏覽器不可保存 Dropbox 長期存取權杖',
        key,
      };
    }
    if (typeof val === 'string' && /https:\/\/content\.dropbox(?:api)?\.com\/apitul\//i.test(val)) {
      return {
        ok: false,
        code: 'UPLOAD_URL_PERSISTED',
        message: '一次性上傳網址不可留在瀏覽器',
        key,
      };
    }
  }
  return { ok: true };
}

/** 第一期候選：拒絕直傳位元組／upload_session／後端以外簽的上傳網址 */
export function assertPhase1AttachmentPolicy(ctx) {
  const kind = String(ctx?.upload_kind || ctx?.attachment_mode || '').trim().toLowerCase();
  if (!kind) {
    return { ok: false, code: 'MISSING_UPLOAD_KIND', message: '缺少附件方式' };
  }
  if (kind === 'authorized_link' || kind === 'authorized_company_link') {
    return { ok: true, mode: PHASE1_ATTACHMENT_POLICY };
  }
  if (kind === 'company_staging') {
    return { ok: true, mode: 'company_staging' };
  }
  return {
    ok: false,
    code: 'PHASE1_DIRECT_UPLOAD_DISABLED',
    message: '請改用迴紋針附檔，或貼公司檔案連結',
  };
}

export function recordAuditEvent(audit, event) {
  const base = audit && typeof audit === 'object' && !Array.isArray(audit) ? { ...audit } : {};
  const seq = Number(base.seq || 0) + 1;
  const entry = {
    seq,
    at_ms: Number(event?.at_ms ?? Date.now()),
    actor: String(event?.actor || 'system'),
    action: String(event?.action || 'unknown'),
    detail: event?.detail != null ? String(event.detail) : undefined,
    code: event?.code ? String(event.code) : undefined,
  };
  const events = Array.isArray(base.events) ? [...base.events, entry] : [entry];
  return { ...base, seq, events, last_actor: entry.actor };
}

/**
 * 使用者或系統撤銷工作：進行中派工須停止接受新 dispatch。
 */
export function evaluateJobRevocation({ job, actor_user_id, now_ms }) {
  if (!job || typeof job !== 'object') {
    return { ok: false, code: 'NOT_FOUND', message: '找不到工作' };
  }
  if (job.revoked_at_ms != null) {
    return { ok: true, mode: 'already_revoked', job };
  }
  const actor = String(actor_user_id || '').trim();
  const owner = String(job.requester_user_id || '').trim();
  if (!actor || actor !== owner) {
    return { ok: false, code: 'SCOPE_DENIED', message: '只能撤銷自己的工作' };
  }
  const status = String(job.status || '').toLowerCase();
  if (status === 'done') {
    return { ok: false, code: 'JOB_ALREADY_DONE', message: '已完成的工作不可撤銷' };
  }
  const revokedAt = Number(now_ms ?? Date.now());
  const next = {
    ...job,
    status: 'revoked',
    revoked_at_ms: revokedAt,
    audit: recordAuditEvent(job.audit, {
      at_ms: revokedAt,
      actor,
      action: 'job_revoked',
      detail: '使用者撤銷',
    }),
  };
  return { ok: true, mode: 'revoked', job: next };
}

/**
 * 處理逾時：processing 超過門檻 → timed_out（不刪暫存、不動正式案夾）。
 */
export function evaluateJobProcessingTimeout(ctx) {
  const started = Number(ctx?.processing_started_at_ms);
  const now = Number(ctx?.now_ms ?? Date.now());
  const limit = Number(ctx?.timeout_ms ?? JOB_PROCESSING_TIMEOUT_MS_DEFAULT);
  const status = String(ctx?.status || '').toLowerCase();
  if (status !== 'processing') {
    return { ok: true, timed_out: false, status };
  }
  if (!Number.isFinite(started) || started <= 0) {
    return { ok: false, code: 'MISSING_PROCESSING_START', message: '缺少處理開始時間' };
  }
  if (now - started > limit) {
    return {
      ok: true,
      timed_out: true,
      status: 'timed_out',
      message: '處理逾時',
    };
  }
  return { ok: true, timed_out: false, status: 'processing' };
}

export function enrichJobWithRetentionView(job, now_ms) {
  if (!job || typeof job !== 'object') return job;
  const retention = evaluateStagingRetentionMarkOnly({
    created_at_ms: job.created_at_ms,
    now_ms,
    zone: 'staging',
  });
  return {
    ...job,
    staging_cleanup_mark: retention.cleanup_mark,
    staging_retention_days: STAGING_RETENTION_DAYS,
  };
}

export function assertStagingFileReferenceAccess({
  viewer_user_id,
  project_id,
  authorized_project_ids,
  fileRecord,
}) {
  const caseAuth = assertEmployeeCaseAuthorization({
    employee_user_id: viewer_user_id,
    project_id,
    authorized_project_ids,
  });
  if (!caseAuth.ok) return caseAuth;
  const dot = assertDotFileAccess({
    employeeUserId: viewer_user_id,
    fileRecord,
    elevated: false,
  });
  if (!dot.ok) return dot;
  return { ok: true };
}