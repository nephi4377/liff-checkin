import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CQ_DIR = path.resolve(__dirname, '..');

/** 執行後輸出（估價單／API）禁止出現的字串 */
export const FORBIDDEN_RUNTIME_LEAK = [
  'INTERNAL_FABRIC_PROCUREMENT',
  'estimateProcurementCost',
  'procurementFactor',
  'procurement',
  '毛利',
  '採購成本',
  '0.30',
];

export function loadPublicEngine() {
  const sandbox = { globalThis: {} };
  vm.createContext(sandbox);
  for (const f of [
    'cq-pricing-params.js',
    'cq-config-state.js',
    'cq-layout.js',
    'cq-dim-calc.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(CQ_DIR, f), 'utf8'), sandbox);
  }
  return {
    CFG: sandbox.globalThis.CQ_CONFIG,
    CALC: sandbox.globalThis.CQ_CALC,
    P: sandbox.globalThis.CQ_PRICING_PARAMS,
    LAYOUT: sandbox.globalThis.CQ_LAYOUT,
  };
}

export function assertNoCostLeakInRuntimePayload(label, payload) {
  const blob = JSON.stringify(payload);
  for (const token of FORBIDDEN_RUNTIME_LEAK) {
    assert.ok(!blob.includes(token), `${label} runtime leak: ${token}`);
  }
}

export function windowResult(engine, partial) {
  const win = engine.CFG.createWindow(partial);
  return engine.CALC.computeWindow(win);
}

export function quoteResult(engine, windowsPartial) {
  const state = engine.CFG.createDefaultState();
  state.windows = windowsPartial.map((p) => engine.CFG.createWindow(p));
  return engine.CALC.computeQuote(state);
}

/** #790 窗簾估價五組 — 缺件時維持 null，測試會 skip */
export const CASE_790_CURTAIN_QUOTE_ROWS = null;
export const CASE_790_MISSING_REASON =
  '案號 #790 窗簾估價五組寬高明細未在工作區／知識庫找到，不可捏造預期金額';