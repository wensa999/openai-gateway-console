import { Activity, ArrowUpRight, Box, Cable, Copy, KeyRound, Link2, Radio, Route, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

type Props = { p: ReturnType<typeof useHome> }

function Metric({ icon: Icon, label, value, note, tone }: {
  icon: LucideIcon; label: string; value: string; note: string; tone: string
}) {
  return (
    <div className="surface relative flex flex-col justify-between gap-2.5 p-3.5 sm:p-4">
      <div className="flex items-center justify-between gap-1 text-[13px] font-medium text-muted-foreground">
        {label}<span className={cn("grid size-7 place-items-center rounded-lg", tone)}><Icon className="size-4" /></span>
      </div>
      <p className="truncate text-[clamp(1.45rem,2.1vw,2rem)] font-semibold leading-none tracking-tight" title={value}>{value}</p>
      <p className="truncate text-xs text-muted-foreground" title={note}>{note}</p>
    </div>
  )
}

function CopyField({ label, text, display, icon: Icon }: { label: string; text: string; display?: string; icon: LucideIcon }) {
  return <div className="flex min-w-0 items-center gap-2 text-[13px]">
    <Icon className="size-3.5 shrink-0 text-indigo-200" />
    <span className="shrink-0 text-indigo-100">{label}</span>
    <span className="truncate font-mono text-xs font-medium text-white sm:text-[13px]">{display ?? text}</span>
    <Copy className="ml-auto size-3.5 shrink-0 text-indigo-100" />
  </div>
}

export function Overview({ p }: Props) {
  const { available, cooling, banned, todayRequests } = p.summary
  const mode = ({ health_rr: "健康优先", round_robin: "纯轮询", weighted: "加权轮询", fallback: "顺序切换" } as Record<string, string>)[p.settings.routing_mode || ""] || "顺序切换"
  const fields = [
    ...(p.isLocalDirect ? [{ label: "本地地址", text: p.gatewayLocalBase, icon: Link2 }] : []),
    { label: "网关地址", text: p.gatewayPreviewBase, icon: Link2 },
    { label: "网关密钥", text: p.settings.gateway_key, icon: KeyRound, display: !p.settings.gateway_key ? "未设置" : p.settings.gateway_key.length > 10 ? `••••••••${p.settings.gateway_key.slice(-4)}` : "••••••••" },
  ]
  const state = p.syncError ? "同步异常" : p.loading ? "同步中" : !p.nodes.length ? "待配置" : available ? "运行中" : "暂无可用节点"
  const counts = [
    { icon: Activity, label: "今日请求", value: todayRequests.toLocaleString("zh-CN"), note: "全部调用链", tone: "bg-primary/10 text-primary" },
    { icon: Cable, label: "上游服务", value: String(p.origins.length), note: `${p.keyRows.filter((row) => row.enabled).length} 把密钥已启用`, tone: "bg-sky-500/10 text-sky-600 dark:text-sky-300" },
    { icon: Route, label: "调用链", value: String(p.chains.length), note: mode, tone: "bg-violet-500/10 text-violet-600 dark:text-violet-300" },
    { icon: Box, label: "可用节点", value: `${available} / ${p.nodes.length}`, note: `冷却 ${cooling} · 封禁 ${banned}`, tone: "bg-positive/10 text-positive" },
  ]
  return (
    <section aria-label="网关概览" className="mb-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-[24px] font-semibold tracking-tight sm:text-[26px]">网关概览</h1>
          <span className={cn("flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
            p.syncError || !available ? "bg-warning/10 text-warning" : "bg-positive/10 text-positive")}>
            <span className="size-1.5 rounded-full bg-current" />{state}
          </span>
        </div>
        <nav className="hidden items-center gap-5 text-[13px] font-medium text-muted-foreground sm:flex" aria-label="面板导航">
          {p.lastSync > 0 && <span className="hidden items-center gap-1.5 text-xs lg:flex"><Radio className="size-3.5" />{new Date(p.lastSync).toLocaleTimeString("zh-CN", { hour12: false })} 已同步</span>}
          <a href="#gateway" className="inline-flex items-center gap-1 hover:text-primary">网关设置<ArrowUpRight className="size-3.5" /></a>
          <a href="#test" className="inline-flex items-center gap-1 hover:text-primary">测试台<ArrowUpRight className="size-3.5" /></a>
        </nav>
      </div>
      {p.syncError && <div className="mb-4 flex items-center justify-between gap-3 rounded-lg bg-destructive/10 p-3 text-sm text-destructive" role="alert">
        {p.syncError}<button className="shrink-0 font-semibold" onClick={() => void p.refreshAll()}>重新同步</button>
      </div>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-[minmax(350px,2.4fr)_repeat(4,minmax(0,1fr))] xl:gap-4">
        <div className="endpoint-card relative col-span-2 flex min-w-0 flex-col justify-center overflow-hidden rounded-2xl px-4 py-4 text-white shadow-md sm:col-span-4 sm:px-5 lg:col-span-1">
          <svg aria-hidden="true" viewBox="0 0 180 96" className="pointer-events-none absolute -top-4 right-0 w-40 opacity-40" fill="none">
            <g stroke="#b4c5ff" strokeWidth="1.2"><path d="M6 54h36q8 0 13-6l21-24q5-6 13-6h99M56 82l38-40q5-6 13-6h26q8 0 13 6l41 46M113 56h39l31-31"/></g>
            <g fill="#c1d1ff"><circle cx="42" cy="54" r="3"/><circle cx="89" cy="18" r="3"/><circle cx="133" cy="36" r="3"/><circle cx="113" cy="56" r="3"/></g>
          </svg>
          <h2 className="relative mb-2 text-sm font-semibold tracking-wide">OpenAI 兼容接口</h2>
          {fields.map((field) => <button key={field.label} disabled={!field.text} aria-label={`复制${field.label}`} title={`复制${field.label}`}
            onClick={() => void p.copyText(field.text, field.label)} className="relative -mx-1.5 rounded-lg px-1.5 py-1.5 text-left hover:bg-white/10 disabled:opacity-60">
            <CopyField {...field} />
          </button>)}
        </div>
        {counts.map((item) => <Metric key={item.label} {...item} />)}
      </div>
    </section>
  )
}
