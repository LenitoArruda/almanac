CREATE TABLE IF NOT EXISTS agents (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  name_normalized TEXT NOT NULL,
  description TEXT NULL,
  instructions TEXT NOT NULL,
  trigger JSONB NULL,
  webhook_token TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Name uniqueness is per account since spec 016 (migration 012); migrations are re-applied in
-- order, so this file must not recreate the old global index.
CREATE UNIQUE INDEX IF NOT EXISTS agents_webhook_token_uq ON agents (webhook_token) WHERE webhook_token IS NOT NULL;
