import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CASE_790_CURTAIN_QUOTE_ROWS,
  CASE_790_MISSING_REASON,
  assertNoCostLeakInRuntimePayload,
  loadPublicEngine,
  quoteResult,
  windowResult,
} from './gb89-acceptance-harness.mjs';

describe('GB-89 窗簾估價驗收（公開頁引擎）', () => {
  const engine = loadPublicEngine();
  const { CFG, CALC, LAYOUT, P } = engine;

  it('普通 150cm 直向接幅（幅寬 150）', () => {
    const r = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 150,
      openingHeightCm: 220,
      fabricLayoutMode: 'vertical',
    });
    assert.equal(r.layoutCompare.chosen.mode, 'vertical');
    assert.equal(r.computedPanels, 3);
    assert.match(r.lineItems[0].detail, /vertical/);
  });

  it('整除邊界 150／225／300cm 幅數', () => {
    assert.equal(
      CALC.computeFabricPanelMa(
        CFG.createWindow({ curtainTypeId: 'fabric_drape', openingWidthCm: 150, openingHeightCm: 200 }),
        CFG.getTypeById('fabric_drape'),
        150,
        200,
      ).panels,
      3,
    );
    assert.equal(
      CALC.computeFabricPanelMa(
        CFG.createWindow({ curtainTypeId: 'fabric_drape', openingWidthCm: 225, openingHeightCm: 200 }),
        CFG.getTypeById('fabric_drape'),
        225,
        200,
      ).panels,
      4,
    );
    assert.equal(
      CALC.computeFabricPanelMa(
        CFG.createWindow({ curtainTypeId: 'fabric_drape', openingWidthCm: 300, openingHeightCm: 200 }),
        CFG.getTypeById('fabric_drape'),
        300,
        200,
      ).panels,
      5,
    );
  });

  it('無接縫橫向 276cm 與 300cm 布寬條件', () => {
    const type = CFG.getTypeById('fabric_sheer');
    assert.equal(LAYOUT.canUseHorizontalSheer(type.id, 120, 220, 276), true);
    assert.equal(LAYOUT.canUseHorizontalSheer(type.id, 120, 220, 300), true);
    const h276 = windowResult(engine, {
      curtainTypeId: 'fabric_sheer',
      openingWidthCm: 120,
      openingHeightCm: 220,
      fabricLayoutMode: 'horizontal',
    });
    assert.equal(h276.layoutCompare.chosen.mode, 'horizontal');
    const h300 = windowResult(engine, {
      curtainTypeId: 'fabric_sheer',
      openingWidthCm: 130,
      openingHeightCm: 220,
      fabricLayoutMode: 'horizontal',
    });
    assert.equal(h300.layoutCompare.chosen.mode, 'horizontal');
  });

  it('高度超過橫向幅寬時退回直向', () => {
    const type = CFG.getTypeById('fabric_sheer');
    const roll = P.getParam('fabricRollWidthCmHorizontalMax');
    const h = roll - P.getParam('panelTopAllowanceCm') - P.getParam('panelBottomAllowanceCm') + 5;
    assert.equal(LAYOUT.canUseHorizontalSheer(type.id, 120, h, roll), false);
    const r = windowResult(engine, {
      curtainTypeId: 'fabric_sheer',
      openingWidthCm: 120,
      openingHeightCm: h,
      fabricLayoutMode: 'auto',
    });
    assert.equal(r.layoutCompare.chosen.mode, 'vertical');
  });

  it('各品類可計價', () => {
    const cases = [
      ['fabric_wave', 240, 260],
      ['blind_venetian', 110, 140],
      ['blind_cellular', 90, 120],
      ['blind_dimming', 150, 200],
      ['fabric_roman', 100, 150],
      ['fabric_sheer_light', 160, 200],
    ];
    for (const [id, w, h] of cases) {
      const r = windowResult(engine, { curtainTypeId: id, openingWidthCm: w, openingHeightCm: h });
      assert.ok(r.valid && r.lineTotal > 0, id);
    }
  });

  it('長窗安裝 416cm 布簾 = 1250', () => {
    assert.equal(
      CFG.computeClientInstallFee(416, CFG.getTypeById('fabric_drape'), {}),
      1250,
    );
    const r = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 416,
      openingHeightCm: 229,
    });
    const install = r.lineItems.find((i) => i.key === 'install');
    assert.equal(install.subtotal, 1250);
  });

  it('彎軌加價明細', () => {
    const straight = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 210,
      openingHeightCm: 229,
      trackType: 'straight',
    });
    const curved = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 210,
      openingHeightCm: 229,
      trackType: 'curved',
    });
    assert.ok(curved.lineItems.some((i) => i.key === 'curved_install'));
    assert.equal(curved.lineTotal, straight.lineTotal + 450);
  });

  it('雙層布＋紗分層計價', () => {
    const single = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 200,
      openingHeightCm: 220,
    });
    const dbl = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 200,
      openingHeightCm: 220,
      layerCount: 'double',
    });
    assert.ok(dbl.doubleLayer);
    assert.ok(dbl.lineTotal > single.lineTotal);
    assert.equal(dbl.lineItems.filter((i) => i.key === 'fabric').length, 2);
  });

  it('執行估價後輸出不含成本／毛利欄位', () => {
    const quote = quoteResult(engine, [
      { curtainTypeId: 'fabric_drape', openingWidthCm: 210, openingHeightCm: 229, trackType: 'curved', layerCount: 'double' },
      { curtainTypeId: 'fabric_wave', openingWidthCm: 300, openingHeightCm: 250 },
      { curtainTypeId: 'blind_venetian', openingWidthCm: 110, openingHeightCm: 140 },
      { curtainTypeId: 'fabric_sheer_light', openingWidthCm: 160, openingHeightCm: 200 },
    ]);
    assertNoCostLeakInRuntimePayload('computeQuote', quote);
    for (const w of quote.windows) {
      assertNoCostLeakInRuntimePayload(`window ${w.roomLabel}`, w);
    }
  });

  it('待確認參數清單存在', () => {
    assert.ok(P.listPendingConfirmation().some((p) => p.key === 'trackPricePerShakuProposal'));
  });

  const case790 = CASE_790_CURTAIN_QUOTE_ROWS;
  if (case790 == null || case790.length < 1) {
    it.skip(`#790 五組尺寸回歸 — 缺件：${CASE_790_MISSING_REASON}`, () => {});
  } else {
    for (const [i, row] of case790.entries()) {
      it(`#790 回歸組 ${i + 1}`, () => {
        const r = windowResult(engine, row);
        assert.equal(r.lineTotal, row.expectedTotal);
      });
    }
  }
});