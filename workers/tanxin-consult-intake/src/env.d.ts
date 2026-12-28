interface Env {
  DB: D1Database;
  TURNSTILE_SECRET_KEY?: string;
  /** Set to "1" in local/test to skip Turnstile HTTP verify */
  TURNSTILE_BYPASS?: string;
  INTERNAL_API_TOKEN: string;
  ALLOWED_ORIGIN: string;
  /** Optional: Google Sheets webhook or Apps Script URL (stub in Phase 1) */
  SHEETS_SYNC_URL?: string;
}