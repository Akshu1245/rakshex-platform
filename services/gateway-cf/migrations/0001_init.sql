-- gateway-cf D1 schema. Caps and spend live in the WorkspaceBudget Durable
-- Object, not here: D1 holds identity, credentials and the audit trail.

CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- Optional https URL for budget.threshold alerts, and its HMAC secret (vault).
  webhook_url TEXT,
  webhook_secret_enc TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE gateway_keys (
  id TEXT PRIMARY KEY CHECK (length(id) = 12),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  secret_hash TEXT NOT NULL CHECK (length(secret_hash) = 64),
  name TEXT NOT NULL,
  agent_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revoked_at TEXT,
  last_used_at TEXT
);
CREATE INDEX gateway_keys_workspace ON gateway_keys (workspace_id);

CREATE TABLE provider_credentials (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'anthropic', 'openai_compatible')),
  -- Required for openai_compatible (https only); NULL means the provider default.
  base_url TEXT,
  secret_enc TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  rotated_at TEXT,
  PRIMARY KEY (workspace_id, provider)
);

CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT NOT NULL,
  request_id TEXT NOT NULL CHECK (length(request_id) <= 64),
  key_id TEXT NOT NULL,
  agent_id TEXT,
  provider TEXT NOT NULL,
  model TEXT NOT NULL CHECK (length(model) <= 96),
  decision TEXT NOT NULL CHECK (decision IN ('allowed', 'blocked', 'errored')),
  reason TEXT,
  reserved_usd REAL NOT NULL DEFAULT 0,
  actual_usd REAL NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cache_read_tokens INTEGER NOT NULL DEFAULT 0,
  cache_write_tokens INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX audit_workspace_time ON audit (workspace_id, created_at);
