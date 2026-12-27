-- Ruochu Link (短链访问统计 + 零知识端到端加密密信) 数据库结构

CREATE TABLE IF NOT EXISTS short_links (
  slug TEXT PRIMARY KEY,
  target_url TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  human_clicks INTEGER NOT NULL DEFAULT 0,
  bot_hits INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL DEFAULT 0,
  last_clicked_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_links_created ON short_links(created_at DESC);

CREATE TABLE IF NOT EXISTS click_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL,
  clicked_at INTEGER NOT NULL,
  is_bot INTEGER NOT NULL DEFAULT 0,
  device TEXT NOT NULL DEFAULT '',
  browser TEXT NOT NULL DEFAULT '',
  referer_host TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  visitor_hash TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_clicks_slug_time ON click_events(slug, clicked_at DESC);
CREATE INDEX IF NOT EXISTS idx_clicks_time ON click_events(clicked_at DESC);

CREATE TABLE IF NOT EXISTS vaults (
  id TEXT PRIMARY KEY,
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  salt TEXT NOT NULL DEFAULT '',
  has_passphrase INTEGER NOT NULL DEFAULT 0,
  syntax_hint TEXT NOT NULL DEFAULT 'plain',
  max_views INTEGER NOT NULL DEFAULT 1,
  views_used INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vaults_expires ON vaults(expires_at);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
