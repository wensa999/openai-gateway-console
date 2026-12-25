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
    cooldown_until TEXT NOT NULL DEFAULT '',
    weight INTEGER NOT NULL DEFAULT 1,
    req_count INTEGER NOT NULL DEFAULT 0,
    last_used TEXT NOT NULL DEFAULT ''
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
    gateway_key TEXT NOT NULL DEFAULT '',
    routing_mode TEXT NOT NULL DEFAULT 'health_rr',
    request_budget_sec INTEGER NOT NULL DEFAULT 100,
    retry_same_node INTEGER NOT NULL DEFAULT 1,
    stream_idle_sec INTEGER NOT NULL DEFAULT 90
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
  `CREATE TABLE IF NOT EXISTS counters (
    key TEXT PRIMARY KEY,
    value INTEGER NOT NULL DEFAULT 0
  )`,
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
  "ALTER TABLE chain_nodes ADD COLUMN weight INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE chain_nodes ADD COLUMN req_count INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE chain_nodes ADD COLUMN last_used TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE settings ADD COLUMN routing_mode TEXT NOT NULL DEFAULT 'health_rr'",
  "ALTER TABLE settings ADD COLUMN request_budget_sec INTEGER NOT NULL DEFAULT 100",
  "ALTER TABLE settings ADD COLUMN retry_same_node INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE settings ADD COLUMN stream_idle_sec INTEGER NOT NULL DEFAULT 90",
]

/**
 * 老数据去重：同一条链路里「上游 + 模型」重复的节点合并成一条。
 * 保留使用次数最多的那条，计数累加、封禁/冷却取最晚时间，其余删除。
 * 之前重复添加过同一模型时，实时状态里会出现两条一模一样的记录，这里一次性收敛。
 */
async function dedupeChainNodes(env: Env): Promise<void> {
  const res = await env.DB.prepare("SELECT * FROM chain_nodes ORDER BY position, rowid").all<Record<string, unknown>>()
  const rows = (res.results || []) as Record<string, unknown>[]
  if (rows.length < 2) return
  const groups = new Map<string, Record<string, unknown>[]>()
  for (const row of rows) {
    const key = `${String(row.chain_id || "")}\u0000${String(row.origin || "")}\u0000${String(row.model || "")}`
    const list = groups.get(key)
    if (list) list.push(row)
    else groups.set(key, [row])
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue
    const traffic = (row: Record<string, unknown>) =>
      Number(row.ok_count || 0) + Number(row.fail_total || 0)
    list.sort((a, b) => traffic(b) - traffic(a) || Number(a.position || 0) - Number(b.position || 0))
    const keeper = list[0]
    let okCount = 0
    let failTotal = 0
    let banCount = 0
    let enabled = 0
    let vision = 0
    let bannedUntil = ""
    let cooldownUntil = ""
    for (const row of list) {
      okCount += Number(row.ok_count || 0)
      failTotal += Number(row.fail_total || 0)
      banCount = Math.max(banCount, Number(row.ban_count || 0))
      if (Number(row.enabled || 0)) enabled = 1
      if (Number(row.vision || 0)) vision = 1
      const banned = String(row.banned_until || "")
      const cooling = String(row.cooldown_until || "")
      if (banned > bannedUntil) bannedUntil = banned
      if (cooling > cooldownUntil) cooldownUntil = cooling
    }
    await env.DB.prepare(
      `UPDATE chain_nodes
          SET ok_count = ?, fail_total = ?, fail_count = ?, ban_count = ?,
              enabled = ?, vision = ?, banned_until = ?, cooldown_until = ?
        WHERE id = ?`,
    )
      .bind(
        okCount,
        failTotal,
        Number(keeper.fail_count || 0),
        banCount,
        enabled,
        vision,
        bannedUntil,
        cooldownUntil,
        keeper.id,
      )
      .run()
    for (const row of list.slice(1)) {
      await env.DB.prepare("DELETE FROM chain_nodes WHERE id = ?").bind(row.id).run()
    }
  }
}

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
        try {
          await dedupeChainNodes(env)
        } catch {
          /* 去重失败不影响建表，读取时会再次合并 */
        }
      })
      .catch((err) => {
        schemaReady = null
        throw err
      })
  }
  return schemaReady
}
