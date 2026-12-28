/**
 * 窗簾估價 — 常數、種類、下單規格、安裝費規則
 */
(function (global) {
  'use strict';

  var P = global.CQ_PRICING_PARAMS;

  var SHAKU_CM = 30.3;
  var CAI_SIDE_CM = 30.3;
  var TRACK_SHAKU_CM = 30;

  /** 舊線上／試算表安裝（對照基線，非試算預設） */
  var LEGACY_INSTALL_RULES = {
    baseShakuIncluded: 5,
    perExtraShaku: 50,
    tiers: {
      general: { label: '一般', baseFee: 200 },
      wave: { label: 'S 形', baseFee: 250 },
      dimming: { label: '調光', baseFee: 200 },
    },
  };

  var INSTALL_FEE_MODES = [
    { id: 'proposal', label: '提案級距（GB-89 試算）' },
    { id: 'legacy', label: '舊安裝基線（對照）' },
  ];

  var PRICING_BASELINE_MODES = [
    { id: P.PRICING_BASELINE_DEFAULT, label: 'GB-89 八項定案（2026-12-28）' },
    { id: P.PRICING_BASELINE_LEGACY, label: '定案前試算／舊紀錄（對照）' },
  ];

  var DEFAULT_DIM_RULES = {
    trackExtendEachSideCm: 15,
    topAllowanceCm: 15,
    bottomAllowanceFloorCm: 10,
    bottomAllowanceSillCm: 0,
  };

  var FABRIC_PANEL_RULES = {
    fabricRollWidthCm: 150,
    topAllowanceCm: 30,
    bottomAllowanceCm: 15,
    maLengthDivisor: 90,
    trackPricePerShaku: 40,
    sewingPerPanel: 200,
  };

  var FABRIC_LAYOUT_MODES = [
    { id: 'auto', label: '自動比較' },
    { id: 'vertical', label: '直向接幅' },
    { id: 'horizontal', label: '橫向無接縫（紗）' },
  ];

  var SHEER_VARIANTS = [
    { id: 'standard', label: '普通紗' },
    { id: 'seamless', label: '無接縫紗' },
  ];

  var WINDOW_SHAPES = [
    { id: 'straight', label: '一般' },
    { id: 'l_shape', label: 'L 型' },
    { id: 'octagon', label: '八角' },
  ];

  var OPEN_STYLES = [
    { id: 'single', label: '單開' },
    { id: 'double', label: '雙開（對開）' },
  ];

  var PULL_DIRECTIONS = [
    { id: 'left', label: '左拉' },
    { id: 'right', label: '右拉' },
    { id: 'both', label: '雙向' },
  ];

  var LAYER_COUNTS = [
    { id: 'single', label: '單層' },
    { id: 'double', label: '雙層（布＋紗）' },
  ];

  var TRACK_TYPES = [
    { id: 'straight', label: '直軌' },
    { id: 'curved', label: '彎軌' },
  ];

  var TYPE_ORDER_FIELDS = {
    fabric_drape: ['openStyle', 'pullDirection', 'layerCount', 'trackType', 'fabricLayoutMode'],
    fabric_sheer: ['openStyle', 'pullDirection', 'layerCount', 'trackType', 'sheerVariant', 'fabricLayoutMode'],
    fabric_sheer_light: ['openStyle', 'pullDirection', 'layerCount', 'trackType'],
    fabric_wave: ['openStyle', 'pullDirection', 'layerCount', 'trackType'],
    fabric_roller: ['pullDirection'],
    blind_dimming: ['pullDirection'],
    fabric_roman: ['pullDirection'],
    blind_cellular: [],
    blind_venetian: [],
  };

  var CURTAIN_TYPES = [
    {
      id: 'fabric_drape',
      label: '布簾',
      category: '布簾／紗簾類',
      pricingMode: 'fabric_panel_ma',
      fullnessRatio: 2.0,
      fabricMaFactor: 0.5,
      defaultFabricPrice: 860,
      installCategory: 'fabric_textile',
      measureHint: '布料單價為元／碼，每窗輸入；含車工。',
    },
    {
      id: 'fabric_sheer',
      label: '紗簾',
      category: '布簾／紗簾類',
      pricingMode: 'fabric_panel_ma',
      fullnessRatio: 2.0,
      fabricMaFactor: 0.55,
      defaultFabricPrice: 650,
      installCategory: 'fabric_textile',
      measureHint: '同布簾計價；可與布簾分軌或同軌雙層。',
    },
    {
      id: 'fabric_sheer_light',
      label: '穿透簾',
      category: '布簾／紗簾類',
      pricingMode: 'cai_only',
      fullnessRatio: 1.0,
      minFabricCai: 20,
      fabricCaiFactor: 0.6,
      minHeightCm: 120,
      defaultFabricPrice: 700,
      installCategory: 'fabric_textile',
      measureHint: '以才計價（寬×高／900，含基本才）。',
    },
    {
      id: 'fabric_wave',
      label: '蛇行簾',
      category: '布簾／紗簾類',
      pricingMode: 'fabric_panel_ma',
      fullnessRatio: 3.0,
      fabricMaFactor: 0.65,
      defaultFabricPrice: 650,
      installCategory: 'fabric_textile',
      installWave: true,
      waveTrack: true,
      waveSewing: true,
      measureHint: '布幅倍率 3；蛇形軌 80／尺、車工 350／幅。',
    },
    {
      id: 'fabric_roller',
      label: '捲簾',
      category: '捲簾／調光類',
      pricingMode: 'cai_only',
      fullnessRatio: 1.0,
      minFabricCai: 20,
      fabricCaiFactor: 0.6,
      minHeightCm: 120,
      defaultFabricPrice: 240,
      installCategory: 'hard_blind',
      measureHint: '布料單價為元／才，每窗輸入。',
    },
    {
      id: 'blind_dimming',
      label: '調光簾',
      category: '捲簾／調光類',
      pricingMode: 'cai_only',
      fullnessRatio: 1.0,
      minFabricCai: 20,
      fabricCaiFactor: 0.6,
      minHeightCm: 120,
      defaultFabricPrice: 330,
      installCategory: 'hard_blind',
      measureHint: '布料單價為元／才，每窗輸入。',
    },
    {
      id: 'fabric_roman',
      label: '羅馬簾',
      category: '捲簾／調光類',
      pricingMode: 'cai_only',
      fullnessRatio: 1.0,
      minFabricCai: 20,
      fabricCaiFactor: 0.6,
      minHeightCm: 120,
      defaultFabricPrice: 260,
      installCategory: 'hard_blind',
      measureHint: '布料單價為元／才，每窗輸入。',
    },
    {
      id: 'blind_cellular',
      label: '蜂巢簾',
      category: '百葉／蜂巢類',
      pricingMode: 'cai_only',
      fullnessRatio: 1.0,
      minFabricCai: 20,
      fabricCaiFactor: 0.6,
      minHeightCm: 120,
      defaultFabricPrice: 300,
      installCategory: 'hard_blind',
      measureHint: '布料單價為元／才，每窗輸入。',
    },
    {
      id: 'blind_venetian',
      label: '百葉簾',
      category: '百葉／蜂巢類',
      pricingMode: 'cai_only',
      fullnessRatio: 1.0,
      minFabricCai: 20,
      fabricCaiFactor: 0.6,
      minHeightCm: 120,
      defaultFabricPrice: 280,
      installCategory: 'hard_blind',
      measureHint: '布料單價為元／才，每窗輸入。',
    },
  ];

  var DEFAULT_DISCLAIMER = [
    '本估價依您自填寬高與系統推算，僅供參考，不構成報價承諾。',
    '實際費用以現場複尺、窗型、選料與安裝難度為準。',
    '布簾類布料以碼價計；硬質簾與穿透簾以才計價；安裝費依試算表公式估算。',
    '金額為未稅參考價；定案前請與添心設計師確認。',
  ].join('\n');

  function getTypeById(id) {
    for (var i = 0; i < CURTAIN_TYPES.length; i++) {
      if (CURTAIN_TYPES[i].id === id) return CURTAIN_TYPES[i];
    }
    return CURTAIN_TYPES[0];
  }

  function getOrderFieldsForType(typeId) {
    return TYPE_ORDER_FIELDS[typeId] || [];
  }

  function fabricPriceUnit(type) {
    return type.pricingMode === 'fabric_panel_ma' ? '碼' : '才';
  }

  function getTrackPricePerShaku(type, pricingBaseline) {
    var prev = P.getActivePricingBaseline();
    if (pricingBaseline) P.setActivePricingBaseline(pricingBaseline);
    try {
      if (type && type.waveTrack) return P.getParam('trackPricePerShakuWave');
      return P.getParam('trackPricePerShakuStandard');
    } finally {
      if (pricingBaseline) P.setActivePricingBaseline(prev);
    }
  }

  function labelFromOptions(options, id) {
    for (var i = 0; i < options.length; i++) {
      if (options[i].id === id) return options[i].label;
    }
    return '';
  }

  function formatOrderSpecs(win) {
    var type = getTypeById(win.curtainTypeId);
    var fields = getOrderFieldsForType(type.id);
    var parts = [];
    if (win.brandModel) parts.push(win.brandModel);
    fields.forEach(function (key) {
      if (key === 'openStyle' && win.openStyle) {
        parts.push(labelFromOptions(OPEN_STYLES, win.openStyle));
      }
      if (key === 'pullDirection' && win.pullDirection) {
        parts.push(labelFromOptions(PULL_DIRECTIONS, win.pullDirection));
      }
      if (key === 'layerCount' && win.layerCount === 'double') {
        parts.push('雙層');
      }
      if (key === 'trackType' && win.trackType === 'curved') {
        parts.push('彎軌');
      }
      if (key === 'sheerVariant' && win.sheerVariant === 'seamless') {
        parts.push(labelFromOptions(SHEER_VARIANTS, win.sheerVariant));
      }
      if (key === 'fabricLayoutMode' && win.fabricLayoutMode && win.fabricLayoutMode !== 'auto') {
        parts.push(labelFromOptions(FABRIC_LAYOUT_MODES, win.fabricLayoutMode));
      }
    });
    if (win.layerCount === 'double' && win.sheerLayerVariant === 'seamless') {
      parts.push('無接縫紗');
    }
    if (win.windowShape && win.windowShape !== 'straight') {
      parts.push(labelFromOptions(WINDOW_SHAPES, win.windowShape));
    }
    return parts.filter(Boolean).join(' · ');
  }

  /** 客戶安裝費（GB-89）：150cm 內基本費；超出每 30cm +50（無條件進位） */
  function computeClientInstallFee(widthCm, type, win) {
    var w = parseFloat(widthCm) || 0;
    if (w <= 0) return 0;
    var threshold = P.getParam('installWidthThresholdCm');
    var extraUnit = P.getParam('installExtraPer30cm');
    var base =
      type.installCategory === 'hard_blind'
        ? P.getParam('installBaseHardBlind')
        : P.getParam('installBaseFabricTextile');
    var fee = base;
    if (w >= threshold) {
      fee += extraUnit * Math.ceil((w - threshold) / 30);
    }
    if (type.installWave) {
      fee += P.getParam('installWaveSuffixExtra') || 0;
    }
    return Math.round(fee);
  }

  /** 試算表步驟 5：布紗 400＋400＋超寬每 30cm +50 */
  function computeSpreadsheetInstallFee(widthCm) {
    var w = parseFloat(widthCm) || 0;
    if (w <= 0) return 0;
    var extra = w < 150 ? 0 : 50 * Math.ceil((w - 150) / 30);
    return Math.round(400 + extra + 400);
  }

  function legacyInstallTierKey(type) {
    if (type.installWave) return 'wave';
    if (type.id === 'blind_dimming') return 'dimming';
    return 'general';
  }

  /** 舊線上 tier（硬窗簾／才計價類）；布紗碼計價用試算表公式 */
  function computeLegacyInstallFee(widthCm, type, win) {
    if (type.pricingMode === 'fabric_panel_ma') {
      return computeSpreadsheetInstallFee(widthCm);
    }
    var w = parseFloat(widthCm) || 0;
    if (w <= 0) return 0;
    var shaku = Math.max(1, Math.ceil(w / SHAKU_CM));
    var extra = Math.max(0, shaku - LEGACY_INSTALL_RULES.baseShakuIncluded);
    var tier = LEGACY_INSTALL_RULES.tiers[legacyInstallTierKey(type)];
    return Math.round(tier.baseFee + extra * LEGACY_INSTALL_RULES.perExtraShaku);
  }

  function resolveQuoteInstallFeeMode(raw) {
    if (raw === undefined || raw === null || raw === '') {
      return { ok: true, mode: 'legacy', label: 'legacy（缺欄預設）' };
    }
    var s = String(raw).trim();
    if (s === '') {
      return { ok: true, mode: 'legacy', label: 'legacy（缺欄預設）' };
    }
    if (s === 'legacy' || s === '舊基線' || s === 'old') {
      return { ok: true, mode: 'legacy', label: 'legacy（顯式指定）' };
    }
    if (s === 'proposal' || s === '提案' || s === 'gb89') {
      return { ok: true, mode: 'proposal', label: 'proposal（GB-89 正式安裝費）' };
    }
    return {
      ok: false,
      field: 'install_fee_mode',
      message: 'install_fee_mode 須為 legacy 或 proposal（或中文：舊基線／提案）',
    };
  }

  function installFeeModeVersionLabel(mode) {
    return mode === 'proposal' ? 'install-v2-proposal-pending' : 'install-v1-legacy-baseline';
  }

  function resolveQuotePricingBaseline(raw, opts) {
    opts = opts || {};
    if (raw === undefined || raw === null || raw === '') {
      if (opts.isNewQuote) {
        return {
          ok: true,
          baseline: P.PRICING_BASELINE_DEFAULT,
          label: 'v2（新報價預設）',
        };
      }
      return {
        ok: true,
        baseline: P.PRICING_BASELINE_LEGACY,
        label: 'v1（缺欄預設／舊草稿）',
      };
    }
    var s = String(raw).trim();
    if (s === '') {
      return resolveQuotePricingBaseline(undefined, opts);
    }
    if (
      s === P.PRICING_BASELINE_LEGACY ||
      s === 'v1' ||
      s === 'legacy' ||
      s === 'pre-decision' ||
      s === '舊基線'
    ) {
      return { ok: true, baseline: P.PRICING_BASELINE_LEGACY, label: 'v1（顯式指定）' };
    }
    if (
      s === P.PRICING_BASELINE_DEFAULT ||
      s === 'v2' ||
      s === 'current' ||
      s === 'gb89-decision' ||
      s === '定案'
    ) {
      return { ok: true, baseline: P.PRICING_BASELINE_DEFAULT, label: 'v2（顯式指定）' };
    }
    return {
      ok: false,
      field: 'pricing_baseline',
      message: 'pricing_baseline 須為 v1-pre-decision 或 v2-gb89-decision（或別名 v1／v2）',
    };
  }

  function pricingBaselineVersionLabel(baseline) {
    return baseline === P.PRICING_BASELINE_LEGACY
      ? 'pricing-v1-pre-decision'
      : 'pricing-v2-gb89-decision';
  }

  function computeInstallFee(widthCm, type, win, installFeeMode) {
    if (win && win.installFeeOverride != null && win.installFeeOverride !== '') {
      return Math.round(parseFloat(win.installFeeOverride) || 0);
    }
    var mode = installFeeMode || (win && win.installFeeMode) || 'legacy';
    if (mode === 'proposal') {
      return computeClientInstallFee(widthCm, type, win);
    }
    return computeLegacyInstallFee(widthCm, type, win);
  }

  function buildInstallCompare(widthCm, type, win, activeMode) {
    var proposal = computeClientInstallFee(widthCm, type, win);
    var legacy =
      type.pricingMode === 'fabric_panel_ma'
        ? computeSpreadsheetInstallFee(widthCm)
        : computeLegacyInstallFee(widthCm, type, win);
    var mode = activeMode || 'legacy';
    return {
      proposal: proposal,
      legacySpreadsheet: legacy,
      deltaProposalMinusLegacy: proposal - legacy,
      mode: mode,
      version: installFeeModeVersionLabel(mode),
    };
  }

  /** 估價單安裝費明細文字（須與 computeInstallFee 同模式同額，僅說明不改金額） */
  function formatInstallFeeDetail(widthCm, type, win, installFeeMode) {
    var w = parseFloat(widthCm) || 0;
    var roundedW = Math.round(w);
    if (win && win.installFeeOverride != null && win.installFeeOverride !== '') {
      return '手動覆寫 · 窗寬 ' + roundedW + ' cm';
    }
    var mode = installFeeMode || (win && win.installFeeMode) || 'legacy';
    if (mode === 'proposal') {
      var threshold = P.getParam('installWidthThresholdCm');
      var base =
        type.installCategory === 'hard_blind'
          ? P.getParam('installBaseHardBlind')
          : P.getParam('installBaseFabricTextile');
      var extraUnit = P.getParam('installExtraPer30cm');
      var detail = '基本 ' + base + ' 元（≤' + threshold + 'cm）';
      if (w > threshold) {
        detail +=
          ' · 超寬加收 ' + Math.ceil((w - threshold) / 30) + ' 段 × ' + extraUnit + ' 元';
      }
      if (type.installWave) {
        var waveExtra = P.getParam('installWaveSuffixExtra') || 0;
        if (waveExtra > 0) detail += ' · 蛇形 +' + waveExtra + ' 元';
      }
      return detail + ' · 窗寬 ' + roundedW + ' cm';
    }
    if (type.pricingMode === 'fabric_panel_ma') {
      var spreadThreshold = 150;
      if (w <= spreadThreshold) {
        return (
          '試算表 400＋400 元（窗寬≤' +
          spreadThreshold +
          'cm）· 窗寬 ' +
          roundedW +
          ' cm'
        );
      }
      var spreadExtra = 50 * Math.ceil((w - spreadThreshold) / 30);
      return (
        '試算表 400＋400＋超寬 ' +
        spreadExtra +
        ' 元 · 窗寬 ' +
        roundedW +
        ' cm'
      );
    }
    var tier = LEGACY_INSTALL_RULES.tiers[legacyInstallTierKey(type)];
    var shaku = Math.max(1, Math.ceil(w / SHAKU_CM));
    var extraShaku = Math.max(0, shaku - LEGACY_INSTALL_RULES.baseShakuIncluded);
    var legacyDetail = tier.label + ' · 基本 ' + tier.baseFee + ' 元';
    if (extraShaku > 0) {
      legacyDetail +=
        ' · 超過 ' +
        LEGACY_INSTALL_RULES.baseShakuIncluded +
        ' 尺每尺 +' +
        LEGACY_INSTALL_RULES.perExtraShaku +
        ' 元';
    }
    return legacyDetail + ' · 寬 ' + shaku + ' 尺（' + roundedW + ' cm）';
  }

  function computePanelCount(openingWidthCm, fullnessRatio, rollWidthCm) {
    var needWidth = openingWidthCm * fullnessRatio;
    var panels = Math.ceil(needWidth / rollWidthCm);
    if (needWidth % rollWidthCm === 0) panels += 1;
    return panels;
  }

  function createWindow(partial) {
    var type = getTypeById(partial && partial.curtainTypeId);
    var fields = getOrderFieldsForType(type.id);
    return {
      id:
        (partial && partial.id) ||
        'win-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      roomLabel: (partial && partial.roomLabel) || '',
      curtainTypeId: type.id,
      brandModel: (partial && partial.brandModel) || '',
      openingWidthCm:
        partial && partial.openingWidthCm != null ? partial.openingWidthCm : '',
      openingHeightCm:
        partial && partial.openingHeightCm != null ? partial.openingHeightCm : '',
      openStyle:
        partial && partial.openStyle
          ? partial.openStyle
          : fields.indexOf('openStyle') >= 0
            ? 'double'
            : '',
      pullDirection:
        partial && partial.pullDirection
          ? partial.pullDirection
          : fields.indexOf('pullDirection') >= 0
            ? 'left'
            : '',
      layerCount: partial && partial.layerCount ? partial.layerCount : 'single',
      trackType: partial && partial.trackType ? partial.trackType : 'straight',
      windowShape: partial && partial.windowShape ? partial.windowShape : 'straight',
      fabricLayoutMode:
        partial && partial.fabricLayoutMode ? partial.fabricLayoutMode : 'auto',
      fabricRollWidthCm:
        partial && partial.fabricRollWidthCm != null ? partial.fabricRollWidthCm : '',
      sheerVariant:
        partial && partial.sheerVariant ? partial.sheerVariant : 'standard',
      sheerLayerVariant:
        partial && partial.sheerLayerVariant ? partial.sheerLayerVariant : 'standard',
      sheerFabricLayoutMode:
        partial && partial.sheerFabricLayoutMode ? partial.sheerFabricLayoutMode : 'auto',
      sheerFabricRollWidthCm:
        partial && partial.sheerFabricRollWidthCm != null ? partial.sheerFabricRollWidthCm : '',
      sheerFabricPricePerMa:
        partial && partial.sheerFabricPricePerMa != null
          ? partial.sheerFabricPricePerMa
          : getTypeById('fabric_sheer').defaultFabricPrice,
      fabricPricePerCai:
        partial && partial.fabricPricePerCai != null
          ? partial.fabricPricePerCai
          : type.defaultFabricPrice,
      installFeeOverride:
        partial && partial.installFeeOverride != null ? partial.installFeeOverride : '',
      includeTrack:
        partial && partial.includeTrack != null
          ? partial.includeTrack
          : type.pricingMode === 'fabric_panel_ma',
      includeSewing:
        partial && partial.includeSewing != null
          ? partial.includeSewing
          : type.pricingMode === 'fabric_panel_ma',
      includeInstall: partial && partial.includeInstall != null ? partial.includeInstall : true,
      clientNote: (partial && partial.clientNote) || '',
      installFeeMode:
        partial && partial.installFeeMode != null && partial.installFeeMode !== ''
          ? partial.installFeeMode
          : undefined,
      pricingBaseline:
        partial && partial.pricingBaseline != null && partial.pricingBaseline !== ''
          ? partial.pricingBaseline
          : undefined,
    };
  }

  function createDefaultState() {
    return {
      quoteTitle: '',
      customerName: '',
      priceBookVersionDate: '2026-12-27',
      globalFabricPrice: '',
      installFeeMode: 'proposal',
      pricingBaseline: P.PRICING_BASELINE_DEFAULT,
      windows: [createWindow({ roomLabel: '客廳' })],
    };
  }

  global.CQ_CONFIG = {
    SHAKU_CM: SHAKU_CM,
    CAI_SIDE_CM: CAI_SIDE_CM,
    TRACK_SHAKU_CM: TRACK_SHAKU_CM,
    DEFAULT_DIM_RULES: DEFAULT_DIM_RULES,
    FABRIC_PANEL_RULES: FABRIC_PANEL_RULES,
    FABRIC_LAYOUT_MODES: FABRIC_LAYOUT_MODES,
    INSTALL_FEE_MODES: INSTALL_FEE_MODES,
    PRICING_BASELINE_MODES: PRICING_BASELINE_MODES,
    LEGACY_INSTALL_RULES: LEGACY_INSTALL_RULES,
    SHEER_VARIANTS: SHEER_VARIANTS,
    WINDOW_SHAPES: WINDOW_SHAPES,
    OPEN_STYLES: OPEN_STYLES,
    PULL_DIRECTIONS: PULL_DIRECTIONS,
    LAYER_COUNTS: LAYER_COUNTS,
    TRACK_TYPES: TRACK_TYPES,
    CURTAIN_TYPES: CURTAIN_TYPES,
    DEFAULT_DISCLAIMER: DEFAULT_DISCLAIMER,
    getTypeById: getTypeById,
    getOrderFieldsForType: getOrderFieldsForType,
    fabricPriceUnit: fabricPriceUnit,
    getTrackPricePerShaku: getTrackPricePerShaku,
    formatOrderSpecs: formatOrderSpecs,
    computeInstallFee: computeInstallFee,
    computeClientInstallFee: computeClientInstallFee,
    computeLegacyInstallFee: computeLegacyInstallFee,
    computeSpreadsheetInstallFee: computeSpreadsheetInstallFee,
    buildInstallCompare: buildInstallCompare,
    formatInstallFeeDetail: formatInstallFeeDetail,
    resolveQuoteInstallFeeMode: resolveQuoteInstallFeeMode,
    installFeeModeVersionLabel: installFeeModeVersionLabel,
    resolveQuotePricingBaseline: resolveQuotePricingBaseline,
    pricingBaselineVersionLabel: pricingBaselineVersionLabel,
    computePanelCount: computePanelCount,
    createWindow: createWindow,
    createDefaultState: createDefaultState,
  };
})(typeof window !== 'undefined' ? window : globalThis);