/**
 * 鎖住「工作台打卡 = 舊打卡頁打卡」：送出欄位、來源標記、離場說明、離線佇列、定位與案場判斷
 * 必須與 modules/attendance/checkin.html 逐字相同（只忽略空白差異）。
 * 舊頁之後若有人改，這裡會紅，提醒工作台同步。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const OLD = fs.readFileSync(path.join(ROOT, 'modules/attendance/checkin.html'), 'utf8');
const NEW = fs.readFileSync(path.join(ROOT, 'modules/workbench/index.html'), 'utf8');

/** 從 marker 起找第一個 { 並配對到對應的 }（略過字串與樣板字串內的括號） */
function extractBlock(src, marker, from = 0) {
  const at = src.indexOf(marker, from);
  if (at < 0) throw new Error('找不到區塊：' + marker);
  const open = src.indexOf('{', at + marker.length - 1);
  let depth = 0;
  let quote = null;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(at, i + 1);
    }
  }
  throw new Error('區塊沒有結尾：' + marker);
}

const squash = (s) => s.replace(/\s+/g, ' ').trim();

function sameBlock(marker, scopeMarker) {
  const oldFrom = scopeMarker ? OLD.indexOf(scopeMarker) : 0;
  const newFrom = scopeMarker ? NEW.indexOf(scopeMarker) : 0;
  assert.ok(oldFrom >= 0 && newFrom >= 0, '找不到範圍：' + scopeMarker);
  const a = extractBlock(OLD, marker, oldFrom);
  const b = extractBlock(NEW, marker, newFrom);
  assert.equal(squash(b), squash(a), `「${marker}」與舊打卡頁不同`);
  return a;
}

function evalConstants(src) {
  const block = extractBlock(src, 'const CONSTANTS = {');
  return new Function(block.replace('const CONSTANTS =', 'return') + ';')();
}

test('打卡主送出：欄位與順序與舊頁相同', () => {
  const block = sameBlock('const payload = {', 'submitCheckinPrimary: async');
  const keys = squash(block)
    .replace(/^const payload = \{|\}$/g, '')
    .split(',')
    .map((s) => s.trim().split(':')[0].trim())
    .filter(Boolean);
  assert.deepEqual(keys, [
    'userId', 'userName', 'lat', 'lon', 'clientTimestamp', 'pageInstance',
    '...AppOffSite.buildPrimaryPayloadParams(isOffSiteFe)'
  ]);
});

test('離場說明第二次送出：欄位與舊頁相同', () => {
  const block = sameBlock('const payload = {', 'submitOffSiteReason: async');
  assert.match(squash(block), /page: 'attendance_api', action: 'update_off_site_reason', userId: AppCore\.user\.userId, clientTimestamp: AppCore\.checkinClientTimestamp, \.\.\.AppOffSite\.buildReasonUpdateParams\(\)/);
});

test('來源標記規則（source）與 GET 組法：AppAPI.request 與舊頁相同', () => {
  const block = sameBlock('request: async (params) => {');
  assert.ok(
    squash(block).includes("const source = new URLSearchParams(window.location.search).get('source') || (liff.isInClient() ? 'richmenu' : 'unknown'); url.searchParams.append('source', source);"),
    '來源規則被改了'
  );
});

test('單一出口與離線補送（dispatch / syncAll）與舊頁相同', () => {
  sameBlock('dispatch: async (payload) => {');
  sameBlock('syncAll: async () => {');
});

test('整段打卡流程（execute / submitCheckinPrimary / submitOffSiteReason）與舊頁相同', () => {
  sameBlock('execute: async () => {');
  sameBlock('submitCheckinPrimary: async (pos, isOffSiteFe) => {');
  sameBlock('submitOffSiteReason: async () => {');
  sameBlock('skipOffSiteReason: () => {');
});

test('離場標記、軌跡、案場判斷、定位、本機儲存與舊頁相同', () => {
  sameBlock('const AppActionLog = {');
  sameBlock('const AppOffSite = {');
  sameBlock('const AppGeo = {');
  sameBlock('const AppStorage = {');
});

test('打卡常數：後端網址、離場規則、快取鍵與舊頁相同', () => {
  const a = evalConstants(OLD);
  const b = evalConstants(NEW);
  for (const k of [
    'GAS_URL', 'OFF_SITE_VALID_METERS', 'ANOMALY_MISSING', 'SITE_BG_RETRY_MS', 'SITE_ANOMALY_TAG',
    'OFF_SITE_REASON_PRESETS', 'CACHE_KEYS', 'MAX_RETRY', 'HISTORY_LIMIT'
  ]) {
    assert.deepEqual(b[k], a[k], `CONSTANTS.${k} 與舊頁不同`);
  }
  for (const k of ['INIT', 'GEO', 'SITE_LOAD', 'SYNC']) {
    assert.equal(b.TIMEOUTS[k], a.TIMEOUTS[k], `TIMEOUTS.${k} 與舊頁不同`);
  }
  assert.notEqual(b.LIFF_ID, a.LIFF_ID, '工作台不可借用舊打卡 LIFF（Endpoint 綁 checkin.html）');
});

test('獨立頁：noindex、不引用舊打卡頁', () => {
  assert.match(NEW, /<meta name="robots" content="noindex, nofollow">/);
  assert.ok(!/checkin\.html/.test(NEW.replace(/<!--[\s\S]*?-->/g, '')), '工作台不應連到舊打卡頁');
});
