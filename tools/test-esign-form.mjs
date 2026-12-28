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
const dashboardPath = join(root, 'spa/Dashboard.js');

const backendCandidates = [
  process.env.ESIGN_FORM_BACKEND_JSON,
  join(root, '../backend_gas/project-console/data/esign-forms/startup-mandate-2026-1224.json'),
  join(root, '../Backend_GAS/project-console/data/esign-forms/startup-mandate-2026-1224.json'),
].filter(Boolean);

test('startup-mandate template title and verbatim clauses', () => {
  const json = JSON.parse(readFileSync(dataPath, 'utf8'));
  assert.equal(json.template_id, 'startup-mandate');
  assert.equal(json.version, '2026-1224');
  assert.equal(json.title, '工程專案啟動委任書');
  assert.match(json.preamble.join('\n'), /立委任書人——消費者/);
  assert.match(json.preamble.join('\n'), /添心室內裝修設計有限公司/);
  const art3 = json.articles.find((a) => a.no === '三');
  assert.match(art3.body, /現場實地丈量\(預售屋依平面圖規劃\)/);
  assert.match(art3.body, /室內設計提案\+2D圖確認報價/);
  const art6 = json.articles.find((a) => a.no === '六');
  assert.match(art6.source_intro, /Facebook/);
  assert.match(art6.source_intro, /Youtube/);
  const partyB = json.party_b_block.lines.join('\n');
  assert.match(partyB, /裕農路668巷52號1樓/);
  assert.doesNotMatch(partyB, /長榮路/);
  assert.match(partyB, /\(822\)901-54013750-3/);
});

test('frontend template matches backend copy when present', function () {
  const front = JSON.parse(readFileSync(dataPath, 'utf8'));
  const backPath = backendCandidates.find((p) => existsSync(p));
  if (!backPath) {
    if (process.env.CI) {
      console.warn('[test-esign-form] skip backend parity — no backend JSON in CI');
    }
    this.skip();
    return;
  }
  const back = JSON.parse(readFileSync(backPath, 'utf8'));
  assert.deepEqual(front, back);
  const fh = createHash('sha256').update(JSON.stringify(front), 'utf8').digest('hex');
  const bh = createHash('sha256').update(JSON.stringify(back), 'utf8').digest('hex');
  assert.equal(fh, bh);
});

test('esign-form page has signature, submit, print and preview hook', () => {
  const html = readFileSync(htmlPath, 'utf8');
  assert.match(html, /signCanvas/);
  assert.match(html, /btnClearSign/);
  assert.match(html, /btnSubmit/);
  assert.match(html, /btnPrint/);
  assert.match(html, /esign-form-main\.js/);
  const main = readFileSync(mainPath, 'utf8');
  assert.match(main, /preview/);
  assert.match(main, /startup-mandate/);
  assert.match(main, /field_values/);
  assert.match(main, /locked/);
});

test('API module posts esign_form_* actions', () => {
  const api = readFileSync(apiPath, 'utf8');
  for (const a of [
    'esign_form_template_list',
    'esign_form_staff_create',
    'esign_form_staff_list',
    'esign_form_get',
    'esign_form_open',
    'esign_form_submit',
    'esign_form_print',
  ]) {
    assert.match(api, new RegExp(a));
  }
  const acc = readFileSync(accountingApiPath, 'utf8');
  assert.match(acc, /esignFormStaffCreate/);
  assert.match(acc, /esign_form_staff_create/);
});

test('hub and staff entry exist', () => {
  const dash = readFileSync(dashboardPath, 'utf8');
  assert.match(dash, /線上簽署表格/);
  assert.match(dash, /hub-esign-form-entry/);
  const staff = readFileSync(staffHtmlPath, 'utf8');
  assert.match(staff, /esign-form-staff-main\.js/);
});