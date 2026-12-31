import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { adminHeaders, clearAdminToken } from "@/lib/adminAuth"
import { ApiError, dashboardPath, getPocketBaseUrl, matchVibexPrefix, request } from "@/lib/gatewayApi"

export type OriginRow = {
  id: string
  name: string
  base_url: string
  headers: Record<string, string> | null
  timeout_sec: number
  auto_remove_exhausted: boolean
  enabled: boolean
  sort: number
}

export type KeyRow = {
  id: string
  originId: string
  originName: string
  masked: string
  label: string
  enabled: boolean
  req_count: number
  fail_count: number
  last_used: string
}

export type ChainRow = {
  id: string
  name: string
  alias: string
  sort: number
  enabled: boolean
}

export type NodeStatus = "healthy" | "cooling" | "banned" | "disabled" | "nokey"

// Match both Workers and PocketBase when importing chains without explicit aliases.
function chainAlias(chain: ChainRow, index: number) {
  return chain.alias || (index === 0 ? "auto" : `chain-${index + 1}`)
}

export type NodeState = {
  id: string
  chain_id: string
  model: string
  originId: string
  originName: string
  position: number
  weight?: number
  enabled: boolean
  originEnabled: boolean
  failCount: number
  failTotal: number
  okCount: number
  banCount: number
  bannedUntil: string
  bannedRemainSec: number
  cooldownUntil?: string
  cooldownRemainSec?: number
  nodeStatus: NodeStatus
  enabledKeyCount: number
  vision: boolean
  successRate: number
  lastError: string
}

export type OriginLive = {
  id: string
  originName: string
  base_url?: string
  enabled?: boolean
  timeout_sec?: number
  keyCount: number
  enabledKeyCount?: number
  nodeCount?: number
  cursorIndex: number
}

export type Summary = {
  available: number
  cooling: number
  banned: number
  noKey?: number
  todayRequests: number
}

export type Settings = {
  id?: string
  failed_threshold: number
  base_ban_sec: number
  ban_multiplier: number
  max_ban_sec: number
  cooldown_sec: number
  reset_on_success: boolean
  node_timeout_sec: number
  max_attempts: number
  gateway_key: string
  failover_enabled: boolean
  key_rotation: boolean
  stream_enabled: boolean
  routing_mode?: string
  request_budget_sec?: number
  retry_same_node?: boolean
  stream_idle_sec?: number
}

export type LogRow = {
  id: string
  chain_id: string
  attempts: number
  elapsed_ms: number
  ok: boolean
  detail: unknown
  created: string
}

export type TestJump = {
  node: string
  nodeId?: string
  origin: string
  keyIndex: number
  ok: boolean
  status: number
  elapsedMs: number
  error: string
  skipped: boolean
}

export type ProbeKeyResult = {
  removed?: boolean
  keyId: string
  masked: string
  ok: boolean
  status: number
  elapsedMs: number
  error: string
}

export type ProbeSummary = {
  total: number
  probed: number
  ok: number
  failed: number
  fastestMs: number
}

export type ProbeResult = {
  ok: boolean
  status: number
  elapsedMs: number
  modelCount: number
  modelsKeyId?: string
  models: string[]
  modelsNote: string
  error: string
  keys: ProbeKeyResult[]
  summary: ProbeSummary
  truncated: boolean
}

export type NodeProbeResult = {
  ok: boolean
  status: number
  elapsedMs: number
  error: string
  model: string
  origin: string
  keys: ProbeKeyResult[]
  summary: ProbeSummary
  truncated: boolean
  banCleared?: boolean
}

export type Notice = { kind: "ok" | "error"; text: string }

export type AttachmentKind = "image" | "text" | "other"

export type AttachmentItem = {
  id: string
  fileName: string
  size: number
  mime: string
  kind: AttachmentKind
  status: "uploading" | "done" | "error"
  url: string
  proxyUrl: string
  previewUrl: string
  textContent: string
  error: string
}

export type UploadResult = {
  ok: boolean
  name: string
  size: number
  path: string
  url: string
}

export const MAX_ATTACHMENT_COUNT = 4
export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024
export const TEXT_ATTACHMENT_EXT = [
  "txt",
  "md",
  "markdown",
  "json",
  "csv",
  "log",
  "yml",
  "yaml",
  "xml",
  "html",
  "htm",
  "css",
  "js",
  "jsx",
  "ts",
  "tsx",
  "py",
  "go",
  "java",
  "c",
  "h",
  "cpp",
  "sh",
  "sql",
  "ini",
  "conf",
]
export const IMAGE_ATTACHMENT_EXT = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"]

export function fileExtension(name: string) {
  const idx = String(name || "").lastIndexOf(".")
  if (idx < 0 || idx === name.length - 1) return ""
  return name.slice(idx + 1).toLowerCase()
}

export function attachmentKindOf(fileName: string, mime: string): AttachmentKind {
  const ext = fileExtension(fileName)
  if (IMAGE_ATTACHMENT_EXT.indexOf(ext) >= 0 || String(mime || "").indexOf("image/") === 0) return "image"
  if (TEXT_ATTACHMENT_EXT.indexOf(ext) >= 0) return "text"
  return "other"
}

export function formatBytes(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 / 1024).toFixed(2)} MB`
}

// 大图先缩一缩再上传：上游要整张图内联进请求，原图越大等待越久
async function shrinkImage(file: File, maxEdge = 1600): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml" || file.size < 300 * 1024) {
    return file
  }
  try {
    const bitmap = await createImageBitmap(file)
    const longest = Math.max(bitmap.width, bitmap.height)
    const scale = longest > maxEdge ? maxEdge / longest : 1
    if (scale >= 0.92) {
      bitmap.close()
      return file
    }
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext("2d")
    if (!ctx) {
      bitmap.close()
      return file
    }
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const keepPng = file.type === "image/png"
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, keepPng ? "image/png" : "image/jpeg", keepPng ? undefined : 0.9)
    })
    if (!blob || blob.size >= file.size) return file
    const baseName = file.name.replace(/\.[^.]+$/, "")
    return new File([blob], `${baseName}${keepPng ? ".png" : ".jpg"}`, {
      type: keepPng ? "image/png" : "image/jpeg",
    })
  } catch {
    return file
  }
}

const DEFAULT_SETTINGS: Settings = {
  failed_threshold: 3,
  base_ban_sec: 60,
  ban_multiplier: 2,
  max_ban_sec: 1800,
  cooldown_sec: 15,
  reset_on_success: true,
  node_timeout_sec: 30,
  max_attempts: 3,
  gateway_key: "",
  failover_enabled: true,
  key_rotation: true,
  stream_enabled: true,
  routing_mode: "health_rr",
  request_budget_sec: 100,
  retry_same_node: true,
  stream_idle_sec: 90,
}

function timeMsOf(value: string) {
  const t = value ? new Date(value).getTime() : 0
  return Number.isNaN(t) ? 0 : t
}

// 节点状态以浏览器时钟为准：封禁倒计时到点后立即恢复，不用等下一次轮询
function effectiveStatusOf(node: NodeState, now: number): NodeStatus {
  if (!node.enabled || !node.originEnabled) return "disabled"
  if (node.enabledKeyCount <= 0) return "nokey"
  if (timeMsOf(node.bannedUntil) > now) return "banned"
  if (timeMsOf(node.cooldownUntil || "") > now) return "cooling"
  return "healthy"
}

type LiveState = {
  nodes: NodeState[]
  keys: KeyRow[]
  cursors: Array<OriginLive & { originId?: string }>
  summary: Summary
}

export type Dashboard = LiveState & {
  chainId: string
  chains: ChainRow[]
  origins: OriginRow[]
  settings: Settings
}

async function legacyLive(chainId: string): Promise<LiveState> {
  const [state, keys] = await Promise.all([
    request<LiveState & { origins?: OriginLive[] }>(`/api/gw/state?chain_id=${encodeURIComponent(chainId)}&tz_offset=${-new Date().getTimezoneOffset()}`),
    request<{ items: KeyRow[] }>("/api/gw/keys"),
  ])
  const enabled = new Map(state.origins?.map((row) => [row.id, row.enabled]))
  return { ...state, keys: keys.items, cursors: state.cursors.map((row) => ({
    ...row, enabled: row.enabled ?? enabled.get(row.id || row.originId || ""),
  })) }
}

function normalizeSettings(row: Partial<Settings> | null | undefined): Settings {
  const base = row || {}
  const normalized: Settings = {
    id: base.id,
    failed_threshold: Number(base.failed_threshold) || DEFAULT_SETTINGS.failed_threshold,
    base_ban_sec: Number(base.base_ban_sec) || DEFAULT_SETTINGS.base_ban_sec,
    ban_multiplier: Number(base.ban_multiplier) || DEFAULT_SETTINGS.ban_multiplier,
    max_ban_sec: Number(base.max_ban_sec) || DEFAULT_SETTINGS.max_ban_sec,
    cooldown_sec: Number(base.cooldown_sec) > 0 ? Number(base.cooldown_sec) : DEFAULT_SETTINGS.cooldown_sec,
    reset_on_success: base.reset_on_success !== false,
    node_timeout_sec: Number(base.node_timeout_sec) || DEFAULT_SETTINGS.node_timeout_sec,
    max_attempts: Number(base.max_attempts) || DEFAULT_SETTINGS.max_attempts,
    gateway_key: typeof base.gateway_key === "string" ? base.gateway_key : "",
    failover_enabled: base.failover_enabled !== false,
    key_rotation: base.key_rotation !== false,
    stream_enabled: base.stream_enabled !== false,
    routing_mode: typeof base.routing_mode === "string" ? base.routing_mode : DEFAULT_SETTINGS.routing_mode,
    request_budget_sec: Number(base.request_budget_sec) || DEFAULT_SETTINGS.request_budget_sec,
    retry_same_node: base.retry_same_node !== false,
    stream_idle_sec: Number(base.stream_idle_sec) || DEFAULT_SETTINGS.stream_idle_sec,
  }
  return normalized
}

export function useHome(initial: Dashboard | null) {
  const legacy = initial === null
  const [origins, setOrigins] = useState<OriginRow[]>(initial?.origins ?? [])
  const [keyRows, setKeyRows] = useState<KeyRow[]>(initial?.keys ?? [])
  const [chains, setChains] = useState<ChainRow[]>(initial?.chains ?? [])
  const [activeChainId, selectChain] = useState(initial?.chainId ?? "")
  const [nodes, setNodes] = useState<NodeState[]>(initial?.nodes ?? [])
  const [liveOrigins, setLiveOrigins] = useState<OriginLive[]>(initial?.cursors ?? [])
  const [summary, setSummary] = useState<Summary>(initial?.summary ?? { available: 0, cooling: 0, banned: 0, todayRequests: 0 })
  const [settings, setSettings] = useState<Settings>(() => normalizeSettings(initial?.settings))
  const [syncError, setSyncError] = useState("")
  const [lastSync, setLastSync] = useState(() => initial ? Date.now() : 0)
  const [logHistory, setLogHistory] = useState<LogRow[]>([])
  const [testJumps, setTestJumps] = useState<TestJump[]>([])
  const [testContent, setTestContent] = useState("")
  const [testMessage, setTestMessage] = useState("")
  const [testElapsed, setTestElapsed] = useState(0)
  const [testResult, setTestResult] = useState<{ chain: string; sse: boolean } | null>(null)
  const [testing, setTesting] = useState(false)
  const [loading, setLoading] = useState(!initial?.chainId)
  const [probingId, setProbingId] = useState("")
  const [probeResults, setProbeResults] = useState<Record<string, ProbeResult>>({})
  const [nodeProbingId, setNodeProbingId] = useState("")
  const [nodeProbeResults, setNodeProbeResults] = useState<Record<string, NodeProbeResult>>({})
  const [notice, setNotice] = useState<Notice | null>(null)
  const [clock, setClock] = useState(() => new Date().getTime())
  const [logOpen, setLogOpen] = useState(false)
  const [originDrawerOpen, setOriginDrawerOpen] = useState(false)
  const [editingOriginId, setEditingOriginId] = useState("")
  const [attachments, setAttachments] = useState<AttachmentItem[]>([])
  const [nodeDialogOpen, setNodeDialogOpen] = useState(false)
  const [modelDrawerOriginId, setModelDrawerOriginId] = useState("")
  const [testStream, setTestStream] = useState(false)

  const saves = useRef(Promise.resolve())
  const chainRef = useRef(activeChainId)
  const liveSequence = useRef(0)
  const configSequence = useRef(0)
  const refreshing = useRef(false)
  const polling = useRef(false)

  // 页面展示的唯一数据源：原始节点 + 本地时钟，避免「服务器摘要」和「节点卡片」两套口径
  const displayNodes = useMemo(
    () =>
      nodes.map((node) => {
        const bannedMs = timeMsOf(node.bannedUntil)
        const cooldownMs = timeMsOf(node.cooldownUntil || "")
        const total = node.okCount + node.failTotal
        return {
          ...node,
          nodeStatus: effectiveStatusOf(node, clock),
          bannedRemainSec: bannedMs > clock ? Math.ceil((bannedMs - clock) / 1000) : 0,
          cooldownRemainSec: cooldownMs > clock ? Math.ceil((cooldownMs - clock) / 1000) : 0,
          successRate: total > 0 ? Math.round((node.okCount / total) * 100) : -1,
        }
      }),
    [nodes, clock],
  )

  const displaySummary = useMemo(() => {
    const next: Summary = {
      available: 0,
      cooling: 0,
      banned: 0,
      noKey: 0,
      todayRequests: summary.todayRequests,
    }
    for (const node of displayNodes) {
      const usable = node.enabled && node.originEnabled
      if (usable && node.enabledKeyCount <= 0) next.noKey = (next.noKey || 0) + 1
      else if (node.nodeStatus === "banned") next.banned++
      else if (node.nodeStatus === "cooling") next.cooling++
      if (usable && node.enabledKeyCount > 0 && node.nodeStatus !== "banned" && node.nodeStatus !== "cooling") {
        next.available++
      }
    }
    return next
  }, [displayNodes, summary.todayRequests])

  const flash = useCallback((kind: Notice["kind"], text: string) => {
    setNotice({ kind, text })
  }, [])

  const reportSyncFailure = useCallback((err: unknown) => {
    if (err instanceof ApiError && err.status === 401) {
      clearAdminToken()
      window.location.reload()
      return
    }
    setSyncError(err instanceof Error ? err.message : "状态刷新失败")
  }, [])

  const loadLogs = useCallback(async () => {
    try {
      const data = await request<{ items: LogRow[] }>("/api/gw_logs")
      setLogHistory(data.items || [])
    } catch {
      flash("error", "日志加载失败，请稍后重试")
    }
  }, [flash])

  const applyLive = useCallback((data: LiveState) => {
    if (!data.summary || !Array.isArray(data.keys) || !Array.isArray(data.nodes) || !Array.isArray(data.cursors)) {
      throw new Error("状态数据不完整，已保留上次结果")
    }
    setNodes(data.nodes)
    setKeyRows(data.keys)
    const cursors = data.cursors.map((row) => ({ ...row, id: row.id || row.originId || "" }))
    setLiveOrigins(cursors)
    // 同步其他窗口的启停操作；旧版游标没有 enabled 时沿用配置。
    const enabled = new Map(cursors.map((row) => [row.id, row.enabled]))
    setOrigins((prev) => {
      let changed = false
      const next = prev.map((row) => {
        const value = enabled.get(row.id)
        if (typeof value !== "boolean" || row.enabled === value) return row
        changed = true
        return { ...row, enabled: value }
      })
      return changed ? next : prev
    })
    setSummary(data.summary)
    setClock(Date.now())
    setLastSync(Date.now())
    setSyncError("")
  }, [])

  const refreshState = useCallback(async (chainId: string) => {
    if (!chainId || chainId !== chainRef.current) return
    const id = ++liveSequence.current
    try {
      const data = legacy ? await legacyLive(chainId) : await request<LiveState>(dashboardPath(chainId, true))
      if (id === liveSequence.current && chainId === chainRef.current) applyLive(data)
    } catch (err) {
      if (id === liveSequence.current) reportSyncFailure(err)
    }
  }, [legacy, applyLive, reportSyncFailure])

  const setActiveChainId = useCallback((id: string) => {
    if (!id || chainRef.current === id) return
    chainRef.current = id
    selectChain(id)
    setNodes([])
    void refreshState(id)
  }, [refreshState])

  const refreshAll = useCallback(async (seed?: Dashboard) => {
    if (refreshing.current) return false
    refreshing.current = true
    const liveId = ++liveSequence.current
    const version = configSequence.current
    const requested = chainRef.current
    setLoading(true)
    try {
      await saves.current
      let dashboard = seed
      if (!legacy && !dashboard) dashboard = await request<Dashboard>(dashboardPath(requested))
      let chainList: ChainRow[], upstreams: OriginRow[], current: Settings
      if (dashboard) {
        chainList = dashboard.chains
        upstreams = dashboard.origins
        current = dashboard.settings
      } else {
        const [originRes, chainRes, settingRes] = await Promise.all([
          request<{ items: OriginRow[] }>("/api/gw_origins?perPage=200"),
          request<{ items: ChainRow[] }>("/api/gw_chains?perPage=200"),
          request<{ items: Settings[] }>("/api/gw_settings"),
        ])
        chainList = chainRes.items
        upstreams = originRes.items
        current = settingRes.items[0] ?? await request<Settings>("/api/gw_settings", {
          method: "POST", body: JSON.stringify(DEFAULT_SETTINGS),
        })
      }
      if (!Array.isArray(chainList) || !Array.isArray(upstreams) || !current) throw new Error("配置数据不完整")
      if (!chainList.length) {
        chainList = [await request<ChainRow>("/api/gw_chains", {
          method: "POST", body: JSON.stringify({ name: "默认链路", alias: "auto", sort: 0, enabled: true }),
        })]
      }
      if (requested !== chainRef.current) return false
      const next = chainList.find((c) => c.id === requested)?.id ?? chainList[0].id
      const live = dashboard ?? await legacyLive(next)
      if (requested !== chainRef.current) return false
      if (liveId === liveSequence.current) applyLive(live)
      setOrigins(upstreams)
      setChains(chainList)
      if (version === configSequence.current) setSettings(normalizeSettings(current))
      chainRef.current = next
      selectChain(next)
      return true
    } catch (err) {
      reportSyncFailure(err)
      return false
    } finally {
      refreshing.current = false
      setLoading(false)
    }
  }, [legacy, reportSyncFailure, applyLive])

  useEffect(() => {
    if (initial?.chainId) return
    const timer = window.setTimeout(() => void refreshAll(initial ?? undefined), 0)
    return () => window.clearTimeout(timer)
  }, [initial, refreshAll])

  const countdownActive = displaySummary.banned > 0 || displaySummary.cooling > 0
  useEffect(() => {
    if (!countdownActive) return
    const tick = window.setInterval(() => { if (!document.hidden) setClock(Date.now()) }, 1000)
    return () => window.clearInterval(tick)
  }, [countdownActive])

  useEffect(() => {
    const poll = async () => {
      if (document.hidden || !navigator.onLine || refreshing.current || polling.current) return
      polling.current = true
      try {
        await refreshState(chainRef.current)
      } finally {
        polling.current = false
      }
    }
    const timer = window.setInterval(poll, 12000)
    document.addEventListener("visibilitychange", poll)
    window.addEventListener("online", poll)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", poll)
      window.removeEventListener("online", poll)
    }
  }, [refreshState])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 4200)
    return () => window.clearTimeout(timer)
  }, [notice])

  const openOriginCreate = useCallback(() => {
    setEditingOriginId("")
    setOriginDrawerOpen(true)
  }, [])

  const openOriginEditor = useCallback((originId: string) => {
    setEditingOriginId(originId)
    setOriginDrawerOpen(true)
  }, [])

  const closeOriginDrawer = useCallback(() => {
    setOriginDrawerOpen(false)
    setEditingOriginId("")
  }, [])

  const createOrigin = useCallback(
    async (payload: {
      name: string
      base_url: string
      timeout_sec: number
      auto_remove_exhausted: boolean
      headers?: Record<string, string>
    }) => {
      try {
        const created = await request<OriginRow>("/api/gw_origins", {
          method: "POST",
          body: JSON.stringify({
            name: payload.name,
            base_url: payload.base_url,
            timeout_sec: payload.timeout_sec,
            auto_remove_exhausted: payload.auto_remove_exhausted,
            enabled: true,
            sort: origins.length,
            headers: payload.headers || {},
          }),
        })
        setOrigins((prev) => [...prev, created])
        setOriginDrawerOpen(false)
        flash("ok", "上游已添加")
        return created
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "添加上游失败")
        return null
      }
    },
    [flash, origins.length],
  )

  const updateOrigin = useCallback(
    async (
      originId: string,
      payload: {
        name: string
        base_url: string
        timeout_sec: number
        auto_remove_exhausted: boolean
        headers: Record<string, string>
      },
    ) => {
      try {
        const saved = await request<OriginRow>(`/api/gw_origins/${originId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        })
        setOrigins((prev) =>
          prev.map((row) => (row.id === originId ? { ...row, ...payload, ...saved } : row)),
        )
        setOriginDrawerOpen(false)
        setEditingOriginId("")
        await refreshState(chainRef.current)
        flash("ok", "上游已更新")
        return saved
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "保存上游失败")
        return null
      }
    },
    [flash, refreshState],
  )

  const removeOrigin = useCallback(
    async (originId: string) => {
      try {
        await request(`/api/gw_origins/${originId}`, { method: "DELETE" })
        setOrigins((prev) => prev.filter((row) => row.id !== originId))
        await refreshAll()
        flash("ok", "上游已删除")
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "删除失败")
      }
    },
    [flash, refreshAll],
  )

  const toggleOrigin = useCallback(
    async (originId: string, enabled: boolean) => {
      liveSequence.current++
      setOrigins((prev) => prev.map((row) => (row.id === originId ? { ...row, enabled } : row)))
      try {
        await request(`/api/gw_origins/${originId}`, { method: "PATCH", body: JSON.stringify({ enabled }) })
        await refreshState(chainRef.current)
      } catch (err) {
        setOrigins((prev) => prev.map((row) => (row.id === originId ? { ...row, enabled: !enabled } : row)))
        flash("error", err instanceof Error ? err.message : "更新失败")
      }
    },
    [flash, refreshState],
  )

  const addKeys = useCallback(
    async (originId: string, rawText: string) => {
      const lines = [...new Set(rawText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))]
      if (!lines.length) {
        flash("error", "没有识别到有效密钥")
        return rawText
      }
      const failed: string[] = []
      // 限制同时在途的写入，避免粘贴大量密钥时挤占浏览器连接。
      for (let start = 0; start < lines.length; start += 4) {
        const batch = lines.slice(start, start + 4)
        const results = await Promise.allSettled(batch.map((key, i) => request("/api/gw_keys", {
          method: "POST",
          body: JSON.stringify({ origin: originId, key, label: `key-${start + i + 1}`, enabled: true }),
        })))
        results.forEach((r, i) => { if (r.status === "rejected") failed.push(batch[i]) })
      }
      await refreshState(chainRef.current)
      if (failed.length) flash("error", `已导入 ${lines.length - failed.length} 把密钥，${failed.length} 把失败，请核对后重试`)
      else flash("ok", `已导入 ${lines.length} 把密钥`)
      return failed.join("\n")
    },
    [flash, refreshState],
  )

  const toggleKey = useCallback(
    async (keyId: string, enabled: boolean) => {
      setKeyRows((prev) => prev.map((row) => (row.id === keyId ? { ...row, enabled } : row)))
      try {
        await request(`/api/gw_keys/${keyId}`, { method: "PATCH", body: JSON.stringify({ enabled }) })
        await refreshState(chainRef.current)
      } catch (err) {
        setKeyRows((prev) => prev.map((row) => (row.id === keyId ? { ...row, enabled: !enabled } : row)))
        flash("error", err instanceof Error ? err.message : "更新失败")
      }
    },
    [flash, refreshState],
  )

  const enableOriginKeys = useCallback(
    async (originId: string) => {
      const targets = keyRows.filter((row) => row.originId === originId && !row.enabled)
      if (!targets.length) return
      try {
        await Promise.all(
          targets.map((row) =>
            request(`/api/gw_keys/${row.id}`, {
              method: "PATCH",
              body: JSON.stringify({ enabled: true }),
            }),
          ),
        )
        setKeyRows((prev) => prev.map((row) => (row.originId === originId ? { ...row, enabled: true } : row)))
        await refreshState(chainRef.current)
        flash("ok", `已启用 ${targets.length} 把密钥`)
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "启用失败")
      }
    },
    [keyRows, flash, refreshState],
  )

  const removeKey = useCallback(
    async (keyId: string) => {
      try {
        await request(`/api/gw_keys/${keyId}`, { method: "DELETE" })
        setKeyRows((prev) => prev.filter((row) => row.id !== keyId))
        await refreshState(chainRef.current)
        flash("ok", "密钥已删除")
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "删除失败")
      }
    },
    [flash, refreshState],
  )

  const uploadAttachment = useCallback(
    async (item: AttachmentItem, file: File) => {
      try {
        const outgoing = await shrinkImage(file)
        const form = new FormData()
        form.append("file", outgoing)
        const res = await fetch(`${getPocketBaseUrl()}/api/gw/upload`, {
          method: "POST",
          headers: adminHeaders(),
          body: form,
        })
        const rawText = await res.text()
        let parsed: unknown = null
        try {
          parsed = rawText ? JSON.parse(rawText) : null
        } catch {
          parsed = rawText
        }
        if (!res.ok) {
          const message =
            parsed && typeof parsed === "object" && "message" in parsed
              ? String((parsed as { message?: string }).message)
              : `上传失败（${res.status}）`
          throw new Error(message)
        }
        const data = parsed as UploadResult
        setAttachments((prev) =>
          prev.map((row) =>
            row.id === item.id
              ? {
                  ...row,
                  status: "done",
                  url: data.url || "",
                  proxyUrl: data.path ? `${getPocketBaseUrl()}${data.path}` : "",
                  error: "",
                }
              : row,
          ),
        )
      } catch (err) {
        const message = err instanceof Error ? err.message : "上传失败"
        setAttachments((prev) =>
          prev.map((row) =>
            row.id === item.id ? { ...row, status: "error", error: message } : row,
          ),
        )
        flash("error", `${item.fileName} 上传失败：${message}`)
      }
    },
    [flash],
  )

  const addAttachments = useCallback(
    (picked: File[]) => {
      if (!picked.length) return
      const room = MAX_ATTACHMENT_COUNT - attachments.length
      if (room <= 0) {
        flash("error", `一次最多 ${MAX_ATTACHMENT_COUNT} 个附件`)
        return
      }
      const accepted: File[] = []
      for (const file of picked) {
        if (file.size > MAX_ATTACHMENT_BYTES) {
          flash("error", `${file.name} 超过 4MB，已跳过`)
          continue
        }
        if (accepted.length >= room) {
          flash("error", `最多再添加 ${room} 个附件，其余已跳过`)
          break
        }
        accepted.push(file)
      }
      if (!accepted.length) return

      const items: AttachmentItem[] = accepted.map((file) => {
        const kind = attachmentKindOf(file.name, file.type)
        return {
          id: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
          fileName: file.name,
          size: file.size,
          mime: file.type || "",
          kind,
          status: "uploading",
          url: "",
          proxyUrl: "",
          previewUrl: kind === "image" ? URL.createObjectURL(file) : "",
          textContent: "",
          error: "",
        }
      })
      setAttachments((prev) => [...prev, ...items])

      accepted.forEach((file, index) => {
        const item = items[index]
        void (async () => {
          if (item.kind === "text") {
            try {
              const text = await file.text()
              setAttachments((prev) =>
                prev.map((row) =>
                  row.id === item.id ? { ...row, textContent: text.slice(0, 8000) } : row,
                ),
              )
            } catch {
              /* 读取失败时按普通附件处理 */
            }
          }
          await uploadAttachment(item, file)
        })()
      })
    },
    [attachments.length, flash, uploadAttachment],
  )

  const removeAttachment = useCallback((attachmentId: string) => {
    setAttachments((prev) => {
      const target = prev.find((row) => row.id === attachmentId)
      if (target && target.previewUrl) {
        try {
          URL.revokeObjectURL(target.previewUrl)
        } catch {
          /* ignore */
        }
      }
      return prev.filter((row) => row.id !== attachmentId)
    })
  }, [])

  const probeOrigin = useCallback(
    async (originId: string) => {
      setProbingId(originId)
      try {
        const result = await request<ProbeResult>(`/api/gw/origins/${originId}/probe`, { method: "POST" })
        const keys = Array.isArray(result.keys) ? result.keys : []
        const summary = result.summary || {
          total: keys.length,
          probed: keys.length,
          ok: keys.filter((row) => row.ok).length,
          failed: keys.filter((row) => !row.ok).length,
          fastestMs: result.elapsedMs || 0,
        }
        const normalized: ProbeResult = { ...result, keys, summary, truncated: Boolean(result.truncated) }
        setProbeResults((prev) => ({ ...prev, [originId]: normalized }))
        if (chainRef.current) await refreshState(chainRef.current)
        if (!summary.total) {
          flash("error", "该上游没有启用的密钥，无法测活")
        } else {
          flash(
            result.ok ? "ok" : "error",
            `测活完成：${summary.probed} 把密钥 · ${summary.ok} 通 ${summary.failed} 败` +
              (keys.some((k) => k.removed) ? ` · 已移除 ${keys.filter((k) => k.removed).length} 把耗尽密钥` : ""),
          )
        }
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "测活失败")
      } finally {
        setProbingId("")
      }
    },
    [flash, refreshState],
  )

  const probeNode = useCallback(
    async (nodeId: string) => {
      setNodeProbingId(nodeId)
      try {
        const result = await request<NodeProbeResult>(`/api/gw/nodes/${nodeId}/probe`, { method: "POST" })
        const keys = Array.isArray(result.keys) ? result.keys : []
        const summary = result.summary || {
          total: keys.length,
          probed: keys.length,
          ok: keys.filter((row) => row.ok).length,
          failed: keys.filter((row) => !row.ok).length,
          fastestMs: result.elapsedMs || 0,
        }
        const normalized: NodeProbeResult = { ...result, keys, summary, truncated: Boolean(result.truncated) }
        setNodeProbeResults((prev) => ({ ...prev, [nodeId]: normalized }))
        if (chainRef.current) await refreshState(chainRef.current)
        if (!summary.total) {
          flash("error", `${result.model} 所在上游没有启用的密钥`)
        } else {
          flash(
            result.ok ? "ok" : "error",
            `${result.model}：${summary.ok} 通 ${summary.failed} 败${summary.fastestMs ? ` · 最快 ${summary.fastestMs}ms` : ""}${
              result.banCleared ? " · 已解除封禁" : ""
            }` + (keys.some((k) => k.removed) ? ` · 已移除 ${keys.filter((k) => k.removed).length} 把耗尽密钥` : ""),
          )
        }
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "测活失败")
      } finally {
        setNodeProbingId("")
      }
    },
    [flash, refreshState],
  )

  const createChain = useCallback(
    async (name: string) => {
      const trimmed = name.trim()
      if (!trimmed) return
      const used = new Set(chains.map(chainAlias))
      let index = chains.length + 1
      while (used.has(`chain-${index}`)) index++
      const alias = chains.length === 0 ? "auto" : `chain-${index}`
      try {
        const created = await request<ChainRow>("/api/gw_chains", {
          method: "POST",
          body: JSON.stringify({ name: trimmed, alias, sort: Math.max(-1, ...chains.map((row) => row.sort)) + 1, enabled: true }),
        })
        setChains((prev) => [...prev, { ...created, alias: created.alias || alias }])
        setActiveChainId(created.id)
        flash("ok", "链路已创建")
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "创建链路失败")
      }
    },
    [chains, flash, setActiveChainId],
  )

  const deleteChain = useCallback(async (id: string, expectedNodes: number) => {
    if (id !== chainRef.current || chains.length < 2 || refreshing.current) {
      throw new Error("链路已变化或正在刷新，请重新确认")
    }
    try {
      await request(`/api/gw_chains/${id}?expected_nodes=${expectedNodes}`, { method: "DELETE" })
    } catch (err) {
      // 网络中断时结果可能已提交；重新读取而不重发删除请求。
      await refreshAll()
      throw err
    }
    const next = chains.find((row) => row.id !== id)!
    setChains((rows) => rows.map((row, i) => ({ ...row, alias: chainAlias(row, i) })).filter((row) => row.id !== id))
    if (chainRef.current === id) setActiveChainId(next.id)
    await refreshAll()
    flash("ok", "链路已删除")
  }, [chains, refreshAll, flash, setActiveChainId])

  const updateChainAlias = useCallback(
    async (chainId: string, rawAlias: string) => {
      const alias = rawAlias.trim()
      if (!alias) {
        flash("error", "别名不能为空")
        return
      }
      if (chains.some((row, index) => row.id !== chainId && chainAlias(row, index) === alias)) {
        flash("error", `别名 ${alias} 已被其他链路占用`)
        return
      }
      setChains((prev) => prev.map((row) => (row.id === chainId ? { ...row, alias } : row)))
      try {
        await request(`/api/gw_chains/${chainId}`, { method: "PATCH", body: JSON.stringify({ alias }) })
        flash("ok", `链路别名已改为 ${alias}`)
      } catch (err) {
        const previous = chains.find((row) => row.id === chainId)?.alias ?? ""
        setChains((prev) => prev.map((row) => row.id === chainId && row.alias === alias ? { ...row, alias: previous } : row))
        flash("error", err instanceof Error ? err.message : "别名保存失败")
      }
    },
    [chains, flash],
  )

  const addNode = useCallback(
    async (payload: { originId: string; model: string }) => {
      if (!activeChainId) return
      if (nodes.some((row) => row.originId === payload.originId && row.model === payload.model)) {
        flash("error", "这个模型已经在这条链路的该上游里了，不用重复添加")
        return
      }
      try {
        await request("/api/gw_chain_nodes", {
          method: "POST",
          body: JSON.stringify({
            chain_id: activeChainId,
            origin: payload.originId,
            model: payload.model,
            position: nodes.reduce((pos, row) => Math.max(pos, row.position + 1), 0),
            enabled: true,
            vision: true,
            fail_count: 0,
            ban_count: 0,
            ok_count: 0,
            fail_total: 0,
            last_error: "",
          }),
        })
        setNodeDialogOpen(false)
        await refreshState(activeChainId)
        flash("ok", "节点已加入链路")
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "添加节点失败")
      }
    },
    [activeChainId, flash, nodes, refreshState],
  )

  const addNodesFromModels = useCallback(
    async (originId: string, modelList: string[]) => {
      if (!activeChainId || !modelList.length) return false
      const existing = new Set(
        nodes.filter((row) => row.originId === originId).map((row) => row.model),
      )
      // 上游返回的模型列表本身可能带重复项，先去重再排除链路里已有的模型
      const fresh = [...new Set(modelList)].filter((model) => !existing.has(model))
      if (!fresh.length) {
        flash("error", "这些模型已经在当前链路里了")
        return false
      }
      let failed = 0
      const start = nodes.reduce((pos, row) => Math.max(pos, row.position + 1), 0)
      for (let i = 0; i < fresh.length; i += 4) {
        const results = await Promise.allSettled(fresh.slice(i, i + 4).map((model, index) =>
          request("/api/gw_chain_nodes", {
            method: "POST",
            body: JSON.stringify({
              chain_id: activeChainId, origin: originId, model, position: start + i + index,
              enabled: true, vision: true, fail_count: 0, ban_count: 0, ok_count: 0, fail_total: 0, last_error: "",
            }),
          }),
        ))
        failed += results.filter((result) => result.status === "rejected").length
      }
      await refreshState(activeChainId)
      if (failed) {
        flash("error", `已加入 ${fresh.length - failed} 个模型，${failed} 个失败。重试会跳过已加入的节点。`)
        return false
      }
      flash("ok", `已加入 ${fresh.length} 个模型节点`)
      return true
    },
    [activeChainId, flash, nodes, refreshState],
  )

  const removeNode = useCallback(
    async (nodeId: string) => {
      try {
        await request(`/api/gw_chain_nodes/${nodeId}`, { method: "DELETE" })
        await refreshState(activeChainId)
        flash("ok", "节点已移除")
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "移除失败")
      }
    },
    [activeChainId, flash, refreshState],
  )

  const saveNodeWeight = useCallback(async (id: string, weight: number) => {
    try {
      const saved = await request<{ weight: number }>(`/api/gw_chain_nodes/${id}`, {
        method: "PATCH", body: JSON.stringify({ weight }),
      })
      if (saved.weight !== weight) throw new Error("节点权重未保存，请刷新确认")
      await refreshState(activeChainId)
      return true
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "保存节点权重失败")
      return false
    }
  }, [activeChainId, flash, refreshState])

  const toggleNodeVision = useCallback(
    async (nodeId: string, vision: boolean) => {
      try {
        await request(`/api/gw_chain_nodes/${nodeId}`, { method: "PATCH", body: JSON.stringify({ vision }) })
        await refreshState(activeChainId)
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "更新失败")
      }
    },
    [activeChainId, flash, refreshState],
  )

  const toggleNode = useCallback(
    async (nodeId: string, enabled: boolean) => {
      try {
        await request(`/api/gw_chain_nodes/${nodeId}`, { method: "PATCH", body: JSON.stringify({ enabled }) })
        await refreshState(activeChainId)
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "更新失败")
      }
    },
    [activeChainId, flash, refreshState],
  )

  const moveNode = useCallback(
    async (nodeId: string, direction: -1 | 1) => {
      const ordered = [...nodes].sort((a, b) => a.position - b.position)
      const index = ordered.findIndex((row) => row.id === nodeId)
      const target = index + direction
      if (index < 0 || target < 0 || target >= ordered.length) return
      const swapped = [...ordered]
      const tmp = swapped[index]
      swapped[index] = swapped[target]
      swapped[target] = tmp
      try {
        await Promise.all(
          swapped.map((row, pos) =>
            row.position === pos
              ? Promise.resolve(null)
              : request(`/api/gw_chain_nodes/${row.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ position: pos }),
                }),
          ),
        )
        if (chainRef.current === nodes[0]?.chain_id) setNodes(swapped.map((row, pos) => ({ ...row, position: pos })))
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "排序失败")
      }
    },
    [flash, nodes],
  )

  const reorderNodes = useCallback(
    async (fromId: string, toId: string) => {
      if (fromId === toId) return
      const ordered = [...nodes].sort((a, b) => a.position - b.position)
      const fromIndex = ordered.findIndex((row) => row.id === fromId)
      const toIndex = ordered.findIndex((row) => row.id === toId)
      if (fromIndex < 0 || toIndex < 0) return
      const next = [...ordered]
      const [moved] = next.splice(fromIndex, 1)
      next.splice(toIndex, 0, moved)
      try {
        await Promise.all(
          next.map((row, pos) =>
            request(`/api/gw_chain_nodes/${row.id}`, {
              method: "PATCH",
              body: JSON.stringify({ position: pos }),
            }),
          ),
        )
        if (chainRef.current === nodes[0]?.chain_id) setNodes(next.map((row, pos) => ({ ...row, position: pos })))
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "排序失败")
      }
    },
    [flash, nodes],
  )

  // 保持用户提交顺序；只在服务端确认后显示新配置，失败时不覆盖已有值。
  const saveSettings = useCallback((patch: Partial<Settings>) => {
    configSequence.current++
    const pending = saves.current.then(async () => {
      try {
        const saved = await request<Settings>("/api/gw/settings", { method: "PATCH", body: JSON.stringify(patch) })
        if (typeof saved.gateway_key !== "string") throw new Error("设置响应不完整，请刷新确认")
        setSettings(normalizeSettings(saved))
        return true
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "保存失败")
        return false
      }
    })
    saves.current = pending.then(() => undefined)
    return pending
  }, [flash])

  const generateGatewayKey = useCallback(async () => {
    const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
    const bytes = window.crypto.getRandomValues(new Uint32Array(32))
    let body = ""
    for (let i = 0; i < 32; i += 1) body += alphabet[bytes[i] % alphabet.length]
    const gatewayKey = `sk-gw-${body}`
    if (await saveSettings({ gateway_key: gatewayKey })) flash("ok", "已生成新的网关密钥")
  }, [flash, saveSettings])

  const clearGatewayKey = useCallback(async () => {
    if (await saveSettings({ gateway_key: "" })) flash("ok", "网关密钥已清空，接口将不再校验")
  }, [flash, saveSettings])

  const runTest = useCallback(
    async (prompt: string, stream = false) => {
      const text = prompt.trim()
      const ready = attachments.filter((row) => row.status === "done")
      if (!text && !ready.length) {
        flash("error", "先输入一句话或添加附件")
        return
      }
      if (!activeChainId) {
        flash("error", "还没有可用的链路")
        return
      }

      const parts: Array<Record<string, unknown>> = []
      if (text) parts.push({ type: "text", text })
      for (const item of ready) {
        if (item.kind === "image" && item.url) {
          parts.push({ type: "image_url", image_url: { url: item.url } })
        } else if (item.kind === "text") {
          const body = (item.textContent || "").slice(0, 8000)
          parts.push({
            type: "text",
            text: `附件 ${item.fileName} 的内容：\n${body}`,
          })
        } else {
          parts.push({
            type: "text",
            text: `附件 ${item.fileName}（${item.url}）。该类型不会被模型解析，仅作为文件名与地址附上。`,
          })
        }
      }

      setTesting(true)
      setTestResult(null)
      setTestJumps([])
      setTestContent("")
      setTestMessage("")
      setTestElapsed(0)
      try {
        const result = await request<{
          ok: boolean
          jumps: TestJump[]
          content: string
          attempts: number
          elapsedMs: number
          message: string
          stream: boolean
        }>("/api/gw/test", {
          method: "POST",
          body: JSON.stringify({
            prompt: text,
            chain_id: activeChainId,
            stream,
            ...(parts.length ? { content: parts } : {}),
          }),
        })
        setTestResult({ chain: chains.find((row) => row.id === activeChainId)?.name || "", sse: result.stream === true })
        setTestJumps(result.jumps || [])
        setTestMessage(result.message || "")
        setTestElapsed(result.elapsedMs || 0)
        setTestContent(result.content || "")
        await refreshState(activeChainId)
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "请求失败")
      } finally {
        setTesting(false)
      }
    },
    [activeChainId, attachments, chains, flash, refreshState],
  )

  const exportConfig = useCallback(async () => {
    try {
      const data = await request<Record<string, unknown>>("/api/gw/export")
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      anchor.href = url
      anchor.download = "gateway-config.json"
      anchor.click()
      URL.revokeObjectURL(url)
      flash("ok", "配置已导出")
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "导出失败")
    }
  }, [flash])

  const importConfig = useCallback(
    async (rawText: string) => {
      try {
        const parsed = JSON.parse(rawText)
        await request("/api/gw/import", { method: "POST", body: JSON.stringify(parsed) })
        if (await refreshAll()) flash("ok", "配置已导入")
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "导入失败，请检查文件")
      }
    },
    [flash, refreshAll],
  )

  const clearLogs = useCallback(async () => {
    try {
      await request("/api/gw/logs/clear", { method: "POST" })
      setLogHistory([])
      setSummary((prev) => ({ ...prev, todayRequests: 0 }))
      flash("ok", "日志已清空")
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "清空失败")
    }
  }, [flash])

  const copyText = useCallback(
    async (text: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text)
        flash("ok", `${label}已复制`)
      } catch {
        flash("error", "复制失败，请手动选择")
      }
    },
    [flash],
  )

  useEffect(() => {
    if (!logOpen) return
    const timer = window.setTimeout(() => void loadLogs(), 0)
    return () => window.clearTimeout(timer)
  }, [logOpen, loadLogs])

  const activeChain = chains.find((row) => row.id === activeChainId) || null
  const editingOrigin = origins.find((row) => row.id === editingOriginId) || null
  const attachmentsUploading = attachments.filter((row) => row.status === "uploading").length
  const attachmentsReady = attachments.filter((row) => row.status === "done").length
  const streamAllowed = settings.stream_enabled !== false
  const isLocalHost = (() => {
    if (typeof window === "undefined") return false
    const host = window.location.hostname
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]"
  })()
  const isLocalDirect = (() => {
    if (typeof window === "undefined") return false
    const port = window.location.port
    return legacy && isLocalHost && (port === "8000" || port === "8080" || port === "5173")
  })()
  const gatewayLocalBase = isLocalDirect ? "http://127.0.0.1:7000/api/gw/v1" : ""
  const previewOrigin = typeof window !== "undefined" ? window.location.origin : ""
  // 平台内预览只代理 /__pb；部署到 Cloudflare（含自定义域名）后统一走简短的 /v1
  const isPreviewHost = (() => {
    if (typeof window === "undefined") return false
    const host = window.location.hostname
    return host === "vibex.runninghub.cn" || host.endsWith(".runninghub.cn")
  })()
  const gatewayPreviewBase =
    legacy || isPreviewHost || matchVibexPrefix()
      ? `${previewOrigin}${getPocketBaseUrl()}/api/gw/v1`
      : `${previewOrigin}/v1`
  const gatewayEndpoint = gatewayLocalBase || gatewayPreviewBase

  return {
    origins,
    keyRows,
    chains,
    legacy,
    activeChain,
    activeAlias: activeChain ? chainAlias(activeChain, chains.indexOf(activeChain)) : "auto",
    activeChainId,
    nodes: displayNodes,
    liveOrigins,
    summary: displaySummary,
    settings,
    logHistory,
    testJumps,
    testContent,
    testMessage,
    testElapsed,
    testing,
    loading,
    probingId,
    probeResults,
    nodeProbingId,
    nodeProbeResults,
    notice,
    flash,
    lastSync,
    syncError,
    clock,
    logOpen,
    originDrawerOpen,
    editingOriginId,
    editingOrigin,
    attachments,
    attachmentsUploading,
    attachmentsReady,
    streamAllowed,
    nodeDialogOpen,
    modelDrawerOriginId,
    testStream: streamAllowed && testStream,
    testResult,
    isLocalDirect,
    gatewayLocalBase,
    gatewayPreviewBase,
    gatewayEndpoint,
    setLogOpen,
    setOriginDrawerOpen,
    openOriginCreate,
    openOriginEditor,
    closeOriginDrawer,
    setNodeDialogOpen,
    setModelDrawerOriginId,
    setTestStream,
    setActiveChainId,
    createOrigin,
    updateOrigin,
    removeOrigin,
    toggleOrigin,
    addKeys,
    addAttachments,
    removeAttachment,
    toggleKey,
    enableOriginKeys,
    removeKey,
    probeOrigin,
    probeNode,
    createChain,
    deleteChain,
    updateChainAlias,
    addNode,
    addNodesFromModels,
    removeNode,
    toggleNode,
    saveNodeWeight,
    toggleNodeVision,
    moveNode,
    reorderNodes,
    saveSettings,
    generateGatewayKey,
    clearGatewayKey,
    runTest,
    exportConfig,
    importConfig,
    clearLogs,
    copyText,
    refreshAll,
  }
}
