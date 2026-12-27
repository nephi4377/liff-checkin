/**
 * 窗簾估價 — 直向／橫向／自動版型比較（售價試算）
 */
(function (global) {
  'use strict';

  var CFG = global.CQ_CONFIG;
  var P = global.CQ_PRICING_PARAMS;

  function num(v) {
    var n = parseFloat(v);
    return isFinite(n) ? n : 0;
  }

  function verticalPanelCount(openingWidthCm, fullnessRatio, rollWidthCm) {
    return CFG.computePanelCount(openingWidthCm, fullnessRatio, rollWidthCm);
  }

  /** 橫向：以窗高＋余量為「需求長度」，幅寬用無接縫布寬（270–300） */
  function canUseHorizontalSheer(typeId, w, h, rollWidthCm) {
    if (typeId !== 'fabric_sheer') return false;
    var needLen = h + P.getParam('panelTopAllowanceCm') + P.getParam('panelBottomAllowanceCm');
    var needWidth = w * (CFG.getTypeById(typeId).fullnessRatio || 2);
    var minW = P.getParam('fabricRollWidthCmHorizontalMin');
    var maxW = P.getParam('fabricRollWidthCmHorizontalMax');
    return rollWidthCm >= minW && rollWidthCm <= maxW && rollWidthCm >= needLen && needWidth <= rollWidthCm;
  }

  /**
   * @returns {{ mode: string, panels: number, rollWidthCm: number, yardMa: number, formulaNote: string, eligible: boolean }}
   */
  function computeVerticalLayout(type, w, h) {
    var roll = P.getParam('fabricRollWidthCmVertical');
    var panels = verticalPanelCount(w, type.fullnessRatio || 2, roll);
    var maHeight = (h + P.getParam('panelTopAllowanceCm') + P.getParam('panelBottomAllowanceCm')) / P.getParam('maLengthDivisor');
    var yardMa = Math.round(maHeight * panels * 100) / 100;
    return {
      mode: 'vertical',
      panels: panels,
      rollWidthCm: roll,
      yardMa: yardMa,
      formulaNote: '幅數×(高+' + P.getParam('panelTopAllowanceCm') + '+' + P.getParam('panelBottomAllowanceCm') + ')/' + P.getParam('maLengthDivisor'),
      eligible: true,
    };
  }

  function computeHorizontalLayout(type, w, h, rollWidthCm) {
    var fullness = type.fullnessRatio || 2;
    var needWidth = w * fullness;
    var yardMa = Math.round(((needWidth + P.getParam('panelTopAllowanceCm') + P.getParam('panelBottomAllowanceCm')) / P.getParam('maLengthDivisor')) * 100) / 100;
    return {
      mode: 'horizontal',
      panels: 1,
      rollWidthCm: rollWidthCm,
      yardMa: yardMa,
      formulaNote: '(寬×倍率+' + P.getParam('panelTopAllowanceCm') + '+' + P.getParam('panelBottomAllowanceCm') + ')/' + P.getParam('maLengthDivisor') + '（橫向無接縫）',
      eligible: canUseHorizontalSheer(type.id, w, h, rollWidthCm),
    };
  }

  /**
   * @param {object} type
   * @param {number} w
   * @param {number} h
   * @param {string} preferMode vertical|horizontal|auto
   */
  function compareLayouts(type, w, h, preferMode) {
    var vertical = computeVerticalLayout(type, w, h);
    var horizontalRoll = P.getParam('fabricRollWidthCmHorizontalMax');
    var horizontal = computeHorizontalLayout(type, w, h, horizontalRoll);

    var options = [vertical];
    if (horizontal.eligible) options.push(horizontal);

    var chosen = vertical;
    if (preferMode === 'horizontal' && horizontal.eligible) {
      chosen = horizontal;
    } else if (preferMode === 'auto' && type.id === 'fabric_sheer' && horizontal.eligible) {
      var fabricPrice = type.defaultFabricPrice;
      var factor = P.getParam('fabricMaFactorTripleFold');
      var vFabric = Math.floor(vertical.yardMa * fabricPrice * factor);
      var hFabric = Math.floor(horizontal.yardMa * fabricPrice * factor);
      chosen = hFabric <= vFabric ? horizontal : vertical;
    } else if (type.id !== 'fabric_sheer') {
      chosen = vertical;
    }

    return {
      chosen: chosen,
      vertical: vertical,
      horizontal: horizontal.eligible ? horizontal : null,
      preferMode: preferMode || 'auto',
    };
  }

  global.CQ_LAYOUT = {
    compareLayouts: compareLayouts,
    canUseHorizontalSheer: canUseHorizontalSheer,
    computeVerticalLayout: computeVerticalLayout,
  };
})(typeof window !== 'undefined' ? window : globalThis);