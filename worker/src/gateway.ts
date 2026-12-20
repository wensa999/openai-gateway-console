// 网关核心：选链、密钥轮询、故障转移、智能封禁、真流式转发、测活与测试台
import {
  all,
  findChainByNameOrAlias,
  getChain,
  getNode,
  getOrigin,
  getSettings,
  keysOfOrigin,
  listChains,
  listKeys,
  listNodes,
  listOrigins,
  run,
} from "./store"
import type { ChainRow, Env, KeyRow, NodeRow, OriginRow, Settings } from "./types"
import {
  CORS_HEADERS,
  clip,
  errMsgOf,
  fail,
  hasImage,
  inlineMedia,
  json,
  maskKey,
  mimeOfExt,
  newId,
  normalizeBase,
  nowIso,
  nowMs,
  parseMs,
  sseToText,
} from "./util"

interface KeyTry {
  keyId: string
  masked: string
  index: number
  ok: boolean
  status: number
  elapsedMs: number
  error: string
}

interface Jump {
  node: string
  nodeId: string
  origin: string
  keyIndex: number
  ok: boolean
  status: number
  elapsedMs: number
  skipped: boolean
  error: string
}

interface Target {
  chain: ChainRow | null
  nodes: NodeRow[]
  startIndex: number
}

function fingerprint(): string {
  return "gw_" + nowMs().toString(36) + "_" + Math.random().toString(36).slice(2, 8)
}

export function chainAlias(chain: ChainRow, index: number): string {
  if (chain.alias) return chain.alias
  return index === 0 ? "auto" : "chain-" + (index + 1)
}

export async function resolveTarget(
  env: Env,
  requested: string,
  chainParam: string,
): Promise<Target> {
  const chains = await listChains(env)
  const allNodes = await listNodes(env)

  let defaultChain: ChainRow | null = null
  for (let i = 0; i < chains.length; i++) {
    if (chainAlias(chains[i], i) === "auto" && chains[i].enabled) {
      defaultChain = chains[i]
      break
    }
  }
  if (!defaultChain) defaultChain = chains.find((c) => c.enabled) || null

  let targetChain = defaultChain
  let startNodeId = ""

  if (chainParam) {
    targetChain = chains.find((c) => c.id === chainParam) || targetChain
  } else if (requested && requested !== "auto") {
    let aliasHit = false
    for (let i = 0; i < chains.length; i++) {
      if (chainAlias(chains[i], i) === requested) {
        targetChain = chains[i]
        aliasHit = true
        break
      }
    }
    if (!aliasHit) {
      let best: NodeRow | null = null
      let bestChainIdx = 9999
      let bestPos = 9999
      for (const node of allNodes) {
        if (node.model !== requested) continue
        const chainIdx = chains.findIndex((c) => c.id === node.chain_id)
        const idx = chainIdx < 0 ? 9999 : chainIdx
        if (idx < bestChainIdx || (idx === bestChainIdx && node.position < bestPos)) {
          best = node
          bestChainIdx = idx
          bestPos = node.position
        }
      }
      if (best && bestChainIdx !== 9999) {
        targetChain = chains[bestChainIdx]
        startNodeId = best.id
      }
    }
  }

  let nodes: NodeRow[] = []
  if (targetChain) {
    nodes = allNodes.filter((n) => n.chain_id === targetChain!.id).sort((a, b) => a.position - b.position)
  }
  let startIndex = 0
  if (startNodeId) {
    const idx = nodes.findIndex((n) => n.id === startNodeId)
    if (idx >= 0) startIndex = idx
  }
  return { chain: targetChain, nodes, startIndex }
}

interface OrderedKeys {
  list: KeyRow[]
  start: number
}

async function orderedEnabledKeys(env: Env, originId: string, rotation: boolean): Promise<OrderedKeys> {
  const allKeys = await keysOfOrigin(env, originId, false)
  const enabled = allKeys.filter((k) => k.enabled)
  if (!enabled.length) return { list: [], start: 0 }
  if (!rotation) return { list: enabled, start: 0 }
  const usedTotal = allKeys.reduce((sum, k) => sum + (k.req_count || 0), 0)
  const start = usedTotal % enabled.length
  const ordered: KeyRow[] = []
  for (let i = 0; i < enabled.length; i++) ordered.push(enabled[(start + i) % enabled.length])
  return { list: ordered, start }
}

function headersOf(origin: OriginRow, key: string): Record<string, string> {
  const headers: Record<string, string> = { "content-type": "application/json", "user-agent": "curl/8.5.0" }
  for (const name of Object.keys(origin.headers || {})) headers[name.toLowerCase()] = String(origin.headers[name])
  headers["authorization"] = "Bearer " + key
  return headers
}

async function keySuccess(env: Env, keyId: string): Promise<void> {
  await run(
    env.DB,
    "UPDATE keys SET req_count = req_count + 1, fail_count = 0, last_used = ? WHERE id = ?",
    nowIso(),
    keyId,
  )
}

async function keyFailure(env: Env, keyId: string): Promise<void> {
  await run(env.DB, "UPDATE keys SET fail_count = fail_count + 1, last_used = ? WHERE id = ?", nowIso(), keyId)
}

async function nodeSuccess(env: Env, node: NodeRow, resetOnOk: boolean): Promise<void> {
  if (resetOnOk) {
    await run(
      env.DB,
      "UPDATE chain_nodes SET ok_count = ok_count + 1, last_error = '', banned_until = '', cooldown_until = '', fail_count = 0, ban_count = 0 WHERE id = ?",
      node.id,
    )
  } else {
    await run(
      env.DB,
      "UPDATE chain_nodes SET ok_count = ok_count + 1, last_error = '', banned_until = '', cooldown_until = '' WHERE id = ?",
      node.id,
    )
  }
}

async function nodeFailure(env: Env, node: NodeRow, reason: string, settings: Settings): Promise<void> {
  const failCount = (node.fail_count || 0) + 1
  const failTotal = (node.fail_total || 0) + 1
  const lastError = clip(reason, 480)
  if (failCount >= settings.failed_threshold) {
    const banCount = (node.ban_count || 0) + 1
    let duration = settings.base_ban_sec * Math.pow(settings.ban_multiplier, banCount - 1)
    if (duration > settings.max_ban_sec) duration = settings.max_ban_sec
    if (duration < 1) duration = 1
    const until = new Date(nowMs() + duration * 1000).toISOString()
    await run(
      env.DB,
      "UPDATE chain_nodes SET fail_count = 0, fail_total = ?, last_error = ?, ban_count = ?, banned_until = ?, cooldown_until = '' WHERE id = ?",
      failTotal,
      lastError,
      banCount,
      until,
      node.id,
    )
  } else {
    // 未到封禁阈值：进入一段可配置的冷却期，冷却期内优先使用其它节点
    let cooldownUntil = ""
    const cooldownSec = Math.max(0, Number(settings.cooldown_sec) || 0)
    if (cooldownSec > 0) cooldownUntil = new Date(nowMs() + cooldownSec * 1000).toISOString()
    await run(
      env.DB,
      "UPDATE chain_nodes SET fail_count = ?, fail_total = ?, last_error = ?, cooldown_until = ? WHERE id = ?",
      failCount,
      failTotal,
      lastError,
      cooldownUntil,
      node.id,
    )
  }
}

/**
 * 节点尝试顺序：正常节点按原顺序先试，冷却中的节点挪到末尾（按冷却结束时间从早到晚）。
 * 这样冷却节点平时不参与调度，只有在其它节点都不可用时才作为兜底被尝试。
 */
function orderNodesForAttempt(nodes: NodeRow[], startIndex: number): NodeRow[] {
  const now = nowMs()
  const preferred: NodeRow[] = []
  const cooling: Array<{ node: NodeRow; until: number }> = []
  for (let i = startIndex; i < nodes.length; i++) {
    const node = nodes[i]
    const until = parseMs(node.cooldown_until)
    if (until > now) cooling.push({ node, until })
    else preferred.push(node)
  }
  cooling.sort((a, b) => a.until - b.until)
  return preferred.concat(cooling.map((item) => item.node))
}

interface LogDetail {
  endpoint: string
  model: string
  stream: boolean
  error: string
  nodeAttempts: number
  keyAttempts: number
  skippedNoVision: number
  okKey: Record<string, unknown> | null
  nodes: Array<Record<string, unknown>>
}

export async function writeLog(
  env: Env,
  chainId: string,
  attempts: number,
  elapsedMs: number,
  ok: boolean,
  detail: unknown,
): Promise<void> {
  try {
    await run(
      env.DB,
      "INSERT INTO logs (id, chain_id, attempts, elapsed_ms, ok, detail, created) VALUES (?, ?, ?, ?, ?, ?, ?)",
      newId(),
      chainId,
      attempts,
      elapsedMs,
      ok ? 1 : 0,
      JSON.stringify(detail ?? {}),
      nowIso(),
    )
  } catch {
    /* 日志失败不影响转发 */
  }
}

function endpointOf(path: string): { endpoint: string; kind: string } | null {
  const clean = path.replace(/^\/+/, "").replace(/\/+$/, "")
  if (clean === "chat/completions") return { endpoint: "/chat/completions", kind: "chat" }
  if (clean === "completions") return { endpoint: "/completions", kind: "completion" }
  if (clean === "embeddings") return { endpoint: "/embeddings", kind: "embedding" }
  if (/^(images|audio|moderations|responses|rerank)\b/.test(clean)) return { endpoint: "/" + clean, kind: "passthrough" }
  return null
}

export async function handleGateway(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  path: string,
  url: URL,
): Promise<Response> {
  const startedAt = nowMs()
  try {
    const target = endpointOf(path)
    if (!target) {
      const message = "未知网关接口：/api/gw/v1/" + path
      return json({ error: { message, type: "gateway_not_found" }, message, fingerprint: fingerprint() }, 404)
    }

    const settings = await getSettings(env)
    if (settings.gateway_key) {
      const auth = request.headers.get("authorization") || ""
      const token = auth.replace(/^Bearer\s+/i, "").trim()
      if (token !== settings.gateway_key) {
        const message = "网关访问密钥不正确"
        return json({ error: { message, type: "gateway_auth_error" }, message, fingerprint: fingerprint() }, 401)
      }
    }

    let body: Record<string, any> = {}
    try {
      body = (await request.json()) as Record<string, any>
    } catch {
      body = {}
    }
    if (!body || typeof body !== "object") body = {}

    const requested = String(body.model || "").trim()
    const chainParam = String(body.chain_id || url.searchParams.get("chain_id") || "")
    const wantStream = body.stream === true && settings.stream_enabled && target.kind !== "embedding"
    const requestHasImage = hasImage(body, 0)
    let skippedNoVision = 0
    let upstreamTried = false

    const { chain, nodes, startIndex } = await resolveTarget(env, requested, chainParam)
    const attemptNodes = orderNodesForAttempt(nodes, startIndex)

    let attempts = 0
    let nodeAttempts = 0
    let okFlag = false
    let lastErr = ""
    let lastStatus = 502
    let okKeyInfo: Record<string, unknown> | null = null
    const triedNodes: Array<Record<string, unknown>> = []

    let successResponse: Response | null = null

    for (const node of attemptNodes) {
      if (nodeAttempts >= settings.max_attempts) break
      if (!node.enabled) continue
      if (requestHasImage && !node.vision) {
        skippedNoVision++
        triedNodes.push({
          nodeId: node.id,
          model: node.model,
          origin: "",
          ok: false,
          skipped: true,
          keysTried: 0,
          error: "跳过（不支持图片）",
        })
        continue
      }
      const untilMs = parseMs(node.banned_until)
      if (untilMs > nowMs()) continue

      const origin = await getOrigin(env, node.origin)
      if (!origin || !origin.enabled) continue
      const originName = origin.name || "未知上游"
      const nodeModel = node.model

      const keyOrder = await orderedEnabledKeys(env, node.origin, settings.key_rotation)
      const ordered = keyOrder.list
      if (!ordered.length) {
        nodeAttempts++
        attempts++
        lastErr = "上游 " + originName + " 没有可用密钥"
        triedNodes.push({
          nodeId: node.id,
          model: nodeModel,
          origin: originName,
          ok: false,
          keysTried: 0,
          error: "上游无可用密钥",
        })
        if (!settings.failover_enabled) break
        continue
      }

      const payload: Record<string, any> = {}
      for (const key of Object.keys(body)) {
        if (key === "model" || key === "stream" || key === "chain_id") continue
        payload[key] = body[key]
      }
      payload.model = nodeModel
      payload.stream = wantStream
      const outbound = await inlineMedia(payload, env)

      const baseUrl = normalizeBase(origin.base_url)
      const timeoutSec = Math.max(1, origin.timeout_sec || settings.node_timeout_sec)

      const nodeKeyTries: KeyTry[] = []
      let nodeOk = false
      let keysTriedThisNode = 0
      let nodeLastReason = ""
      let nodeLastStatus = 0
      let nodeInfrFault = false
      let nodeRejected = false

      for (let ki = 0; ki < ordered.length; ki++) {
        const keyRec = ordered[ki]
        const poolIndex = ((keyOrder.start + ki) % ordered.length) + 1
        const keyHeaders = headersOf(origin, keyRec.key)

        const t0 = nowMs()
        let statusCode = 0
        let netErr = ""
        let response: Response | null = null
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), timeoutSec * 1000)
        try {
          upstreamTried = true
          response = await fetch(baseUrl + target.endpoint, {
            method: "POST",
            headers: keyHeaders,
            body: JSON.stringify(outbound),
            signal: controller.signal,
          })
          statusCode = response.status
        } catch (err) {
          netErr = String((err as Error)?.message || err)
        }

        const isAuthFault = statusCode === 401 || statusCode === 403
        const isClientFault =
          !netErr && !isAuthFault && statusCode >= 400 && statusCode < 500 && statusCode !== 429 && statusCode !== 408
        const isSuccess = !netErr && !!response && statusCode >= 200 && statusCode < 300
        let respText = ""
        let contentType = ""
        let isSse = false

        if (isSuccess) {
          contentType = response!.headers.get("content-type") || ""
          isSse = wantStream && contentType.indexOf("text/event-stream") >= 0
          if (!isSse) {
            // 非流式：读取完整响应体，读取期间仍受超时保护
            try {
              respText = await response!.text()
            } catch (err) {
              netErr = String((err as Error)?.message || err)
            }
          }
        } else if (response) {
          try {
            respText = await response.text()
          } catch {
            respText = ""
          }
        }
        clearTimeout(timer)
        const keyMs = nowMs() - t0
        attempts++
        keysTriedThisNode++

        if (isSuccess && !netErr) {
          await keySuccess(env, keyRec.id)
          await nodeSuccess(env, node, settings.reset_on_success)
          okFlag = true
          nodeOk = true
          okKeyInfo = {
            keyId: keyRec.id,
            masked: maskKey(keyRec.key),
            index: poolIndex,
            nodeId: node.id,
            model: nodeModel,
            origin: originName,
          }
          nodeKeyTries.push({
            keyId: keyRec.id,
            masked: maskKey(keyRec.key),
            index: poolIndex,
            ok: true,
            status: statusCode,
            elapsedMs: keyMs,
            error: "",
          })

          if (isSse) {
            successResponse = new Response(response!.body, {
              status: 200,
              headers: {
                "content-type": contentType,
                "cache-control": "no-cache",
                "x-accel-buffering": "no",
                ...CORS_HEADERS,
              },
            })
          } else {
            try {
              const parsed = JSON.parse(respText)
              successResponse = json(parsed, 200, { "cache-control": "no-store" })
            } catch {
              successResponse = new Response(respText, {
                status: 200,
                headers: {
                  "content-type": contentType || "application/json; charset=utf-8",
                  "cache-control": "no-store",
                  ...CORS_HEADERS,
                },
              })
            }
          }
          break
        }

        if (isClientFault) {
          const rejectReason = "HTTP " + statusCode + " " + clip(errMsgOf(respText), 160)
          nodeLastReason = rejectReason
          nodeLastStatus = statusCode
          lastStatus = statusCode
          lastErr = rejectReason
          nodeRejected = true
          nodeKeyTries.push({
            keyId: keyRec.id,
            masked: maskKey(keyRec.key),
            index: poolIndex,
            ok: false,
            status: statusCode,
            elapsedMs: keyMs,
            error: clip(rejectReason, 160),
          })
          break
        }

        if (!isAuthFault) nodeInfrFault = true
        await keyFailure(env, keyRec.id)
        const keyReason = netErr
          ? clip(netErr, 200)
          : "HTTP " + statusCode + " " + clip(errMsgOf(respText), 160)
        nodeLastReason = keyReason
        nodeLastStatus = statusCode
        lastStatus = statusCode || 502
        lastErr = keyReason
        nodeKeyTries.push({
          keyId: keyRec.id,
          masked: maskKey(keyRec.key),
          index: poolIndex,
          ok: false,
          status: statusCode,
          elapsedMs: keyMs,
          error: clip(keyReason, 160),
        })
      }

      if (nodeOk) break

      nodeAttempts++
      if (!nodeLastStatus) nodeLastStatus = 502
      let sameKeyErr = nodeKeyTries.length > 1
      const firstKeyErr = nodeKeyTries.length ? String(nodeKeyTries[0].error || "") : ""
      for (const row of nodeKeyTries) {
        if (String(row.error || "") !== firstKeyErr) sameKeyErr = false
      }
      const nodeFailReason =
        nodeRejected || (sameKeyErr && firstKeyErr.indexOf("HTTP ") === 0)
          ? "上游拒绝：" + (nodeRejected ? nodeLastReason : firstKeyErr)
          : "所有 " + keysTriedThisNode + " 把密钥失败：" + nodeLastReason
      if (nodeInfrFault) await nodeFailure(env, node, nodeFailReason, settings)
      lastErr = clip(nodeFailReason, 240)
      triedNodes.push({
        nodeId: node.id,
        model: nodeModel,
        origin: originName,
        ok: false,
        keysTried: keysTriedThisNode,
        keyTries: nodeKeyTries,
        error: clip(nodeLastReason, 200),
      })
      if (!settings.failover_enabled) break
    }

    if (!okFlag && !upstreamTried && requestHasImage && skippedNoVision > 0) {
      lastErr = "请求带图片，但链路里没有标记「支持图片」的节点"
      lastStatus = 400
    }

    const totalMs = nowMs() - startedAt
    const detail: LogDetail = {
      endpoint: target.kind,
      model: requested || "auto",
      stream: wantStream,
      error: okFlag ? "" : lastErr,
      nodeAttempts,
      keyAttempts: attempts,
      skippedNoVision,
      okKey: okKeyInfo,
      nodes: triedNodes,
    }
    ctx.waitUntil(writeLog(env, chain ? chain.id : "", attempts, totalMs, okFlag, detail))

    if (okFlag && successResponse) return successResponse

    const failStatus = lastStatus >= 400 && lastStatus < 500 ? lastStatus : 502
    const message = lastErr || "网关没有可用节点"
    return json(
      {
        error: { message, type: "gateway_error" },
        message,
        fingerprint: fingerprint(),
        upstream_status: lastStatus,
      },
      failStatus,
    )
  } catch (outerErr) {
    const message = String((outerErr as Error)?.message || outerErr)
    return json(
      { error: { message, type: "gateway_error" }, message, fingerprint: fingerprint() },
      500,
    )
  }
}

export async function handleModels(env: Env): Promise<Response> {
  try {
    const chains = await listChains(env)
    const nodes = await listNodes(env)
    const origins = await listOrigins(env)
    const originName: Record<string, string> = {}
    const originEnabled: Record<string, boolean> = {}
    for (const o of origins) {
      originName[o.id] = o.name
      originEnabled[o.id] = o.enabled
    }

    const data: Array<Record<string, unknown>> = [{ id: "auto", object: "model", created: 0, owned_by: "gateway" }]
    const seen: Record<string, boolean> = { auto: true }
    for (let i = 0; i < chains.length; i++) {
      if (!chains[i].enabled) continue
      const alias = chainAlias(chains[i], i)
      if (seen[alias]) continue
      seen[alias] = true
      data.push({ id: alias, object: "model", created: 0, owned_by: "gateway" })
    }
    const chainById: Record<string, ChainRow> = {}
    for (const c of chains) chainById[c.id] = c
    for (const node of nodes) {
      if (!node.enabled) continue
      const chainOf = chainById[node.chain_id]
      if (chainOf && !chainOf.enabled) continue
      if (originEnabled[node.origin] === false) continue
      if (!node.model || seen[node.model]) continue
      seen[node.model] = true
      data.push({ id: node.model, object: "model", created: 0, owned_by: originName[node.origin] || "upstream" })
    }
    return json({ object: "list", data })
  } catch (outerErr) {
    const message = String((outerErr as Error)?.message || outerErr)
    return fail(500, message)
  }
}

// ---------------- 测试台 ----------------
export async function handleTest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const startedAt = nowMs()
  try {
    let body: Record<string, any> = {}
    try {
      body = (await request.json()) as Record<string, any>
    } catch {
      body = {}
    }
    const prompt = String(body.prompt || "").trim()
    const chainId = String(body.chain_id || "")
    let wantStream = body.stream === true
    let userContent: unknown = prompt
    let hasContentArray = false
    if (body.content && typeof body.content === "object" && Array.isArray(body.content) && body.content.length > 0) {
      userContent = body.content
      hasContentArray = true
    }
    if (!hasContentArray && !prompt) return fail(400, "请输入要发送的内容", { error: "missing_prompt", fingerprint: "gw-test" })
    if (hasContentArray) userContent = await inlineMedia(userContent, env)
    const requestHasImage = hasImage(userContent, 0)
    let skippedNoVision = 0
    let upstreamTried = false

    const settings = await getSettings(env)
    wantStream = wantStream && settings.stream_enabled

    const nodes = await listNodes(env, chainId)
    if (!nodes.length) {
      return json({ error: "empty_chain", message: "这条链路还没有节点", fingerprint: "gw-test", jumps: [] }, 400)
    }

    const jumps: Jump[] = []
    let okFlag = false
    let content = ""
    let attempts = 0
    let nodeAttempts = 0

    for (const node of orderNodesForAttempt(nodes, 0)) {
      if (nodeAttempts >= settings.max_attempts) break
      if (!node.enabled) continue
      if (requestHasImage && !node.vision) {
        skippedNoVision++
        jumps.push({
          node: node.model,
          nodeId: node.id,
          origin: "",
          keyIndex: -1,
          ok: false,
          status: 0,
          elapsedMs: 0,
          skipped: true,
          error: "跳过（不支持图片）",
        })
        continue
      }
      const untilMs = parseMs(node.banned_until)
      if (untilMs > nowMs()) {
        const remain = Math.max(0, Math.ceil((untilMs - nowMs()) / 1000))
        const mm = Math.floor(remain / 60)
        const ss = remain % 60
        jumps.push({
          node: node.model,
          nodeId: node.id,
          origin: "",
          keyIndex: -1,
          ok: false,
          status: 0,
          elapsedMs: 0,
          skipped: true,
          error: "已跳过（封禁剩余 " + String(mm).padStart(2, "0") + ":" + String(ss).padStart(2, "0") + "）",
        })
        continue
      }
      const origin = await getOrigin(env, node.origin)
      if (!origin || !origin.enabled) {
        jumps.push({
          node: node.model,
          nodeId: node.id,
          origin: "",
          keyIndex: -1,
          ok: false,
          status: 0,
          elapsedMs: 0,
          skipped: true,
          error: "上游已停用",
        })
        continue
      }
      const originName = origin.name || "未知上游"
      const nodeModel = node.model

      const keyOrder = await orderedEnabledKeys(env, node.origin, settings.key_rotation)
      const ordered = keyOrder.list
      if (!ordered.length) {
        nodeAttempts++
        attempts++
        jumps.push({
          node: nodeModel,
          nodeId: node.id,
          origin: originName,
          keyIndex: -1,
          ok: false,
          status: 0,
          elapsedMs: 0,
          skipped: false,
          error: "上游 " + originName + " 没有可用密钥",
        })
        if (!settings.failover_enabled) break
        continue
      }

      const baseUrl = normalizeBase(origin.base_url)
      const timeoutSec = Math.max(1, origin.timeout_sec || settings.node_timeout_sec)
      const payload = {
        model: nodeModel,
        messages: [{ role: "user", content: userContent }],
        stream: wantStream,
        max_tokens: 512,
      }

      let nodeOk = false
      let keysTriedThisNode = 0
      let nodeLastReason = ""
      let nodeInfrFault = false
      let nodeRejected = false

      for (let ki = 0; ki < ordered.length; ki++) {
        const keyRec = ordered[ki]
        const poolIndex = ((keyOrder.start + ki) % ordered.length) + 1
        const keyHeaders = headersOf(origin, keyRec.key)

        const t0 = nowMs()
        let statusCode = 0
        let respText = ""
        let netErr = ""
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), timeoutSec * 1000)
        try {
          upstreamTried = true
          const res = await fetch(baseUrl + "/chat/completions", {
            method: "POST",
            headers: keyHeaders,
            body: JSON.stringify(payload),
            signal: controller.signal,
          })
          statusCode = res.status
          respText = await res.text()
        } catch (err) {
          netErr = String((err as Error)?.message || err)
        } finally {
          clearTimeout(timer)
        }
        const hopMs = nowMs() - t0
        attempts++
        keysTriedThisNode++

        const hopOk = !netErr && statusCode >= 200 && statusCode < 300
        if (hopOk) {
          let hopContent = ""
          if (wantStream && respText.indexOf("data:") >= 0) hopContent = sseToText(respText)
          if (!hopContent) {
            try {
              const parsed = JSON.parse(respText)
              const choice = parsed && parsed.choices && parsed.choices[0]
              if (choice) {
                if (choice.message) {
                  hopContent = String(choice.message.content || "")
                  if (!hopContent && choice.message.reasoning) hopContent = String(choice.message.reasoning)
                } else if (typeof choice.text === "string") {
                  hopContent = choice.text
                }
              }
            } catch {
              /* 保留原始文本兜底 */
            }
          }
          if (!hopContent) hopContent = clip(respText, 2000)

          await keySuccess(env, keyRec.id)
          await nodeSuccess(env, node, settings.reset_on_success)
          if (!content) content = hopContent
          jumps.push({
            node: nodeModel,
            nodeId: node.id,
            origin: originName,
            keyIndex: poolIndex,
            ok: true,
            status: statusCode,
            elapsedMs: hopMs,
            skipped: false,
            error: "",
          })
          okFlag = true
          nodeOk = true
          break
        }

        const isAuthFault = statusCode === 401 || statusCode === 403
        const isClientFault =
          !netErr && !isAuthFault && statusCode >= 400 && statusCode < 500 && statusCode !== 429 && statusCode !== 408
        if (isClientFault) {
          const rejectText = "HTTP " + statusCode + " " + clip(errMsgOf(respText), 160)
          nodeLastReason = rejectText
          nodeRejected = true
          jumps.push({
            node: nodeModel,
            nodeId: node.id,
            origin: originName,
            keyIndex: poolIndex,
            ok: false,
            status: statusCode,
            elapsedMs: hopMs,
            skipped: false,
            error: rejectText,
          })
          break
        }
        if (!isAuthFault) nodeInfrFault = true
        await keyFailure(env, keyRec.id)
        const reason = netErr ? clip(netErr, 180) : "HTTP " + statusCode + " " + clip(errMsgOf(respText), 160)
        nodeLastReason = reason
        jumps.push({
          node: nodeModel,
          nodeId: node.id,
          origin: originName,
          keyIndex: poolIndex,
          ok: false,
          status: statusCode,
          elapsedMs: hopMs,
          skipped: false,
          error: reason,
        })
      }

      if (nodeOk) break

      nodeAttempts++
      const nodeTries = jumps.filter((j) => j.nodeId === node.id && j.keyIndex > 0)
      let sameKeyErr = nodeTries.length > 1
      const firstKeyErr = nodeTries.length ? String(nodeTries[0].error || "") : ""
      for (const row of nodeTries) {
        if (String(row.error || "") !== firstKeyErr) sameKeyErr = false
      }
      const nodeFailReason =
        nodeRejected || (sameKeyErr && firstKeyErr.indexOf("HTTP ") === 0)
          ? "上游拒绝：" + (nodeRejected ? nodeLastReason : firstKeyErr)
          : "所有 " + keysTriedThisNode + " 把密钥失败：" + nodeLastReason
      if (nodeInfrFault) await nodeFailure(env, node, nodeFailReason, settings)
      if (!settings.failover_enabled) break
    }

    const totalMs = nowMs() - startedAt
    let lastFailStatus = 0
    let lastFailError = ""
    let bannedSkips = 0
    for (const row of jumps) {
      if (row.skipped) {
        if (String(row.error || "").indexOf("封禁") >= 0) bannedSkips++
        continue
      }
      if (!row.ok) {
        lastFailStatus = Number(row.status) || 0
        lastFailError = String(row.error || "")
      }
    }
    let testMessage = ""
    if (!okFlag) {
      if (skippedNoVision > 0 && !upstreamTried) {
        testMessage = "请求带图片，但链路里没有标记「支持图片」的节点"
      } else if (
        lastFailStatus >= 400 &&
        lastFailStatus < 500 &&
        lastFailStatus !== 401 &&
        lastFailStatus !== 403 &&
        lastFailStatus !== 429 &&
        lastFailStatus !== 408
      ) {
        testMessage = "上游拒绝了这次请求：" + lastFailError
      } else if (lastFailStatus === 401 || lastFailStatus === 403) {
        testMessage = "密钥被上游拒绝：" + lastFailError
      } else if (!upstreamTried && bannedSkips > 0) {
        testMessage = "链路上的节点都在封禁中，暂时没有可用节点"
      } else {
        testMessage = "链路全部失败，请检查上游密钥或模型名"
      }
    }

    ctx.waitUntil(writeLog(env, chainId, attempts, totalMs, okFlag, jumps))

    return json({
      ok: okFlag,
      jumps,
      content,
      attempts,
      elapsedMs: totalMs,
      stream: wantStream,
      chain_id: chainId,
      status: lastFailStatus,
      message: testMessage,
    })
  } catch (outerErr) {
    const message = String((outerErr as Error)?.message || outerErr)
    return fail(500, message, { error: "test_failed", fingerprint: "gw-test" })
  }
}

// ---------------- 测活 ----------------
interface ProbeKeyResult {
  keyId: string
  masked: string
  ok: boolean
  status: number
  elapsedMs: number
  error: string
}

export async function probeOrigin(env: Env, originId: string): Promise<Response> {
  try {
    const origin = await getOrigin(env, originId)
    if (!origin) return fail(404, "上游不存在", { error: "not_found", fingerprint: "gw-probe" })
    if (!origin.enabled) {
      return json({
        ok: false,
        status: 0,
        elapsedMs: 0,
        error: "上游已停用",
        keys: [],
        models: [],
        modelCount: 0,
        modelsNote: "",
        summary: { total: 0, probed: 0, ok: 0, failed: 0, fastestMs: 0 },
        truncated: false,
      })
    }

    const allKeys = await keysOfOrigin(env, originId, false)
    const enabledKeys = allKeys.filter((k) => k.enabled)
    const totalKeys = enabledKeys.length
    const limit = 10
    const probedCount = Math.min(totalKeys, limit)
    const timeoutSec = Math.min(20, Math.max(1, origin.timeout_sec || 12))
    const baseUrl = normalizeBase(origin.base_url)

    const keyResults: ProbeKeyResult[] = []
    let models: string[] = []
    let okCount = 0
    let failedCount = 0
    let fastestMs = 0
    let firstStatus = 0

    for (let i = 0; i < probedCount; i++) {
      const keyRec = enabledKeys[i]
      const t0 = nowMs()
      let statusCode = 0
      let errText = ""
      let keyModels: string[] = []
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutSec * 1000)
      try {
        const res = await fetch(baseUrl + "/models", {
          method: "GET",
          headers: headersOf(origin, keyRec.key),
          signal: controller.signal,
        })
        statusCode = res.status
        const raw = await res.text()
        let parsed: any = null
        try {
          parsed = JSON.parse(raw)
        } catch {
          parsed = null
        }
        let arr: any[] | null = null
        if (parsed) {
          if (parsed.data && typeof parsed.data.length === "number") arr = parsed.data
          else if (parsed.models && typeof parsed.models.length === "number") arr = parsed.models
          else if (typeof parsed.length === "number") arr = parsed
        }
        if (arr) {
          for (const item of arr) {
            let mid = ""
            if (typeof item === "string") mid = item
            else if (item && item.id) mid = String(item.id)
            else if (item && item.name) mid = String(item.name)
            if (mid) keyModels.push(mid)
          }
        }
        if (statusCode < 200 || statusCode >= 300) errText = "HTTP " + statusCode + " " + clip(errMsgOf(raw), 160)
      } catch (err) {
        errText = clip(String((err as Error)?.message || err), 200)
      } finally {
        clearTimeout(timer)
      }
      const elapsedMs = nowMs() - t0
      const keyOk = !errText && statusCode >= 200 && statusCode < 300
      if (keyOk) {
        okCount++
        if (!firstStatus) firstStatus = statusCode
        if (!fastestMs || elapsedMs < fastestMs) fastestMs = elapsedMs
        if (!models.length && keyModels.length) models = keyModels
        if (keyRec.fail_count > 0) await run(env.DB, "UPDATE keys SET fail_count = 0 WHERE id = ?", keyRec.id)
      } else {
        failedCount++
      }
      keyResults.push({
        keyId: keyRec.id,
        masked: maskKey(keyRec.key),
        ok: keyOk,
        status: statusCode,
        elapsedMs,
        error: keyOk ? "" : errText || "HTTP " + statusCode,
      })
    }

    let modelsNote = ""
    if (!totalKeys) modelsNote = "该上游没有启用的密钥，无法测活"
    else if (!models.length) modelsNote = "没有密钥成功返回可识别的 data 数组，可手填模型名"

    return json({
      ok: okCount > 0,
      status: firstStatus,
      elapsedMs: fastestMs,
      modelCount: models.length,
      models,
      modelsNote,
      error: okCount > 0 ? "" : totalKeys ? "所有测活的密钥都不通" : "该上游没有启用的密钥",
      keys: keyResults,
      summary: { total: totalKeys, probed: probedCount, ok: okCount, failed: failedCount, fastestMs },
      truncated: totalKeys > limit,
    })
  } catch (outerErr) {
    const message = String((outerErr as Error)?.message || outerErr)
    return fail(500, message, { error: "probe_failed", fingerprint: "gw-probe" })
  }
}

export async function probeNode(env: Env, nodeId: string): Promise<Response> {
  try {
    const node = await getNode(env, nodeId)
    if (!node) return fail(404, "节点不存在", { error: "not_found", fingerprint: "gw-node-probe" })
    const origin = await getOrigin(env, node.origin)
    if (!origin) return fail(404, "节点所属上游不存在", { error: "not_found", fingerprint: "gw-node-probe" })
    if (!origin.enabled) {
      return json({
        ok: false,
        model: node.model,
        origin: origin.name,
        error: "上游已停用",
        keys: [],
        summary: { total: 0, probed: 0, ok: 0, failed: 0, fastestMs: 0 },
        truncated: false,
      })
    }

    const allKeys = await keysOfOrigin(env, node.origin, false)
    const enabledKeys = allKeys.filter((k) => k.enabled)
    const totalKeys = enabledKeys.length
    const limit = 10
    const probedCount = Math.min(totalKeys, limit)
    const timeoutSec = Math.min(20, Math.max(1, origin.timeout_sec || 20))
    const baseUrl = normalizeBase(origin.base_url)
    const payload = {
      model: node.model,
      messages: [{ role: "user", content: "ping" }],
      max_tokens: 8,
      stream: false,
    }

    const keyResults: ProbeKeyResult[] = []
    let okCount = 0
    let failedCount = 0
    let fastestMs = 0
    let firstStatus = 0

    for (let i = 0; i < probedCount; i++) {
      const keyRec = enabledKeys[i]
      const t0 = nowMs()
      let statusCode = 0
      let errText = ""
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutSec * 1000)
      try {
        const res = await fetch(baseUrl + "/chat/completions", {
          method: "POST",
          headers: headersOf(origin, keyRec.key),
          body: JSON.stringify(payload),
          signal: controller.signal,
        })
        statusCode = res.status
        const raw = await res.text()
        if (statusCode < 200 || statusCode >= 300) errText = "HTTP " + statusCode + " " + clip(errMsgOf(raw), 160)
      } catch (err) {
        errText = clip(String((err as Error)?.message || err), 200)
      } finally {
        clearTimeout(timer)
      }
      const elapsedMs = nowMs() - t0
      const keyOk = !errText && statusCode >= 200 && statusCode < 300
      if (keyOk) {
        okCount++
        if (!firstStatus) firstStatus = statusCode
        if (!fastestMs || elapsedMs < fastestMs) fastestMs = elapsedMs
        if (keyRec.fail_count > 0) await run(env.DB, "UPDATE keys SET fail_count = 0 WHERE id = ?", keyRec.id)
      } else {
        failedCount++
      }
      keyResults.push({
        keyId: keyRec.id,
        masked: maskKey(keyRec.key),
        ok: keyOk,
        status: statusCode,
        elapsedMs,
        error: keyOk ? "" : errText || "HTTP " + statusCode,
      })
    }

    let banCleared = false
    if (okCount > 0) {
      const wasBanned = String(node.banned_until || "") !== ""
      const wasCooling = parseMs(node.cooldown_until) > nowMs()
      const hadFail = node.fail_count > 0
      if (wasBanned || wasCooling || hadFail) {
        await run(
          env.DB,
          "UPDATE chain_nodes SET banned_until = '', cooldown_until = '', fail_count = 0, ban_count = 0, last_error = '' WHERE id = ?",
          node.id,
        )
        banCleared = true
      }
    }

    return json({
      ok: okCount > 0,
      status: firstStatus,
      elapsedMs: fastestMs,
      model: node.model,
      origin: origin.name,
      error: okCount > 0 ? "" : totalKeys ? "该模型下所有测活的密钥都不通" : "上游没有启用的密钥",
      keys: keyResults,
      summary: { total: totalKeys, probed: probedCount, ok: okCount, failed: failedCount, fastestMs },
      truncated: totalKeys > limit,
      banCleared,
    })
  } catch (outerErr) {
    const message = String((outerErr as Error)?.message || outerErr)
    return fail(500, message, { error: "probe_failed", fingerprint: "gw-node-probe" })
  }
}

// ---------------- 附件上传 / 读取 ----------------
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024
const ALLOWED_EXT = [
  "png", "jpg", "jpeg", "gif", "webp", "bmp", "svg",
  "txt", "md", "markdown", "json", "csv", "log", "yml", "yaml", "xml",
  "html", "htm", "css", "js", "jsx", "ts", "tsx", "py", "go", "java",
  "c", "h", "cpp", "sh", "sql", "ini", "conf",
  "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
]

export async function handleUpload(request: Request, env: Env, url: URL): Promise<Response> {
  try {
    if (!env.BUCKET) {
      return fail(501, "未配置对象存储（R2），暂时无法上传附件", {
        error: "upload_not_configured",
        fingerprint: "gw-upload",
      })
    }
    let form: FormData
    try {
      form = await request.formData()
    } catch {
      return fail(400, "请使用 multipart/form-data 上传 file 字段", { error: "invalid_upload", fingerprint: "gw-upload" })
    }
    const file = form.get("file")
    if (!file || typeof file === "string") {
      return fail(400, "请使用 multipart/form-data 上传 file 字段", { error: "invalid_upload", fingerprint: "gw-upload" })
    }
    const originalName = file.name || ""
    if (file.size > MAX_UPLOAD_BYTES) {
      return fail(413, "单个文件不能超过 4MB", { error: "file_too_large", fingerprint: "gw-upload" })
    }
    const dot = originalName.lastIndexOf(".")
    const ext = dot >= 0 && dot < originalName.length - 1 ? originalName.slice(dot + 1).toLowerCase() : ""
    if (!ext || ALLOWED_EXT.indexOf(ext) < 0) {
      return fail(400, "不支持的文件类型：" + (ext ? "." + ext : "无扩展名"), {
        error: "unsupported_type",
        fingerprint: "gw-upload",
      })
    }
    const safeName = "gw_" + nowMs().toString(36) + "_" + Math.random().toString(36).slice(2, 10) + "." + ext
    const bytes = await file.arrayBuffer()
    await env.BUCKET.put("gw_uploads/" + safeName, bytes, {
      httpMetadata: { contentType: mimeOfExt(ext) },
    })
    const path = "/gw_uploads/" + safeName
    const publicBase = normalizeBase(env.PUBLIC_UPLOAD_BASE || "")
    const uploadUrl = publicBase ? publicBase + "/" + safeName : url.origin + path
    return json({
      ok: true,
      name: safeName,
      originalName,
      size: file.size,
      path,
      url: uploadUrl,
    })
  } catch (outerErr) {
    const message = String((outerErr as Error)?.message || outerErr)
    return fail(500, message, { error: "upload_failed", fingerprint: "gw-upload" })
  }
}

export async function serveUpload(env: Env, name: string): Promise<Response> {
  if (!env.BUCKET) return new Response("Not found", { status: 404 })
  const safe = name.replace(/[^a-zA-Z0-9._-]/g, "")
  if (!safe || safe.indexOf("..") >= 0) return new Response("Not found", { status: 404 })
  const obj = await env.BUCKET.get("gw_uploads/" + safe)
  if (!obj) return new Response("Not found", { status: 404 })
  const ext = safe.split(".").pop() || ""
  return new Response(obj.body, {
    status: 200,
    headers: {
      "content-type": obj.httpMetadata?.contentType || mimeOfExt(ext),
      "cache-control": "public, max-age=3600",
      ...CORS_HEADERS,
    },
  })
}

export { findChainByNameOrAlias, getChain, listKeys }
