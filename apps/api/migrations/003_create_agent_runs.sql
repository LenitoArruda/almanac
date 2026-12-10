CREATE TABLE IF NOT EXISTS agent_runs (
  id UUID PRIMARY KEY,
  agent_id UUID NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK (source IN ('manual', 'webhook', 'cron')),
  status TEXT NOT NULL CHECK (status IN ('succeeded', 'failed')),
  input TEXT NOT NULL,
  output TEXT NULL,
  error TEXT NULL,
  duration_ms INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS agent_runs_agent_created_idx ON agent_runs (agent_id, created_at DESC);
