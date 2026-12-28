/**
 * GB-92 Lv2 內部公務助理 — 閘門／合約（對齊 liff-checkin/tools/lv2-assistant-web/lv2-assistant-contract.mjs）
 * 候選 PR：純邏輯，無真實 Dropbox／Bridge 連線。
 */
var LV2_GB92_TASK_ID_ = 'gb-lv2-assistant-web-20261228';
var LV2_GB92_BRIDGE_AGENT_DOT_ = 'agt_dot';
var LV2_PERMISSION_MIN_ = 2;
var LV2_STAGING_RETENTION_DAYS_ = 30;
var LV2_PHASE1_ATTACHMENT_POLICY_ = 'authorized_company_link_only';
var LV2_JOB_PROCESSING_TIMEOUT_MS_DEFAULT_ = 30 * 60 * 1000;
var LV2_FORMAL_CASE_AUTHORITY_SOURCE_ =
  'hub_liff_strict_employee_table_plus_per_project_grant_list';

var LV2_GB92_TASK_TYPES_ = [
  'doc_search_internal',
  'doc_summarize',
  'format_cleanup',
  'draft_proposal',
  'confirm_pending_data'
];

var LV2_INSTRUCTION_FORBIDDEN_PATTERNS_ = [
  { re: /個資|身分證|健保卡|護照號/, code: 'INSTRUCTION_FORBIDDEN', message: '不可要求處理個資' },
  { re: /薪資|薪水|發薪|匯款帳號|薪資條/, code: 'INSTRUCTION_FORBIDDEN', message: '不可要求財務／薪資敏感資料' },
  { re: /人事考核|離職原因|勞健保調整|解雇/, code: 'INSTRUCTION_FORBIDDEN', message: '不可要求人事敏感資料' },
  { re: /寄給客戶|傳給廠商|發到 LINE|對外email|對外 e-?mail/, code: 'INSTRUCTION_FORBIDDEN', message: '不可要求對外傳送' },
  { re: /刪除正式|清空資料庫|批次覆寫|改權限|部署上線/, code: 'INSTRUCTION_FORBIDDEN', message: '不可要求刪除／覆寫／部署類操作' }
];

function lv2ScanInstructionForForbiddenRequests_(instructionText) {
  var s = String(instructionText || '').trim();
  if (!s) return { ok: false, code: 'INVALID_ARGUMENT', message: '缺少說明文字' };
  for (var i = 0; i < LV2_INSTRUCTION_FORBIDDEN_PATTERNS_.length; i++) {
    var rule = LV2_INSTRUCTION_FORBIDDEN_PATTERNS_[i];
    if (rule.re.test(s)) return { ok: false, code: rule.code, message: rule.message };
  }
  return { ok: true };
}

function lv2AssertEmployeeCaseAuthorization_(ctx) {
  var employeeUserId = String((ctx && ctx.employee_user_id) || '').trim();
  var projectId = String((ctx && ctx.project_id) || '').trim();
  var list = ctx && Array.isArray(ctx.authorized_project_ids) ? ctx.authorized_project_ids : [];
  if (!employeeUserId) return { ok: false, code: 'MISSING_USER', message: '缺少員工身分' };
  if (!projectId) return { ok: false, code: 'MISSING_PROJECT', message: '缺少案件編號' };
  if (list.indexOf(projectId) < 0) {
    return { ok: false, code: 'CASE_AUTH_DENIED', message: '未獲此案件授權' };
  }
  return { ok: true, project_id: projectId };
}

function lv2EvaluateSharedLinkMetadata_(metadata) {
  if (!metadata || typeof metadata !== 'object') {
    return { ok: false, code: 'LINK_METADATA_MISSING', message: '查不到分享設定' };
  }
  if (metadata.resolved === false) {
    return { ok: false, code: 'LINK_METADATA_MISSING', message: '查不到分享設定' };
  }
  var vis = metadata.link_permissions && metadata.link_permissions.requested_visibility;
  var tag = String((vis && vis['.tag']) || vis || metadata.visibility || '').toLowerCase();
  if (!tag || tag === 'public' || tag === 'anyone') {
    return { ok: false, code: 'PUBLIC_LINK_FORBIDDEN', message: '拒絕公開或無法確認之分享連結' };
  }
  return { ok: true };
}

function lv2ValidateControlledDropboxReference_(ref) {
  var url = String((ref && ref.url) || '').trim();
  var fileId = String((ref && ref.file_id) || '').trim();
  if (fileId && fileId.indexOf('id:') !== 0) {
    return { ok: false, code: 'INVALID_FILE_ID', message: 'file_id 格式無效' };
  }
  if (fileId) return { ok: true };
  if (!url) return { ok: false, code: 'FILE_ID_REQUIRED', message: '須提供 file_id' };
  if (/dropboxusercontent\.com/i.test(url) && /[?&]dl=1/i.test(url)) {
    return { ok: false, code: 'PUBLIC_LINK_FORBIDDEN', message: '不可使用匿名公開下載連結' };
  }
  return { ok: false, code: 'FILE_ID_REQUIRED', message: '分享連結須由後端換成 file_id 並查 metadata' };
}

function lv2AssertPhase1AttachmentPolicy_(ctx) {
  var kind = String((ctx && (ctx.upload_kind || ctx.attachment_mode)) || '').trim().toLowerCase();
  if (!kind) return { ok: false, code: 'MISSING_UPLOAD_KIND', message: '缺少附件方式' };
  if (kind === 'authorized_link' || kind === 'authorized_company_link') {
    return { ok: true, mode: LV2_PHASE1_ATTACHMENT_POLICY_ };
  }
  return {
    ok: false,
    code: 'PHASE1_DIRECT_UPLOAD_DISABLED',
    message: '第一期僅接受已授權公司 Dropbox 連結，不開直傳'
  };
}

function lv2DeriveParentPathFromFilePath_(filePath) {
  var p = String(filePath || '').trim();
  if (!p) return '';
  var slash = p.lastIndexOf('/');
  if (slash <= 0) return p;
  var tail = p.slice(slash + 1);
  if (tail.indexOf('.') > 0) return p.slice(0, slash);
  return p;
}

/**
 * 以 Dropbox metadata 真實路徑核對：須屬 job 授權案（含 project_id）且在 job 資料夾或公司受控暫存。
 */
function lv2ValidateDropboxPathForJob_(ctx) {
  var path = String((ctx && ctx.file_path) || '').trim();
  var projectId = String((ctx && ctx.project_id) || '').trim();
  var jobId = String((ctx && ctx.job_id) || '').trim();
  var jobFolderPath = String((ctx && ctx.job_folder_path) || '').trim();
  if (!path) return { ok: false, code: 'FILE_UNKNOWN', message: '無法確認檔案路徑' };
  if (!projectId || path.indexOf(projectId) < 0) {
    return { ok: false, code: 'CASE_AUTH_DENIED', message: '檔案不屬於此授權案件' };
  }
  var inStaging =
    path.indexOf('/Lv2公務暫存/') >= 0 ||
    path.indexOf('/_work_staging/') >= 0 ||
    path.indexOf('/工作暫存/') >= 0;
  var folderNorm =
    jobFolderPath && jobFolderPath.charAt(jobFolderPath.length - 1) !== '/'
      ? jobFolderPath + '/'
      : jobFolderPath;
  var underJob =
    jobFolderPath &&
    (path === jobFolderPath || (folderNorm && path.indexOf(folderNorm) === 0));
  var stagingOk = inStaging && path.indexOf(projectId) >= 0;
  if (!underJob && !stagingOk) {
    return { ok: false, code: 'PATH_NOT_IN_JOB', message: '檔案不在此工作授權路徑' };
  }
  if (jobId && underJob && path.indexOf(jobId) < 0) {
    return { ok: false, code: 'PATH_JOB_MISMATCH', message: '目錄未包含工作編號' };
  }
  return {
    ok: true,
    path: path,
    file_parent_path: lv2DeriveParentPathFromFilePath_(path)
  };
}

function lv2ValidateCompanyStagingPath_(ctx) {
  var path = String((ctx && (ctx.staging_path || ctx.job_folder_path)) || '').trim();
  if (!path) return { ok: false, code: 'MISSING_PATH', message: '缺少暫存路徑' };
  if (ctx && ctx.is_formal_case_folder === true) {
    return { ok: false, code: 'FORMAL_FOLDER_WRITE_FORBIDDEN', message: '不可寫入正式案件資料夾' };
  }
  var inStaging =
    path.indexOf('/Lv2公務暫存/') >= 0 ||
    path.indexOf('/_work_staging/') >= 0 ||
    path.indexOf('/工作暫存/') >= 0;
  if (!inStaging) return { ok: false, code: 'STAGING_PATH_INVALID', message: '檔案須在公司受控工作暫存區' };
  if (!(ctx && ctx.staging_acl_isolated === true)) {
    return { ok: false, code: 'STAGING_NOT_ISOLATED', message: '暫存目錄未確認公司受控隔離' };
  }
  var members = ctx && Array.isArray(ctx.folder_members) ? ctx.folder_members : [];
  for (var i = 0; i < members.length; i++) {
    var m = members[i];
    if (m === 'public' || m === 'anonymous' || m === 'link_only') {
      return { ok: false, code: 'STAGING_OVERSHARED', message: '暫存不可匿名或公開分享' };
    }
  }
  return { ok: true };
}

function lv2GateFail_(code, message) {
  return { ok: false, code: code, message: message, dispatch_allowed: false };
}

function lv2ValidateUploadVerificationGate_(ctx) {
  var jobId = String((ctx && ctx.job_id) || '').trim();
  var fileId = String((ctx && ctx.file_id) || '').trim();
  var expectedSize = Number(ctx && ctx.expected_size_bytes);
  var verifiedSize = Number(ctx && ctx.verified_size_bytes);
  var status = String((ctx && ctx.upload_status) || '').trim().toLowerCase();
  var ownerUserId = String((ctx && ctx.owner_user_id) || '').trim();
  var uploaderUserId = String((ctx && ctx.uploader_user_id) || '').trim();
  var jobFolderPath = String((ctx && ctx.job_folder_path) || '').trim();
  var fileParentPath = String((ctx && ctx.file_parent_path) || '').trim();
  var projectId = String((ctx && ctx.project_id) || '').trim();
  if (!(ctx && ctx.permission_verified === true)) {
    return lv2GateFail_('PERMISSION_UNVERIFIED', '權限須由伺服器查證為 true');
  }
  var caseAuth = lv2AssertEmployeeCaseAuthorization_({
    employee_user_id: ownerUserId,
    project_id: projectId,
    authorized_project_ids: ctx.authorized_project_ids
  });
  if (!caseAuth.ok) return lv2GateFail_(caseAuth.code, caseAuth.message);
  var isolation = lv2ValidateCompanyStagingPath_({
    job_folder_path: jobFolderPath,
    staging_acl_isolated: ctx.staging_acl_isolated,
    folder_members: ctx.folder_members
  });
  if (!isolation.ok) return lv2GateFail_(isolation.code, isolation.message);
  if (!jobId) return lv2GateFail_('MISSING_JOB_ID', '缺少工作編號');
  if (!fileId || fileId.indexOf('id:') !== 0) return lv2GateFail_('INVALID_FILE_ID', '檔案 ID 無效');
  if (!isFinite(expectedSize) || expectedSize <= 0) return lv2GateFail_('INVALID_SIZE', '預期大小無效');
  if (!isFinite(verifiedSize) || verifiedSize <= 0) return lv2GateFail_('INVALID_SIZE', '伺服器驗證大小無效');
  if (verifiedSize !== expectedSize) return lv2GateFail_('SIZE_MISMATCH', '上傳大小與伺服器查核不一致');
  if (status !== 'complete') return lv2GateFail_('UPLOAD_INCOMPLETE', '上傳未完成');
  if (!ownerUserId || !uploaderUserId) return lv2GateFail_('MISSING_USER', '缺少身分');
  if (ownerUserId !== uploaderUserId) return lv2GateFail_('OWNER_MISMATCH', '上傳者與工作擁有者不符');
  if (!jobFolderPath || !fileParentPath) return lv2GateFail_('MISSING_PATH', '缺少目錄路徑');
  var expectedFolder = jobFolderPath.charAt(jobFolderPath.length - 1) === '/'
    ? jobFolderPath
    : jobFolderPath + '/';
  if (fileParentPath.indexOf(expectedFolder) !== 0 && fileParentPath !== jobFolderPath) {
    return lv2GateFail_('PATH_NOT_IN_JOB', '檔案不在該工作目錄下');
  }
  if (fileParentPath.indexOf(jobId) < 0) return lv2GateFail_('PATH_JOB_MISMATCH', '目錄未包含工作編號');
  return { ok: true, dispatch_allowed: true };
}

function lv2EvaluateIdempotencySubmit_(args) {
  var key = String((args && args.idempotencyKey) || '').trim();
  var priorRecord = args && args.priorRecord;
  var hash = String((args && args.payloadHash) || '').trim();
  var actor = String((args && args.actorId) || '').trim();
  if (!key) return { ok: false, code: 'MISSING_IDEMPOTENCY', message: '缺少 idempotency_key' };
  if (!hash) return { ok: false, code: 'MISSING_PAYLOAD_HASH', message: '缺少 payload_hash' };
  if (!actor) return { ok: false, code: 'MISSING_ACTOR', message: '缺少操作者' };
  if (!priorRecord) return { ok: true, mode: 'create' };
  var prevHash = String(priorRecord.payload_hash || '').trim();
  var prevActor = String(priorRecord.actor_id || '').trim();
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

function lv2AssertJobScopedToUser_(job, viewerUserId) {
  if (!job || typeof job !== 'object') {
    return { ok: false, code: 'NOT_FOUND', message: '找不到工作' };
  }
  var owner = String(job.requester_user_id || '').trim();
  var viewer = String(viewerUserId || '').trim();
  if (!owner || !viewer || owner !== viewer) {
    return { ok: false, code: 'SCOPE_DENIED', message: '只能查詢自己的工作' };
  }
  return { ok: true };
}

function lv2RecordAuditEvent_(audit, event) {
  var base = audit && typeof audit === 'object' && !Array.isArray(audit) ? audit : {};
  var seq = Number(base.seq || 0) + 1;
  var entry = {
    seq: seq,
    at_ms: Number((event && event.at_ms) != null ? event.at_ms : Date.now()),
    actor: String((event && event.actor) || 'system'),
    action: String((event && event.action) || 'unknown'),
    detail: event && event.detail != null ? String(event.detail) : undefined,
    code: event && event.code ? String(event.code) : undefined
  };
  var events = Array.isArray(base.events) ? base.events.slice() : [];
  events.push(entry);
  var out = {};
  var k;
  for (k in base) {
    if (Object.prototype.hasOwnProperty.call(base, k)) out[k] = base[k];
  }
  out.seq = seq;
  out.events = events;
  out.last_actor = entry.actor;
  return out;
}

function lv2EvaluateJobRevocation_(args) {
  var job = args && args.job;
  if (!job || typeof job !== 'object') {
    return { ok: false, code: 'NOT_FOUND', message: '找不到工作' };
  }
  if (job.revoked_at_ms != null) return { ok: true, mode: 'already_revoked', job: job };
  var actor = String((args && args.actor_user_id) || '').trim();
  var owner = String(job.requester_user_id || '').trim();
  if (!actor || actor !== owner) {
    return { ok: false, code: 'SCOPE_DENIED', message: '只能撤銷自己的工作' };
  }
  var status = String(job.status || '').toLowerCase();
  if (status === 'done') {
    return { ok: false, code: 'JOB_ALREADY_DONE', message: '已完成的工作不可撤銷' };
  }
  var revokedAt = Number((args && args.now_ms) != null ? args.now_ms : Date.now());
  var next = {};
  var key;
  for (key in job) {
    if (Object.prototype.hasOwnProperty.call(job, key)) next[key] = job[key];
  }
  next.status = 'revoked';
  next.revoked_at_ms = revokedAt;
  next.audit = lv2RecordAuditEvent_(job.audit, {
    at_ms: revokedAt,
    actor: actor,
    action: 'job_revoked',
    detail: '使用者撤銷'
  });
  return { ok: true, mode: 'revoked', job: next };
}

function lv2EvaluateJobProcessingTimeout_(ctx) {
  var started = Number(ctx && ctx.processing_started_at_ms);
  var now = Number((ctx && ctx.now_ms) != null ? ctx.now_ms : Date.now());
  var limit = Number((ctx && ctx.timeout_ms) != null ? ctx.timeout_ms : LV2_JOB_PROCESSING_TIMEOUT_MS_DEFAULT_);
  var status = String((ctx && ctx.status) || '').toLowerCase();
  if (status !== 'processing') return { ok: true, timed_out: false, status: status };
  if (!isFinite(started) || started <= 0) {
    return { ok: false, code: 'MISSING_PROCESSING_START', message: '缺少處理開始時間' };
  }
  if (now - started > limit) {
    return { ok: true, timed_out: true, status: 'timed_out', message: '處理逾時' };
  }
  return { ok: true, timed_out: false, status: 'processing' };
}

function lv2EvaluateStagingRetentionMarkOnly_(ctx) {
  var created = Number(ctx && ctx.created_at_ms);
  var now = Number((ctx && ctx.now_ms) != null ? ctx.now_ms : Date.now());
  var zone = String((ctx && ctx.zone) || 'staging').toLowerCase();
  if (!isFinite(created) || created <= 0) {
    return { ok: false, code: 'INVALID_TIMESTAMP', message: '缺少建立時間' };
  }
  if (zone === 'formal') {
    return {
      ok: true,
      cleanup_mark: null,
      deleted: false,
      touched_formal: false,
      message: '正式案件資料夾不納入自動清理'
    };
  }
  var ageDays = (now - created) / 86400000;
  if (ageDays > LV2_STAGING_RETENTION_DAYS_) {
    return {
      ok: true,
      cleanup_mark: 'pending_cleanup',
      deleted: false,
      touched_formal: false,
      message: '暫存已滿保留期，僅標記待清'
    };
  }
  return { ok: true, cleanup_mark: null, deleted: false, touched_formal: false };
}

function lv2EnrichJobWithRetentionView_(job, nowMs) {
  if (!job || typeof job !== 'object') return job;
  var retention = lv2EvaluateStagingRetentionMarkOnly_({
    created_at_ms: job.created_at_ms,
    now_ms: nowMs,
    zone: 'staging'
  });
  var out = {};
  var k;
  for (k in job) {
    if (Object.prototype.hasOwnProperty.call(job, k)) out[k] = job[k];
  }
  out.staging_cleanup_mark = retention.cleanup_mark;
  out.staging_retention_days = LV2_STAGING_RETENTION_DAYS_;
  out.formal_case_authority_source = LV2_FORMAL_CASE_AUTHORITY_SOURCE_;
  return out;
}

function lv2BuildBridgeJobSubmitPayload_(input) {
  var jobId = String((input && input.job_id) || '').trim();
  var idempotencyKey = String((input && input.idempotency_key) || '').trim();
  var instruction = String((input && input.instruction_text) || '').trim();
  var links = input && Array.isArray(input.controlled_links) ? input.controlled_links : [];
  if (!jobId) return { ok: false, code: 'INVALID_ARGUMENT', message: '缺少 job_id' };
  if (!idempotencyKey) return { ok: false, code: 'INVALID_ARGUMENT', message: '缺少 idempotency_key' };
  var instrCheck = lv2ScanInstructionForForbiddenRequests_(instruction);
  if (!instrCheck.ok) return instrCheck;
  var taskType = String((input && input.task_type) || '').trim();
  if (LV2_GB92_TASK_TYPES_.indexOf(taskType) < 0) {
    return { ok: false, code: 'INVALID_TASK_TYPE', message: '缺少或無效的 task_type' };
  }
  var mappedLinks = [];
  for (var i = 0; i < links.length; i++) {
    var l = links[i];
    if (!l || typeof l !== 'object') return { ok: false, code: 'INVALID_ARGUMENT', message: '連結格式錯誤' };
    var urlCheck = lv2ValidateControlledDropboxReference_({ file_id: l.file_id, url: l.url });
    if (!urlCheck.ok) return urlCheck;
    if (l.url && l.metadata) {
      var metaCheck = lv2EvaluateSharedLinkMetadata_(l.metadata);
      if (!metaCheck.ok) return metaCheck;
    } else if (l.url && !l.file_id) {
      return { ok: false, code: 'LINK_METADATA_REQUIRED', message: '分享連結須附後端查詢之 metadata' };
    }
    mappedLinks.push({
      kind: String(l.kind || 'dropbox'),
      file_id: l.file_id ? String(l.file_id) : undefined,
      url: l.url ? String(l.url) : undefined,
      label: l.label ? String(l.label) : undefined
    });
  }
  return {
    ok: true,
    payload: {
      task_ref: LV2_GB92_TASK_ID_,
      job_id: jobId,
      idempotency_key: idempotencyKey,
      task_type: taskType,
      instruction_text: instruction,
      controlled_links: mappedLinks,
      bridge_agent: { agent_id: LV2_GB92_BRIDGE_AGENT_DOT_, display_name: 'Dot' }
    }
  };
}