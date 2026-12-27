import { useState } from "react"
import { ChevronDown, KeyRound, Plus, Trash2 } from "lucide-react"

import { CopyUpstreamKey } from "@/components/home/CopyUpstreamKey"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

type OriginDrawerProps = { p: ReturnType<typeof useHome> }

function headersToText(headers: Record<string, string> | null | undefined) {
  if (!headers) return ""
  return Object.keys(headers)
    .map((key) => `${key}: ${headers[key]}`)
    .join("\n")
}

function parseHeaders(raw: string) {
  const out: Record<string, string> = {}
  raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .forEach((line) => {
      const idx = line.indexOf(":")
      if (idx <= 0) return
      const key = line.slice(0, idx).trim()
      const value = line.slice(idx + 1).trim()
      if (key) out[key] = value
    })
  return out
}

export function OriginDrawer({ p }: OriginDrawerProps) {
  const editing = p.editingOrigin
  const isEdit = Boolean(editing)

  const [originName, setOriginName] = useState(editing?.name || "")
  const [baseUrl, setBaseUrl] = useState(editing?.base_url || "https://api.openai.com/v1")
  const [timeoutSec, setTimeoutSec] = useState(String(editing?.timeout_sec || 30))
  const [autoRemove, setAutoRemove] = useState(editing?.auto_remove_exhausted === true)
  const [headersText, setHeadersText] = useState(headersToText(editing?.headers))
  const [bulkKeys, setBulkKeys] = useState("")
  const [appendKeys, setAppendKeys] = useState("")
  const [submitting, setSubmitting] = useState(false)

  const keyLineCount = bulkKeys
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0).length

  const poolKeys = editing ? p.keyRows.filter((row) => row.originId === editing.id) : []
  const [poolExpanded, setPoolExpanded] = useState(poolKeys.length <= 5)

  const reset = () => {
    setOriginName("")
    setBaseUrl("https://api.openai.com/v1")
    setTimeoutSec("30")
    setAutoRemove(false)
    setHeadersText("")
    setBulkKeys("")
    setAppendKeys("")
  }

  const handleSubmit = async () => {
    if (!originName.trim() || !baseUrl.trim() || submitting) return
    try {
      const parsed = new URL(baseUrl.trim())
      if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error()
    } catch {
      return p.flash("error", "请填写有效的 HTTP(S) 地址，不要包含账号、查询参数或锚点")
    }
    if (!Number.isInteger(Number(timeoutSec)) || Number(timeoutSec) < 1 || Number(timeoutSec) > 300) {
      return p.flash("error", "超时应为 1–300 秒之间的整数")
    }
    setSubmitting(true)
    const headers = parseHeaders(headersText)
    if (isEdit && editing) {
      await p.updateOrigin(editing.id, {
        name: originName.trim(),
        base_url: baseUrl.trim(),
        timeout_sec: Number(timeoutSec) || 30,
        auto_remove_exhausted: autoRemove,
        headers,
      })
    } else {
      const created = await p.createOrigin({
        name: originName.trim(),
        base_url: baseUrl.trim(),
        timeout_sec: Number(timeoutSec) || 30,
        auto_remove_exhausted: autoRemove,
        headers,
      })
      if (created && bulkKeys.trim()) {
        await p.addKeys(created.id, bulkKeys)
      }
    }
    setSubmitting(false)
  }

  const handleAppendKeys = async () => {
    if (!editing || !appendKeys.trim() || submitting) return
    setSubmitting(true)
    const remaining = await p.addKeys(editing.id, appendKeys)
    setAppendKeys(remaining)
    setSubmitting(false)
  }

  return (
    <Dialog
      open={p.originDrawerOpen}
      onOpenChange={(open) => {
        p.setOriginDrawerOpen(open)
        if (!open) {
          p.closeOriginDrawer()
          reset()
        }
      }}
    >
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
            {isEdit ? "EDIT UPSTREAM" : "NEW UPSTREAM"}
          </p>
          <DialogTitle className="font-display">{isEdit ? "编辑上游" : "添加上游"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "地址与超时需保存。密钥可直接复制、启停、删除或追加。"
              : "填好 OpenAI 兼容地址，密钥支持整段多行粘贴，一次导入。"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="origin-name" className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
              名称
            </label>
            <Input
              id="origin-name"
              value={originName}
              onChange={(event) => setOriginName(event.target.value)}
              placeholder="例如：主力 OpenAI"
              className="focus-visible:ring-primary"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="origin-url" className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
              Base URL
            </label>
            <Input
              id="origin-url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="https://api.openai.com/v1"
              className="font-mono focus-visible:ring-primary"
            />
            <p className="font-mono text-xs text-muted-foreground">请求会拼到 {"{Base URL}"} + /chat/completions</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="origin-timeout" className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                超时（秒）
              </label>
              <Input
                id="origin-timeout"
                type="number"
                min={1}
                max={300}
                value={timeoutSec}
                onChange={(event) => setTimeoutSec(event.target.value)}
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="origin-headers" className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                自定义请求头
              </label>
              <Textarea
                id="origin-headers"
                value={headersText}
                onChange={(event) => setHeadersText(event.target.value)}
                placeholder={"X-Custom: value\n可选，每行一个"}
                rows={3}
                className="font-mono text-xs"
              />
            </div>
          </div>

          <div className={cn("rounded-lg border p-3", autoRemove ? "border-warning/40 bg-warning/5" : "border-border bg-muted/50")}>
            <button type="button" role="switch" aria-checked={autoRemove} aria-describedby="quota-hint"
              disabled={submitting} onClick={() => setAutoRemove(!autoRemove)}
              className="flex w-full items-center justify-between gap-3 text-left text-sm font-medium">
              额度用尽自动移除密钥
              <span aria-hidden="true" className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors", autoRemove ? "bg-primary" : "bg-muted-foreground/40")}>
                <span className={cn("absolute top-0.5 size-4 rounded-full bg-white transition-all", autoRemove ? "left-[18px]" : "left-0.5")} />
              </span>
            </button>
            <p id="quota-hint" className={cn("mt-1.5 text-xs leading-relaxed", autoRemove ? "text-warning" : "text-muted-foreground")}>
              保存后生效。调用或测活时，上游明确提示额度耗尽或余额不足，才会永久删除对应密钥。临时限流、超时不删除。
            </p>
          </div>

          {isEdit ? (
            <div className="space-y-2 rounded-sm border border-border bg-background p-3">
              <button
                type="button"
                aria-expanded={poolExpanded}
                aria-controls="origin-key-pool"
                onClick={() => setPoolExpanded((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 text-left"
              >
                <span className="flex items-center gap-1.5 font-mono text-xs uppercase tracking-widest text-muted-foreground">
                  <KeyRound className="h-3.5 w-3.5 text-primary" />
                  当前密钥池
                </span>
                <span className="flex items-center gap-1.5">
                  <Badge variant="outline" className="font-mono text-xs">
                    {poolKeys.length} 把
                  </Badge>
                  <span className="font-mono text-xs text-primary">{poolExpanded ? "收起" : "展开"}</span>
                  <ChevronDown
                    className={cn("h-3.5 w-3.5 text-primary transition-transform", poolExpanded && "rotate-180")}
                    aria-hidden="true"
                  />
                </span>
              </button>

              <div id="origin-key-pool" hidden={!poolExpanded}>
                {poolKeys.length === 0 ? (
                  <p className="rounded-sm border border-dashed border-border px-2 py-2 text-center font-mono text-xs text-muted-foreground">
                    这个上游还没有密钥，在下方追加一把
                  </p>
                ) : (
                  <div className="space-y-1">
                    {poolExpanded && poolKeys.map((keyRow) => (
                      <div
                        key={keyRow.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border bg-card px-2 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate font-mono text-xs text-foreground">{keyRow.masked}</span>
                          <span className="shrink-0 font-mono text-xs text-muted-foreground">
                            {keyRow.req_count} 次
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <CopyUpstreamKey row={keyRow} flash={p.flash} />
                          <button
                            type="button"
                            role="switch"
                            aria-checked={keyRow.enabled}
                            aria-label="启用密钥"
                            onClick={() => void p.toggleKey(keyRow.id, !keyRow.enabled)}
                            className={cn(
                              "relative h-5 w-9 shrink-0 rounded-full border border-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              keyRow.enabled ? "bg-primary" : "bg-background",
                            )}
                          >
                            <span
                              className={cn(
                                "absolute top-0.5 h-3.5 w-3.5 rounded-full transition-all",
                                keyRow.enabled ? "left-[18px] bg-primary-foreground" : "left-0.5 bg-muted-foreground",
                              )}
                            />
                          </button>
                          <button
                            type="button"
                            className="text-muted-foreground transition-colors hover:text-destructive"
                            onClick={() => { if (window.confirm(`确认删除密钥 ${keyRow.masked}？`)) void p.removeKey(keyRow.id) }}
                            aria-label="删除密钥"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5 border-t border-border pt-2">
                <label htmlFor="origin-append-keys" className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                  追加密钥
                </label>
                <Textarea
                  id="origin-append-keys"
                  value={appendKeys}
                  onChange={(event) => setAppendKeys(event.target.value)}
                  placeholder={"sk-newkey1\nsk-newkey2\n每行一把，可以加第 2 把、第 3 把"}
                  rows={3}
                  className="font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={submitting || !appendKeys.trim()}
                  onClick={() => void handleAppendKeys()}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  追加密钥
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5 rounded-sm border border-border bg-primary/5 p-3">
              <div className="flex items-center justify-between">
                <label htmlFor="origin-keys" className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                  密钥池
                </label>
                <span className="font-mono text-xs text-primary">{keyLineCount} 行</span>
              </div>
              <Textarea
                id="origin-keys"
                value={bulkKeys}
                onChange={(event) => setBulkKeys(event.target.value)}
                placeholder={"sk-xxxxxxxx\nsk-yyyyyyyy\n每行一把，可一次粘贴多行"}
                rows={5}
                className="font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground">保存后只显示掩码，列表里不会再出现完整密钥。</p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              reset()
              p.closeOriginDrawer()
            }}
          >
            取消
          </Button>
          <Button
            type="button"
            disabled={submitting || !originName.trim() || !baseUrl.trim()}
            onClick={() => void handleSubmit()}
          >
            {submitting ? "保存中…" : isEdit ? "保存修改" : "保存上游"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
