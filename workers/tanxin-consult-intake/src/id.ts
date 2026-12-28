/** Public id: TXC-YYYYMMDD-NNN (NNN daily sequence, zero-padded) */
export async function nextConsultationId(db: D1Database, now = new Date()): Promise<string> {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const dayPrefix = `TXC-${y}${m}${d}-`;

  const row = await db
    .prepare(
      `SELECT consultation_id FROM consultations
       WHERE consultation_id LIKE ?
       ORDER BY consultation_id DESC
       LIMIT 1`,
    )
    .bind(`${dayPrefix}%`)
    .first<{ consultation_id: string }>();

  let seq = 1;
  if (row?.consultation_id) {
    const tail = row.consultation_id.slice(dayPrefix.length);
    const n = parseInt(tail, 10);
    if (!Number.isNaN(n)) seq = n + 1;
  }
  return `${dayPrefix}${String(seq).padStart(3, '0')}`;
}

export function randomUuid(): string {
  return crypto.randomUUID();
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}