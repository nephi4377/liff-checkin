import {
  BUDGET_TIER_LABELS,
  type BudgetTierId,
  QUIZ_STORAGE_LABELS,
  QUIZ_STYLE_LABELS,
  isBudgetTierId,
} from './consult-catalog';

const SIGNATURE = '（官網自動通知）';

const REGION_LABELS: Record<string, string> = {
  tainan: '台南市',
  kaohsiung: '高雄市',
  chiayi: '嘉義市／縣',
  pingtung: '屏東縣',
  other: '其他縣市',
};

const HOUSE_TYPE_LABELS: Record<string, string> = {
  apt: '公寓／華廈（無電梯）',
  elevator_low: '電梯華廈（10 樓以下）',
  elevator_high: '電梯大樓（11 樓以上）',
  terrace: '透天住宅',
  commercial: '商業空間',
  other: '其他',
};

function quizLines(quiz: Record<string, unknown> | undefined): string[] {
  if (!quiz) return [];
  const out: string[] = [];
  const house = String(quiz.house ?? '');
  if (house) out.push(`測驗屋型：${house}`);
  const styleKey = String(quiz.style ?? '');
  if (styleKey) out.push(`風格：${QUIZ_STYLE_LABELS[styleKey] || styleKey}`);
  const storageKey = String(quiz.storage ?? '');
  if (storageKey) out.push(`收納：${QUIZ_STORAGE_LABELS[storageKey] || storageKey}`);
  return out;
}

export function formatLineMessagePreview(
  consultationId: string,
  payload: Record<string, unknown>,
): string {
  const name = String(payload.name ?? '');
  const ct = String(payload.contact_type ?? '');
  const cv = String(payload.contact_value ?? '');
  const regionKey = String(payload.region ?? '');
  const region =
    REGION_LABELS[regionKey] || String(payload.region_note ?? '') || regionKey;

  const budgetKey = String(payload.budget_tier ?? '');
  let budget = '';
  if (budgetKey && isBudgetTierId(budgetKey)) {
    budget = BUDGET_TIER_LABELS[budgetKey as BudgetTierId];
  } else if (budgetKey) {
    budget = budgetKey;
  }

  const houseType = String(payload.house_type ?? '');
  const houseLabel = HOUSE_TYPE_LABELS[houseType] || houseType;

  const lines = [
    `【官網新諮詢】${consultationId}`,
    `稱呼：${name}`,
    `聯絡：${ct} ${cv}`,
  ];
  if (region) lines.push(`區域：${region}`);
  if (houseLabel) lines.push(`屋種：${houseLabel}`);
  if (budget) lines.push(`預算區間：${budget}`);
  const styleText = String(payload.style ?? '');
  if (styleText) lines.push(`風格：${styleText}`);
  const storageText = String(payload.storage_needs ?? '');
  if (storageText) lines.push(`收納：${storageText}`);

  const quiz = payload.quiz as Record<string, unknown> | undefined;
  quizLines(quiz).forEach((l) => lines.push(l));

  lines.push(SIGNATURE);
  return lines.join('\n');
}