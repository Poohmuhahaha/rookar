CREATE TABLE IF NOT EXISTS agent_memories (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('agent','chat')),
  conversation_id TEXT,
  content TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agent_memories_agent ON agent_memories(user_id, agent_id, scope, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_memories_chat ON agent_memories(user_id, conversation_id, created_at DESC);
