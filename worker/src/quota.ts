import { exhaustedQuota } from "../../server/pb_hooks/quota.cjs"
import type { Env, OriginRow, KeyRow } from "./types"

export interface QuotaResult { removed: boolean; message: string }

// 只有显式开启且收到可识别的错误才进入删除流程。SQL 再检查一次开关和密钥原值，
// 避免在请求途中停用开关、轮换密钥、修改地址或并发删除时误删新配置。
export async function handleQuota(
  env: Env, origin: OriginRow, key: KeyRow, status: number, raw: string, contentType: string,
): Promise<QuotaResult | null> {
  if (!origin.auto_remove_exhausted || !exhaustedQuota(status, raw, contentType)) return null
  try {
    const result = await env.DB.prepare(`DELETE FROM keys WHERE id = ? AND origin = ? AND key = ? AND enabled = 1
      AND EXISTS (SELECT 1 FROM origins WHERE id = ? AND enabled = 1 AND auto_remove_exhausted = 1
        AND rtrim(trim(base_url), '/') = ?)`)
      .bind(key.id, origin.id, key.key, origin.id, origin.base_url).run()
    const removed = result.meta.changes === 1
    return { removed, message: removed ? "额度用尽，已自动移除密钥" : "额度用尽，密钥或配置已变更" }
  } catch {
    // 删除故障不能中断本次故障转移，禁止将数据库错误或原始密钥写入响应。
    return { removed: false, message: "额度用尽，自动移除失败" }
  }
}

// 部分兼容上游在 HTTP 200 SSE 首个事件里返回结构化错误。仅在开启清理时
// 检查首个 data 行；逐字节原样回放，遇到正常内容即停止检查，不扫描模型文本。
export async function inspectFirstEvent(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader()
  const prefix: Uint8Array[] = []
  const decoder = new TextDecoder()
  let partial = ""
  let size = 0
  try {
    while (size < 16384) {
      const { done, value } = await reader.read()
      if (done) break
      prefix.push(value)
      size += value.byteLength
      if (size > 16384) break
      partial += decoder.decode(value, { stream: true })
      const lines = partial.split(/\r?\n/)
      partial = lines.pop() ?? ""
      const line = lines.find((s) => s.startsWith("data:"))
      if (!line) continue
      const text = line.slice(5).trim()
      if (exhaustedQuota(200, text, "application/json")) {
        void reader.cancel().catch(() => undefined)
        return { error: text, body: null }
      }
      break
    }
  } catch (err) {
    void reader.cancel().catch(() => undefined)
    throw err
  }
  const replay = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const chunk = prefix.shift()
      if (chunk) return controller.enqueue(chunk)
      const { done, value } = await reader.read()
      if (done) controller.close()
      else controller.enqueue(value)
    },
    cancel: (reason) => reader.cancel(reason),
  })
  return { error: "", body: replay }
}
