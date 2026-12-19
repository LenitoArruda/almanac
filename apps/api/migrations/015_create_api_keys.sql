-- Spec 025: API keys per account, an alternative to the session cookie (Authorization: Bearer).
-- The key itself is never stored: only its SHA-256 hash and a short hint for display.
CREATE TABLE IF NOT EXISTS api_keys (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  -- Trimmed and lower-cased, so names are unique per account regardless of case.
  name_normalized TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  -- e.g. 'alm_...Ab3f': safe to show, useless to authenticate.
  hint TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ NULL,
  expires_at TIMESTAMPTZ NULL,
  revoked_at TIMESTAMPTZ NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS api_keys_key_hash_uq ON api_keys (key_hash);
-- A revoked key frees its name.
CREATE UNIQUE INDEX IF NOT EXISTS api_keys_account_name_uq ON api_keys (account_id, name_normalized) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS api_keys_account_id_idx ON api_keys (account_id);
