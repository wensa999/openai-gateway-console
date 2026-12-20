// Cloudflare Worker 入口：静态资源 + /__pb 兼容路由 + OpenAI 兼容网关
import {
  clearLogs,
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
  probeNode,
  probeOrigin,
  serveUpload,
} from "./gateway"
import { ensureSchema } from "./schema"
import type { Env } from "./types"
import { CORS_HEADERS, fail } from "./util"

const COLLECTION_NAMES = ["gw_origins", "gw_keys", "gw_chains", "gw_chain_nodes", "gw_settings", "gw_logs"]

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    let path = url.pathname
    // 兼容前端既有的 /__pb 前缀（PocketBase 时代遗留）
    if (path === "/__pb") path = "/"
    else if (path.startsWith("/__pb/")) path = path.slice(5)

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS })
    }

    // 一键部署：D1 是空库，第一个业务请求到达时自动建表
    if (path.startsWith("/api/") || path.startsWith("/v1/")) {
      try {
        await ensureSchema(env)
      } catch (err) {
        const message = String((err as Error)?.message || err)
        return fail(500, "数据库初始化失败：" + message, { error: "db_init_failed", fingerprint: "gw-db" })
      }
    }

    try {
      // 附件
      if (path.startsWith("/gw_uploads/")) {
        return await serveUpload(env, path.slice("/gw_uploads/".length))
      }

      // 网关（两种前缀都支持）
      const apiPath = path.startsWith("/api/gw/v1/")
        ? path.slice("/api/gw/v1/".length)
        : path.startsWith("/v1/")
          ? path.slice("/v1/".length)
          : ""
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
          if (sub === "state" && request.method === "GET") {
            return await getState(env, url.searchParams.get("chain_id") || "")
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
          if (id && request.method === "DELETE") return await collectionDelete(collection, id, env)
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
