/** 官網諮詢表單 UX 邏輯（vitest；與 deliverables/consult-form.js 對齊） */

export type ContactChannel = 'phone' | 'line';

export function contactFieldLabel(channel: ContactChannel): string {
  return channel === 'phone' ? '手機號碼' : 'LINE 名稱或 ID';
}

export function isSubmitSuccess(
  status: number,
  body: { ok?: boolean; consultation_id?: string } | null | undefined,
): boolean {
  if (!body?.ok || !body.consultation_id) return false;
  return status === 201 || status === 200;
}

export function shouldShowSuccessScreen(
  status: number,
  body: { ok?: boolean; consultation_id?: string } | null | undefined,
): boolean {
  return isSubmitSuccess(status, body);
}

export function successConsultationIdLine(consultationId: string): string {
  return `諮詢編號：${consultationId}`;
}

/** 聯絡欄 label 不得使用蜜罐隱藏 class */
export function isContactLabelVisiblyMarked(html: string): boolean {
  const idMark = 'id="label-contact"';
  if (!html.includes(idMark)) return false;
  const idx = html.indexOf(idMark);
  const start = html.lastIndexOf('<label', idx);
  const end = html.indexOf('>', idx);
  if (start === -1 || end === -1) return false;
  const tag = html.slice(start, end + 1);
  if (/\btx-hp\b/.test(tag) || /\btx-honeypot\b/.test(tag)) return false;
  return true;
}