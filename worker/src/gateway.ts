// 网关核心：选链、密钥轮询、故障转移、智能封禁、真流式转发、测活与测试台
import {
  dispatchSnapshot,
  findChainByNameOrAlias,
  getChain,
  getNode,
  getOrigin,
  getSettings,
  keysOfOrigin,
  listKeys,
  listNodes,
  modelSnapshot,
  nextCounter,
  originPool,
  routingSnapshot,
  run,
} from "./store"
import type { ChainRow, Env, KeyRow, NodeRow, OriginRow, Settings } from "./types"
import { handleQuota, inspectFirstEvent } from "./quota"
import { modelName, probeBody, probeError } from "../../server/pb_hooks/model-probe.cjs"
import { readGatewayJson } from "./transport"
import {
  CORS_HEADERS,
  clip,
  errMsgOf,
  fail,
  hasImage,
  htmlErrorSummary,
  inlineMedia,
  json,
  looksLikeHtml,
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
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
  snapshot?: Awaited<ReturnType<typeof routingSnapshot>>,
): Promise<Target> {
  const { chains, nodes: allNodes } = snapshot ?? await routingSnapshot(env)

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
    targetChain = chains.find((c) => c.enabled && c.id === chainParam) || targetChain
  } else if (requested && requested !== "auto") {
    let aliasHit = false
    for (let i = 0; i < chains.length; i++) {
      if (chains[i].enabled && chainAlias(chains[i], i) === requested) {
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
        if (!node.enabled || node.model !== requested) continue
        const chainIdx = chains.findIndex((c) => c.enabled && c.id === node.chain_id)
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
  // -1 表示选的是链路而非具体模型；第 0 个节点也可能是显式指定的。
  const startIndex = startNodeId ? nodes.findIndex((n) => n.id === startNodeId) : -1
  return { chain: targetChain, nodes, startIndex }
}

interface OrderedKeys {
  list: KeyRow[]
  start: number
}

// 轮询以稳定的入池顺序为准，不能同时按每次都会变化的 req_count 重排，否则会反复选中同一把。
function orderedEnabledKeys(enabled: KeyRow[], tick: number): OrderedKeys {
  const start = enabled.length > 1 ? (tick - 1) % enabled.length : 0
  return { list: enabled.slice(start).concat(enabled.slice(0, start)), start }
}

function nodeTimeoutMs(origin: OriginRow, settings: Settings): number {
  return Math.max(1, Math.min(origin.timeout_sec || 120, settings.node_timeout_sec || 120)) * 1000
}

function headersOf(origin: OriginRow, key: string): Record<string, string> {
  const headers: Record<string, string> = { "content-type": "application/json", "user-agent": "curl/8.5.0" }
  for (const name of Object.keys(origin.headers || {})) headers[name.toLowerCase()] = String(origin.headers[name])
  headers["authorization"] = "Bearer " + key
  return headers
}

async function recordSuccess(env: Env, keyId: string, nodeId: string, resetOnOk: boolean): Promise<void> {
  const used = nowIso()
  const reset = resetOnOk ? ", fail_count = 0, ban_count = 0" : ""
  await env.DB.batch([
    env.DB.prepare("UPDATE keys SET req_count = req_count + 1, fail_count = 0, last_used = ? WHERE id = ?").bind(used, keyId),
    env.DB.prepare(`UPDATE chain_nodes SET ok_count = ok_count + 1, req_count = req_count + 1,
      last_used = ?, last_error = '', banned_until = '', cooldown_until = ''${reset} WHERE id = ?`).bind(used, nodeId),
  ])
}

async function keyFailure(env: Env, keyId: string): Promise<void> {
  await run(env.DB, "UPDATE keys SET fail_count = fail_count + 1, last_used = ? WHERE id = ?", nowIso(), keyId)
}

async function nodeFailure(env: Env, node: NodeRow, reason: string, settings: Settings): Promise<void> {
  const now = nowMs()
  const duration = Math.max(1, Math.min(settings.max_ban_sec, settings.base_ban_sec * settings.ban_multiplier ** node.ban_count))
  const until = new Date(now + duration * 1000).toISOString()
  const cool = settings.cooldown_sec > 0 ? new Date(now + settings.cooldown_sec * 1000).toISOString() : ""
  // 并发请求可能读到同一份快照，失败累加和阈值判定必须用更新时的数据库值。
  await run(env.DB, `UPDATE chain_nodes SET
    fail_total = fail_total + 1, req_count = req_count + 1, last_used = ?1, last_error = ?2,
    fail_count = CASE WHEN fail_count + 1 >= ?3 THEN 0 ELSE fail_count + 1 END,
    ban_count = ban_count + (fail_count + 1 >= ?3),
    banned_until = CASE WHEN fail_count + 1 >= ?3 THEN MAX(banned_until, ?4) ELSE banned_until END,
    cooldown_until = CASE WHEN fail_count + 1 >= ?3 THEN '' ELSE ?5 END
    WHERE id = ?6`, new Date(now).toISOString(), clip(reason, 480), settings.failed_threshold, until, cool, node.id)
}

/**
 * 节点健康分：冷却中的节点排到最后（按冷却结束时间从早到晚），
 * 其余按连续失败次数、上次是否报错、权重微调。
 */
function nodeHealthScore(node: NodeRow, now: number): number {
  let score = 0
  const cooling = parseMs(node.cooldown_until)
  if (cooling > now) score += 1000 + Math.min(500, Math.round((cooling - now) / 1000))
  score += Math.max(0, node.fail_count || 0) * 10
  if (node.last_error) score += 1
  const weight = Math.max(1, node.weight || 1)
  if (weight > 1) score -= Math.min(5, weight - 1)
  return score
}

/** 加权轮询：按 weight 在 [1, total] 上取一个槽位，权重高的被选中的次数多 */
function weightedOrder(nodes: NodeRow[], tick: number, now: number): NodeRow[] {
  const weights = nodes.map((n) => Math.max(1, n.weight || 1))
  const total = weights.reduce((sum, w) => sum + w, 0)
  if (total <= 0) return nodes.slice()
  const pick = (((tick - 1) % total) + total) % total
  let acc = 0
  let chosen = 0
  for (let i = 0; i < nodes.length; i++) {
    acc += weights[i]
    if (pick < acc) {
      chosen = i
      break
    }
  }
  const rest = nodes.filter((_, i) => i !== chosen).sort((a, b) => nodeHealthScore(a, now) - nodeHealthScore(b, now))
  return [nodes[chosen], ...rest]
}

/**
 * 节点尝试顺序（参考 magpie 的路由组轮询）：
 *   health_rr  健康优先 + 轮询（默认）：仅在同一健康评分组内轮转；
 *   round_robin 纯轮询：只把冷却中的挪到后面；
 *   weighted   加权轮询：按节点 weight 分配被选中的比例，其余按健康分排；
 *   fallback   旧行为：严格按链路顺序，冷却中的排到最后兜底。
 */
async function orderNodesForAttempt(
  env: Env,
  nodes: NodeRow[],
  settings: Settings,
  chainKey: string,
  reservedTick?: number,
  now = nowMs(),
): Promise<NodeRow[]> {
  if (nodes.length <= 1) return nodes.slice()
  const mode = settings.routing_mode || "health_rr"
  const ready: NodeRow[] = []
  const cooling: NodeRow[] = []
  for (const node of nodes) (parseMs(node.cooldown_until) > now ? cooling : ready).push(node)
  cooling.sort((a, b) => parseMs(a.cooldown_until) - parseMs(b.cooldown_until))
  if (mode === "fallback" || ready.length < 2) return ready.concat(cooling)

  const tick = reservedTick ?? await nextCounter(env, "rr:" + (chainKey || "auto"))
  if (mode === "weighted") return weightedOrder(ready, tick, now).concat(cooling)

  // 先分组后取模：一个冷却或降分节点不应让它的下一个邻居获得双倍流量。
  const rotate = (group: NodeRow[]) => {
    const offset = (tick - 1) % group.length
    return group.slice(offset).concat(group.slice(0, offset))
  }
  if (mode === "round_robin") return rotate(ready).concat(cooling)
  const groups = new Map<number, NodeRow[]>()
  for (const node of ready) {
    const score = nodeHealthScore(node, now)
    const group = groups.get(score)
    if (group) group.push(node)
    else groups.set(score, [node])
  }
  return [...groups].sort(([a], [b]) => a - b).flatMap(([, group]) => rotate(group)).concat(cooling)
}

type FailureKind = "none" | "key" | "edge" | "fault" | "client"

function isJsonErrorBody(raw: string): boolean {
  try {
    const obj = JSON.parse(raw)
    return !!(obj && typeof obj === "object" && (obj.error || obj.message))
  } catch {
    return false
  }
}

/**
 * 失败归类：
 *   none   成功
 *   key    401 / JSON 形式的 403 → 只记密钥失败，不罚节点
 *   edge   403 但响应是 HTML（Azure Application Gateway / WAF / Nginx 错误页）或非 JSON
 *          → 这是上游入口层拦截，算上游故障：节点冷却/封禁，换下一个节点，绝不把 HTML 抛给调用方
 *   fault  网络错误、超时、5xx、408、429 → 上游故障，可罚节点
 *   client 400/404/422 等请求本身被拒 → 不罚节点不罚密钥，但换下一个节点试
 */
function classifyFailure(status: number, netErr: string, respText: string, contentType: string): FailureKind {
  if (netErr) return "fault"
  const html = looksLikeHtml(respText, contentType)
  if (status >= 200 && status < 300) return html ? "edge" : "none"
  if (status === 401) return "key"
  if (status === 403) return html || !isJsonErrorBody(respText) ? "edge" : "key"
  if (status === 408 || status === 429) return "fault"
  if (status >= 500) return "fault"
  if (status >= 400) return "client"
  return "fault"
}

/** 把一次失败变成一句人话（截断、去 HTML、去换行） */
function describeFailure(
  status: number,
  netErr: string,
  respText: string,
  contentType: string,
  timedOut: boolean,
): string {
  if (netErr) {
    if (timedOut) return "请求超时（" + clip(netErr, 60) + "）"
    return "网络错误：" + clip(netErr, 120)
  }
  if (looksLikeHtml(respText, contentType)) {
    return "上游边缘网关拒绝 HTTP " + status + "（" + htmlErrorSummary(respText) + "）"
  }
  return "HTTP " + status + " " + clip(errMsgOf(respText, contentType), 140)
}

/** 流式转发时加空闲看门狗：多久没收到新分片就中断，避免半死的长连接一直挂着 */
function relayStreamWithIdle(
  body: ReadableStream<Uint8Array>,
  controller: AbortController,
  idleMs: number,
  cleanup: () => void = () => undefined,
): ReadableStream<Uint8Array> {
  const reader = body.getReader()
  let timer: ReturnType<typeof setTimeout> | null = null
  const clear = () => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }
  return new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      clear()
      timer = setTimeout(() => {
        try {
          controller.abort()
        } catch {
          /* 忽略 */
        }
      }, idleMs)
      try {
        const { done, value } = await reader.read()
        clear()
        if (done) {
          cleanup()
          ctrl.close()
          return
        }
        if (value) ctrl.enqueue(value)
      } catch (err) {
        clear()
        cleanup()
        controller.abort()
        void reader.cancel(err).catch(() => undefined)
        try {
          ctrl.error(err)
        } catch {
          /* 流已关闭 */
        }
      }
    },
    cancel(reason) {
      clear()
      cleanup()
      try {
        controller.abort()
      } catch {
        /* 忽略 */
      }
      return reader.cancel(reason).catch(() => undefined)
    },
  })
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
  quotaEvents?: string[]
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

    request.signal.throwIfAborted()
    const snapshot = await routingSnapshot(env)
    const routeMs = nowMs() - startedAt
    const settings = snapshot.settings
    if (settings.gateway_key) {
      const auth = request.headers.get("authorization") || ""
      const token = auth.replace(/^Bearer\s+/i, "").trim()
      if (token !== settings.gateway_key) {
        const message = "网关访问密钥不正确"
        return json({ error: { message, type: "gateway_auth_error" }, message, fingerprint: fingerprint() }, 401)
      }
    }

    // Authenticate before inflating anything; invalid bodies never advance routing counters.
    const inputStart = nowMs()
    const body = await readGatewayJson(request)
    if (body instanceof Response) return body
    const inputMs = nowMs() - inputStart
    request.signal.throwIfAborted()

    const requested = String(body.model || "").trim()
    const chainParam = String(body.chain_id || url.searchParams.get("chain_id") || "")
    const wantStream = body.stream === true && settings.stream_enabled && target.kind !== "embedding"
    const requestHasImage = hasImage(body, 0)
    let upstreamTried = false

    const { chain, nodes, startIndex } = await resolveTarget(env, requested, chainParam, snapshot)
    // 先筛选再轮询，避免已停用、封禁或不支持图片的节点占用正常节点的轮次。
    const base = startIndex > 0 ? nodes.slice(startIndex).concat(nodes.slice(0, startIndex)) : nodes
    const enabledNodes = base.filter((node) => node.enabled)
    const candidates = requestHasImage ? enabledNodes.filter((node) => node.vision) : enabledNodes
    const skippedNoVision = enabledNodes.length - candidates.length
    const now = nowMs()
    const eligible = candidates.filter((node) => parseMs(node.banned_until) <= now)
    if (!eligible.length && candidates.length) {
      const first = candidates.reduce((a, b) => parseMs(a.banned_until) <= parseMs(b.banned_until) ? a : b)
      const waitMs = parseMs(first.banned_until) - now
      if (waitMs <= 2500 && now + waitMs < startedAt + settings.request_budget_sec * 1000 - 1000) {
        await sleep(waitMs)
        request.signal.throwIfAborted()
        eligible.push(first)
      }
    }
    const chainKey = chain?.id || requested || "auto"
    // 预测和实际排序共用一个时间点，避免 D1 往返期间恰好跨过冷却截止时间。
    const orderTime = nowMs()
    const order = async (list: NodeRow[], tick: number) => {
      const ordered = await orderNodesForAttempt(env, list, settings, chainKey, tick, orderTime)
      if (startIndex >= 0) {
        const index = ordered.findIndex((node) => node.model === requested && parseMs(node.cooldown_until) <= orderTime)
        if (index > 0) ordered.unshift(...ordered.splice(index, 1))
      }
      return ordered
    }
    const nextTick = settings.routing_mode === "fallback" ? 1 : snapshot.nextTicks.get(chainKey) ?? 1
    const predicted = settings.key_rotation && eligible.length > 1 ? await order(eligible, nextTick) : null
    const hint = predicted ? { origin: predicted[0].origin, tick: nextTick } : undefined
    const dispatch = await dispatchSnapshot(env, eligible.map((node) => node.origin), chainKey, settings, hint)
    const available = eligible.filter((node) => dispatch.pools.has(node.origin))
    const withKeys = available.filter((node) => dispatch.pools.get(node.origin)?.enabled.length)
    const attemptNodes = predicted && dispatch.tick === nextTick && withKeys.length === eligible.length
      ? predicted : await order(withKeys, dispatch.tick)
    // Resolve uploaded media once per request, not once per failing provider.
    const basePayload = { ...body }
    delete basePayload.model
    delete basePayload.stream
    delete basePayload.chain_id
    const prepared = await inlineMedia(basePayload, env) as Record<string, unknown>

    const budgetMs = Math.max(5, Number(settings.request_budget_sec) || 100) * 1000
    const deadline = startedAt + budgetMs
    const maxNodes = Math.max(1, Math.min(16, Number(settings.max_attempts) || 8))
    const idleMs = Math.max(5, Number(settings.stream_idle_sec) || 90) * 1000
    const retrySameNode = settings.retry_same_node !== false

    let attempts = 0
    let nodeAttempts = 0
    let okFlag = false
    let lastErr = available.length && !withKeys.length ? "当前链路的上游没有可用密钥" : ""
    let lastStatus = 503
    let okKeyInfo: Record<string, unknown> | null = null
    let okNodeLabel = ""
    let firstDispatchMs = 0
    let retryAfter = 0
    const quotaEvents: string[] = []
    const triedNodes: Array<Record<string, unknown>> = []

    let successResponse: Response | null = null
    // 至少有一次是上游故障（网络 / 超时 / 5xx / 429 / 边缘网关拦截）
    let anyFault = false
    // 最近一次「请求本身被拒」的 4xx（请求体、模型名等），仅当全程没有任何上游故障时才回给调用方
    let clientReject: { status: number; message: string } | null = null
    let sawAttempt = false
    let sawNon429Failure = false

    for (let ni = 0; ni < attemptNodes.length; ni++) {
      request.signal.throwIfAborted()
      const node = attemptNodes[ni]
      if (nodeAttempts >= maxNodes) break
      if (nowMs() >= deadline) break
      const pool = dispatch.pools.get(node.origin)
      if (!pool) continue
      const { origin, enabled } = pool
      // 上一个模型可能刚刚耗尽这个池。没有实际请求就不消耗节点预算或尝试次数。
      if (!enabled.length) {
        if (!lastErr) lastErr = "上游 " + origin.name + " 没有可用密钥"
        continue
      }
      // Reserve only for an origin actually used. Reserving unused pools skews
      // key rotation when node round-robin and key pool sizes share a divisor.
      const tick = pool.keyTick ?? (settings.key_rotation && enabled.length > 1 ? await nextCounter(env, "rrkey:" + origin.id) : 1)
      // 同池的后续模型各取一次号，不复用已经消耗的首选密钥号。
      pool.keyTick = undefined
      const originName = origin.name || "未知上游"
      const nodeModel = node.model

      const keyOrder = orderedEnabledKeys(enabled, tick)
      const ordered = keyOrder.list

      const payload: Record<string, unknown> = { ...prepared, model: nodeModel }
      // Do not inject an unsupported `stream` field into embeddings/audio APIs.
      if (target.kind === "chat" || target.kind === "completion" || "stream" in body) payload.stream = wantStream
      const outboundBody = JSON.stringify(payload)

      const baseUrl = normalizeBase(origin.base_url)
      const timeoutMs = nodeTimeoutMs(origin, settings)
      const hasAlternative = settings.failover_enabled && nodeAttempts + 1 < maxNodes && attemptNodes.slice(ni + 1).some((candidate) =>
        parseMs(candidate.cooldown_until) <= nowMs() && (dispatch.pools.get(candidate.origin)?.enabled.length || 0) > 0)

      const nodeKeyTries: KeyTry[] = []
      let nodeOk = false
      let keysTriedThisNode = 0
      let nodeLastReason = ""
      let nodeFault = false
      let edgeBlocked = false
      let nodeRejected = false
      let providerFault = false

      for (let ki = 0; ki < ordered.length; ki++) {
        const keyRec = ordered[ki]
        const poolIndex = ((keyOrder.start + ki) % ordered.length) + 1
        const keyHeaders = headersOf(origin, keyRec.key)
        // 同一把钥匙在同一节点上最多试 2 次（第二次只针对可重试的故障）
        const maxTriesForKey = retrySameNode ? 2 : 1

        for (let keyTry = 0; keyTry < maxTriesForKey; keyTry++) {
          request.signal.throwIfAborted()
          const remaining = deadline - nowMs()
          if (remaining <= 0) break
          const attemptTimeoutMs = Math.min(timeoutMs, remaining)

          const t0 = nowMs()
          let statusCode = 0
          let netErr = ""
          let timedOut = false
          let respText = ""
          let contentType = ""
          let sseBody: ReadableStream<Uint8Array> | null = null
          let binaryBody: ReadableStream<Uint8Array> | null = null
          let response: Response | null = null
          const controller = new AbortController()
          const onAbort = () => controller.abort(request.signal.reason)
          const cleanup = () => request.signal.removeEventListener("abort", onAbort)
          request.signal.addEventListener("abort", onAbort, { once: true })
          if (request.signal.aborted) onAbort()
          const timer = setTimeout(() => {
            timedOut = true
            controller.abort()
          }, attemptTimeoutMs)
          try {
            if (!upstreamTried) firstDispatchMs = t0 - startedAt
            upstreamTried = true
            sawAttempt = true
            response = await fetch(baseUrl + target.endpoint, {
              method: "POST",
              headers: keyHeaders,
              body: outboundBody,
              signal: controller.signal,
            })
            statusCode = response.status
            contentType = response.headers.get("content-type") || ""
            const isSseSuccess = response.ok && wantStream && contentType.toLowerCase().includes("text/event-stream")
            if (isSseSuccess && response.body && origin.auto_remove_exhausted) {
              const first = await inspectFirstEvent(response.body)
              sseBody = first.body
              respText = first.error
            } else if (isSseSuccess) {
              sseBody = response.body
            } else if (response.ok && /^(audio\/|image\/|video\/|application\/(octet-stream|pdf))/i.test(contentType)) {
              binaryBody = response.body
            } else {
              respText = await response.text()
            }
          } catch (err) {
            netErr = String((err as Error)?.message || err)
            sseBody = null
          }
          clearTimeout(timer)
          if (!sseBody && !binaryBody) cleanup()
          request.signal.throwIfAborted()
          if (statusCode === 429 || statusCode === 503) {
            const value = response?.headers.get("retry-after") || ""
            const seconds = /^\d+(\.\d+)?$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - nowMs()) / 1000)
            if (Number.isFinite(seconds) && seconds > 0) retryAfter = Math.max(retryAfter, Math.min(3600, seconds))
          }

          const keyMs = nowMs() - t0
          attempts++
          keysTriedThisNode++

          const quota = !netErr && !sseBody && !binaryBody && origin.auto_remove_exhausted
            ? await handleQuota(env, origin, keyRec, statusCode, respText, contentType) : null
          if (quota) {
            nodeLastReason = lastErr = quota.message
            lastStatus = statusCode === 200 ? 402 : statusCode
            sawNon429Failure = true
            quotaEvents.push(`${originName} · ${maskKey(keyRec.key)}：${quota.message}`)
            nodeKeyTries.push({ keyId: keyRec.id, masked: maskKey(keyRec.key), index: poolIndex,
              ok: false, status: statusCode, elapsedMs: keyMs, error: quota.message })
            // 同一上游的其它模型也不能再使用这把耗尽的密钥；不改动本轮迭代的 ordered。
            pool.enabled = pool.enabled.filter((key) => key.id !== keyRec.id)
            break
          }
          const kind = classifyFailure(statusCode, netErr, respText, contentType)
          if (kind === "none") {
            // 数据库统计不能阻塞 SSE 首字，也不能让已经成功的付费调用变成 500。
            ctx.waitUntil(recordSuccess(env, keyRec.id, node.id, settings.reset_on_success)
              .catch(() => console.warn("gateway: success counters unavailable")))
            okFlag = true
            nodeOk = true
            okNodeLabel = originName + "/" + nodeModel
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

            // Allow edge compression only on buffered JSON. Never buffer SSE or transform media.
            const allowCompression = !sseBody && !binaryBody &&
              /^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(contentType) &&
              !/\bno-transform\b/i.test(response?.headers.get("cache-control") || "")
            const headers = new Headers({
              "content-type": contentType || "application/json; charset=utf-8",
              "cache-control": allowCompression ? "private, no-store" : "no-store, no-transform",
              "x-content-type-options": "nosniff",
              ...CORS_HEADERS,
            })
            for (const [name, value] of response?.headers || []) {
              if (/^(x-request-id|request-id|retry-after|content-disposition|x-ratelimit-[a-z-]+)$/.test(name)) headers.set(name, value)
            }
            if (allowCompression) headers.set("vary", "Accept-Encoding")
            if (sseBody) headers.set("x-accel-buffering", "no")
            const relayBody = sseBody || binaryBody
            successResponse = new Response(statusCode === 204 || statusCode === 205 ? null
              : relayBody ? relayStreamWithIdle(relayBody, controller, idleMs, cleanup) : respText, {
              status: statusCode, headers,
            })
            break
          }

          const reason = describeFailure(statusCode, netErr, respText, contentType, timedOut)
          nodeLastReason = reason
          lastStatus = statusCode || 502
          lastErr = reason
          nodeKeyTries.push({
            keyId: keyRec.id,
            masked: maskKey(keyRec.key),
            index: poolIndex,
            ok: false,
            status: statusCode,
            elapsedMs: keyMs,
            error: clip(reason, 200),
          })

          if (kind === "client") {
            sawNon429Failure = true
            // 请求本身被拒（模型名不对、参数非法）：不罚节点、不罚密钥，但换下一个节点试
            nodeRejected = true
            clientReject = { status: statusCode, message: reason }
            break
          }

          if (kind === "key") {
            sawNon429Failure = true
            // 401 / JSON 形式的 403：密钥问题，只记密钥失败，换下一把钥匙
            ctx.waitUntil(keyFailure(env, keyRec.id).catch(() => console.warn("gateway: key counters unavailable")))
            break
          }

          // fault / edge：上游故障（含 Azure App Gateway 这类边缘网关的 HTML 403）
          nodeFault = true
          edgeBlocked = kind === "edge"
          anyFault = true
          if (statusCode !== 429) sawNon429Failure = true
          if (kind === "fault") ctx.waitUntil(keyFailure(env, keyRec.id).catch(() => console.warn("gateway: key counters unavailable")))
          // Timeout / transport / 5xx usually affect the provider, not one API key.
          // Try a healthy alternative first; never double a timeout on the same provider.
          providerFault = kind === "fault" && statusCode !== 429
          const canRetrySame = kind === "fault" && !timedOut && statusCode !== 408 && !hasAlternative
            && (statusCode !== 429 || ordered.length === 1) && retryAfter <= 2
            && keyTry + 1 < maxTriesForKey && deadline - nowMs() > 3000
          if (canRetrySame) {
            await sleep(Math.max(retryAfter * 1000, 150 + Math.floor(Math.random() * 100)))
            continue
          }
          // 这个节点不行，换下一个节点
          break
        }

        // HTML 拦截来自整个入口，换同站密钥只会增加故障转移延迟。
        if (nodeOk || nodeRejected || edgeBlocked || providerFault || nowMs() >= deadline) break
      }

      if (nodeOk) break

      nodeAttempts++
      const nodeFailReason = clip(nodeLastReason, 480)
      if (nodeFault) await nodeFailure(env, node, "上游 " + originName + "：" + nodeFailReason, settings)
      lastErr = clip("上游 " + originName + "（" + nodeModel + "）：" + nodeLastReason, 400)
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

    if (!candidates.length && skippedNoVision > 0) {
      lastErr = "请求带图片，但链路里没有标记「支持图片」的节点"
      lastStatus = 400
      clientReject = { status: 400, message: lastErr }
    }

    const totalMs = nowMs() - startedAt
    const detail: LogDetail = {
      endpoint: target.kind,
      model: requested || "auto",
      stream: wantStream,
      error: okFlag ? "" : lastErr,
      nodeAttempts: nodeAttempts + Number(okFlag),
      keyAttempts: attempts,
      skippedNoVision,
      okKey: okKeyInfo,
      ...(quotaEvents.length ? { quotaEvents } : {}),
      nodes: triedNodes,
    }
    ctx.waitUntil(writeLog(env, chain ? chain.id : "", attempts, totalMs, okFlag, detail))

    if (okFlag && successResponse) {
      const headers = new Headers(successResponse.headers)
      headers.set("x-gateway-attempts", String(attempts))
      headers.set("server-timing", `dispatch;dur=${firstDispatchMs}, gateway;dur=${totalMs}, route;dur=${routeMs}, input;dur=${inputMs}`)
      // HTTP 头不能直接容纳中文名称；普通 ASCII 值保持原格式。
      if (okNodeLabel) headers.set("x-gateway-node", /[^\x20-\x7e]/.test(okNodeLabel) ? encodeURI(okNodeLabel) : okNodeLabel)
      return new Response(successResponse.body, { status: successResponse.status, headers })
    }

    const summary = triedNodes
      .filter((row) => !row.skipped)
      .map((row) => "[" + String(row.origin || "?") + "/" + String(row.model || "?") + "] " + String(row.error || "失败"))
    const message = summary.length ? "所有上游都失败：" + clip(summary.join("；"), 900) : lastErr || "网关没有可用节点"
    const detailList = triedNodes
      .filter((row) => !row.skipped)
      .slice(0, 16)
      .map((row) => ({
        origin: String(row.origin || ""),
        model: String(row.model || ""),
        error: clip(String(row.error || ""), 200),
        keysTried: Number(row.keysTried || 0),
      }))

    // 「请求本身被拒」且全程没有上游故障 → 原样把 4xx 交回去，让调用方自己改请求
    const clientStatuses = [400, 405, 409, 413, 415, 422]
    if (!anyFault && clientReject && clientStatuses.indexOf(clientReject.status) >= 0) {
      return json(
        {
          error: { message: clientReject.message, type: "gateway_request_rejected" },
          message: clientReject.message,
          fingerprint: fingerprint(),
          upstream_status: clientReject.status,
          attempts: detailList,
        },
        clientReject.status,
      )
    }

    // 其余情况（超时 / 5xx / 429 / 边缘网关拦截 / 节点全在封禁或冷却）统一回 503 或 429，
    // 并显式告诉客户端「可以重试」（x-should-retry: true），避免一次抖动就中断整轮对话。
    const retryStatus = sawAttempt && !sawNon429Failure && lastStatus === 429 ? 429 : 503
    const retryHeaders: Record<string, string> = {
      "x-should-retry": "true",
      "retry-after": String(retryAfter || (retryStatus === 429 ? 3 : 2)),
      "x-gateway-attempts": String(attempts),
    }
    return json(
      {
        error: { message, type: "gateway_error", retryable: true },
        message,
        fingerprint: fingerprint(),
        upstream_status: lastStatus,
        attempts: detailList,
      },
      retryStatus,
      retryHeaders,
    )
  } catch (outerErr) {
    if (request.signal.aborted) return json({ error: { message: "请求已取消", type: "request_cancelled" } }, 499)
    console.error("gateway: request failed", String(outerErr))
    const message = "网关暂时不可用，请稍后重试"
    return json(
      { error: { message, type: "gateway_error" }, message, fingerprint: fingerprint() },
      503,
      { "x-should-retry": "true", "retry-after": "2" },
    )
  }
}

export async function handleModels(env: Env): Promise<Response> {
  try {
    const start = nowMs()
    const { chains, nodes, origins } = await modelSnapshot(env)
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
    return json({ object: "list", data }, 200, { "server-timing": `models;dur=${nowMs() - start}` })
  } catch (outerErr) {
    const message = String((outerErr as Error)?.message || outerErr)
    return fail(500, message)
  }
}

// ---------------- 测试台 ----------------
export async function handleTest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const startedAt = nowMs()
  try {
    const body = await request.json<Record<string, unknown>>().catch(() => null)
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400, "测试参数格式不正确")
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

    const deadline = startedAt + Math.max(5, settings.request_budget_sec || 100) * 1000
    const nodes = await listNodes(env, chainId)
    if (!nodes.length) {
      return json({ error: "empty_chain", message: "这条链路还没有节点", fingerprint: "gw-test", jumps: [] }, 400)
    }

    const jumps: Jump[] = []
    let okFlag = false
    let content = ""
    let attempts = 0
    let nodeAttempts = 0

    let receivedSse = false
    const activeNodes = nodes.filter((n) => n.enabled)
    for (const node of await orderNodesForAttempt(env, activeNodes, settings, chainId || "test")) {
      if (nodeAttempts >= Math.max(1, Math.min(16, settings.max_attempts || 8)) || nowMs() >= deadline) break
      request.signal.throwIfAborted()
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
      const { origin, enabled, tick } = await originPool(env, node.origin, settings.key_rotation)
      if (!origin) {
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

      const keyOrder = orderedEnabledKeys(enabled, tick)
      const ordered = keyOrder.list
      if (!ordered.length) {
        jumps.push({
          node: nodeModel,
          nodeId: node.id,
          origin: originName,
          keyIndex: -1,
          ok: false,
          status: 0,
          elapsedMs: 0,
          skipped: true,
          error: "上游 " + originName + " 没有可用密钥",
        })
        continue
      }

      const baseUrl = normalizeBase(origin.base_url)
      const timeoutMs = nodeTimeoutMs(origin, settings)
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
        let contentType = ""
        let netErr = ""
        const remaining = deadline - t0
        if (remaining <= 0) break
        request.signal.throwIfAborted()
        const controller = new AbortController()
        const cancel = () => controller.abort(request.signal.reason)
        request.signal.addEventListener("abort", cancel, { once: true })
        const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, remaining))
        try {
          upstreamTried = true
          const res = await fetch(baseUrl + "/chat/completions", {
            method: "POST",
            headers: keyHeaders,
            body: JSON.stringify(payload),
            signal: controller.signal,
          })
          statusCode = res.status
          contentType = res.headers.get("content-type") || ""
          respText = await res.text()
        } catch (err) {
          netErr = String((err as Error)?.message || err)
        } finally {
          clearTimeout(timer)
          request.signal.removeEventListener("abort", cancel)
        }
        request.signal.throwIfAborted()
        const hopMs = nowMs() - t0
        attempts++
        keysTriedThisNode++

        const quota = !netErr && origin.auto_remove_exhausted
          ? await handleQuota(env, origin, keyRec, statusCode, respText, contentType) : null
        if (quota) {
          nodeLastReason = quota.message
          jumps.push({ node: nodeModel, nodeId: node.id, origin: originName, keyIndex: poolIndex,
            ok: false, status: statusCode, elapsedMs: hopMs, skipped: false, error: quota.message })
          continue
        }
        const kind = classifyFailure(statusCode, netErr, respText, contentType)
        if (kind === "none") {
          let hopContent = ""
          receivedSse = contentType.toLowerCase().includes("text/event-stream") && /^data:/m.test(respText)
          if (receivedSse) hopContent = sseToText(respText)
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

          await recordSuccess(env, keyRec.id, node.id, settings.reset_on_success)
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

        if (kind === "client") {
          const rejectText = describeFailure(statusCode, netErr, respText, contentType, false)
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
        if (kind !== "key") nodeInfrFault = true
        if (kind === "fault" || kind === "key") await keyFailure(env, keyRec.id)
        const reason = describeFailure(statusCode, netErr, respText, contentType, controller.signal.aborted)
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
        if (kind === "edge" || (kind === "fault" && statusCode !== 429)) break
      }

      if (nodeOk) break

      nodeAttempts++
      const nodeFailReason = nodeRejected
        ? "上游拒绝：" + nodeLastReason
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
      if (lastFailError.startsWith("额度用尽")) {
        testMessage = lastFailError
      } else if (skippedNoVision > 0 && skippedNoVision === activeNodes.length) {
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
        // 403 但上游回的是 HTML 错误页 → 已经按边缘网关拦截记账，提示别误导成钥匙问题
        testMessage = lastFailError.indexOf("边缘网关") >= 0
          ? "上游边缘网关拦截了请求（节点已进冷却，会自动切其它节点）：" + lastFailError
          : "密钥被上游拒绝：" + lastFailError
      } else if (!upstreamTried && bannedSkips > 0 && bannedSkips + skippedNoVision === activeNodes.length) {
        testMessage = "符合条件的节点都在封禁中，暂时没有可用节点"
      } else if (!upstreamTried) {
        testMessage = "没有可用节点，请检查上游和密钥的启用状态"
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
      stream: receivedSse,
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
  removed: boolean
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
    let modelsKeyId = ""
    let okCount = 0
    let failedCount = 0
    let fastestMs = 0
    let firstStatus = 0

    for (let i = 0; i < probedCount; i++) {
      const keyRec = enabledKeys[i]
      const t0 = nowMs()
      let statusCode = 0
      let errText = ""
      let removed = false
      const keyModels: string[] = []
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
        let parsed: { data?: unknown; models?: unknown } | null
        try {
          parsed = JSON.parse(raw)
        } catch {
          parsed = null
        }
        const arr = parsed?.data ?? parsed?.models ?? parsed
        if (Array.isArray(arr)) {
          for (const item of arr) {
            let mid = ""
            if (typeof item === "string") mid = item
            else if (item && item.id) mid = String(item.id)
            else if (item && item.name) mid = String(item.name)
            if (mid) keyModels.push(mid)
          }
        }
        const type = res.headers.get("content-type") || ""
        const quota = await handleQuota(env, origin, keyRec, statusCode, raw, type)
        removed = quota?.removed ?? false
        if (quota) errText = quota.message
        else if (!res.ok || looksLikeHtml(raw, type)) errText = describeFailure(statusCode, "", raw, type, false)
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
        if (!models.length && keyModels.length) {
          models = keyModels
          modelsKeyId = keyRec.id
        }
        if (keyRec.fail_count > 0) await run(env.DB, "UPDATE keys SET fail_count = 0 WHERE id = ?", keyRec.id)
      } else {
        failedCount++
      }
      keyResults.push({
        removed,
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
      modelsKeyId,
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

/** 管理台手动测活：只测指定上游的一把启用密钥，不调度、重试、记账或清理额度。 */
export async function probeModel(env: Env, originId: string, request: Request): Promise<Response> {
  const input = await request.json<{ model?: unknown; keyId?: unknown }>().catch(() => null)
  const model = modelName(input?.model)
  if (!model) return fail(400, "请输入有效模型名（最多 200 字符）")
  const origin = await getOrigin(env, originId)
  if (!origin) return fail(404, "上游不存在")
  if (!origin.enabled) return fail(409, "上游已停用")
  const keys = await keysOfOrigin(env, originId, true)
  const key = input?.keyId ? keys.find((row) => row.id === input.keyId) : keys[0]
  if (!key?.key) return fail(409, "测活密钥不可用，请刷新上游配置")

  const start = nowMs()
  const timeout = AbortSignal.timeout(Math.min(20, Math.max(1, origin.timeout_sec)) * 1000)
  const signal = AbortSignal.any([request.signal, timeout])
  let status = 0
  let error: string
  try {
    const res = await fetch(normalizeBase(origin.base_url) + "/chat/completions", {
      method: "POST", headers: headersOf(origin, key.key), body: probeBody(model), redirect: "manual", signal,
    })
    status = res.status
    let raw = ""
    if (res.ok && res.body) {
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let size = 0
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        size += chunk.value.byteLength
        if (size > 65536) {
          await reader.cancel()
          return json({ ok: false, status, elapsedMs: nowMs() - start, error: "测活响应过大" })
        }
        raw += decoder.decode(chunk.value, { stream: true })
      }
      raw += decoder.decode()
    } else await res.body?.cancel()
    error = probeError(status, raw)
  } catch {
    error = timeout.aborted ? "测活超时" : "连接上游失败"
  }
  return json({ ok: !error, status, elapsedMs: nowMs() - start, error })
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
      let removed = false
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
        const type = res.headers.get("content-type") || ""
        const quota = await handleQuota(env, origin, keyRec, statusCode, raw, type)
        removed = quota?.removed ?? false
        if (quota) errText = quota.message
        else if (!res.ok || looksLikeHtml(raw, type)) errText = describeFailure(statusCode, "", raw, type, false)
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
        removed,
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
