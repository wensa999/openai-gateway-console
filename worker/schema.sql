-- Cloudflare D1 表结构（幂等）
-- 运行时由 src/schema.ts 在首次请求自动执行；本文件仅供手动初始化或查看结构。
CREATE TABLE IF NOT EXISTS origins (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  base_url TEXT NOT NULL DEFAULT '',
  headers TEXT NOT NULL DEFAULT '{}',
  timeout_sec INTEGER NOT NULL DEFAULT 120,
  auto_remove_exhausted INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS keys (
  id TEXT PRIMARY KEY,
  origin TEXT NOT NULL DEFAULT '',
  key TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  req_count INTEGER NOT NULL DEFAULT 0,
  fail_count INTEGER NOT NULL DEFAULT 0,
  last_used TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS chains (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  alias TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS chain_nodes (
  id TEXT PRIMARY KEY,
  chain_id TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  vision INTEGER NOT NULL DEFAULT 1,
  fail_count INTEGER NOT NULL DEFAULT 0,
  ban_count INTEGER NOT NULL DEFAULT 0,
  ok_count INTEGER NOT NULL DEFAULT 0,
  fail_total INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  banned_until TEXT NOT NULL DEFAULT '',
  cooldown_until TEXT NOT NULL DEFAULT '',
  weight INTEGER NOT NULL DEFAULT 1,
  req_count INTEGER NOT NULL DEFAULT 0,
  last_used TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS settings (
  id TEXT PRIMARY KEY,
  model TEXT NOT NULL DEFAULT 'auto',
  failed_threshold INTEGER NOT NULL DEFAULT 2,
  base_ban_sec INTEGER NOT NULL DEFAULT 30,
  ban_multiplier INTEGER NOT NULL DEFAULT 2,
  max_ban_sec INTEGER NOT NULL DEFAULT 600,
  cooldown_sec INTEGER NOT NULL DEFAULT 15,
  node_timeout_sec INTEGER NOT NULL DEFAULT 120,
  max_attempts INTEGER NOT NULL DEFAULT 8,
  reset_on_success INTEGER NOT NULL DEFAULT 1,
  failover_enabled INTEGER NOT NULL DEFAULT 1,
  key_rotation INTEGER NOT NULL DEFAULT 1,
  stream_enabled INTEGER NOT NULL DEFAULT 1,
  gateway_key TEXT NOT NULL DEFAULT '',
  routing_mode TEXT NOT NULL DEFAULT 'health_rr',
  request_budget_sec INTEGER NOT NULL DEFAULT 100,
  retry_same_node INTEGER NOT NULL DEFAULT 1,
  stream_idle_sec INTEGER NOT NULL DEFAULT 90
);

-- 跨请求轮询指针（routing_mode 的 round_robin / weighted 与密钥轮询共用）
CREATE TABLE IF NOT EXISTS counters (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS logs (
  id TEXT PRIMARY KEY,
  chain_id TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  elapsed_ms INTEGER NOT NULL DEFAULT 0,
  ok INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT '{}',
  created TEXT NOT NULL DEFAULT ''
);

-- 版本号仅由 Worker 在补列与历史数据清理成功后写入。
CREATE TABLE IF NOT EXISTS gw_migrations (version INTEGER PRIMARY KEY);

CREATE TABLE IF NOT EXISTS admin_auth (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_keys_origin ON keys (origin);
CREATE INDEX IF NOT EXISTS idx_nodes_chain ON chain_nodes (chain_id);
CREATE INDEX IF NOT EXISTS idx_logs_created ON logs (created);
CREATE INDEX IF NOT EXISTS idx_logs_chain ON logs (chain_id);

INSERT OR IGNORE INTO settings (id) VALUES ('default');

-- 老库升级（运行时 ensureSchema 会自动执行；手工初始化时重复执行报「列已存在」可忽略）
-- ALTER TABLE chain_nodes ADD COLUMN cooldown_until TEXT NOT NULL DEFAULT '';
-- ALTER TABLE settings ADD COLUMN cooldown_sec INTEGER NOT NULL DEFAULT 15;
-- ALTER TABLE chain_nodes ADD COLUMN weight INTEGER NOT NULL DEFAULT 1;
-- ALTER TABLE chain_nodes ADD COLUMN req_count INTEGER NOT NULL DEFAULT 0;
-- ALTER TABLE chain_nodes ADD COLUMN last_used TEXT NOT NULL DEFAULT '';
-- ALTER TABLE settings ADD COLUMN routing_mode TEXT NOT NULL DEFAULT 'health_rr';
-- ALTER TABLE settings ADD COLUMN request_budget_sec INTEGER NOT NULL DEFAULT 100;
-- ALTER TABLE settings ADD COLUMN retry_same_node INTEGER NOT NULL DEFAULT 1;
-- ALTER TABLE settings ADD COLUMN stream_idle_sec INTEGER NOT NULL DEFAULT 90;
-- ALTER TABLE origins ADD COLUMN auto_remove_exhausted INTEGER NOT NULL DEFAULT 0;
