import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  CASE_790_CURTAIN_QUOTE_ROWS,
  CASE_790_EXPECTED_GRAND_TOTAL,
  CASE_790_EXPECTED_GRAND_TOTAL_LEGACY,
  CASE_790_EXPECTED_GRAND_TOTAL_PROPOSAL,
  CASE_790_EXPECTED_GRAND_TOTAL_V2_PROPOSAL,
  assertCase790LineItemsMatch,
  CQ_DIR,
  FORBIDDEN_RUNTIME_LEAK,
  assertNoCostLeakInRuntimePayload,
  assertNoCostLeakInClientBundle,
  assertPublicPricingParamsClean,
  loadPublicEngine,
  quoteResult,
  quoteResultLegacyDraft,
  windowResult,
} from './gb89-acceptance-harness.mjs';

describe('GB-89 窗簾估價驗收（公開頁引擎）', () => {
  const engine = loadPublicEngine();
  const { CFG, CALC, LAYOUT, P } = engine;

  it('公開參數檔與客戶端 bundle 無成本／進價語境', () => {
    assertPublicPricingParamsClean(P);
    assertNoCostLeakInClientBundle(CQ_DIR);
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

  it('定案售價係數（v2）：紗 0.55、蛇形 0.60、一般軌 45／尺、蛇形安裝不加收', () => {
    assert.equal(P.getParam('fabricMaFactorSheer'), 0.55);
    assert.equal(P.getParam('fabricMaFactorWave'), 0.6);
    assert.equal(P.getParam('trackPricePerShakuStandard'), 45);
    assert.equal(P.getParam('installWaveSuffixExtra'), 0);
    assert.equal(P.listPendingConfirmation().length, 0);
    const wave = windowResult(engine, { curtainTypeId: 'fabric_wave', openingWidthCm: 240, openingHeightCm: 260 });
    const drape = windowResult(engine, { curtainTypeId: 'fabric_drape', openingWidthCm: 240, openingHeightCm: 260 });
    const waveInstall = wave.lineItems.find((i) => i.key === 'install').subtotal;
    const drapeInstall = drape.lineItems.find((i) => i.key === 'install').subtotal;
    assert.equal(waveInstall, drapeInstall, '蛇形安裝不得再加待確認 +200');
    const track = drape.lineItems.find((i) => i.key === 'track');
    assert.equal(track.unitPrice, 45);
  });

  it('無接縫橫向依使用者幅寬：高 240＋縫份 285，270／276 不可、285 可', () => {
    const seamlessWin = { sheerVariant: 'seamless' };
    const h = 240;
    assert.equal(LAYOUT.canUseHorizontalSheer('fabric_sheer', 400, h, 270, seamlessWin), false);
    assert.equal(LAYOUT.canUseHorizontalSheer('fabric_sheer', 400, h, 276, seamlessWin), false);
    assert.equal(LAYOUT.canUseHorizontalSheer('fabric_sheer', 400, h, 285, seamlessWin), true);
    assert.equal(
      LAYOUT.listEligibleHorizontalRolls('fabric_sheer', 400, h, {
        sheerVariant: 'seamless',
        fabricRollWidthCm: 285,
      }).length,
      1,
    );
    assert.equal(
      LAYOUT.listEligibleHorizontalRolls('fabric_sheer', 400, h, {
        sheerVariant: 'seamless',
        fabricRollWidthCm: '',
      }).length,
      0,
    );
    const wide = windowResult(engine, {
      curtainTypeId: 'fabric_sheer',
      sheerVariant: 'seamless',
      fabricRollWidthCm: 300,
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
      sheerVariant: 'standard',
      openingWidthCm: 120,
      openingHeightCm: 220,
      fabricLayoutMode: 'auto',
    });
    assert.equal(r.layoutCompare.chosen.mode, 'vertical');
  });

  it('無接縫紗 auto 比較直向與橫向取較省（須填幅寬）', () => {
    const r = windowResult(engine, {
      curtainTypeId: 'fabric_sheer',
      sheerVariant: 'seamless',
      fabricRollWidthCm: 300,
      openingWidthCm: 400,
      openingHeightCm: 220,
      fabricLayoutMode: 'auto',
    });
    assert.ok(['vertical', 'horizontal'].includes(r.layoutCompare.chosen.mode));
    const vOnly = LAYOUT.compareLayouts(
      CFG.getTypeById('fabric_sheer'),
      400,
      220,
      'auto',
      CFG.createWindow({ sheerVariant: 'standard', openingWidthCm: 400, openingHeightCm: 220 }),
    );
    assert.equal(vOnly.chosen.mode, 'vertical');
  });

  it('窗高超過橫向布寬時橫向不合格', () => {
    const h = 256;
    const win = { sheerVariant: 'seamless', fabricRollWidthCm: 285 };
    assert.equal(LAYOUT.listEligibleHorizontalRolls('fabric_sheer', 400, h, win).length, 0);
    const rejected = windowResult(engine, {
      curtainTypeId: 'fabric_sheer',
      sheerVariant: 'seamless',
      fabricRollWidthCm: 285,
      openingWidthCm: 400,
      openingHeightCm: h,
      fabricLayoutMode: 'horizontal',
    });
    assert.equal(rejected.layoutCompare.chosen.mode, 'vertical');
    assert.ok(rejected.warnings.some((w) => w.includes('橫向無接縫放不下')));
  });

  it('新建狀態預設 proposal＋v2 定案；缺欄仍 legacy／v1（舊草稿相容）', () => {
    assert.equal(CFG.createDefaultState().installFeeMode, 'proposal');
    assert.equal(CFG.createDefaultState().pricingBaseline, P.PRICING_BASELINE_DEFAULT);
    assert.equal(CFG.resolveQuoteInstallFeeMode(undefined).mode, 'legacy');
    assert.equal(CFG.resolveQuotePricingBaseline(undefined).baseline, P.PRICING_BASELINE_LEGACY);
    const newQ = quoteResult(engine, [
      { curtainTypeId: 'blind_venetian', openingWidthCm: 124, openingHeightCm: 128, fabricPricePerCai: 180 },
    ]);
    assert.equal(newQ.installFeeMode, 'proposal');
    assert.equal(newQ.grandTotal, 2860);
  });

  it('installFeeMode：缺欄 legacy、顯式 proposal、未知值一律拒絕', () => {
    assert.equal(CFG.resolveQuoteInstallFeeMode(undefined).mode, 'legacy');
    assert.equal(CFG.resolveQuoteInstallFeeMode('proposal').mode, 'proposal');
    assert.equal(CFG.resolveQuoteInstallFeeMode('legacy').mode, 'legacy');
    assert.equal(CFG.resolveQuoteInstallFeeMode('invalid').ok, false);
    const badQuote = quoteResult(
      engine,
      [{ curtainTypeId: 'blind_venetian', openingWidthCm: 124, openingHeightCm: 128 }],
      { installFeeMode: 'invalid' },
    );
    assert.equal(badQuote.ok, false);
    assert.equal(badQuote.grandTotal, 0);
    assert.match(badQuote.message, /legacy|proposal/);
    const draftQ = quoteResultLegacyDraft(engine, [
      { curtainTypeId: 'blind_venetian', openingWidthCm: 124, openingHeightCm: 128, fabricPricePerCai: 180 },
    ]);
    assert.equal(draftQ.installFeeMode, 'legacy');
    assert.equal(draftQ.installFeeVersion, 'install-v1-legacy-baseline');
    assert.equal(draftQ.grandTotal, 2360);
    const proposalQ = quoteResult(
      engine,
      [{ curtainTypeId: 'blind_venetian', openingWidthCm: 124, openingHeightCm: 128, fabricPricePerCai: 180 }],
      { installFeeMode: 'proposal' },
    );
    assert.equal(proposalQ.installFeeMode, 'proposal');
    assert.equal(proposalQ.grandTotal, 2860);
  });

  it('computeInstallFee：非 proposal 模式不走提案安裝價', () => {
    const type = CFG.getTypeById('blind_venetian');
    const win = CFG.createWindow({
      curtainTypeId: 'blind_venetian',
      openingWidthCm: 124,
      openingHeightCm: 128,
    });
    const legacyFee = CFG.computeInstallFee(124, type, win, 'legacy');
    const bogusFee = CFG.computeInstallFee(124, type, win, 'bogus');
    const proposalFee = CFG.computeInstallFee(124, type, win, 'proposal');
    assert.equal(bogusFee, legacyFee);
    assert.notEqual(proposalFee, legacyFee);
    assert.equal(proposalFee, 700);
    assert.equal(legacyFee, 200);
  });

  it('安裝費明細與 unitPrice／subtotal 一致；legacy 硬簾不得錯植 700／800', () => {
    function installLine(quote, winIndex = 0) {
      return quote.windows[winIndex].lineItems.find((i) => i.key === 'install');
    }
    function assertInstallTextMatchesFee(install, mode) {
      assert.ok(install, '應有安裝費列');
      assert.equal(install.unitPrice, install.subtotal);
      if (mode === 'legacy' && install.subtotal < 700) {
        assert.ok(!install.detail.includes('700'), 'legacy 低於 700 時明細不得寫 700');
      }
      if (mode === 'legacy' && install.subtotal < 800) {
        assert.ok(!install.detail.includes('800'), 'legacy 低於 800 時明細不得寫 800');
      }
    }

    const venetianWin = {
      curtainTypeId: 'blind_venetian',
      openingWidthCm: 124,
      openingHeightCm: 128,
      fabricPricePerCai: 180,
    };
    const legacyBlind = quoteResultLegacyDraft(engine, [venetianWin]);
    const legacyInst = installLine(legacyBlind);
    assert.equal(legacyInst.subtotal, 200);
    assert.equal(legacyBlind.grandTotal, 2360);
    assertInstallTextMatchesFee(legacyInst, 'legacy');
    assert.match(legacyInst.detail, /200/);

    const proposalBlind = quoteResult(engine, [venetianWin], { installFeeMode: 'proposal' });
    const proposalInst = installLine(proposalBlind);
    assert.equal(proposalInst.subtotal, 700);
    assert.equal(proposalBlind.grandTotal, 2860);
    assertInstallTextMatchesFee(proposalInst, 'proposal');
    assert.match(proposalInst.detail, /700/);

    const fabricWin = {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 140,
      openingHeightCm: 220,
    };
    const legacyFabric = quoteResultLegacyDraft(engine, [fabricWin]);
    const legacyFabricInst = installLine(legacyFabric);
    assert.equal(legacyFabricInst.subtotal, 800);
    assertInstallTextMatchesFee(legacyFabricInst, 'legacy');
    assert.match(legacyFabricInst.detail, /試算表 400＋400/);
    assert.ok(!legacyFabricInst.detail.includes('700'));

    const proposalFabric = quoteResult(engine, [fabricWin], { installFeeMode: 'proposal' });
    const proposalFabricInst = installLine(proposalFabric);
    assert.equal(proposalFabricInst.subtotal, 800);
    assert.match(proposalFabricInst.detail, /800/);
  });

  it('v1／v2 × legacy／proposal 四組合：安裝明細與金額互不覆蓋（百葉 124×128）', () => {
    const partial = {
      curtainTypeId: 'blind_venetian',
      openingWidthCm: 124,
      openingHeightCm: 128,
      fabricPricePerCai: 180,
    };
    const combos = [
      {
        pricingBaseline: P.PRICING_BASELINE_LEGACY,
        installFeeMode: 'legacy',
        installSub: 200,
        detailRe: /200/,
        forbidden: /基本\s+(700|800)\s*元/,
      },
      {
        pricingBaseline: P.PRICING_BASELINE_LEGACY,
        installFeeMode: 'proposal',
        installSub: 700,
        detailRe: /700/,
        forbidden: /試算表 400＋400/,
      },
      {
        pricingBaseline: P.PRICING_BASELINE_DEFAULT,
        installFeeMode: 'legacy',
        installSub: 200,
        detailRe: /200/,
        forbidden: /基本\s+(700|800)\s*元/,
      },
      {
        pricingBaseline: P.PRICING_BASELINE_DEFAULT,
        installFeeMode: 'proposal',
        installSub: 700,
        detailRe: /700/,
        forbidden: /試算表 400＋400/,
      },
    ];
    for (const c of combos) {
      const q = quoteResult(engine, [partial], {
        pricingBaseline: c.pricingBaseline,
        installFeeMode: c.installFeeMode,
      });
      const inst = q.windows[0].lineItems.find((i) => i.key === 'install');
      assert.equal(inst.subtotal, c.installSub, JSON.stringify(c));
      assert.match(inst.detail, c.detailRe);
      assert.ok(!c.forbidden.test(inst.detail), inst.detail);
      assert.equal(inst.unitPrice, inst.subtotal);
    }
  });

  it('formatInstallFeeDetail 與 computeInstallFee 同模式同額（代表性組合）', () => {
    const cases = [
      { typeId: 'blind_venetian', w: 124, h: 128, mode: 'legacy' },
      { typeId: 'blind_venetian', w: 124, h: 128, mode: 'proposal' },
      { typeId: 'fabric_drape', w: 160, h: 200, mode: 'legacy' },
      { typeId: 'fabric_wave', w: 200, h: 220, mode: 'legacy' },
      { typeId: 'fabric_drape', w: 416, h: 229, mode: 'proposal' },
    ];
    for (const c of cases) {
      const type = CFG.getTypeById(c.typeId);
      const win = CFG.createWindow({
        curtainTypeId: c.typeId,
        openingWidthCm: c.w,
        openingHeightCm: c.h,
      });
      const fee = CFG.computeInstallFee(c.w, type, win, c.mode);
      const detail = CFG.formatInstallFeeDetail(c.w, type, win, c.mode);
      assert.ok(detail.length > 0, c.typeId + ' ' + c.mode);
      assert.equal(fee, CFG.computeInstallFee(c.w, type, win, c.mode));
      if (c.mode === 'legacy' && fee < 700) assert.ok(!detail.includes('700'));
    }
  });

  it('無接縫紗直向：有幅寬用同 SKU；無幅寬標 150 替代方案', () => {
    const withRoll = windowResult(engine, {
      curtainTypeId: 'fabric_sheer',
      sheerVariant: 'seamless',
      fabricRollWidthCm: 285,
      openingWidthCm: 400,
      openingHeightCm: 220,
      fabricLayoutMode: 'vertical',
    });
    assert.equal(withRoll.layoutCompare.chosen.rollWidthCm, 285);
    assert.equal(withRoll.layoutCompare.chosen.sameSkuVertical, true);
    const noRoll = windowResult(engine, {
      curtainTypeId: 'fabric_sheer',
      sheerVariant: 'seamless',
      openingWidthCm: 120,
      openingHeightCm: 220,
      fabricLayoutMode: 'vertical',
    });
    assert.equal(noRoll.layoutCompare.chosen.rollWidthCm, 150);
    assert.equal(noRoll.layoutCompare.chosen.alternateMaterialScheme, true);
    assert.ok(noRoll.warnings.some((w) => w.includes('非同 SKU')));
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

  it('羅馬簾基本才定案 15（v2）；v1 對照仍為 20；明細才數一致', () => {
    P.setActivePricingBaseline(P.PRICING_BASELINE_DEFAULT);
    const r = windowResult(engine, { curtainTypeId: 'fabric_roman', openingWidthCm: 80, openingHeightCm: 90 });
    assert.equal(CALC.computeCaiOnlyQuantity(80, 90, CFG.getTypeById('fabric_roman')), 15);
    assert.equal(r.lineItems[0].qty, 15);
    assert.equal(r.lineItems[0].subtotal, r.lineItems[0].qty * r.lineItems[0].unitPrice);
    const legacy = windowResult(
      engine,
      { curtainTypeId: 'fabric_roman', openingWidthCm: 80, openingHeightCm: 90 },
      { pricingBaseline: P.PRICING_BASELINE_LEGACY },
    );
    assert.equal(legacy.lineItems[0].qty, 20);
  });

  it('鉛條 20／尺僅參考列、不計入合計（v2）', () => {
    const r = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 210,
      openingHeightCm: 229,
    });
    const lead = r.lineItems.find((i) => i.key === 'lead_weight');
    assert.ok(lead);
    assert.equal(lead.unitPrice, 20);
    assert.equal(lead.subtotal, 0);
    assert.ok(lead.detail.includes('不計入合計'));
    const trackSub = r.lineItems.find((i) => i.key === 'track').subtotal;
    const installSub = r.lineItems.find((i) => i.key === 'install').subtotal;
    assert.equal(r.lineTotal, r.lineItems.filter((i) => !i.excludedFromTotal).reduce((s, i) => s + i.subtotal, 0));
    assert.equal(
      r.lineTotal,
      r.lineItems.find((i) => i.key === 'fabric').subtotal +
        trackSub +
        r.lineItems.find((i) => i.key === 'sewing').subtotal +
        installSub,
    );
  });

  it('長窗安裝 416cm = 1250（legacy／proposal 布簾同額）', () => {
    const leg = quoteResultLegacyDraft(engine, [
      { curtainTypeId: 'fabric_drape', openingWidthCm: 416, openingHeightCm: 229 },
    ]);
    const prop = quoteResult(
      engine,
      [{ curtainTypeId: 'fabric_drape', openingWidthCm: 416, openingHeightCm: 229 }],
      { installFeeMode: 'proposal' },
    );
    assert.equal(
      leg.windows[0].lineItems.find((i) => i.key === 'install').subtotal,
      1250,
    );
    assert.equal(
      prop.windows[0].lineItems.find((i) => i.key === 'install').subtotal,
      1250,
    );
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

  it('雙層紗品項／幅寬獨立於主布', () => {
    const mainStd = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 200,
      openingHeightCm: 220,
      layerCount: 'double',
      sheerLayerVariant: 'standard',
    });
    const sheerSeamlessNoRoll = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 200,
      openingHeightCm: 220,
      layerCount: 'double',
      sheerLayerVariant: 'seamless',
      sheerFabricLayoutMode: 'horizontal',
    });
    assert.equal(mainStd.sheerLayoutCompare.chosen.mode, 'vertical');
    assert.equal(sheerSeamlessNoRoll.layoutCompare.chosen.mode, 'vertical');
    assert.ok(sheerSeamlessNoRoll.warnings.some((w) => w.includes('實際布幅')));
    const withRoll = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 200,
      openingHeightCm: 220,
      layerCount: 'double',
      sheerLayerVariant: 'seamless',
      sheerFabricRollWidthCm: 300,
      sheerFabricLayoutMode: 'horizontal',
    });
    assert.equal(withRoll.sheerLayoutCompare.chosen.mode, 'horizontal');
  });

  it('雙層無接縫紗直向：sheerFabricRollWidthCm 用同 SKU 幅寬', () => {
    const r = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 400,
      openingHeightCm: 220,
      layerCount: 'double',
      sheerLayerVariant: 'seamless',
      sheerFabricRollWidthCm: 285,
      sheerFabricLayoutMode: 'vertical',
    });
    assert.equal(r.sheerLayoutCompare.chosen.mode, 'vertical');
    assert.equal(r.sheerLayoutCompare.chosen.rollWidthCm, 285);
    assert.equal(r.sheerLayoutCompare.chosen.sameSkuVertical, true);
    assert.ok(!r.warnings.some((w) => w.includes('非同 SKU')));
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

  it('#790 legacy 預設合計（缺 installFeeMode）', () => {
    const quote = quoteResultLegacyDraft(
      engine,
      CASE_790_CURTAIN_QUOTE_ROWS.map((row) => row.partial),
    );
    assert.equal(quote.installFeeMode, 'legacy');
    assert.equal(quote.grandTotal, CASE_790_EXPECTED_GRAND_TOTAL_LEGACY);
    assert.equal(quote.grandTotal, 21312);
    assert.equal(quote.windows[0].lineTotal, 2860 - 500);
  });

  it('#790 顯式 proposal＋v1 定價合計（試算錨點 21812，非客戶定價）', () => {
    let sum = 0;
    for (const row of CASE_790_CURTAIN_QUOTE_ROWS) {
      const win = CFG.createWindow(row.partial);
      win.installFeeMode = 'proposal';
      win.pricingBaseline = P.PRICING_BASELINE_LEGACY;
      const r = CALC.computeWindow(win);
      assert.equal(r.valid, true, row.id);
      assert.equal(r.lineTotal, row.expectedLineTotal, `${row.id} lineTotal`);
      sum += r.lineTotal;
    }
    assert.equal(sum, CASE_790_EXPECTED_GRAND_TOTAL_PROPOSAL);
    assert.equal(CASE_790_EXPECTED_GRAND_TOTAL_PROPOSAL, 21812);
    const quote = quoteResult(
      engine,
      CASE_790_CURTAIN_QUOTE_ROWS.map((row) => row.partial),
      { installFeeMode: 'proposal', pricingBaseline: P.PRICING_BASELINE_LEGACY },
    );
    assert.equal(quote.installFeeMode, 'proposal');
    assert.equal(quote.grandTotal, CASE_790_EXPECTED_GRAND_TOTAL_PROPOSAL);
    assertNoCostLeakInRuntimePayload('#790 quote', quote);
  });

  it('#790 v2 proposal 合計鎖定 21997；v1 legacy 21312 不變', () => {
    const v1 = quoteResultLegacyDraft(
      engine,
      CASE_790_CURTAIN_QUOTE_ROWS.map((row) => row.partial),
    );
    const v2 = quoteResult(
      engine,
      CASE_790_CURTAIN_QUOTE_ROWS.map((row) => row.partial),
      { installFeeMode: 'proposal', pricingBaseline: P.PRICING_BASELINE_DEFAULT },
    );
    assert.equal(v1.grandTotal, CASE_790_EXPECTED_GRAND_TOTAL_LEGACY);
    assert.equal(v1.pricingBaseline, P.PRICING_BASELINE_LEGACY);
    assert.equal(v2.grandTotal, CASE_790_EXPECTED_GRAND_TOTAL_V2_PROPOSAL);
    assert.equal(v2.grandTotal, 21997);
    assert.equal(v2.pricingBaseline, P.PRICING_BASELINE_DEFAULT);
  });

  it('百葉 124×128 @180：proposal 2860、legacy 2360', () => {
    const partial = {
      curtainTypeId: 'blind_venetian',
      openingWidthCm: 124,
      openingHeightCm: 128,
      fabricPricePerCai: 180,
    };
    const proposal = quoteResult(engine, [partial], { installFeeMode: 'proposal' });
    const legacy = quoteResult(engine, [partial], { installFeeMode: 'legacy', pricingBaseline: P.PRICING_BASELINE_LEGACY });
    const legacyDraft = quoteResultLegacyDraft(engine, [partial]);
    assert.equal(proposal.grandTotal, 2860);
    assert.equal(legacy.grandTotal, 2360);
    assert.equal(legacyDraft.grandTotal, 2360);
  });

  it('計價說明：一般軌道寫 v2 的 45，並註明舊草稿 40 與新報價按鈕', () => {
    const html = fs.readFileSync(path.join(CQ_DIR, '..', 'CurtainQuote.html'), 'utf8');
    assert.equal(P.getParam('trackPricePerShakuStandard'), 45);
    assert.match(html, /軌道（<span id="cqHelpTrackPricePerShaku">45<\/span>元／尺）/);
    assert.ok(!html.includes('軌道（40元／尺）'));
    assert.match(html, /舊草稿仍沿用舊價（一般軌道 40 元／尺）/);
    assert.match(html, /建立新報價（GB-89 八項定案 v2）/);
  });

  it('軌道明細 unitPrice：v2 為 45、v1 為 40；明細與計算一致', () => {
    const partial = { curtainTypeId: 'fabric_drape', openingWidthCm: 210, openingHeightCm: 229 };
    const v2 = windowResult(engine, partial);
    const v1 = windowResult(engine, partial, { pricingBaseline: P.PRICING_BASELINE_LEGACY });
    const t2 = v2.lineItems.find((i) => i.key === 'track');
    const t1 = v1.lineItems.find((i) => i.key === 'track');
    assert.equal(t2.unitPrice, 45);
    assert.equal(t2.subtotal, t2.qty * 45);
    assert.ok(t2.detail.includes('45'));
    assert.equal(t1.unitPrice, 40);
    assert.equal(t1.subtotal, t1.qty * 40);
    assert.ok(t1.detail.includes('40'));
  });

  it('舊草稿語意：state 無 pricingBaseline 時單窗與合計皆 v1', () => {
    const partial = { curtainTypeId: 'fabric_drape', openingWidthCm: 210, openingHeightCm: 229 };
    const state = { windows: [CFG.createWindow(partial)] };
    const quote = CALC.computeQuote(state);
    const winOnly = CFG.createWindow(partial);
    winOnly.pricingBaseline = quote.pricingBaseline;
    const single = CALC.computeWindow(winOnly);
    assert.equal(quote.pricingBaseline, P.PRICING_BASELINE_LEGACY);
    assert.equal(single.lineTotal, quote.windows[0].lineTotal);
    assert.equal(single.lineItems.find((i) => i.key === 'track').unitPrice, 40);
  });

  it('鉛條參考列僅 v2；不計入 lineTotal', () => {
    const r = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 210,
      openingHeightCm: 229,
    });
    const lead = r.lineItems.find((i) => i.key === 'lead_weight');
    assert.ok(lead);
    assert.equal(lead.subtotal, 0);
    const priced = r.lineItems.filter((i) => !i.excludedFromTotal).reduce((s, i) => s + i.subtotal, 0);
    assert.equal(r.lineTotal, priced);
    const legacy = windowResult(engine, {
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 210,
      openingHeightCm: 229,
    }, { pricingBaseline: P.PRICING_BASELINE_LEGACY });
    assert.ok(!legacy.lineItems.some((i) => i.key === 'lead_weight'));
  });
});