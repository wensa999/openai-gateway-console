import { AddNodeDialog } from "@/components/home/AddNodeDialog"
import { BanPolicyPanel } from "@/components/home/BanPolicyPanel"
import { ChainPanel } from "@/components/home/ChainPanel"
import { GatewaySettingsPanel } from "@/components/home/GatewaySettingsPanel"
import { GatewayCommandBar } from "@/components/home/GatewayCommandBar"
import { LiveStatusPanel } from "@/components/home/LiveStatusPanel"
import { LogDrawer } from "@/components/home/LogDrawer"
import { OriginDrawer } from "@/components/home/OriginDrawer"
import { OriginModelsDrawer } from "@/components/home/OriginModelsDrawer"
import { OriginsPanel } from "@/components/home/OriginsPanel"
import { TestBench } from "@/components/home/TestBench"
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

export function HomePage(p: ReturnType<typeof useHome>) {
  return (
    <div className="relative min-h-screen bg-background">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-gradient-to-br from-background via-card to-background" />

      <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/70">
        <GatewayCommandBar p={p} />
      </header>

      <main className="relative mx-auto w-full max-w-[1600px] px-4 pb-16 pt-6 lg:px-8">
        <section className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
              GATEWAY CONSOLE / BLUEPRINT
            </p>
            <h1 className="mt-1 font-display text-3xl font-bold text-foreground">
              网关工作台<span className="text-primary">.</span>
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              把多个上游与密钥编成一条调用链：失败自动切下一个，连续失败按次数递增封禁并从链路跳过，
              同一条链的多把钥匙轮流分摊。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-sm border border-border bg-card px-2.5 py-1 font-mono text-xs text-muted-foreground">
              上游 <span className="text-foreground">{p.origins.length}</span>
            </span>
            <span className="rounded-sm border border-border bg-card px-2.5 py-1 font-mono text-xs text-muted-foreground">
              链路 <span className="text-foreground">{p.chains.length}</span>
            </span>
            <span className="rounded-sm border border-border bg-card px-2.5 py-1 font-mono text-xs text-muted-foreground">
              节点 <span className="text-primary">{p.nodes.length}</span>
            </span>
          </div>
        </section>

        <section className="grid min-w-0 grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          <div className="min-w-0">
            <OriginsPanel p={p} />
          </div>
          <div className="min-w-0">
            <ChainPanel p={p} />
          </div>
          <div className="min-w-0">
            <LiveStatusPanel p={p} />
          </div>
          <div className="min-w-0">
            <BanPolicyPanel p={p} />
          </div>
          <div className="min-w-0">
            <GatewaySettingsPanel p={p} />
          </div>
          <div className="min-w-0">
            <TestBench p={p} />
          </div>
        </section>
      </main>

      <footer className="relative border-t border-border py-6">
        <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-2 px-4 font-mono text-xs text-muted-foreground lg:px-8">
          <span>OPENAI-COMPATIBLE GATEWAY · 单页管理台</span>
          <span>请求只经本地中转，上游密钥不会下发到浏览器</span>
        </div>
      </footer>

      {p.notice ? (
        <div
          className={cn(
            "fixed bottom-6 right-6 z-50 max-w-sm rounded-sm border bg-card px-3 py-2 text-sm shadow-lg",
            p.notice.kind === "ok"
              ? "border-primary/40 text-foreground"
              : "border-destructive/50 text-destructive",
          )}
        >
          {p.notice.text}
        </div>
      ) : null}

      <OriginDrawer key={p.editingOriginId || "create"} p={p} />
      <OriginModelsDrawer p={p} />
      <AddNodeDialog p={p} />
      <LogDrawer p={p} />
    </div>
  )
}
