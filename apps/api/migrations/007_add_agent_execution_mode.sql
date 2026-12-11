-- Existing agents keep today's behaviour (loop); new agents default to single shot.
ALTER TABLE agents ADD COLUMN IF NOT EXISTS execution_mode TEXT NOT NULL DEFAULT 'loop';
ALTER TABLE agents ADD COLUMN IF NOT EXISTS max_iterations INTEGER NOT NULL DEFAULT 5;

ALTER TABLE agents ALTER COLUMN execution_mode SET DEFAULT 'single_shot';

ALTER TABLE agents DROP CONSTRAINT IF EXISTS agents_execution_mode_check;
ALTER TABLE agents
  ADD CONSTRAINT agents_execution_mode_check CHECK (execution_mode IN ('single_shot', 'loop'));

ALTER TABLE agents DROP CONSTRAINT IF EXISTS agents_max_iterations_check;
ALTER TABLE agents
  ADD CONSTRAINT agents_max_iterations_check CHECK (max_iterations BETWEEN 1 AND 10);
