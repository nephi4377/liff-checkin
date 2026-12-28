/** 官網諮詢表單共用枚舉（後端白名單 + LINE 顯示）；前端 consult-catalog.js 須同步。 */

/** 豪哥 2026-12-29：未稅十階 + 還沒想好 */
export const BUDGET_TIER_IDS = [
  'undecided',
  'nt_u80',
  'nt_80_120',
  'nt_120_150',
  'nt_150_200',
  'nt_200_300',
  'nt_300_400',
  'nt_400_600',
  'nt_600_1000',
  'nt_1000_1500',
  'nt_over_1500',
] as const;

export type BudgetTierId = (typeof BUDGET_TIER_IDS)[number];

export const BUDGET_TIER_LABELS: Record<BudgetTierId, string> = {
  undecided: '還沒想好',
  nt_u80: '未滿 80 萬（未稅）',
  nt_80_120: '80–120 萬（未稅）',
  nt_120_150: '120–150 萬（未稅）',
  nt_150_200: '150–200 萬（未稅）',
  nt_200_300: '200–300 萬（未稅）',
  nt_300_400: '300–400 萬（未稅）',
  nt_400_600: '400–600 萬（未稅）',
  nt_600_1000: '600–1000 萬（未稅）',
  nt_1000_1500: '1000–1500 萬（未稅）',
  nt_over_1500: '1500 萬以上（未稅）',
};

export const HOUSE_TYPE_IDS = [
  'apt',
  'elevator_low',
  'elevator_high',
  'terrace',
  'commercial',
  'other',
] as const;

export const HOUSE_AGE_IDS = [
  'presale',
  'new',
  'under10',
  '11-20',
  '21-30',
  'over30',
] as const;

export const REGION_IDS = ['tainan', 'kaohsiung', 'chiayi', 'pingtung', 'other'] as const;

export const CONSULT_MODE_IDS = ['phone', 'line_text', 'visit', 'online_first'] as const;

export const START_WHEN_IDS = ['asap', '1-3m', '3-6m', '6-12m', 'explore'] as const;

export const PREFERRED_TIME_IDS = [
  'weekday_morning',
  'weekday_afternoon',
  'weekday_evening',
  'saturday_day',
  'line_text_first',
] as const;

export const SPACE_IDS = [
  'living',
  'kitchen',
  'master',
  'bedroom',
  'bath',
  'study',
  'entry',
  'whole',
] as const;

/** 測驗 house query → 表單 house_type */
export const QUIZ_HOUSE_TO_TYPE: Record<string, (typeof HOUSE_TYPE_IDS)[number]> = {
  new_building: 'elevator_low',
  new_build: 'elevator_low',
  elevator: 'elevator_low',
  highrise: 'elevator_high',
  high_rise: 'elevator_high',
  apartment: 'apt',
  apt: 'apt',
  terrace: 'terrace',
  townhouse: 'terrace',
  old_building: 'terrace',
  old_house: 'terrace',
  commercial: 'commercial',
  office: 'commercial',
};

/** 測驗 house=looking 等 → 屋齡／階段 */
export const QUIZ_HOUSE_TO_AGE: Record<string, (typeof HOUSE_AGE_IDS)[number]> = {
  looking: 'presale',
  looking_for: 'presale',
  presale: 'presale',
  new: 'new',
  new_building: 'new',
};

export const QUIZ_STYLE_LABELS: Record<string, string> = {
  nordic: '北歐簡約',
  modern: '現代簡約',
  japan: '日式禪風',
  wabi: '侘寂自然',
  industrial: '工業 Loft',
  classical: '古典歐式',
  luxury: '輕奢精品',
  warm: '溫馨木質',
  minimal: '極簡留白',
};

export const QUIZ_STORAGE_LABELS: Record<string, string> = {
  basic: '基本收納',
  more: '收納量偏大',
  heavy: '收納需求多',
  walk_in: '需要更衣室',
  entryway: '玄關收納優先',
  kids: '兒童房收納',
};

export const QUIZ_SPACE_LABELS: Record<string, string> = {
  living: '客廳餐廳',
  kitchen: '廚房',
  master: '主臥',
  bedroom: '臥室',
  bath: '衛浴',
  whole: '全室',
};

export const MAX_LEN = {
  name: 20,
  contact_value: 80,
  region_note: 80,
  house_type_other: 40,
  ping_shu: 20,
  budget_note: 120,
  style: 60,
  storage_needs: 120,
  usage_notes: 500,
  floor_plan_note: 200,
} as const;

export const WELCOME_LEAD =
  '感謝您聯繫添心設計。請留下稱呼與方便聯絡的方式；其餘需求可在下方選填區補充，顧問會依您勾選的時段與您聯繫。';

export const WELCOME_NOTE =
  '表單上的工程預算為未稅參考區間，實際費用將依現場、圖面與工程範圍報價；我們主要服務台南、高雄與嘉義以南，其他區域將依案件評估。';

/** 客戶可見文案勿出現（Dot L2 掃描） */
export const FORBIDDEN_CUSTOMER_COPY = [
  '免費丈量',
  '免費設計',
  '到府估價',
  '全省',
  '全台',
  '全台灣',
  'turnstile_required',
] as const;

/** 客戶可見文案（勿回傳內部 error code） */
export const CLIENT_ERROR_MESSAGES: Record<string, string> = {
  payload_too_large: '送出內容過多，請精簡後再試',
  invalid_json: '送出格式有誤，請重新整理頁面後再試',
  invalid_name: '請填寫稱呼（1–20 字）',
  invalid_contact_type: '請選擇電話或 LINE 聯絡方式',
  invalid_contact_value: '請填寫聯絡方式',
  invalid_phone: '手機號碼格式請再確認',
  invalid_line: 'LINE 名稱或 ID 請再確認',
  privacy_required: '請勾選個資同意後再送出',
  invalid_submission_id: '送出識別異常，請重新整理頁面',
  captcha_required: '請完成驗證後再送出',
  captcha_failed: '驗證未通過，請重新驗證後再送出',
  form_too_fast: '請稍候再送出（避免誤觸）',
  form_expired: '表單已逾時，請重新整理頁面',
  rate_limited: '送出次數過多，請稍後再試',
  duplicate_contact: '我們已收到您近期的諮詢，顧問會盡快與您聯繫',
  duplicate_submission: '這筆送出已登錄，請勿重複點選',
  storage_failed: '暫時無法登錄，請稍後再試或使用官方 LINE',
  spam_detected: '送出失敗，請再試一次',
  invalid_optional: '選填欄位內容請再確認',
};

export function isBudgetTierId(v: string): v is BudgetTierId {
  return (BUDGET_TIER_IDS as readonly string[]).includes(v);
}

export function labelForQuizField(key: string, raw: string): string {
  if (key === 'style') return QUIZ_STYLE_LABELS[raw] || raw;
  if (key === 'storage') return QUIZ_STORAGE_LABELS[raw] || raw;
  if (key === 'house') return QUIZ_HOUSE_TO_TYPE[raw] ? raw : raw;
  return raw;
}

export function sanitizeText(input: string, max: number): string {
  return input
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .replace(/<[^>]*>/g, '')
    .trim()
    .slice(0, max);
}