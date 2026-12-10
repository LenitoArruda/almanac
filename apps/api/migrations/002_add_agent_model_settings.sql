ALTER TABLE agents ADD COLUMN IF NOT EXISTS model TEXT NOT NULL DEFAULT 'openai/gpt-4o-mini';
ALTER TABLE agents ADD COLUMN IF NOT EXISTS temperature DOUBLE PRECISION NOT NULL DEFAULT 1;
ALTER TABLE agents ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'draft';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agents_status_check') THEN
    ALTER TABLE agents ADD CONSTRAINT agents_status_check CHECK (status IN ('draft', 'active'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agents_temperature_check') THEN
    ALTER TABLE agents ADD CONSTRAINT agents_temperature_check CHECK (temperature >= 0 AND temperature <= 2);
  END IF;
END $$;
