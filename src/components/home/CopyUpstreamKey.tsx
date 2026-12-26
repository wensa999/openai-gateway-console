import { useState } from "react"
import { Copy, Loader2 } from "lucide-react"
import { ApiError, request } from "@/lib/gatewayApi"
import type { KeyRow, useHome } from "@/pages/Home/useHome"

type Props = { row: KeyRow; flash: ReturnType<typeof useHome>["flash"] }

export function CopyUpstreamKey({ row, flash }: Props) {
  const [busy, setBusy] = useState(false)

  async function copy() {
    if (busy) return
    if (!navigator.clipboard) return flash("error", "请在 HTTPS 或 localhost 下允许剪贴板访问")
    setBusy(true)
    try {
      // 不把明文写入组件状态、DOM、提示或持久存储。Safari 需要在点击回调内同步开始 write。
      const value = request<{ key: string }>(`/api/gw/keys/${encodeURIComponent(row.id)}/copy`, { method: "POST" })
        .then(({ key }) => {
          if (typeof key !== "string" || !key) throw new Error("empty key")
          return key
        })
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
        const text = value.then((key) => new Blob([key], { type: "text/plain" }))
        await Promise.all([text, navigator.clipboard.write([new ClipboardItem({ "text/plain": text })])])
      } else {
        await navigator.clipboard.writeText(await value)
      }
      flash("ok", "上游密钥已复制")
    } catch (err) {
      flash("error", err instanceof ApiError && err.status === 401 ? "管理口令已失效，请重新登录" : "复制失败，请检查密钥状态、网络和剪贴板权限")
    } finally {
      setBusy(false)
    }
  }

  return (
    <button type="button" className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-primary hover:bg-primary/10 disabled:opacity-60"
      title="复制完整上游密钥" aria-label={`复制上游密钥 ${row.masked}`} disabled={busy} onClick={() => void copy()}>
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Copy className="size-3.5" />}复制
    </button>
  )
}
