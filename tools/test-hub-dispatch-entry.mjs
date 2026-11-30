/**
 * Hub：派工單／派工清單入口卡片、路由、權限過濾
 * Run: node --test tools/test-hub-dispatch-entry.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const appJs = readFileSync(join(root, 'spa/app.js'), 'utf8');
const dashJs = readFileSync(join(root, 'spa/Dashboard.js'), 'utf8');
const indexHtml = readFileSync(join(root, 'index.html'), 'utf8');

test('Dashboard renders 派工單／派工清單 card with test id', () => {
  assert.match(dashJs, /派工單／派工清單/);
  assert.match(dashJs, /data-testid="hub-dispatch-entry"/);
  assert.match(dashJs, /v-if="canShowDispatchEntry"/);
  assert.match(dashJs, /:href="employeeTodoUrl"/);
});

test('Dashboard card click target is #/employee-todo', () => {
  assert.match(dashJs, /employeeTodoUrl\s*=\s*computed\(\s*\(\)\s*=>\s*'#\/employee-todo'\s*\)/);
});

test('Dashboard permission filter matches employee-todo write gate (≥ 2)', () => {
  assert.match(
    dashJs,
    /canShowDispatchEntry\s*=\s*computed\(\s*\(\)\s*=>\s*Number\(props\.currentUser\?\.permission \|\| 0\)\s*>=\s*2\s*\)/,
  );
  const cardStart = dashJs.indexOf('data-testid="hub-dispatch-entry"');
  assert.ok(cardStart > 0);
  const nearby = dashJs.slice(Math.max(0, cardStart - 120), cardStart + 80);
  assert.match(nearby, /v-if="canShowDispatchEntry"/);
});

test('app.js registers #/employee-todo → modules/projects/employee-todo/?role=paigong', () => {
  assert.match(appJs, /'#\/employee-todo':\s*\{/);
  assert.match(appJs, /modules\/projects\/employee-todo\/\?role=paigong/);
  assert.match(appJs, /name:\s*'standalone-redirect'/);
});

test('app.js click/route assigns standalone paigong URL (not iframe)', () => {
  assert.match(appJs, /path === '#\/employee-todo'/);
  assert.match(appJs, /window\.location\.assign\(route\.src/);
  assert.doesNotMatch(
    appJs,
    /'#\/employee-todo':\s*\{\s*name:\s*'iframe'/,
  );
});

test('app.js permission gate redirects < 2 away from dispatch entry', () => {
  const idx = appJs.indexOf("path === '#/employee-todo'");
  assert.ok(idx > 0);
  const block = appJs.slice(idx, idx + 550);
  assert.match(block, /perm < 2/);
  assert.match(block, /#\/dashboard/);
  assert.match(appJs, /canUseDispatchEntry\s*=\s*computed\(\s*\(\)\s*=>\s*Number\(currentUser\.value\?\.permission \|\| 0\)\s*>=\s*2\s*\)/);
});

test('cache-bust versions bumped for Hub entry', () => {
  // Batch2B 接續 bump；派工入口仍須有 cache-bust
  assert.match(appJs, /Dashboard\.js\?v=26\.11\.30\.\d+/);
  assert.match(indexHtml, /spa\/app\.js\?v=26\.11\.30\.\d+/);
});
