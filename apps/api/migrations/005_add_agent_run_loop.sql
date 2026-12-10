ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS objective TEXT NULL;
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS state TEXT NULL;
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS iterations INTEGER NULL;
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS transitions JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE agent_runs DROP CONSTRAINT IF EXISTS agent_runs_status_check;
ALTER TABLE agent_runs
  ADD CONSTRAINT agent_runs_status_check CHECK (status IN ('running', 'succeeded', 'failed'));

ALTER TABLE agent_runs DROP CONSTRAINT IF EXISTS agent_runs_state_check;
ALTER TABLE agent_runs
  ADD CONSTRAINT agent_runs_state_check CHECK (
    state IS NULL OR state IN (
      'perceiving', 'reasoning', 'acting', 'observing', 'iterating',
      'achieved', 'exhausted', 'failed'
    )
  );
