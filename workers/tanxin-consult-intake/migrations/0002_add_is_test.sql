ALTER TABLE consultations ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_consultations_pending_prod
  ON consultations (created_at)
  WHERE notified_at IS NULL AND is_test = 0;