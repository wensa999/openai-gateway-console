import { useRef, useState } from "react"
import { CornerDownRight, FileText, ImageIcon, Loader2, Paperclip, Send, Sparkles, X } from "lucide-react"

import { CardEdge } from "./CardEdge"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { MAX_ATTACHMENT_COUNT, formatBytes, type useHome } from "@/pages/Home/useHome"

type TestBenchProps = { p: ReturnType<typeof useHome>; prompt: string; setPrompt: (value: string) => void }

export function TestBench({ p, prompt, setPrompt }: TestBenchProps) {
  const [open, setOpen] = useState(true)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  return (
    <section id="test" className="surface panel-card">
      <header className="flex min-h-[60px] flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:pl-5">
        <h2 className="flex items-center gap-2.5 font-display text-[17px] font-semibold tracking-[0.08em]">
          <span className="grid size-7 shrink-0 place-items-center rounded-[4px] border border-primary/20 bg-primary/[0.07] text-primary"><Send className="size-4" strokeWidth={1.8} /></span>
          测试台
        </h2>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={p.testStream}
            disabled={p.testing || !p.streamAllowed}
            title={
              p.streamAllowed
                ? "这一次测试是否按流式发送（总开关在「网关设置」里）"
                : "「网关设置」里的「允许流式响应」没开，这里切了也不生效"
            }
            onClick={() => p.setTestStream(!p.testStream)}
            className={cn(
              "flex items-center gap-1.5 rounded-sm border px-2 py-1 font-mono text-xs transition-colors",
              p.testStream
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-background text-muted-foreground",
              !p.streamAllowed && "cursor-not-allowed opacity-60",
            )}
          >
            <span
              className={cn(
                "inline-block h-1.5 w-1.5 rounded-full",
                p.testStream ? "bg-primary" : "bg-muted-foreground",
              )}
            />
            SSE 协议 {p.testStream ? "开" : "关"}
          </button>
          {p.testElapsed > 0 ? (
            <Badge variant="outline" className="font-mono text-xs text-primary">
              {p.testElapsed}ms
            </Badge>
          ) : null}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((prev) => !prev)}
            className="rounded-sm border border-border px-2 py-1 font-mono text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary"
          >
            {open ? "收起" : "展开"}
          </button>
        </div>
      </header>

      <div className={cn("panel-body grid gap-4", !open && "hidden")}>
        <label className="flex items-center gap-3 text-sm">测试链路
          <select aria-label="测试链路" className="h-9 min-w-0 flex-1 rounded-md border bg-card px-2" value={p.activeChainId} onChange={(e) => p.setActiveChainId(e.target.value)} disabled={p.testing}>
            {p.chains.map((chain) => <option key={chain.id} value={chain.id}>{chain.name}</option>)}
          </select>
        </label>
        <div className="space-y-2">
          <label htmlFor="test-prompt" className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
            发送内容
          </label>
          <Textarea
            id="test-prompt"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            rows={5}
            className="resize-none"
            placeholder="说一句话，让链路跑一次"
          />
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              accept="image/*,.txt,.md,.markdown,.json,.csv,.log,.yml,.yaml,.xml,.html,.htm,.css,.js,.jsx,.ts,.tsx,.py,.go,.java,.c,.h,.cpp,.sh,.sql,.ini,.conf,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx"
              onChange={(event) => {
                const files = Array.from(event.target.files || [])
                if (files.length) p.addAttachments(files)
                event.target.value = ""
              }}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
              disabled={p.attachments.length >= MAX_ATTACHMENT_COUNT}
            >
              <Paperclip className="mr-1.5 h-3.5 w-3.5" />
              添加附件
            </Button>
            <span className="font-mono text-xs text-muted-foreground">
              {p.attachments.length}/{MAX_ATTACHMENT_COUNT} · 单个 ≤ 4MB
            </span>
          </div>

          {p.attachments.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {p.attachments.map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    "flex min-w-0 items-center gap-2 rounded-sm border bg-background px-2 py-1.5",
                    item.status === "error" ? "border-destructive/50" : "border-border",
                  )}
                >
                  {item.kind === "image" && item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.fileName}
                      className="h-8 w-8 shrink-0 rounded-sm border border-border object-cover"
                    />
                  ) : (
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-primary/10 text-primary">
                      {item.kind === "text" ? (
                        <FileText className="h-4 w-4" />
                      ) : (
                        <ImageIcon className="h-4 w-4" />
                      )}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="max-w-44 truncate font-mono text-xs text-foreground">{item.fileName}</p>
                    <p
                      className={cn(
                        "font-mono text-xs",
                        item.status === "error" ? "text-destructive" : "text-muted-foreground",
                      )}
                    >
                      {formatBytes(item.size)}
                      {item.status === "uploading" ? " · 上传中…" : ""}
                      {item.status === "error" ? ` · ${item.error}` : ""}
                      {item.status === "done" && item.kind === "other" ? " · 模型不解析该类型" : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="shrink-0 text-muted-foreground transition-colors hover:text-destructive"
                    onClick={() => p.removeAttachment(item.id)}
                    aria-label={`移除 ${item.fileName}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              disabled={p.testing || p.attachmentsUploading > 0 || (!prompt.trim() && p.attachmentsReady === 0)}
              onClick={() => void p.runTest(prompt, p.testStream)}
            >
              {p.testing ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-1.5 h-4 w-4" />
              )}
              {p.testing ? "测试中…" : "发送请求"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPrompt("用一句话介绍你自己")}
            >
              <Sparkles className="mr-1.5 h-3.5 w-3.5" />
              填入示例
            </Button>
            <span className="ml-auto font-mono text-xs text-muted-foreground">
              {p.settings.failover_enabled ? "故障转移已开启" : "故障转移已关闭"}
            </span>
          </div>
          {p.testStream ? (
            <p className="rounded-sm border border-dashed border-primary/40 bg-primary/5 px-2 py-1.5 font-mono text-xs leading-relaxed text-muted-foreground">
              测试台汇总上游响应后显示，总耗时不是首字延迟。{!p.legacy && "调用 /v1 可实时接收上游 SSE 分片。"}
            </p>
          ) : null}
        </div>

        <div className="rounded-sm border border-dashed border-border bg-background p-3">
          <p className="break-all font-mono text-xs tracking-widest text-muted-foreground">逐跳时间线{p.testResult && ` · ${p.testResult.chain}`}</p>
          {p.testJumps.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              {p.testing ? "正在等待上游响应…" : "发送请求后，这里会逐跳显示失败、切换与成功。"}
            </p>
          ) : (
            <ol className="mt-2 space-y-1.5">
              {p.testJumps.map((jump, index) => (
                <li
                  key={`${jump.nodeId || jump.node}-${index}`}
                  className={cn(
                    "flex items-start gap-2 rounded-sm border px-2 py-1.5",
                    jump.skipped
                      ? "border-border bg-background opacity-60"
                      : jump.ok
                        ? "border-primary/40 bg-primary/10"
                        : "border-destructive/30 bg-destructive/5",
                  )}
                >
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm bg-primary/10 font-mono text-xs font-bold text-primary">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-xs text-foreground">
                      {jump.node}
                      {jump.origin ? ` · ${jump.origin}` : ""}
                      {jump.keyIndex > 0 ? ` · key #${jump.keyIndex}` : ""}
                    </p>
                    <p
                      className={cn(
                        "break-words font-mono text-xs",
                        jump.skipped
                          ? "text-muted-foreground"
                          : jump.ok
                            ? "text-primary"
                            : "text-destructive",
                      )}
                    >
                      {jump.skipped
                        ? jump.error
                        : jump.ok
                          ? `成功（${jump.elapsedMs}ms）`
                          : `失败 ${jump.status ? `HTTP ${jump.status}` : ""}（${jump.elapsedMs}ms）· ${jump.error}`}
                    </p>
                  </div>
                  <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </li>
              ))}
            </ol>
          )}

          {p.testContent ? (
            <div className="mt-2 rounded-sm border border-primary/30 bg-card px-2.5 py-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">模型回复</p>
                {!p.legacy && <span className="font-mono text-xs text-muted-foreground">{p.testResult?.sse ? "SSE 汇总" : "非流式响应"}</span>}
              </div>
              <p data-testid="test-response" className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground">{p.testContent}</p>
            </div>
          ) : null}

          {p.testMessage && !p.testContent ? (
            <p className="mt-2 font-mono text-xs text-destructive">{p.testMessage}</p>
          ) : null}
        </div>
      </div>
      <CardEdge motif="mountain" />
    </section>
  )
}
