/**
 * 窗簾估價 — 直向／橫向／自動版型比較（售價試算）
 */
(function (global) {
  'use strict';

  var CFG = global.CQ_CONFIG;
  var P = global.CQ_PRICING_PARAMS;

  function roundMaDisplay(raw) {
    return Math.round(raw * 100) / 100;
  }

  function verticalPanelCount(openingWidthCm, fullnessRatio, rollWidthCm) {
    return CFG.computePanelCount(openingWidthCm, fullnessRatio, rollWidthCm);
  }

  function isSeamlessSheer(win, typeId) {
    return typeId === 'fabric_sheer' && win && win.sheerVariant === 'seamless';
  }

  function seamlessNeedLengthCm(h) {
    return h + P.getParam('panelTopAllowanceCm') + P.getParam('panelBottomAllowanceCm');
  }

  /** 僅無接縫紗：指定幅寬須落在待確認區間內，且能容納窗高＋縫份 */
  function canUseHorizontalSeamless(typeId, w, h, rollWidthCm, win) {
    if (!isSeamlessSheer(win, typeId)) return false;
    var needLen = seamlessNeedLengthCm(h);
    var minW = P.getParam('fabricRollWidthCmHorizontalMin');
    var maxW = P.getParam('fabricRollWidthCmHorizontalMax');
    return rollWidthCm >= minW && rollWidthCm <= maxW && rollWidthCm >= needLen;
  }

  /** 使用者輸入的實際布幅（cm）；未輸入則不試橫向 */
  function resolveFabricRollWidthCm(win) {
    if (!win) return null;
    var raw = win.fabricRollWidthCm;
    if (raw === '' || raw == null) return null;
    var n = parseFloat(raw);
    return isFinite(n) && n > 0 ? n : null;
  }

  function listEligibleHorizontalRolls(typeId, w, h, win) {
    var roll = resolveFabricRollWidthCm(win);
    if (roll == null) return [];
    if (canUseHorizontalSeamless(typeId, w, h, roll, win)) return [roll];
    return [];
  }

  function horizontalYardMaRaw(w, fullness) {
    var top = P.getParam('panelTopAllowanceCm');
    var bottom = P.getParam('panelBottomAllowanceCm');
    return (w * fullness + top + bottom) / P.getParam('maLengthDivisor');
  }

  function computeVerticalLayout(type, w, h, win) {
    win = win || {};
    var defaultRoll = P.getParam('fabricRollWidthCmVertical');
    var roll = defaultRoll;
    var alternateMaterialScheme = false;
    var materialSchemeNote = '';
    if (isSeamlessSheer(win, type.id)) {
      var skuRoll = resolveFabricRollWidthCm(win);
      if (skuRoll != null) {
        roll = skuRoll;
        materialSchemeNote = '直向接幅（同 SKU 幅寬 ' + roll + ' cm）';
      } else {
        alternateMaterialScheme = true;
        materialSchemeNote =
          '直向參考一般紗 ' +
          defaultRoll +
          ' cm 幅（不同材料／幅寬方案，非同 SKU，需核對庫存）';
      }
    }
    var panels = verticalPanelCount(w, type.fullnessRatio || 2, roll);
    var maHeight =
      (h + P.getParam('panelTopAllowanceCm') + P.getParam('panelBottomAllowanceCm')) /
      P.getParam('maLengthDivisor');
    var yardMaRaw = maHeight * panels;
    var formulaNote =
      '幅數×(高+' +
      P.getParam('panelTopAllowanceCm') +
      '+' +
      P.getParam('panelBottomAllowanceCm') +
      ')/' +
      P.getParam('maLengthDivisor') +
      '（幅寬 ' +
      roll +
      ' cm）';
    if (materialSchemeNote) {
      formulaNote += ' · ' + materialSchemeNote;
    }
    return {
      mode: 'vertical',
      panels: panels,
      rollWidthCm: roll,
      yardMaRaw: yardMaRaw,
      yardMa: roundMaDisplay(yardMaRaw),
      formulaNote: formulaNote,
      eligible: true,
      alternateMaterialScheme: alternateMaterialScheme,
      materialSchemeNote: materialSchemeNote,
      sameSkuVertical: isSeamlessSheer(win, type.id) && !alternateMaterialScheme,
    };
  }

  function computeHorizontalLayout(type, w, h, rollWidthCm, win) {
    var fullness = type.fullnessRatio || 2;
    var yardMaRaw = horizontalYardMaRaw(w, fullness);
    var eligible = canUseHorizontalSeamless(type.id, w, h, rollWidthCm, win);
    return {
      mode: 'horizontal',
      panels: 1,
      rollWidthCm: rollWidthCm,
      yardMaRaw: yardMaRaw,
      yardMa: roundMaDisplay(yardMaRaw),
      formulaNote:
        '(寬×倍率+' +
        P.getParam('panelTopAllowanceCm') +
        '+' +
        P.getParam('panelBottomAllowanceCm') +
        ')/' +
        P.getParam('maLengthDivisor') +
        '（橫向無接縫 ' +
        rollWidthCm +
        'cm 幅）',
      eligible: eligible,
    };
  }

  function panelSellSubtotal(yardMaRaw, fabricPrice, fabricFactor) {
    return Math.floor(yardMaRaw * fabricPrice * fabricFactor);
  }

  function layoutSellSubtotal(layout, type, fabricPrice, fabricFactor) {
    var sewingUnit =
      type.waveSewing ? P.getParam('sewingPerPanelWave') : P.getParam('sewingPerPanelStandard');
    var fabric = panelSellSubtotal(yardMaRawOr(layout), fabricPrice, fabricFactor);
    var sewing = layout.panels * sewingUnit;
    return fabric + sewing;
  }

  function yardMaRawOr(layout) {
    return layout.yardMaRaw != null ? layout.yardMaRaw : layout.yardMa;
  }

  function pickBestHorizontalLayout(type, w, h, win, fabricPrice, fabricFactor) {
    var rolls = listEligibleHorizontalRolls(type.id, w, h, win);
    var best = null;
    var bestCost = Infinity;
    for (var i = 0; i < rolls.length; i++) {
      var lay = computeHorizontalLayout(type, w, h, rolls[i], win);
      var cost = layoutSellSubtotal(lay, type, fabricPrice, fabricFactor);
      if (cost < bestCost) {
        bestCost = cost;
        best = lay;
      }
    }
    return best;
  }

  function compareLayouts(type, w, h, preferMode, win) {
    win = win || {};
    var vertical = computeVerticalLayout(type, w, h, win);
    var price = parseFloat((win && win.fabricPricePerCai) || type.defaultFabricPrice) || type.defaultFabricPrice;
    var factor =
      type.id === 'fabric_sheer' ? P.getParam('fabricMaFactorSheer') : resolveMaFactorFallback(type);
    var bestHorizontal = isSeamlessSheer(win, type.id)
      ? pickBestHorizontalLayout(type, w, h, win, price, factor)
      : null;

    var chosen = vertical;
    var horizontalRejected = false;
    var autoComparedFabricAndSewing = false;

    if (preferMode === 'horizontal') {
      if (bestHorizontal) {
        chosen = bestHorizontal;
      } else if (isSeamlessSheer(win, type.id)) {
        horizontalRejected = true;
        chosen = vertical;
      }
    } else if (
      (preferMode === 'auto' || !preferMode) &&
      isSeamlessSheer(win, type.id) &&
      bestHorizontal &&
      resolveFabricRollWidthCm(win) != null
    ) {
      autoComparedFabricAndSewing = true;
      var vCost = layoutSellSubtotal(vertical, type, price, factor);
      var hCost = layoutSellSubtotal(bestHorizontal, type, price, factor);
      chosen = hCost <= vCost ? bestHorizontal : vertical;
    }

    return {
      chosen: chosen,
      vertical: vertical,
      horizontal: bestHorizontal,
      preferMode: preferMode || 'auto',
      horizontalRejected: horizontalRejected,
      autoComparedFabricAndSewing: autoComparedFabricAndSewing,
    };
  }

  function resolveMaFactorFallback(type) {
    if (type.fabricMaFactor != null) return type.fabricMaFactor;
    return P.getParam('fabricMaFactorTripleFold');
  }

  function horizontalInfeasibleMessage(h, win) {
    var need = seamlessNeedLengthCm(h);
    var roll = resolveFabricRollWidthCm(win);
    if (roll == null) {
      return (
        '橫向無接縫需先輸入實際布幅（cm）；窗高＋縫份需 ' +
        Math.round(need * 10) / 10 +
        ' cm 才放得下。已改直向試算。'
      );
    }
    return (
      '橫向無接縫放不下：所填布幅 ' +
      roll +
      ' cm，窗高＋縫份需 ' +
      Math.round(need * 10) / 10 +
      ' cm；已改直向試算。'
    );
  }

  global.CQ_LAYOUT = {
    compareLayouts: compareLayouts,
    canUseHorizontalSeamless: canUseHorizontalSeamless,
    canUseHorizontalSheer: canUseHorizontalSeamless,
    listEligibleHorizontalRolls: listEligibleHorizontalRolls,
    computeVerticalLayout: computeVerticalLayout,
    horizontalYardMaRaw: horizontalYardMaRaw,
    horizontalInfeasibleMessage: horizontalInfeasibleMessage,
    isSeamlessSheer: isSeamlessSheer,
    resolveFabricRollWidthCm: resolveFabricRollWidthCm,
    panelSellSubtotal: panelSellSubtotal,
  };
})(typeof window !== 'undefined' ? window : globalThis);