-- Spec 040: runs started from the chat page carry the source `chat`.
ALTER TABLE agent_runs DROP CONSTRAINT IF EXISTS agent_runs_source_check;
ALTER TABLE agent_runs
  ADD CONSTRAINT agent_runs_source_check CHECK (source IN ('manual', 'webhook', 'cron', 'agent', 'chat'));
