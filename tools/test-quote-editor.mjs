/**
 * QUOTE-EDITOR-3 前端：淨化、主控台分頁、API 接線、客人無單價／無成本
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const sanitize = require(join(root, 'modules/projects/js/quote-editor-sanitize.js'));

const designer = readFileSync(join(root, 'modules/accounting/designer-customer-finance.html'), 'utf8');
const editorHtml = readFileSync(join(root, 'modules/projects/quote-editor.html'), 'utf8');
const viewHtml = readFileSync(join(root, 'modules/projects/quote-view.html'), 'utf8');
const mainJs = readFileSync(join(root, 'modules/projects/js/quote-editor-main.js'), 'utf8');
const localJs = readFileSync(join(root, 'modules/projects/js/quote-editor-local.js'), 'utf8');
const accountingApi = readFileSync(join(root, 'shared/js/accounting_api.js'), 'utf8');
const QuoteEditorLocal = require(join(root, 'modules/projects/js/quote-editor-local.js'));
const QuoteEditorEntry = require(join(root, 'modules/projects/js/quote-editor-entry.js'));
const HubProjectPicker = require(join(root, 'modules/projects/js/hub-project-picker.js'));
const dashJs = readFileSync(join(root, 'spa/Dashboard.js'), 'utf8');
const appJs = readFileSync(join(root, 'spa/app.js'), 'utf8');

function resolveBackendQuoteJs() {
  const candidates = [
    join(root, '../backend_gas/project-console/QuoteEditor.js'),
    join(root, '../Backend_GAS/project-console/QuoteEditor.js'),
  ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return candidates[0];
}

test('sanitize strips cost, vendor, and unit_price from customer quote', () => {
  const dirty = {
    project_no: '9901',
    zones: [{
      zone_id: 'z1',
      name: '客廳',
      lines: [{
        line_id: 'l1',
        item: '開門高衣櫃',
        unit: '尺',
        qty: 1.5,
        unit_price: 6100,
        amount: 9150,
        cost_unit: 3200,
        vendor_price: 3500,
        is_cabinet: true,
        addons: [{
          line_id: 'a1',
          item: '特殊五金',
          unit: '式',
          qty: 1,
          unit_price: 500,
          amount: 500,
          custom: true
        }]
      }],
      trade_groups: [{ tab: '木作工程', subtotal: 9650 }]
    }],
    totals: { pretax: 9650, tax: 483, with_tax: 10133 }
  };
  const clean = sanitize.toCustomerQuote(dirty);
  assert.equal(clean.zones[0].lines[0].item, '開門高衣櫃');
  assert.equal('cost_unit' in clean.zones[0].lines[0], false);
  assert.equal('vendor_price' in clean.zones[0].lines[0], false);
  assert.equal('unit_price' in clean.zones[0].lines[0], false);
  assert.equal('unit_price' in clean.zones[0].lines[0].addons[0], false);
  assert.equal(clean.zones[0].lines[0].line_subtotal, 9650);
  assert.equal(sanitize.payloadContainsForbiddenToken(clean), '');
  assert.equal(JSON.stringify(clean).includes('"unit_price"'), false);
});

test('print-like assembly rejects forbidden tokens including unit_price', () => {
  const bad = { zones: [{ lines: [{ item: 'x', vendor_price: 1 }] }] };
  assert.equal(sanitize.payloadContainsForbiddenToken(bad), '"vendor_price"');
  const priced = { zones: [{ lines: [{ item: 'x', unit_price: 10, amount: 10 }] }] };
  assert.equal(sanitize.payloadContainsForbiddenToken(priced), '"unit_price"');
  const cleaned = sanitize.toCustomerQuote(priced);
  assert.equal(sanitize.payloadContainsForbiddenToken(cleaned), '');
});

test('designer console has 線上報價 tab and cost-guard print', () => {
  assert.match(designer, /data-tab="quote"/);
  assert.match(designer, /panelQuote/);
  assert.match(designer, /data-tab="esignc"/);
  assert.match(designer, /panelEsignc/);
  assert.match(designer, /quote-editor\.html/);
  assert.match(designer, /quoteEditorPrint/);
  assert.match(designer, /cost_unit\|vendor_price\|"成本"\|"廠商價"\|"unit_price"/);
  assert.doesNotMatch(designer, /<th>單價<\/th>/);
  assert.match(designer, /quotePrintByTrade/);
});

test('editor and view pages wire sanitize and no customer unit price', () => {
  assert.match(editorHtml, /quote-editor-sanitize\.js/);
  assert.match(editorHtml, /quote-editor-grid\.js/);
  assert.match(editorHtml, /成本不會出現在客人頁/);
  assert.match(editorHtml, /（自填）/);
  assert.match(viewHtml, /QuoteEditorSanitize/);
  assert.match(mainJs, /payloadContainsForbiddenToken/);
  assert.match(mainJs, /groupLinesByTrade/);
  assert.match(mainJs, /trade-head/);
  assert.match(viewHtml, /linesByTrade|trade-head/);
  assert.doesNotMatch(viewHtml, /廠商價|成本單價/);
  assert.match(viewHtml, /金額/);
  assert.doesNotMatch(viewHtml, /<th>單價<\/th>/);
});

test('accounting_api exposes quote_editor actions including update and custom', () => {
  assert.match(accountingApi, /quote_editor_catalog/);
  assert.match(accountingApi, /quote_editor_add_zone/);
  assert.match(accountingApi, /quote_editor_add_line/);
  assert.match(accountingApi, /quote_editor_update_line/);
  assert.match(accountingApi, /quoteEditorUpdateLine/);
  assert.match(accountingApi, /quote_editor_delete_line/);
  assert.match(accountingApi, /quote_editor_reorder_lines/);
  assert.match(accountingApi, /quoteEditorDeleteLine/);
  assert.match(accountingApi, /quoteEditorReorderLines/);
  assert.match(accountingApi, /parent_line_id/);
  assert.match(accountingApi, /custom: !!payload\.custom/);
  assert.match(accountingApi, /quote_editor_customer_view/);
  assert.match(accountingApi, /quote_editor_print/);
});

test('editor sheet hangs addons under a cabinet', () => {
  const gridSrc = readFileSync(join(root, 'modules/projects/js/quote-editor-grid.js'), 'utf8');
  const uiSrc = readFileSync(join(root, 'modules/projects/js/quote-editor-grid-ui.js'), 'utf8');
  assert.match(gridSrc, /addAddonRow/);
  assert.match(gridSrc, /looksLikeAddon/);
  assert.match(uiSrc, /＋加購/);
  assert.match(mainJs, /resolveAddonParentId/);
});

test('editor page has fees, versions, trade, custom fill controls', () => {
  assert.match(editorHtml, /feeMeasure/);
  assert.match(editorHtml, /btnSaveFees/);
  assert.match(editorHtml, /btnSend/);
  assert.match(editorHtml, /btnNewVersion/);
  assert.match(editorHtml, /versionsBox/);
  assert.match(mainJs, /quoteEditorSetFees/);
  assert.match(mainJs, /quoteEditorSend/);
  assert.match(mainJs, /quoteEditorUpdateLine/);
  assert.match(mainJs, /quoteEditorDeleteLine/);
  assert.match(mainJs, /quoteEditorReorderLines/);
  assert.match(readFileSync(join(root, 'modules/projects/js/quote-editor-grid.js'), 'utf8'), /特殊五金自填/);
  assert.match(mainJs, /line_subtotal/);
  assert.doesNotMatch(editorHtml, /QUOTE_EDITOR_ENABLED/);
});

test('sanitize rounds money to integer yuan', () => {
  const clean = sanitize.toCustomerQuote({
    zones: [{ name: 'a', lines: [{ item: 'x', amount: 10.4 }], zone_subtotal: 10.4 }],
    fees_received: { measure: 1.6, startup: 0, planning: 0 },
    totals: { pretax: 10.4, tax: 0.52, with_tax: 10.92, deducted: 1.6, payable: 9.32 }
  });
  assert.equal(clean.totals.tax, 1);
  assert.equal(clean.totals.with_tax, 11);
  assert.equal(clean.fees_received.measure, 2);
  assert.equal(clean.zones[0].zone_subtotal, 10);
});

test('customer view has confirm and fees display without cost labels', () => {
  assert.match(viewHtml, /btnConfirm/);
  assert.match(viewHtml, /quoteEditorConfirm/);
  assert.match(viewHtml, /丈量費/);
  assert.match(viewHtml, /啟動金/);
  assert.match(viewHtml, /規劃費/);
  assert.doesNotMatch(viewHtml, /廠商價|成本單價|cost_unit|vendor_price/);
});

test('customer sanitize keeps fees_received sell-side only', () => {
  const dirty = {
    project_no: '9901',
    fees_received: { measure: 1000, startup: 2000, planning: 500 },
    totals: { pretax: 10000, tax: 500, with_tax: 10500, deducted: 3500, payable: 7000 },
    zones: [{
      name: '客廳',
      lines: [{ item: 'x', unit: '式', qty: 1, unit_price: 10000, amount: 10000, cost_unit: 1, vendor_price: 2 }]
    }]
  };
  const clean = sanitize.toCustomerQuote(dirty);
  assert.equal(clean.fees_received.measure, 1000);
  assert.equal(clean.totals.payable, 7000);
  assert.equal('cost_unit' in clean.zones[0].lines[0], false);
  assert.equal('unit_price' in clean.zones[0].lines[0], false);
  assert.equal(sanitize.payloadContainsForbiddenToken(clean), '');
});

test('backend QuoteEditor.js has howard fields when sibling mounted', () => {
  const p = resolveBackendQuoteJs();
  if (!existsSync(p)) {
    assert.ok(true, 'backend sibling missing — skip');
    return;
  }
  const src = readFileSync(p, 'utf8');
  assert.match(src, /QE_FORBIDDEN_KEYS_/);
  assert.match(src, /qeStripUnitPriceDeep_/);
  assert.match(src, /handleQuoteEditorUpdateLine_/);
  assert.match(src, /parent_line_id/);
  assert.match(src, /特殊五金自填/);
  assert.match(src, /qeEnrichZoneCustomer_/);
  assert.match(src, /trade_groups/);
  assert.match(src, /return \['999'\]/);
});

test('editor/view load OperatorContext before AccountingApi (hub iframe auth)', () => {
  assert.match(editorHtml, /operator_context\.js/);
  assert.match(viewHtml, /operator_context\.js/);
  var editorIdx = editorHtml.indexOf('operator_context.js');
  var apiIdx = editorHtml.indexOf('accounting_api.js');
  assert.ok(editorIdx >= 0 && apiIdx > editorIdx, 'operator_context before accounting_api in editor');
});

test('editor/view load AccountingApi via absolute path; never classic-load ES config.js', () => {
  assert.match(editorHtml, /\/shared\/js\/accounting_api\.js/);
  assert.match(viewHtml, /\/shared\/js\/accounting_api\.js/);
  assert.match(editorHtml, /quote-editor-local\.js/);
  assert.match(viewHtml, /quote-editor-local\.js/);
  assert.doesNotMatch(editorHtml, /script src=["'][^"']*shared\/js\/config\.js/);
  assert.doesNotMatch(viewHtml, /script src=["'][^"']*shared\/js\/config\.js/);
  assert.match(mainJs, /AccountingApi 未載入/);
  assert.match(mainJs, /isLocalStaffPreview/);
  assert.match(viewHtml, /isLocalStaffPreview|buildLocalCustomerSession/);
});

test('main shows unified sheet before zone and auto-adds 未分區 on save', () => {
  assert.match(mainJs, /PENDING_ZONE_ID/);
  assert.match(mainJs, /未分區/);
  assert.match(mainJs, /quoteEditorAddZone/);
  assert.match(mainJs, /mountUnified/);
  assert.match(mainJs, /ensureZoneForRow/);
  assert.match(mainJs, /標準計價表載入失敗/);
  assert.doesNotMatch(mainJs, /catch \(e\) \{ \/\* ignore \*\/ \}/);
});

test('local fixture supports empty_zones query for manual QA', () => {
  assert.match(localJs, /empty_zones/);
  assert.match(localJs, /useEmptyZonesFixture/);
});

test('local fixture simulates full rollout for any numeric project_no', () => {
  assert.equal(QuoteEditorLocal.TEST_PROJECT, '999');
  const staff999 = QuoteEditorLocal.fixtureStaffPayload('999');
  assert.equal(staff999.success, true);
  assert.equal(staff999.staff.quote.project_no, '999');
  assert.equal(staff999.staff.feature_enabled, true);
  assert.equal(staff999.staff.project_allowed, true);
  const staff715 = QuoteEditorLocal.fixtureStaffPayload('715');
  assert.equal(staff715.staff.quote.project_no, '715');
  assert.equal(staff715.staff.feature_enabled, true);
  assert.equal(staff715.staff.project_allowed, true);
  const customer = QuoteEditorLocal.fixtureCustomerPayload('715');
  assert.equal(customer.success, true);
  assert.equal('unit_price' in (customer.quote.zones[0].lines[0] || {}), false);
  assert.equal(sanitize.payloadContainsForbiddenToken(customer.quote), '');
});

test('sendQuote runs preflight before send', () => {
  assert.match(mainJs, /quoteEditorPreflight/);
  assert.match(mainJs, /尚有需處理項目，無法送出/);
  const sendIdx = mainJs.indexOf('async function sendQuote');
  assert.ok(sendIdx >= 0);
  const sendChunk = mainJs.slice(sendIdx, sendIdx + 1800);
  const preIdx = sendChunk.indexOf('quoteEditorPreflight');
  const sendCallIdx = sendChunk.indexOf('quoteEditorSend');
  assert.ok(preIdx >= 0 && sendCallIdx > preIdx, 'preflight before send inside sendQuote');
});

function quoteOpenAnchor(html) {
  const m = html.match(/<a\b[^>]*>開啟報價編輯<\/a>/);
  return m ? m[0] : '';
}

test('開啟報價編輯 stays on the same tab and does not put staff identity in the url', () => {
  const anchor = quoteOpenAnchor(designer);
  assert.ok(anchor, 'missing 開啟報價編輯 link');
  assert.doesNotMatch(anchor, /target\s*=\s*["']_blank["']/);
  assert.doesNotMatch(anchor, /noopener/);
  assert.match(designer, /var editorHref = '\.\.\/projects\/quote-editor\.html\?project_no=' \+ encodeURIComponent\(pno\)/);
  assert.doesNotMatch(designer, /hubQueryString\s*\(/);
  assert.doesNotMatch(anchor, /[?&](uid|name|permission|hub_liff_id)=/);
  const material = designer.match(/<a\b[^>]*>開啟選材專頁/);
  assert.ok(material);
  assert.doesNotMatch(material[0], /target\s*=\s*["']_blank["']/);
});

test('other staff _blank links in the finance page are unchanged', () => {
  assert.match(designer, /customer-finance-portal\.html#staff_preview=1" target="_blank" rel="noopener">預覽客戶畫面/);
  assert.match(designer, /customer-richmenu-preview\.html" target="_blank" rel="noopener">Rich Menu 預覽/);
  assert.match(designer, /target="_blank" rel="noopener">以客戶畫面預覽此案/);
  assert.match(designer, /esign-notice\.html\?project_no=' \+ encodeURIComponent\(pno\) \+ '&staff_preview=1" target="_blank" rel="noopener"/);
  assert.match(designer, /esign-contract\.html\?project_no=' \+ encodeURIComponent\(pno\) \+ '&staff_preview=1"/);
  assert.match(designer, /esign-contract\.html\?project_no=' \+ encodeURIComponent\(pno\) \+ '&staff=1"[^>]*>公司簽名/);
  assert.doesNotMatch(designer, /esign-contract\.html\?project_no=' \+ encodeURIComponent\(pno\) \+ '&staff_preview=1" target="_blank"/);
  assert.doesNotMatch(designer, /esign-contract\.html\?project_no=' \+ encodeURIComponent\(pno\) \+ '&staff=1" target="_blank"/);
  assert.match(designer, /target="_blank" rel="noopener" style="display:inline-block;text-decoration:none">預覽客戶選材畫面/);
});

test('quote editor loads its own entry guard before shared login, without editing initSession', () => {
  const opAt = editorHtml.indexOf('/shared/js/operator_context.js');
  const apiAt = editorHtml.indexOf('/shared/js/accounting_api.js');
  const entryAt = editorHtml.indexOf('/modules/projects/js/quote-editor-entry.js');
  assert.ok(opAt >= 0 && apiAt > opAt && entryAt > apiAt);
  assert.match(mainJs, /AccountingApi\.initSession\(\{ minPermission: 2 \}\)/);
  assert.doesNotMatch(accountingApi, /請從後台『設計師客戶財務/);
  assert.match(accountingApi, /initSession: async function \(opts\)/);
  assert.match(accountingApi, /liff\.login\(\{ redirectUri: window\.location\.href \}\)/);
});

test('entry blocks line login only when this tab has no staff identity', () => {
  assert.equal(QuoteEditorEntry.OPEN_FROM_FINANCE_MSG, '請從後台『設計師客戶財務 → 線上報價』開啟');
  assert.equal(QuoteEditorEntry.shouldBlockLineLogin({}), true);
  assert.equal(QuoteEditorEntry.shouldBlockLineLogin({ hasOperator: false, inLiff: false, inHub: false }), true);
  assert.equal(QuoteEditorEntry.shouldBlockLineLogin({ hasOperator: true }), false);
  assert.equal(QuoteEditorEntry.shouldBlockLineLogin({ inLiff: true }), false);
  assert.equal(QuoteEditorEntry.shouldBlockLineLogin({ inHub: true }), false);
  assert.equal(QuoteEditorEntry.hasOperatorUserId(null), false);
  assert.equal(QuoteEditorEntry.hasOperatorUserId({ userId: '  ' }), false);
  assert.equal(QuoteEditorEntry.hasOperatorUserId({ userId: 'Uabc' }), true);
  const href = QuoteEditorEntry.financePageHref('999');
  assert.equal(href, '../accounting/designer-customer-finance.html?project_no=999');
  assert.doesNotMatch(href, /uid=|name=|permission=|hub_liff/);
  assert.equal(QuoteEditorEntry.financePageHref(''), '../accounting/designer-customer-finance.html');
  assert.equal(
    QuoteEditorEntry.financePageHref('A B'),
    '../accounting/designer-customer-finance.html?project_no=' + encodeURIComponent('A B')
  );
});

function fakeEntryWindow(overrides) {
  const nodes = {};
  const parent = {
    insertBefore(node) {
      if (node && node.id) nodes[node.id] = node;
    }
  };
  nodes.statusLine = { textContent: '', className: '', parentNode: parent, nextSibling: null };
  nodes.headerSub = { textContent: '' };
  const win = {
    AccountingApi: {
      initSession: async function () {
        throw new Error('liff.login should not run');
      }
    },
    OperatorContext: { read: () => null },
    navigator: { userAgent: 'Mozilla/5.0' },
    liff: { isInClient: () => false },
    location: { search: '?project_no=999' },
    document: {
      getElementById(id) { return nodes[id] || null; },
      createElement() {
        const el = {
          id: '',
          className: '',
          href: '',
          textContent: '',
          style: {},
          children: [],
          appendChild(child) { this.children.push(child); }
        };
        return el;
      },
      querySelectorAll() {
        if (!this._cards) this._cards = [{ hidden: false, style: {} }, { hidden: false, style: {} }];
        return this._cards;
      }
    }
  };
  win.parent = win;
  win.top = win;
  return Object.assign(win, overrides || {});
}

test('direct open does not call shared login and shows the finance link', async () => {
  const win = fakeEntryWindow();
  assert.equal(QuoteEditorEntry.installQuoteEditorEntryGuard(win), true);
  const session = await win.AccountingApi.initSession({ minPermission: 2 });
  assert.equal(session, null);
  assert.equal(win.document.getElementById('statusLine').textContent, QuoteEditorEntry.OPEN_FROM_FINANCE_MSG);
  assert.match(win.document.getElementById('headerSub').textContent, /案號 999/);
  const linkHost = win.document.getElementById('backFinanceLink');
  assert.ok(linkHost);
  assert.equal(linkHost.children[0].textContent, '回設計師客戶財務');
  assert.equal(linkHost.children[0].href, '../accounting/designer-customer-finance.html?project_no=999');
  const hiddenCards = win.document.querySelectorAll('.wrap > .card');
  assert.equal(hiddenCards[0].style.display, 'none');
  assert.equal(hiddenCards[1].style.display, 'none');
  assert.equal(QuoteEditorEntry.installQuoteEditorEntryGuard(win), false);
});

test('existing operator still reaches shared login', async () => {
  let seen = null;
  const win = fakeEntryWindow({
    OperatorContext: { read: () => ({ userId: 'Ustaff', source: 'hub_iframe' }) },
    AccountingApi: {
      initSession: async function (opts) {
        seen = opts;
        return { auth: { user_id: 'Ustaff', permission: 5 } };
      }
    }
  });
  QuoteEditorEntry.installQuoteEditorEntryGuard(win);
  const session = await win.AccountingApi.initSession({ minPermission: 2 });
  assert.equal(seen.minPermission, 2);
  assert.equal(session.auth.user_id, 'Ustaff');
  assert.equal(win.document.getElementById('backFinanceLink'), null);
});

test('line app or hub frame still reaches shared login without a stored operator', async () => {
  let calls = 0;
  const win = fakeEntryWindow({
    navigator: { userAgent: 'Mozilla/5.0 Line/12.0' },
    AccountingApi: {
      initSession: async function () {
        calls += 1;
        return { auth: { user_id: 'Uline' } };
      }
    }
  });
  QuoteEditorEntry.installQuoteEditorEntryGuard(win);
  const session = await win.AccountingApi.initSession({});
  assert.equal(calls, 1);
  assert.equal(session.auth.user_id, 'Uline');

  let hubCalls = 0;
  const hub = fakeEntryWindow({
    AccountingApi: {
      initSession: async function () {
        hubCalls += 1;
        return { fromHub: true };
      }
    }
  });
  hub.parent = {};
  QuoteEditorEntry.installQuoteEditorEntryGuard(hub);
  const hubSession = await hub.AccountingApi.initSession({});
  assert.equal(hubCalls, 1);
  assert.equal(hubSession.fromHub, true);
});

test('Hub quote card visible by permission only (no project_no required)', () => {
  assert.equal(HubProjectPicker.staffCardVisible(2), true);
  assert.equal(HubProjectPicker.staffCardVisible(5), true);
  assert.equal(HubProjectPicker.staffCardVisible(1), false);
  assert.equal(HubProjectPicker.staffCardVisible(0), false);
  assert.equal(HubProjectPicker.staffCardVisible(null), false);
  // 有案號／沒案號都不影響「能不能看到按鈕」
  assert.equal(HubProjectPicker.quoteEntryHash('715').startsWith('#/quote-editor'), true);
  assert.equal(HubProjectPicker.quoteEntryHash(''), '#/quote-list');
  assert.equal(HubProjectPicker.quoteEntryHash('  '), '#/quote-list');
  assert.equal(HubProjectPicker.quoteEntryHash('abc'), '#/quote-list');
});

test('Hub quote entry with project_no opens editor; without opens quote-list', () => {
  assert.equal(
    HubProjectPicker.quoteEntryHash('715'),
    '#/quote-editor?project_no=715'
  );
  assert.equal(HubProjectPicker.quoteEntryHash(''), '#/quote-list');
  assert.equal(
    HubProjectPicker.esignEntryHash('715'),
    '#/esign-contract?project_no=715&tab=esignc'
  );
  assert.equal(HubProjectPicker.esignEntryHash(''), '#/quote-list?purpose=esign');
});

test('Dashboard wires 線上報價單 card for permission ≥2 without requiring project id', () => {
  assert.match(dashJs, /quoteEditorCardVisible/);
  assert.match(dashJs, />線上報價單</);
  assert.match(dashJs, /HubProjectPicker|staffCardVisible|permission.*>=?\s*2|p < 2/);
  // 可見條件不再要求案號框有數字
  const visStart = dashJs.indexOf('const quoteEditorCardVisible');
  assert.ok(visStart > 0);
  const visBlock = dashJs.slice(visStart, visStart + 280);
  assert.doesNotMatch(visBlock, /projectIdInput\.value/);
  assert.match(visBlock, /p < 2|permission.*< 2|staffCardVisible/);
  assert.match(dashJs, /#\/quote-list/);
  assert.match(dashJs, /#\/quote-editor\?project_no=/);
});

test('Dashboard 線上合約 always visible for permission ≥2 and falls back to quote-list', () => {
  const visStart = dashJs.indexOf('const esignContractCardVisible');
  assert.ok(visStart > 0);
  const visBlock = dashJs.slice(visStart, visStart + 280);
  assert.doesNotMatch(visBlock, /projectIdInput\.value/);
  assert.match(dashJs, /purpose=esign|#\/quote-list\?purpose=esign/);
});

test('app.js registers quote-list route', () => {
  assert.match(appJs, /'#\/quote-list':\s*\{/);
  assert.match(appJs, /quote-list\.html/);
});

test('quote-list page merges hub projects with status and supports search', () => {
  const listHtmlPath = join(root, 'modules/projects/quote-list.html');
  assert.equal(existsSync(listHtmlPath), true, 'quote-list.html missing');
  const listHtml = readFileSync(listHtmlPath, 'utf8');
  assert.match(listHtml, /hub-project-picker\.js/);
  assert.match(listHtml, /quoteEditorListProjects|quote_editor_list_projects/);
  assert.match(listHtml, /getHubProjectsData|get_hub_projects_data/);
  assert.match(listHtml, /HubRefCache|AccountingContext|spaAllProjects/);
  assert.match(listHtml, /載入中/);
  assert.match(listHtml, /statusUnavailable|狀態未知/);
  assert.match(listHtml, /purpose\s*===\s*['"]esign['"]|purpose !== 'esign'/);
  const merged = HubProjectPicker.mergeProjectsWithQuoteStatus(
    [{ 案號: '710', 案場名稱: '甲案' }, { id: '715', name: '乙案' }, { 案號: '710', 案場名稱: '重複' }],
    [
      { project_no: '710', status: 'sent', status_label: '已核准（客人可見）', updated_at: '2026-12-01', version: 2 },
    ]
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].project_no, '710');
  assert.equal(merged[0].status_label, '已核准（客人可見）');
  assert.equal(merged[1].project_no, '715');
  assert.equal(merged[1].status_label, '尚未建立');
  const unknown = HubProjectPicker.mergeProjectsWithQuoteStatus(
    [{ id: '999', name: '測案' }],
    [],
    { statusUnavailable: true }
  );
  assert.equal(unknown.length, 1);
  assert.equal(unknown[0].status_label, '狀態未知');
  const pending = HubProjectPicker.mergeProjectsWithQuoteStatus(
    [{ id: '999', name: '測案' }],
    [],
    { missingStatusLabel: '讀取中…' }
  );
  assert.equal(pending[0].status_label, '讀取中…');
  const filtered = HubProjectPicker.filterProjects(merged, '乙');
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].project_no, '715');
  assert.equal(HubProjectPicker.statusLabel('draft'), '草稿');
  assert.equal(HubProjectPicker.statusLabel('pending_approval'), '待核准');
  assert.equal(HubProjectPicker.statusLabel('sent'), '已核准（客人可見）');
  assert.equal(HubProjectPicker.statusLabel('confirmed'), '客人已確認');
  assert.equal(HubProjectPicker.statusLabel(''), '尚未建立');
});

test('accounting_api exposes quoteEditorListProjects with timeout and getHubProjectsData', () => {
  assert.match(accountingApi, /quoteEditorListProjects/);
  assert.match(accountingApi, /quote_editor_list_projects/);
  assert.match(accountingApi, /QUOTE_LIST_STATUS_TIMEOUT_MS/);
  assert.match(accountingApi, /getHubProjectsData/);
  assert.match(accountingApi, /get_hub_projects_data/);
  assert.match(accountingApi, /HUB_PROJECTS_TIMEOUT_MS/);
});

test('GB-48 quote list status chips: group, filter and count without changing search', () => {
  const rows = HubProjectPicker.mergeProjectsWithQuoteStatus(
    [{ id: '701', name: '甲' }, { id: '702', name: '乙' }, { id: '703', name: '丙' }, { id: '704', name: '丁' }],
    [
      { project_no: '701', status: 'draft' },
      { project_no: '702', status: 'sent' },
      { project_no: '703', status: 'confirmed' }
    ]
  );
  const counts = HubProjectPicker.countByStatusGroup(rows);
  assert.deepEqual(counts, { all: 4, has: 3, draft: 1, pending_approval: 0, sent: 1, confirmed: 1, none: 1 });
  assert.deepEqual(HubProjectPicker.filterByStatusGroup(rows, 'has').map((r) => r.project_no), ['701', '702', '703']);
  assert.deepEqual(HubProjectPicker.filterByStatusGroup(rows, 'none').map((r) => r.project_no), ['704']);
  assert.equal(HubProjectPicker.filterByStatusGroup(rows, 'all').length, 4);
  assert.equal(HubProjectPicker.filterByStatusGroup(rows, 'bogus').length, 4);
  const both = HubProjectPicker.filterProjects(HubProjectPicker.filterByStatusGroup(rows, 'sent'), '乙');
  assert.equal(both.length, 1);
  assert.match(readFileSync(join(root, 'modules/projects/quote-list.html'), 'utf8'), /id="statusChips"/);
});
