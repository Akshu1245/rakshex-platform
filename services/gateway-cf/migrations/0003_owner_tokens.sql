-- Workspace owner tokens (rkxo_...): let a partner manage their own workspace
-- (caps, keys, provider key, webhook) without the operator ADMIN_TOKEN.
-- Separate from gateway keys on purpose: an agent holding a gateway key must
-- never be able to raise its own cap.
CREATE TABLE owner_tokens (
  id TEXT PRIMARY KEY CHECK (length(id) = 12),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  secret_hash TEXT NOT NULL CHECK (length(secret_hash) = 64),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revoked_at TEXT,
  last_used_at TEXT
);
CREATE INDEX owner_tokens_workspace ON owner_tokens (workspace_id);
