/**
 * 案號 #790 五組暫估成品尺寸（cm）— GB-89 正式參數回歸
 * 現場複尺前不得用於製作；僅鎖定引擎輸出。
 */

/** @typedef {{ key: string, label: string, detail?: string, qty: number, unit: string, unitPrice: number, subtotal: number }} LineItemExpect */

/**
 * @type {Array<{
 *   id: string,
 *   title: string,
 *   note: string,
 *   partial: Record<string, unknown>,
 *   expectedLineTotal: number,
 *   legacyOnlineUntaxed?: number,
 *   excel20250104Untaxed?: number,
 * }>}
 */
export const CASE_790_CURTAIN_QUOTE_ROWS = [
  {
    id: '790-1-bath-venetian',
    title: '浴室百葉',
    note: '124×127.9 cm；180 元／才；百葉售價係數 0.60',
    partial: {
      roomLabel: '浴室',
      curtainTypeId: 'blind_venetian',
      openingWidthCm: 124,
      openingHeightCm: 127.9,
      fabricPricePerCai: 180,
    },
    expectedLineTotal: 2860,
    legacyOnlineUntaxed: 3800,
    excel20250104Untaxed: 2860,
  },
  {
    id: '790-2-octagon-curved-double',
    title: '八角落地彎軌對開',
    note:
      '189×208.2（49.5+80+49.5+10=189、211.2-3=208.2）；430 元／碼；雙開＋彎軌＋八角；彎軌安裝 +450（一組對開計一次）',
    partial: {
      roomLabel: '八角',
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 189,
      openingHeightCm: 208.2,
      fabricPricePerCai: 430,
      openStyle: 'double',
      pullDirection: 'both',
      trackType: 'curved',
      windowShape: 'octagon',
    },
    expectedLineTotal: 4044,
    legacyOnlineUntaxed: 4226,
    excel20250104Untaxed: 3776,
  },
  {
    id: '790-3-lshape-curved-double',
    title: 'L 型落地彎軌對開',
    note:
      '475.8×208.3（121.1+340.7+15右-1左=475.8、211.3-3=208.3）；430 元／碼；雙開＋彎軌＋L 窗形；彎軌安裝 +450（一組對開計一次）',
    partial: {
      roomLabel: 'L 型',
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 475.8,
      openingHeightCm: 208.3,
      fabricPricePerCai: 430,
      openStyle: 'double',
      pullDirection: 'both',
      trackType: 'curved',
      windowShape: 'l_shape',
    },
    expectedLineTotal: 8075,
    legacyOnlineUntaxed: 8499,
    excel20250104Untaxed: 8049,
  },
  {
    id: '790-4-small-room-drape',
    title: '小房間半腰布簾',
    note: '129.3×144.1（114.3+15 左、右齊、129.1+15 下）；430 元／碼；雙開直軌',
    partial: {
      roomLabel: '小房',
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 129.3,
      openingHeightCm: 144.1,
      fabricPricePerCai: 430,
      openStyle: 'double',
      pullDirection: 'both',
      trackType: 'straight',
      windowShape: 'straight',
    },
    expectedLineTotal: 2303,
    legacyOnlineUntaxed: 2393,
    excel20250104Untaxed: 2393,
  },
  {
    id: '790-5-living-floor-drape',
    title: '客廳旁大半腰改落地',
    note: '266×203.1（原窗寬 255.7 暫抓 266；125+81.1-3=203.1）；430 元／碼；雙開直軌',
    partial: {
      roomLabel: '客廳旁',
      curtainTypeId: 'fabric_drape',
      openingWidthCm: 266,
      openingHeightCm: 203.1,
      fabricPricePerCai: 430,
      openStyle: 'double',
      pullDirection: 'both',
      trackType: 'straight',
      windowShape: 'straight',
    },
    expectedLineTotal: 4530,
    legacyOnlineUntaxed: 4767,
    excel20250104Untaxed: 4767,
  },
];

/** 顯式 installFeeMode=proposal 時之合計（試算用，非已送客戶定價） */
export const CASE_790_EXPECTED_GRAND_TOTAL_PROPOSAL = CASE_790_CURTAIN_QUOTE_ROWS.reduce(
  (s, r) => s + r.expectedLineTotal,
  0,
);

/** 缺欄預設 legacy 時之合計（浴室百葉安裝 200 而非 700） */
export const CASE_790_EXPECTED_GRAND_TOTAL_LEGACY = 21312;

/** 顯式 proposal＋v2 八項定案定價合計 */
export const CASE_790_EXPECTED_GRAND_TOTAL_V2_PROPOSAL = 21997;

export const CASE_790_EXPECTED_GRAND_TOTAL = CASE_790_EXPECTED_GRAND_TOTAL_PROPOSAL;

const TYPE_TO_API = {
  fabric_drape: '布簾',
  blind_venetian: '百葉簾',
};

const OPEN_TO_API = { single: '單開', double: '雙開（對開）' };
const PULL_TO_API = { left: '左拉', right: '右拉', both: '雙向' };
const TRACK_TO_API = { straight: '直軌', curved: '彎軌' };
const SHAPE_TO_API = { straight: 'straight', l_shape: 'l_shape', octagon: 'octagon' };

/** curtain_quote API windows[] 物件（與 partial 對齊） */
export function case790RowToApiWindow(row) {
  const p = row.partial;
  const win = {
    room: String(p.roomLabel || ''),
    type: TYPE_TO_API[p.curtainTypeId] || p.curtainTypeId,
    width_cm: p.openingWidthCm,
    height_cm: p.openingHeightCm,
    unit_price: p.fabricPricePerCai,
  };
  if (p.openStyle) win.open_style = OPEN_TO_API[p.openStyle] || p.openStyle;
  if (p.pullDirection) win.stack_style = PULL_TO_API[p.pullDirection] || p.pullDirection;
  if (p.trackType) win.track_type = TRACK_TO_API[p.trackType] || p.trackType;
  if (p.windowShape && p.windowShape !== 'straight') {
    win.window_shape = SHAPE_TO_API[p.windowShape] || p.windowShape;
  }
  return win;
}