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
});
