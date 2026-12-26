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

const LogDrawer = lazy(() => import("@/components/home/LogDrawer").then((m) => ({ default: m.LogDrawer })))
const OriginDrawer = lazy(() => import("@/components/home/OriginDrawer").then((m) => ({ default: m.OriginDrawer })))
const OriginModelsDrawer = lazy(() => import("@/components/home/OriginModelsDrawer").then((m) => ({ default: m.OriginModelsDrawer })))
const AddNodeDialog = lazy(() => import("@/components/home/AddNodeDialog").then((m) => ({ default: m.AddNodeDialog })))

export function HomePage(p: ReturnType<typeof useHome>) {
  return (
    <div className="min-h-screen" id="top">
      <GatewayCommandBar p={p} />
      <main className="shell pb-10 pt-5 sm:pt-6">
        <Overview p={p} />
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
      <footer className="shell flex flex-wrap items-center justify-between gap-2 border-t border-border py-5 text-xs text-muted-foreground">
        <span>Relay · OpenAI 兼容网关</span>
        <a href="#top" className="hover:text-primary">返回顶部 ↑</a>
      </footer>
      {p.notice && (
        <div role={p.notice.kind === "ok" ? "status" : "alert"} className={cn(
          "pointer-events-none fixed bottom-6 left-1/2 z-[100] flex w-max max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm font-medium shadow-lg",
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
