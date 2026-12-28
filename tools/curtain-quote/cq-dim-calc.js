/**
 * 窗簾估價 — 尺寸推算與金額計算（GB-89）
 */
(function (global) {
  'use strict';

  var CFG = global.CQ_CONFIG;
  var P = global.CQ_PRICING_PARAMS;
  var LAYOUT = global.CQ_LAYOUT;

  function num(v) {
    var n = parseFloat(v);
    return isFinite(n) ? n : 0;
  }

  function roundMoney(n) {
    return Math.round(n);
  }

  function trackShakuFromWidth(widthCm) {
    return Math.max(1, Math.ceil(widthCm / CFG.TRACK_SHAKU_CM));
  }

  function trackUnitPrice(type) {
    if (type.waveTrack) return P.getParam('trackPricePerShakuWave');
    return P.getParam('trackPricePerShakuStandard');
  }

  function sewingUnitPrice(type) {
    if (type.waveSewing) return P.getParam('sewingPerPanelWave');
    return P.getParam('sewingPerPanelStandard');
  }

  function resolveMaFactor(type) {
    if (type.id === 'fabric_wave') return P.getParam('fabricMaFactorWave');
    if (type.id === 'fabric_sheer') return P.getParam('fabricMaFactorSheer');
    if (type.id === 'fabric_drape') return P.getParam('fabricMaFactorTripleFold');
    return type.fabricMaFactor != null ? type.fabricMaFactor : P.getParam('fabricMaFactorTripleFold');
  }

  function computeCaiOnlyQuantity(w, h, type) {
    var minH = type.minHeightCm || P.getParam('caiMinHeightCm');
    var effectiveH = Math.max(h, minH);
    var raw = (w * effectiveH) / P.getParam('caiAreaDivisor');
    var minCai =
      type.id === 'fabric_roman'
        ? P.getParam('romanMinFabricCai')
        : type.minFabricCai || P.getParam('caiMinDefault');
    return Math.max(minCai, raw);
  }

  /**
   * @param {object} win
   * @param {object} type
   * @param {number} w
   * @param {number} h
   */
  function computeFabricPanelMa(win, type, w, h) {
    var layoutCmp = LAYOUT.compareLayouts(type, w, h, win.fabricLayoutMode || 'auto', win);
    var lay = layoutCmp.chosen;
    var fabricPrice = num(win.fabricPricePerCai) || type.defaultFabricPrice;
    var factor = resolveMaFactor(type);
    var yardRaw = lay.yardMaRaw != null ? lay.yardMaRaw : lay.yardMa;
    var fabricSub = LAYOUT.panelSellSubtotal
      ? LAYOUT.panelSellSubtotal(yardRaw, fabricPrice, factor)
      : Math.floor(yardRaw * fabricPrice * factor);
    var trackShaku = trackShakuFromWidth(w);
    var trackUnit = trackUnitPrice(type);
    var trackSub = trackShaku * trackUnit;
    var sewingUnit = sewingUnitPrice(type);
    var sewingSub = lay.panels * sewingUnit;

    return {
      panels: lay.panels,
      yardMa: lay.yardMa,
      yardMaRaw: yardRaw,
      layoutMode: lay.mode,
      layoutCompare: layoutCmp,
      fabricSub: fabricSub,
      fabricPrice: fabricPrice,
      fabricFactor: factor,
      trackShaku: trackShaku,
      trackUnit: trackUnit,
      trackSub: trackSub,
      sewingUnit: sewingUnit,
      sewingSub: sewingSub,
      formulaNote: lay.formulaNote,
    };
  }

  function buildFabricLineItem(type, fp, h, labelSuffix) {
    var effH =
      h + P.getParam('panelTopAllowanceCm') + P.getParam('panelBottomAllowanceCm');
    return {
      key: 'fabric',
      label: type.label + (labelSuffix || '') + '布料',
      detail:
        fp.panels +
        ' 幅 · ' +
        fp.yardMa +
        ' 碼（' +
        fp.layoutMode +
        '；' +
        fp.formulaNote +
        '）· 售價係數 ' +
        fp.fabricFactor,
      qty: fp.yardMa,
      unit: '碼',
      unitPrice: fp.fabricPrice,
      subtotal: fp.fabricSub,
    };
  }

  function appendSharedHardware(lineItems, win, type, w, fp, opts) {
    opts = opts || {};
    if (win.includeTrack !== false && !opts.skipTrack) {
      lineItems.push({
        key: 'track',
        label: '軌道' + (win.trackType === 'curved' ? '（彎軌）' : ''),
        detail:
          '窗寬 ' +
          Math.round(w) +
          ' cm · ' +
          fp.trackShaku +
          ' 尺 × ' +
          fp.trackUnit +
          ' 元',
        qty: fp.trackShaku,
        unit: '尺',
        unitPrice: fp.trackUnit,
        subtotal: fp.trackSub,
      });
    }
    if (win.includeSewing !== false && !opts.skipSewing) {
      lineItems.push({
        key: 'sewing',
        label: '車工' + (opts.sewingLabel || ''),
        detail: fp.panels + ' 幅 × ' + fp.sewingUnit + ' 元',
        qty: fp.panels,
        unit: '幅',
        unitPrice: fp.sewingUnit,
        subtotal: fp.sewingSub,
      });
    }
    var leadPerShaku = P.getParam('leadWeightPerShaku');
    if (leadPerShaku > 0 && win.includeTrack !== false && !opts.skipTrack) {
      lineItems.push({
        key: 'lead_weight',
        label: '鉛條（參考）',
        detail:
          fp.trackShaku +
          ' 尺 × ' +
          leadPerShaku +
          ' 元／尺 · 不計入合計',
        qty: fp.trackShaku,
        unit: '尺',
        unitPrice: leadPerShaku,
        subtotal: 0,
        excludedFromTotal: true,
      });
    }
  }

  function appendInstallLines(lineItems, win, type, w, installSubRef, installFeeMode) {
    if (win.includeInstall === false) return;
    var installFee = CFG.computeInstallFee(w, type, win, installFeeMode);
    if (installFee <= 0) return;
    lineItems.push({
      key: 'install',
      label: '安裝費',
      detail:
        '基本 ' +
        (type.installCategory === 'hard_blind'
          ? P.getParam('installBaseHardBlind')
          : P.getParam('installBaseFabricTextile')) +
        ' 元（≤' +
        P.getParam('installWidthThresholdCm') +
        'cm）· 窗寬 ' +
        Math.round(w) +
        ' cm',
      qty: 1,
      unit: '式',
      unitPrice: installFee,
      subtotal: installFee,
    });
  installSubRef[0] += installFee;

    if (win.trackType === 'curved' && type.pricingMode === 'fabric_panel_ma') {
      var curvedLump = P.getParam('curvedTrackInstallLump');
      lineItems.push({
        key: 'curved_install',
        label: '彎軌安裝',
        detail: '一組對開計一次加價（彎軌安裝）',
        qty: 1,
        unit: '式',
        unitPrice: curvedLump,
        subtotal: curvedLump,
      });
      installSubRef[0] += curvedLump;
    }
  }

  function computeDoubleLayerDrape(win, type, w, h) {
    var lineItems = [];
    var fabricSub = 0;
    var trackSub = 0;
    var sewingSub = 0;
    var panels = 0;
    var trackShaku = 0;

    var fpDrape = computeFabricPanelMa(win, type, w, h);
    panels = fpDrape.panels;
    trackShaku = fpDrape.trackShaku;
    fabricSub += fpDrape.fabricSub;
    lineItems.push(buildFabricLineItem(type, fpDrape, h, '（布）'));

    var sheerWin = CFG.createWindow({
      curtainTypeId: 'fabric_sheer',
      openingWidthCm: w,
      openingHeightCm: h,
      fabricPricePerCai: num(win.sheerFabricPricePerMa) || CFG.getTypeById('fabric_sheer').defaultFabricPrice,
      sheerVariant: win.sheerLayerVariant || 'standard',
      fabricLayoutMode: win.sheerFabricLayoutMode || 'auto',
      fabricRollWidthCm: win.sheerFabricRollWidthCm != null ? win.sheerFabricRollWidthCm : '',
      includeTrack: false,
      includeInstall: false,
    });
    var sheerType = CFG.getTypeById('fabric_sheer');
    var fpSheer = computeFabricPanelMa(sheerWin, sheerType, w, h);
    fabricSub += fpSheer.fabricSub;
    lineItems.push(buildFabricLineItem(sheerType, fpSheer, h, '（紗）'));
    if (win.includeSewing !== false) {
      sewingSub += fpDrape.sewingSub + fpSheer.sewingSub;
      lineItems.push({
        key: 'sewing',
        label: '車工（布）',
        detail: fpDrape.panels + ' 幅 × ' + fpDrape.sewingUnit + ' 元',
        qty: fpDrape.panels,
        unit: '幅',
        unitPrice: fpDrape.sewingUnit,
        subtotal: fpDrape.sewingSub,
      });
      lineItems.push({
        key: 'sewing',
        label: '車工（紗）',
        detail: fpSheer.panels + ' 幅 × ' + fpSheer.sewingUnit + ' 元',
        qty: fpSheer.panels,
        unit: '幅',
        unitPrice: fpSheer.sewingUnit,
        subtotal: fpSheer.sewingSub,
      });
    }

    appendSharedHardware(lineItems, win, type, w, fpDrape, { skipSewing: true });
    trackSub = win.includeTrack !== false ? fpDrape.trackSub : 0;

    var installSubRef = [0];
    appendInstallLines(lineItems, win, type, w, installSubRef, win.installFeeMode);
    var installSub = installSubRef[0];
    var installCompare = CFG.buildInstallCompare(w, type, win, win.installFeeMode);

    return {
      lineItems: lineItems,
      fabricSub: fabricSub,
      trackSub: trackSub,
      sewingSub: sewingSub,
      installSub: installSub,
      panels: panels,
      trackShaku: trackShaku,
      layoutCompare: fpDrape.layoutCompare,
      sheerLayoutCompare: fpSheer.layoutCompare,
      installCompare: installCompare,
      doubleLayer: true,
    };
  }

  function collectHorizontalWarnings(h, layoutCmp, winForMsg) {
    var out = [];
    if (layoutCmp && layoutCmp.horizontalRejected && LAYOUT.horizontalInfeasibleMessage) {
      out.push(LAYOUT.horizontalInfeasibleMessage(h, winForMsg));
    }
    return out;
  }

  function collectLayoutMaterialWarnings(layoutCmp) {
    var out = [];
    if (!layoutCmp || !layoutCmp.chosen) return out;
    if (layoutCmp.chosen.alternateMaterialScheme && layoutCmp.chosen.materialSchemeNote) {
      out.push(layoutCmp.chosen.materialSchemeNote);
    }
    return out;
  }

  function computeWindow(win) {
    var pricingBaseline = win.pricingBaseline || P.PRICING_BASELINE_DEFAULT;
    var prevBaseline = P.getActivePricingBaseline();
    P.setActivePricingBaseline(pricingBaseline);
    try {
      return computeWindowWithBaseline(win);
    } finally {
      P.setActivePricingBaseline(prevBaseline);
    }
  }

  function computeWindowWithBaseline(win) {
    var type = CFG.getTypeById(win.curtainTypeId);
    var w = num(win.openingWidthCm);
    var h = num(win.openingHeightCm);
    var warnings = [];

    if (w <= 0 || h <= 0) {
      return {
        valid: false,
        warnings: ['請輸入大於 0 的寬度與高度（公分）。'],
        lineItems: [],
        lineTotal: 0,
        computedTrackShaku: 0,
        computedFabricCai: 0,
        computedPanels: 0,
        orderSpecs: CFG.formatOrderSpecs(win),
      };
    }

    if (w < 30 || w > 600) warnings.push('寬度超出常見範圍（30–600 cm），請確認。');
    if (h < 30 || h > 350) warnings.push('高度超出常見範圍（30–350 cm），請確認。');

    if (
      type.pricingMode === 'fabric_panel_ma' &&
      win.layerCount === 'double' &&
      type.id === 'fabric_drape'
    ) {
      var dbl = computeDoubleLayerDrape(win, type, w, h);
      warnings = warnings.concat(
        collectHorizontalWarnings(h, dbl.layoutCompare, win),
        collectLayoutMaterialWarnings(dbl.layoutCompare),
        collectHorizontalWarnings(h, dbl.sheerLayoutCompare, {
          fabricRollWidthCm: win.sheerFabricRollWidthCm,
          sheerVariant: win.sheerLayerVariant,
        }),
        collectLayoutMaterialWarnings(dbl.sheerLayoutCompare),
      );
      return {
        valid: true,
        warnings: warnings,
        typeLabel: type.label,
        brandModel: win.brandModel || '',
        orderSpecs: CFG.formatOrderSpecs(win),
        pricingMode: type.pricingMode,
        computedTrackShaku: dbl.trackShaku,
        computedFabricCai: 0,
        computedPanels: dbl.panels,
        layoutCompare: dbl.layoutCompare,
        sheerLayoutCompare: dbl.sheerLayoutCompare,
        installCompare: dbl.installCompare,
        doubleLayer: true,
        lineItems: dbl.lineItems,
        lineTotal: dbl.fabricSub + dbl.trackSub + dbl.sewingSub + dbl.installSub,
      };
    }

    var lineItems = [];
    var fabricSub = 0;
    var trackSub = 0;
    var sewingSub = 0;
    var trackShaku = 0;
    var fabricCai = 0;
    var panels = 0;
    var layoutCompare = null;

    if (type.pricingMode === 'fabric_panel_ma') {
      var fp = computeFabricPanelMa(win, type, w, h);
      panels = fp.panels;
      trackShaku = fp.trackShaku;
      fabricSub = fp.fabricSub;
      layoutCompare = fp.layoutCompare;
      warnings = warnings.concat(
        collectHorizontalWarnings(h, layoutCompare, win),
        collectLayoutMaterialWarnings(layoutCompare),
      );
      lineItems.push(buildFabricLineItem(type, fp, h, ''));
      appendSharedHardware(lineItems, win, type, w, fp, {});
      trackSub = win.includeTrack !== false ? fp.trackSub : 0;
      sewingSub = win.includeSewing !== false ? fp.sewingSub : 0;
    } else {
      fabricCai = computeCaiOnlyQuantity(w, h, type);
      var fabricPrice = num(win.fabricPricePerCai) || type.defaultFabricPrice;
      var fabricFactor = type.fabricCaiFactor || 1;
      fabricSub = roundMoney(fabricCai * fabricPrice * fabricFactor);
      lineItems.push({
        key: 'fabric',
        label: type.label + '布料',
        detail:
          '寬×高（較基本高）/' +
          P.getParam('caiAreaDivisor') +
          ' ≈ ' +
          Math.round(fabricCai * 100) / 100 +
          ' 才 · 開口 ' +
          Math.round(w) +
          '×' +
          Math.round(h) +
          ' cm · 售價係數 ' +
          fabricFactor,
        qty: Math.round(fabricCai * 100) / 100,
        unit: '才',
        unitPrice: roundMoney(fabricPrice * fabricFactor),
        subtotal: fabricSub,
      });
    }

    var installSubRef = [0];
    appendInstallLines(lineItems, win, type, w, installSubRef, win.installFeeMode);
    var installSub = installSubRef[0];
    var installCompare = CFG.buildInstallCompare(w, type, win, win.installFeeMode);

    var lineTotal = fabricSub + trackSub + sewingSub + installSub;

    return {
      valid: true,
      warnings: warnings,
      typeLabel: type.label,
      brandModel: win.brandModel || '',
      orderSpecs: CFG.formatOrderSpecs(win),
      pricingMode: type.pricingMode,
      computedTrackShaku: trackShaku,
      computedFabricCai: fabricCai,
      computedPanels: panels,
      layoutCompare: layoutCompare,
      installCompare: installCompare,
      lineItems: lineItems,
      lineTotal: lineTotal,
    };
  }

  function computeQuote(state) {
    var results = [];
    var grandTotal = 0;
    var hasValid = false;
    var modeRes = CFG.resolveQuoteInstallFeeMode(state.installFeeMode);
    if (!modeRes.ok) {
      return {
        ok: false,
        field: modeRes.field,
        message: modeRes.message,
        windows: [],
        grandTotal: 0,
        hasValid: false,
        quoteWarnings: [],
      };
    }
    var baselineRes = CFG.resolveQuotePricingBaseline(state.pricingBaseline, {
      isNewQuote: state.isNewQuoteRequest === true,
    });
    if (!baselineRes.ok) {
      return {
        ok: false,
        field: baselineRes.field,
        message: baselineRes.message,
        windows: [],
        grandTotal: 0,
        hasValid: false,
        quoteWarnings: [],
      };
    }
    var quoteWarnings = [];
    var installFeeMode = modeRes.mode;
    var installFeeModeLabel = modeRes.label;
    var installFeeVersion = CFG.installFeeModeVersionLabel(installFeeMode);
    var pricingBaseline = baselineRes.baseline;
    var pricingBaselineLabel = baselineRes.label;
    var pricingBaselineVersion = CFG.pricingBaselineVersionLabel(pricingBaseline);

    (state.windows || []).forEach(function (win) {
      win.installFeeMode = installFeeMode;
      win.pricingBaseline = pricingBaseline;
      var r = computeWindow(win);
      r.windowId = win.id;
      r.roomLabel = win.roomLabel || '（未命名空間）';
      r.openingSize = num(win.openingWidthCm) + ' × ' + num(win.openingHeightCm) + ' cm';
      r.clientNote = win.clientNote || '';
      results.push(r);
      if (r.valid) {
        hasValid = true;
        grandTotal += r.lineTotal;
      }
    });

    return {
      ok: true,
      windows: results,
      grandTotal: grandTotal,
      hasValid: hasValid,
      engineVersion: P.ENGINE_VERSION,
      pricingBaseline: pricingBaseline,
      pricingBaselineLabel: pricingBaselineLabel,
      pricingBaselineVersion: pricingBaselineVersion,
      installFeeMode: installFeeMode,
      installFeeModeLabel: installFeeModeLabel,
      installFeeVersion: installFeeVersion,
      quoteWarnings: quoteWarnings,
      generatedAt: new Date().toISOString(),
    };
  }

  global.CQ_CALC = {
    computeWindow: computeWindow,
    computeQuote: computeQuote,
    computeFabricPanelMa: computeFabricPanelMa,
    computeCaiOnlyQuantity: computeCaiOnlyQuantity,
    trackShakuFromWidth: trackShakuFromWidth,
  };
})(typeof window !== 'undefined' ? window : globalThis);