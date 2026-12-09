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

CREATE UNIQUE INDEX IF NOT EXISTS agents_name_normalized_uq ON agents (name_normalized);
CREATE UNIQUE INDEX IF NOT EXISTS agents_webhook_token_uq ON agents (webhook_token) WHERE webhook_token IS NOT NULL;
