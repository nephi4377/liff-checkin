/**
 * GB-92 權限二內部公務助理 — GAS API（候選 PR）
 */
var LV2_BRIDGE_KEY_PROP_ = 'LV2_ASSISTANT_BRIDGE_KEY';
var LV2_META_JOB_PREFIX_ = 'lv2_job:';
var LV2_META_FILE_PREFIX_ = 'lv2_file:';
var LV2_META_IDEM_PREFIX_ = 'lv2_idem:';
var LV2_META_DISPATCH_PREFIX_ = 'lv2_dispatch:';
var LV2_META_INDEX_PREFIX_ = 'lv2_job_index:';
var LV2_META_BRIDGE_OUTBOX_PREFIX_ = 'lv2_bridge_outbox:';
var LV2_BRIDGE_AGENT_WHITELIST_ = { agt_dot: true };
var LV2_RELAY_URL_PROP_CANDIDATES_ = ['RELAY_PUBLIC_URL', 'MUSE_RELAY_PUBLIC_URL'];

function getLv2AssistantBridgeKey_() {
  try {
    return String(PropertiesService.getScriptProperties().getProperty(LV2_BRIDGE_KEY_PROP_) || '').trim();
  } catch (e) {
    return '';
  }
}

function lv2ResolveInboundBridgeKey_() {
  var k = getLv2AssistantBridgeKey_();
  if (k) return k;
  return typeof getEmployeeTodoBridgeKey_ === 'function' ? getEmployeeTodoBridgeKey_() : '';
}

function lv2MuseRelayBaseUrl_() {
  try {
    var p = PropertiesService.getScriptProperties();
    for (var i = 0; i < LV2_RELAY_URL_PROP_CANDIDATES_.length; i++) {
      var u = String(p.getProperty(LV2_RELAY_URL_PROP_CANDIDATES_[i]) || '').trim();
      if (u) return u.replace(/\/$/, '');
    }
  } catch (e) { /* ignore */ }
  return '';
}

function lv2FileMetaKey_(jobId, fileId) {
  return LV2_META_FILE_PREFIX_ + String(jobId) + ':' + String(fileId);
}

function lv2RejectClientSimAuth_(payload) {
  if (!payload || typeof payload !== 'object') return { ok: true };
  if (payload.gb92_sim === true || payload.gb92_sim === 1 || String(payload.gb92_sim || '').trim() === '1') {
    return { ok: false, code: 'CLIENT_SIM_FORBIDDEN', message: '正式 API 不接受前端模擬登入參數' };
  }
  var token = typeof msExtractLiffToken_ === 'function' ? msExtractLiffToken_(payload) : '';
  if (!token && (payload.uid || payload.userId || payload.permission != null)) {
    return { ok: false, code: 'LIFF_TOKEN_REQUIRED', message: '須以 liff_id_token 驗證，不信網址身分參數' };
  }
  return { ok: true };
}

function lv2ParseMetaJson_(raw) {
  if (raw == null || raw === '') return null;
  var s = typeof etUnescapeFormulaSafeSheetText_ === 'function'
    ? etUnescapeFormulaSafeSheetText_(raw)
    : String(raw);
  try {
    return JSON.parse(s);
  } catch (e) {
    return null;
  }
}

function lv2LoadJob_(ss, jobId) {
  return lv2ParseMetaJson_(etGetMetaValue_(ss, LV2_META_JOB_PREFIX_ + String(jobId)));
}

function lv2SaveJob_(ss, job) {
  if (!job || !job.job_id) return;
  etSetMetaValue_(ss, LV2_META_JOB_PREFIX_ + String(job.job_id), job);
}

function lv2LoadFileRecord_(ss, jobId, fileId) {
  if (!jobId || !fileId) return null;
  return lv2ParseMetaJson_(etGetMetaValue_(ss, lv2FileMetaKey_(jobId, fileId)));
}

function lv2SaveFileRecord_(ss, rec) {
  if (!rec || !rec.file_id || !rec.job_id) return;
  etSetMetaValue_(ss, lv2FileMetaKey_(rec.job_id, rec.file_id), rec);
}

function lv2LoadIdem_(ss, key) {
  return lv2ParseMetaJson_(etGetMetaValue_(ss, key));
}

function lv2SaveIdem_(ss, key, record) {
  etSetMetaValue_(ss, String(key), record);
}

function lv2AppendJobIndex_(ss, userId, jobId) {
  var k = LV2_META_INDEX_PREFIX_ + String(userId);
  var list = lv2ParseMetaJson_(etGetMetaValue_(ss, k));
  if (!Array.isArray(list)) list = [];
  if (list.indexOf(jobId) < 0) {
    list.unshift(jobId);
    if (list.length > 200) list = list.slice(0, 200);
    etSetMetaValue_(ss, k, list);
  }
}

function lv2ListJobIdsForUser_(ss, userId) {
  var list = lv2ParseMetaJson_(etGetMetaValue_(ss, LV2_META_INDEX_PREFIX_ + String(userId)));
  return Array.isArray(list) ? list : [];
}

function lv2CanonicalJobCreateHash_(payload) {
  return etSha256HexBridge_(etCanonicalJsonBridge_({
    instruction_text: String((payload && payload.instruction_text) || ''),
    idempotency_key: String((payload && payload.idempotency_key) || ''),
    task_type: String((payload && payload.task_type) || ''),
    project_id: String((payload && payload.project_id) || '')
  }));
}

function lv2ResolveHubProfileForAuth_(auth) {
  var profile = typeof _getUserProfileById_ === 'function' ? _getUserProfileById_(auth.user_id) : null;
  if (profile) {
    return {
      userId: auth.user_id,
      userName: profile.userName || auth.display_name || auth.user_id,
      permission: profile.permission || auth.permission || 0,
      group: profile.group || '未分類'
    };
  }
  return {
    userId: auth.user_id,
    userName: auth.display_name || auth.user_id,
    permission: auth.permission || 0,
    group: '未分類'
  };
}

function lv2ListAuthorizedProjectIds_(auth) {
  var hubProfile = lv2ResolveHubProfileForAuth_(auth);
  if ((hubProfile.permission || 0) < LV2_PERMISSION_MIN_) return [];
  if (typeof _getAllSitesRaw_ !== 'function' || typeof _hubUserCanSeeProject_ !== 'function') return [];
  var sites = _getAllSitesRaw_() || [];
  var out = [];
  for (var i = 0; i < sites.length; i++) {
    var p = sites[i];
    if (_hubUserCanSeeProject_(p, hubProfile)) {
      var pid = String(p['案號'] || '').trim();
      if (pid) out.push(pid);
    }
  }
  return out;
}

function lv2BuildJobFolderPath_(projectId, jobId) {
  var year = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy');
  return '/添心內部/Lv2公務暫存/' + year + '/' + String(projectId) + '/' + String(jobId);
}

function lv2DropboxSharingMetadata_(url) {
  if (typeof lv2DropboxSharingMetadataForTests_ === 'function') {
    return lv2DropboxSharingMetadataForTests_(url);
  }
  if (typeof dbxFetchWithRetry_ !== 'function') {
    return { ok: false, code: 'DROPBOX_UNAVAILABLE', message: 'Dropbox API 未載入' };
  }
  try {
    var res = dbxFetchWithRetry_('https://api.dropboxapi.com/2/sharing/get_shared_link_metadata', {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ url: String(url) })
    });
    if (res.getResponseCode() < 200 || res.getResponseCode() >= 300) {
      return { ok: false, code: 'LINK_METADATA_MISSING', message: '查不到分享設定' };
    }
    return { ok: true, metadata: JSON.parse(res.getContentText()) };
  } catch (e) {
    return { ok: false, code: 'LINK_METADATA_MISSING', message: '查不到分享設定' };
  }
}

function lv2DropboxFileMetadata_(fileId) {
  if (typeof lv2DropboxFileMetadataForTests_ === 'function') {
    return lv2DropboxFileMetadataForTests_(fileId);
  }
  if (typeof dbxFetchWithRetry_ !== 'function') {
    return { ok: false, code: 'DROPBOX_UNAVAILABLE', message: 'Dropbox API 未載入' };
  }
  try {
    var res = dbxFetchWithRetry_('https://api.dropboxapi.com/2/files/get_metadata', {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ path: String(fileId) })
    });
    if (res.getResponseCode() < 200 || res.getResponseCode() >= 300) {
      return { ok: false, code: 'FILE_UNKNOWN', message: '無法確認檔案' };
    }
    return { ok: true, metadata: JSON.parse(res.getContentText()) };
  } catch (e) {
    return { ok: false, code: 'FILE_UNKNOWN', message: '無法確認檔案' };
  }
}

function lv2PostBridgeOutbox_(ss, jobId, bridgePayload) {
  etSetMetaValue_(ss, LV2_META_BRIDGE_OUTBOX_PREFIX_ + String(jobId), {
    at_ms: Date.now(),
    payload: bridgePayload
  });
}

/**
 * 派工至既有 muse-relay 溝通橋；測試可覆寫 lv2DispatchBridgeJobForTests_。
 * @returns {{ ok: boolean, code?: string, message?: string, message_id?: string }}
 */
function lv2DispatchBridgeJob_(bridgePayload) {
  if (typeof lv2DispatchBridgeJobForTests_ === 'function') {
    return lv2DispatchBridgeJobForTests_(bridgePayload);
  }
  var base = lv2MuseRelayBaseUrl_();
  var key = lv2ResolveInboundBridgeKey_();
  if (!base || !key) {
    return {
      ok: false,
      code: 'BRIDGE_NOT_CONFIGURED',
      message: '溝通橋網址（RELAY_PUBLIC_URL）或 Bridge 金鑰未設定'
    };
  }
  try {
    var res = UrlFetchApp.fetch(base + '/api/svc/lv2_assistant/dispatch', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + key },
      payload: JSON.stringify(bridgePayload),
      muteHttpExceptions: true
    });
    var code = res.getResponseCode();
    var body = {};
    try {
      body = JSON.parse(res.getContentText() || '{}');
    } catch (parseErr) {
      body = {};
    }
    if (code < 200 || code >= 300 || body.ok !== true) {
      return {
        ok: false,
        code: String(body.error_code || 'BRIDGE_DISPATCH_FAILED'),
        message: String(body.message || '溝通橋派工失敗')
      };
    }
    return { ok: true, message_id: body.message_id != null ? String(body.message_id) : '' };
  } catch (fetchErr) {
    return { ok: false, code: 'BRIDGE_DISPATCH_FAILED', message: '溝通橋連線失敗' };
  }
}

function lv2AssertBridgeAuth_(payload) {
  var expected = lv2ResolveInboundBridgeKey_();
  if (!expected) return { ok: false, code: 'BRIDGE_NOT_CONFIGURED', message: 'Lv2 Bridge 未設定' };
  var given = payload && payload.lv2_assistant_bridge_key != null
    ? String(payload.lv2_assistant_bridge_key).trim()
    : String((payload && payload.secret) || '').trim();
  var eq = typeof etBridgeSafeEqual_ === 'function'
    ? etBridgeSafeEqual_(given, expected)
    : (given === expected && given.length > 0);
  if (!eq) return { ok: false, code: 'FORBIDDEN', message: 'Bridge 金鑰無效' };
  if (payload && payload.lv2_assistant_bridge_key != null) delete payload.lv2_assistant_bridge_key;
  if (payload && payload.secret != null) delete payload.secret;
  var agentId = payload && payload.bridge_agent && payload.bridge_agent.agent_id
    ? String(payload.bridge_agent.agent_id) : '';
  if (!agentId || !LV2_BRIDGE_AGENT_WHITELIST_[agentId]) {
    return { ok: false, code: 'FORBIDDEN_AGENT', message: 'Bridge agent 不在白名單' };
  }
  return { ok: true, actor: 'bridge:' + agentId };
}

function lv2Response_(result) {
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function lv2MaybePersistJobTimeout_(ss, job, nowMs) {
  if (!job) return job;
  var status = String(job.status || '').toLowerCase();
  if (status === 'timed_out') {
    return lv2EnrichJobWithRetentionView_(job, nowMs);
  }
  if (status !== 'processing') {
    return lv2EnrichJobWithRetentionView_(job, nowMs);
  }
  var to = lv2EvaluateJobProcessingTimeout_({
    status: job.status,
    processing_started_at_ms: job.processing_started_at_ms,
    now_ms: nowMs
  });
  if (!to.timed_out) {
    return lv2EnrichJobWithRetentionView_(job, nowMs);
  }
  job.status = 'timed_out';
  job.updated_at_ms = nowMs;
  job.audit = lv2RecordAuditEvent_(job.audit, {
    at_ms: nowMs,
    actor: 'system',
    action: 'processing_timed_out'
  });
  if (ss) lv2SaveJob_(ss, job);
  return lv2EnrichJobWithRetentionView_(job, nowMs);
}

function lv2ApplyJobTimeoutView_(job, nowMs, ss) {
  if (!job) return job;
  if (ss) return lv2MaybePersistJobTimeout_(ss, job, nowMs);
  return lv2MaybePersistJobTimeout_(null, job, nowMs);
}

function handleLv2AssistantJobCreate_(payload) {
  var sim = lv2RejectClientSimAuth_(payload);
  if (!sim.ok) return lv2Response_({ success: false, code: sim.code, message: sim.message });
  var auth = etResolvePageAuth_(payload, true);
  if (!auth.ok) return lv2Response_({ success: false, message: auth.message });
  if ((auth.permission || 0) < LV2_PERMISSION_MIN_) {
    return lv2Response_({ success: false, code: 'PERMISSION_TOO_LOW', message: '權限不足（需 ≥2）' });
  }
  var idemKey = String((payload && payload.idempotency_key) || '').trim();
  if (!idemKey) return lv2Response_({ success: false, code: 'MISSING_IDEMPOTENCY', message: '缺少 idempotency_key' });
  var result = etWithLock_(function () {
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabs_(ss);
    var instruction = String((payload && payload.instruction_text) || '').trim();
    var taskType = String((payload && payload.task_type) || '').trim();
    var projectId = String((payload && payload.project_id) || '').trim();
    var textCheck = lv2ScanInstructionForForbiddenRequests_(instruction);
    if (!textCheck.ok) return { success: false, code: textCheck.code, message: textCheck.message };
    if (LV2_GB92_TASK_TYPES_.indexOf(taskType) < 0) {
      return { success: false, code: 'INVALID_TASK_TYPE', message: '無效的 task_type' };
    }
    var authorized = lv2ListAuthorizedProjectIds_(auth);
    if (!projectId && authorized.length) projectId = authorized[0];
    var caseAuth = lv2AssertEmployeeCaseAuthorization_({
      employee_user_id: auth.user_id,
      project_id: projectId,
      authorized_project_ids: authorized
    });
    if (!caseAuth.ok) return { success: false, code: caseAuth.code, message: caseAuth.message };
    var payloadHash = lv2CanonicalJobCreateHash_(payload);
    var prior = lv2LoadIdem_(ss, LV2_META_IDEM_PREFIX_ + idemKey);
    var idem = lv2EvaluateIdempotencySubmit_({
      idempotencyKey: idemKey,
      priorRecord: prior,
      payloadHash: payloadHash,
      actorId: auth.user_id
    });
    if (!idem.ok) return { success: false, code: idem.code, message: idem.message };
    if (idem.mode === 'replay' && idem.item) {
      return { success: true, replay: true, job: lv2EnrichJobWithRetentionView_(idem.item, Date.now()) };
    }
    var jobId = 'gb92-' + Date.now() + '-' + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    var createdAt = Date.now();
    var job = {
      job_id: jobId,
      task_ref: LV2_GB92_TASK_ID_,
      task_type: taskType,
      requester_user_id: auth.user_id,
      project_id: projectId,
      instruction_text: instruction,
      input_file_ids: [],
      result_file_ids: [],
      status: 'awaiting_upload',
      idempotency_key: idemKey,
      job_folder_path: lv2BuildJobFolderPath_(projectId, jobId),
      created_at_ms: createdAt,
      updated_at_ms: createdAt,
      audit: lv2RecordAuditEvent_(null, {
        at_ms: createdAt,
        actor: auth.user_id,
        action: 'job_created',
        detail: projectId
      })
    };
    lv2SaveJob_(ss, job);
    lv2AppendJobIndex_(ss, auth.user_id, jobId);
    lv2SaveIdem_(ss, LV2_META_IDEM_PREFIX_ + idemKey, {
      payload_hash: payloadHash,
      actor_id: auth.user_id,
      item: job
    });
    return {
      success: true,
      replay: false,
      job: lv2EnrichJobWithRetentionView_(job, createdAt),
      attachment_policy: LV2_PHASE1_ATTACHMENT_POLICY_
    };
  });
  return lv2Response_(result);
}

function handleLv2AssistantUploadPrepare_(payload) {
  var sim = lv2RejectClientSimAuth_(payload);
  if (!sim.ok) return lv2Response_({ success: false, code: sim.code, message: sim.message });
  var auth = etResolvePageAuth_(payload, true);
  if (!auth.ok) return lv2Response_({ success: false, message: auth.message });
  var policy = lv2AssertPhase1AttachmentPolicy_({ upload_kind: String((payload && payload.upload_kind) || 'direct_bytes') });
  return lv2Response_({
    success: false,
    code: policy.code || 'PHASE1_DIRECT_UPLOAD_DISABLED',
    message: policy.message || '第一期僅接受已授權公司 Dropbox 連結，不開直傳'
  });
}

function handleLv2AssistantJobAttachInput_(payload) {
  var sim = lv2RejectClientSimAuth_(payload);
  if (!sim.ok) return lv2Response_({ success: false, code: sim.code, message: sim.message });
  var auth = etResolvePageAuth_(payload, true);
  if (!auth.ok) return lv2Response_({ success: false, message: auth.message });
  var policy = lv2AssertPhase1AttachmentPolicy_({ upload_kind: 'authorized_link' });
  if (!policy.ok) return lv2Response_({ success: false, code: policy.code, message: policy.message });
  var jobId = String((payload && payload.job_id) || '').trim();
  var url = String((payload && payload.url) || '').trim();
  var fileIdHint = String((payload && payload.file_id) || '').trim();
  var result = etWithLock_(function () {
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabs_(ss);
    var job = lv2LoadJob_(ss, jobId);
    var scope = lv2AssertJobScopedToUser_(job, auth.user_id);
    if (!scope.ok) return { success: false, code: scope.code, message: scope.message };
    if (job.revoked_at_ms != null || job.status === 'revoked') {
      return { success: false, code: 'JOB_REVOKED', message: '工作已撤銷' };
    }
    var shared = url ? lv2DropboxSharingMetadata_(url) : { ok: true, metadata: { resolved: true } };
    if (!shared.ok) return { success: false, code: shared.code, message: shared.message };
    var metaCheck = lv2EvaluateSharedLinkMetadata_(shared.metadata);
    if (!metaCheck.ok) return { success: false, code: metaCheck.code, message: metaCheck.message };
    var fileId = fileIdHint || String((shared.metadata && (shared.metadata.id || shared.metadata.file_id)) || '').trim();
    if (!fileId && url && shared.metadata && shared.metadata.id) {
      fileId = String(shared.metadata.id);
    }
    var refCheck = lv2ValidateControlledDropboxReference_({ file_id: fileId, url: url });
    if (!refCheck.ok) return { success: false, code: refCheck.code, message: refCheck.message };
    var fileMetaRes = lv2DropboxFileMetadata_(fileId);
    if (!fileMetaRes.ok) return { success: false, code: fileMetaRes.code, message: fileMetaRes.message };
    var filePath = String(
      (fileMetaRes.metadata && (fileMetaRes.metadata.path_display || fileMetaRes.metadata.path_lower)) || ''
    );
    var pathCheck = lv2ValidateDropboxPathForJob_({
      file_path: filePath,
      project_id: job.project_id,
      job_id: jobId,
      job_folder_path: job.job_folder_path
    });
    if (!pathCheck.ok) return { success: false, code: pathCheck.code, message: pathCheck.message };
    var sizeBytes = Number(fileMetaRes.metadata && fileMetaRes.metadata.size);
    if (!isFinite(sizeBytes) || sizeBytes <= 0) {
      return { success: false, code: 'INVALID_SIZE', message: '無法從 Dropbox 取得檔案大小' };
    }
    var fileRec = {
      file_id: fileId,
      job_id: jobId,
      project_id: job.project_id,
      size_bytes: sizeBytes,
      job_folder_path: job.job_folder_path,
      file_parent_path: pathCheck.file_parent_path,
      allowed_readers: [auth.user_id],
      source: 'authorized_link'
    };
    lv2SaveFileRecord_(ss, fileRec);
    job.input_file_ids = job.input_file_ids || [];
    if (job.input_file_ids.indexOf(fileId) < 0) job.input_file_ids.push(fileId);
    var jobStatus = String(job.status || '').toLowerCase();
    if (jobStatus !== 'processing' && jobStatus !== 'done' && jobStatus !== 'timed_out') {
      job.status = 'awaiting_upload';
    }
    job.updated_at_ms = Date.now();
    job.audit = lv2RecordAuditEvent_(job.audit, {
      actor: auth.user_id,
      action: 'input_link_attached',
      detail: fileId
    });
    lv2SaveJob_(ss, job);
    return { success: true, file_id: fileId, job: lv2EnrichJobWithRetentionView_(job, Date.now()) };
  });
  return lv2Response_(result);
}

function handleLv2AssistantJobRequestDispatch_(payload) {
  var sim = lv2RejectClientSimAuth_(payload);
  if (!sim.ok) return lv2Response_({ success: false, code: sim.code, message: sim.message });
  var auth = etResolvePageAuth_(payload, true);
  if (!auth.ok) return lv2Response_({ success: false, message: auth.message });
  var jobId = String((payload && payload.job_id) || '').trim();
  var fileId = String((payload && payload.file_id) || '').trim();
  var idemKey = String((payload && payload.idempotency_key) || '').trim();
  var expectedSize = Number((payload && payload.expected_size_bytes) || 0);
  var result = etWithLock_(function () {
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabs_(ss);
    var job = lv2LoadJob_(ss, jobId);
    var scope = lv2AssertJobScopedToUser_(job, auth.user_id);
    if (!scope.ok) return { success: false, code: scope.code, message: scope.message };
    if (job.revoked_at_ms != null || job.status === 'revoked') {
      return { success: false, code: 'JOB_REVOKED', message: '工作已撤銷' };
    }
    if (job.status === 'done') {
      return { success: false, code: 'JOB_ALREADY_DONE', message: '工作已完成' };
    }
    var file = lv2LoadFileRecord_(ss, jobId, fileId);
    if (!file) return { success: false, code: 'FILE_NOT_FOUND', message: '找不到檔案紀錄' };
    var authorized = lv2ListAuthorizedProjectIds_(auth);
    var gate = lv2ValidateUploadVerificationGate_({
      job_id: jobId,
      file_id: fileId,
      project_id: job.project_id,
      authorized_project_ids: authorized,
      expected_size_bytes: expectedSize || file.size_bytes,
      verified_size_bytes: file.size_bytes,
      upload_status: 'complete',
      owner_user_id: auth.user_id,
      uploader_user_id: auth.user_id,
      job_folder_path: file.job_folder_path,
      file_parent_path: file.file_parent_path,
      permission_verified: true,
      staging_acl_isolated: true,
      folder_members: ['company_service']
    });
    if (!gate.ok) return { success: false, code: gate.code, message: gate.message, dispatched: false };
    var built = lv2BuildBridgeJobSubmitPayload_({
      job_id: jobId,
      idempotency_key: idemKey,
      task_type: job.task_type,
      instruction_text: job.instruction_text,
      controlled_links: [{ kind: 'dropbox', file_id: fileId }]
    });
    if (!built.ok) return { success: false, code: built.code, message: built.message };
    var dispatchKey = LV2_META_DISPATCH_PREFIX_ + idemKey;
    var payloadHash = etSha256HexBridge_(etCanonicalJsonBridge_(built.payload));
    var prior = lv2LoadIdem_(ss, LV2_META_IDEM_PREFIX_ + dispatchKey);
    var idem = lv2EvaluateIdempotencySubmit_({
      idempotencyKey: idemKey,
      priorRecord: prior,
      payloadHash: payloadHash,
      actorId: auth.user_id
    });
    if (!idem.ok) return { success: false, code: idem.code, message: idem.message };
    if (idem.mode === 'replay') {
      return { success: true, replay: true, dispatched: false, bridge_payload: built.payload };
    }
    if (job.status === 'processing' || job.status === 'timed_out') {
      return { success: false, code: 'JOB_BUSY', message: '工作處理中或已逾時，不可重送派工', dispatched: false };
    }
    lv2PostBridgeOutbox_(ss, jobId, built.payload);
    var dispatchRes = lv2DispatchBridgeJob_(built.payload);
    if (!dispatchRes.ok) {
      return {
        success: false,
        code: dispatchRes.code || 'BRIDGE_DISPATCH_FAILED',
        message: dispatchRes.message || '溝通橋派工失敗',
        dispatched: false
      };
    }
    var startedAt = Date.now();
    job.status = 'processing';
    job.processing_started_at_ms = startedAt;
    job.updated_at_ms = startedAt;
    job.bridge_message_id = dispatchRes.message_id || undefined;
    job.audit = lv2RecordAuditEvent_(job.audit, {
      at_ms: startedAt,
      actor: auth.user_id,
      action: 'dispatch_started',
      detail: idemKey
    });
    lv2SaveJob_(ss, job);
    lv2SaveIdem_(ss, LV2_META_IDEM_PREFIX_ + dispatchKey, {
      payload_hash: payloadHash,
      actor_id: auth.user_id,
      item: { job_id: jobId, dispatched: true }
    });
    return { success: true, replay: false, dispatched: true, bridge_payload: built.payload };
  });
  return lv2Response_(result);
}

function handleLv2AssistantJobList_(payload) {
  var sim = lv2RejectClientSimAuth_(payload);
  if (!sim.ok) return lv2Response_({ success: false, code: sim.code, message: sim.message });
  var auth = etResolvePageAuth_(payload, false);
  if (!auth.ok) return lv2Response_({ success: false, message: auth.message });
  var ss = getEmployeeTodoSpreadsheet();
  etEnsureTabs_(ss);
  var ids = lv2ListJobIdsForUser_(ss, auth.user_id);
  var now = Date.now();
  var jobs = [];
  for (var i = 0; i < ids.length; i++) {
    var job = lv2LoadJob_(ss, ids[i]);
    if (!job || job.requester_user_id !== auth.user_id) continue;
    jobs.push(lv2ApplyJobTimeoutView_(job, now, ss));
  }
  return lv2Response_({ success: true, jobs: jobs });
}

function handleLv2AssistantJobGet_(payload) {
  var sim = lv2RejectClientSimAuth_(payload);
  if (!sim.ok) return lv2Response_({ success: false, code: sim.code, message: sim.message });
  var auth = etResolvePageAuth_(payload, false);
  if (!auth.ok) return lv2Response_({ success: false, message: auth.message });
  var jobId = String((payload && payload.job_id) || '').trim();
  var ss = getEmployeeTodoSpreadsheet();
  var job = lv2LoadJob_(ss, jobId);
  var scope = lv2AssertJobScopedToUser_(job, auth.user_id);
  if (!scope.ok) return lv2Response_({ success: false, code: scope.code, message: scope.message });
  return lv2Response_({ success: true, job: lv2ApplyJobTimeoutView_(job, Date.now(), ss) });
}

function handleLv2AssistantJobRevoke_(payload) {
  var sim = lv2RejectClientSimAuth_(payload);
  if (!sim.ok) return lv2Response_({ success: false, code: sim.code, message: sim.message });
  var auth = etResolvePageAuth_(payload, true);
  if (!auth.ok) return lv2Response_({ success: false, message: auth.message });
  var jobId = String((payload && payload.job_id) || '').trim();
  var result = etWithLock_(function () {
    var ss = getEmployeeTodoSpreadsheet();
    var job = lv2LoadJob_(ss, jobId);
    var rev = lv2EvaluateJobRevocation_({ job: job, actor_user_id: auth.user_id });
    if (!rev.ok) return { success: false, code: rev.code, message: rev.message };
    if (rev.mode === 'revoked' && rev.job) {
      rev.job.updated_at_ms = Date.now();
      lv2SaveJob_(ss, rev.job);
    }
    return { success: true, job: lv2EnrichJobWithRetentionView_(rev.job || job, Date.now()) };
  });
  return lv2Response_(result);
}

function handleLv2AssistantJobPatchFromBridge_(payload) {
  var bridgeAuth = lv2AssertBridgeAuth_(payload);
  if (!bridgeAuth.ok) return lv2Response_({ success: false, code: bridgeAuth.code, message: bridgeAuth.message });
  var jobId = String((payload && payload.job_id) || '').trim();
  var status = String((payload && payload.status) || '').trim().toLowerCase();
  var result = etWithLock_(function () {
    var ss = getEmployeeTodoSpreadsheet();
    var job = lv2LoadJob_(ss, jobId);
    if (!job) return { success: false, code: 'NOT_FOUND', message: '找不到工作' };
    if (job.status === 'revoked') return { success: false, code: 'JOB_REVOKED', message: '工作已撤銷' };
    if (Array.isArray(payload.result_file_ids)) job.result_file_ids = payload.result_file_ids.slice();
    if (payload.worker_summary_text != null) job.worker_summary_text = String(payload.worker_summary_text);
    if (status) job.status = status;
    job.updated_at_ms = Date.now();
    job.audit = lv2RecordAuditEvent_(job.audit, {
      at_ms: job.updated_at_ms,
      actor: bridgeAuth.actor,
      action: 'bridge_patch',
      detail: status || ''
    });
    lv2SaveJob_(ss, job);
    return { success: true, job: lv2EnrichJobWithRetentionView_(job, job.updated_at_ms) };
  });
  return lv2Response_(result);
}