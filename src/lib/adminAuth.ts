// 管理台访问口令：只存在浏览器本地，随管理接口请求带到 Worker。
// 浏览器禁用本地存储时降级到当前页面内存，锁定后同步清理。
const STORAGE_KEY = "gw_admin_token"
let volatileToken = ""

export function getAdminToken(): string {
  try {
    return volatileToken || localStorage.getItem(STORAGE_KEY) || ""
  } catch {
    return volatileToken
  }
}

export function setAdminToken(token: string): void {
  const value = token.trim()
  volatileToken = ""
  try {
    if (value) localStorage.setItem(STORAGE_KEY, value)
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    volatileToken = value
  }
}

export function clearAdminToken(): void {
  setAdminToken("")
}

export function adminHeaders(token = getAdminToken()): Record<string, string> {
  if (!token) return {}
  // HTTP 头只接受字节串。保留旧版 ASCII 口令协议，中文口令通过专用头传递。
  return /[^\x20-\x7e]/.test(token)
    ? { "x-admin-token-utf8": encodeURIComponent(token) }
    : { "x-admin-token": token }
}
