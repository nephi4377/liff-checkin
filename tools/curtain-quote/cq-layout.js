/**
 * 窗簾估價 — 直向／橫向／自動版型比較（售價試算）
 */
(function (global) {
  'use strict';

  var CFG = global.CQ_CONFIG;
  var P = global.CQ_PRICING_PARAMS;

  function verticalPanelCount(openingWidthCm, fullnessRatio, rollWidthCm) {
    return CFG.computePanelCount(openingWidthCm, fullnessRatio, rollWidthCm);
  }

  function isSeamlessSheer(win, typeId) {
    return typeId === 'fabric_sheer' && win && win.sheerVariant === 'seamless';
  }

  /** 僅「無接縫紗」：幅寬 270–300，且窗高＋上下縫份放得進 */
  function canUseHorizontalSeamless(typeId, w, h, rollWidthCm, win) {
    if (!isSeamlessSheer(win, typeId)) return false;
    var needLen = h + P.getParam('panelTopAllowanceCm') + P.getParam('panelBottomAllowanceCm');
    var minW = P.getParam('fabricRollWidthCmHorizontalMin');
    var maxW = P.getParam('fabricRollWidthCmHorizontalMax');
    return rollWidthCm >= minW && rollWidthCm <= maxW && rollWidthCm >= needLen;
  }

  function horizontalYardMa(w, fullness) {
    var top = P.getParam('panelTopAllowanceCm');
    var bottom = P.getParam('panelBottomAllowanceCm');
    return Math.round(((w * fullness + top + bottom) / P.getParam('maLengthDivisor')) * 100) / 100;
  }

  function computeVerticalLayout(type, w, h) {
    var roll = P.getParam('fabricRollWidthCmVertical');
    var panels = verticalPanelCount(w, type.fullnessRatio || 2, roll);
    var maHeight =
      (h + P.getParam('panelTopAllowanceCm') + P.getParam('panelBottomAllowanceCm')) /
      P.getParam('maLengthDivisor');
    var yardMa = Math.round(maHeight * panels * 100) / 100;
    return {
      mode: 'vertical',
      panels: panels,
      rollWidthCm: roll,
      yardMa: yardMa,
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
    var yardMa = horizontalYardMa(w, fullness);
    return {
      mode: 'horizontal',
      panels: 1,
      rollWidthCm: rollWidthCm,
      yardMa: yardMa,
      formulaNote:
        '(寬×倍率+' +
        P.getParam('panelTopAllowanceCm') +
        '+' +
        P.getParam('panelBottomAllowanceCm') +
        ')/' +
        P.getParam('maLengthDivisor') +
        '（橫向無接縫）',
      eligible: canUseHorizontalSeamless(type.id, w, h, rollWidthCm, win),
    };
  }

  function pickCheaperLayout(vertical, horizontal, fabricPrice, fabricFactor) {
    var vFabric = Math.floor(vertical.yardMa * fabricPrice * fabricFactor);
    var hFabric = Math.floor(horizontal.yardMa * fabricPrice * fabricFactor);
    return hFabric <= vFabric ? horizontal : vertical;
  }

  function compareLayouts(type, w, h, preferMode, win) {
    var vertical = computeVerticalLayout(type, w, h);
    var horizontalRoll = P.getParam('fabricRollWidthCmHorizontalMax');
    var horizontal = computeHorizontalLayout(type, w, h, horizontalRoll, win);
    var hor276 = computeHorizontalLayout(type, w, h, P.getParam('fabricRollWidthCmHorizontalMin'), win);
    var bestHorizontal = horizontal.eligible ? horizontal : hor276.eligible ? hor276 : null;

    var chosen = vertical;
    if (preferMode === 'horizontal' && bestHorizontal) {
      chosen = bestHorizontal;
    } else if (
      (preferMode === 'auto' || !preferMode) &&
      isSeamlessSheer(win, type.id) &&
      bestHorizontal
    ) {
      var price = (win && win.fabricPricePerCai) || type.defaultFabricPrice;
      var factor = P.getParam('fabricMaFactorSheer');
      chosen = pickCheaperLayout(vertical, bestHorizontal, parseFloat(price) || type.defaultFabricPrice, factor);
    }

    return {
      chosen: chosen,
      vertical: vertical,
      horizontal: bestHorizontal,
      preferMode: preferMode || 'auto',
    };
  }

  global.CQ_LAYOUT = {
    compareLayouts: compareLayouts,
    canUseHorizontalSeamless: canUseHorizontalSeamless,
    canUseHorizontalSheer: canUseHorizontalSeamless,
    computeVerticalLayout: computeVerticalLayout,
    horizontalYardMa: horizontalYardMa,
    isSeamlessSheer: isSeamlessSheer,
  };
})(typeof window !== 'undefined' ? window : globalThis);