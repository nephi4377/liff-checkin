/**
 * GB-95 線上簽署表格前端測試
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertFrontMatchesManifest,
  DEFAULT_BACKEND_REPO_DIRS,
  loadEsignParityManifest,
  manifestEntryForFrontRelPath,
  sha256CanonicalJsonFile,
  tryReadBackendSibling,
} from './lib/esign-parity-manifest.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataPath = join(root, 'modules/projects/data/esign-forms/startup-mandate-2026-1224.json');
const htmlPath = join(root, 'modules/projects/esign-form.html');
const staffHtmlPath = join(root, 'modules/projects/esign-form-staff.html');
const apiPath = join(root, 'modules/projects/js/esign-form-api.js');
const mainPath = join(root, 'modules/projects/js/esign-form-main.js');
const enginePath = join(root, 'modules/projects/js/esign-form-engine.js');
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

test('startup-mandate: each side matches manifest; cross-repo parity still open (article 6)', () => {
  const manifest = loadEsignParityManifest();
  const rel = 'modules/projects/data/esign-forms/startup-mandate-2026-1224.json';
  const entry = manifestEntryForFrontRelPath(manifest, rel);
  assert.ok(entry);
  assert.ok(entry.frontend_sha256 && entry.backend_sha256, 'manifest records separate fe/be hashes');
  const front = JSON.parse(readFileSync(dataPath, 'utf8'));
  const fh = assertFrontMatchesManifest(entry, dataPath);
  assert.equal(fh, entry.frontend_sha256);
  const backPath =
    backendCandidates.find((p) => existsSync(p)) || tryReadBackendSibling(entry, DEFAULT_BACKEND_REPO_DIRS);
  if (backPath) {
    const back = JSON.parse(readFileSync(backPath, 'utf8'));
    const bh = sha256CanonicalJsonFile(backPath);
    assert.equal(bh, entry.backend_sha256);
    if (fh !== bh) {
      const art6f = (front.articles || []).find((a) => a.no === 6);
      const art6b = (back.articles || []).find((a) => a.no === 6);
      assert.ok(art6f && art6b, 'article 6 present both sides');
      assert.notEqual(art6f.body, art6b.body, 'known divergence: referral article copy');
      assert.match(art6f.body, /請勾選以下得知管道/);
      assert.match(art6b.body, /□ Facebook/);
    }
  }
});

test('esign-form uses escaped HTML and lazy sign pad resize', () => {
  const main = readFileSync(mainPath, 'utf8');
  const engine = readFileSync(enginePath, 'utf8');
  assert.match(engine, /function escapeHtml/);
  assert.match(engine, /fillTemplate\([^)]+true\)/);
  assert.match(main, /ensureSignPad/);
  assert.match(main, /requestAnimationFrame/);
  assert.match(main, /record_id/);
  assert.match(main, /share_token/);
  assert.match(main, /idempotency_key/);
  assert.match(main, /acquireSubmitLock/);
  assert.match(main, /esign-form-engine/);
  assert.doesNotMatch(main, /makePad\(el\('signCanvas'\)\)/);
  const html = readFileSync(htmlPath, 'utf8');
  assert.match(html, /signSection.*hidden|id="signSection" class="panel hidden"/);
  assert.match(html, /touch-action:\s*none/);
  assert.match(engine, /ADDRESS_CITY_KEYS/);
  assert.match(engine, /party_a_name.*name/s);
  assert.match(engine, /focusFirstInvalid/);
  assert.match(engine, /acceptance_notices/);
  assert.match(engine, /validateAcceptanceChecklistRules/);
  assert.match(main, /sessionStorage/);
});

test('GB-95 next templates match parity manifest (and backend JSON when present)', () => {
  const manifest = loadEsignParityManifest();
  const ids = ['change-order', 'acceptance-checklist', 'quote-confirmation-v32'];
  for (const tid of ids) {
    const file = tid + '-2026-1229.json';
    const frontRel = 'modules/projects/data/esign-forms/' + file;
    const frontPath = join(root, frontRel);
    const front = JSON.parse(readFileSync(frontPath, 'utf8'));
    assert.equal(front.template_id, tid);
    assert.equal(front.version, '2026-1229');
    assert.ok((front.fields || []).some((f) => f.type === 'line_items' || f.type === 'text'));
    const entry = manifestEntryForFrontRelPath(manifest, frontRel);
    assert.ok(entry, tid + ' manifest entry');
    const fh = assertFrontMatchesManifest(entry, frontPath);
    const backDefault = join(root, '../Backend_GAS/project-console/data/esign-form-' + file);
    const backResolved =
      (existsSync(backDefault) ? backDefault : null) ||
      tryReadBackendSibling(entry, DEFAULT_BACKEND_REPO_DIRS);
    if (backResolved) {
      const bh = sha256CanonicalJsonFile(backResolved);
      assert.equal(fh, bh, tid + ' frontend/backend parity');
      assert.equal(fh, entry.sha256);
    } else {
      assert.equal(fh, entry.sha256, tid + ' manifest sha256');
    }
    if (tid === 'acceptance-checklist') {
      assert.equal(front.title, '添心設計會驗後缺失待改善清單');
      assert.ok((front.fields || []).some((f) => f.key === 'project_no'));
      assert.ok((front.fields || []).some((f) => f.key === 'no_defect'));
    }
  }
  const mandate = JSON.parse(readFileSync(dataPath, 'utf8'));
  const art6 = mandate.articles.find((a) => a.no === 6);
  assert.doesNotMatch(art6.body, /□ Facebook/);
});

test('main registers all template ids', () => {
  const main = readFileSync(mainPath, 'utf8');
  for (const tid of [
    'startup-mandate',
    'change-order',
    'acceptance-checklist',
    'quote-confirmation-v32',
  ]) {
    assert.match(main, new RegExp("'" + tid + "'"));
  }
});

test('customer esign-form link needs no LINE / LIFF', () => {
  const main = readFileSync(mainPath, 'utf8');
  const html = readFileSync(htmlPath, 'utf8');
  assert.doesNotMatch(html, /line-scdn\.net\/liff/);
  assert.doesNotMatch(main, /liff\.init/);
  assert.doesNotMatch(main, /liff\.login/);
  assert.match(main, /EsignFormApi\.get/);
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