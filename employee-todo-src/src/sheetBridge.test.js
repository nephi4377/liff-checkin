import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const bridge = readFileSync(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../modules/projects/employee-todo/sheet-bridge.js',
  ),
  'utf8',
);
const bundle = readFileSync(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../modules/projects/employee-todo/assets/index-B0wpJKiW.js',
  ),
  'utf8',
);

describe('sheet-bridge nologin contract', () => {
  it('returns HTTP 200 empty doc instead of 401 so Mantle will not revive seeds', () => {
    expect(bridge).toContain("jsonResponse(authBlockedDoc('請先以 LINE 登入'), 200)");
    expect(bridge).not.toMatch(/authBlockedDoc\('請先以 LINE 登入'\), 401/);
    expect(bridge).toContain('purgeMantleTaskCache');
    expect(bridge).toContain('purgeMantleTaskCache();');
    expect(bridge).toContain('mockSheet');
  });

  it('returns 503 for a later refresh failure after a successful list load', () => {
    expect(bridge).toContain('return jsonResponse(stale, 503)');
    expect(bridge).not.toContain('return jsonResponse(stale, 200)');
  });

  it('does not label an unverified empty list as synced, and blocks guest edits', () => {
    expect(bridge).toContain("window.__etSheetBadge = '讀取中'");
    expect(bridge).toContain("setSyncBadge('尚未登入')");
    expect(bridge).toContain("setSyncBadge('清單未載入')");
    expect(bridge).toContain('guardUnverifiedMutation');
    expect(bridge).toContain('加工作|新增工作|新增工務|新增派工人');
    expect(bridge).toContain('wouldDropOpenTasks');
    expect(bridge).toContain('normalizeCompletedAt');
    expect(bridge).toContain('updatedAt: 0');
    expect(bridge).toContain('空的就當成功');
    expect(bridge).toContain('if (!sessionListVerified || !lastRemote)');
    expect(bridge).not.toContain('if (savesBlocked || !sessionListVerified || !lastRemote)');
  });

  it('keeps a logged-in load from asking to log in again', () => {
    expect(bridge).toContain("window.__etSheetBadge = '讀取中'");
    expect(bridge).toContain('isDispatchStartForm');
    expect(bridge).toContain("ev.type === 'submit' && isDispatchStartForm(ev.target)");
    expect(bridge).toContain('remindWriteBlocked');
    expect(bridge).toContain('清單還在讀取，請稍等');
    expect(bridge).toContain('listLoadFailed && listLoadPending === 0');
    expect(bridge).toContain('listLoadPending += 1');
    expect(bridge).toContain('hideLoginRetry();');
    expect(bridge).toContain('hideWaitHint();');
    const pullOk = bridge.slice(bridge.indexOf('var doc = await pullFromSheet(token);'));
    expect(pullOk).toContain('hideLoginRetry();');
    expect(pullOk.indexOf('hideLoginRetry();')).toBeLessThan(pullOk.indexOf('return jsonResponse(doc);'));
  });
});

describe('Mantle bundle seed and role patches', () => {
  it('does not fall back to built-in seed tasks', () => {
    expect(bundle).toContain('tasks:[]');
    expect(bundle).toContain('deletedIds:ti.map(e=>e.id)');
    expect(bundle).not.toContain('tasks:ii()');
  });

  it('maps Chinese 恩德／阿勇 roles to stable ids', () => {
    expect(bundle).toContain('n===`恩德`?`ops-ende`');
    expect(bundle).toContain('n===`阿勇`?`ops-ayong`');
  });

  it('keeps the dispatch edit card open when focus moves to the assigner dropdown', () => {
    expect(bundle).toContain('t&&ue.current?.contains(t)||ye.current()');
    expect(bundle).not.toContain('t&&le.current?.contains(t)||(R(),ge.current=window.setTimeout');
  });

  it('shows 尚未登入 until the sheet list is verified', () => {
    expect(bundle).toContain('window.__etSheetBadge?window.__etSheetBadge:');
    expect(bundle).toContain('r===`ok`?`已同步`');
  });

  it('does not treat a missing completedAt as the old createdAt', () => {
    expect(bundle).toContain('n=Number(e.completedAt);n=t?n>0?n:Date.now():void 0');
    expect(bundle).not.toContain('typeof n==`number`&&n>0?n:e.createdAt||Date.now()');
    expect(bundle).toContain('Number(t)>0?Number(t):Number(n)||0');
  });
});
