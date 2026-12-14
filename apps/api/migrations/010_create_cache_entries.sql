-- Durable layer of the agent cache (spec 014). Keys are hashes: the input is never stored in clear.
CREATE TABLE IF NOT EXISTS cache_entries (
  scope text NOT NULL,
  key text NOT NULL,
  value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  hits integer NOT NULL DEFAULT 0,
  PRIMARY KEY (scope, key)
);

CREATE INDEX IF NOT EXISTS cache_entries_expires_at_idx ON cache_entries (expires_at);
