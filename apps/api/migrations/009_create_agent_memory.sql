CREATE TABLE IF NOT EXISTS agent_memory_facts (
  agent_id UUID NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (agent_id, key)
);

CREATE INDEX IF NOT EXISTS agent_memory_facts_agent_updated_idx ON agent_memory_facts (agent_id, updated_at DESC);
