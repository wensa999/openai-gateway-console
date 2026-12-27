import { adminHeaders, getAdminToken } from "./adminAuth"

// 与 PocketBase SDK 解耦：管理台只需同源 REST 前缀。
export function matchVibexPrefix(): string | null {
  if (typeof window === "undefined") return null
  return window.location.pathname.match(/^\/(?:app-preview|p)\/app-[0-9a-f]{32}(?=\/|$)/)?.[0] ?? null
}

export function getPocketBaseUrl() {
  return `${matchVibexPrefix() ?? ""}/__pb`
}

export class ApiError extends Error {
  status: number
  code: string
  minLength: number
  constructor(status: number, message: string, code = "", minLength = 6) {
    super(message)
    this.status = status
    this.code = code
    this.minLength = minLength
  }
}

declare global {
  interface Window {
    takeGatewayDashboard?: (path: string, token: string) => { pending: Promise<Response>; signal: AbortSignal } | undefined
  }
}

export async function request<T>(path: string, init: RequestInit = {}, token = getAdminToken()): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !(init.body instanceof FormData)) headers.set("content-type", "application/json")
  for (const [name, value] of Object.entries(adminHeaders(token))) headers.set(name, value)
  const timeout = path.endsWith("/test") || path.endsWith("/probe") ? 610000 : 30000
  const early = !init.method && !init.signal ? window.takeGatewayDashboard?.(path, token) : undefined
  const signal = early?.signal ?? init.signal ?? AbortSignal.timeout(timeout)
  try {
    const res = await (early?.pending ?? fetch(`${getPocketBaseUrl()}${path}`, {
      ...init, headers, signal, cache: "no-store", redirect: "error",
    }))
    const data = await res.json().catch(() => null)
    if (!res.ok) throw new ApiError(res.status, data?.message || `请求失败（${res.status}）`, data?.error, data?.min_length)
    if (!data || typeof data !== "object") throw new Error("管理接口返回格式异常，请刷新重试")
    return data as T
  } catch (err) {
    if (signal.aborted) throw new Error("请求超时，请检查网络后重试", { cause: err })
    if (err instanceof TypeError) throw new Error("连接管理接口失败，请检查网络", { cause: err })
    throw err
  }
}

export function dashboardPath(chainId = "", live = false) {
  const query = new URLSearchParams({ chain_id: chainId, tz_offset: String(-new Date().getTimezoneOffset()) })
  if (live) query.set("live", "1")
  return `/api/gw/dashboard?${query}`
}
