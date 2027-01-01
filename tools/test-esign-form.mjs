/**
 * GB-95 線上簽署表格前端測試
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataPath = join(root, 'modules/projects/data/esign-forms/startup-mandate-2026-1224.json');
const htmlPath = join(root, 'modules/projects/esign-form.html');
const staffHtmlPath = join(root, 'modules/projects/esign-form-staff.html');
const apiPath = join(root, 'modules/projects/js/esign-form-api.js');
const mainPath = join(root, 'modules/projects/js/esign-form-main.js');
const accountingApiPath = join(root, 'shared/js/accounting_api.js');
const designerPath = join(root, 'modules/accounting/designer-customer-finance.html');
const dashboardPath = join(root, 'spa/Dashboard.js');

const backendCandidates = [
  process.env.ESIGN_FORM_BACKEND_JSON,
  join(root, '../backend_gas/project-console/data/esign-form-startup-mandate-2026-1224.json'),
  join(root, '../Backend_GAS/project-console/data/esign-form-startup-mandate-2026-1224.json'),
].filter(Boolean);

test('startup-mandate template title and 裕農路地址', () => {
  const json = JSON.parse(readFileSync(dataPath, 'utf8'));
  assert.equal(json.template_id, 'startup-mandate');
  assert.equal(json.version, '2026-1224');
  assert.equal(json.title, '工程專案啟動委任書');
  assert.match(json.preamble, /添心室內裝修設計有限公司/);
  assert.equal(json.party_b_fixed.address, '台南市東區裕農路668巷52號1樓');
  assert.doesNotMatch(json.party_b_fixed.address, /長榮路/);
  const art3 = json.articles.find((a) => a.no === 3);
  assert.match(art3.body, /現場實地丈量/);
});

test('frontend template matches backend copy when present', function () {
  const front = JSON.parse(readFileSync(dataPath, 'utf8'));
  const backPath = backendCandidates.find((p) => existsSync(p));
  if (!backPath) {
    console.warn('[test-esign-form] skip backend parity — no backend JSON');
    this.skip();
    return;
  }
  const back = JSON.parse(readFileSync(backPath, 'utf8'));
  assert.deepEqual(front, back);
  const fh = createHash('sha256').update(JSON.stringify(front), 'utf8').digest('hex');
  const bh = createHash('sha256').update(JSON.stringify(back), 'utf8').digest('hex');
  assert.equal(fh, bh);
});

test('esign-form uses escaped HTML and lazy sign pad resize', () => {
  const main = readFileSync(mainPath, 'utf8');
  assert.match(main, /function escapeHtml/);
  assert.match(main, /fillTemplate\([^)]+true\)/);
  assert.match(main, /ensureSignPad/);
  assert.match(main, /requestAnimationFrame/);
  assert.match(main, /record_id/);
  assert.match(main, /share_token/);
  assert.doesNotMatch(main, /makePad\(el\('signCanvas'\)\)/);
  const html = readFileSync(htmlPath, 'utf8');
  assert.match(html, /signSection.*hidden|id="signSection" class="panel hidden"/);
});

test('customer esign-form link needs no LINE / LIFF', () => {
  const main = readFileSync(mainPath, 'utf8');
  const html = readFileSync(htmlPath, 'utf8');
  assert.doesNotMatch(html, /line-scdn\.net\/liff/);
  assert.doesNotMatch(main, /liff\.init/);
  assert.doesNotMatch(main, /liff\.login/);
  assert.match(main, /esignFormApi\(\)\)\.get\(ctx\)/);
  assert.match(main, /token.*share_token|share_token.*token/);
});

test('API module posts esign_form_* actions aligned with backend', () => {
  const api = readFileSync(apiPath, 'utf8');
  const main = readFileSync(mainPath, 'utf8');
  const acc = readFileSync(accountingApiPath, 'utf8');
  const staff = readFileSync(join(root, 'modules/projects/js/esign-form-staff-main.js'), 'utf8');
  const bundle = api + acc + main + staff;
  for (const a of [
    'esign_form_templates',
    'esign_form_create_link',
    'esign_form_list',
    'esign_form_get',
    'esign_form_submit',
  ]) {
    assert.match(api, new RegExp(a));
  }
  for (const bad of [
    'esign_form_template_list',
    'esign_form_staff_create',
    'esign_form_staff_list',
    'esign_form_open',
    'esign_form_print',
  ]) {
    assert.doesNotMatch(bundle, new RegExp(bad));
  }
  assert.match(acc, /esignFormTemplates/);
  assert.match(acc, /esignFormCreateLink/);
  assert.match(acc, /esignFormList/);
  assert.match(main, /share_token/);
  assert.match(main, /signature_data_url/);
  assert.match(main, /\banswers\b/);
});

test('sendAndCopy aborts when save fails', () => {
  const designer = readFileSync(designerPath, 'utf8');
  assert.match(designer, /async function sendAndCopy/);
  assert.match(designer, /if \(!saved\) return/);
  assert.match(designer, /return false/);
});

test('hub and staff entry exist', () => {
  const dash = readFileSync(dashboardPath, 'utf8');
  assert.match(dash, /線上簽署表格/);
  const staff = readFileSync(staffHtmlPath, 'utf8');
  assert.match(staff, /esign-form-staff-main\.js/);
});