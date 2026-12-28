/**
 * employee_todo.js — 派工／員工待辦（原 mantledb room → Google 試算表）
 * 頁面：todo_list / todo_add / todo_update / todo_delete / todo_reorder /
 *       todo_upsert_workers（LIFF 員工驗證）
 * TINA：tina_todo_*（secret 同 tina_answer；僅 dispatch tasks）
 * agent-bridge：agent_dispatch_list / agent_dispatch_upsert（EMPLOYEE_TODO_BRIDGE_KEY）
 */

var ET_TAB_DISPATCH_ = 'dispatch_tasks';
var ET_TAB_OFFICE_ = 'office_tasks';
var ET_TAB_WORKERS_ = 'workers';
var ET_TAB_ASSIGNERS_ = 'assigners';
var ET_TAB_DELETED_IDS_ = 'deleted_ids';
var ET_TAB_META_ = 'meta';

var ET_DISPATCH_HEADERS_ = [
  'id', 'case_no', 'title', 'assignee_id', 'category', 'urgency', 'sort_order',
  'completed', 'due_date', 'completed_at', 'created_at', 'detail', 'worker_note',
  'assigner', 'trashed_at', 'pinned', 'deleted_at', 'updated_at_ms'
];

var ET_OFFICE_HEADERS_ = [
  'id', 'title', 'assignee_id', 'sort_order', 'completed', 'completed_at', 'created_at',
  'deleted_at', 'updated_at_ms'
];

var ET_WORKER_HEADERS_ = ['id', 'name', 'archived', 'deleted_at'];
var ET_ASSIGNER_HEADERS_ = ['name', 'deleted_at'];
var ET_DELETED_HEADERS_ = ['id'];
var ET_META_HEADERS_ = ['key', 'value'];

var ET_DISPATCH_ASSIGNEES_ = ['ops-ende', 'ops-ayong'];
/** 試算表未設定時，在 GAS 編輯器手動執行一次；將印出的 ID 填入 config_.js */
function setupEmployeeTodoSpreadsheet_() {
  var id = typeof getEmployeeTodoSpreadsheetId === 'function' ? getEmployeeTodoSpreadsheetId() : '';
  var ss;
  if (id) {
    ss = SpreadsheetApp.openById(id);
  } else {
    ss = SpreadsheetApp.create('員工待辦（派工）');
    Logger.log('請將試算表 ID 填入 config_.js → DEFAULT_EMPLOYEE_TODO_SPREADSHEET_ID_');
    Logger.log('spreadsheetId=' + ss.getId());
  }
  etEnsureTabs_(ss);
  Logger.log('員工待辦表：' + ss.getUrl());
  return { success: true, spreadsheetId: ss.getId(), url: ss.getUrl() };
}

/** 讀取路徑勿每次排版／寫表頭；寫入與 setup 才跑完整 ensure */
var ET_TABS_ENSURED_IN_RUNTIME_ = false;

function etEnsureTabs_(ss) {
  etEnsureSheet_(ss, ET_TAB_DISPATCH_, ET_DISPATCH_HEADERS_);
  etEnsureSheet_(ss, ET_TAB_OFFICE_, ET_OFFICE_HEADERS_);
  etEnsureSheet_(ss, ET_TAB_WORKERS_, ET_WORKER_HEADERS_);
  etEnsureSheet_(ss, ET_TAB_ASSIGNERS_, ET_ASSIGNER_HEADERS_);
  etEnsureSheet_(ss, ET_TAB_DELETED_IDS_, ET_DELETED_HEADERS_);
  etEnsureSheet_(ss, ET_TAB_META_, ET_META_HEADERS_);
  ET_TABS_ENSURED_IN_RUNTIME_ = true;
}

/** list 熱路徑：分頁已存在就略過 setNumberFormat／frozenRows */
function etEnsureTabsForRead_(ss) {
  if (ET_TABS_ENSURED_IN_RUNTIME_) return;
  var need = [
    ET_TAB_DISPATCH_, ET_TAB_OFFICE_, ET_TAB_WORKERS_,
    ET_TAB_ASSIGNERS_, ET_TAB_DELETED_IDS_, ET_TAB_META_
  ];
  for (var i = 0; i < need.length; i++) {
    if (!ss.getSheetByName(need[i])) {
      etEnsureTabs_(ss);
      return;
    }
  }
  ET_TABS_ENSURED_IN_RUNTIME_ = true;
}

var ET_LIST_CACHE_KEY_ = 'et:list:doc:v1';
var ET_LIST_CACHE_TTL_SEC_ = 45;
var ET_LIFF_CACHE_TTL_SEC_ = 7 * 60;

function etListCacheGet_() {
  try {
    var raw = CacheService.getScriptCache().get(ET_LIST_CACHE_KEY_);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function etListCachePut_(doc) {
  try {
    var payload = JSON.stringify(doc);
    // CacheService 單鍵約 100KB；過大就略過
    if (payload.length > 90000) return;
    CacheService.getScriptCache().put(ET_LIST_CACHE_KEY_, payload, ET_LIST_CACHE_TTL_SEC_);
  } catch (e) {
    /* ignore */
  }
}

function etListCacheInvalidate_() {
  try {
    CacheService.getScriptCache().remove(ET_LIST_CACHE_KEY_);
  } catch (e) {
    /* ignore */
  }
}

function etLiffAuthCacheKey_(token) {
  var s = String(token || '');
  var h = 0;
  for (var i = 0; i < s.length; i++) {
    h = ((h << 5) - h) + s.charCodeAt(i);
    h |= 0;
  }
  return 'et:liff:' + String(h);
}

/** LINE 身分快取 7 分（讀取路徑）；寫入仍走 strict LIFF */
function etResolvePageAuthCached_(payload, requireWrite) {
  if (requireWrite) return etResolvePageAuth_(payload, true);
  var token = typeof msExtractLiffToken_ === 'function' ? msExtractLiffToken_(payload) : '';
  if (!token) return etResolvePageAuth_(payload, false);
  var key = etLiffAuthCacheKey_(token);
  try {
    var cached = CacheService.getScriptCache().get(key);
    if (cached) {
      var parsed = JSON.parse(cached);
      if (parsed && parsed.ok && parsed.user_id) return parsed;
    }
  } catch (e) {
    /* fall through */
  }
  var auth = etResolvePageAuth_(payload, false);
  if (auth && auth.ok) {
    try {
      CacheService.getScriptCache().put(key, JSON.stringify({
        ok: true,
        actor_type: auth.actor_type || 'employee',
        user_id: auth.user_id,
        display_name: auth.display_name || '',
        permission: auth.permission || 0,
        is_customer: false
      }), ET_LIFF_CACHE_TTL_SEC_);
    } catch (e2) {
      /* ignore */
    }
  }
  return auth;
}

function etEnsureSheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  var n = headers.length;
  var row1 = sh.getRange(1, 1, 1, n).getValues()[0];
  var blank = row1.every(function (c) { return c === '' || c == null; });
  if (blank || String(row1[0]) !== headers[0]) {
    sh.getRange(1, 1, 1, n).setValues([headers]);
  }
  sh.setFrozenRows(1);
  if (name === ET_TAB_DISPATCH_) {
    var caseCol = headers.indexOf('case_no') + 1;
    var dueCol = headers.indexOf('due_date') + 1;
    var maxRows = typeof sh.getMaxRows === 'function' ? sh.getMaxRows() : 1000;
    if (maxRows < 2) maxRows = 1000;
    var numRows = maxRows - 1;
    if (caseCol > 0) {
      sh.getRange(2, caseCol, numRows, 1).setNumberFormat('@');
    }
    if (dueCol > 0) {
      sh.getRange(2, dueCol, numRows, 1).setNumberFormat('@');
    }
  }
  return sh;
}

function etWithLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    return { success: false, message: '系統忙碌，請稍後再試' };
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function etAssertTinaSecret_(payload) {
  var given = String((payload && payload.secret) || '');
  if (payload) delete payload.secret;
  var expect = typeof getTinaAnswerAuthSecret_ === 'function' ? getTinaAnswerAuthSecret_() : '';
  if (!expect) return { ok: false, message: 'tina todo auth not configured' };
  if (typeof tinaSafeEqual_ !== 'function' || !tinaSafeEqual_(given, expect)) {
    return { ok: false, message: 'forbidden' };
  }
  return { ok: true };
}

function etSafeClientError_() {
  return { success: false, message: '系統錯誤，請稍後再試' };
}

/** 頁面 API：一律 LIFF id token；禁止僅傳 userId。寫入走 strict（≥2），讀取驗 token + 員工表（≥1）。 */
function etResolvePageAuth_(payload, requireWrite) {
  var minPerm = requireWrite ? 2 : 1;
  if (typeof msResolveStaffPreviewAuthStrictLiff_ !== 'function') {
    return { ok: false, message: '缺少員工驗證模組' };
  }
  var token = typeof msExtractLiffToken_ === 'function' ? msExtractLiffToken_(payload) : '';
  if (!token) {
    return { ok: false, message: '缺少 liff_id_token' };
  }
  if (requireWrite) {
    var strict = msResolveStaffPreviewAuthStrictLiff_(payload);
    if (!strict.ok) return strict;
    if ((strict.permission || 0) < minPerm) {
      return { ok: false, message: '權限不足（寫入需權限 ≥ ' + minPerm + '）' };
    }
    return strict;
  }
  var line = typeof verifyAccountingLiffIdToken_ === 'function'
    ? verifyAccountingLiffIdToken_(token) : null;
  if (!line || !line.user_id) return { ok: false, message: 'LIFF 驗證失敗' };
  var profile = typeof _getUserProfileById_ === 'function'
    ? _getUserProfileById_(line.user_id) : null;
  if (!profile) return { ok: false, message: '找不到員工資料' };
  if ((profile.permission || 0) < minPerm) {
    return { ok: false, message: '權限不足（需權限 ≥ ' + minPerm + '）' };
  }
  return {
    ok: true,
    actor_type: 'employee',
    user_id: line.user_id,
    display_name: profile.userName || line.display_name || line.user_id,
    permission: profile.permission || 0,
    is_customer: false
  };
}

function etNormalizeUrgency_(u) {
  var v = String(u || 'normal').trim().toLowerCase();
  if (v === 'urgent' || v === 'normal' || v === 'low') return v;
  return 'normal';
}

function etNormalizeCategory_(c) {
  var v = String(c || 'todo').trim().toLowerCase();
  if (v === 'priority' || v === 'todo' || v === 'reminder') return v;
  return 'todo';
}

function etBool_(v) {
  if (v === true || v === 1) return true;
  if (v === false || v === 0 || v == null || v === '') return false;
  var s = String(v).trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes' || s === 'y';
}

/** 僅接受有限數字或純數字字串（拒絕 true、[]、空白→0、科學記號等） */
function etReorderParseOneOrderField_(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'boolean' || Array.isArray(raw)) return null;
  if (typeof raw !== 'string') return null;
  var s = raw.trim();
  if (!s || !/^-?\d+$/.test(s)) return null;
  var n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** todo_reorder 單筆：前端可能送 order 或 sort_order（試算表欄名）；前者無效才試後者 */
function etReorderItemOrder_(item) {
  if (!item || typeof item !== 'object') return NaN;
  var keys = ['order', 'sort_order', 'sortOrder'];
  for (var i = 0; i < keys.length; i++) {
    var n = etReorderParseOneOrderField_(item[keys[i]]);
    if (n != null) return n;
  }
  return NaN;
}

function etNumOrEmpty_(v) {
  if (v === '' || v == null) return '';
  var n = Number(v);
  return isNaN(n) ? '' : n;
}

/** 試算表可能把 yyyy-MM-dd 自動轉成 Date；讀出時統一為字串 */
function etSheetTextCellValue_(val) {
  if (val === '' || val == null) return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, 'Asia/Taipei', 'yyyy-MM-dd');
  }
  return String(val);
}

function etRowToDispatchTask_(row) {
  if (!row || !row[0]) return null;
  var caseNoRaw = etSheetTextCellValue_(row[1]);
  var dueRaw = etSheetTextCellValue_(row[8]);
  return {
    id: String(row[0]),
    caseNo: caseNoRaw ? caseNoRaw : undefined,
    title: String(row[2] || ''),
    assigneeId: String(row[3] || ''),
    category: etNormalizeCategory_(row[4]),
    urgency: etNormalizeUrgency_(row[5]),
    order: Number(row[6]) || 0,
    completed: etBool_(row[7]),
    dueDate: dueRaw ? dueRaw : undefined,
    completedAt: etNumOrEmpty_(row[9]) || undefined,
    createdAt: etNumOrEmpty_(row[10]) || undefined,
    detail: row[11] ? String(row[11]) : undefined,
    workerNote: row[12] ? String(row[12]) : undefined,
    assigner: row[13] ? String(row[13]) : undefined,
    trashedAt: etNumOrEmpty_(row[14]) || undefined,
    pinned: etBool_(row[15]) || undefined
  };
}

function etDispatchTaskToRow_(t, deletedAt, updatedAtMs) {
  var now = updatedAtMs || Date.now();
  var completed = etBool_(t.done) || etBool_(t.completed);
  return [
    String(t.id || ''),
    t.caseNo != null ? String(t.caseNo) : '',
    String(t.title || ''),
    String(t.assigneeId || ''),
    etNormalizeCategory_(t.category),
    etNormalizeUrgency_(t.urgency),
    Number(t.order) || 0,
    completed,
    t.dueDate ? String(t.dueDate) : '',
    t.completedAt != null && t.completedAt !== '' ? Number(t.completedAt) : '',
    t.createdAt != null && t.createdAt !== '' ? Number(t.createdAt) : now,
    t.detail ? String(t.detail) : '',
    t.workerNote ? String(t.workerNote) : '',
    t.assigner ? String(t.assigner) : '',
    t.trashedAt != null && t.trashedAt !== '' ? Number(t.trashedAt) : '',
    etBool_(t.pinned),
    deletedAt != null && deletedAt !== '' ? Number(deletedAt) : '',
    now
  ];
}

function etRowToOfficeTask_(row) {
  if (!row || !row[0]) return null;
  return {
    id: String(row[0]),
    title: String(row[1] || ''),
    assigneeId: String(row[2] || ''),
    order: Number(row[3]) || 0,
    completed: etBool_(row[4]),
    completedAt: etNumOrEmpty_(row[5]) || undefined,
    createdAt: etNumOrEmpty_(row[6]) || undefined
  };
}

function etOfficeTaskToRow_(t, deletedAt, updatedAtMs) {
  var now = updatedAtMs || Date.now();
  return [
    String(t.id || ''),
    String(t.title || ''),
    String(t.assigneeId || ''),
    Number(t.order) || 0,
    etBool_(t.done) || etBool_(t.completed),
    t.completedAt != null && t.completedAt !== '' ? Number(t.completedAt) : '',
    t.createdAt != null && t.createdAt !== '' ? Number(t.createdAt) : now,
    deletedAt != null && deletedAt !== '' ? Number(deletedAt) : '',
    now
  ];
}

function etDataRowCount_(lastRow) {
  return Math.max(0, lastRow - 1);
}

function etReadSheetObjects_(sh, headers, mapFn, includeDeleted) {
  var last = sh.getLastRow();
  if (last < 2) return [];
  var width = headers.length;
  var values = sh.getRange(2, 1, etDataRowCount_(last), width).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    var delCol = headers.indexOf('deleted_at');
    if (delCol >= 0 && !includeDeleted) {
      var delVal = values[i][delCol];
      if (delVal !== '' && delVal != null && Number(delVal) > 0) continue;
    }
    var obj = mapFn(values[i]);
    if (obj) out.push(obj);
  }
  return out;
}

function etLoadDeletedIds_(ss) {
  var sh = ss.getSheetByName(ET_TAB_DELETED_IDS_);
  var last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, etDataRowCount_(last), 1).getValues()
    .map(function (r) { return String(r[0] || '').trim(); })
    .filter(Boolean);
}

function etLoadAssigners_(ss) {
  var sh = ss.getSheetByName(ET_TAB_ASSIGNERS_);
  return etReadSheetObjects_(sh, ET_ASSIGNER_HEADERS_, function (row) {
    var name = String(row[0] || '').trim();
    if (!name) return null;
    return name;
  }, false);
}

function etLoadWorkers_(ss) {
  var sh = ss.getSheetByName(ET_TAB_WORKERS_);
  return etReadSheetObjects_(sh, ET_WORKER_HEADERS_, function (row) {
    if (!row[0]) return null;
    return {
      id: String(row[0]),
      name: String(row[1] || row[0]),
      archived: etBool_(row[2]) || undefined
    };
  }, false);
}

function etGetMetaUpdatedAt_(ss) {
  var sh = ss.getSheetByName(ET_TAB_META_);
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var rows = sh.getRange(2, 1, etDataRowCount_(last), 2).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][0]) === 'updatedAt') {
      var n = Number(rows[i][1]);
      return isNaN(n) ? 0 : n;
    }
  }
  return 0;
}

function etBumpUpdatedAt_(ss, ts) {
  var sh = ss.getSheetByName(ET_TAB_META_);
  var last = sh.getLastRow();
  var targetRow = -1;
  if (last >= 2) {
    var rows = sh.getRange(2, 1, etDataRowCount_(last), 2).getValues();
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i][0]) === 'updatedAt') {
        targetRow = i + 2;
        break;
      }
    }
  }
  var val = ts || Date.now();
  if (targetRow > 0) {
    sh.getRange(targetRow, 2).setValue(val);
  } else {
    sh.appendRow(['updatedAt', val]);
  }
  return val;
}

function etBuildDocument_(ss) {
  var dispatchSh = ss.getSheetByName(ET_TAB_DISPATCH_);
  var officeSh = ss.getSheetByName(ET_TAB_OFFICE_);
  var deletedIds = etLoadDeletedIds_(ss);
  var deletedSet = Object.create(null);
  deletedIds.forEach(function (id) { deletedSet[id] = true; });
  var tasks = etReadSheetObjects_(dispatchSh, ET_DISPATCH_HEADERS_, etRowToDispatchTask_, false)
    .filter(function (t) { return t && t.id && !deletedSet[t.id]; });
  tasks.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
  var officeTasks = etReadSheetObjects_(officeSh, ET_OFFICE_HEADERS_, etRowToOfficeTask_, false)
    .filter(function (t) { return t && t.id && !deletedSet[t.id]; });
  officeTasks.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
  return {
    tasks: tasks,
    officeTasks: officeTasks,
    workers: etLoadWorkers_(ss),
    assigners: etLoadAssigners_(ss),
    deletedIds: deletedIds,
    updatedAt: etGetMetaUpdatedAt_(ss)
  };
}

function etFindDispatchRowIndex_(sh, taskId) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var ids = sh.getRange(2, 1, etDataRowCount_(last), 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(taskId)) return i + 2;
  }
  return -1;
}

function etRejectNonDispatchPayload_(payload) {
  if (!payload || typeof payload !== 'object') return null;
  var blocked = ['officeTasks', 'officeTask', 'workers', 'worker', 'assigners', 'deletedIds', 'updatedAt'];
  for (var i = 0; i < blocked.length; i++) {
    if (payload[blocked[i]] !== undefined) {
      return { success: false, message: 'tina_todo 僅允許 dispatch tasks，不可帶 ' + blocked[i] };
    }
  }
  return null;
}

function etValidateDispatchAssignee_(assigneeId, forTina) {
  var id = String(assigneeId || '').trim();
  if (!id) return { ok: false, message: '缺少 assigneeId' };
  if (forTina && ET_DISPATCH_ASSIGNEES_.indexOf(id) < 0) {
    return { ok: false, message: 'TINA 僅允許派給 ' + ET_DISPATCH_ASSIGNEES_.join(' 或 ') };
  }
  return { ok: true, assigneeId: id };
}

/** 是否工務自建（來源含「自建」） */
function etIsSelfCreatedAssigner_(assigner) {
  return String(assigner || '').indexOf('自建') >= 0;
}

/** 寫入時自動帶入派工者（員工顯示名）；保留「工務自建」等明確來源 */
function etApplyAssignerFromAuth_(task, auth, ss) {
  if (!task || !auth || !auth.ok) return task;
  var existing = String(task.assigner || '').trim();
  if (etIsSelfCreatedAssigner_(existing)) {
    if (ss) etRememberAssignerName_(ss, existing);
    return task;
  }
  var name = String(auth.display_name || '').trim();
  if (!name) return task;
  task.assigner = name;
  if (ss) etRememberAssignerName_(ss, name);
  return task;
}

/**
 * 工務端（clientRole=worker）只能改自建任務的標題／說明等；
 * 派工派來的只准勾完成／工務說明（本來就允許的欄位）。
 */
function etRestrictWorkerPatch_(existing, patch, clientRole) {
  if (String(clientRole || '') !== 'worker') return patch;
  if (etIsSelfCreatedAssigner_(existing && existing.assigner)) return patch;
  var allowed = { id: patch.id };
  var keys = ['completed', 'completedAt', 'workerNote', 'pinned', 'trashedAt'];
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (Object.prototype.hasOwnProperty.call(patch, k)) allowed[k] = patch[k];
  }
  return allowed;
}

function etRememberAssignerName_(ss, name) {
  var trimmed = String(name || '').trim();
  if (!trimmed || !ss) return;
  var sh = ss.getSheetByName(ET_TAB_ASSIGNERS_);
  if (!sh) return;
  var existing = etLoadAssigners_(ss);
  if (existing.indexOf(trimmed) >= 0) return;
  sh.appendRow([trimmed, '']);
}

function etTaskFieldPresent_(task, key) {
  if (!task || typeof task !== 'object') return false;
  if (key === 'completed') {
    return Object.prototype.hasOwnProperty.call(task, 'completed')
      || Object.prototype.hasOwnProperty.call(task, 'done');
  }
  return Object.prototype.hasOwnProperty.call(task, key);
}

/** 新增任務：必填 title、assigneeId */
function etValidateDispatchTaskInput_(task, forTina) {
  if (!task || typeof task !== 'object') {
    return { ok: false, message: '缺少 task 物件' };
  }
  var id = String(task.id || '').trim();
  if (id && id.length > 80) return { ok: false, message: 'task.id 過長' };
  var title = String(task.title || '').trim();
  if (!title) return { ok: false, message: '缺少 title' };
  var ae = etValidateDispatchAssignee_(task.assigneeId, forTina);
  if (!ae.ok) return ae;
  return {
    ok: true,
    task: {
      id: id,
      caseNo: task.caseNo != null ? String(task.caseNo).trim() : undefined,
      title: title,
      assigneeId: ae.assigneeId,
      category: etNormalizeCategory_(task.category),
      urgency: etNormalizeUrgency_(task.urgency),
      order: Number(task.order) || 0,
      completed: etBool_(task.done) || etBool_(task.completed),
      dueDate: task.dueDate ? String(task.dueDate).trim() : undefined,
      completedAt: task.completedAt != null ? Number(task.completedAt) : undefined,
      createdAt: task.createdAt != null ? Number(task.createdAt) : undefined,
      detail: task.detail ? String(task.detail).trim() : undefined,
      workerNote: task.workerNote ? String(task.workerNote).trim() : undefined,
      assigner: task.assigner ? String(task.assigner).trim() : undefined,
      trashedAt: task.trashedAt != null ? Number(task.trashedAt) : undefined,
      pinned: etBool_(task.pinned) || undefined
    }
  };
}

/** 更新任務：僅套用 request 內出現的欄位 */
function etValidateDispatchTaskPatch_(task, forTina) {
  if (!task || typeof task !== 'object') {
    return { ok: false, message: '缺少 task 物件' };
  }
  var id = String(task.id || '').trim();
  if (!id) return { ok: false, message: '缺少 task.id' };
  if (id.length > 80) return { ok: false, message: 'task.id 過長' };
  var patch = { id: id };
  if (etTaskFieldPresent_(task, 'title')) {
    patch.title = String(task.title || '').trim() || '未命名';
  }
  if (etTaskFieldPresent_(task, 'caseNo')) {
    patch.caseNo = task.caseNo != null ? String(task.caseNo).trim() : undefined;
  }
  if (etTaskFieldPresent_(task, 'assigneeId')) {
    var ae = etValidateDispatchAssignee_(task.assigneeId, forTina);
    if (!ae.ok) return ae;
    patch.assigneeId = ae.assigneeId;
  }
  if (etTaskFieldPresent_(task, 'category')) {
    patch.category = etNormalizeCategory_(task.category);
  }
  if (etTaskFieldPresent_(task, 'urgency')) {
    patch.urgency = etNormalizeUrgency_(task.urgency);
  }
  if (etTaskFieldPresent_(task, 'order')) {
    patch.order = Number(task.order) || 0;
  }
  if (etTaskFieldPresent_(task, 'completed')) {
    patch.completed = etBool_(task.done) || etBool_(task.completed);
  }
  if (etTaskFieldPresent_(task, 'dueDate')) {
    patch.dueDate = task.dueDate ? String(task.dueDate).trim() : undefined;
  }
  if (etTaskFieldPresent_(task, 'completedAt')) {
    patch.completedAt = task.completedAt != null ? Number(task.completedAt) : undefined;
  }
  if (etTaskFieldPresent_(task, 'createdAt')) {
    patch.createdAt = task.createdAt != null ? Number(task.createdAt) : undefined;
  }
  if (etTaskFieldPresent_(task, 'detail')) {
    patch.detail = task.detail ? String(task.detail).trim() : undefined;
  }
  if (etTaskFieldPresent_(task, 'workerNote')) {
    patch.workerNote = task.workerNote ? String(task.workerNote).trim() : undefined;
  }
  if (etTaskFieldPresent_(task, 'assigner')) {
    patch.assigner = task.assigner ? String(task.assigner).trim() : undefined;
  }
  if (etTaskFieldPresent_(task, 'trashedAt')) {
    patch.trashedAt = task.trashedAt != null ? Number(task.trashedAt) : undefined;
  }
  if (etTaskFieldPresent_(task, 'pinned')) {
    patch.pinned = etBool_(task.pinned) || undefined;
  }
  return { ok: true, patch: patch };
}

function etMergeDispatchTaskPatch_(existing, patch) {
  var merged = Object.assign({}, existing);
  Object.keys(patch).forEach(function (key) {
    if (key === 'id') return;
    merged[key] = patch[key];
  });
  if (etTaskFieldPresent_(patch, 'completed')) {
    if (patch.completed) {
      if (!merged.completedAt) merged.completedAt = Date.now();
    } else {
      merged.completedAt = undefined;
    }
  }
  return merged;
}

function etReadDispatchRowTask_(sh, rowIdx) {
  var w = ET_DISPATCH_HEADERS_.length;
  return etRowToDispatchTask_(sh.getRange(rowIdx, 1, 1, w).getValues()[0]);
}

function etWriteDispatchRowTask_(sh, rowIdx, task, updatedAtMs) {
  var w = ET_DISPATCH_HEADERS_.length;
  var delCol = ET_DISPATCH_HEADERS_.indexOf('deleted_at') + 1;
  var oldDeleted = sh.getRange(rowIdx, delCol).getValue();
  sh.getRange(rowIdx, 1, 1, w).setValues([etDispatchTaskToRow_(task, oldDeleted, updatedAtMs)]);
}

function etApplyDispatchTaskPatch_(sh, patch) {
  var rowIdx = etFindDispatchRowIndex_(sh, patch.id);
  if (rowIdx < 0) return { ok: false, message: '找不到任務' };
  var existing = etReadDispatchRowTask_(sh, rowIdx);
  var merged = etMergeDispatchTaskPatch_(existing, patch);
  var now = Date.now();
  etWriteDispatchRowTask_(sh, rowIdx, merged, now);
  return { ok: true, task: merged, updatedAt: now };
}

function handleTodoList_(payload) {
  var auth = etResolvePageAuthCached_(payload, false);
  if (!auth.ok) return { success: false, message: auth.message };
  try {
    var cached = etListCacheGet_();
    if (cached && cached.tasks) {
      return {
        success: true,
        tasks: cached.tasks,
        officeTasks: cached.officeTasks || [],
        workers: cached.workers || [],
        assigners: cached.assigners || [],
        deletedIds: cached.deletedIds || [],
        updatedAt: cached.updatedAt || 0,
        fromCache: true
      };
    }
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabsForRead_(ss);
    var doc = etBuildDocument_(ss);
    etListCachePut_(doc);
    return { success: true, tasks: doc.tasks, officeTasks: doc.officeTasks, workers: doc.workers,
      assigners: doc.assigners, deletedIds: doc.deletedIds, updatedAt: doc.updatedAt };
  } catch (e) {
    return etSafeClientError_();
  }
}

function handleTodoAdd_(payload) {
  var auth = etResolvePageAuth_(payload, true);
  if (!auth.ok) return { success: false, message: auth.message };
  var parsed = etValidateDispatchTaskInput_(payload.task || payload, false);
  if (!parsed.ok) return { success: false, message: parsed.message };
  return etWithLock_(function () {
    etListCacheInvalidate_();
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabs_(ss);
    var sh = ss.getSheetByName(ET_TAB_DISPATCH_);
    var task = parsed.task;
    if (!task.id) {
      task.id = 'task-' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    }
    if (etFindDispatchRowIndex_(sh, task.id) > 0) {
      return { success: false, message: '任務 id 已存在' };
    }
    if (!task.createdAt) task.createdAt = Date.now();
    if (task.completed && !task.completedAt) task.completedAt = Date.now();
    etApplyAssignerFromAuth_(task, auth, ss);
    var now = Date.now();
    sh.appendRow(etDispatchTaskToRow_(task, '', now));
    etBumpUpdatedAt_(ss, now);
    return { success: true, task: task, updatedAt: now };
  });
}

function handleTodoUpdate_(payload) {
  var auth = etResolvePageAuth_(payload, true);
  if (!auth.ok) return { success: false, message: auth.message };
  var parsed = etValidateDispatchTaskPatch_(payload.task || payload, false);
  if (!parsed.ok) return { success: false, message: parsed.message };
  return etWithLock_(function () {
    etListCacheInvalidate_();
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabs_(ss);
    var sh = ss.getSheetByName(ET_TAB_DISPATCH_);
    var existing = null;
    var rowIdx = etFindDispatchRowIndex_(sh, parsed.patch.id);
    if (rowIdx > 0) existing = etReadDispatchRowTask_(sh, rowIdx);
    var patch = etRestrictWorkerPatch_(existing, parsed.patch, payload.clientRole);
    var applied = etApplyDispatchTaskPatch_(sh, patch);
    if (!applied.ok) return { success: false, message: applied.message };
    etRememberAssignerName_(ss, auth.display_name);
    etBumpUpdatedAt_(ss, applied.updatedAt);
    return { success: true, task: applied.task, updatedAt: applied.updatedAt };
  });
}

function handleTodoDelete_(payload) {
  var auth = etResolvePageAuth_(payload, true);
  if (!auth.ok) return { success: false, message: auth.message };
  var taskId = String((payload.taskId || payload.id || (payload.task && payload.task.id)) || '').trim();
  if (!taskId) return { success: false, message: '缺少 taskId' };
  return etWithLock_(function () {
    etListCacheInvalidate_();
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabs_(ss);
    var sh = ss.getSheetByName(ET_TAB_DISPATCH_);
    var rowIdx = etFindDispatchRowIndex_(sh, taskId);
    if (rowIdx < 0) return { success: false, message: '找不到任務' };
    var now = Date.now();
    sh.getRange(rowIdx, ET_DISPATCH_HEADERS_.indexOf('deleted_at') + 1).setValue(now);
    sh.getRange(rowIdx, ET_DISPATCH_HEADERS_.indexOf('updated_at_ms') + 1).setValue(now);
    var delSh = ss.getSheetByName(ET_TAB_DELETED_IDS_);
    var existing = etLoadDeletedIds_(ss);
    if (existing.indexOf(taskId) < 0) delSh.appendRow([taskId]);
    etBumpUpdatedAt_(ss, now);
    return { success: true, id: taskId, updatedAt: now };
  });
}

function handleTodoReorder_(payload) {
  var auth = etResolvePageAuth_(payload, true);
  if (!auth.ok) return { success: false, message: auth.message };
  var orders = payload.orders || payload.items;
  if (!Array.isArray(orders) || !orders.length) {
    return { success: false, message: '缺少 orders 陣列（{id, order}）' };
  }
  return etWithLock_(function () {
    etListCacheInvalidate_();
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabs_(ss);
    var sh = ss.getSheetByName(ET_TAB_DISPATCH_);
    var now = Date.now();
    var updated = 0;
    for (var i = 0; i < orders.length; i++) {
      var item = orders[i];
      var id = String(item.id || '').trim();
      if (!id) continue;
      var rowIdx = etFindDispatchRowIndex_(sh, id);
      if (rowIdx < 0) continue;
      var order = etReorderItemOrder_(item);
      if (isNaN(order)) continue;
      sh.getRange(rowIdx, ET_DISPATCH_HEADERS_.indexOf('sort_order') + 1).setValue(order);
      sh.getRange(rowIdx, ET_DISPATCH_HEADERS_.indexOf('updated_at_ms') + 1).setValue(now);
      updated += 1;
    }
    if (!updated) return { success: false, message: '沒有任何任務被更新' };
    var ts = etBumpUpdatedAt_(ss, now);
    return { success: true, updated: updated, updatedAt: ts };
  });
}

/** 找 workers 分頁列（表頭列不算）；找不到回 -1 */
function etFindWorkerRowIndex_(sh, workerId) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var ids = sh.getRange(2, 1, etDataRowCount_(last), 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(workerId)) return i + 2;
  }
  return -1;
}

/**
 * 同步工務名單（新增／改名／封存）。派工頁「＋新增工務」必須寫進試算表，
 * 否則刷新後名單消失，中文名字也會變成隨機 ops-w-*。
 */
function handleTodoUpsertWorkers_(payload) {
  var auth = etResolvePageAuth_(payload, true);
  if (!auth.ok) return { success: false, message: auth.message };
  var list = payload.workers || payload.items;
  if (!Array.isArray(list) || !list.length) {
    return { success: false, message: '缺少 workers 陣列（{id, name, archived?}）' };
  }
  return etWithLock_(function () {
    etListCacheInvalidate_();
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabs_(ss);
    var sh = ss.getSheetByName(ET_TAB_WORKERS_);
    var now = Date.now();
    var upserted = 0;
    for (var i = 0; i < list.length; i++) {
      var w = list[i] || {};
      var id = String(w.id || '').trim().slice(0, 40);
      var name = String(w.name || '').trim();
      if (!id || id.indexOf('ops-') !== 0 || !name) continue;
      var archived = !!w.archived;
      var rowIdx = etFindWorkerRowIndex_(sh, id);
      // 封存只寫 archived；deleted_at 保持空，否則 etLoadWorkers_ 會整列略過
      if (rowIdx < 0) {
        sh.appendRow([id, name, archived, '']);
      } else {
        sh.getRange(rowIdx, 2).setValue(name);
        sh.getRange(rowIdx, 3).setValue(archived);
        sh.getRange(rowIdx, 4).setValue('');
      }
      upserted += 1;
    }
    if (!upserted) return { success: false, message: '沒有任何工務被更新' };
    var ts = etBumpUpdatedAt_(ss, now);
    return { success: true, upserted: upserted, updatedAt: ts };
  });
}

function handleTinaTodoList_(payload) {
  var sec = etAssertTinaSecret_(payload);
  if (!sec.ok) return { success: false, message: sec.message };
  var reject = etRejectNonDispatchPayload_(payload);
  if (reject) return reject;
  try {
    var cached = etListCacheGet_();
    if (cached && cached.tasks) {
      return { success: true, tasks: cached.tasks, updatedAt: cached.updatedAt || 0, fromCache: true };
    }
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabsForRead_(ss);
    var doc = etBuildDocument_(ss);
    etListCachePut_(doc);
    return { success: true, tasks: doc.tasks, updatedAt: doc.updatedAt };
  } catch (e) {
    return etSafeClientError_();
  }
}

function handleTinaTodoAdd_(payload) {
  var sec = etAssertTinaSecret_(payload);
  if (!sec.ok) return { success: false, message: sec.message };
  var reject = etRejectNonDispatchPayload_(payload);
  if (reject) return reject;
  var parsed = etValidateDispatchTaskInput_(payload.task || payload, true);
  if (!parsed.ok) return { success: false, message: parsed.message };
  return etWithLock_(function () {
    etListCacheInvalidate_();
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabs_(ss);
    var sh = ss.getSheetByName(ET_TAB_DISPATCH_);
    var task = parsed.task;
    if (!task.id) task.id = 'task-' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    if (etFindDispatchRowIndex_(sh, task.id) > 0) {
      return { success: false, message: '任務 id 已存在' };
    }
    if (!task.createdAt) task.createdAt = Date.now();
    if (task.completed && !task.completedAt) task.completedAt = Date.now();
    var now = Date.now();
    sh.appendRow(etDispatchTaskToRow_(task, '', now));
    etBumpUpdatedAt_(ss, now);
    return { success: true, task: task, updatedAt: now };
  });
}

function handleTinaTodoUpdate_(payload) {
  var sec = etAssertTinaSecret_(payload);
  if (!sec.ok) return { success: false, message: sec.message };
  var reject = etRejectNonDispatchPayload_(payload);
  if (reject) return reject;
  var parsed = etValidateDispatchTaskPatch_(payload.task || payload, true);
  if (!parsed.ok) return { success: false, message: parsed.message };
  return etWithLock_(function () {
    etListCacheInvalidate_();
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabs_(ss);
    var sh = ss.getSheetByName(ET_TAB_DISPATCH_);
    var applied = etApplyDispatchTaskPatch_(sh, parsed.patch);
    if (!applied.ok) return { success: false, message: applied.message };
    etBumpUpdatedAt_(ss, applied.updatedAt);
    return { success: true, task: applied.task, updatedAt: applied.updatedAt };
  });
}

function handleTinaTodoDelete_(payload) {
  var sec = etAssertTinaSecret_(payload);
  if (!sec.ok) return { success: false, message: sec.message };
  var reject = etRejectNonDispatchPayload_(payload);
  if (reject) return reject;
  var taskId = String((payload.taskId || payload.id || (payload.task && payload.task.id)) || '').trim();
  if (!taskId) return { success: false, message: '缺少 taskId' };
  return etWithLock_(function () {
    etListCacheInvalidate_();
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabs_(ss);
    var sh = ss.getSheetByName(ET_TAB_DISPATCH_);
    var rowIdx = etFindDispatchRowIndex_(sh, taskId);
    if (rowIdx < 0) return { success: false, message: '找不到任務' };
    var now = Date.now();
    sh.getRange(rowIdx, ET_DISPATCH_HEADERS_.indexOf('deleted_at') + 1).setValue(now);
    sh.getRange(rowIdx, ET_DISPATCH_HEADERS_.indexOf('updated_at_ms') + 1).setValue(now);
    var delSh = ss.getSheetByName(ET_TAB_DELETED_IDS_);
    var existing = etLoadDeletedIds_(ss);
    if (existing.indexOf(taskId) < 0) delSh.appendRow([taskId]);
    etBumpUpdatedAt_(ss, now);
    return { success: true, id: taskId, updatedAt: now };
  });
}

/**
 * 一次性：從 mantledb GET 匯入（勿在正式環境自動執行）。
 * @param {object} opts - { mantleKey: string, room: string, dryRun?: boolean }
 */
function migrateEmployeeTodoFromMantle_(opts) {
  opts = opts || {};
  var key = String(opts.mantleKey || '').trim();
  if (!key) throw new Error('請傳入 mantleKey（勿寫入 repo）');
  var room = String(opts.room || '').trim();
  if (!room) throw new Error('請傳入 room（勿寫入 repo）');
  var url = 'https://mantledb.sh/v2/' + encodeURIComponent(room) + '/room';
  var res = UrlFetchApp.fetch(url, {
    method: 'get',
    headers: { Accept: 'application/json', 'X-Mantle-Key': key },
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  if (code === 404) return { success: false, message: 'mantledb room 不存在' };
  if (code < 200 || code >= 300) {
    return { success: false, message: 'mantledb GET 失敗 HTTP ' + code };
  }
  var doc = JSON.parse(res.getContentText() || '{}');
  if (!doc || !Array.isArray(doc.tasks)) {
    return { success: false, message: 'mantledb 文件格式不符' };
  }
  if (opts.dryRun === true) {
    return {
      success: true,
      dryRun: true,
      counts: {
        tasks: (doc.tasks || []).length,
        officeTasks: (doc.officeTasks || []).length,
        workers: (doc.workers || []).length,
        assigners: (doc.assigners || []).length,
        deletedIds: (doc.deletedIds || []).length
      },
      updatedAt: doc.updatedAt
    };
  }
  return etWithLock_(function () {
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabs_(ss);
    etImportMantleDocument_(ss, doc);
    return { success: true, message: '匯入完成', updatedAt: etGetMetaUpdatedAt_(ss) };
  });
}

function etImportMantleDocument_(ss, doc) {
  var now = Date.now();
  var dispatchSh = ss.getSheetByName(ET_TAB_DISPATCH_);
  var officeSh = ss.getSheetByName(ET_TAB_OFFICE_);
  var workerSh = ss.getSheetByName(ET_TAB_WORKERS_);
  var assignerSh = ss.getSheetByName(ET_TAB_ASSIGNERS_);
  var delSh = ss.getSheetByName(ET_TAB_DELETED_IDS_);

  etClearDataRows_(dispatchSh, ET_DISPATCH_HEADERS_.length);
  etClearDataRows_(officeSh, ET_OFFICE_HEADERS_.length);
  etClearDataRows_(workerSh, ET_WORKER_HEADERS_.length);
  etClearDataRows_(assignerSh, ET_ASSIGNER_HEADERS_.length);
  etClearDataRows_(delSh, ET_DELETED_HEADERS_.length);

  var dispatchRows = (doc.tasks || []).map(function (t) {
    return etDispatchTaskToRow_(t, '', now);
  });
  if (dispatchRows.length) {
    dispatchSh.getRange(2, 1, dispatchRows.length, ET_DISPATCH_HEADERS_.length).setValues(dispatchRows);
  }

  var officeRows = (doc.officeTasks || []).map(function (t) {
    return etOfficeTaskToRow_(t, '', now);
  });
  if (officeRows.length) {
    officeSh.getRange(2, 1, officeRows.length, ET_OFFICE_HEADERS_.length).setValues(officeRows);
  }

  var workerRows = (doc.workers || []).map(function (w) {
    return [String(w.id || ''), String(w.name || w.id || ''), etBool_(w.archived), ''];
  });
  if (workerRows.length) {
    workerSh.getRange(2, 1, workerRows.length, ET_WORKER_HEADERS_.length).setValues(workerRows);
  }

  var assignerRows = (doc.assigners || []).map(function (name) {
    return [String(name || '').trim(), ''];
  }).filter(function (r) { return r[0]; });
  if (assignerRows.length) {
    assignerSh.getRange(2, 1, assignerRows.length, ET_ASSIGNER_HEADERS_.length).setValues(assignerRows);
  }

  var delRows = (doc.deletedIds || []).map(function (id) { return [String(id)]; });
  if (delRows.length) {
    delSh.getRange(2, 1, delRows.length, ET_DELETED_HEADERS_.length).setValues(delRows);
  }

  etBumpUpdatedAt_(ss, typeof doc.updatedAt === 'number' && doc.updatedAt > 0 ? doc.updatedAt : now);
}

function etClearDataRows_(sh, width) {
  var last = sh.getLastRow();
  if (last > 1) {
    sh.getRange(2, 1, etDataRowCount_(last), width).clearContent();
  }
}

/** agent-bridge 專用；與 TINA_SERVICE_SECRET、員工 LIFF 分離。未設＝通道關閉。 */
var ET_BRIDGE_KEY_PROP_ = 'EMPLOYEE_TODO_BRIDGE_KEY';
/** 冪等與稽核寫入既有 meta 分頁，不新增試算表分頁。 */
var ET_BRIDGE_IDEM_META_PREFIX_ = 'dispatch_idem:';
var ET_BRIDGE_AUDIT_META_PREFIX_ = 'dispatch_audit:';
var ET_BRIDGE_AGENT_WHITELIST_ = { agt_dot: true };
var ET_BRIDGE_AGENT_ID_RE_ = /^agt_[a-z0-9_-]+$/;
var ET_BRIDGE_LIST_PAGE_SIZE_DEFAULT_ = 20;
var ET_BRIDGE_LIST_PAGE_SIZE_MAX_ = 50;
var ET_BRIDGE_PUBLIC_TASK_KEYS_ = [
  'id', 'case_no', 'title', 'assignee_id', 'category', 'urgency', 'completed',
  'due_date', 'created_at', 'completed_at', 'detail', 'worker_note', 'assigner', 'pinned'
];
var ET_BRIDGE_WRITE_UNCLEAR_MSG_ =
  '無法確認是否已寫入，請先以派工清單核對，不要自動重送';
var ET_BRIDGE_CANONICAL_UPSERT_KEYS_ = [
  'id', 'title', 'case_no', 'assignee_id', 'category', 'urgency', 'order',
  'completed', 'due_date', 'detail', 'worker_note', 'pinned'
];

function getEmployeeTodoBridgeKey_() {
  try {
    return String(PropertiesService.getScriptProperties().getProperty(ET_BRIDGE_KEY_PROP_) || '').trim();
  } catch (e) {
    return '';
  }
}

function etBridgeSafeEqual_(a, b) {
  if (typeof tinaSafeEqual_ === 'function') return tinaSafeEqual_(a, b);
  a = String(a || '');
  b = String(b || '');
  if (!a || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function etPickBridgeKeyFromPayload_(payload) {
  if (!payload || typeof payload !== 'object') return '';
  var key = '';
  if (payload.employee_todo_bridge_key != null) {
    key = String(payload.employee_todo_bridge_key).trim();
  }
  return key;
}

function etStripBridgeSecrets_(payload) {
  if (!payload || typeof payload !== 'object') return;
  if (Object.prototype.hasOwnProperty.call(payload, 'employee_todo_bridge_key')) {
    delete payload.employee_todo_bridge_key;
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'secret')) delete payload.secret;
  if (Object.prototype.hasOwnProperty.call(payload, 'liff_id_token')) delete payload.liff_id_token;
}

function etSortDeepBridge_(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    var arr = [];
    for (var i = 0; i < value.length; i++) arr.push(etSortDeepBridge_(value[i]));
    return arr;
  }
  var keys = Object.keys(value).sort();
  var out = {};
  for (var k = 0; k < keys.length; k++) {
    var v = value[keys[k]];
    if (v === undefined) continue;
    out[keys[k]] = etSortDeepBridge_(v);
  }
  return out;
}

function etCanonicalJsonBridge_(value) {
  return JSON.stringify(etSortDeepBridge_(value));
}

function etSha256HexBridge_(text) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(text),
    Utilities.Charset.UTF_8
  );
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i];
    if (b < 0) b += 256;
    var h = b.toString(16);
    hex += h.length === 1 ? '0' + h : h;
  }
  return hex;
}

function etBridgeCanonicalUpsertPayload_(inner) {
  var src = inner && typeof inner === 'object' ? inner : {};
  var alias = {
    caseNo: 'case_no',
    assigneeId: 'assignee_id',
    dueDate: 'due_date',
    workerNote: 'worker_note'
  };
  var normalized = {};
  var k;
  for (k in src) {
    if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
    normalized[k] = src[k];
  }
  for (k in alias) {
    if (!Object.prototype.hasOwnProperty.call(alias, k)) continue;
    if (normalized[k] != null && normalized[alias[k]] == null) normalized[alias[k]] = normalized[k];
  }
  var out = {};
  for (var i = 0; i < ET_BRIDGE_CANONICAL_UPSERT_KEYS_.length; i++) {
    var key = ET_BRIDGE_CANONICAL_UPSERT_KEYS_[i];
    if (normalized[key] !== undefined) out[key] = normalized[key];
  }
  return out;
}

function etBridgePayloadHash_(inner) {
  return etSha256HexBridge_(etCanonicalJsonBridge_(etBridgeCanonicalUpsertPayload_(inner)));
}

function etFindMetaRowByKey_(ss, key) {
  var sh = ss.getSheetByName(ET_TAB_META_);
  if (!sh) return { sh: null, rowIdx: -1 };
  var last = sh.getLastRow();
  if (last < 2) return { sh: sh, rowIdx: -1 };
  var rows = sh.getRange(2, 1, etDataRowCount_(last), 2).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][0]) === String(key)) return { sh: sh, rowIdx: i + 2 };
  }
  return { sh: sh, rowIdx: -1 };
}

function etGetMetaValue_(ss, key) {
  var found = etFindMetaRowByKey_(ss, key);
  if (!found.sh || found.rowIdx < 0) return null;
  return found.sh.getRange(found.rowIdx, 2).getValue();
}

function etSetMetaValue_(ss, key, value) {
  var sh = ss.getSheetByName(ET_TAB_META_);
  if (!sh) {
    etEnsureTabs_(ss);
    sh = ss.getSheetByName(ET_TAB_META_);
  }
  var found = etFindMetaRowByKey_(ss, key);
  var stored = typeof value === 'string' ? value : JSON.stringify(value);
  stored = etFormulaSafeSheetText_(stored);
  if (found.rowIdx > 0) {
    found.sh.getRange(found.rowIdx, 2).setValue(stored);
  } else {
    sh.appendRow([String(key), stored]);
  }
}

function etFormulaSafeSheetText_(val) {
  if (val == null) return '';
  var s = String(val);
  if (!s) return s;
  var c = s.charAt(0);
  if (c === '=' || c === '+' || c === '-' || c === '@' || c === '\t' || c === '\r') {
    return "'" + s;
  }
  return s;
}

function etUnescapeFormulaSafeSheetText_(val) {
  var s = String(val == null ? '' : val);
  if (s.charAt(0) === "'" && s.length > 1) {
    var c = s.charAt(1);
    if (c === '=' || c === '+' || c === '-' || c === '@' || c === '\t' || c === '\r') {
      return s.slice(1);
    }
  }
  return s;
}

function etSanitizeBridgeTaskForSheet_(task) {
  if (!task || typeof task !== 'object') return task;
  var fields = ['caseNo', 'title', 'assigneeId', 'category', 'urgency', 'dueDate', 'detail', 'workerNote', 'assigner'];
  for (var i = 0; i < fields.length; i++) {
    var f = fields[i];
    if (task[f] == null || task[f] === '') continue;
    task[f] = etFormulaSafeSheetText_(task[f]);
  }
  return task;
}

function etAuditDispatchBridge_(ss, actor, action, taskId, outcome, summary, idem) {
  try {
    var seq = String(Date.now()) + '-' + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    var rec = {
      at: Date.now(),
      actor: String(actor || ''),
      action: String(action || ''),
      task_id: String(taskId || ''),
      outcome: String(outcome || ''),
      summary: String(summary || ''),
      idempotency_key: String(idem || '')
    };
    etSetMetaValue_(ss, ET_BRIDGE_AUDIT_META_PREFIX_ + seq, rec);
  } catch (e) {
    try {
      if (typeof Logger !== 'undefined' && Logger.log) {
        Logger.log('[employee_todo_bridge] audit skip: ' + (e && e.message ? e.message : e));
      }
    } catch (eLog) { /* ignore */ }
  }
}

function etIdemMetaKey_(key) {
  return ET_BRIDGE_IDEM_META_PREFIX_ + String(key);
}

function etLoadIdempotentRecord_(ss, key) {
  var raw = etGetMetaValue_(ss, etIdemMetaKey_(key));
  if (raw == null || raw === '') return null;
  try {
    var parsed = JSON.parse(etUnescapeFormulaSafeSheetText_(String(raw)));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (e) {
    return null;
  }
}

function etStoreIdempotentRecord_(ss, key, record) {
  etSetMetaValue_(ss, etIdemMetaKey_(key), record);
}

function etBridgeIdempotencyConflict_() {
  return {
    success: false,
    error_code: 'IDEMPOTENCY_CONFLICT',
    retryable: false,
    message: 'idempotency_key 已用於不同內容或操作者'
  };
}

function etBridgeWriteUnclear_() {
  return {
    success: false,
    error_code: 'WRITE_UNCLEAR',
    retryable: false,
    message: ET_BRIDGE_WRITE_UNCLEAR_MSG_,
    readback: {
      action: 'agent_dispatch_list',
      next_step: 'dispatch_list',
      note: '以案號、標題或任務 id 核對是否已出現；確認前不要重送'
    }
  };
}

function etIsStrictYmd_(s) {
  var t = String(s || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return false;
  var y = Number(t.slice(0, 4));
  var m = Number(t.slice(5, 7));
  var d = Number(t.slice(8, 10));
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  var dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function etParseBridgePositiveInt_(raw, field, min, max, defaultVal) {
  if (raw == null || raw === '') return { ok: true, value: defaultVal };
  var n;
  if (typeof raw === 'number') {
    if (!isFinite(raw) || Math.floor(raw) !== raw) {
      return { ok: false, message: field + ' 須為整數', error_code: 'INVALID_ARGUMENT' };
    }
    n = raw;
  } else {
    var s = String(raw).trim();
    if (!/^\d+$/.test(s)) {
      return { ok: false, message: field + ' 須為整數', error_code: 'INVALID_ARGUMENT' };
    }
    n = Number(s);
  }
  if (n < min || (max != null && n > max)) {
    return {
      ok: false,
      message: field === 'page_size' ? 'page_size 須為 1 到 ' + ET_BRIDGE_LIST_PAGE_SIZE_MAX_ + ' 的整數' : field + ' 須為正整數',
      error_code: 'INVALID_ARGUMENT'
    };
  }
  return { ok: true, value: n };
}

function etValidateBridgeListFilter_(payload) {
  var statusRaw = payload.status == null ? '' : String(payload.status).trim();
  var status = statusRaw ? statusRaw.toLowerCase() : 'all';
  if (status !== 'open' && status !== 'completed' && status !== 'all') {
    return { ok: false, message: 'status 須為 open、completed 或 all', error_code: 'INVALID_ARGUMENT' };
  }
  var date = payload.date == null ? '' : String(payload.date).trim();
  var dateFrom = payload.date_from == null ? '' : String(payload.date_from).trim();
  var dateTo = payload.date_to == null ? '' : String(payload.date_to).trim();
  if (date && !etIsStrictYmd_(date)) {
    return { ok: false, message: 'date 須為有效的 YYYY-MM-DD', error_code: 'INVALID_ARGUMENT' };
  }
  if (dateFrom && !etIsStrictYmd_(dateFrom)) {
    return { ok: false, message: 'date_from 須為有效的 YYYY-MM-DD', error_code: 'INVALID_ARGUMENT' };
  }
  if (dateTo && !etIsStrictYmd_(dateTo)) {
    return { ok: false, message: 'date_to 須為有效的 YYYY-MM-DD', error_code: 'INVALID_ARGUMENT' };
  }
  if (dateFrom && dateTo && dateFrom > dateTo) {
    return { ok: false, message: 'date_from 不可晚於 date_to', error_code: 'INVALID_ARGUMENT' };
  }
  var pageSize = etParseBridgePositiveInt_(
    payload.page_size,
    'page_size',
    1,
    ET_BRIDGE_LIST_PAGE_SIZE_MAX_,
    ET_BRIDGE_LIST_PAGE_SIZE_DEFAULT_
  );
  if (!pageSize.ok) return pageSize;
  var page = etParseBridgePositiveInt_(payload.page, 'page', 1, null, 1);
  if (!page.ok) return page;
  return {
    ok: true,
    filter: {
      case_no: payload.case_no || payload.caseNo || '',
      status: status,
      date: date,
      date_from: dateFrom,
      date_to: dateTo,
      keyword: payload.keyword || ''
    },
    page: page.value,
    page_size: pageSize.value
  };
}

function etValidateBridgeDueDate_(due) {
  if (due == null || due === '') return { ok: true };
  if (!etIsStrictYmd_(String(due).trim())) {
    return { ok: false, message: 'due_date 須為有效的 YYYY-MM-DD', error_code: 'INVALID_ARGUMENT' };
  }
  return { ok: true };
}

/**
 * @returns {{ ok: boolean, message?: string, actor?: string, agent_id?: string }}
 */
function etResolveDispatchBridgeAuth_(payload) {
  var given = etPickBridgeKeyFromPayload_(payload);
  etStripBridgeSecrets_(payload);
  if (!given) return { ok: false, message: '驗證失敗' };
  var expect = getEmployeeTodoBridgeKey_();
  if (!expect) return { ok: false, message: '橋接通道未啟用' };
  var tina = typeof getTinaAnswerAuthSecret_ === 'function' ? getTinaAnswerAuthSecret_() : '';
  if (tina && etBridgeSafeEqual_(expect, tina)) {
    return { ok: false, message: '橋接金鑰不可與既有 bot 金鑰相同' };
  }
  if (!etBridgeSafeEqual_(given, expect)) return { ok: false, message: '驗證失敗' };
  var bridge = payload && payload.bridge_agent;
  if (payload) delete payload.bridge_agent;
  if (!bridge || typeof bridge !== 'object') {
    return { ok: false, message: 'bridge 通道須附 bridge_agent（agent-bridge 轉送）' };
  }
  var agentId = String(bridge.agent_id || '').trim();
  if (!ET_BRIDGE_AGENT_ID_RE_.test(agentId)) {
    return { ok: false, message: 'bridge_agent.agent_id 格式無效' };
  }
  if (!ET_BRIDGE_AGENT_WHITELIST_[agentId]) {
    return { ok: false, message: 'bridge_agent 不在核准白名單' };
  }
  var displayName = String(bridge.display_name || '').trim();
  if (!displayName) displayName = agentId === 'agt_dot' ? 'Dot' : agentId;
  return {
    ok: true,
    actor: 'bridge:' + agentId,
    agent_id: agentId,
    display_name: displayName
  };
}

function etPublicDispatchItem_(task) {
  if (!task || typeof task !== 'object') return {};
  var mapped = {
    id: task.id,
    case_no: task.caseNo ? etUnescapeFormulaSafeSheetText_(task.caseNo) : task.caseNo,
    title: etUnescapeFormulaSafeSheetText_(task.title),
    assignee_id: task.assigneeId ? etUnescapeFormulaSafeSheetText_(task.assigneeId) : task.assigneeId,
    category: task.category,
    urgency: task.urgency,
    completed: !!task.completed,
    due_date: task.dueDate ? etUnescapeFormulaSafeSheetText_(task.dueDate) : task.dueDate,
    created_at: task.createdAt,
    completed_at: task.completedAt,
    detail: task.detail ? etUnescapeFormulaSafeSheetText_(task.detail) : task.detail,
    worker_note: task.workerNote ? etUnescapeFormulaSafeSheetText_(task.workerNote) : task.workerNote,
    assigner: task.assigner ? etUnescapeFormulaSafeSheetText_(task.assigner) : task.assigner,
    pinned: task.pinned ? true : undefined
  };
  var out = {};
  for (var i = 0; i < ET_BRIDGE_PUBLIC_TASK_KEYS_.length; i++) {
    var k = ET_BRIDGE_PUBLIC_TASK_KEYS_[i];
    if (mapped[k] !== undefined && mapped[k] !== '') out[k] = mapped[k];
  }
  if (mapped.completed === false) out.completed = false;
  return out;
}

function etTaskCreatedDateTaipei_(task) {
  var ms = Number(task && task.createdAt);
  if (!ms) return '';
  try {
    return Utilities.formatDate(new Date(ms), 'Asia/Taipei', 'yyyy-MM-dd');
  } catch (e) {
    return '';
  }
}

function etDateInRange_(isoDate, dateFrom, dateTo) {
  if (!isoDate) return false;
  if (dateFrom && isoDate < dateFrom) return false;
  if (dateTo && isoDate > dateTo) return false;
  return true;
}

function etDispatchListMatches_(task, filter) {
  if (!task) return false;
  var caseNo = String(filter.case_no || '').trim();
  if (caseNo && String(task.caseNo || '') !== caseNo) return false;
  var status = String(filter.status || 'all').trim().toLowerCase();
  if (status === 'open' && task.completed) return false;
  if (status === 'completed' && !task.completed) return false;
  var date = String(filter.date || '').trim();
  var dateFrom = String(filter.date_from || '').trim();
  var dateTo = String(filter.date_to || '').trim();
  var due = String(task.dueDate || '');
  var created = etTaskCreatedDateTaipei_(task);
  if (date && due !== date && created !== date) return false;
  if (dateFrom || dateTo) {
    var dueInRange = etDateInRange_(due, dateFrom, dateTo);
    var createdInRange = etDateInRange_(created, dateFrom, dateTo);
    if (!dueInRange && !createdInRange) return false;
  }
  var kw = String(filter.keyword || '').trim().toLowerCase();
  if (kw) {
    var blob = [
      task.caseNo, task.title, task.detail, task.workerNote, task.assigner, task.assigneeId
    ].map(function (v) { return String(v || '').toLowerCase(); }).join(' ');
    if (blob.indexOf(kw) < 0) return false;
  }
  return true;
}

function etRejectDispatchBridgeDangerous_(payload) {
  if (!payload || typeof payload !== 'object') return null;
  var blocked = [
    'officeTasks', 'officeTask', 'workers', 'worker', 'assigners', 'deletedIds',
    'updatedAt', 'tasks', 'orders', 'delete', 'deleted', 'deleted_at', 'trashedAt',
    'trashed_at', 'todo_delete', 'tina_todo_delete'
  ];
  for (var i = 0; i < blocked.length; i++) {
    if (payload[blocked[i]] !== undefined) {
      return { success: false, message: '派工橋接通道不允許 ' + blocked[i] };
    }
  }
  var act = String(payload.action || payload.gas_action || '').trim();
  if (/delete|reorder|overwrite/i.test(act) && act !== 'agent_dispatch_list' && act !== 'agent_dispatch_upsert') {
    return { success: false, message: '派工橋接通道不支援刪除或整表覆寫' };
  }
  return null;
}

function etSnakeToDispatchTask_(src) {
  src = src && typeof src === 'object' ? src : {};
  var out = {};
  if (src.id != null) out.id = src.id;
  if (src.title != null) out.title = src.title;
  if (src.case_no != null) out.caseNo = src.case_no;
  if (src.caseNo != null) out.caseNo = src.caseNo;
  if (src.assignee_id != null) out.assigneeId = src.assignee_id;
  if (src.assigneeId != null) out.assigneeId = src.assigneeId;
  if (src.category != null) out.category = src.category;
  if (src.urgency != null) out.urgency = src.urgency;
  if (src.order != null) out.order = src.order;
  if (src.completed != null) out.completed = src.completed;
  if (src.due_date != null) out.dueDate = src.due_date;
  if (src.dueDate != null) out.dueDate = src.dueDate;
  if (src.detail != null) out.detail = src.detail;
  if (src.worker_note != null) out.workerNote = src.worker_note;
  if (src.workerNote != null) out.workerNote = src.workerNote;
  if (src.pinned != null) out.pinned = src.pinned;
  return out;
}

function handleAgentDispatchList_(payload) {
  var auth = etResolveDispatchBridgeAuth_(payload);
  var ssForAudit = null;
  try {
    ssForAudit = getEmployeeTodoSpreadsheet();
  } catch (e0) { /* ignore */ }
  if (!auth.ok) {
    if (ssForAudit) etAuditDispatchBridge_(ssForAudit, 'bridge:unknown', 'agent_dispatch_list', '', 'denied', auth.message, '');
    return { success: false, message: auth.message };
  }
  var reject = etRejectDispatchBridgeDangerous_(payload);
  if (reject) {
    if (ssForAudit) etAuditDispatchBridge_(ssForAudit, auth.actor, 'agent_dispatch_list', '', 'denied', reject.message, '');
    return reject;
  }
  try {
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabsForRead_(ss);
    var parsedFilter = etValidateBridgeListFilter_(payload);
    if (!parsedFilter.ok) {
      etAuditDispatchBridge_(ss, auth.actor, 'agent_dispatch_list', '', 'denied', parsedFilter.message, '');
      return { success: false, message: parsedFilter.message, error_code: parsedFilter.error_code || 'INVALID_ARGUMENT' };
    }
    var doc = etBuildDocument_(ss);
    var filter = parsedFilter.filter;
    var matched = (doc.tasks || []).filter(function (t) {
      return etDispatchListMatches_(t, filter);
    });
    var pageSize = parsedFilter.page_size;
    var page = parsedFilter.page;
    var start = (page - 1) * pageSize;
    var slice = matched.slice(start, start + pageSize).map(etPublicDispatchItem_);
    etAuditDispatchBridge_(ss, auth.actor, 'agent_dispatch_list', '', 'ok', 'count=' + matched.length, '');
    return {
      success: true,
      items: slice,
      count: matched.length,
      page: page,
      page_size: pageSize,
      updatedAt: doc.updatedAt
    };
  } catch (e) {
    return etSafeClientError_();
  }
}

function handleAgentDispatchUpsert_(payload) {
  var auth = etResolveDispatchBridgeAuth_(payload);
  var ssEarly = null;
  try { ssEarly = getEmployeeTodoSpreadsheet(); } catch (e0) { /* ignore */ }
  if (!auth.ok) {
    if (ssEarly) etAuditDispatchBridge_(ssEarly, 'bridge:unknown', 'agent_dispatch_upsert', '', 'denied', auth.message, '');
    return { success: false, message: auth.message };
  }
  var reject = etRejectDispatchBridgeDangerous_(payload);
  if (reject) {
    if (ssEarly) etAuditDispatchBridge_(ssEarly, auth.actor, 'agent_dispatch_upsert', '', 'denied', reject.message, payload.idempotency_key || '');
    return reject;
  }
  var idem = String((payload && payload.idempotency_key) || '').trim();
  if (!idem) return { success: false, message: '缺少 idempotency_key', error_code: 'INVALID_ARGUMENT' };
  if (idem.length > 120) return { success: false, message: 'idempotency_key 過長', error_code: 'INVALID_ARGUMENT' };

  var inner = payload.task && typeof payload.task === 'object' ? payload.task : payload;
  var mapped = etSnakeToDispatchTask_(inner);
  var isUpdate = !!String(mapped.id || '').trim();
  var payloadHash = etBridgePayloadHash_(inner);

  return etWithLock_(function () {
    etListCacheInvalidate_();
    var ss = getEmployeeTodoSpreadsheet();
    etEnsureTabs_(ss);
    var existingIdem = etLoadIdempotentRecord_(ss, idem);
    if (existingIdem) {
      var sameActor = String(existingIdem.actor || '') === String(auth.actor || '');
      var sameHash = String(existingIdem.payload_sha256 || '') === String(payloadHash);
      if (!sameActor || !sameHash) {
        etAuditDispatchBridge_(ss, auth.actor, 'agent_dispatch_upsert', '', 'denied', 'IDEMPOTENCY_CONFLICT', idem);
        return etBridgeIdempotencyConflict_();
      }
      if (existingIdem.status === 'pending' || !existingIdem.result || existingIdem.result.success !== true) {
        etAuditDispatchBridge_(ss, auth.actor, 'agent_dispatch_upsert', '', 'unclear', 'WRITE_UNCLEAR', idem);
        return etBridgeWriteUnclear_();
      }
      var replay = existingIdem.result;
      replay.deduplicated = true;
      etAuditDispatchBridge_(ss, auth.actor, 'agent_dispatch_upsert', replay.item && replay.item.id, 'ok', 'idempotent_replay', idem);
      return replay;
    }

    var dueCheck = etValidateBridgeDueDate_(mapped.dueDate);
    if (!dueCheck.ok) {
      etAuditDispatchBridge_(ss, auth.actor, 'agent_dispatch_upsert', mapped.id || '', 'denied', dueCheck.message, idem);
      return { success: false, message: dueCheck.message, error_code: dueCheck.error_code };
    }

    var sh = ss.getSheetByName(ET_TAB_DISPATCH_);
    var parsedPatch = null;
    var parsedAdd = null;
    var task = null;
    if (isUpdate) {
      parsedPatch = etValidateDispatchTaskPatch_(mapped, false);
      if (!parsedPatch.ok) {
        etAuditDispatchBridge_(ss, auth.actor, 'agent_dispatch_upsert', mapped.id, 'denied', parsedPatch.message, idem);
        return { success: false, message: parsedPatch.message, error_code: 'INVALID_ARGUMENT' };
      }
      if (parsedPatch.patch.assigner !== undefined) delete parsedPatch.patch.assigner;
      etSanitizeBridgeTaskForSheet_(parsedPatch.patch);
      if (etFindDispatchRowIndex_(sh, parsedPatch.patch.id) < 0) {
        etAuditDispatchBridge_(ss, auth.actor, 'agent_dispatch_upsert', parsedPatch.patch.id, 'denied', '找不到任務', idem);
        return { success: false, message: '找不到任務', error_code: 'INVALID_ARGUMENT' };
      }
    } else {
      mapped.assigner = auth.display_name;
      parsedAdd = etValidateDispatchTaskInput_(mapped, false);
      if (!parsedAdd.ok) {
        etAuditDispatchBridge_(ss, auth.actor, 'agent_dispatch_upsert', '', 'denied', parsedAdd.message, idem);
        return { success: false, message: parsedAdd.message, error_code: 'INVALID_ARGUMENT' };
      }
      task = parsedAdd.task;
      task.assigner = auth.display_name;
      etSanitizeBridgeTaskForSheet_(task);
      if (!task.id) task.id = 'task-' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
      if (etFindDispatchRowIndex_(sh, task.id) > 0) {
        etAuditDispatchBridge_(ss, auth.actor, 'agent_dispatch_upsert', task.id, 'denied', '任務 id 已存在', idem);
        return { success: false, message: '任務 id 已存在', error_code: 'INVALID_ARGUMENT' };
      }
    }

    etStoreIdempotentRecord_(ss, idem, {
      status: 'pending',
      actor: auth.actor,
      agent_id: auth.agent_id,
      payload_sha256: payloadHash,
      result: null,
      created_at_ms: Date.now()
    });

    var result;
    try {
      if (isUpdate) {
        var applied = etApplyDispatchTaskPatch_(sh, parsedPatch.patch);
        if (!applied.ok) {
          etAuditDispatchBridge_(ss, auth.actor, 'agent_dispatch_upsert', parsedPatch.patch.id, 'unclear', applied.message, idem);
          return etBridgeWriteUnclear_();
        }
        etBumpUpdatedAt_(ss, applied.updatedAt);
        result = {
          success: true,
          item: etPublicDispatchItem_(applied.task),
          updatedAt: applied.updatedAt,
          created: false
        };
      } else {
        if (!task.createdAt) task.createdAt = Date.now();
        if (task.completed && !task.completedAt) task.completedAt = Date.now();
        var now = Date.now();
        sh.appendRow(etDispatchTaskToRow_(task, '', now));
        etRememberAssignerName_(ss, auth.display_name);
        etBumpUpdatedAt_(ss, now);
        result = {
          success: true,
          item: etPublicDispatchItem_(task),
          updatedAt: now,
          created: true
        };
      }
    } catch (eWrite) {
      etAuditDispatchBridge_(ss, auth.actor, 'agent_dispatch_upsert', '', 'unclear', 'write_exception', idem);
      return etBridgeWriteUnclear_();
    }

    etStoreIdempotentRecord_(ss, idem, {
      status: 'done',
      actor: auth.actor,
      agent_id: auth.agent_id,
      payload_sha256: payloadHash,
      result: result,
      created_at_ms: Date.now()
    });
    etAuditDispatchBridge_(
      ss,
      auth.actor,
      'agent_dispatch_upsert',
      result.item && result.item.id,
      'ok',
      result.created ? 'created' : 'updated',
      idem
    );
    return result;
  });
}
