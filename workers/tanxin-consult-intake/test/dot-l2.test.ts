import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  BUDGET_TIER_IDS,
  BUDGET_TIER_LABELS,
  displayStyleOrStorageList,
  FORBIDDEN_CUSTOMER_COPY,
  WELCOME_LEAD,
  quizFieldDisplay,
} from '../src/consult-catalog';
import { taipeiDayKey } from '../src/id';
import { formatLineMessagePreview } from '../src/line-preview';
import { formHtml } from '../src/preview-bundled';
import { parseConsultBody } from '../src/validation';

const API = 'https://example.com';
const HEADERS = {
  'Content-Type': 'application/json',
  Origin: 'https://tanxin.space',
};

async function ensureTables() {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS consultations (
      id TEXT PRIMARY KEY NOT NULL,
      consultation_id TEXT NOT NULL UNIQUE,
      submission_id TEXT NOT NULL UNIQUE,
      payload_json TEXT NOT NULL,
      contact_hash TEXT NOT NULL,
      client_ip TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL,
      notified_at TEXT,
      sheets_synced INTEGER NOT NULL DEFAULT 0,
      is_test INTEGER NOT NULL DEFAULT 0
    )`,
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS rate_limit_buckets (
      bucket_key TEXT PRIMARY KEY NOT NULL,
      window_start INTEGER NOT NULL,
      hit_count INTEGER NOT NULL DEFAULT 0
    )`,
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS consultation_id_seq (
      day_key TEXT PRIMARY KEY NOT NULL,
      last_seq INTEGER NOT NULL DEFAULT 0
    )`,
  ).run();
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    submission_id: crypto.randomUUID(),
    turnstile_token: 'test-token',
    form_started_at: Date.now() - 5000,
    name: '王先生',
    contact_type: 'phone',
    contact_value: '0912345678',
    privacy_agreed: true,
    ...overrides,
  };
}

describe('Dot L2 / 小介驗收', () => {
  beforeAll(async () => {
    await ensureTables();
  });

  it('1: budget ten tiers unified in catalog and HTML', () => {
    expect(BUDGET_TIER_IDS).toHaveLength(10);
    expect(BUDGET_TIER_IDS).toContain('under_20');
    expect(BUDGET_TIER_IDS).toContain('unsure');
    expect(BUDGET_TIER_LABELS.unsure).toBe('還沒想好');
    for (const id of BUDGET_TIER_IDS) {
      expect(formHtml).toContain(`value="${id}"`);
      expect(formHtml).toContain(BUDGET_TIER_LABELS[id]);
    }
    expect(formHtml).not.toContain('nt_u80');
    expect(formHtml).not.toContain('未滿 80 萬');
  });

  it('2: welcome copy verbatim and forbidden scan', () => {
    expect(WELCOME_LEAD).toBe(
      '歡迎預約裝修諮詢；丈量、設計及估價依案件需求另行確認。服務以台南、高雄、嘉義以南為主，其他地區個案評估。',
    );
    expect(formHtml).toContain(WELCOME_LEAD);
    for (const phrase of FORBIDDEN_CUSTOMER_COPY) {
      expect(formHtml).not.toContain(phrase);
    }
  });

  it('3: quiz labels Traditional Chinese in preview text', () => {
    expect(quizFieldDisplay('house', 'townhouse')).toBe('透天');
    expect(quizFieldDisplay('style', 'warm')).toBe('溫潤暖調');
    expect(quizFieldDisplay('storage', 'closed')).toBe('隱藏門片收納');
    expect(quizFieldDisplay('storage', 'robot')).toBe('掃地機器人歸位');
    expect(displayStyleOrStorageList('closed,robot', 'storage')).toBe(
      '隱藏門片收納、掃地機器人歸位',
    );
    expect(quizFieldDisplay('storage', 'closed,robot')).toBe('隱藏門片收納、掃地機器人歸位');

    const preview = formatLineMessagePreview('TXC-20260101-001', {
      name: '李小姐',
      contact_type: 'phone',
      contact_value: '0911111111',
      budget_tier: '80_100',
      region: 'tainan',
      quiz: { house: 'townhouse', style: 'warm', storage: 'closed,robot' },
    });
    expect(preview).toContain('聯絡：電話 0911111111');
    expect(preview).toContain('預算區間：80–100 萬（未稅）');
    expect(preview).toContain('測驗屋型：透天');
    expect(preview).toContain('溫潤暖調');
    expect(preview).toContain('測驗收納：隱藏門片收納、掃地機器人歸位');
    expect(preview).not.toMatch(/\bphone\b/i);
    expect(preview).not.toContain('townhouse');
    expect(preview).not.toContain('closed,robot');
  });

  it('4a: POST /consult success returns 201', async () => {
    const res = await SELF.fetch(`${API}/consult`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify(validBody({ contact_value: '0922111222' })),
    });
    expect(res.status).toBe(201);
    const json = (await res.json()) as { ok: boolean; consultation_id: string };
    expect(json.ok).toBe(true);
    expect(json.consultation_id).toMatch(/^TXC-/);
  });

  it('4b: invalid optional → 400 + friendly message (no error code)', async () => {
    const badEnum = await SELF.fetch(`${API}/consult`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify(validBody({ house_type: 'castle' })),
    });
    expect(badEnum.status).toBe(400);
    const enumJson = (await badEnum.json()) as { message?: string; error?: string };
    expect(enumJson.message).toBe('選填欄位內容請再確認');
    expect(enumJson.error).toBeUndefined();

    const overLen = parseConsultBody(
      JSON.stringify({
        ...validBody(),
        usage_notes: 'x'.repeat(501),
      }),
    );
    expect(overLen.ok).toBe(false);
    if (!overLen.ok) {
      expect(overLen.error).toBe('invalid_optional_length');
    }

    const badBudget = parseConsultBody(JSON.stringify({ ...validBody(), budget_tier: 'nt_80_120' }));
    expect(badBudget.ok).toBe(false);

    const captcha = await SELF.fetch(`${API}/consult`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify(validBody({ turnstile_token: '' })),
    });
    expect(captcha.status).toBe(400);
    const capJson = (await captcha.json()) as { message?: string };
    expect(capJson.message).toContain('驗證');
    expect(JSON.stringify(capJson)).not.toMatch(/turnstile_required/i);
  });

  it('taipeiDayKey uses Asia/Taipei calendar', () => {
    const key = taipeiDayKey(new Date('2025-12-31T18:00:00.000Z'));
    expect(key).toBe('20260101');
  });

  it('allocates unique consultation ids under concurrency', async () => {
    const { nextConsultationId } = await import('../src/id');
    const ids = await Promise.all(Array.from({ length: 12 }, () => nextConsultationId(env.DB)));
    expect(new Set(ids).size).toBe(ids.length);
  });
});