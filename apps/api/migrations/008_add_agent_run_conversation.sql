ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS conversation_id UUID NULL;
CREATE INDEX IF NOT EXISTS agent_runs_conversation_idx ON agent_runs (conversation_id) WHERE conversation_id IS NOT NULL;
