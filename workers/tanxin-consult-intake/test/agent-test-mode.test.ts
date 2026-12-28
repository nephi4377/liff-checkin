import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';

const API = 'https://example.com';

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    submission_id: crypto.randomUUID(),
    turnstile_token: '',
    form_started_at: Date.now() - 5000,
    name: '測試員',
    contact_type: 'phone',
    contact_value: '0900111222',
    privacy_agreed: true,
    ...overrides,
  };
}

describe('tanxin-consult-intake agent test mode', () => {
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

  it('GET /health exposes agent_test_mode', async () => {
    const res = await SELF.fetch(`${API}/health`);
    const json = (await res.json()) as { ok: boolean; agent_test_mode?: boolean };
    expect(json.ok).toBe(true);
    expect(json.agent_test_mode).toBe(true);
  });

  it('GET /preview serves form assets', async () => {
    const html = await SELF.fetch(`${API}/preview`);
    expect(html.status).toBe(200);
    expect(html.headers.get('content-type')).toContain('text/html');
    const text = await html.text();
    expect(text).toContain('tx-consult-form');
    expect(text).toContain('/preview/consult-form.js');
    expect(text).toContain('agentTestAuto: true');

    const css = await SELF.fetch(`${API}/preview/consult-form.css`);
    expect(css.status).toBe(200);
    const js = await SELF.fetch(`${API}/preview/consult-form.js`);
    expect(js.status).toBe(200);
  });

  it('POST /consult with X-Agent-Test writes is_test and skips TX03 pending', async () => {
    const res = await SELF.fetch(`${API}/consult`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Agent-Test': '1',
        Origin: 'https://tanxin.space',
      },
      body: JSON.stringify(validBody()),
    });
    expect(res.status).toBe(201);
    const json = (await res.json()) as {
      ok: boolean;
      consultation_id: string;
      is_test: boolean;
      external_send_intercepted: boolean;
      line_message_preview: string;
    };
    expect(json.ok).toBe(true);
    expect(json.is_test).toBe(true);
    expect(json.external_send_intercepted).toBe(true);
    expect(json.line_message_preview).toContain('【官網新諮詢】');
    expect(json.line_message_preview).toContain(json.consultation_id);

    const pendingRes = await SELF.fetch(`${API}/internal/pending`, {
      headers: { Authorization: 'Bearer test-internal-token' },
    });
    const pending = (await pendingRes.json()) as { pending: { consultation_id: string }[] };
    expect(pending.pending.some((p) => p.consultation_id === json.consultation_id)).toBe(false);

    const detail = await SELF.fetch(
      `${API}/internal/test-submissions/${encodeURIComponent(json.consultation_id)}`,
      { headers: { Authorization: 'Bearer test-internal-token' } },
    );
    expect(detail.status).toBe(200);
    const detailJson = (await detail.json()) as { is_test: boolean };
    expect(detailJson.is_test).toBe(true);
  });
});