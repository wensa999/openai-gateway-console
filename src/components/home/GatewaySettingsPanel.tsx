import { useState } from "react"
import { Copy, KeyRound, ShieldAlert, Sparkles, Trash2 } from "lucide-react"

import { PanelCard } from "@/components/home/PanelCard"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

type GatewaySettingsPanelProps = { p: ReturnType<typeof useHome> }

function maskKey(value: string) {
  if (!value) return "未设置"
  if (value.length <= 5) return "••••"
  if (value.length <= 10) return `${value.slice(0, 3)}…${value.slice(-2)}`
  return `${value.slice(0, 6)}…${value.slice(-4)}`
}

export function GatewaySettingsPanel({ p }: GatewaySettingsPanelProps) {
  const [open, setOpen] = useState(true)
  const [keyDraft, setKeyDraft] = useState("")
  const hasKey = Boolean(p.settings.gateway_key)

  return (
    <PanelCard
      eyebrow="GATEWAY"
      title="网关设置"
      aside={
        <button
          type="button"
          aria-expanded={open}
          onClick={() => { setKeyDraft(""); setOpen((prev) => !prev) }}
          className="rounded-sm border border-border px-2 py-1 font-mono text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary"
        >
          {open ? "收起" : "展开"}
        </button>
      }
    >
      {open ? (
        <div className="space-y-3">
          <div className="space-y-2 rounded-sm border border-border bg-background p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-mono text-xs uppercase tracking-widest text-muted-foreground">
                <KeyRound className="h-3.5 w-3.5 text-primary" />
                访问密钥
              </span>
              <span className="truncate font-mono text-xs text-foreground">
                {maskKey(p.settings.gateway_key)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                className="h-7 px-2 font-mono text-xs"
                onClick={() => { if (!hasKey || window.confirm("替换后，正在使用旧网关密钥的客户端需要更新。继续吗？")) { setKeyDraft(""); void p.generateGatewayKey() } }}
              >
                <Sparkles className="mr-1 h-3 w-3" />
                随机生成
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 font-mono text-xs"
                disabled={!hasKey}
                onClick={() => void p.copyText(p.settings.gateway_key, "网关密钥")}
              >
                <Copy className="mr-1 h-3 w-3" />
                复制
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 font-mono text-xs text-destructive hover:text-destructive"
                disabled={!hasKey}
                onClick={() => { if (window.confirm("清空后，任何人都可调用网关。确认清空？")) { setKeyDraft(""); void p.clearGatewayKey() } }}
              >
                <Trash2 className="mr-1 h-3 w-3" />
                清空
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <Input
                type="password"
                aria-label="新网关访问密钥"
                autoComplete="off"
                value={keyDraft}
                onChange={(event) => setKeyDraft(event.target.value)}
                placeholder="手填密钥后保存，例如 sk-gw-…"
                className="h-8 font-mono text-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 shrink-0"
                disabled={!keyDraft.trim() || keyDraft.trim() === p.settings.gateway_key}
                onClick={async () => {
                  if (hasKey && !window.confirm("替换后，正在使用旧网关密钥的客户端需要更新。继续吗？")) return
                  if (await p.saveSettings({ gateway_key: keyDraft.trim() })) {
                    setKeyDraft("")
                    p.flash("ok", "网关密钥已保存")
                  }
                }}
              >
                保存
              </Button>
            </div>

            {hasKey ? (
              <p className="font-mono text-xs text-muted-foreground">
                客户端需带 Authorization: Bearer &lt;密钥&gt;，错误会返回 401。
              </p>
            ) : (
              <p className="flex items-start gap-1.5 rounded-sm border border-destructive/50 bg-destructive/10 px-2 py-1.5 text-xs leading-relaxed text-destructive">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                当前未设置访问密钥：任何拿到地址的人都能直接调用网关接口，请勿在公开环境这样使用。
              </p>
            )}
          </div>

          <div className="flex items-start justify-between gap-3 rounded-sm border border-border bg-background px-2.5 py-2">
            <div className="min-w-0">
              <p className="text-xs text-foreground">允许流式响应（总开关）</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                关掉后所有调用方都拿不到事件流；开着只代表「允许」，这一次要不要流式由调用方（或测试台的流式开关）决定。
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={p.settings.stream_enabled}
              aria-label="允许流式响应"
              onClick={() => void p.saveSettings({ stream_enabled: !p.settings.stream_enabled })}
              className={cn(
                "relative mt-0.5 h-5 w-9 shrink-0 rounded-full border border-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                p.settings.stream_enabled ? "bg-primary" : "bg-background",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 h-3.5 w-3.5 rounded-full transition-all",
                  p.settings.stream_enabled
                    ? "left-[18px] bg-primary-foreground"
                    : "left-0.5 bg-muted-foreground",
                )}
              />
            </button>
          </div>

          <div className="rounded-sm border border-dashed border-border bg-card px-2.5 py-2">
            <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
              对外模型名策略
            </p>
            <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-muted-foreground">
              <li>
                <span className="font-mono text-primary">auto</span> 或不填 → 使用默认链；没有启用的 auto 链时选第一条启用的链。
              </li>
              <li>
                <span className="font-mono text-foreground">链别名</span> → 选中对应链路，按路由策略分配请求。
              </li>
              <li>
                <span className="font-mono text-foreground">节点模型名</span> → 优先尝试对应链路中可用的目标节点。
              </li>
            </ul>
          </div>
        </div>
      ) : (
        <p className="font-mono text-xs text-muted-foreground">
          {hasKey ? "已设置访问密钥" : "未设置访问密钥"} · 流式
          {p.settings.stream_enabled ? "开启" : "关闭"}
        </p>
      )}
    </PanelCard>
  )
}
