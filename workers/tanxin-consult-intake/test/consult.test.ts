import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';

const API = 'https://example.com';
const HEADERS = {
  'Content-Type': 'application/json',
  Origin: 'https://tanxin.space',
};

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

describe('tanxin-consult-intake', () => {
  beforeAll(async () => {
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
  });

  it('POST /consult creates TXC id', async () => {
    const res = await SELF.fetch(`${API}/consult`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify(validBody()),
    });
    expect(res.status).toBe(201);
    const json = (await res.json()) as { ok: boolean; consultation_id: string };
    expect(json.ok).toBe(true);
    expect(json.consultation_id).toMatch(/^TXC-\d{8}-\d{3}$/);
  });

  it('rejects honeypot', async () => {
    const res = await SELF.fetch(`${API}/consult`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify(validBody({ website: 'spam' })),
    });
    expect(res.status).toBe(400);
  });

  it('internal pending + ack flow', async () => {
    const create = await SELF.fetch(`${API}/consult`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify(validBody({ contact_value: '0922333444' })),
    });
    const created = (await create.json()) as { consultation_id: string };

    const pendingRes = await SELF.fetch(`${API}/internal/pending`, {
      headers: { Authorization: 'Bearer test-internal-token' },
    });
    expect(pendingRes.status).toBe(200);
    const pending = (await pendingRes.json()) as { pending: { consultation_id: string }[] };
    expect(pending.pending.some((p) => p.consultation_id === created.consultation_id)).toBe(true);

    const ackRes = await SELF.fetch(`${API}/internal/ack`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-internal-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ consultation_id: created.consultation_id }),
    });
    expect(ackRes.status).toBe(200);

    const pendingAgain = await SELF.fetch(`${API}/internal/pending`, {
      headers: { Authorization: 'Bearer test-internal-token' },
    });
    const pending2 = (await pendingAgain.json()) as { pending: { consultation_id: string }[] };
    expect(pending2.pending.some((p) => p.consultation_id === created.consultation_id)).toBe(false);
  });

  it('agent test channel unavailable when AGENT_TEST_MODE=0', async () => {
    const preview = await SELF.fetch(`${API}/preview`);
    expect(preview.status).toBe(404);

    const testGet = await SELF.fetch(`${API}/internal/test-submissions/TXC-20260101-001`, {
      headers: { Authorization: 'Bearer test-internal-token' },
    });
    expect(testGet.status).toBe(404);

    const res = await SELF.fetch(`${API}/consult`, {
      method: 'POST',
      headers: { ...HEADERS, 'X-Agent-Test': '1' },
      body: JSON.stringify(validBody({ contact_value: '0933444555' })),
    });
    expect(res.status).toBe(201);
    const json = (await res.json()) as { is_test?: boolean };
    expect(json.is_test).toBeUndefined();
  });

  it('parseConsultBody validation unit', async () => {
    const { parseConsultBody } = await import('../src/validation');
    const bad = parseConsultBody(JSON.stringify({ name: '' }));
    expect(bad.ok).toBe(false);
    const good = parseConsultBody(
      JSON.stringify({
        submission_id: 'valid-sub-01',
        turnstile_token: 't',
        form_started_at: Date.now(),
        name: '李小姐',
        contact_type: 'line',
        contact_value: '@abc',
        privacy_agreed: true,
      }),
    );
    expect(good.ok).toBe(true);
  });
});