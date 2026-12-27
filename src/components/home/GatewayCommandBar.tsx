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
    <header className="command-bar relative top-0 z-30 border-b border-border md:sticky">
      <div className="flex min-h-12 flex-wrap items-center gap-1 px-2 py-1 sm:min-h-16 sm:gap-3 sm:px-6">
        <span className="hidden font-display text-sm tracking-[.15em] text-muted-foreground lg:block">网关控制台</span>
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
        <Button onClick={() => setConnectOpen(true)} size="sm" className="max-sm:gap-1 max-sm:px-2"><BookOpen /> 接入示例</Button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={async (event) => {
          const file = event.target.files?.[0]
          event.target.value = ""
          if (!file || !window.confirm("导入将替换全部上游、密钥、链路与策略，确认继续？")) return
          try { await p.importConfig(await file.text()) } catch { p.flash("error", "文件读取失败") }
        }} />
      </div>
      {connectOpen && <Suspense fallback={null}>
        <ConnectDrawer open onOpenChange={setConnectOpen} baseUrl={p.gatewayEndpoint} apiKey={p.settings.gateway_key}
          modelAlias={p.activeAlias} onCopy={(text, label) => void p.copyText(text, label)} />
      </Suspense>}
    </header>
  )
}
