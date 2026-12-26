import { Activity, ArrowUpRight, Box, Cable, Copy, KeyRound, Link2, Radio, Route, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

type Props = { p: ReturnType<typeof useHome> }

function Metric({ icon: Icon, label, value, note, tone }: {
  icon: LucideIcon; label: string; value: string; note: string; tone: string
}) {
  return (
    <div className="surface metric-card relative flex flex-col justify-between gap-2.5 p-3.5 sm:p-4">
      <div className="flex items-center justify-between gap-1 text-[13px] font-medium text-muted-foreground">
        {label}<span className={cn("grid size-7 place-items-center rounded-[5px] border border-border/70", tone)}><Icon className="size-4" /></span>
      </div>
      <p className="truncate font-display text-[clamp(1.45rem,2.1vw,2rem)] font-semibold leading-none tracking-tight" title={value}>{value}</p>
      <p className="truncate text-xs text-muted-foreground" title={note}>{note}</p>
    </div>
  )
}

function CopyField({ label, text, display, icon: Icon }: { label: string; text: string; display?: string; icon: LucideIcon }) {
  return <div className="flex min-w-0 items-center gap-2 text-[13px]">
    <Icon className="size-3.5 shrink-0 text-[#d8c08c]" />
    <span className="shrink-0 text-[#e8d7b2]">{label}</span>
    <span className="truncate font-mono text-xs font-medium text-[#fff7e6] sm:text-[13px]">{display ?? text}</span>
    <Copy className="ml-auto size-3.5 shrink-0 text-[#d8c08c]" />
  </div>
}

function InkLandscape() {
  return (
    <svg aria-hidden="true" viewBox="0 0 420 210" preserveAspectRatio="none" className="pointer-events-none absolute inset-y-0 right-0 h-full w-[72%] opacity-[.92] sm:w-[56%]">
      <path d="M210 210 274 96 300 122 335 64 386 136 420 112 420 210Z" fill="#76a393" opacity=".16" />
      <path d="M246 210 310 112 334 138 365 92 420 164 420 210Z" fill="#a9c5b2" opacity=".13" />
      <path d="M292 210 348 144 376 168 402 134 420 146 420 210Z" fill="#e1d4ae" opacity=".09" />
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
    { icon: Cable, label: "上游服务", value: String(p.origins.length), note: `${p.keyRows.filter((row) => row.enabled).length} 把密钥已启用`, tone: "bg-gold/10 text-gold" },
    { icon: Route, label: "调用链", value: String(p.chains.length), note: mode, tone: "bg-destructive/10 text-destructive" },
    { icon: Box, label: "可用节点", value: `${available} / ${p.nodes.length}`, note: `冷却 ${cooling} · 封禁 ${banned}`, tone: "bg-positive/10 text-positive" },
  ]
  return (
    <section aria-label="网关概览" className="mb-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="seal-rule hidden h-7 sm:block" aria-hidden="true" />
          <h1 className="font-display text-[24px] font-semibold tracking-[0.08em] sm:text-[27px]">网关概览</h1>
          <span className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
            p.syncError || !available ? "border-warning/30 bg-warning/10 text-warning" : "border-primary/25 bg-primary/10 text-primary")}>
            <span className="size-1.5 rounded-full bg-current" />{state}
          </span>
        </div>
        <nav className="hidden items-center gap-5 text-[13px] font-medium text-muted-foreground sm:flex" aria-label="面板导航">
          {p.lastSync > 0 && <span className="hidden items-center gap-1.5 text-xs lg:flex"><Radio className="size-3.5" />{new Date(p.lastSync).toLocaleTimeString("zh-CN", { hour12: false })} 已同步</span>}
          <a href="#gateway" className="inline-flex items-center gap-1 hover:text-primary">网关设置<ArrowUpRight className="size-3.5" /></a>
          <a href="#test" className="inline-flex items-center gap-1 hover:text-primary">测试台<ArrowUpRight className="size-3.5" /></a>
        </nav>
      </div>
      {p.syncError && <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-destructive/25 bg-destructive/10 p-3 text-sm text-destructive" role="alert">
        {p.syncError}<button className="shrink-0 font-semibold" onClick={() => void p.refreshAll()}>重新同步</button>
      </div>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-[minmax(350px,2.4fr)_repeat(4,minmax(0,1fr))] xl:gap-4">
        <div className="endpoint-card relative col-span-2 flex min-w-0 flex-col justify-center overflow-hidden rounded-[10px] px-4 py-4 text-white shadow-md sm:col-span-4 sm:px-5 lg:col-span-1">
          <InkLandscape />
          <span aria-hidden="true" className="pointer-events-none absolute right-[18%] top-[15%] size-10 rounded-full bg-[#b84832]/65 shadow-[0_0_0_1px_rgba(216,192,140,.18)] sm:size-11" />
          <div className="relative">
            <div className="mb-2 flex items-center gap-2">
              <span className="font-display text-xs tracking-[0.28em] text-[#d8c08c]">墨驿 · API 端点</span>
              <span className="h-px w-8 bg-[#d8c08c]/40" />
            </div>
            <h2 className="font-display text-lg font-semibold tracking-[0.06em]">OpenAI 兼容接口</h2>
            <p className="mb-2.5 mt-0.5 text-xs tracking-[0.18em] text-[#e0cc9d]">山水相连 · 万流归宗</p>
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
