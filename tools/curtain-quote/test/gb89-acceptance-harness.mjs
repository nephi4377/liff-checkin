import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CQ_DIR = path.resolve(__dirname, '..');

export const CURTAIN_QUOTE_CLIENT_SCRIPTS = [
  'cq-pricing-params.js',
  'cq-config-state.js',
  'cq-layout.js',
  'cq-dim-calc.js',
  'cq-persist.js',
  'cq-quote-render.js',
  'cq-run.js',
];

export const FORBIDDEN_RUNTIME_LEAK = [
  'INTERNAL_FABRIC_PROCUREMENT',
  'INTERNAL_PRICING_PARAMS',
  'estimateProcurementCost',
  'procurementFactor',
  'procurement',
  'dimmingCost',
  '調光成本',
  '毛利',
  '採購成本',
  '0.30',
  '0.40',
  '0.45',
  '成本',
];

export function assertPublicPricingParamsClean(P) {
  const blob = JSON.stringify(P.PRICING_PARAMS);
  for (const token of FORBIDDEN_RUNTIME_LEAK) {
    assert.ok(!blob.includes(token), `公開 PRICING_PARAMS 含禁止字串：${token}`);
  }
}

export function loadPublicEngine(cqDir = CQ_DIR) {
  const sandbox = { globalThis: {} };
  vm.createContext(sandbox);
  for (const f of [
    'cq-pricing-params.js',
    'cq-config-state.js',
    'cq-layout.js',
    'cq-dim-calc.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(cqDir, f), 'utf8'), sandbox);
  }
  const engine = {
    CFG: sandbox.globalThis.CQ_CONFIG,
    CALC: sandbox.globalThis.CQ_CALC,
    P: sandbox.globalThis.CQ_PRICING_PARAMS,
    LAYOUT: sandbox.globalThis.CQ_LAYOUT,
  };
  assertPublicPricingParamsClean(engine.P);
  return engine;
}

export function assertNoCostLeakInRuntimePayload(label, payload) {
  const blob = JSON.stringify(payload);
  for (const token of FORBIDDEN_RUNTIME_LEAK) {
    assert.ok(!blob.includes(token), `${label} runtime leak: ${token}`);
  }
}

const FORBIDDEN_CLIENT_SEMANTIC = [
  'INTERNAL_FABRIC_PROCUREMENT',
  'INTERNAL_PRICING_PARAMS',
  'estimateProcurementCost',
  'procurementFactor',
  'procurement',
  'dimmingCost',
  '調光成本',
  '毛利',
  '採購成本',
  '進價',
  '成本',
];

const PROCUREMENT_FACTOR_NUMBER_RE = /\b0\.(?:30|40|45)\b/;

/** 掃描 CurtainQuote.html 會載入的公開 JS（含 HTML 內嵌若未來新增） */
export function assertNoCostLeakInClientBundle(cqDir = CQ_DIR) {
  const pagePath = path.join(path.dirname(cqDir), 'CurtainQuote.html');
  if (fs.existsSync(pagePath)) {
    const html = fs.readFileSync(pagePath, 'utf8');
    for (const token of FORBIDDEN_CLIENT_SEMANTIC) {
      assert.ok(!html.includes(token), `CurtainQuote.html leak: ${token}`);
    }
  }
  for (const f of CURTAIN_QUOTE_CLIENT_SCRIPTS) {
    const fp = path.join(cqDir, f);
    assert.ok(fs.existsSync(fp), `missing client script ${f}`);
    const src = fs.readFileSync(fp, 'utf8');
    for (const token of FORBIDDEN_CLIENT_SEMANTIC) {
      assert.ok(!src.includes(token), `${f} client leak: ${token}`);
    }
    assert.ok(
      !PROCUREMENT_FACTOR_NUMBER_RE.test(src),
      `${f} client leak: procurement-like 0.30/0.40/0.45`,
    );
  }
}

export function windowResult(engine, partial, opts) {
  const win = engine.CFG.createWindow(partial);
  const baseline =
    opts?.pricingBaseline ??
    engine.P.PRICING_BASELINE_DEFAULT;
  win.pricingBaseline = baseline;
  return engine.CALC.computeWindow(win);
}

export function quoteResult(engine, windowsPartial, statePartial) {
  const state = Object.assign(engine.CFG.createDefaultState(), statePartial || {});
  state.windows = windowsPartial.map((p) => engine.CFG.createWindow(p));
  return engine.CALC.computeQuote(state);
}

/** 模擬 pre-GB89 草稿（state 無 installFeeMode 鍵） */
export function quoteResultLegacyDraft(engine, windowsPartial) {
  const state = {
    windows: windowsPartial.map((p) => engine.CFG.createWindow(p)),
  };
  return engine.CALC.computeQuote(state);
}

/** 與 curtain_quote API 相同之 pricing baseline 解析 */
export function resolveApiPricingBaseline(engine, extra = {}) {
  const raw = extra.pricing_baseline ?? extra.pricingBaseline;
  const hasExplicit =
    raw !== undefined && raw !== null && String(raw).trim() !== '';
  const isNewQuote =
    extra.new_customer_quote === true ||
    extra.new_quote === true ||
    extra.quote_context === 'new';
  return engine.CFG.resolveQuotePricingBaseline(hasExplicit ? raw : undefined, {
    isNewQuote,
  });
}

export function windowResultForApi(engine, partial, apiExtra = {}) {
  const win = engine.CFG.createWindow(partial);
  const baseRes = resolveApiPricingBaseline(engine, apiExtra);
  win.pricingBaseline = baseRes.baseline;
  return engine.CALC.computeWindow(win);
}

export {
  CASE_790_CURTAIN_QUOTE_ROWS,
  CASE_790_EXPECTED_GRAND_TOTAL,
  CASE_790_EXPECTED_GRAND_TOTAL_LEGACY,
  CASE_790_EXPECTED_GRAND_TOTAL_PROPOSAL,
  CASE_790_EXPECTED_GRAND_TOTAL_V2_PROPOSAL,
  case790RowToApiWindow,
} from './gb89-case-790.mjs';

export function assertCase790LineItemsMatch(a, b, label) {
  assert.equal(a.length, b.length, `${label} line item count`);
  for (let i = 0; i < a.length; i++) {
    assert.equal(a[i].key, b[i].key, `${label} item[${i}].key`);
    assert.equal(a[i].subtotal, b[i].subtotal, `${label} item[${i}].subtotal`);
  }
}