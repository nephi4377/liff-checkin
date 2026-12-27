/**
 * 窗簾估價 — 直向／橫向／自動版型比較（售價試算）
 */
(function (global) {
  'use strict';

  var CFG = global.CQ_CONFIG;
  var P = global.CQ_PRICING_PARAMS;

  var HORIZONTAL_ROLL_WIDTHS_CM = [270, 276, 285, 300];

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

  function listEligibleHorizontalRolls(typeId, w, h, win) {
    var minW = P.getParam('fabricRollWidthCmHorizontalMin');
    var maxW = P.getParam('fabricRollWidthCmHorizontalMax');
    var out = [];
    for (var i = 0; i < HORIZONTAL_ROLL_WIDTHS_CM.length; i++) {
      var roll = HORIZONTAL_ROLL_WIDTHS_CM[i];
      if (roll < minW || roll > maxW) continue;
      if (canUseHorizontalSeamless(typeId, w, h, roll, win)) out.push(roll);
    }
    return out;
  }

  function horizontalYardMaRaw(w, fullness) {
    var top = P.getParam('panelTopAllowanceCm');
    var bottom = P.getParam('panelBottomAllowanceCm');
    return (w * fullness + top + bottom) / P.getParam('maLengthDivisor');
  }

  function computeVerticalLayout(type, w, h) {
    var roll = P.getParam('fabricRollWidthCmVertical');
    var panels = verticalPanelCount(w, type.fullnessRatio || 2, roll);
    var maHeight =
      (h + P.getParam('panelTopAllowanceCm') + P.getParam('panelBottomAllowanceCm')) /
      P.getParam('maLengthDivisor');
    var yardMaRaw = maHeight * panels;
    return {
      mode: 'vertical',
      panels: panels,
      rollWidthCm: roll,
      yardMaRaw: yardMaRaw,
      yardMa: roundMaDisplay(yardMaRaw),
      formulaNote:
        '幅數×(高+' +
        P.getParam('panelTopAllowanceCm') +
        '+' +
        P.getParam('panelBottomAllowanceCm') +
        ')/' +
        P.getParam('maLengthDivisor'),
      eligible: true,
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
    var vertical = computeVerticalLayout(type, w, h);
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
      } else if (type.id === 'fabric_sheer') {
        horizontalRejected = true;
        chosen = vertical;
      }
    } else if ((preferMode === 'auto' || !preferMode) && isSeamlessSheer(win, type.id) && bestHorizontal) {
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

  function horizontalInfeasibleMessage(h) {
    var need = seamlessNeedLengthCm(h);
    return (
      '橫向無接縫放不下：窗高＋縫份需 ' +
      Math.round(need * 10) / 10 +
      ' cm，低於此的 270／276 等幅寬不可用；已改直向試算。'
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
    panelSellSubtotal: panelSellSubtotal,
  };
})(typeof window !== 'undefined' ? window : globalThis);