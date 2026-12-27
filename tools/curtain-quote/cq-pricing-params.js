/**
 * 窗簾估價 — 售價參數（可公開）；計算一律讀 official
 * 內部係數在 backend cq-cost-internal.mjs
 */
(function (global) {
  'use strict';

  var ENGINE_VERSION = 'curtain-quote-2026-12-27-gb89';

  var PRICING_PARAMS = {
    engineVersion: { official: ENGINE_VERSION, status: 'confirmed' },
    excelBaselineFile: {
      official: 'SPEC/archive/窗簾試算表_20250104編修.xlsx',
      status: 'confirmed',
    },
    fabricRollWidthCmVertical: { official: 150, status: 'confirmed', note: '直向接幅幅寬' },
    fabricRollWidthCmHorizontalMin: {
      official: 270,
      proposal: 270,
      status: 'pending_confirmation',
      note: '橫向無接縫幅寬下限（試算用）',
    },
    fabricRollWidthCmHorizontalMax: {
      official: 300,
      proposal: 300,
      status: 'pending_confirmation',
      note: '橫向無接縫幅寬上限（試算用）',
    },
    fabricMaFactorTripleFold: {
      official: 0.5,
      status: 'confirmed',
      note: '三折布（布簾）售價係數',
    },
    fabricMaFactorSheer: {
      official: 0.55,
      proposal: 0.5,
      status: 'pending_confirmation',
      note: '紗簾售價係數（提案 0.50）',
    },
    fabricMaFactorWave: {
      official: 0.65,
      proposal: 0.6,
      status: 'pending_confirmation',
      note: '蛇形售價係數（提案 0.60）',
    },
    fabricCaiFactorBlindSell: { official: 0.6, status: 'confirmed' },
    fabricCaiFactorVenetianCellular: { official: 0.6, status: 'confirmed' },
    trackPricePerShakuStandard: { official: 40, status: 'confirmed' },
    trackPricePerShakuWave: { official: 80, status: 'confirmed', note: '蛇形軌道' },
    trackPricePerShakuProposal: {
      official: 40,
      proposal: 45,
      status: 'pending_confirmation',
      note: '一般軌道提案 45／尺，計價仍 40',
    },
    sewingPerPanelStandard: { official: 200, status: 'confirmed' },
    sewingPerPanelWave: { official: 350, status: 'confirmed' },
    leadWeightPerShaku: {
      official: 0,
      proposal: 20,
      status: 'pending_confirmation',
      note: '鉛條元／尺（未計入合計）',
    },
    curvedTrackInstallLump: { official: 450, status: 'confirmed' },
    romanMinFabricCai: {
      official: 20,
      proposal: 15,
      status: 'pending_confirmation',
      note: '羅馬簾基本才',
    },
    installBaseFabricTextile: {
      official: 800,
      proposal: '400+400 舊線上拆分',
      status: 'pending_confirmation',
      note: 'GB-89 布紗安裝起價；計算暫用 official 800，待拍板',
    },
    installBaseHardBlind: {
      official: 700,
      proposal: '舊捲簾 tier 200 起',
      status: 'pending_confirmation',
      note: '硬窗簾安裝起價；計算暫用 official 700',
    },
    installExtraPer30cm: {
      official: 50,
      proposal: '舊表超寬級距可能不同',
      status: 'pending_confirmation',
      note: '超過 installWidthThresholdCm 每 30cm 加收',
    },
    installWidthThresholdCm: {
      official: 150,
      proposal: null,
      status: 'pending_confirmation',
      note: '超寬起算門檻（cm）',
    },
    installWaveSuffixExtra: {
      official: 0,
      proposal: 200,
      status: 'pending_confirmation',
      note: '蛇形安裝加收（正式不加）',
    },
    caiAreaDivisor: { official: 900, status: 'confirmed' },
    caiMinHeightCm: { official: 120, status: 'confirmed' },
    caiMinDefault: { official: 20, status: 'confirmed' },
    maLengthDivisor: { official: 90, status: 'confirmed' },
    panelTopAllowanceCm: { official: 30, status: 'confirmed' },
    panelBottomAllowanceCm: { official: 15, status: 'confirmed' },
  };

  function getParam(key) {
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
    PRICING_PARAMS: PRICING_PARAMS,
    getParam: getParam,
    listPendingConfirmation: listPendingConfirmation,
  };
})(typeof window !== 'undefined' ? window : globalThis);