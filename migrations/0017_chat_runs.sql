CREATE TABLE IF NOT EXISTS chat_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL,
  status TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  messages_json TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_chat_runs_user_status ON chat_runs(user_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_runs_conversation ON chat_runs(conversation_id, created_at DESC);
