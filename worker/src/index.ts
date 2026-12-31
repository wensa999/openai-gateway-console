// Cloudflare Worker 入口：静态资源 + /__pb 兼容路由 + OpenAI 兼容网关
import {
  clearLogs,
  copyUpstreamKey,
  collectionCreate,
  collectionDelete,
  collectionList,
  collectionUpdate,
  exportConfig,
  getKeysMasked,
  getSettingsResponse,
  getState,
  importConfig,
  patchSettingsResponse,
} from "./admin"
import {
  handleGateway,
  handleModels,
  handleTest,
  handleUpload,
  probeModel,
  probeNode,
  probeOrigin,
  serveUpload,
} from "./gateway"
import { ADMIN_MIN_LENGTH, adminMode, checkAdminToken, setupAdminToken } from "./auth"
import { ensureSchema } from "./schema"
import type { Env } from "./types"
import { CORS_HEADERS, fail, json } from "./util"

const COLLECTION_NAMES = ["gw_origins", "gw_keys", "gw_chains", "gw_chain_nodes", "gw_settings", "gw_logs"]

function adminTokenFrom(request: Request): string {
  const header = request.headers.get("x-admin-token")
  if (header) return header.trim()
  const encoded = request.headers.get("x-admin-token-utf8")
  if (encoded) {
    try { return decodeURIComponent(encoded).trim() } catch { return "" }
  }
  const auth = request.headers.get("authorization") || ""
  return auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : ""
}

function needsAdminAuth(path: string): boolean {
  // 网关调用走自己的网关密钥，不占管理口令
  if (path.startsWith("/v1/") || path.startsWith("/api/gw/v1/")) return false
  return path.startsWith("/api/")
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    let path = url.pathname
    // 兼容前端既有的 /__pb 前缀（PocketBase 时代遗留）
    if (path === "/__pb") path = "/"
    else if (path.startsWith("/__pb/")) path = path.slice(5)

    const apiPath = path.startsWith("/api/gw/v1/")
      ? path.slice("/api/gw/v1/".length)
      : path.startsWith("/v1/") ? path.slice("/v1/".length) : ""
    if (request.method === "OPTIONS") {
      // 仅允许浏览器复用网关预检结果；授权和实际响应仍逐请求处理。
      const headers = apiPath ? {
        ...CORS_HEADERS,
        "access-control-max-age": "7200",
        "access-control-allow-headers": CORS_HEADERS["access-control-allow-headers"] + ", content-encoding",
        "accept-encoding": "gzip, identity",
      } : CORS_HEADERS
      return new Response(null, { status: 204, headers })
    }

    // /v1 的只读快照在 gatewayRead 内检查版本；管理接口仍先迁移再读写。
    if (!apiPath && (path.startsWith("/api/") || path.startsWith("/v1/"))) {
      try {
        await ensureSchema(env)
      } catch (err) {
        const message = String((err as Error)?.message || err)
        return fail(500, "数据库初始化失败：" + message, { error: "db_init_failed", fingerprint: "gw-db" })
      }
    }

    try {
      const isAuthRoute = path === "/api/gw/auth/status" || path === "/api/gw/auth/setup"

      // 只查一次口令状态，不在 isolate 中缓存管理权限。
      if (needsAdminAuth(path) && !isAuthRoute) {
        const access = await checkAdminToken(env, adminTokenFrom(request))
        if (access === "setup") {
          return fail(401, "管理台尚未设置口令", { error: "admin_setup_required", min_length: ADMIN_MIN_LENGTH })
        }
        if (access !== "ready") {
          return fail(401, "需要管理口令", { error: "admin_unauthorized", fingerprint: "gw-admin" })
        }
      }

      if (isAuthRoute) {
        if (path === "/api/gw/auth/status" && request.method === "GET") {
          return json({ mode: await adminMode(env), min_length: ADMIN_MIN_LENGTH })
        }
        if (path === "/api/gw/auth/setup" && request.method === "POST") {
          const body = await request.json<{ token?: unknown }>().catch(() => null)
          const token = typeof body?.token === "string" ? body.token.trim() : ""
          if (!token) return fail(400, `请设置至少 ${ADMIN_MIN_LENGTH} 位口令`)
          const result = await setupAdminToken(env, token)
          if (!result.ok) return fail(400, result.message)
          return json({ ok: true })
        }
        return fail(405, "Method Not Allowed")
      }

      // 附件
      if (path.startsWith("/gw_uploads/")) {
        return await serveUpload(env, path.slice("/gw_uploads/".length))
      }

      // 网关（两种前缀都支持）
      if (apiPath) {
        if (request.method === "GET" && apiPath === "models") return await handleModels(env)
        if (request.method === "POST") return await handleGateway(request, env, ctx, apiPath, url)
        return fail(405, "Method Not Allowed")
      }

      if (path.startsWith("/api/")) {
        const segments = path.slice("/api/".length).split("/").filter(Boolean)
        const head = segments[0] || ""

        if (head === "gw") {
          const sub = segments.slice(1).join("/")
          if ((sub === "state" || sub === "dashboard") && request.method === "GET") {
            return await getState(
              env,
              url.searchParams.get("chain_id") || "",
              url.searchParams.get("tz_offset"),
              sub === "dashboard" ? (url.searchParams.get("live") === "1" ? "live" : "full") : "state",
            )
          }
          const copy = sub.match(/^keys\/([a-zA-Z0-9_-]+)\/copy$/)
          if (copy) {
            if (request.method !== "POST") return fail(405, "Method Not Allowed")
            const origin = request.headers.get("origin")
            if (origin && origin !== url.origin) return fail(403, "请在管理台内复制密钥")
            return await copyUpstreamKey(env, copy[1])
          }
          if (sub === "keys" && request.method === "GET") return await getKeysMasked(env)
          if (sub === "settings") {
            if (request.method === "GET") return await getSettingsResponse(env)
            if (request.method === "PATCH") return await patchSettingsResponse(request, env)
            return fail(405, "Method Not Allowed")
          }
          if (sub === "test" && request.method === "POST") return await handleTest(request, env, ctx)
          if (sub === "upload" && request.method === "POST") return await handleUpload(request, env, url)
          if (sub === "export" && request.method === "GET") return await exportConfig(env)
          if (sub === "import" && request.method === "POST") return await importConfig(request, env)
          if (sub === "logs/clear" && request.method === "POST") return await clearLogs(env)
          const probeMatch = sub.match(/^origins\/([^/]+)\/probe$/)
          if (probeMatch && request.method === "POST") return await probeOrigin(env, probeMatch[1])
          const modelProbeMatch = sub.match(/^origins\/([^/]+)\/models\/probe$/)
          if (modelProbeMatch && request.method === "POST") return await probeModel(env, modelProbeMatch[1], request)
          const nodeProbeMatch = sub.match(/^nodes\/([^/]+)\/probe$/)
          if (nodeProbeMatch && request.method === "POST") return await probeNode(env, nodeProbeMatch[1])
          return fail(404, "接口不存在")
        }

        const collection = head
        if (COLLECTION_NAMES.includes(collection)) {
          const id = segments[1] || ""
          if (request.method === "GET" && !id) return await collectionList(collection, env, url)
          if (request.method === "POST" && !id) return await collectionCreate(collection, request, env)
          if (id && request.method === "PATCH") return await collectionUpdate(collection, id, request, env)
          if (id && request.method === "DELETE") return await collectionDelete(collection, id, env, url.searchParams.get("expected_nodes"))
          if (id && request.method === "GET") {
            const list = await collectionList(collection, env, url)
            return list
          }
          return fail(405, "Method Not Allowed")
        }

        return fail(404, "接口不存在")
      }

      if (path === "/__pb") return fail(404, "接口不存在")

      // 静态资源（SPA 回落由 assets 配置处理）
      return await env.ASSETS.fetch(request)
    } catch (outerErr) {
      const message = String((outerErr as Error)?.message || outerErr)
      return fail(500, message)
    }
  },
} satisfies ExportedHandler<Env>
