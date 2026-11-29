CREATE TABLE IF NOT EXISTS ai_models (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  model_id TEXT NOT NULL,
  label TEXT NOT NULL,
  base_url TEXT NOT NULL,
  capabilities_json TEXT NOT NULL DEFAULT '[]',
  context_window INTEGER,
  input_cost_per_million REAL,
  output_cost_per_million REAL,
  is_active INTEGER NOT NULL DEFAULT 1,
  is_default INTEGER NOT NULL DEFAULT 0,
  fallback_model_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_models_provider_model ON ai_models(provider, model_id, base_url);
CREATE INDEX IF NOT EXISTS idx_ai_models_active ON ai_models(is_active, is_default);
