// 管理台访问口令：只存在浏览器本地，随管理接口请求带到 Worker。
// Worker 侧未配置 ADMIN_TOKEN 时不会校验，这里保持空值即可。
const STORAGE_KEY = "gw_admin_token"

export function getAdminToken(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) || ""
  } catch {
    return ""
  }
}

export function setAdminToken(token: string): void {
  try {
    const value = token.trim()
    if (value) localStorage.setItem(STORAGE_KEY, value)
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* 隐私模式等场景忽略 */
  }
}

export function clearAdminToken(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* 忽略 */
  }
}

export function adminHeaders(): Record<string, string> {
  const token = getAdminToken()
  return token ? { "x-admin-token": token } : {}
}
