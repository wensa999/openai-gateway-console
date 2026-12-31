// 管理接口：状态、密钥、设置、导出导入、日志、通用集合 CRUD
import {
  all,
  boolOf,
  dedupeNodes,
  first,
  getSettings,
  localDayStartMs,
  mapChain,
  mapKey,
  mapNode,
  mapOrigin,
  mapSettings,
  listChains,
  listKeys,
  listNodes,
  listOrigins,
  patchSettings,
  run,
} from "./store"
import type { Env, KeyRow, OriginRow } from "./types"
import { fail, json, maskKey, newId, nowIso, parseMs } from "./util"

const JSON_FIELDS: Record<string, string[]> = {
  gw_origins: ["headers"],
  gw_chain_nodes: [],
  gw_logs: ["detail"],
}

const BOOL_FIELDS: Record<string, string[]> = {
  gw_origins: ["enabled", "auto_remove_exhausted"],
  gw_keys: ["enabled"],
  gw_chains: ["enabled"],
  gw_chain_nodes: ["enabled", "vision"],
  gw_settings: ["reset_on_success", "failover_enabled", "key_rotation", "stream_enabled", "retry_same_node"],
  gw_logs: ["ok"],
}

const INT_FIELDS: Record<string, string[]> = {
  gw_origins: ["timeout_sec", "sort"],
  gw_keys: ["req_count", "fail_count"],
  gw_chains: ["sort"],
  gw_chain_nodes: ["position", "fail_count", "ban_count", "ok_count", "fail_total", "weight", "req_count"],
  gw_settings: [
    "failed_threshold", "base_ban_sec", "ban_multiplier", "max_ban_sec",
    "cooldown_sec", "node_timeout_sec", "max_attempts", "request_budget_sec", "stream_idle_sec",
  ],
  gw_logs: ["attempts", "elapsed_ms"],
}

const TABLES: Record<string, { table: string; order: string }> = {
  gw_origins: { table: "origins", order: "sort, rowid" },
  gw_keys: { table: "keys", order: "rowid" },
  gw_chains: { table: "chains", order: "sort, rowid" },
  gw_chain_nodes: { table: "chain_nodes", order: "position, rowid" },
  gw_settings: { table: "settings", order: "rowid" },
  gw_logs: { table: "logs", order: "created DESC" },
}

const FIELD_WHITELIST: Record<string, string[]> = {
  gw_origins: ["name", "base_url", "headers", "timeout_sec", "enabled", "sort", "auto_remove_exhausted"],
  gw_keys: ["origin", "key", "label", "enabled", "req_count", "fail_count", "last_used"],
  gw_chains: ["name", "alias", "sort", "enabled"],
  gw_chain_nodes: [
    "chain_id", "origin", "model", "position", "enabled", "vision",
    "fail_count", "ban_count", "ok_count", "fail_total", "last_error", "banned_until", "cooldown_until",
    "weight", "req_count",
  ],
  gw_settings: [
    "model", "failed_threshold", "base_ban_sec", "ban_multiplier", "max_ban_sec",
    "cooldown_sec", "node_timeout_sec", "max_attempts", "reset_on_success", "failover_enabled",
    "key_rotation", "stream_enabled", "gateway_key", "routing_mode", "request_budget_sec",
    "retry_same_node", "stream_idle_sec",
  ],
  gw_logs: [],
}

function serialize(name: string, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row }
  if (name === "gw_keys") {
    out.masked = maskKey(out.key)
    if (out.label === out.key) out.label = ""
    delete out.key
  }
  for (const field of JSON_FIELDS[name] || []) {
    try {
      out[field] = row[field] ? JSON.parse(String(row[field])) : name === "gw_origins" ? {} : null
    } catch {
      out[field] = name === "gw_origins" ? {} : null
    }
  }
  for (const field of BOOL_FIELDS[name] || []) out[field] = boolOf(row[field])
  for (const field of INT_FIELDS[name] || []) out[field] = Number(row[field] ?? 0)
  return out
}

function normalizeValue(field: string, value: unknown, name: string): unknown {
  if ((JSON_FIELDS[name] || []).includes(field)) {
    if (value && typeof value === "object") return JSON.stringify(value)
    if (typeof value === "string") {
      try {
        JSON.parse(value)
        return value
      } catch {
        return "{}"
      }
    }
    return "{}"
  }
  if (field === "auto_remove_exhausted") return value === true ? 1 : 0
  if ((BOOL_FIELDS[name] || []).includes(field)) return value ? 1 : 0
  if ((INT_FIELDS[name] || []).includes(field)) return Number(value) || 0
  return value === undefined || value === null ? "" : String(value)
}

export async function getState(
  env: Env, chainId: string, tzOffsetRaw: string | number | null, view: "state" | "full" | "live" = "state",
): Promise<Response> {
  try {
    const db = env.DB
    const start = new Date(localDayStartMs(Date.now(), Number(tzOffsetRaw))).toISOString()
    // 配置只在初次加载、手动刷新时返回；轮询共用节点、上游和密钥快照。
    const [upstreams, keys, nodeRows, counts, counters, chainRows, settings] = await db.batch<Record<string, unknown>>([
      db.prepare("SELECT * FROM origins ORDER BY sort, rowid"),
      db.prepare("SELECT * FROM keys ORDER BY rowid"),
      db.prepare("SELECT * FROM chain_nodes ORDER BY chain_id, position, rowid"),
      db.prepare("SELECT COUNT(*) AS n FROM logs WHERE created >= ?").bind(start),
      db.prepare("SELECT key, value FROM counters WHERE key LIKE 'rrkey:%'"),
      ...(view === "full" ? [
        db.prepare("SELECT * FROM chains ORDER BY sort, rowid"),
        db.prepare("SELECT * FROM settings WHERE id = 'default'"),
      ] : []),
    ])
    const origins = upstreams.results.map(mapOrigin)
    const allKeys = keys.results.map(mapKey)
    const chains = chainRows?.results.map(mapChain) ?? []
    if (view === "full" && !chains.some((chain) => chain.id === chainId)) chainId = chains[0]?.id || ""
    const ticks = new Map(counters.results.map((r) => [String(r.key).slice(6), Number(r.value)]))
    const keysByOrigin: Record<string, typeof allKeys> = {}
    for (const key of allKeys) {
      if (!keysByOrigin[key.origin]) keysByOrigin[key.origin] = []
      keysByOrigin[key.origin].push(key)
    }

    const allNodes = dedupeNodes(nodeRows.results.map(mapNode))
    const originNodeCountMap: Record<string, number> = {}
    for (const n of allNodes) originNodeCountMap[n.origin] = (originNodeCountMap[n.origin] || 0) + 1

    const originOut = origins.map((o) => {
      const list = keysByOrigin[o.id] || []
      const enabledList = list.filter((k) => k.enabled)
      const cursorIndex = enabledList.length ? (ticks.get(o.id) ?? 0) % enabledList.length : 0
      return {
        id: o.id,
        originName: o.name,
        base_url: o.base_url,
        enabled: o.enabled,
        timeout_sec: o.timeout_sec,
        auto_remove_exhausted: o.auto_remove_exhausted,
        keyCount: list.length,
        enabledKeyCount: enabledList.length,
        nodeCount: originNodeCountMap[o.id] || 0,
        cursorIndex,
      }
    })
    const cursors = originOut.map((o) => ({
      id: o.id, originId: o.id, originName: o.originName, enabled: o.enabled, keyCount: o.enabledKeyCount,
      nodeCount: o.nodeCount, cursorIndex: o.cursorIndex,
    }))

    const originNameMap: Record<string, string> = {}
    const originEnabledMap: Record<string, boolean> = {}
    const originKeyCountMap: Record<string, number> = {}
    for (const o of origins) {
      originNameMap[o.id] = o.name
      originEnabledMap[o.id] = o.enabled
      originKeyCountMap[o.id] = (keysByOrigin[o.id] || []).filter((k) => k.enabled).length
    }

    const now1 = Date.now()
    const nodes = chainId ? allNodes.filter((n) => n.chain_id === chainId) : allNodes
    let available = 0
    let cooling = 0
    let banned = 0
    let noKey = 0
    const nodeOut = nodes.map((node) => {
      const untilMs = parseMs(node.banned_until)
      const isBanned = untilMs > now1
      const coolUntilMs = parseMs(node.cooldown_until)
      const isCooling = !isBanned && coolUntilMs > now1
      const originEnabled = originEnabledMap[node.origin] === true
      const keyCount = originKeyCountMap[node.origin] || 0
      const hasKey = keyCount > 0
      if (node.enabled && originEnabled && !hasKey) noKey++
      else if (isBanned) banned++
      else if (node.enabled && originEnabled && isCooling) cooling++
      if (node.enabled && originEnabled && hasKey && !isBanned && !isCooling) available++
      const total = node.ok_count + node.fail_total
      return {
        id: node.id,
        chain_id: node.chain_id,
        model: node.model,
        originId: node.origin,
        originName: originNameMap[node.origin] || "未知上游",
        position: node.position,
        weight: node.weight,
        enabled: node.enabled,
        originEnabled,
        failCount: node.fail_count,
        failTotal: node.fail_total,
        okCount: node.ok_count,
        banCount: node.ban_count,
        bannedUntil: node.banned_until,
        bannedRemainSec: isBanned ? Math.ceil((untilMs - now1) / 1000) : 0,
        cooldownUntil: node.cooldown_until,
        cooldownRemainSec: isCooling ? Math.ceil((coolUntilMs - now1) / 1000) : 0,
        enabledKeyCount: keyCount,
        vision: node.vision,
        nodeStatus: !node.enabled || !originEnabled
          ? "disabled"
          : !hasKey
            ? "nokey"
            : isBanned
              ? "banned"
              : isCooling
                ? "cooling"
                : "healthy",
        successRate: total > 0 ? Math.round((node.ok_count / total) * 100) : -1,
        lastError: node.last_error,
      }
    })

    const todayRequests = Number(counts.results[0]?.n ?? 0)
    return json({
      nodes: nodeOut,
      ...(view === "state" ? { origins: originOut } : { keys: maskedKeys(allKeys, origins) }),
      ...(view === "full" ? { origins, chains, settings: mapSettings(settings.results[0] ?? {}), chainId } : {}),
      cursors,
      summary: { available, cooling, banned, noKey, todayRequests },
      serverTime: nowIso(),
    })
  } catch (outerErr) {
    return fail(500, String((outerErr as Error)?.message || outerErr), { error: "state_failed" })
  }
}

function maskedKeys(rows: KeyRow[], origins: OriginRow[]) {
  const names = new Map(origins.map((origin) => [origin.id, origin.name]))
  return rows.map(({ key, origin, ...rest }) => ({
    ...rest, label: rest.label === key ? "" : rest.label,
    originId: origin, originName: names.get(origin) || "未知上游", masked: maskKey(key),
  }))
}

export async function getKeysMasked(env: Env): Promise<Response> {
  try {
    const [rows, origins] = await Promise.all([listKeys(env), listOrigins(env)])
    return json({ items: maskedKeys(rows, origins) })
  } catch (outerErr) {
    return fail(500, String((outerErr as Error)?.message || outerErr), { error: "keys_failed" })
  }
}

export async function copyUpstreamKey(env: Env, id: string): Promise<Response> {
  const row = await first<{ key: string }>(env.DB, "SELECT key FROM keys WHERE id = ?", id)
  if (!row?.key) return fail(404, "密钥不存在或已删除")
  return Response.json({ key: row.key }, {
    headers: { "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  })
}

export async function getSettingsResponse(env: Env): Promise<Response> {
  try {
    return json(await getSettings(env))
  } catch (outerErr) {
    return fail(500, String((outerErr as Error)?.message || outerErr), { error: "settings_failed" })
  }
}

export async function patchSettingsResponse(request: Request, env: Env): Promise<Response> {
  try {
    const body = await request.json<Record<string, unknown>>().catch(() => null)
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400, "无效的设置参数")
    return json(await patchSettings(env, body))
  } catch (outerErr) {
    return fail(500, String((outerErr as Error)?.message || outerErr), { error: "settings_failed" })
  }
}

export async function exportConfig(env: Env): Promise<Response> {
  try {
    const settings = await getSettings(env)
    const origins = await listOrigins(env)
    const keys = await listKeys(env)
    const chains = await listChains(env)
    const nodes = await listNodes(env)

    const originIdToName: Record<string, string> = {}
    const originsOut = origins.map((o) => {
      originIdToName[o.id] = o.name
      return {
        name: o.name,
        base_url: o.base_url,
        headers: o.headers,
        timeout_sec: o.timeout_sec,
        auto_remove_exhausted: o.auto_remove_exhausted,
        enabled: o.enabled,
        sort: o.sort,
        keys: keys
          .filter((k) => k.origin === o.id)
          .map((k) => ({ key: k.key, label: k.label, enabled: k.enabled, req_count: k.req_count })),
      }
    })
    const chainsOut = chains.map((c) => ({
      id: c.id,
      name: c.name,
      alias: c.alias,
      sort: c.sort,
      enabled: c.enabled,
      nodes: nodes
        .filter((n) => n.chain_id === c.id)
        .map((n) => ({
          origin_name: originIdToName[n.origin] || "",
          model: n.model,
          position: n.position,
          enabled: n.enabled,
          vision: n.vision,
          weight: n.weight,
        })),
    }))

    return json({
      version: 2,
      exported_at: nowIso(),
      settings: {
        failed_threshold: settings.failed_threshold,
        base_ban_sec: settings.base_ban_sec,
        ban_multiplier: settings.ban_multiplier,
        max_ban_sec: settings.max_ban_sec,
        cooldown_sec: settings.cooldown_sec,
        reset_on_success: settings.reset_on_success,
        node_timeout_sec: settings.node_timeout_sec,
        max_attempts: settings.max_attempts,
        gateway_key: settings.gateway_key,
        failover_enabled: settings.failover_enabled,
        key_rotation: settings.key_rotation,
        stream_enabled: settings.stream_enabled,
        routing_mode: settings.routing_mode,
        request_budget_sec: settings.request_budget_sec,
        retry_same_node: settings.retry_same_node,
        stream_idle_sec: settings.stream_idle_sec,
      },
      origins: originsOut,
      chains: chainsOut,
    })
  } catch (outerErr) {
    return fail(500, String((outerErr as Error)?.message || outerErr), { error: "export_failed" })
  }
}

export async function importConfig(request: Request, env: Env): Promise<Response> {
  try {
    const body = await request.json<{
      origins?: unknown[]; chains?: unknown[]; settings?: Record<string, unknown>
    }>().catch(() => null)
    if (!body || !Array.isArray(body.origins) || !Array.isArray(body.chains) ||
        !body.settings || typeof body.settings !== "object" || Array.isArray(body.settings)) {
      return fail(400, "配置文件格式不正确，原配置未更改", { error: "bad_payload" })
    }

    // 验证、构建所有语句后再执行，D1 batch 任一步出错都会回滚，避免导入中断留下空库。
    const statements: D1PreparedStatement[] = []
    const queue = (sql: string, ...args: unknown[]) => statements.push(env.DB.prepare(sql).bind(...args))
    for (const table of ["chain_nodes", "keys", "chains", "origins", "settings", "counters"]) {
      queue(`DELETE FROM ${table}`)
    }
    const st = body.settings
    queue(
      `INSERT INTO settings (id, model, failed_threshold, base_ban_sec, ban_multiplier, max_ban_sec,
        cooldown_sec, node_timeout_sec, max_attempts, reset_on_success, failover_enabled, key_rotation, stream_enabled, gateway_key,
        routing_mode, request_budget_sec, retry_same_node, stream_idle_sec)
       VALUES ('default', 'auto', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      Number(st.failed_threshold) || 3,
      Number(st.base_ban_sec) || 60,
      Number(st.ban_multiplier) || 2,
      Number(st.max_ban_sec) || 1800,
      st.cooldown_sec === undefined ? 15 : Number(st.cooldown_sec) || 0,
      Number(st.node_timeout_sec) || 30,
      Number(st.max_attempts) || 8,
      st.reset_on_success !== false ? 1 : 0,
      st.failover_enabled !== false ? 1 : 0,
      st.key_rotation !== false ? 1 : 0,
      st.stream_enabled !== false ? 1 : 0,
      String(st.gateway_key || ""),
      String(st.routing_mode || "health_rr"),
      Number(st.request_budget_sec) || 100,
      st.retry_same_node !== false ? 1 : 0,
      Number(st.stream_idle_sec) || 90,
    )

    const nameToId = new Map<string, string>()
    const origins = body.origins
    for (let i = 0; i < origins.length; i++) {
      const o = origins[i] as Record<string, unknown> | null
      if (!o || typeof o.name !== "string" || !o.name.trim() || typeof o.base_url !== "string" ||
          !/^https?:\/\//i.test(o.base_url) || nameToId.has(o.name) || !Array.isArray(o.keys)) {
        return fail(400, `第 ${i + 1} 个上游配置不完整或名称重复`)
      }
      const id = newId()
      nameToId.set(o.name, id)
      queue(
        "INSERT INTO origins (id, name, base_url, headers, timeout_sec, enabled, sort, auto_remove_exhausted) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        id,
        String(o.name || "上游"),
        String(o.base_url || ""),
        JSON.stringify(o.headers || {}),
        Number(o.timeout_sec) || 30,
        o.enabled === false ? 0 : 1,
        Number(o.sort ?? i),
        o.auto_remove_exhausted === true ? 1 : 0,
      )
      for (const k of o.keys) {
        if (typeof k?.key !== "string" || !k.key.trim()) return fail(400, "上游密钥格式错误")
        queue(
          "INSERT INTO keys (id, origin, key, label, enabled, req_count, fail_count, last_used) VALUES (?, ?, ?, ?, ?, ?, 0, '')",
          newId(),
          id,
          String(k.key || ""),
          String(k.label || ""),
          k.enabled === false ? 0 : 1,
          Number(k.req_count) || 0,
        )
      }
    }

    const chains = body.chains
    for (let c = 0; c < chains.length; c++) {
      const chain = chains[c] as Record<string, unknown> | null
      if (!chain || typeof chain.name !== "string" || !chain.name.trim() || !Array.isArray(chain.nodes)) return fail(400, `第 ${c + 1} 条链路格式错误`)
      const chainId = newId()
      queue(
        "INSERT INTO chains (id, name, alias, sort, enabled) VALUES (?, ?, ?, ?, ?)",
        chainId,
        String(chain.name || "默认链路"),
        String(chain.alias || (c === 0 ? "auto" : "")),
        Number(chain.sort ?? c),
        chain.enabled === false ? 0 : 1,
      )
      for (let n = 0; n < chain.nodes.length; n++) {
        const node = chain.nodes[n] || {}
        const originId = nameToId.get(node.origin_name)
        if (!originId || !node.model) return fail(400, "节点缺少有效的上游或模型")
        queue(
          `INSERT INTO chain_nodes (id, chain_id, origin, model, position, enabled, vision, weight,
            fail_count, ban_count, ok_count, fail_total, last_error, banned_until)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, '', '')`,
          newId(),
          chainId,
          originId,
          String(node.model || ""),
          Number(node.position ?? n),
          node.enabled === false ? 0 : 1,
          node.vision === false ? 0 : 1,
          Number(node.weight) > 0 ? Number(node.weight) : 1,
        )
      }
    }

    await env.DB.batch(statements)
    return json({ ok: true, origins: origins.length, chains: chains.length })
  } catch (outerErr) {
    return fail(500, String((outerErr as Error)?.message || outerErr), { error: "import_failed" })
  }
}

export async function clearLogs(env: Env): Promise<Response> {
  try {
    await run(env.DB, "DELETE FROM logs")
    return json({ ok: true })
  } catch (outerErr) {
    return fail(500, String((outerErr as Error)?.message || outerErr), { error: "clear_failed" })
  }
}

// ---------------- 通用集合 CRUD ----------------
export async function collectionList(name: string, env: Env, url: URL): Promise<Response> {
  const meta = TABLES[name]
  if (!meta) return fail(404, "未知集合")
  try {
    if (name === "gw_settings") {
      const items = [await getSettings(env)]
      return json({ page: 1, perPage: items.length, totalItems: items.length, totalPages: 1, items })
    }
    const page = Math.max(1, Number(url.searchParams.get("page")) || 1)
    const perPage = Math.min(200, Math.max(1, Number(url.searchParams.get("perPage")) || 50))
    const filters: string[] = []
    const args: unknown[] = []
    if (name === "gw_logs" && url.searchParams.get("chain_id")) {
      filters.push("chain_id = ?")
      args.push(url.searchParams.get("chain_id"))
    }
    const where = filters.length ? " WHERE " + filters.join(" AND ") : ""
    const totalRow = await first<{ n: number }>(env.DB, `SELECT COUNT(*) AS n FROM ${meta.table}${where}`, ...args)
    const totalItems = Number(totalRow?.n || 0)
    const rows = await all(
      env.DB,
      `SELECT * FROM ${meta.table}${where} ORDER BY ${meta.order} LIMIT ? OFFSET ?`,
      ...args,
      perPage,
      (page - 1) * perPage,
    )
    return json({
      page,
      perPage,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / perPage)),
      items: rows.map((row) => serialize(name, row)),
    })
  } catch (outerErr) {
    return fail(500, String((outerErr as Error)?.message || outerErr), { error: "list_failed" })
  }
}

export async function collectionCreate(name: string, request: Request, env: Env): Promise<Response> {
  const meta = TABLES[name]
  if (!meta || name === "gw_logs") return fail(404, "未知集合")
  try {
    const body = await request.json<Record<string, unknown>>().catch(() => null)
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400, "无效的创建参数")
    if (name === "gw_keys" && (typeof body.key !== "string" || !body.key.trim() || !body.origin)) return fail(400, "缺少密钥或所属上游")
    if (name === "gw_origins" && (!body.name || !/^https?:\/\//i.test(String(body.base_url)))) return fail(400, "请填写上游名称与有效地址")
    if (name === "gw_chain_nodes") {
      const chainId = String(body.chain_id || "")
      const origin = String(body.origin || "")
      const model = String(body.model || "").trim()
      if (!chainId || !origin || !model) return fail(400, "缺少链路、上游或模型名")
      body.model = model
      const dup = await first(env.DB,
        "SELECT id FROM chain_nodes WHERE chain_id = ? AND origin = ? AND model = ? LIMIT 1",
        chainId, origin, model)
      if (dup) return fail(409, "这个模型已经在这条链路的该上游里了，不用重复添加", { error: "duplicate_node" })
    }
    const fields = FIELD_WHITELIST[name] || []
    const cols: string[] = []
    const args: unknown[] = []
    if (name === "gw_settings") {
      return json(await patchSettings(env, body))
    }
    for (const field of fields) {
      if (!(field in body)) continue
      cols.push(field)
      args.push(normalizeValue(field, body[field], name))
    }
    const id = newId()
    if (name === "gw_origins") {
      cols.push("id")
      args.push(id)
      if (!cols.includes("sort")) {
        cols.push("sort")
        args.push(0)
      }
    } else if (name === "gw_keys") {
      cols.push("id")
      args.push(id)
      if (!cols.includes("last_used")) {
        cols.push("last_used")
        args.push("")
      }
    } else if (name === "gw_chains") {
      cols.push("id")
      args.push(id)
    } else if (name === "gw_chain_nodes") {
      cols.push("id")
      args.push(id)
      if (!cols.includes("banned_until")) {
        cols.push("banned_until")
        args.push("")
      }
      if (!cols.includes("vision")) {
        cols.push("vision")
        args.push(1)
      }
    }
    if (!["gw_settings"].includes(name) && !cols.includes("enabled")) {
      cols.push("enabled")
      args.push(1)
    }
    const placeholders = cols.map(() => "?").join(", ")
    const insert = `INSERT INTO ${meta.table} (${cols.join(", ")})`
    if (name === "gw_chain_nodes") {
      // 与删除并发时也必须在写入的同一条语句中检查父链路。
      const result = await env.DB.prepare(`${insert} SELECT ${placeholders} WHERE EXISTS (SELECT 1 FROM chains WHERE id = ?)`)
        .bind(...args, String(body.chain_id)).run()
      if (!result.meta.changes) return fail(409, "链路已删除，请刷新")
    } else await run(env.DB, `${insert} VALUES (${placeholders})`, ...args)
    const row = await first(env.DB, `SELECT * FROM ${meta.table} WHERE id = ?`, id)
    return json(serialize(name, row || {}))
  } catch (outerErr) {
    return fail(500, String((outerErr as Error)?.message || outerErr), { error: "create_failed" })
  }
}

export async function collectionUpdate(name: string, id: string, request: Request, env: Env): Promise<Response> {
  const meta = TABLES[name]
  if (!meta || name === "gw_logs") return fail(404, "未知集合")
  try {
    const body = await request.json<Record<string, unknown>>().catch(() => null)
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400, "无效的更新参数")
    if (name === "gw_settings") return json(await patchSettings(env, body))
    const sets: string[] = []
    const args: unknown[] = []
    for (const field of FIELD_WHITELIST[name] || []) {
      if (!(field in body)) continue
      sets.push(`${field} = ?`)
      args.push(normalizeValue(field, body[field], name))
    }
    if (!sets.length) return json(serialize(name, (await first(env.DB, `SELECT * FROM ${meta.table} WHERE id = ?`, id)) || {}))
    args.push(id)
    const update = `UPDATE ${meta.table} SET ${sets.join(", ")} WHERE id = ?`
    if (name === "gw_chain_nodes" && "chain_id" in body) {
      const result = await env.DB.prepare(update + " AND EXISTS (SELECT 1 FROM chains WHERE id = ?)")
        .bind(...args, String(body.chain_id)).run()
      if (!result.meta.changes) return fail(409, "链路或节点已删除，请刷新")
    } else await run(env.DB, update, ...args)
    const row = await first(env.DB, `SELECT * FROM ${meta.table} WHERE id = ?`, id)
    if (!row) return fail(404, "记录不存在")
    return json(serialize(name, row))
  } catch (outerErr) {
    return fail(500, String((outerErr as Error)?.message || outerErr), { error: "update_failed" })
  }
}

/** 在同一 D1 事务内检查、固化按位置生成的别名、删除并清理。并发删除不能删空链路。 */
async function deleteChain(db: D1Database, id: string, expected: string | null) {
  if (expected !== null && !/^\d{1,9}$/.test(expected)) return fail(400, "节点数量无效")
  const count = expected === null ? -1 : Number(expected)
  const guard = `EXISTS (SELECT 1 FROM chains WHERE id = ?1)
    AND EXISTS (SELECT 1 FROM chains WHERE id <> ?1)
    AND (?2 = -1 OR ?2 = (SELECT count(*) FROM chain_nodes WHERE chain_id = ?1))`
  const [before, , deleted, nodes] = await db.batch([
    db.prepare("SELECT id FROM chains WHERE id = ?").bind(id),
    db.prepare(`WITH ranked AS (SELECT id, row_number() OVER (ORDER BY sort, rowid) AS n FROM chains)
      UPDATE chains SET alias = (SELECT CASE WHEN n = 1 THEN 'auto' ELSE 'chain-' || n END
        FROM ranked WHERE ranked.id = chains.id)
      WHERE alias = '' AND id <> ?1 AND ${guard}`).bind(id, count),
    db.prepare(`DELETE FROM chains WHERE id = ?1 AND ${guard}`).bind(id, count),
    db.prepare("DELETE FROM chain_nodes WHERE chain_id = ?1 AND NOT EXISTS (SELECT 1 FROM chains WHERE id = ?1)").bind(id),
    db.prepare("DELETE FROM counters WHERE key = 'rr:' || ?1 AND NOT EXISTS (SELECT 1 FROM chains WHERE id = ?1)").bind(id),
  ])
  if (!before.results.length) return fail(404, "链路不存在，请刷新")
  if (!deleted.meta.changes) return fail(409, "至少保留一条链路，且节点数量须与确认时一致，请刷新后重试")
  return json({ ok: true, deletedNodes: nodes.meta.changes })
}

export async function collectionDelete(name: string, id: string, env: Env, expected: string | null): Promise<Response> {
  const meta = TABLES[name]
  if (!meta || name === "gw_logs") return fail(404, "未知集合")
  try {
    const db = env.DB
    if (name === "gw_chains") return await deleteChain(db, id, expected)
    const deletes: D1PreparedStatement[] = []
    if (name === "gw_origins") {
      deletes.push(db.prepare("DELETE FROM keys WHERE origin = ?").bind(id),
        db.prepare("DELETE FROM chain_nodes WHERE origin = ?").bind(id),
        db.prepare("DELETE FROM counters WHERE key = ?").bind("rrkey:" + id))
    }
    deletes.push(db.prepare(`DELETE FROM ${meta.table} WHERE id = ?`).bind(id))
    await db.batch(deletes)
    return json({ ok: true })
  } catch (outerErr) {
    return fail(500, String((outerErr as Error)?.message || outerErr), { error: "delete_failed" })
  }
}
