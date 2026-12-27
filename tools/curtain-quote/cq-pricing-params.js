/**
 * 窗簾估價 — 售價參數（可公開）；含「待豪哥確認」標記
 * 成本係數不在此檔（見 backend cq-cost-internal.mjs）
 */
(function (global) {
  'use strict';

  var ENGINE_VERSION = 'curtain-quote-2026-12-27-gb89';

  /**
   * @typedef {{ value: *, status: 'confirmed'|'pending_confirmation', note?: string }} Param
   */

  var PRICING_PARAMS = {
    engineVersion: { value: ENGINE_VERSION, status: 'confirmed' },
    excelBaselineFile: {
      value: 'SPEC/archive/窗簾試算表_20250104編修.xlsx',
      status: 'confirmed',
    },
    fabricRollWidthCmVertical: { value: 150, status: 'confirmed', note: '直向接幅幅寬' },
    fabricRollWidthCmHorizontalMin: { value: 270, status: 'pending_confirmation', note: '橫向無接縫幅寬下限' },
    fabricRollWidthCmHorizontalMax: { value: 300, status: 'pending_confirmation', note: '橫向無接縫幅寬上限' },
    fabricMaFactorTripleFold: { value: 0.5, status: 'confirmed', note: '三折布售價係數（布／紗／穿透碼價）' },
    fabricMaFactorWave: { value: 0.6, status: 'pending_confirmation', note: '蛇形售價係數（Excel 0.65）' },
    fabricCaiFactorBlindSell: { value: 0.6, status: 'confirmed', note: '捲簾／調光／羅馬售價係數' },
    fabricCaiFactorVenetianCellular: { value: 0.6, status: 'confirmed', note: '百葉／蜂巢售價係數' },
    trackPricePerShakuStandard: { value: 40, status: 'confirmed' },
    trackPricePerShakuWave: { value: 80, status: 'confirmed', note: '蛇形軌道' },
    trackPricePerShakuProposal: { value: 45, status: 'pending_confirmation', note: '提案價，正式預設仍 40' },
    sewingPerPanelStandard: { value: 200, status: 'confirmed' },
    sewingPerPanelWave: { value: 350, status: 'confirmed' },
    leadWeightPerShaku: { value: 20, status: 'pending_confirmation', note: '鉛條元／尺（無接縫紗）' },
    curvedTrackInstallLump: { value: 450, status: 'confirmed' },
    curvedTrackExtraCharge: { value: null, status: 'pending_confirmation', note: '彎軌是否另加軌道材料費' },
    romanMinFabricCai: { value: 20, status: 'pending_confirmation', note: '提案 15 才，預設維持 20' },
    dimmingCostFactorRange: { value: '0.40-0.45', status: 'pending_confirmation', note: '調光成本（不進客戶售價）' },
    installBaseFabricTextile: { value: 800, status: 'confirmed', note: '布紗類 150cm 內' },
    installBaseHardBlind: { value: 700, status: 'confirmed', note: '捲／調／百葉／蜂巢 150cm 內' },
    installExtraPer30cm: { value: 50, status: 'confirmed' },
    installWidthThresholdCm: { value: 150, status: 'confirmed' },
    installWaveSuffixExtra: { value: 200, status: 'pending_confirmation', note: '蛇形較一般布簾安裝加收（Excel +600 vs +400）' },
    caiAreaDivisor: { value: 900, status: 'confirmed' },
    caiMinHeightCm: { value: 120, status: 'confirmed' },
    caiMinDefault: { value: 20, status: 'confirmed' },
    maLengthDivisor: { value: 90, status: 'confirmed' },
    panelTopAllowanceCm: { value: 30, status: 'confirmed' },
    panelBottomAllowanceCm: { value: 15, status: 'confirmed' },
  };

  function listPendingConfirmation() {
    var out = [];
    Object.keys(PRICING_PARAMS).forEach(function (key) {
      var p = PRICING_PARAMS[key];
      if (p.status === 'pending_confirmation') {
        out.push({ key: key, value: p.value, note: p.note || '' });
      }
    });
    return out;
  }

  function getParam(key) {
    var p = PRICING_PARAMS[key];
    return p ? p.value : undefined;
  }

  global.CQ_PRICING_PARAMS = {
    ENGINE_VERSION: ENGINE_VERSION,
    PRICING_PARAMS: PRICING_PARAMS,
    getParam: getParam,
    listPendingConfirmation: listPendingConfirmation,
  };
})(typeof window !== 'undefined' ? window : globalThis);