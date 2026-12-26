import { lazy, Suspense } from "react"
import { CheckCircle2, CircleAlert, Loader2 } from "lucide-react"
import { BanPolicyPanel } from "@/components/home/BanPolicyPanel"
import { ChainPanel } from "@/components/home/ChainPanel"
import { GatewayCommandBar } from "@/components/home/GatewayCommandBar"
import { GatewaySettingsPanel } from "@/components/home/GatewaySettingsPanel"
import { LiveStatusPanel } from "@/components/home/LiveStatusPanel"
import { OriginsPanel } from "@/components/home/OriginsPanel"
import { Overview } from "@/components/home/Overview"
import { TestBench } from "@/components/home/TestBench"
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

const InkGarden = lazy(() => import("@/components/home/InkGarden").then((m) => ({ default: m.InkGarden })))
const LogDrawer = lazy(() => import("@/components/home/LogDrawer").then((m) => ({ default: m.LogDrawer })))
const OriginDrawer = lazy(() => import("@/components/home/OriginDrawer").then((m) => ({ default: m.OriginDrawer })))
const OriginModelsDrawer = lazy(() => import("@/components/home/OriginModelsDrawer").then((m) => ({ default: m.OriginModelsDrawer })))
const AddNodeDialog = lazy(() => import("@/components/home/AddNodeDialog").then((m) => ({ default: m.AddNodeDialog })))

function InkScene() {
  return (
    <div aria-hidden="true" className="ink-scene fixed inset-x-0 bottom-0 z-0 h-[46vh] max-h-[430px] min-h-[260px] overflow-hidden">
      <svg viewBox="0 0 1440 360" preserveAspectRatio="xMidYMax slice" className="h-full w-full">
        <circle className="ink-sun" cx="1110" cy="86" r="74" />
        <path className="ink-ridge-far" d="M0 310Q60 270 104 225L130 205Q179 233 232 252Q306 199 358 135L382 118Q446 169 477 221L510 240Q581 218 620 191L646 181Q710 216 757 254L790 268Q857 209 914 164L940 145Q999 187 1044 220L1072 235Q1124 199 1163 184L1190 169Q1260 205 1302 239L1336 252Q1384 223 1440 198V360H0Z" />
        <path className="ink-ridge-mid" d="M0 340Q96 304 157 266L184 252Q255 272 314 300Q396 262 455 222L480 210Q557 257 646 292Q731 262 791 239L820 230Q901 269 972 302Q1052 263 1118 230L1148 220Q1225 253 1296 292Q1372 267 1440 244V360H0Z" />
        <path className="ink-ridge-near" d="M0 360Q135 330 232 318Q316 331 392 344Q494 307 584 292Q680 312 758 340Q869 313 942 300Q1039 320 1112 344Q1230 316 1312 306Q1385 320 1440 330V360Z" />
        <g className="ink-clouds" fill="none" strokeWidth=".9" opacity=".28">
          <path d="M790 95q27-18 54 0 27 18 54 0M838 78q23-16 46 0 23 16 46 0" />
          <path d="M188 178q24-16 48 0 24 16 48 0M968 206q28-18 56 0 28 18 56 0" />
        </g>
      </svg>
    </div>
  )
}

export function HomePage(p: ReturnType<typeof useHome>) {
  return (
    <div className="relative min-h-screen" id="top">
      <InkScene />
      <GatewayCommandBar p={p} />
      <main className="shell relative z-10 pb-10 pt-5 sm:pt-6">
        <Overview p={p} />
        <Suspense fallback={<div className="surface mb-5 px-4 py-3 text-xs text-muted-foreground" role="status">正在铺开山水小卷…</div>}>
          <InkGarden />
        </Suspense>
        <div className="workspace grid min-w-0 grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-[1.1fr_1.1fr_0.95fr]">
          <OriginsPanel p={p} />
          <ChainPanel p={p} />
          <div className="min-w-0 md:col-span-2 xl:col-span-1"><LiveStatusPanel p={p} /></div>
        </div>
        <div className="mt-5 grid min-w-0 grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-[1.1fr_1.1fr_0.95fr]">
          <GatewaySettingsPanel p={p} />
          <BanPolicyPanel p={p} />
          <div className="min-w-0 md:col-span-2 xl:col-span-1"><TestBench p={p} /></div>
        </div>
      </main>
      <footer className="shell relative z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border/80 py-5 text-xs text-muted-foreground">
        <span className="flex items-center gap-2">
          <span className="size-1.5 rounded-full bg-destructive/70" aria-hidden="true" />
          <span className="font-display tracking-[0.12em] text-foreground/85">墨驿 · Relay</span>
          <span>OpenAI 兼容网关</span>
        </span>
        <span className="hidden font-display tracking-[0.16em] text-muted-foreground/75 sm:block">山水有程 · 万象归流</span>
        <a href="#top" className="hover:text-primary">返回顶部 ↑</a>
      </footer>
      {p.notice && (
        <div role={p.notice.kind === "ok" ? "status" : "alert"} className={cn(
          "pointer-events-none fixed bottom-6 left-1/2 z-[100] flex w-max max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-[8px] border border-border bg-card px-4 py-3 text-sm font-medium shadow-lg",
          p.notice.kind === "error" && "text-destructive",
        )}>
          {p.notice.kind === "ok" ? <CheckCircle2 className="size-4 shrink-0 text-positive" /> : <CircleAlert className="size-4 shrink-0" />}
          {p.notice.text}
        </div>
      )}
      <Suspense fallback={<div role="status" className="fixed inset-0 z-50 grid place-items-center bg-background/50"><Loader2 className="animate-spin text-primary" /></div>}>
        {p.originDrawerOpen && <OriginDrawer key={p.editingOriginId || "create"} p={p} />}
        {p.modelDrawerOriginId && <OriginModelsDrawer key={p.modelDrawerOriginId} p={p} />}
        {p.nodeDialogOpen && <AddNodeDialog p={p} />}
        {p.logOpen && <LogDrawer p={p} />}
      </Suspense>
    </div>
  )
}
