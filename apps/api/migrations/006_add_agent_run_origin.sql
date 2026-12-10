ALTER TABLE agent_runs
  ADD COLUMN IF NOT EXISTS origin_agent_id UUID NULL REFERENCES agents (id) ON DELETE SET NULL;

ALTER TABLE agent_runs DROP CONSTRAINT IF EXISTS agent_runs_source_check;
ALTER TABLE agent_runs
  ADD CONSTRAINT agent_runs_source_check CHECK (source IN ('manual', 'webhook', 'cron', 'agent'));
