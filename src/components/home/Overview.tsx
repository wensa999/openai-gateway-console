import { Activity, Box, Cable, Copy, KeyRound, Link2, Route, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

import type { ConsoleTab } from "@/lib/consoleTabs"

type Props = { p: ReturnType<typeof useHome>; onNavigate: (tab: ConsoleTab) => void }

function Metric({ icon: Icon, label, value, note, tone, action, onClick }: {
  icon: LucideIcon; label: string; value: string; note: string; tone: string
  action: string; onClick: () => void
}) {
  return (
    <button type="button" onClick={onClick} title={action} aria-label={`${label} ${value}，${note}，${action}`}
      className="surface metric-card flex flex-col justify-between gap-2.5 text-left transition-colors hover:border-primary/50">
      <span className="flex w-full items-center justify-between gap-1 text-[13px] font-medium text-muted-foreground">
        {label}<span className={cn("grid size-7 place-items-center rounded-[5px] border border-border/70", tone)}><Icon className="size-4" /></span>
      </span>
      <span className="max-w-full truncate font-display text-[clamp(1.45rem,2.1vw,2rem)] font-semibold leading-none tracking-tight" title={value}>{value}</span>
      <span className="max-w-full truncate text-xs text-muted-foreground" title={note}>{note}</span>
    </button>
  )
}

function CopyField({ label, text, display, icon: Icon }: { label: string; text: string; display?: string; icon: LucideIcon }) {
  return <span className="flex min-w-0 items-center gap-2 text-[13px]">
    <Icon className="size-3.5 shrink-0 text-[#d8c08c]" />
    <span className="shrink-0 text-[#e8d7b2]">{label}</span>
    <span className="min-w-0 break-all font-mono text-xs font-medium text-[#fff7e6] sm:text-[13px]">{display ?? text}</span>
    {text && <Copy className="ml-auto size-3.5 shrink-0 text-[#d8c08c]" />}
  </span>
}

export function Overview({ p, onNavigate }: Props) {
  const { available, cooling, banned, todayRequests } = p.summary
  const mode = p.legacy ? "顺序切换" : ({ health_rr: "健康优先", round_robin: "纯轮询", weighted: "加权轮询", fallback: "顺序切换" } as Record<string, string>)[p.settings.routing_mode || ""] || "顺序切换"
  const fields = [
    ...(p.isLocalDirect ? [{ label: "本地地址", text: p.gatewayLocalBase, icon: Link2 }] : []),
    { label: "网关地址", text: p.gatewayPreviewBase, icon: Link2 },
    { label: "网关密钥", text: p.settings.gateway_key, icon: KeyRound, display: !p.settings.gateway_key ? "未设置" : p.settings.gateway_key.length > 10 ? `••••••••${p.settings.gateway_key.slice(-4)}` : "••••••••" },
  ]
  const enabledOrigins = new Set(p.origins.filter((row) => row.enabled).map((row) => row.id))
  const counts = [
    { icon: Activity, label: "今日请求", value: todayRequests.toLocaleString("zh-CN"), note: "全部调用链", tone: "bg-primary/10 text-primary",
      action: "查看请求日志", onClick: () => p.setLogOpen(true) },
    { icon: Cable, label: "上游服务", value: String(p.origins.length), note: `${p.keyRows.filter((row) => row.enabled && enabledOrigins.has(row.originId)).length} 把可用密钥`, tone: "bg-gold/10 text-gold",
      action: "管理上游服务", onClick: () => onNavigate("upstreams") },
    { icon: Route, label: "调用链", value: String(p.chains.length), note: mode, tone: "bg-destructive/10 text-destructive",
      action: "编辑调用链路", onClick: () => onNavigate("routing") },
    { icon: Box, label: "可用节点", value: `${available} / ${p.nodes.length}`, note: `冷却 ${cooling} · 封禁 ${banned}`, tone: "bg-positive/10 text-positive",
      action: "查看实时状态", onClick: () => onNavigate("activity") },
  ] as const
  return (
    <section aria-label="网关概览" className="mb-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="endpoint-card relative col-span-2 flex min-w-0 flex-col justify-center overflow-hidden rounded-[10px] px-4 py-4 text-white shadow-md lg:col-span-4 min-h-[174px] sm:min-h-[210px] sm:px-6">
          <div className="relative">
            <p className="mb-1.5 text-[11px] font-medium tracking-[0.16em] text-[#d8c08c]">API 端点</p>
            <h2 className="font-display text-lg font-semibold tracking-[0.06em]">OpenAI 兼容接口</h2>
            <button type="button" aria-label="复制模型别名" title="复制模型别名" onClick={() => void p.copyText(p.activeAlias, "模型别名")}
              className="mb-1 inline-flex max-w-full items-center gap-1.5 py-1.5 text-xs text-[#e8d7b2] hover:text-white">
              <span className="shrink-0">模型别名 ·</span><span className="min-w-0 break-all text-left font-mono">{p.activeAlias}</span><Copy className="size-3 shrink-0" />
            </button>
            {fields.map((field) => <button key={field.label} disabled={!field.text} aria-label={`复制${field.label}`} title={`复制${field.label}`}
              onClick={() => void p.copyText(field.text, field.label)} className="relative -mx-1.5 block w-[calc(100%+0.75rem)] min-w-0 rounded-[5px] px-1.5 py-1.5 text-left transition-colors hover:bg-white/10 disabled:opacity-60">
              <CopyField {...field} />
            </button>)}
          </div>
        </div>
        {counts.map((item) => <Metric key={item.label} {...item} />)}
      </div>
    </section>
  )
}
