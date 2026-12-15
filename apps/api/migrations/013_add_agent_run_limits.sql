-- Spec 017: tokens consumed by each run and whether a generation was cut by the output
-- token limit. Additive and nullable: runs from before this migration keep NULL.
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS input_tokens INTEGER NULL;
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS output_tokens INTEGER NULL;
-- TRUE when at least one call had no provider token count and was estimated.
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS tokens_estimated BOOLEAN NULL;
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS output_truncated BOOLEAN NULL;
