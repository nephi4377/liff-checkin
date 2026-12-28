/**
 * GB-95 Top3：列印 HTML（form_layout simple）
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const engineUrl = pathToFileURL(join(root, 'modules/projects/js/esign-form-engine.js')).href;
const { buildPrintHtml } = await import(engineUrl);

const tinySig = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function loadTpl(name) {
  return JSON.parse(
    readFileSync(join(root, 'modules/projects/data/esign-forms', name), 'utf8')
  );
}

const formHtmlPath = join(root, 'modules/projects/esign-form.html');

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function assertAcceptanceNoticesInHtml(html, tpl) {
  assert.ok(Array.isArray(tpl.acceptance_notices) && tpl.acceptance_notices.length === 4);
  for (const line of tpl.acceptance_notices) {
    assert.match(html, new RegExp(escapeRegExp(line)), '列印應含驗收說明：' + line);
  }
}

test('next3 templates use form_layout simple', () => {
  for (const f of [
    'change-order-2026-1229.json',
    'acceptance-checklist-2026-1229.json',
    'quote-confirmation-v32-2026-1229.json',
  ]) {
    const t = loadTpl(f);
    assert.equal(t.form_layout, 'simple', f);
  }
});

test('buildPrintHtml simple: change-order shows title, lines, total, signature, signed time', () => {
  const tpl = loadTpl('change-order-2026-1229.json');
  const answers = {
    party_a_name: '王測試',
    form_date: '115/12/29',
    project_no: '752',
    project_address: '台南市東區測試路1號',
    change_lines: [
      {
        item_name: '追加泥作',
        unit: '式',
        qty: '1',
        unit_price: '3000',
        subtotal: '3000',
        note: '',
      },
    ],
    change_total_amount: '3000',
    roc_year: '115',
    roc_month: '12',
    roc_day: '29',
  };
  const html = buildPrintHtml(tpl, answers, tinySig, '2026-12-29T10:00:00+08:00');
  assert.match(html, /工程異動單/);
  assert.match(html, /752/);
  assert.match(html, /追加泥作/);
  assert.match(html, /3000/);
  assert.match(html, /業主確認簽署/);
  assert.match(html, /簽署時間（台北）/);
  assert.doesNotMatch(html, /立委任書人/);
  assert.doesNotMatch(html, /負責人/);
});

test('buildPrintHtml simple: quote-confirmation-v32 tax fields and closing title', () => {
  const tpl = loadTpl('quote-confirmation-v32-2026-1229.json');
  const answers = {
    project_no: '7777',
    project_name: '測試案',
    party_a_name: '林訂購',
    party_a_phone: '0912345678',
    party_a_address: '台南市',
    quote_lines: [{ item_name: '木作', amount: '76000' }],
    subtotal_ex_tax: '76000',
    tax_amount: '3800',
    quote_total_amount: '79800',
    roc_year: '115',
    roc_month: '12',
    roc_day: '29',
  };
  const html = buildPrintHtml(tpl, answers, tinySig, '2026-12-29T11:00:00+08:00');
  assert.match(html, /報價確認書/);
  assert.match(html, /79800/);
  assert.match(html, /訂購人確認/);
  assert.doesNotMatch(html, /立委任書人/);
  assert.doesNotMatch(html, /乙方/);
});

test('buildPrintHtml simple: acceptance-checklist title, notices, no_defect', () => {
  const tpl = loadTpl('acceptance-checklist-2026-1229.json');
  assert.equal(tpl.title, '添心設計會驗後缺失待改善清單');
  assert.ok(Array.isArray(tpl.acceptance_notices) && tpl.acceptance_notices.length === 4);
  const answers = {
    checklist_date: '115/12/29',
    project_no: '6601',
    party_a_name: '陳屋主',
    party_a_phone: '0911222333',
    party_a_address: '台南市',
    inspector_name: '李檢驗',
    no_defect: true,
    defect_lines: [],
    roc_year: '115',
    roc_month: '12',
    roc_day: '29',
  };
  const html = buildPrintHtml(tpl, answers, tinySig, '2026-12-29T12:00:00+08:00');
  assert.match(html, /添心設計會驗後缺失待改善清單/);
  assertAcceptanceNoticesInHtml(html, tpl);
  assert.match(html, /本次會驗無缺失/);
  assert.match(html, /6601/);
});

test('buildPrintHtml simple: avoid-break on notices, repeater rows, signature block', () => {
  const tpl = loadTpl('change-order-2026-1229.json');
  const answers = {
    party_a_name: '王測試',
    form_date: '115/12/29',
    project_no: '752',
    project_address: '台南市東區測試路1號',
    change_lines: [
      {
        item_name: '追加泥作',
        unit: '式',
        qty: '1',
        unit_price: '3000',
        subtotal: '3000',
        note: '',
      },
    ],
    change_total_amount: '3000',
    roc_year: '115',
    roc_month: '12',
    roc_day: '29',
  };
  const html = buildPrintHtml(tpl, answers, tinySig, '2026-12-29T10:00:00+08:00');
  assert.match(html, /<div class="avoid-break sig-print">[\s\S]*簽署時間（台北）[\s\S]*<\/div>/);
  assert.match(html, /<tr class="avoid-break">/);
  assert.ok((html.match(/class="avoid-break"/g) || []).length >= 2, '列印區塊應標 avoid-break');
});

test('esign-form.html print CSS keeps avoid-break blocks intact', () => {
  const html = readFileSync(formHtmlPath, 'utf8');
  assert.match(html, /touch-action:\s*none/);
  assert.match(
    html,
    /#printArea[\s\S]*\.avoid-break[\s\S]*break-inside:\s*avoid/
  );
  assert.match(html, /#printArea[\s\S]*\.sig-print[\s\S]*break-inside:\s*avoid/);
});