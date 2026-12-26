import { Trash2 } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

type LogDrawerProps = { p: ReturnType<typeof useHome> }

function detailError(detail: unknown): string {
  if (!detail) return ""
  if (typeof detail === "string") return detail
  if (typeof detail !== "object") return ""
  const record = detail as Record<string, unknown>
  if (Array.isArray(record.quotaEvents) && record.quotaEvents.length) {
    return [...record.quotaEvents, record.error].filter(Boolean).join("；")
  }
  if (typeof record.error === "string" && record.error) return record.error
  if (Array.isArray(record)) {
    const failed = record.find((item) => item && typeof item === "object" && "error" in item)
    if (failed && typeof failed === "object") {
      return String((failed as Record<string, unknown>).error || "")
    }
  }
  return ""
}

function formatTime(value: string) {
  if (!value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return `${date.toLocaleDateString("zh-CN")} ${date.toLocaleTimeString("zh-CN", { hour12: false })}`
}

export function LogDrawer({ p }: LogDrawerProps) {
  const chainNameOf = (chainId: string) => p.chains.find((row) => row.id === chainId)?.name || "已删除链路"

  return (
    <Dialog open={p.logOpen} onOpenChange={p.setLogOpen}>
      <DialogContent className="max-h-[86vh] overflow-hidden sm:max-w-3xl">
        <DialogHeader>
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">REQUEST LOG</p>
          <DialogTitle className="font-display">请求日志</DialogTitle>
          <DialogDescription>最近 50 条记录，含命中节点、尝试次数、耗时与失败原因。</DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between">
          <span className="font-mono text-xs text-muted-foreground">
            最近 {p.logHistory.length} 条 · 今日 {p.summary.todayRequests} 次请求
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => void p.clearLogs()}>
            <Trash2 className="mr-1.5 h-3.5 w-3.5" />
            清空日志
          </Button>
        </div>

        <div className="max-h-[54vh] overflow-y-auto rounded-sm border border-border">
          {p.logHistory.length === 0 ? (
            <p className="px-3 py-10 text-center text-sm text-muted-foreground">还没有请求记录。</p>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 bg-card">
                <tr className="border-b border-border">
                  <th className="px-2 py-2 font-mono text-xs font-normal uppercase tracking-widest text-muted-foreground">
                    时间
                  </th>
                  <th className="px-2 py-2 font-mono text-xs font-normal uppercase tracking-widest text-muted-foreground">
                    链路
                  </th>
                  <th className="px-2 py-2 font-mono text-xs font-normal uppercase tracking-widest text-muted-foreground">
                    尝试
                  </th>
                  <th className="px-2 py-2 font-mono text-xs font-normal uppercase tracking-widest text-muted-foreground">
                    耗时
                  </th>
                  <th className="px-2 py-2 font-mono text-xs font-normal uppercase tracking-widest text-muted-foreground">
                    结果
                  </th>
                  <th className="px-2 py-2 font-mono text-xs font-normal uppercase tracking-widest text-muted-foreground">
                    事件 / 失败原因
                  </th>
                </tr>
              </thead>
              <tbody>
                {p.logHistory.map((row) => {
                  const reason = detailError(row.detail)
                  return (
                    <tr key={row.id} className="border-b border-border/70 last:border-b-0">
                      <td className="whitespace-nowrap px-2 py-2 font-mono text-xs text-muted-foreground">
                        {formatTime(row.created)}
                      </td>
                      <td className="px-2 py-2 text-xs text-foreground">{chainNameOf(row.chain_id)}</td>
                      <td className="px-2 py-2 font-mono text-xs text-foreground">{row.attempts}</td>
                      <td className="px-2 py-2 font-mono text-xs text-foreground">{row.elapsed_ms}ms</td>
                      <td className="px-2 py-2">
                        <Badge
                          variant="outline"
                          className={cn(
                            "font-mono text-xs",
                            row.ok
                              ? "border-primary/40 bg-primary/10 text-primary"
                              : "border-destructive/40 bg-destructive/10 text-destructive",
                          )}
                        >
                          {row.ok ? "成功" : "失败"}
                        </Badge>
                      </td>
                      <td className="max-w-[220px] px-2 py-2">
                        <span title={reason} className="line-clamp-2 break-all font-mono text-xs text-muted-foreground">
                          {reason || "—"}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
