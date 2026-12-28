const HOUR_MS = 60 * 60 * 1000;
const HOUR_LIMIT = 30;
const MINUTE_MS = 60 * 1000;
const MINUTE_LIMIT = 6;

export async function checkIpRateLimit(db: D1Database, ip: string): Promise<boolean> {
  const now = Date.now();
  const hourKey = `ip:${ip}:h`;
  const minKey = `ip:${ip}:m`;

  const hourOk = await bumpBucket(db, hourKey, now, HOUR_MS, HOUR_LIMIT);
  if (!hourOk) return false;
  const minOk = await bumpBucket(db, minKey, now, MINUTE_MS, MINUTE_LIMIT);
  return minOk;
}

async function bumpBucket(
  db: D1Database,
  bucketKey: string,
  now: number,
  windowMs: number,
  limit: number,
): Promise<boolean> {
  const row = await db
    .prepare('SELECT window_start, hit_count FROM rate_limit_buckets WHERE bucket_key = ?')
    .bind(bucketKey)
    .first<{ window_start: number; hit_count: number }>();

  if (!row || now - row.window_start >= windowMs) {
    await db
      .prepare(
        `INSERT INTO rate_limit_buckets (bucket_key, window_start, hit_count)
         VALUES (?, ?, 1)
         ON CONFLICT(bucket_key) DO UPDATE SET window_start = excluded.window_start, hit_count = 1`,
      )
      .bind(bucketKey, now)
      .run();
    return true;
  }

  if (row.hit_count >= limit) return false;

  await db
    .prepare('UPDATE rate_limit_buckets SET hit_count = hit_count + 1 WHERE bucket_key = ?')
    .bind(bucketKey)
    .run();
  return true;
}

/** Same normalized contact within 24h */
export async function isDuplicateContact(
  db: D1Database,
  contactHash: string,
): Promise<boolean> {
  const since = new Date(Date.now() - 24 * HOUR_MS).toISOString();
  const row = await db
    .prepare(
      `SELECT 1 FROM consultations
       WHERE contact_hash = ? AND created_at >= ?
       LIMIT 1`,
    )
    .bind(contactHash, since)
    .first();
  return Boolean(row);
}