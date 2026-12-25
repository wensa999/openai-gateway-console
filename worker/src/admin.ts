// 管理接口：状态、密钥、设置、导出导入、日志、通用集合 CRUD
import {
  all,
  boolOf,
  countLogsToday,
  first,
  getSettings,
  listChains,
  listKeys,
  listNodes,
  listOrigins,
  patchSettings,
  run,
} from "./store"
import type { Env } from "./types"
import { fail, json, newId, nowIso, parseMs } from "./util"

const JSON_FIELDS: Record<string, string[]> = {
  gw_origins: ["headers"],
  gw_chain_nodes: [],
  gw_logs: ["detail"],
}

const BOOL_FIELDS: Record<string, string[]> = {
  gw_origins: ["enabled"],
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
  gw_origins: ["name", "base_url", "headers", "timeout_sec", "enabled", "sort"],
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
  if ((BOOL_FIELDS[name] || []).includes(field)) return value ? 1 : 0
  if ((INT_FIELDS[name] || []).includes(field)) return Number(value) || 0
  return value === undefined || value === null ? "" : String(value)
}

export async function getState(env: Env, chainId: string, tzOffsetRaw?: string | number | null): Promise<Response> {
  try {
    const tzOffset = Number(tzOffsetRaw) || 0
    const origins = await listOrigins(env)
    const allKeys = await listKeys(env)
    const keysByOrigin: Record<string, typeof allKeys> = {}
    for (const key of allKeys) {
      if (!keysByOrigin[key.origin]) keysByOrigin[key.origin] = []
      keysByOrigin[key.origin].push(key)
    }

    const allNodes = await listNodes(env)
    const originNodeCountMap: Record<string, number> = {}
    for (const n of allNodes) originNodeCountMap[n.origin] = (originNodeCountMap[n.origin] || 0) + 1

    const originOut = origins.map((o) => {
      const list = keysByOrigin[o.id] || []
      const enabledList = list.filter((k) => k.enabled)
      const usedTotal = list.reduce((sum, k) => sum + (k.req_count || 0), 0)
      const cursorIndex = enabledList.length ? usedTotal % enabledList.length : 0
      return {
        id: o.id,
        originName: o.name,
        base_url: o.base_url,
        enabled: o.enabled,
        timeout_sec: o.timeout_sec,
        keyCount: list.length,
        enabledKeyCount: enabledList.length,
        nodeCount: originNodeCountMap[o.id] || 0,
        cursorIndex,
      }
    })
    const cursors = origins.map((o) => {
      const list = keysByOrigin[o.id] || []
      const enabledList = list.filter((k) => k.enabled)
      const usedTotal = list.reduce((sum, k) => sum + (k.req_count || 0), 0)
      return {
        originId: o.id,
        originName: o.name,
        keyCount: enabledList.length,
        nodeCount: originNodeCountMap[o.id] || 0,
        cursorIndex: enabledList.length ? usedTotal % enabledList.length : 0,
      }
    })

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
      const originEnabled = originEnabledMap[node.origin] !== false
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

    const todayRequests = await countLogsToday(env, tzOffset)
    return json({
      nodes: nodeOut,
      origins: originOut,
      cursors,
      summary: { available, cooling, banned, noKey, todayRequests },
      serverTime: nowIso(),
    })
  } catch (outerErr) {
    return fail(500, String((outerErr as Error)?.message || outerErr), { error: "state_failed" })
  }
}

export async function getKeysMasked(env: Env): Promise<Response> {
  try {
    const rows = await listKeys(env)
    const origins = await listOrigins(env)
    const nameMap: Record<string, string> = {}
    for (const o of origins) nameMap[o.id] = o.name
    const items = rows.map((r) => ({
      id: r.id,
      originId: r.origin,
      originName: nameMap[r.origin] || "未知上游",
      masked: maskOf(r.key),
      label: r.label,
      enabled: r.enabled,
      req_count: r.req_count,
      fail_count: r.fail_count,
      last_used: r.last_used,
    }))
    return json({ items })
  } catch (outerErr) {
    return fail(500, String((outerErr as Error)?.message || outerErr), { error: "keys_failed" })
  }
}

function maskOf(key: string): string {
  if (key.length <= 8) return key.slice(0, 2) + "…" + key.slice(-2)
  return key.slice(0, 4) + "…" + key.slice(-4)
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
    let body: Record<string, unknown> = {}
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      body = {}
    }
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
      nodes: nodes
        .filter((n) => n.chain_id === c.id)
        .map((n) => ({
          origin_name: originIdToName[n.origin] || "",
          model: n.model,
          position: n.position,
          enabled: n.enabled,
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
    let body: Record<string, any> = {}
    try {
      body = (await request.json()) as Record<string, any>
    } catch {
      body = {}
    }
    if (!body || !body.origins) {
      return fail(400, "配置文件格式不正确", { error: "bad_payload" })
    }

    await run(env.DB, "DELETE FROM chain_nodes")
    await run(env.DB, "DELETE FROM keys")
    await run(env.DB, "DELETE FROM chains")
    await run(env.DB, "DELETE FROM origins")
    await run(env.DB, "DELETE FROM settings")

    const st = body.settings || {}
    await run(
      env.DB,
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

    const nameToId: Record<string, string> = {}
    const origins = Array.isArray(body.origins) ? body.origins : []
    for (let i = 0; i < origins.length; i++) {
      const o = origins[i] || {}
      const id = newId()
      nameToId[String(o.name || "")] = id
      await run(
        env.DB,
        "INSERT INTO origins (id, name, base_url, headers, timeout_sec, enabled, sort) VALUES (?, ?, ?, ?, ?, ?, ?)",
        id,
        String(o.name || "上游"),
        String(o.base_url || ""),
        JSON.stringify(o.headers || {}),
        Number(o.timeout_sec) || 30,
        o.enabled === false ? 0 : 1,
        Number(o.sort ?? i),
      )
      const okeys = Array.isArray(o.keys) ? o.keys : []
      for (const k of okeys) {
        await run(
          env.DB,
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

    const chains = Array.isArray(body.chains) ? body.chains : []
    for (let c = 0; c < chains.length; c++) {
      const chain = chains[c] || {}
      const chainId = newId()
      await run(
        env.DB,
        "INSERT INTO chains (id, name, alias, sort, enabled) VALUES (?, ?, ?, ?, 1)",
        chainId,
        String(chain.name || "默认链路"),
        String(chain.alias || (c === 0 ? "auto" : "")),
        Number(chain.sort ?? c),
      )
      const cnodes = Array.isArray(chain.nodes) ? chain.nodes : []
      for (let n = 0; n < cnodes.length; n++) {
        const node = cnodes[n] || {}
        const originId = nameToId[String(node.origin_name || "")]
        if (!originId) continue
        await run(
          env.DB,
          `INSERT INTO chain_nodes (id, chain_id, origin, model, position, enabled, vision, weight,
            fail_count, ban_count, ok_count, fail_total, last_error, banned_until)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?, 0, 0, 0, 0, '', '')`,
          newId(),
          chainId,
          originId,
          String(node.model || ""),
          Number(node.position ?? n),
          node.enabled === false ? 0 : 1,
          Number(node.weight) > 0 ? Number(node.weight) : 1,
        )
      }
    }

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
    let body: Record<string, unknown> = {}
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      body = {}
    }
    if (name === "gw_chain_nodes") {
      const chainId = String(body.chain_id || "")
      const origin = String(body.origin || "")
      const model = String(body.model || "").trim()
      if (chainId && origin && model) {
        const dup = await first(
          env.DB,
          "SELECT id FROM chain_nodes WHERE chain_id = ? AND origin = ? AND model = ? LIMIT 1",
          chainId,
          origin,
          model,
        )
        if (dup) {
          return fail(409, "这个模型已经在这条链路的该上游里了，不用重复添加", { error: "duplicate_node" })
        }
      }
    }
    const fields = FIELD_WHITELIST[name] || []
    const cols: string[] = []
    const args: unknown[] = []
    if (name === "gw_settings") {
      const current = await getSettings(env)
      await patchSettings(env, body)
      return json(await getSettings(env))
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
    await run(env.DB, `INSERT INTO ${meta.table} (${cols.join(", ")}) VALUES (${placeholders})`, ...args)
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
    let body: Record<string, unknown> = {}
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      body = {}
    }
    if (name === "gw_settings") {
      await patchSettings(env, body)
      return json(await getSettings(env))
    }
    const sets: string[] = []
    const args: unknown[] = []
    for (const field of FIELD_WHITELIST[name] || []) {
      if (!(field in body)) continue
      sets.push(`${field} = ?`)
      args.push(normalizeValue(field, body[field], name))
    }
    if (!sets.length) return json(serialize(name, (await first(env.DB, `SELECT * FROM ${meta.table} WHERE id = ?`, id)) || {}))
    args.push(id)
    await run(env.DB, `UPDATE ${meta.table} SET ${sets.join(", ")} WHERE id = ?`, ...args)
    const row = await first(env.DB, `SELECT * FROM ${meta.table} WHERE id = ?`, id)
    if (!row) return fail(404, "记录不存在")
    return json(serialize(name, row))
  } catch (outerErr) {
    return fail(500, String((outerErr as Error)?.message || outerErr), { error: "update_failed" })
  }
}

export async function collectionDelete(name: string, id: string, env: Env): Promise<Response> {
  const meta = TABLES[name]
  if (!meta || name === "gw_logs") return fail(404, "未知集合")
  try {
    if (name === "gw_origins") {
      await run(env.DB, "DELETE FROM keys WHERE origin = ?", id)
      await run(env.DB, "DELETE FROM chain_nodes WHERE origin = ?", id)
    }
    if (name === "gw_chains") {
      await run(env.DB, "DELETE FROM chain_nodes WHERE chain_id = ?", id)
    }
    if (name === "gw_settings") {
      await run(env.DB, "DELETE FROM settings WHERE id = ?", id)
    } else {
      await run(env.DB, `DELETE FROM ${meta.table} WHERE id = ?`, id)
    }
    return json({ ok: true })
  } catch (outerErr) {
    return fail(500, String((outerErr as Error)?.message || outerErr), { error: "delete_failed" })
  }
}
