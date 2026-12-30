import { isAgentTestModeEnabled } from './agent-test';
import { jsonResponse } from './cors';
import { formatLineMessagePreview } from './line-preview';

function authorizeInternal(request: Request, env: Env): boolean {
  const header = request.headers.get('Authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  return Boolean(env.INTERNAL_API_TOKEN && token === env.INTERNAL_API_TOKEN);
}

export async function handleInternalPending(request: Request, env: Env): Promise<Response> {
  if (!authorizeInternal(request, env)) {
    return jsonResponse({ ok: false, error: 'unauthorized' }, 401);
  }

  const url = new URL(request.url);
  const limit = Math.min(50, Math.max(1, parseInt(url.searchParams.get('limit') || '20', 10) || 20));

  const rows = await env.DB.prepare(
    `SELECT consultation_id, payload_json, created_at
     FROM consultations
     WHERE notified_at IS NULL AND is_test = 0
     ORDER BY created_at ASC
     LIMIT ?`,
  )
    .bind(limit)
    .all<{ consultation_id: string; payload_json: string; created_at: string }>();

  const items = (rows.results || []).map((row) => {
    let payload: unknown = {};
    try {
      payload = JSON.parse(row.payload_json);
    } catch {
      payload = {};
    }
    return {
      consultation_id: row.consultation_id,
      created_at: row.created_at,
      payload,
    };
  });

  return jsonResponse({ ok: true, pending: items }, 200);
}

export async function handleInternalAck(request: Request, env: Env): Promise<Response> {
  if (!authorizeInternal(request, env)) {
    return jsonResponse({ ok: false, error: 'unauthorized' }, 401);
  }

  let body: { consultation_id?: string };
  try {
    body = (await request.json()) as { consultation_id?: string };
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_json' }, 400);
  }

  const id = typeof body.consultation_id === 'string' ? body.consultation_id.trim() : '';
  if (!id || !/^TXC-\d{8}-\d{3}$/.test(id)) {
    return jsonResponse({ ok: false, error: 'invalid_consultation_id' }, 400);
  }

  const notifiedAt = new Date().toISOString();
  const result = await env.DB.prepare(
    `UPDATE consultations SET notified_at = ?
     WHERE consultation_id = ? AND notified_at IS NULL AND is_test = 0`,
  )
    .bind(notifiedAt, id)
    .run();

  if (!result.meta.changes) {
    return jsonResponse({ ok: false, error: 'not_found_or_already_acked' }, 404);
  }

  return jsonResponse({ ok: true, consultation_id: id, notified_at: notifiedAt }, 200);
}

export async function handleInternalTestSubmission(
  request: Request,
  env: Env,
  consultationId: string,
): Promise<Response> {
  if (!isAgentTestModeEnabled(env)) {
    return jsonResponse({ ok: false, error: 'not_found' }, 404);
  }
  if (!authorizeInternal(request, env)) {
    return jsonResponse({ ok: false, error: 'unauthorized' }, 401);
  }
  if (request.method !== 'GET') {
    return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405);
  }

  const id = consultationId.trim();
  if (!id || !/^TXC-\d{8}-\d{3}$/.test(id)) {
    return jsonResponse({ ok: false, error: 'invalid_consultation_id' }, 400);
  }

  const row = await env.DB.prepare(
    `SELECT consultation_id, payload_json, created_at, is_test, notified_at, sheets_synced
     FROM consultations WHERE consultation_id = ? LIMIT 1`,
  )
    .bind(id)
    .first<{
      consultation_id: string;
      payload_json: string;
      created_at: string;
      is_test: number;
      notified_at: string | null;
      sheets_synced: number;
    }>();

  if (!row || row.is_test !== 1) {
    return jsonResponse({ ok: false, error: 'not_found' }, 404);
  }

  let payload: unknown = {};
  try {
    payload = JSON.parse(row.payload_json);
  } catch {
    payload = {};
  }

  return jsonResponse(
    {
      ok: true,
      consultation_id: row.consultation_id,
      created_at: row.created_at,
      is_test: true,
      notified_at: row.notified_at,
      sheets_synced: row.sheets_synced,
      payload,
      line_message_preview: formatLineMessagePreview(
        row.consultation_id,
        (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>,
      ),
    },
    200,
  );
}