/**
 * 載入 Backend_GAS project-console lv2_assistant vm（對齊 PR #542 HEAD）
 */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT =
  process.env.BACKEND_GAS_ROOT ||
  (existsSync(join(here, '../../../../Backend_GAS'))
    ? join(here, '../../../../Backend_GAS')
    : '/agent/repos/Backend_GAS');

export const TEST_USER = 'Utest00000000000000000000000001';
export const TEST_USER_B = 'Utest00000000000000000000000002';
export const TEST_PROJECT = 'PRJ-SYNTH-GB92';
export const BRIDGE_KEY = 'test-lv2-assistant-bridge-key';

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

export function loadLv2Sandbox(opts = {}) {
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
    'id:GB92F2': {
      id: 'id:GB92F2',
      path_display: `/添心內部/正式案場/PRJ-OTHER/doc.pdf`,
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
        getProperty: (k) => (k === 'LV2_ASSISTANT_BRIDGE_KEY' ? bridgeKey : ''),
      }),
    },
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
      return {
        ok: true,
        user_id: auth.user_id,
        display_name: auth.display_name,
        permission: auth.permission,
      };
    },
    _getAllSitesRaw_: () => sites,
    _hubUserCanSeeProject_: (p, profile) => {
      if ((profile.permission || 0) >= 4) return true;
      const resp = String(p['專案負責人'] || '');
      return resp.includes(profile.userId);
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