const SIGNATURE = '（官網自動通知）';

const REGION_LABELS: Record<string, string> = {
  tainan: '台南市',
  kaohsiung: '高雄市',
  chiayi: '嘉義市／縣',
  pingtung: '屏東縣',
  other: '其他縣市',
};

const BUDGET_LABELS: Record<string, string> = {
  lt80: '80 萬以下',
  '80-150': '80–150 萬',
  '150-250': '150–250 萬',
  '250-400': '250–400 萬',
  gt400: '400 萬以上',
};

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
  const budget = BUDGET_LABELS[budgetKey] || budgetKey;

  const lines = [
    `【官網新諮詢】${consultationId}`,
    `稱呼：${name}`,
    `聯絡：${ct} ${cv}`,
  ];
  if (region) lines.push(`區域：${region}`);
  if (budget) lines.push(`預算區間：${budget}`);
  lines.push(SIGNATURE);
  return lines.join('\n');
}