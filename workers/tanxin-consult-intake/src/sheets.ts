/** Phase 1 stub: enqueue RAW row sync to Google Sheets via optional webhook. */
export async function syncConsultationToSheets(
  env: Env,
  consultationId: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  if (!env.SHEETS_SYNC_URL) {
    return { ok: true, skipped: true };
  }
  try {
    const res = await fetch(env.SHEETS_SYNC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'web_consultation_raw',
        consultation_id: consultationId,
        ...payload,
      }),
    });
    if (!res.ok) {
      return { ok: false, error: `sheets_http_${res.status}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'sheets_error' };
  }
}