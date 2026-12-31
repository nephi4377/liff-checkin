/**
 * 窗簾估價 — 售價參數（可公開）；計算一律讀 official
 * 內部係數在 backend cq-cost-internal.mjs
 */
(function (global) {
  'use strict';

  var ENGINE_VERSION = 'curtain-quote-2026-12-28-gb89-decision';

  /** 2026-12-28 定案前試算／舊草稿沿用（勿改歷史合計） */
  var PRICING_BASELINE_V1_OVERRIDES = {
    trackPricePerShakuStandard: 40,
    fabricMaFactorWave: 0.65,
    romanMinFabricCai: 20,
    leadWeightPerShaku: 0,
  };

  var PRICING_BASELINE_DEFAULT = 'v2-gb89-decision';
  var PRICING_BASELINE_LEGACY = 'v1-pre-decision';

  var _activePricingBaseline = PRICING_BASELINE_DEFAULT;

  var PRICING_PARAMS = {
    engineVersion: { official: ENGINE_VERSION, status: 'confirmed' },
    excelBaselineFile: {
      official: 'SPEC/archive/窗簾試算表_20250104編修.xlsx',
      status: 'confirmed',
    },
    fabricRollWidthCmVertical: { official: 150, status: 'confirmed', note: '直向接幅幅寬' },
    fabricRollWidthCmHorizontalMin: {
      official: 270,
      status: 'confirmed',
      note: '橫向無接縫幅寬下限（試算用）',
    },
    fabricRollWidthCmHorizontalMax: {
      official: 300,
      status: 'confirmed',
      note: '橫向無接縫幅寬上限（試算用）',
    },
    fabricMaFactorTripleFold: {
      official: 0.5,
      status: 'confirmed',
      note: '三折布（布簾）售價係數',
    },
    fabricMaFactorSheer: {
      official: 0.55,
      status: 'confirmed',
      note: '紗簾售價係數（定案 0.55）',
    },
    fabricMaFactorWave: {
      official: 0.6,
      status: 'confirmed',
      note: '蛇形售價係數（定案 0.60）',
    },
    fabricCaiFactorBlindSell: { official: 0.6, status: 'confirmed' },
    fabricCaiFactorVenetianCellular: { official: 0.6, status: 'confirmed' },
    trackPricePerShakuStandard: { official: 45, status: 'confirmed', note: '一般軌道（定案 45／尺）' },
    trackPricePerShakuWave: { official: 80, status: 'confirmed', note: '蛇形軌道' },
    sewingPerPanelStandard: { official: 200, status: 'confirmed' },
    sewingPerPanelWave: { official: 350, status: 'confirmed' },
    leadWeightPerShaku: {
      official: 20,
      status: 'confirmed',
      note: '鉛條元／尺（僅顯示參考，不計入合計）',
    },
    curvedTrackInstallLump: { official: 450, status: 'confirmed' },
    romanMinFabricCai: {
      official: 15,
      status: 'confirmed',
      note: '羅馬簾基本才（定案 15）',
    },
    installBaseFabricTextile: {
      official: 800,
      status: 'confirmed',
      note: 'GB-89 布紗安裝起價（≤150cm）',
    },
    installBaseHardBlind: {
      official: 700,
      status: 'confirmed',
      note: '硬窗簾安裝起價（≤150cm）',
    },
    installExtraPer30cm: {
      official: 50,
      status: 'confirmed',
      note: '超過 installWidthThresholdCm 每 30cm 加收',
    },
    installWidthThresholdCm: {
      official: 150,
      status: 'confirmed',
      note: '超寬起算門檻（cm）',
    },
    installWaveSuffixExtra: {
      official: 0,
      status: 'confirmed',
      note: '蛇形安裝加收（定案不加）',
    },
    caiAreaDivisor: { official: 900, status: 'confirmed' },
    caiMinHeightCm: { official: 120, status: 'confirmed' },
    caiMinDefault: { official: 20, status: 'confirmed' },
    maLengthDivisor: { official: 90, status: 'confirmed' },
    panelTopAllowanceCm: { official: 30, status: 'confirmed' },
    panelBottomAllowanceCm: { official: 15, status: 'confirmed' },
  };

  function setActivePricingBaseline(baseline) {
    _activePricingBaseline = baseline || PRICING_BASELINE_DEFAULT;
  }

  function getActivePricingBaseline() {
    return _activePricingBaseline;
  }

  function getParam(key) {
    var baseline = _activePricingBaseline;
    if (
      baseline === PRICING_BASELINE_LEGACY &&
      Object.prototype.hasOwnProperty.call(PRICING_BASELINE_V1_OVERRIDES, key)
    ) {
      return PRICING_BASELINE_V1_OVERRIDES[key];
    }
    var p = PRICING_PARAMS[key];
    if (!p) return undefined;
    if (p.official !== undefined && p.official !== null) return p.official;
    return p.value;
  }

  function listPendingConfirmation() {
    var out = [];
    Object.keys(PRICING_PARAMS).forEach(function (key) {
      var p = PRICING_PARAMS[key];
      if (p.status === 'pending_confirmation') {
        out.push({
          key: key,
          official: p.official,
          proposal: p.proposal,
          note: p.note || '',
        });
      }
    });
    return out;
  }

  global.CQ_PRICING_PARAMS = {
    ENGINE_VERSION: ENGINE_VERSION,
    PRICING_BASELINE_DEFAULT: PRICING_BASELINE_DEFAULT,
    PRICING_BASELINE_LEGACY: PRICING_BASELINE_LEGACY,
    PRICING_PARAMS: PRICING_PARAMS,
    setActivePricingBaseline: setActivePricingBaseline,
    getActivePricingBaseline: getActivePricingBaseline,
    getParam: getParam,
    listPendingConfirmation: listPendingConfirmation,
  };
})(typeof window !== 'undefined' ? window : globalThis);