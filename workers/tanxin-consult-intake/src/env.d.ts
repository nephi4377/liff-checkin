interface Env {
  DB: D1Database;
  TURNSTILE_SECRET_KEY?: string;
  /** Set to "1" in local/test to skip Turnstile HTTP verify */
  TURNSTILE_BYPASS?: string;
  /** Default "0". When "1", enables /preview and agent test consult channel. */
  AGENT_TEST_MODE?: string;
  /** ISO 8601; after this, /preview and test endpoints return 403/404 */
  TEST_CHANNEL_EXPIRES_AT?: string;
  INTERNAL_API_TOKEN: string;
  ALLOWED_ORIGIN: string;
  /** Optional: Google Sheets webhook or Apps Script URL (stub in Phase 1) */
  SHEETS_SYNC_URL?: string;
}
