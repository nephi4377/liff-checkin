/**
 * ESIGN-CONTRACT-2 前端：範本、審閱、雙方簽名板、列印、紙本
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataPath = join(root, 'modules/projects/data/esign-contract-2025-0922.json');
const htmlPath = join(root, 'modules/projects/esign-contract.html');
const apiPath = join(root, 'modules/projects/js/esign-contract-api.js');
const mainPath = join(root, 'modules/projects/js/esign-contract-main.js');
const designerPath = join(root, 'modules/accounting/designer-customer-finance.html');
const accountingApiPath = join(root, 'shared/js/accounting_api.js');

const backendRelativePaths = [
  'project-console/data/esign-contract-2025-0922.json',
];
const backendRepoDirs = [
  process.env.ESIGN_BACKEND_REPO_DIR,
  '../backend_gas',
  '../Backend_GAS',
  '../backend_gas-contract2',
  '../Backend_GAS-contract2',
].filter(Boolean);
const backendCandidates = [
  process.env.ESIGN_BACKEND_CONTRACT_JSON,
  ...backendRepoDirs.flatMap((dir) =>
    backendRelativePaths.map((rel) => join(root, dir, rel))
  ),
].filter(Boolean);

test('contract template JSON exists with version and 29 articles', () => {
  const json = JSON.parse(readFileSync(dataPath, 'utf8'));
  assert.equal(json.version, '2025-0922');
  assert.equal(json.articles.length, 29);
  assert.equal(json.default_payment_schedule.map((x) => x.ratio).join('/'), '30/30/30/10');
  assert.match(json.voluntary_early.label, /自願提前/);
  assert.equal(json.review_clause.review_days, 7);
  assert.ok(json.field_placeholders.includes('party_a_name'));
  assert.ok(json.paper_option_note);
});

const missingBackendMsg =
  '找不到後端 esign-contract-2025-0922.json。本機可將 backend_gas 放在 repo 同層，或設定 ESIGN_BACKEND_CONTRACT_JSON（完整路徑）／ESIGN_BACKEND_REPO_DIR（repo 目錄）。';

test('frontend template matches backend copy when present', function () {
  const front = JSON.parse(readFileSync(dataPath, 'utf8'));
  let backPath = backendCandidates.find((p) => existsSync(p));
  if (!backPath) {
    console.warn('[test-esign-contract] skip backend parity — ' + missingBackendMsg);
    this.skip();
    return;
  }
  const back = JSON.parse(readFileSync(backPath, 'utf8'));
  assert.deepEqual(front, back);
  const fh = createHash('sha256').update(JSON.stringify(front), 'utf8').digest('hex');
  const bh = createHash('sha256').update(JSON.stringify(back), 'utf8').digest('hex');
  assert.equal(fh, bh);
});

test('customer page has review, dual signature pads, print and paper option', () => {
  const html = readFileSync(htmlPath, 'utf8');
  assert.match(html, /earlyCheck/);
  assert.match(html, /我已經看完，同意現在簽約/);
  assert.match(html, /btnReady/);
  assert.match(html, /canvasA/);
  assert.match(html, /canvasB/);
  assert.match(html, /btnSignA/);
  assert.match(html, /btnSignB/);
  assert.match(html, /btnPrint/);
  assert.match(html, /btnPaper/);
  assert.match(html, /btnPaperSign/);
  assert.match(html, /btnReviewSignA/);
  assert.match(html, /btnBackToSign/);
  assert.match(html, /再看一次合約/);
  assert.match(html, /改用紙本/);
  assert.match(html, /printArea/);
  assert.match(html, /第 <strong id="pageNum">/);
  assert.match(html, /btnNext/);
  assert.match(html, /esign-contract-main\.js/);
  assert.doesNotMatch(html, /hashMeta|form_layout|prefill_locked/);
});

test('API module posts esign_contract_* actions including sign and print', () => {
  const api = readFileSync(apiPath, 'utf8');
  for (const a of [
    'esign_contract_get',
    'esign_contract_staff_send',
    'esign_contract_staff_save',
    'esign_contract_open',
    'esign_contract_ack_early',
    'esign_contract_ready',
    'esign_contract_sign_party_a',
    'esign_contract_sign_party_b',
    'esign_contract_paper_opt',
    'esign_contract_print',
    'esign_contract_status',
  ]) {
    assert.match(api, new RegExp(a));
  }
});

test('main only treats 127.0.0.1/localhost + ?dev=1 as local; preview vs staff sign split', () => {
  const main = readFileSync(mainPath, 'utf8');
  assert.match(main, /127\.0\.0\.1/);
  assert.match(main, /localhost/);
  assert.match(main, /dev/);
  assert.match(main, /staff_preview/);
  assert.match(main, /staff_preview/);
  assert.doesNotMatch(main, /\?local=1|local===|local ==/);
  assert.match(main, /signPartyA|SignPartyA/);
  assert.match(main, /signPartyB|SignPartyB/);
  assert.match(main, /paperOpt/);
  assert.match(main, /print/);
  assert.match(main, /window\.print/);
  assert.match(main, /payment_schedule/);
  assert.match(main, /btnNext/);
  assert.match(main, /liff\.line\.me/);
  assert.match(main, /tanxin_esign_handoff_v1/);
  assert.match(main, /staff_preview/);
  assert.match(main, /mode: 'staff_preview'|staff_preview: true/);
  assert.match(main, /mode: 'staff'/);
  assert.match(main, /humanizeContractMessage/);
  assert.match(main, /earlyReviewBanner/);
  assert.match(main, /reviewBlocked/);
  assert.match(main, /reviewingPages/);
  assert.match(main, /paperWhileSign/);
  assert.match(main, /canvas\.width === nextW && canvas\.height === nextH/);
});

test('main surfaces open failures without silent swallow', () => {
  const main = readFileSync(mainPath, 'utf8');
  assert.doesNotMatch(main, /catch \(_\) \{\}/);
  assert.match(main, /EsignContractApi\.open/);
});

test('console has 線上合約 tab with payment editor and split preview / sign-B links', () => {
  const designer = readFileSync(designerPath, 'utf8');
  assert.match(designer, /data-tab="esignc"/);
  assert.match(designer, /線上合約/);
  assert.match(designer, /btnEsigncCopy/);
  assert.match(designer, /btnEsigncSendCopy/);
  assert.match(designer, /if \(!saved\) return/);
  assert.match(designer, /esigncPhaseLine/);
  assert.match(designer, /esigncHealthLine/);
  assert.match(designer, /drive_folder_configured/);
  assert.match(designer, /btnEsigncSave/);
  assert.match(designer, /btnEsigncSend/);
  assert.match(designer, /btnEsigncResend/);
  assert.match(designer, /esignContractStaffSend/);
  assert.match(designer, /reset_sent/);
  assert.match(designer, /esigncPayRows/);
  assert.match(designer, /還原預設 30\/30\/30\/10/);
  assert.match(designer, /btnEsigncPreview/);
  assert.match(designer, /btnEsigncSignB/);
  assert.match(designer, /staff_preview=1/);
  assert.match(designer, /staff=1"/);
  assert.match(designer, /liff\.line\.me\/2007974938-d2y1uA1G\?esign_contract=1/);
  assert.doesNotMatch(designer, /ESIGN_CONTRACT_DRIVE_FOLDER_ID/);
  const portal = readFileSync(join(root, 'modules/accounting/customer-finance-portal.html'), 'utf8');
  assert.match(portal, /esign_contract/);
  assert.match(portal, /tanxin_esign_handoff_v1/);
  assert.match(portal, /esign-contract\.html\?project_no=/);
  assert.doesNotMatch(designer, /staff=1&staff_preview=1|staff_preview=1&staff=1/);
  assert.match(designer, /bootTab === 'esignc'|tab'\) === 'esignc'|tab\) === 'esignc'/);
  const api = readFileSync(accountingApiPath, 'utf8');
  assert.match(api, /esignContractStatus/);
  assert.match(api, /esignContractStaffSave/);
  assert.match(api, /esign_contract_staff_save/);
  assert.match(api, /esignContractStaffSend/);
  assert.match(api, /reset_sent/);
});
