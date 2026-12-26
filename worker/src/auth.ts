// 管理台口令：优先用部署变量 ADMIN_TOKEN；未配置时允许首次访问自行设置，口令只存哈希
import type { Env } from "./types"

const ADMIN_ID = "default"
export const ADMIN_MIN_LENGTH = 6

export type AdminMode = "env" | "db" | "setup"

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("")
}

export async function hashToken(token: string): Promise<string> {
  const data = new TextEncoder().encode(token)
  return toHex(await crypto.subtle.digest("SHA-256", data))
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function storedHash(env: Env): Promise<string> {
  const row = await env.DB.prepare("SELECT token_hash FROM admin_auth WHERE id = ?")
    .bind(ADMIN_ID)
    .first<{ token_hash: string }>()
  return row?.token_hash || ""
}

export async function adminMode(env: Env): Promise<AdminMode> {
  if (env.ADMIN_TOKEN) return "env"
  return (await storedHash(env)) ? "db" : "setup"
}

export async function checkAdminToken(env: Env, token: string): Promise<"setup" | "locked" | "ready"> {
  if (env.ADMIN_TOKEN) return safeEqual(token, env.ADMIN_TOKEN) ? "ready" : "locked"
  const hash = await storedHash(env)
  if (!hash) return "setup"
  return token && safeEqual(await hashToken(token), hash) ? "ready" : "locked"
}

export async function setupAdminToken(
  env: Env,
  token: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (env.ADMIN_TOKEN) return { ok: false, message: "管理口令已由部署变量设置，请直接使用该口令" }
  if (token.length < ADMIN_MIN_LENGTH) return { ok: false, message: `口令至少 ${ADMIN_MIN_LENGTH} 位` }
  if (await storedHash(env)) return { ok: false, message: "管理口令已经设置过了" }
  const result = await env.DB.prepare("INSERT OR IGNORE INTO admin_auth (id, token_hash, created) VALUES (?, ?, ?)")
    .bind(ADMIN_ID, await hashToken(token), new Date().toISOString())
    .run()
  if (!(result.meta?.changes ?? 0)) return { ok: false, message: "管理口令已经设置过了" }
  return { ok: true }
}
