import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CQ_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.resolve(CQ_DIR, '..');

function loadEngine() {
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

describe('GB-89 curtain quote engine (liff)', () => {
  const { CFG, CALC, P } = loadEngine();

  it('fabric_drape 210×229 uses sell factor 0.50', () => {
    const win = CFG.createWindow({
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 210,
      openingHeightCm: 229,
      fabricPricePerCai: 860,
    });
    const r = CALC.computeWindow(win);
    assert.equal(r.lineTotal, 5705);
  });

  it('install fee 416cm fabric = 1250', () => {
    const fee = CFG.computeClientInstallFee(416, CFG.getTypeById('fabric_drape'), {});
    assert.equal(fee, 1250);
  });

  it('roller 115×115 matches Excel total 3580', () => {
    const win = CFG.createWindow({
      curtainTypeId: 'fabric_roller',
      openingWidthCm: 115,
      openingHeightCm: 115,
    });
    assert.equal(CALC.computeWindow(win).lineTotal, 3580);
  });

  it('wave track 80/shaku and sewing 350/panel', () => {
    const win = CFG.createWindow({ curtainTypeId: 'fabric_wave', openingWidthCm: 300, openingHeightCm: 250 });
    const r = CALC.computeWindow(win);
    const track = r.lineItems.find((i) => i.key === 'track');
    const sewing = r.lineItems.find((i) => i.key === 'sewing');
    assert.equal(track.unitPrice, 80);
    assert.equal(sewing.unitPrice, 350);
  });

  it('double layer drape prices布+紗 separately', () => {
    const single = CALC.computeWindow(
      CFG.createWindow({ curtainTypeId: 'fabric_drape', openingWidthCm: 200, openingHeightCm: 220 }),
    );
    const dbl = CALC.computeWindow(
      CFG.createWindow({
        curtainTypeId: 'fabric_drape',
        openingWidthCm: 200,
        openingHeightCm: 220,
        layerCount: 'double',
      }),
    );
    assert.ok(dbl.doubleLayer);
    assert.ok(dbl.lineTotal > single.lineTotal);
    assert.equal(dbl.lineItems.filter((i) => i.key === 'fabric').length, 2);
  });

  it('public bundle must not contain procurement cost factor', () => {
    const forbidden = ['INTERNAL_FABRIC_PROCUREMENT', 'estimateProcurementCost', 'procurementFactor', '0.30'];
    const files = fs
      .readdirSync(CQ_DIR)
      .filter((f) => f.endsWith('.js'))
      .map((f) => path.join(CQ_DIR, f));
    files.push(path.join(PUBLIC_DIR, 'CurtainQuote.html'));
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      for (const token of forbidden) {
        assert.ok(!text.includes(token), `${path.basename(file)} leaked ${token}`);
      }
    }
  });

  it('lists pending confirmation params', () => {
    const pending = P.listPendingConfirmation();
    assert.ok(pending.some((p) => p.key === 'trackPricePerShakuProposal'));
  });
});