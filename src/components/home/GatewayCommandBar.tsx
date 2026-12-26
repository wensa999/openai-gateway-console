import { lazy, Suspense, useRef, useState } from "react"
import { BookOpen, Download, Lock, Moon, RefreshCw, ScrollText, Sun, Upload } from "lucide-react"

import { Button } from "@/components/ui/button"
import { clearAdminToken, getAdminToken } from "@/lib/adminAuth"
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

const ConnectDrawer = lazy(() => import("./ConnectDrawer").then((m) => ({ default: m.ConnectDrawer })))

type GatewayCommandBarProps = { p: ReturnType<typeof useHome> }

export function GatewayCommandBar({ p }: GatewayCommandBarProps) {
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [connectOpen, setConnectOpen] = useState(false)
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"))
  const themeLabel = dark ? "切换到浅色" : "切换到深色"
  const toggleTheme = () => {
    document.documentElement.classList.toggle("dark", !dark)
    setDark(!dark)
    try { localStorage.setItem("gw_theme", dark ? "light" : "dark") } catch { /* 仅对本页生效 */ }
  }
  return (
    <header className="command-bar sticky top-0 z-30 border-b border-border backdrop-blur-xl">
      <div className="shell flex h-[64px] items-center gap-2 sm:gap-4">
        <a className="flex min-w-0 shrink-0 items-center gap-2.5" href="#top" aria-label="墨驿 Relay 网关控制台首页">
          <img src="/favicon.svg?v=ink-1" alt="" className="size-8 shrink-0 sm:size-9" />
          <span className="font-calligraphy text-[22px] font-bold leading-none tracking-[0.12em] sm:text-[24px]">墨驿</span>
          <span className="hidden border-l border-border pl-3 text-xs font-medium tracking-[0.08em] text-muted-foreground sm:block">Relay · 网关控制台</span>
        </a>
        <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
          <button className="toolbar-action" title="请求日志" aria-label="请求日志" onClick={() => p.setLogOpen(true)}>
            <ScrollText /><span className="hidden sm:inline">请求日志</span>
          </button>
          <button className="toolbar-action" title="导入配置" aria-label="导入配置" disabled={p.loading} onClick={() => fileRef.current?.click()}>
            <Upload /><span className="hidden md:inline">导入</span>
          </button>
          <button className="toolbar-action" title="导出配置" aria-label="导出配置" onClick={() => {
            if (window.confirm("导出文件包含完整上游密钥和网关密钥。确认下载到此设备？")) void p.exportConfig()
          }}><Download /><span className="hidden md:inline">导出</span></button>
          <button className="toolbar-action" title="刷新数据" aria-label="刷新数据" disabled={p.loading} onClick={() => void p.refreshAll()}>
            <RefreshCw className={cn(p.loading && "animate-spin")} />
          </button>
          <div className="mx-1 hidden h-5 border-l border-border sm:block" />
          <button className="toolbar-action" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>{dark ? <Sun /> : <Moon />}</button>
          {getAdminToken() && (
            <button className="toolbar-action" title="锁定管理台" aria-label="锁定管理台" onClick={() => {
              clearAdminToken()
              window.location.reload()
            }}><Lock /></button>
          )}
        </div>
        <Button className="hidden sm:inline-flex" onClick={() => setConnectOpen(true)} size="sm"><BookOpen /> 接入示例</Button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={async (event) => {
          const file = event.target.files?.[0]
          event.target.value = ""
          if (!file || !window.confirm("导入将替换全部上游、密钥、链路与策略，确认继续？")) return
          try { await p.importConfig(await file.text()) } catch { p.flash("error", "文件读取失败") }
        }} />
      </div>
      <nav className="shell flex items-center justify-between gap-2 overflow-x-auto pb-2 text-xs font-medium tracking-[0.08em] sm:hidden" aria-label="移动端导航">
        <a href="#upstream">上游</a><a href="#chain">调用链</a><a href="#live">状态</a><a href="#gateway">设置</a><a href="#test">测试台</a>
        <button className="text-primary" onClick={() => setConnectOpen(true)}>接入示例</button>
      </nav>
      {connectOpen && <Suspense fallback={null}>
        <ConnectDrawer open onOpenChange={setConnectOpen} baseUrl={p.gatewayEndpoint} apiKey={p.settings.gateway_key}
          modelAlias={p.activeChain?.alias || "auto"} onCopy={(text, label) => void p.copyText(text, label)} />
      </Suspense>}
    </header>
  )
}
