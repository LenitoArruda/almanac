-- Spec 015: agents can require human approval of a plan before anything runs.
ALTER TABLE agents ADD COLUMN IF NOT EXISTS requires_approval BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS plan TEXT NULL;
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS approval_decision TEXT NULL;
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ NULL;
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS rejection_reason TEXT NULL;
-- What is needed to execute a pending run once it is approved.
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS conversation_history JSONB NULL;
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS origin_depth INTEGER NULL;

ALTER TABLE agent_runs DROP CONSTRAINT IF EXISTS agent_runs_status_check;
ALTER TABLE agent_runs
  ADD CONSTRAINT agent_runs_status_check CHECK (
    status IN ('running', 'succeeded', 'failed', 'awaiting_approval', 'rejected')
  );

ALTER TABLE agent_runs DROP CONSTRAINT IF EXISTS agent_runs_state_check;
ALTER TABLE agent_runs
  ADD CONSTRAINT agent_runs_state_check CHECK (
    state IS NULL OR state IN (
      'planning', 'awaiting_approval', 'rejected',
      'perceiving', 'reasoning', 'acting', 'observing', 'iterating',
      'achieved', 'exhausted', 'failed'
    )
  );

ALTER TABLE agent_runs DROP CONSTRAINT IF EXISTS agent_runs_approval_decision_check;
ALTER TABLE agent_runs
  ADD CONSTRAINT agent_runs_approval_decision_check CHECK (
    approval_decision IS NULL OR approval_decision IN ('approved', 'rejected')
  );
