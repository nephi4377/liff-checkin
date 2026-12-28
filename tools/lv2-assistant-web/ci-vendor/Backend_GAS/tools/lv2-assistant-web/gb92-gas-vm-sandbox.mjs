/**
 * 載入 project-console lv2_assistant GAS 邏輯至 Node vm（純本機／CI，無 Script Properties 寫入）
 * liff-checkin 整合測試請設 BACKEND_GAS_ROOT 指向本 repo，或 import 此檔。
 */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import {
  TEST_USER,
  TEST_USER_B,
  TEST_PROJECT,
  BRIDGE_KEY,
  GB92_SYNTH_PROJECT_B,
} from './gb92-synth-fixtures.mjs';

export {
  TEST_USER,
  TEST_USER_B,
  TEST_PROJECT,
  BRIDGE_KEY,
} from './gb92-synth-fixtures.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT =
  process.env.BACKEND_GAS_ROOT || join(here, '../..');

export function backendGasRoot() {
  return BACKEND_ROOT;
}

export function backendGasAvailable() {
  return existsSync(join(BACKEND_ROOT, 'project-console/lv2_assistant.js'));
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
        setValue(v) {
          while (self.rows.length < row) self.rows.push([]);
          if (!self.rows[row - 1]) self.rows[row - 1] = [];
          self.rows[row - 1][column - 1] = v;
        },
        clearContent() {},
        setNumberFormat() {},
      };
    },
    appendRow(row) {
      this.rows.push(row.slice());
    },
    setFrozenRows() {},
    getMaxRows() {
      return Math.max(1000, this.rows.length);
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

/** Dropbox metadata 路徑對齊 job 暫存夾 */
export function bindDropboxForJob(context, job, fileId, size = 100, filename = 'doc.pdf') {
  context.lv2DropboxFileMetadataForTests_ = (fid) => {
    if (fid !== fileId) return { ok: false, code: 'FILE_UNKNOWN', message: '無法確認檔案' };
    return {
      ok: true,
      metadata: {
        id: fileId,
        path_display: `${job.job_folder_path}/in/${filename}`,
        size,
      },
    };
  };
  context.lv2DropboxSharingMetadataForTests_ = (url) => ({
    ok: true,
    metadata: {
      id: fileId,
      resolved: true,
      link_permissions: { requested_visibility: { '.tag': 'team_only' } },
      url,
    },
  });
}

export function attachForJob(context, token, job, fileId = 'id:GB92F1', size = 100) {
  bindDropboxForJob(context, job, fileId, size);
  return parseGasJsonOutput(
    context.handleLv2AssistantJobAttachInput_({
      ...token,
      job_id: job.job_id,
      url: 'https://www.dropbox.com/scl/fi/abc/doc.pdf?rlkey=z',
      file_id: fileId,
      size_bytes: size,
    }),
  );
}

export function loadLv2Sandbox(opts = {}) {
  if (!backendGasAvailable()) {
    throw new Error(`Backend_GAS not found at ${BACKEND_ROOT}`);
  }
  const pc = join(BACKEND_ROOT, 'project-console');
  const tabs = {
    dispatch_tasks: makeSheet([
      'id', 'case_no', 'title', 'assignee_id', 'category', 'urgency', 'sort_order',
      'completed', 'due_date', 'completed_at', 'created_at', 'detail', 'worker_note',
      'assigner', 'trashed_at', 'pinned', 'deleted_at', 'updated_at_ms',
    ]),
    office_tasks: makeSheet(['id', 'title', 'assignee_id', 'sort_order', 'completed', 'completed_at', 'created_at', 'deleted_at', 'updated_at_ms']),
    workers: makeSheet(['id', 'name', 'archived', 'deleted_at']),
    assigners: makeSheet(['name', 'deleted_at']),
    deleted_ids: makeSheet(['id']),
    meta: makeSheet(['key', 'value']),
  };

  const ss = {
    getSheetByName(name) {
      return tabs[name] || null;
    },
    insertSheet(name) {
      tabs[name] = makeSheet(['col']);
      return tabs[name];
    },
  };

  const auth = {
    ok: true,
    user_id: opts.userId || TEST_USER,
    permission: opts.permission ?? 3,
    display_name: '測試員',
  };

  const sites = opts.sites || [{ 案號: TEST_PROJECT, 專案負責人: TEST_USER, 專案分區: '測試' }];
  const bridgeKey = opts.bridgeKey === undefined ? BRIDGE_KEY : opts.bridgeKey;
  const dropboxFiles = opts.dropboxFiles || {
    'id:GB92F1': {
      id: 'id:GB92F1',
      path_display: `/添心內部/Lv2公務暫存/2026/${TEST_PROJECT}/gb92-x/in/doc.pdf`,
      size: 100,
    },
  };

  const context = vm.createContext({
    console,
    Date,
    JSON,
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 404, getContentText: () => '{}' }) },
    Utilities: {
      getUuid: () => 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      formatDate: (d, _tz, fmt) => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        if (fmt === 'yyyy') return `${y}`;
        if (fmt === 'yyyy-MM-dd') return `${y}-${m}-${day}`;
        return d.toISOString();
      },
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (_alg, text) => {
        const buf = createHash('sha256').update(String(text), 'utf8').digest();
        return Array.from(buf, (b) => (b > 127 ? b - 256 : b));
      },
    },
    LockService: {
      getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => {
          if (k === 'LV2_ASSISTANT_BRIDGE_KEY') {
            return opts.bridgeKey === null ? '' : bridgeKey;
          }
          if (k === 'EMPLOYEE_TODO_BRIDGE_KEY') return opts.employeeBridgeKey ?? '';
          if (k === 'RELAY_PUBLIC_URL') return opts.relayUrl ?? '';
          return '';
        },
      }),
    },
    lv2DispatchBridgeJobForTests_:
      opts.dispatchHook === false
        ? undefined
        : (payload) => ({ ok: true, message_id: `msg-test-${String(payload.job_id || '').slice(0, 12)}` }),
    ContentService: {
      createTextOutput: (s) => ({
        getContent: () => s,
        setMimeType: () => ({ getContent: () => s }),
      }),
      MimeType: { JSON: 'application/json' },
    },
    SpreadsheetApp: { openById: () => ss },
    getEmployeeTodoSpreadsheet: () => ss,
    msExtractLiffToken_: (body) => (body?.liff_id_token ? String(body.liff_id_token).trim() : ''),
    verifyAccountingLiffIdToken_: (tok) => (tok === 'invalid' ? null : { user_id: auth.user_id, display_name: auth.display_name }),
    _getUserProfileById_: () => ({ userName: auth.display_name, permission: auth.permission, group: '測試' }),
    msResolveStaffPreviewAuthStrictLiff_: (payload) => {
      if (!payload?.liff_id_token) return { ok: false, message: '缺少 liff_id_token' };
      if (payload.liff_id_token === 'invalid') return { ok: false, message: 'LIFF 驗證失敗' };
      if ((auth.permission || 0) < 2) return { ok: false, message: '權限不足' };
      return auth;
    },
    _getAllSitesRaw_: () => sites,
    _hubUserCanSeeProject_: (p, profile) => {
      if ((profile.permission || 0) >= 4) return true;
      const uid = String(profile.user_id || profile.userId || '');
      const resp = String(p['專案負責人'] || '');
      return resp.includes(uid);
    },
    lv2DropboxSharingMetadataForTests_: (url) => ({
      ok: true,
      metadata: {
        id: opts.sharingFileId || 'id:GB92F1',
        resolved: true,
        link_permissions: opts.linkVisibility
          ? { requested_visibility: { '.tag': opts.linkVisibility } }
          : { requested_visibility: { '.tag': 'team_only' } },
        url,
      },
    }),
    lv2DropboxFileMetadataForTests_: (fileId) => {
      if (fileId === 'id:GB92F2') {
        return {
          ok: true,
          metadata: {
            id: 'id:GB92F2',
            path_display: `/添心內部/正式案場/${GB92_SYNTH_PROJECT_B}/doc.pdf`,
            size: 100,
          },
        };
      }
      const meta = dropboxFiles[fileId];
      if (!meta) return { ok: false, code: 'FILE_UNKNOWN', message: '無法確認檔案' };
      return { ok: true, metadata: meta };
    },
    tinaSafeEqual_: (a, b) => a === b,
    etBridgeSafeEqual_: (a, b) => a === b,
  });

  const files = ['lv2_assistant_gates.js', 'employee_todo.js', 'lv2_assistant.js'];
  for (const f of files) {
    vm.runInContext(readFileSync(join(pc, f), 'utf8'), context);
  }
  return { context, tabs, auth, ss };
}