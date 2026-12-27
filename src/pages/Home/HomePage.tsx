import { lazy, Suspense, useEffect, useState, type ComponentType } from "react"
import { CheckCircle2, CircleAlert, Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { GatewayCommandBar } from "@/components/home/GatewayCommandBar"
import { ConsoleSidebar } from "@/components/home/ConsoleSidebar"
import { consoleTabs, readConsoleTab, type ConsoleTab } from "@/lib/consoleTabs"
import { Overview } from "@/components/home/Overview"
import type { useHome } from "./useHome"

// 分区模块到达即显示，不让 Suspense 的回退显示间隔拖慢首次切换。
// 仅复用组件，不缓存页面数据。快速切换时，晚到的模块不会替换当前分区。
function deferredPanel<P extends object>(load: () => Promise<ComponentType<P>>) {
  let cached: ComponentType<P> | undefined
  return function DeferredPanel(props: P) {
    const [Panel, setPanel] = useState(() => cached)
    const [failed, setFailed] = useState(false)
    useEffect(() => {
      if (Panel) return
      let active = true
      load().then((component) => {
        cached = component
        if (active) setPanel(() => component)
      }, () => { if (active) setFailed(true) })
      return () => { active = false }
    }, [Panel])
    if (failed) return <div role="alert" className="surface p-6 text-sm">分区加载失败，请检查网络后
      <button type="button" className="ml-1 text-primary underline" onClick={() => window.location.reload()}>重新加载页面</button>
    </div>
    return Panel ? <Panel {...props} /> : <SectionLoading />
  }
}

const OriginsPanel = deferredPanel(() => import("@/components/home/OriginsPanel").then((m) => m.OriginsPanel))
const ChainPanel = deferredPanel(() => import("@/components/home/ChainPanel").then((m) => m.ChainPanel))
const LiveStatusPanel = deferredPanel(() => import("@/components/home/LiveStatusPanel").then((m) => m.LiveStatusPanel))
const TestBench = deferredPanel(() => import("@/components/home/TestBench").then((m) => m.TestBench))
const SettingsPanel = deferredPanel(async () => {
  const [{ GatewaySettingsPanel }, { BanPolicyPanel }] = await Promise.all([
    import("@/components/home/GatewaySettingsPanel"), import("@/components/home/BanPolicyPanel"),
  ])
  return function Settings({ p }: { p: ReturnType<typeof useHome> }) {
    return <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(300px,1fr)]">
      <GatewaySettingsPanel p={p} /><BanPolicyPanel p={p} />
    </div>
  }
})
const OriginDrawer = lazy(() => import("@/components/home/OriginDrawer").then((m) => ({ default: m.OriginDrawer })))
const OriginModelsDrawer = lazy(() => import("@/components/home/OriginModelsDrawer").then((m) => ({ default: m.OriginModelsDrawer })))
const AddNodeDialog = lazy(() => import("@/components/home/AddNodeDialog").then((m) => ({ default: m.AddNodeDialog })))
const LogDrawer = lazy(() => import("@/components/home/LogDrawer").then((m) => ({ default: m.LogDrawer })))

function SectionLoading() {
  return <div role="status" className="surface flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />正在载入分区…</div>
}

export function HomePage(p: ReturnType<typeof useHome>) {
  const [activeTab, setActiveTab] = useState<ConsoleTab>(readConsoleTab)
  // 只让可见分区参与轮询重绘；工作草稿仅在本页内存中保留，离开设置即销毁密钥输入。
  const [search, setSearch] = useState("")
  const [keyExpanded, setKeyExpanded] = useState<Record<string, boolean>>({})
  const [prompt, setPrompt] = useState("")
  const changeTab = (tab: ConsoleTab) => {
    setActiveTab(tab)
    if (location.hash !== `#${tab}`) location.hash = tab
  }
  useEffect(() => {
    const sync = () => setActiveTab(readConsoleTab())
    window.addEventListener("hashchange", sync)
    return () => window.removeEventListener("hashchange", sync)
  }, [])
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" })
  }, [activeTab])
  const selected = consoleTabs.find((tab) => tab.id === activeTab)!
  const status = p.syncError ? "同步异常" : p.loading ? "同步中" : !p.nodes.length ? "待配置" : p.summary.available ? "运行中" : "暂无可用节点"
  return (
    <div className="app-shell">
      <a href="#console-main" className="skip-link" onClick={(event) => { event.preventDefault(); document.getElementById("console-main")?.focus() }}>跳到主要内容</a>
      <div className="console-layout">
        <ConsoleSidebar active={activeTab} onChange={changeTab} online={!p.syncError} loading={p.loading} />
        <div className="console-workspace">
          <GatewayCommandBar p={p} />
          <main id="console-main" className="console-main" tabIndex={-1}>
            <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
              <div><p className="mb-1 font-mono text-[10px] tracking-[.18em] text-primary">CONSOLE / {activeTab.toUpperCase()}</p>
                <h1 className="font-display text-xl font-semibold tracking-[.08em] sm:text-2xl">{selected.title}</h1>
                <p className="mt-2 text-[13px] text-muted-foreground">{selected.description}</p>
              </div>
              {activeTab === "overview" && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 text-xs">
                {p.activeChain && <span className="max-w-full truncate rounded-md border border-border bg-card/60 px-2.5 py-1 text-muted-foreground" title={p.activeChain.name}>当前链路 · {p.activeChain.name}</span>}
                <span className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium",
                  p.syncError || !p.summary.available ? "border-warning/30 bg-warning/10 text-warning" : "border-primary/25 bg-primary/10 text-primary")}>
                  <span className="size-1.5 rounded-full bg-current" />{status}
                </span>
              </div>}
            </div>
            {p.syncError && !p.loading && <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
              <span className="break-all">同步失败：{p.syncError}</span>
              <button type="button" className="shrink-0 font-semibold" onClick={() => void p.refreshAll()}>重新同步</button>
            </div>}
            {consoleTabs.map(({ id }) => <div key={id} id={`panel-${id}`} role="tabpanel" aria-labelledby={`tab-${id}`} tabIndex={0} hidden={activeTab !== id}>
              {activeTab === id && <>
                {id === "overview" && <Overview p={p} onNavigate={changeTab} />}
                {id === "upstreams" && <OriginsPanel p={p} search={search} setSearch={setSearch} keyExpanded={keyExpanded} setKeyExpanded={setKeyExpanded} />}
                {id === "routing" && <ChainPanel p={p} />}
                {id === "activity" && <LiveStatusPanel p={p} />}
                {id === "playground" && <TestBench p={p} prompt={prompt} setPrompt={setPrompt} />}
                {id === "settings" && <SettingsPanel p={p} />}
              </>}
            </div>)}
          </main>
          <footer className="console-footer"><span>墨驿 <span aria-hidden="true">·</span> OpenAI-compatible gateway</span><span>{p.syncError ? "同步异常" : p.lastSync ? `最近同步 ${new Date(p.lastSync).toLocaleTimeString("zh-CN", { hour12: false })}` : "正在同步"}</span></footer>
        </div>
      </div>
      {p.notice && <div role={p.notice.kind === "ok" ? "status" : "alert"} className={cn("pointer-events-none fixed bottom-6 left-1/2 z-[100] flex w-max max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-lg border bg-card px-4 py-3 text-sm shadow-lg", p.notice.kind === "error" && "text-destructive")}>
        {p.notice.kind === "ok" ? <CheckCircle2 className="size-4 text-positive" /> : <CircleAlert className="size-4" />}{p.notice.text}
      </div>}
      <Suspense fallback={null}>
        {p.originDrawerOpen && <OriginDrawer key={p.editingOriginId || "create"} p={p} />}
        {p.modelDrawerOriginId && <OriginModelsDrawer key={p.modelDrawerOriginId} p={p} />}
        {p.nodeDialogOpen && <AddNodeDialog p={p} />}
        {p.logOpen && <LogDrawer p={p} />}
      </Suspense>
    </div>
  )
}
