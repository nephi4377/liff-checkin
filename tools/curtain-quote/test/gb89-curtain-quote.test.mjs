import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  CASE_790_CURTAIN_QUOTE_ROWS,
  CASE_790_MISSING_REASON,
  CQ_DIR,
  FORBIDDEN_RUNTIME_LEAK,
  assertNoCostLeakInRuntimePayload,
  assertPublicPricingParamsClean,
  loadPublicEngine,
  quoteResult,
  windowResult,
} from './gb89-acceptance-harness.mjs';

describe('GB-89 窗簾估價驗收（公開頁引擎）', () => {
  const engine = loadPublicEngine();
  const { CFG, CALC, LAYOUT, P } = engine;

  it('公開參數檔無成本／毛利欄位', () => {
    assertPublicPricingParamsClean(P);
    const src = fs.readFileSync(path.join(CQ_DIR, 'cq-pricing-params.js'), 'utf8');
    for (const token of [
      'dimmingCost',
      '調光成本',
      '0.40-0.45',
      '0.30',
      'procurement',
      '毛利',
      '採購成本',
    ]) {
      assert.ok(!src.includes(token), `cq-pricing-params.js 含 ${token}`);
    }
  });

  it('普通 150cm 直向接幅', () => {
    const r = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 150,
      openingHeightCm: 220,
      fabricLayoutMode: 'vertical',
    });
    assert.equal(r.layoutCompare.chosen.mode, 'vertical');
    assert.equal(r.computedPanels, 3);
  });

  it('整除邊界 150／225／300cm 幅數', () => {
    for (const [w, panels] of [
      [150, 3],
      [225, 4],
      [300, 5],
    ]) {
      const fp = CALC.computeFabricPanelMa(
        CFG.createWindow({ curtainTypeId: 'fabric_drape', openingWidthCm: w, openingHeightCm: 200 }),
        CFG.getTypeById('fabric_drape'),
        w,
        200,
      );
      assert.equal(fp.panels, panels, 'width ' + w);
    }
  });

  it('無接縫橫向 276／300：僅高＋縫份放得下且明選橫向', () => {
    assert.equal(LAYOUT.canUseHorizontalSheer('fabric_sheer', 400, 220, 276), true);
    assert.equal(LAYOUT.canUseHorizontalSheer('fabric_sheer', 400, 220, 300), true);
    const wide = windowResult(engine, {
      curtainTypeId: 'fabric_sheer',
      openingWidthCm: 400,
      openingHeightCm: 220,
      fabricLayoutMode: 'horizontal',
    });
    assert.equal(wide.layoutCompare.chosen.mode, 'horizontal');
    assert.ok(wide.lineTotal > 0);
  });

  it('普通紗自動維持直向', () => {
    const r = windowResult(engine, {
      curtainTypeId: 'fabric_sheer',
      openingWidthCm: 120,
      openingHeightCm: 220,
      fabricLayoutMode: 'auto',
    });
    assert.equal(r.layoutCompare.chosen.mode, 'vertical');
  });

  it('窗高超過橫向布寬時橫向不合格', () => {
    const roll = P.getParam('fabricRollWidthCmHorizontalMax');
    const h = roll - P.getParam('panelTopAllowanceCm') - P.getParam('panelBottomAllowanceCm') + 5;
    assert.equal(LAYOUT.canUseHorizontalSheer('fabric_sheer', 400, h, roll), false);
  });

  it('蛇形軌 80／尺、車工 350／幅', () => {
    const r = windowResult(engine, { curtainTypeId: 'fabric_wave', openingWidthCm: 240, openingHeightCm: 260 });
    const track = r.lineItems.find((i) => i.key === 'track');
    const sewing = r.lineItems.find((i) => i.key === 'sewing');
    assert.equal(track.unitPrice, 80);
    assert.equal(track.qty, Math.ceil(240 / 30));
    assert.equal(sewing.unitPrice, 350);
    assert.ok(sewing.qty >= 1);
  });

  it('穿透簾以才計價', () => {
    const r = windowResult(engine, { curtainTypeId: 'fabric_sheer_light', openingWidthCm: 160, openingHeightCm: 200 });
    const fabric = r.lineItems.find((i) => i.key === 'fabric');
    assert.equal(fabric.unit, '才');
    assert.match(fabric.detail, /900/);
  });

  it('羅馬簾基本才預設 20', () => {
    const r = windowResult(engine, { curtainTypeId: 'fabric_roman', openingWidthCm: 80, openingHeightCm: 90 });
    assert.equal(CALC.computeCaiOnlyQuantity(80, 90, CFG.getTypeById('fabric_roman')), 20);
    assert.equal(r.lineItems[0].qty, 20);
  });

  it('長窗安裝 416cm = 1250', () => {
    const install = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 416,
      openingHeightCm: 229,
    }).lineItems.find((i) => i.key === 'install');
    assert.equal(install.subtotal, 1250);
  });

  it('彎軌加價 450', () => {
    const curved = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 210,
      openingHeightCm: 229,
      trackType: 'curved',
    });
    assert.ok(curved.lineItems.some((i) => i.key === 'curved_install' && i.subtotal === 450));
  });

  it('雙層自訂紗價影響合計', () => {
    const low = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 200,
      openingHeightCm: 220,
      layerCount: 'double',
      sheerFabricPricePerMa: 500,
    });
    const high = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 200,
      openingHeightCm: 220,
      layerCount: 'double',
      sheerFabricPricePerMa: 900,
    });
    assert.ok(high.lineTotal > low.lineTotal);
  });

  it('執行估價後輸出不含成本／毛利', () => {
    const quote = quoteResult(engine, [
      {
        curtainTypeId: 'fabric_drape',
        openingWidthCm: 210,
        openingHeightCm: 229,
        layerCount: 'double',
        sheerFabricPricePerMa: 720,
      },
    ]);
    assertNoCostLeakInRuntimePayload('computeQuote', quote);
  });

  const case790 = CASE_790_CURTAIN_QUOTE_ROWS;
  if (case790 == null || case790.length < 1) {
    it.skip(`#790 五組 — 缺件：${CASE_790_MISSING_REASON}`, () => {});
  }
});