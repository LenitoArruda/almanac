-- Spec 018: a run can end `blocked` by a guardrail. The stage (`input` or `output`) and the
-- category are stored; never the content that was blocked. Additive and nullable: runs from
-- before this migration keep NULL.
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS blocked_stage TEXT NULL;
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS blocked_category TEXT NULL;

ALTER TABLE agent_runs DROP CONSTRAINT IF EXISTS agent_runs_blocked_stage_check;
ALTER TABLE agent_runs
  ADD CONSTRAINT agent_runs_blocked_stage_check CHECK (
    blocked_stage IS NULL OR blocked_stage IN ('input', 'output')
  );

ALTER TABLE agent_runs DROP CONSTRAINT IF EXISTS agent_runs_status_check;
ALTER TABLE agent_runs
  ADD CONSTRAINT agent_runs_status_check CHECK (
    status IN ('running', 'succeeded', 'failed', 'awaiting_approval', 'rejected', 'blocked')
  );

ALTER TABLE agent_runs DROP CONSTRAINT IF EXISTS agent_runs_state_check;
ALTER TABLE agent_runs
  ADD CONSTRAINT agent_runs_state_check CHECK (
    state IS NULL OR state IN (
      'planning', 'awaiting_approval', 'rejected',
      'perceiving', 'reasoning', 'acting', 'observing', 'iterating',
      'achieved', 'exhausted', 'failed', 'blocked'
    )
  );
