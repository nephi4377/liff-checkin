export function randomRowId(): string {
  return crypto.randomUUID();
}

/** Asia/Taipei calendar YYYYMMDD */
export function taipeiDayKey(now = new Date()): string {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(now).replace(/-/g, '');
}

/** Atomic daily sequence in D1; retries on UNIQUE conflict at insert. */
export async function nextConsultationId(db: D1Database, now = new Date()): Promise<string> {
  const dayKey = taipeiDayKey(now);
  const dayPrefix = `TXC-${dayKey}-`;

  for (let attempt = 0; attempt < 8; attempt++) {
    await db
      .prepare(
        `INSERT INTO consultation_id_seq (day_key, last_seq) VALUES (?, 0)
         ON CONFLICT(day_key) DO NOTHING`,
      )
      .bind(dayKey)
      .run();

    const bumped = await db
      .prepare(
        `UPDATE consultation_id_seq SET last_seq = last_seq + 1 WHERE day_key = ?
         RETURNING last_seq`,
      )
      .bind(dayKey)
      .first<{ last_seq: number }>();

    const seq = bumped?.last_seq;
    if (!seq || seq < 1) continue;

    const consultationId = `${dayPrefix}${String(seq).padStart(3, '0')}`;
    if (seq > 999) {
      return `${dayPrefix}${String(seq).padStart(4, '0')}`;
    }
    return consultationId;
  }

  throw new Error('consultation_id_alloc_failed');
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}