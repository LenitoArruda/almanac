-- Spec 042: Personal AI (fixed agent). Additive only: nothing of the platform changes.

-- What the agent learned (preferences, patterns, facts, decisions). One account never reads another's.
CREATE TABLE IF NOT EXISTS personal_ai_memories (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('preference', 'pattern', 'fact', 'decision')),
  content TEXT NOT NULL,
  -- 'user' (asked to remember), 'agent' (decided to), 'pattern' (repeated requests)
  origin TEXT NOT NULL CHECK (origin IN ('user', 'agent', 'pattern')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS personal_ai_memories_account_idx ON personal_ai_memories (account_id, updated_at DESC);

-- Knowledge in chunks: the durable source of what is indexed in the vector database.
CREATE TABLE IF NOT EXISTS personal_ai_chunks (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  source TEXT NOT NULL,
  position INTEGER NOT NULL,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS personal_ai_chunks_account_idx ON personal_ai_chunks (account_id, created_at DESC);

-- Every operation of the agent on the database, the vector index, the web and its memory.
CREATE TABLE IF NOT EXISTS personal_ai_audit (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('ok', 'denied', 'error')),
  summary TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS personal_ai_audit_account_idx ON personal_ai_audit (account_id, created_at DESC);

-- Minimum usage signals to detect repeated requests (label + count), never the conversation.
CREATE TABLE IF NOT EXISTS personal_ai_signals (
  account_id UUID NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, label)
);

-- Database role of the agent: it can only read what is listed here and write in its own
-- per-account schema (`pai_<id>`, created on first use). Credentials and secrets are not listed,
-- so they are unreadable (deny by default); a new table must be added here on purpose.
-- The role has no password in this file: an operator makes it a login role (see ARCHITECTURE.md)
-- and points PERSONAL_AI_DATABASE_URL at it. Without CREATEROLE this block only warns.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'personal_ai_agent') THEN
    CREATE ROLE personal_ai_agent NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
  EXECUTE 'GRANT personal_ai_agent TO CURRENT_USER';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Personal AI: cannot create the personal_ai_agent role; database tools stay off.';
END
$$;

DO $$
DECLARE
  tbl TEXT;
  cols TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'personal_ai_agent') THEN
    RETURN;
  END IF;
  FOREACH tbl IN ARRAY ARRAY['agents', 'agent_runs', 'agent_memory_facts', 'accounts', 'api_keys'] LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN CONTINUE; END IF;
    SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO cols
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = tbl
        AND column_name NOT IN ('webhook_token', 'password_hash', 'key_hash', 'token_hash');
    EXECUTE format('REVOKE ALL ON public.%I FROM personal_ai_agent', tbl);
    EXECUTE format('GRANT SELECT (%s) ON public.%I TO personal_ai_agent', cols, tbl);
  END LOOP;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Personal AI: cannot grant to the personal_ai_agent role; database tools stay off.';
END
$$;
