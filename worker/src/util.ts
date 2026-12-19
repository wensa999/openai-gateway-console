// 通用工具：JSON 响应、掩码、错误提取、图片内联、SSE 解析
export const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, x-admin-token",
  "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
}

export function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS_HEADERS, ...extra },
  })
}

export function fail(status: number, message: string, extra: Record<string, unknown> = {}): Response {
  return json({ error: true, message, ...extra }, status)
}

export function nowMs(): number {
  return Date.now()
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function newId(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 15)
}

export function maskKey(key: unknown): string {
  const s = String(key || "")
  if (s.length <= 8) return s.slice(0, 2) + "…" + s.slice(-2)
  return s.slice(0, 4) + "…" + s.slice(-4)
}

export function clip(text: unknown, max: number): string {
  const s = String(text ?? "")
  return s.length > max ? s.slice(0, max) : s
}

export function parseMs(value: unknown): number {
  const s = String(value || "")
  if (!s) return 0
  const t = Date.parse(s)
  return Number.isNaN(t) ? 0 : t
}

export function normalizeBase(url: unknown): string {
  return String(url || "").trim().replace(/\/+$/, "")
}

export function errMsgOf(raw: string): string {
  try {
    const obj = JSON.parse(raw)
    if (obj && typeof obj === "object") {
      if (obj.error && typeof obj.error === "object" && obj.error.message) return String(obj.error.message)
      if (typeof obj.error === "string") return obj.error
      if (obj.message) return String(obj.message)
    }
  } catch {
    /* 非 JSON 原样截取 */
  }
  return clip(raw, 160)
}

export function hasImage(value: unknown, depth = 0): boolean {
  if (!value || depth > 6) return false
  if (typeof value !== "object") return false
  const v = value as Record<string, unknown>
  if (v.type === "image_url" || v.type === "input_image" || v.image_url) return true
  if (Array.isArray(value)) {
    for (const item of value) if (hasImage(item, depth + 1)) return true
    return false
  }
  for (const key of Object.keys(v)) if (hasImage(v[key], depth + 1)) return true
  return false
}

export function mimeOfExt(ext: string): string {
  switch (ext.toLowerCase()) {
    case "png": return "image/png"
    case "jpg":
    case "jpeg": return "image/jpeg"
    case "gif": return "image/gif"
    case "webp": return "image/webp"
    case "bmp": return "image/bmp"
    case "svg": return "image/svg+xml"
    case "pdf": return "application/pdf"
    default: return "application/octet-stream"
  }
}

export function uploadNameOf(url: string): string {
  const idx = url.indexOf("/gw_uploads/")
  if (idx < 0) return ""
  const rest = url.slice(idx + "/gw_uploads/".length)
  return rest.split(/[?#]/)[0].replace(/[^a-zA-Z0-9._-]/g, "")
}

export function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ""
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

// 把本地 /gw_uploads/ 图片换成公网地址或 base64 data URL，远端上游才拿得到
export async function inlineMedia<T>(
  value: T,
  env: { BUCKET?: R2Bucket; PUBLIC_UPLOAD_BASE?: string },
  depth = 0,
): Promise<T> {
  if (depth > 8) return value
  if (typeof value === "string") {
    if (value.indexOf("/gw_uploads/") < 0) return value
    const name = uploadNameOf(value)
    if (!name) return value
    if (env.PUBLIC_UPLOAD_BASE) return value.replace(/[^/]*\/gw_uploads\/[^/?#]+/, `${normalizeBase(env.PUBLIC_UPLOAD_BASE)}/${name}`) as unknown as T
    if (!env.BUCKET) return value
    const obj = await env.BUCKET.get("gw_uploads/" + name)
    if (!obj) return value
    const buf = await obj.arrayBuffer()
    const ext = name.split(".").pop() || ""
    return `data:${mimeOfExt(ext)};base64,${toBase64(buf)}` as unknown as T
  }
  if (value && typeof value === "object") {
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) value[i] = await inlineMedia(value[i], env, depth + 1)
      return value
    }
    const obj = value as Record<string, unknown>
    for (const key of Object.keys(obj)) obj[key] = await inlineMedia(obj[key], env, depth + 1)
    return value
  }
  return value
}

export function sseToText(raw: string): string {
  let out = ""
  for (const line of String(raw || "").split("\n")) {
    const trimmed = line.trim()
    if (!trimmed.startsWith("data:")) continue
    const payload = trimmed.slice(5).trim()
    if (!payload || payload === "[DONE]") continue
    try {
      const obj = JSON.parse(payload)
      const ch = obj && obj.choices && obj.choices[0]
      if (ch) {
        if (ch.delta && typeof ch.delta.content === "string") out += ch.delta.content
        else if (ch.message && typeof ch.message.content === "string") out += ch.message.content
        else if (typeof ch.text === "string") out += ch.text
      }
    } catch {
      /* 忽略无法解析的片段 */
    }
  }
  return out
}

export function sseResponse(body: ReadableStream | null, contentType: string): Response {
  const headers: Record<string, string> = {
    "content-type": contentType || "text/event-stream; charset=utf-8",
    "cache-control": "no-store",
    "x-accel-buffering": "no",
    ...CORS_HEADERS,
  }
  return new Response(body, { status: 200, headers })
}
