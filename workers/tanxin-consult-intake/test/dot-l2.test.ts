import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { FORBIDDEN_CUSTOMER_COPY } from '../src/consult-catalog';
import { taipeiDayKey } from '../src/id';
import { formHtml } from '../src/preview-bundled';
import { parseConsultBody } from '../src/validation';

const API = 'https://example.com';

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

describe('Dot L2 regression', () => {
  beforeAll(async () => {
    await ensureTables();
  });

  it('customer HTML avoids forbidden copy', () => {
    const html = formHtml;
    for (const phrase of FORBIDDEN_CUSTOMER_COPY) {
      expect(html).not.toContain(phrase);
    }
    expect(html).toContain('感謝您聯繫添心設計');
  });

  it('taipeiDayKey uses Asia/Taipei calendar', () => {
    const key = taipeiDayKey(new Date('2025-12-31T18:00:00.000Z'));
    expect(key).toBe('20260101');
  });

  it('rejects invalid budget tier and bad optional arrays', () => {
    const base = {
      submission_id: 'sub-dot-l2-00123456',
      turnstile_token: 't',
      form_started_at: Date.now(),
      name: '張三',
      contact_type: 'phone',
      contact_value: '0911222333',
      privacy_agreed: true,
    };
    const badBudget = parseConsultBody(JSON.stringify({ ...base, budget_tier: 'lt80' }));
    expect(badBudget.ok).toBe(false);
    const badTimes = parseConsultBody(
      JSON.stringify({ ...base, submission_id: 'sub-dot-l2-00123457', preferred_times: ['not_a_slot'] }),
    );
    expect(badTimes.ok).toBe(false);
    const good = parseConsultBody(
      JSON.stringify({ ...base, submission_id: 'sub-dot-l2-00123458', budget_tier: 'nt_80_120' }),
    );
    expect(good.ok).toBe(true);
  });

  it('allocates unique consultation ids under concurrency', async () => {
    const { nextConsultationId } = await import('../src/id');
    const ids = await Promise.all(
      Array.from({ length: 12 }, () => nextConsultationId(env.DB)),
    );
    expect(new Set(ids).size).toBe(ids.length);
    ids.forEach((id) => expect(id).toMatch(/^TXC-\d{8}-\d{3,}$/));
  });

  it('POST /consult returns client message not turnstile codes', async () => {
    const res = await SELF.fetch(`${API}/consult`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://tanxin.space' },
      body: JSON.stringify({
        submission_id: crypto.randomUUID(),
        turnstile_token: '',
        form_started_at: Date.now() - 5000,
        name: '測',
        contact_type: 'phone',
        contact_value: '0912000111',
        privacy_agreed: true,
      }),
    });
    expect(res.status).toBe(400);
    const json = (await res.json()) as { message?: string; error?: string };
    expect(json.message).toBeTruthy();
    expect(json.error).toBeUndefined();
    expect(String(json.message)).not.toContain('turnstile');
  });
});