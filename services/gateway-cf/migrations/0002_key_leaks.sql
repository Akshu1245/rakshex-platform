-- Leaked gateway keys reported by a secret scanner (GitHub secret scanning
-- partner program). One row per valid report. The raw token is never stored.
CREATE TABLE key_leaks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  reporter TEXT NOT NULL CHECK (reporter IN ('github')),
  source TEXT NOT NULL CHECK (length(source) <= 32),
  url TEXT CHECK (url IS NULL OR length(url) <= 2048),
  -- 1 when this report revoked the key, 0 when it was already revoked.
  revoked_now INTEGER NOT NULL CHECK (revoked_now IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX key_leaks_workspace_time ON key_leaks (workspace_id, created_at);
