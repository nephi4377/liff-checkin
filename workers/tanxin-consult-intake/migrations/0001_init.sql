CREATE TABLE IF NOT EXISTS consultations (
  id TEXT PRIMARY KEY NOT NULL,
  consultation_id TEXT NOT NULL UNIQUE,
  submission_id TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  contact_hash TEXT NOT NULL,
  client_ip TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL,
  notified_at TEXT,
  sheets_synced INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_consultations_pending
  ON consultations (created_at)
  WHERE notified_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_consultations_contact_recent
  ON consultations (contact_hash, created_at);

CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  bucket_key TEXT PRIMARY KEY NOT NULL,
  window_start INTEGER NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 0
);