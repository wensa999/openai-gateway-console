// D1 数据访问层：配置表、密钥、链路、节点、设置
import {
  DEFAULT_SETTINGS,
  type ChainRow,
  type Env,
  type KeyRow,
  type NodeRow,
  type OriginRow,
  type Settings,
} from "./types"
import { gatewayRead } from "./schema"
import { normalizeBase } from "./util"

export async function all<T = Record<string, unknown>>(db: D1Database, sql: string, ...args: unknown[]): Promise<T[]> {
  const res = await db.prepare(sql).bind(...args).all<T>()
  return (res.results || []) as T[]
}

export async function first<T = Record<string, unknown>>(db: D1Database, sql: string, ...args: unknown[]): Promise<T | null> {
  const res = await db.prepare(sql).bind(...args).all<T>()
  return ((res.results || [])[0] as T) || null
}

export async function run(db: D1Database, sql: string, ...args: unknown[]): Promise<void> {
  await db.prepare(sql).bind(...args).run()
}

export function boolOf(v: unknown): boolean {
  return v === 1 || v === true || v === "1" || v === "true"
}

export function mapSettings(row: Record<string, unknown>): Settings {
  return {
    model: String(row.model ?? DEFAULT_SETTINGS.model),
    failed_threshold: Number(row.failed_threshold ?? DEFAULT_SETTINGS.failed_threshold),
    base_ban_sec: Number(row.base_ban_sec ?? DEFAULT_SETTINGS.base_ban_sec),
    ban_multiplier: Number(row.ban_multiplier ?? DEFAULT_SETTINGS.ban_multiplier),
    max_ban_sec: Number(row.max_ban_sec ?? DEFAULT_SETTINGS.max_ban_sec),
    cooldown_sec: Number(row.cooldown_sec) > 0 ? Number(row.cooldown_sec) : DEFAULT_SETTINGS.cooldown_sec,
    node_timeout_sec: Number(row.node_timeout_sec ?? DEFAULT_SETTINGS.node_timeout_sec),
    max_attempts: Number(row.max_attempts ?? DEFAULT_SETTINGS.max_attempts),
    reset_on_success: boolOf(row.reset_on_success ?? 1),
    failover_enabled: boolOf(row.failover_enabled ?? 1),
    key_rotation: boolOf(row.key_rotation ?? 1),
    stream_enabled: boolOf(row.stream_enabled ?? 1),
    gateway_key: String(row.gateway_key ?? ""),
    routing_mode: routingModeOf(row.routing_mode),
    request_budget_sec: Number(row.request_budget_sec) > 0 ? Number(row.request_budget_sec) : DEFAULT_SETTINGS.request_budget_sec,
    retry_same_node: boolOf(row.retry_same_node ?? 1),
    stream_idle_sec: Number(row.stream_idle_sec) > 0 ? Number(row.stream_idle_sec) : DEFAULT_SETTINGS.stream_idle_sec,
  }
}

export function routingModeOf(value: unknown): Settings["routing_mode"] {
  const s = String(value ?? "")
  if (s === "round_robin" || s === "weighted" || s === "fallback" || s === "health_rr") return s
  return "health_rr"
}

export async function getSettings(env: Env): Promise<Settings> {
  let row = await first(env.DB, "SELECT * FROM settings WHERE id = 'default'")
  if (!row) {
    await run(
      env.DB,
      `INSERT OR IGNORE INTO settings (id, model, failed_threshold, base_ban_sec, ban_multiplier, max_ban_sec,
        cooldown_sec, node_timeout_sec, max_attempts, reset_on_success, failover_enabled, key_rotation, stream_enabled, gateway_key)
       VALUES ('default', 'auto', 2, 30, 2, 600, 15, 120, 6, 1, 1, 1, 1, '')`,
    )
    row = await first(env.DB, "SELECT * FROM settings WHERE id = 'default'")
  }
  return mapSettings(row || {})
}

export async function patchSettings(env: Env, patch: Record<string, unknown>): Promise<Settings> {
  const allowed = [
    "model", "failed_threshold", "base_ban_sec", "ban_multiplier", "max_ban_sec",
    "cooldown_sec", "node_timeout_sec", "max_attempts", "reset_on_success", "failover_enabled",
    "key_rotation", "stream_enabled", "gateway_key", "routing_mode", "request_budget_sec",
    "retry_same_node", "stream_idle_sec",
  ]
  const sets: string[] = []
  const args: unknown[] = []
  for (const field of allowed) {
    if (!(field in patch)) continue
    let value: unknown = patch[field]
    if (["reset_on_success", "failover_enabled", "key_rotation", "stream_enabled", "retry_same_node"].includes(field)) value = value ? 1 : 0
    if (["failed_threshold", "base_ban_sec", "ban_multiplier", "max_ban_sec", "cooldown_sec", "node_timeout_sec", "max_attempts", "request_budget_sec", "stream_idle_sec"].includes(field)) {
      value = Number(value) || 0
    }
    if (field === "routing_mode") value = routingModeOf(value)
    sets.push(`${field} = ?`)
    args.push(value)
  }
  if (!sets.length) return getSettings(env)
  const [, result] = await env.DB.batch<Record<string, unknown>>([
    env.DB.prepare("INSERT OR IGNORE INTO settings (id) VALUES ('default')"),
    env.DB.prepare(`UPDATE settings SET ${sets.join(", ")} WHERE id = 'default' RETURNING *`).bind(...args),
  ])
  if (!result.results[0]) throw new Error("未能保存网关设置")
  return mapSettings(result.results[0])
}

export function mapOrigin(row: Record<string, unknown>): OriginRow {
  let headers: Record<string, string> = {}
  try {
    const parsed = row.headers ? JSON.parse(String(row.headers)) : {}
    if (parsed && typeof parsed === "object") headers = parsed as Record<string, string>
  } catch {
    /* 忽略非法 JSON */
  }
  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    base_url: normalizeBase(row.base_url),
    headers,
    timeout_sec: Number(row.timeout_sec ?? 120) || 120,
    auto_remove_exhausted: boolOf(row.auto_remove_exhausted),
    enabled: boolOf(row.enabled),
    sort: Number(row.sort ?? 0),
  }
}

export function mapKey(row: Record<string, unknown>): KeyRow {
  return {
    id: String(row.id),
    origin: String(row.origin ?? ""),
    key: String(row.key ?? ""),
    label: String(row.label ?? ""),
    enabled: boolOf(row.enabled),
    req_count: Number(row.req_count ?? 0),
    fail_count: Number(row.fail_count ?? 0),
    last_used: String(row.last_used ?? ""),
  }
}

export function mapChain(row: Record<string, unknown>): ChainRow {
  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    alias: String(row.alias ?? ""),
    sort: Number(row.sort ?? 0),
    enabled: boolOf(row.enabled),
  }
}

export function mapNode(row: Record<string, unknown>): NodeRow {
  return {
    id: String(row.id),
    chain_id: String(row.chain_id ?? ""),
    origin: String(row.origin ?? ""),
    model: String(row.model ?? ""),
    position: Number(row.position ?? 0),
    enabled: boolOf(row.enabled),
    vision: boolOf(row.vision),
    fail_count: Number(row.fail_count ?? 0),
    ban_count: Number(row.ban_count ?? 0),
    ok_count: Number(row.ok_count ?? 0),
    fail_total: Number(row.fail_total ?? 0),
    last_error: String(row.last_error ?? ""),
    banned_until: String(row.banned_until ?? ""),
    cooldown_until: String(row.cooldown_until ?? ""),
    weight: Number(row.weight) > 0 ? Number(row.weight) : 1,
    req_count: Number(row.req_count ?? 0),
    last_used: String(row.last_used ?? ""),
  }
}

/** 自增计数器（跨请求的轮询指针）。返回自增后的值。 */
export async function nextCounter(env: Env, key: string): Promise<number> {
  const row = await first<{ value: number }>(
    env.DB,
    "INSERT INTO counters (key, value) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET value = value + 1 RETURNING value",
    key,
  )
  return Number(row?.value || 1)
}

// 一次 D1 往返读取一致的路由快照；不跨请求缓存，停用和封禁立即生效。
export async function routingSnapshot(env: Env) {
  const db = env.DB
  const [settings, chains, nodes] = await gatewayRead(env, [
    db.prepare("SELECT * FROM settings WHERE id = 'default'"),
    db.prepare(`SELECT ch.*, COALESCE(c.value, 0) + 1 AS next_tick FROM chains ch
      LEFT JOIN counters c ON c.key = 'rr:' || ch.id ORDER BY ch.sort, ch.rowid`),
    db.prepare("SELECT * FROM chain_nodes ORDER BY chain_id, position, rowid"),
  ])
  return {
    settings: mapSettings(settings.results[0] || {}),
    chains: chains.results.map(mapChain),
    nodes: dedupeNodes(nodes.results.map(mapNode)),
    nextTicks: new Map(chains.results.map(row => [String(row.id), Number(row.next_tick)])),
  }
}

// 公开列表不读取设置、密钥、上游地址、请求头或健康日志。
export async function modelSnapshot(env: Env) {
  const db = env.DB
  const [chains, nodes, origins] = await gatewayRead(env, [
    db.prepare("SELECT id, alias, enabled FROM chains ORDER BY sort, rowid"),
    db.prepare("SELECT id, chain_id, origin, model, position, enabled FROM chain_nodes ORDER BY chain_id, position, rowid"),
    db.prepare("SELECT id, name, enabled FROM origins"),
  ])
  return {
    chains: chains.results.map(mapChain),
    nodes: dedupeNodes(nodes.results.map(mapNode)),
    origins: origins.results.map(mapOrigin),
  }
}

// 首选上游只是提示。与取节点号、读取可用池同一事务内验证，命中时省掉单独取密钥号的 D1 往返。
export async function dispatchSnapshot(
  env: Env, originIds: string[], chainKey: string, settings: Settings,
  hint?: { origin: string; tick: number },
) {
  const pools = new Map<string, { origin: OriginRow; enabled: KeyRow[]; keyTick?: number }>()
  if (originIds.length === 0) return { pools, tick: 1 }
  if (originIds.length === 1) {
    const { origin, enabled, tick } = await originPool(env, originIds[0], settings.key_rotation)
    if (origin) pools.set(origin.id, { origin, enabled, keyTick: tick })
    return { pools, tick: 1 }
  }
  const db = env.DB
  const ids = JSON.stringify([...new Set(originIds)])
  const rrKey = settings.routing_mode === "fallback" ? null : "rr:" + chainKey
  const [origins, keys, nodeCounter, keyCounter] = await db.batch<Record<string, unknown>>([
    db.prepare("SELECT * FROM origins WHERE enabled = 1 AND id IN (SELECT value FROM json_each(?))").bind(ids),
    db.prepare(`SELECT k.* FROM keys k JOIN origins o ON o.id = k.origin
      WHERE k.enabled = 1 AND o.enabled = 1 AND o.id IN (SELECT value FROM json_each(?)) ORDER BY k.rowid`).bind(ids),
    ...(rrKey ? [db.prepare(`INSERT INTO counters (key, value) VALUES (?, 1)
      ON CONFLICT(key) DO UPDATE SET value = value + 1 RETURNING value`).bind(rrKey)] : []),
    // 并发请求抢先取号、节点缺钥或上游被停用时，不得提前轮换错误的池。
    ...(hint ? [db.prepare(`INSERT INTO counters (key, value)
      SELECT 'rrkey:' || ?1, 1
      WHERE EXISTS (SELECT 1 FROM keys WHERE origin = ?1 AND enabled = 1 LIMIT 1 OFFSET 1)
        AND (?2 IS NULL OR (SELECT value FROM counters WHERE key = ?2) = ?3)
        AND NOT EXISTS (SELECT 1 FROM json_each(?4) AS candidate WHERE NOT EXISTS (
          SELECT 1 FROM origins o JOIN keys k ON k.origin = o.id
          WHERE o.id = candidate.value AND o.enabled = 1 AND k.enabled = 1))
      ON CONFLICT(key) DO UPDATE SET value = value + 1 RETURNING value`)
      .bind(hint.origin, rrKey, hint.tick, ids)] : []),
  ])
  for (const row of origins.results) {
    const origin = mapOrigin(row)
    pools.set(origin.id, { origin, enabled: [] })
  }
  for (const row of keys.results) {
    const key = mapKey(row)
    pools.get(key.origin)?.enabled.push(key)
  }
  // fallback 不执行节点取号，结果数组中只会有密钥号。
  const reserved = (rrKey ? keyCounter : nodeCounter)?.results[0]?.value
  if (hint && reserved != null) pools.get(hint.origin)!.keyTick = Number(reserved)
  return { pools, tick: rrKey ? Number(nodeCounter.results[0].value) : 1 }
}

// 只读当前候选上游的可用密钥。轮询指针和密钥池在同一事务中取得；单密钥无需写计数器。
export async function originPool(env: Env, id: string, rotate: boolean) {
  const db = env.DB
  const [origin, keys, counter] = await db.batch<Record<string, unknown>>([
    db.prepare("SELECT * FROM origins WHERE id = ? AND enabled = 1").bind(id),
    db.prepare("SELECT * FROM keys WHERE origin = ? AND enabled = 1 ORDER BY rowid").bind(id),
    ...(rotate ? [db.prepare(`INSERT INTO counters (key, value)
      SELECT ?, 1 WHERE EXISTS (SELECT 1 FROM keys WHERE origin = ? AND enabled = 1 LIMIT 1 OFFSET 1)
        AND EXISTS (SELECT 1 FROM origins WHERE id = ? AND enabled = 1)
      ON CONFLICT(key) DO UPDATE SET value = value + 1 RETURNING value`).bind("rrkey:" + id, id, id)] : []),
  ])
  return {
    origin: origin.results[0] ? mapOrigin(origin.results[0]) : null,
    enabled: keys.results.map(mapKey),
    tick: Number(counter?.results[0]?.value ?? 1),
  }
}

export async function listOrigins(env: Env): Promise<OriginRow[]> {
  const rows = await all(env.DB, "SELECT * FROM origins ORDER BY sort, rowid")
  return rows.map(mapOrigin)
}

export async function getOrigin(env: Env, id: string): Promise<OriginRow | null> {
  const row = await first(env.DB, "SELECT * FROM origins WHERE id = ?", id)
  return row ? mapOrigin(row) : null
}

export async function listKeys(env: Env): Promise<KeyRow[]> {
  const rows = await all(env.DB, "SELECT * FROM keys ORDER BY rowid")
  return rows.map(mapKey)
}

export async function keysOfOrigin(env: Env, originId: string, enabledOnly = false): Promise<KeyRow[]> {
  const sql = enabledOnly
    ? "SELECT * FROM keys WHERE origin = ? AND enabled = 1 ORDER BY rowid"
    : "SELECT * FROM keys WHERE origin = ? ORDER BY rowid"
  const rows = await all(env.DB, sql, originId)
  return rows.map(mapKey)
}

export async function getKey(env: Env, id: string): Promise<KeyRow | null> {
  const row = await first(env.DB, "SELECT * FROM keys WHERE id = ?", id)
  return row ? mapKey(row) : null
}

export async function listChains(env: Env): Promise<ChainRow[]> {
  const rows = await all(env.DB, "SELECT * FROM chains ORDER BY sort, rowid")
  return rows.map(mapChain)
}

export async function getChain(env: Env, id: string): Promise<ChainRow | null> {
  const row = await first(env.DB, "SELECT * FROM chains WHERE id = ?", id)
  return row ? mapChain(row) : null
}

export async function findChainByNameOrAlias(env: Env, name: string): Promise<ChainRow | null> {
  if (!name) return null
  const row = await first(env.DB, "SELECT * FROM chains WHERE alias = ? OR name = ? ORDER BY (alias = ?) DESC LIMIT 1", name, name, name)
  return row ? mapChain(row) : null
}

function nodeKeyOf(node: NodeRow): string {
  return `${node.chain_id}\u0000${node.origin}\u0000${node.model}`
}

function laterTime(a: string, b: string): string {
  return b > a ? b : a
}

/**
 * 同一条链路里「上游 + 模型」只应该有一个节点。
 * 历史数据可能因为重复添加出现多条完全相同的节点，这里合并成一条再交给页面和网关，
 * 计数累加、封禁/冷却取最晚时间，避免同一模型在实时状态里重复出现、也被重复尝试。
 */
export function dedupeNodes(nodes: NodeRow[]): NodeRow[] {
  const groups = new Map<string, NodeRow[]>()
  for (const node of nodes) {
    const key = nodeKeyOf(node)
    const list = groups.get(key)
    if (list) list.push(node)
    else groups.set(key, [node])
  }
  const merged = new Map<string, NodeRow>()
  for (const [key, list] of groups) {
    if (list.length < 2) continue
    const keeper = list.reduce((best, row) => {
      const bestTraffic = best.ok_count + best.fail_total
      const rowTraffic = row.ok_count + row.fail_total
      if (rowTraffic !== bestTraffic) return rowTraffic > bestTraffic ? row : best
      return row.position < best.position ? row : best
    })
    merged.set(key, {
      ...keeper,
      enabled: list.some((row) => row.enabled),
      vision: list.some((row) => row.vision),
      ok_count: list.reduce((sum, row) => sum + row.ok_count, 0),
      fail_total: list.reduce((sum, row) => sum + row.fail_total, 0),
      ban_count: Math.max(...list.map((row) => row.ban_count)),
      banned_until: list.reduce((until, row) => laterTime(until, row.banned_until), ""),
      cooldown_until: list.reduce((until, row) => laterTime(until, row.cooldown_until), ""),
    })
  }
  if (!merged.size) return nodes
  const seen = new Set<string>()
  const out: NodeRow[] = []
  for (const node of nodes) {
    const key = nodeKeyOf(node)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(merged.get(key) || node)
  }
  return out
}

export async function listNodes(env: Env, chainId?: string): Promise<NodeRow[]> {
  const rows = chainId
    ? await all(env.DB, "SELECT * FROM chain_nodes WHERE chain_id = ? ORDER BY position, rowid", chainId)
    : await all(env.DB, "SELECT * FROM chain_nodes ORDER BY chain_id, position, rowid")
  return dedupeNodes(rows.map(mapNode))
}

export async function getNode(env: Env, id: string): Promise<NodeRow | null> {
  const row = await first(env.DB, "SELECT * FROM chain_nodes WHERE id = ?", id)
  return row ? mapNode(row) : null
}

/**
 * 按调用方所在时区计算「今天」的起点（UTC 毫秒）。
 * tzOffsetMin 与 Date.getTimezoneOffset() 相反：东八区传 480。
 */
export function localDayStartMs(now: number, tzOffsetMin: number): number {
  const off = Math.max(-14 * 60, Math.min(14 * 60, Math.trunc(Number(tzOffsetMin) || 0))) * 60000
  return Math.floor((now + off) / 86400000) * 86400000 - off
}

export async function countLogsToday(env: Env, tzOffsetMin = 0): Promise<number> {
  const startedAt = new Date(localDayStartMs(Date.now(), tzOffsetMin)).toISOString()
  const row = await first<{ n: number }>(env.DB, "SELECT COUNT(*) AS n FROM logs WHERE created >= ?", startedAt)
  return Number(row?.n || 0)
}
