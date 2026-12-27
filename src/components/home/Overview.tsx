import { Activity, Box, Cable, Copy, KeyRound, Link2, Route, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

import { CardEdge, type EdgeMotif } from "./CardEdge"
import type { ConsoleTab } from "@/lib/consoleTabs"

type Props = { p: ReturnType<typeof useHome>; onNavigate: (tab: ConsoleTab) => void }

function Metric({ icon: Icon, label, value, note, tone, motif, action, onClick }: {
  icon: LucideIcon; label: string; value: string; note: string; tone: string; motif: EdgeMotif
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
      <CardEdge motif={motif} />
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

function InkLandscape() {
  return (
    <svg aria-hidden="true" viewBox="0 0 420 210" preserveAspectRatio="none" className="pointer-events-none absolute inset-y-0 right-0 h-full w-[72%] opacity-[.92] sm:w-[56%]">
      <path d="M112 210q32-36 46-35t29-24l24-11 22-37 11 5 9-15 21 23 14-2 28 19 27-38 11-3 14-31 11 18 10-3 15 30 16 10v94Z" fill="#76a393" opacity=".16" />
      <path d="M181 210q24-43 45-43l21-24 16-4 23-28 17 22 18 7 11 22 19-14 27 7 22-41 20-14v110Z" fill="#a9c5b2" opacity=".14" />
      <path d="M239 210q43-18 64-17t37-22l13-12 9 6 20-10 17 9 21-18v64Z" fill="#e1d4ae" opacity=".1" />
      <g fill="none" stroke="#e8d7b2" opacity=".38" strokeWidth="1.1" strokeLinecap="round">
        <path d="M354 110l13-41 3 21 7 9m-128 42 35-23-13 18m26-8 14 12 6 14M233 120l17-18-6 14" />
        <path d="M331 48q6 0 8 6 3-6 9-8m-30-11q4 0 6 5 2-5 6-6M158 187h82m-35 9h60m-42-16h63" />
      </g>
      <g fill="none" stroke="#dbc493" strokeWidth=".9" opacity=".34">
        <path d="M292 128q12 7 23 1M321 93q10 6 19 1M356 112q12 8 24 2M373 170q12 7 23 1" />
        <path d="M244 58q17-11 34 0 16 10 32 0M286 43q14-9 28 0 13 8 26 0" />
      </g>
      <g fill="#d9c18c" opacity=".16">
        <circle cx="268" cy="158" r="1.6" /><circle cx="318" cy="186" r="1.3" /><circle cx="388" cy="88" r="1.5" />
      </g>
    </svg>
  )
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
      motif: "mountain", action: "查看请求日志", onClick: () => p.setLogOpen(true) },
    { icon: Cable, label: "上游服务", value: String(p.origins.length), note: `${p.keyRows.filter((row) => row.enabled && enabledOrigins.has(row.originId)).length} 把可用密钥`, tone: "bg-gold/10 text-gold",
      motif: "bamboo", action: "管理上游服务", onClick: () => onNavigate("upstreams") },
    { icon: Route, label: "调用链", value: String(p.chains.length), note: mode, tone: "bg-destructive/10 text-destructive",
      motif: "cloud", action: "编辑调用链路", onClick: () => onNavigate("routing") },
    { icon: Box, label: "可用节点", value: `${available} / ${p.nodes.length}`, note: `冷却 ${cooling} · 封禁 ${banned}`, tone: "bg-positive/10 text-positive",
      motif: "lotus", action: "查看实时状态", onClick: () => onNavigate("activity") },
  ] as const
  return (
    <section aria-label="网关概览" className="mb-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="endpoint-card relative col-span-2 flex min-w-0 flex-col justify-center overflow-hidden rounded-[10px] px-4 py-4 text-white shadow-md lg:col-span-4 min-h-[174px] sm:min-h-[210px] sm:px-6">
          <InkLandscape />
          <span aria-hidden="true" className="pointer-events-none absolute right-[18%] top-[15%] size-10 rounded-full bg-[#b84832]/65 shadow-[0_0_0_1px_rgba(216,192,140,.18)] sm:size-11" />
          <div className="relative">
            <div className="mb-2 flex items-center gap-2">
              <span className="font-display text-xs tracking-[0.28em] text-[#d8c08c]">墨驿 · API 端点</span>
              <span className="h-px w-8 bg-[#d8c08c]/40" />
            </div>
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
