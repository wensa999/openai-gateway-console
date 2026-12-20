// Cloudflare 绑定与业务数据结构
export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  BUCKET?: R2Bucket
  // 可选：把 /gw_uploads/ 映射到自定义公网域名（使用 R2 公网访问时）
  PUBLIC_UPLOAD_BASE?: string
  // 可选：管理台访问口令。为空时不校验（建议改用 Cloudflare Access）
  ADMIN_TOKEN?: string
}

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
}

export const DEFAULT_SETTINGS: Settings = {
  model: "auto",
  failed_threshold: 2,
  base_ban_sec: 30,
  ban_multiplier: 2,
  max_ban_sec: 600,
  cooldown_sec: 15,
  node_timeout_sec: 120,
  max_attempts: 6,
  reset_on_success: true,
  failover_enabled: true,
  key_rotation: true,
  stream_enabled: true,
  gateway_key: "",
}

export interface OriginRow {
  id: string
  name: string
  base_url: string
  headers: Record<string, string>
  timeout_sec: number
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
}
