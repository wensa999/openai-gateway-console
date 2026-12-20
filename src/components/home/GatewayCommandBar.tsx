import { useRef, useState } from "react"
import { Copy, Download, Laptop, Lock, Plug, Radio, RefreshCw, ScrollText, Upload } from "lucide-react"

import { ConnectDrawer } from "@/components/home/ConnectDrawer"
import { Button } from "@/components/ui/button"
import { clearAdminToken, getAdminToken } from "@/lib/adminAuth"
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

type GatewayCommandBarProps = { p: ReturnType<typeof useHome> }

function maskSecret(value: string) {
  if (!value) return "未设置"
  if (value.length <= 8) return `${value.slice(0, 2)}…${value.slice(-2)}`
  return `${value.slice(0, 4)}…${value.slice(-4)}`
}

export function GatewayCommandBar({ p }: GatewayCommandBarProps) {
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [connectOpen, setConnectOpen] = useState(false)
  const healthy = p.summary.available > 0

  return (
    <div className="mx-auto w-full max-w-[1600px] px-4 py-3 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-sm bg-primary font-mono text-sm font-bold text-primary-foreground">
            GW
          </div>
          <div className="min-w-0">
            <h1 className="truncate font-display text-base font-semibold text-foreground">
              OpenAI 兼容网关
            </h1>
            <p className="flex items-center gap-1.5 font-mono text-xs uppercase tracking-widest text-muted-foreground">
              <span
                className={cn(
                  "inline-block h-1.5 w-1.5 rounded-full",
                  healthy ? "bg-primary" : "bg-destructive",
                )}
              />
              {healthy ? "RUNNING" : "DEGRADED"}
              <span className="text-muted-foreground/70">·</span>
              {p.summary.available} 节点可用
            </p>
          </div>
        </div>

        <div className="ml-auto flex items-center gap-2">
          {getAdminToken() ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                clearAdminToken()
                window.location.reload()
              }}
            >
              <Lock className="mr-1.5 h-3.5 w-3.5" />
              锁定
            </Button>
          ) : null}
          <Button type="button" variant="outline" size="sm" onClick={() => setConnectOpen(true)}>
            <Plug className="mr-1.5 h-3.5 w-3.5" />
            接入示例
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void p.refreshAll()}>
            <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", p.loading && "animate-spin")} />
            刷新
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void p.exportConfig()}>
            <Download className="mr-1.5 h-3.5 w-3.5" />
            导出
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
            <Upload className="mr-1.5 h-3.5 w-3.5" />
            导入
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => p.setLogOpen(true)}>
            <ScrollText className="mr-1.5 h-3.5 w-3.5" />
            日志
            <span
              className="ml-1.5 rounded-sm bg-primary/10 px-1.5 font-mono text-xs text-primary"
              title="今日请求数；点开查看最近 50 条"
            >
              今日 {p.summary.todayRequests}
            </span>
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={async (event) => {
              const file = event.target.files?.[0]
              if (!file) return
              const text = await file.text()
              await p.importConfig(text)
              event.target.value = ""
            }}
          />
        </div>
      </div>

      <div className={cn("mt-2 grid gap-1.5", p.isLocalDirect && "md:grid-cols-2")}>
        {p.isLocalDirect ? (
          <div className="flex min-w-0 items-center gap-2 rounded-sm border border-dashed border-primary/40 bg-primary/5 px-2.5 py-1.5">
            <Laptop className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="shrink-0 font-mono text-xs uppercase tracking-widest text-muted-foreground">
              本地直连
            </span>
            <span className="truncate font-mono text-xs text-foreground">{p.gatewayLocalBase}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="ml-auto h-6 w-6 shrink-0 text-muted-foreground hover:text-primary"
              onClick={() => void p.copyText(p.gatewayLocalBase, "本地地址")}
              aria-label="复制本地地址"
            >
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : null}

        <div className="flex min-w-0 items-center gap-2 rounded-sm border border-border bg-card px-2.5 py-1.5">
          <Radio className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="shrink-0 font-mono text-xs uppercase tracking-widest text-muted-foreground">
            {p.isLocalDirect ? "当前地址" : "网关地址"}
          </span>
          <span className="truncate font-mono text-xs text-foreground">{p.gatewayPreviewBase}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="ml-auto h-6 w-6 shrink-0 text-muted-foreground hover:text-primary"
            onClick={() => void p.copyText(p.gatewayPreviewBase, p.isLocalDirect ? "当前地址" : "网关地址")}
            aria-label="复制网关地址"
          >
            <Copy className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <p className="font-mono text-xs text-muted-foreground">
          {p.isLocalDirect
            ? "本地 agent 用 127.0.0.1 这条；对外部署走当前地址"
            : "把网关地址和密钥填进 agent 的 OpenAI 配置即可"}
        </p>
        <div className="ml-auto flex shrink-0 items-center gap-2 rounded-sm border border-border bg-card px-2.5 py-1">
          <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">KEY</span>
          <span className="font-mono text-xs text-foreground">{maskSecret(p.settings.gateway_key)}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-muted-foreground hover:text-primary"
            disabled={!p.settings.gateway_key}
            onClick={() => void p.copyText(p.settings.gateway_key, "网关密钥")}
            aria-label="复制网关密钥"
          >
            <Copy className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <ConnectDrawer
        open={connectOpen}
        onOpenChange={setConnectOpen}
        baseUrl={p.isLocalDirect ? p.gatewayLocalBase : p.gatewayPreviewBase}
        apiKey={p.settings.gateway_key}
        modelAlias={p.activeChain?.alias || "auto"}
        onCopy={(text, label) => void p.copyText(text, label)}
      />
    </div>
  )
}
