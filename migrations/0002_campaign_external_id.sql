ALTER TABLE campaigns ADD COLUMN external_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_campaigns_external_id
  ON campaigns(account_id, external_id)
  WHERE external_id IS NOT NULL;
