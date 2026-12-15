-- Spec 016: accounts, sessions and per-account ownership of agents.
CREATE TABLE IF NOT EXISTS accounts (
  id UUID PRIMARY KEY,
  -- Always stored trimmed and lower-cased, so the unique index is case-insensitive.
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  -- Vector database namespace of the account's /rag documents ('' = legacy default namespace).
  rag_namespace TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS accounts_email_uq ON accounts (email);

-- The cookie token is never stored: only its SHA-256 hash.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);
CREATE INDEX IF NOT EXISTS sessions_account_id_idx ON sessions (account_id);

-- NULL owner = data created before accounts existed; the first account adopts it.
ALTER TABLE agents ADD COLUMN IF NOT EXISTS owner_id UUID NULL REFERENCES accounts (id) ON DELETE CASCADE;

-- Agent names are unique per account (legacy agents stay unique among themselves).
DROP INDEX IF EXISTS agents_name_normalized_uq;
CREATE UNIQUE INDEX IF NOT EXISTS agents_owner_name_uq ON agents (owner_id, name_normalized) WHERE owner_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS agents_legacy_name_uq ON agents (name_normalized) WHERE owner_id IS NULL;
CREATE INDEX IF NOT EXISTS agents_owner_id_idx ON agents (owner_id);

-- Which account approved or rejected a pending run (spec 015 x spec 016).
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS decided_by UUID NULL;
