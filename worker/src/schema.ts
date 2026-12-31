// D1 表结构：首次请求时自动初始化，一键部署无需手动执行迁移
import type { Env } from "./types"

const SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS origins (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    base_url TEXT NOT NULL DEFAULT '',
    headers TEXT NOT NULL DEFAULT '{}',
    timeout_sec INTEGER NOT NULL DEFAULT 120,
    auto_remove_exhausted INTEGER NOT NULL DEFAULT 0,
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
  `CREATE TABLE IF NOT EXISTS gw_migrations (version INTEGER PRIMARY KEY)`,
]

let schemaReady: Promise<void> | null = null

// 结构或清理逻辑变更时递增。已升级的库，每个新 isolate 只需一次版本查询。
const SCHEMA_VERSION = 2
const VERSION_SQL = "SELECT COALESCE(MAX(version), 0) AS version FROM gw_migrations"

const COLUMN_PATCHES = [
  "ALTER TABLE origins ADD COLUMN auto_remove_exhausted INTEGER NOT NULL DEFAULT 0",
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
    const update = env.DB.prepare(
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
    await env.DB.batch([
      update,
      ...list.slice(1).map((row) => env.DB.prepare("DELETE FROM chain_nodes WHERE id = ?").bind(row.id)),
    ])
  }
}

async function migrate(env: Env): Promise<void> {
  const db = env.DB
  let previous = 0
  try {
    previous = Number(await db.prepare(VERSION_SQL).first("version"))
    if (previous >= SCHEMA_VERSION) return
  } catch (err) {
    if (!/no such table: (main\.)?gw_migrations/i.test(String(err))) throw err
  }
  const tables = ["chain_nodes", "settings", "origins"]
  const results = await db.batch<{ name: string }>([
    ...SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)),
    ...tables.map((table) => db.prepare(`PRAGMA table_info(${table})`)),
  ])
  const columns = new Set<string>()
  for (const [i, table] of tables.entries()) {
    for (const col of results[SCHEMA_STATEMENTS.length + i].results) columns.add(`${table}.${col.name}`)
  }
  for (const sql of COLUMN_PATCHES) {
    const [, table, field] = /^ALTER TABLE (\w+) ADD COLUMN (\w+)/.exec(sql)!
    if (columns.has(`${table}.${field}`)) continue
    try {
      await db.prepare(sql).run()
    } catch (err) {
      // 其他 isolate 可能同时完成了相同迁移；其他错误必须重试。
      if (!/duplicate column name/i.test(String(err))) throw err
    }
  }
  if (previous < 1) await dedupeChainNodes(env)
  await db.prepare("INSERT OR IGNORE INTO gw_migrations (version) VALUES (?)").bind(SCHEMA_VERSION).run()
}

// 网关的第一批只读查询顺带检查版本，冷 isolate 也不必先单独往返 D1。
// 只有首次建库/升级才重读；不能在这里放计数器或其他有副作用的语句。
export async function gatewayRead(env: Env, statements: D1PreparedStatement[]) {
  const db = env.DB
  if (!schemaReady) {
    try {
      const [version, ...rows] = await db.batch<Record<string, unknown>>([db.prepare(VERSION_SQL), ...statements])
      if (Number(version.results[0]?.version) >= SCHEMA_VERSION) {
        schemaReady ??= Promise.resolve()
        return rows
      }
    } catch (err) {
      if (!/no such (table|column):/i.test(String(err))) throw err
    }
  }
  await ensureSchema(env)
  return db.batch<Record<string, unknown>>(statements)
}

export function ensureSchema(env: Env): Promise<void> {
  return schemaReady ??= migrate(env).catch((err) => {
    schemaReady = null
    throw err
  })
}
