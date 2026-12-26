// Cloudflare 绑定与业务数据结构
export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  BUCKET?: R2Bucket
  // 可选：把 /gw_uploads/ 映射到自定义公网域名（使用 R2 公网访问时）
  PUBLIC_UPLOAD_BASE?: string
  // 可选：管理台访问口令。为空时由首次访问者设置，D1 保存哈希。
  ADMIN_TOKEN?: string
}

// 路由模式：
//   health_rr  健康优先 + 轮询（默认）：失败少的节点优先，同健康度之间按计数器轮转
//   round_robin 纯轮询：不看健康度，按计数器依次换起点
//   weighted   加权轮询：按节点 weight 随机加权
//   fallback   严格按链路顺序（旧行为）
export type RoutingMode = "health_rr" | "round_robin" | "weighted" | "fallback"

export interface Settings {
  model: string
  failed_threshold: number
  base_ban_sec: number
  ban_multiplier: number
  max_ban_sec: number
  cooldown_sec: number
  node_timeout_sec: number
  max_attempts: number
  reset_on_success: boolean
  failover_enabled: boolean
  key_rotation: boolean
  stream_enabled: boolean
  gateway_key: string
  routing_mode: RoutingMode
  // 单次请求的总预算（秒）：所有节点尝试、单节点重试都共享这个预算，超出预算就停止再试
  request_budget_sec: number
  // 同一节点遇到网络错误 / 5xx / 408 / 429 时，先在同一节点重试一次再切下一个节点
  retry_same_node: boolean
  // 流式响应的空闲超时（秒）：多久没收到新分片就断开，避免半死的长连接一直挂着
  stream_idle_sec: number
}

export const DEFAULT_SETTINGS: Settings = {
  model: "auto",
  failed_threshold: 2,
  base_ban_sec: 30,
  ban_multiplier: 2,
  max_ban_sec: 600,
  cooldown_sec: 15,
  node_timeout_sec: 120,
  max_attempts: 8,
  reset_on_success: true,
  failover_enabled: true,
  key_rotation: true,
  stream_enabled: true,
  gateway_key: "",
  routing_mode: "health_rr",
  request_budget_sec: 100,
  retry_same_node: true,
  stream_idle_sec: 90,
}

export interface OriginRow {
  id: string
  name: string
  base_url: string
  headers: Record<string, string>
  timeout_sec: number
  auto_remove_exhausted: boolean
  enabled: boolean
  sort: number
}

export interface KeyRow {
  id: string
  origin: string
  key: string
  label: string
  enabled: boolean
  req_count: number
  fail_count: number
  last_used: string
}

export interface ChainRow {
  id: string
  name: string
  alias: string
  sort: number
  enabled: boolean
}

export interface NodeRow {
  id: string
  chain_id: string
  origin: string
  model: string
  position: number
  enabled: boolean
  vision: boolean
  fail_count: number
  ban_count: number
  ok_count: number
  fail_total: number
  last_error: string
  banned_until: string
  cooldown_until: string
  weight: number
  req_count: number
  last_used: string
}
