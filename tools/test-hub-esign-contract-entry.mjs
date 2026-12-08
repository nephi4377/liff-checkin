/**
 * Hub：簽約單（線上合約）入口與 #/esign-contract 路由（Batch2B）／無案號走選案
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

test('app.js registers esign-contract iframe route to customer-finance', () => {
  assert.match(appJs, /'#\/esign-contract':\s*\{/);
  assert.match(appJs, /route=designer-customer-finance\.html/);
  assert.match(appJs, /title: '線上合約'/);
});

test('Dashboard shows 線上合約 card for permission ≥2 without requiring project id', () => {
  assert.match(dashJs, /openEsignContract/);
  assert.match(dashJs, /esignContractCardVisible/);
  assert.match(dashJs, /data-testid="hub-esign-contract-entry"/);
  assert.match(dashJs, /#\/esign-contract\?project_no=/);
  assert.match(dashJs, /tab=esignc/);
  assert.match(dashJs, /purpose=esign/);
  assert.doesNotMatch(dashJs, /ESIGN_CONTRACT_ROLLOUT_PROJECT/);
  const visStart = dashJs.indexOf('const esignContractCardVisible');
  assert.ok(visStart > 0);
  const visBlock = dashJs.slice(visStart, visStart + 280);
  assert.doesNotMatch(visBlock, /projectIdInput\.value/);
  // 卡片在報價區塊內、接在線上報價單之後
  const blockStart = dashJs.indexOf('<!-- 4. 報價單解析器');
  assert.ok(blockStart > 0);
  const block = dashJs.slice(blockStart, blockStart + 4500);
  assert.ok(block.indexOf('>線上報價單<') >= 0);
  assert.ok(block.indexOf('>線上合約<') > block.indexOf('>線上報價單<'));
});

test('index.html cache-busts app.js', () => {
  assert.match(indexHtml, /spa\/app\.js\?v=26\.12\.08\.1/);
});
