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

  /**
   * 無接縫橫向：有效布寬 270–300cm，且（窗高＋上下縫份）須放得進布寬。
   * 不以皺摺後需求寬度與布寬比較（避免寬窗誤判為不可橫向）。
   */
  function canUseHorizontalSheer(typeId, w, h, rollWidthCm) {
    if (typeId !== 'fabric_sheer') return false;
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

  function computeHorizontalLayout(type, w, h, rollWidthCm) {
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
      eligible: canUseHorizontalSheer(type.id, w, h, rollWidthCm),
    };
  }

  function compareLayouts(type, w, h, preferMode) {
    var vertical = computeVerticalLayout(type, w, h);
    var horizontalRoll = P.getParam('fabricRollWidthCmHorizontalMax');
    var horizontal = computeHorizontalLayout(type, w, h, horizontalRoll);
    var hor276 = computeHorizontalLayout(type, w, h, P.getParam('fabricRollWidthCmHorizontalMin'));

    var chosen = vertical;
    if (preferMode === 'horizontal') {
      if (horizontal.eligible) chosen = horizontal;
      else if (hor276.eligible) chosen = hor276;
    }
    /* 普通紗：自動模式維持直向；僅明確選橫向且條件成立才用橫向 */

    return {
      chosen: chosen,
      vertical: vertical,
      horizontal: horizontal.eligible ? horizontal : hor276.eligible ? hor276 : null,
      preferMode: preferMode || 'auto',
    };
  }

  global.CQ_LAYOUT = {
    compareLayouts: compareLayouts,
    canUseHorizontalSheer: canUseHorizontalSheer,
    computeVerticalLayout: computeVerticalLayout,
    horizontalYardMa: horizontalYardMa,
  };
})(typeof window !== 'undefined' ? window : globalThis);