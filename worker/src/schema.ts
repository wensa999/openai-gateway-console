// D1 表结构：首次请求时自动初始化，一键部署无需手动执行迁移
import type { Env } from "./types"

const SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS origins (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    base_url TEXT NOT NULL DEFAULT '',
    headers TEXT NOT NULL DEFAULT '{}',
    timeout_sec INTEGER NOT NULL DEFAULT 120,
    enabled INTEGER NOT NULL DEFAULT 1,
    sort INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS keys (
    id TEXT PRIMARY KEY,
    origin TEXT NOT NULL DEFAULT '',
    key TEXT NOT NULL DEFAULT '',
    label TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    req_count INTEGER NOT NULL DEFAULT 0,
    fail_count INTEGER NOT NULL DEFAULT 0,
    last_used TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS chains (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    alias TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS chain_nodes (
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
    cooldown_until TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    id TEXT PRIMARY KEY,
    model TEXT NOT NULL DEFAULT 'auto',
    failed_threshold INTEGER NOT NULL DEFAULT 2,
    base_ban_sec INTEGER NOT NULL DEFAULT 30,
    ban_multiplier INTEGER NOT NULL DEFAULT 2,
    max_ban_sec INTEGER NOT NULL DEFAULT 600,
    cooldown_sec INTEGER NOT NULL DEFAULT 15,
    node_timeout_sec INTEGER NOT NULL DEFAULT 120,
    max_attempts INTEGER NOT NULL DEFAULT 6,
    reset_on_success INTEGER NOT NULL DEFAULT 1,
    failover_enabled INTEGER NOT NULL DEFAULT 1,
    key_rotation INTEGER NOT NULL DEFAULT 1,
    stream_enabled INTEGER NOT NULL DEFAULT 1,
    gateway_key TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS logs (
    id TEXT PRIMARY KEY,
    chain_id TEXT NOT NULL DEFAULT '',
    attempts INTEGER NOT NULL DEFAULT 0,
    elapsed_ms INTEGER NOT NULL DEFAULT 0,
    ok INTEGER NOT NULL DEFAULT 0,
    detail TEXT NOT NULL DEFAULT '{}',
    created TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS admin_auth (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL DEFAULT '',
    created TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE INDEX IF NOT EXISTS idx_keys_origin ON keys (origin)`,
  `CREATE INDEX IF NOT EXISTS idx_nodes_chain ON chain_nodes (chain_id)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_created ON logs (created)`,
  `CREATE INDEX IF NOT EXISTS idx_logs_chain ON logs (chain_id)`,
  `INSERT OR IGNORE INTO settings (id) VALUES ('default')`,
]

let schemaReady: Promise<void> | null = null

/**
 * 幂等地建表。同一个 isolate 内只执行一次；失败时清空缓存，下次请求重试。
 * D1 的 exec() 会把换行当成语句分隔符，多行 CREATE TABLE 必须走 batch()。
 */
/** 老库补列：D1 的 ADD COLUMN 不支持 IF NOT EXISTS，重复执行时会报错，直接忽略即可 */
const COLUMN_PATCHES = [
  "ALTER TABLE chain_nodes ADD COLUMN cooldown_until TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE settings ADD COLUMN cooldown_sec INTEGER NOT NULL DEFAULT 15",
]

export function ensureSchema(env: Env): Promise<void> {
  if (!schemaReady) {
    schemaReady = env.DB.batch(SCHEMA_STATEMENTS.map((sql) => env.DB.prepare(sql)))
      .then(async () => {
        for (const sql of COLUMN_PATCHES) {
          try {
            await env.DB.prepare(sql).run()
          } catch {
            /* 列已存在 */
          }
        }
      })
      .catch((err) => {
        schemaReady = null
        throw err
      })
  }
  return schemaReady
}
