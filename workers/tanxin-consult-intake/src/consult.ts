import { corsHeaders, jsonResponse } from './cors';
import { nextConsultationId, randomUuid, sha256Hex } from './id';
import { checkIpRateLimit, isDuplicateContact } from './rate-limit';
import { syncConsultationToSheets } from './sheets';
import { verifyTurnstile } from './turnstile';
import { normalizeContact, parseConsultBody, validateFormTiming } from './validation';

export async function handleConsultPost(request: Request, env: Env): Promise<Response> {
  const origin = request.headers.get('Origin');
  const cors = corsHeaders(origin, env.ALLOWED_ORIGIN);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown';
  const ua = request.headers.get('User-Agent') || '';

  const raw = await request.text();
  const parsed = parseConsultBody(raw);
  if (!parsed.ok) {
    return jsonResponse({ ok: false, error: parsed.error }, 400, cors);
  }
  const body = parsed.data;

  const timingErr = validateFormTiming(body.form_started_at);
  if (timingErr) {
    return jsonResponse({ ok: false, error: timingErr }, 400, cors);
  }

  const turnstileOk = await verifyTurnstile(
    body.turnstile_token,
    env.TURNSTILE_SECRET_KEY,
    ip === 'unknown' ? null : ip,
    env.TURNSTILE_BYPASS,
  );
  if (!turnstileOk) {
    return jsonResponse({ ok: false, error: 'turnstile_failed' }, 403, cors);
  }

  const ipAllowed = await checkIpRateLimit(env.DB, ip);
  if (!ipAllowed) {
    return jsonResponse({ ok: false, error: 'rate_limited' }, 429, cors);
  }

  const contactNorm = normalizeContact(body.contact_type, body.contact_value);
  const contactHash = await sha256Hex(`${body.contact_type}:${contactNorm}`);

  if (await isDuplicateContact(env.DB, contactHash)) {
    return jsonResponse({ ok: false, error: 'duplicate_contact' }, 409, cors);
  }

  const existingSubmission = await env.DB.prepare(
    'SELECT 1 FROM consultations WHERE submission_id = ? LIMIT 1',
  )
    .bind(body.submission_id)
    .first();
  if (existingSubmission) {
    return jsonResponse({ ok: false, error: 'duplicate_submission' }, 409, cors);
  }

  const consultationId = await nextConsultationId(env.DB);
  const rowId = randomUuid();
  const createdAt = new Date().toISOString();

  const storedPayload = {
    ...body,
    turnstile_token: '[redacted]',
    client_meta: { ip, ua: ua.slice(0, 300) },
  };

  try {
    await env.DB.prepare(
      `INSERT INTO consultations
        (id, consultation_id, submission_id, payload_json, contact_hash, client_ip, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        rowId,
        consultationId,
        body.submission_id,
        JSON.stringify(storedPayload),
        contactHash,
        ip,
        ua.slice(0, 500),
        createdAt,
      )
      .run();
  } catch (e) {
    console.error('d1_insert_failed', e);
    return jsonResponse({ ok: false, error: 'storage_failed' }, 500, cors);
  }

  void syncConsultationToSheets(env, consultationId, {
    created_at: createdAt,
    payload: storedPayload,
  }).then(async (sync) => {
    if (sync.ok && !sync.skipped) {
      await env.DB.prepare('UPDATE consultations SET sheets_synced = 1 WHERE id = ?')
        .bind(rowId)
        .run();
    }
  });

  return jsonResponse({ ok: true, consultation_id: consultationId }, 200, cors);
}