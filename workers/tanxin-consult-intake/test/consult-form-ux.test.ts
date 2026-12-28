import { describe, expect, it } from 'vitest';
import {
  contactFieldLabel,
  isContactLabelVisiblyMarked,
  isSubmitSuccess,
  shouldShowSuccessScreen,
  successConsultationIdLine,
} from '../src/consult-form-ui';
import { formHtml } from '../src/preview-bundled';

describe('consult form UX (Chrome 實測後)', () => {
  it('contact label is visible (not honeypot-hidden)', () => {
    expect(isContactLabelVisiblyMarked(formHtml)).toBe(true);
    expect(formHtml).not.toMatch(/id="label-contact"[^>]*class="[^"]*tx-hp/);
    expect(formHtml).toContain('id="tx-success-receipt"');
    expect(contactFieldLabel('phone')).toBe('手機號碼');
    expect(contactFieldLabel('line')).toBe('LINE 名稱或 ID');
  });

  it('success screen logic treats HTTP 201 as success', () => {
    const body = { ok: true, consultation_id: 'TXC-20260101-001' };
    expect(isSubmitSuccess(201, body)).toBe(true);
    expect(isSubmitSuccess(200, body)).toBe(true);
    expect(isSubmitSuccess(400, body)).toBe(false);
    expect(shouldShowSuccessScreen(201, body)).toBe(true);
    expect(shouldShowSuccessScreen(201, { ok: false })).toBe(false);
    expect(successConsultationIdLine('TXC-20260101-001')).toBe('諮詢編號：TXC-20260101-001');
  });
});