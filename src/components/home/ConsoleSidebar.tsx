import { useEffect, useRef, useState } from "react"
import { PanelLeftClose, PanelLeftOpen } from "lucide-react"
import { cn } from "@/lib/utils"
import { consoleTabs, type ConsoleTab } from "@/lib/consoleTabs"

const COLLAPSE_KEY = "gw_sidebar_collapsed"

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1"
  } catch {
    return false
  }
}

export function ConsoleSidebar({ active, onChange, online, loading }: {
  active: ConsoleTab; onChange: (tab: ConsoleTab) => void; online: boolean; loading: boolean
}) {
  const [vertical, setVertical] = useState(() => window.matchMedia("(min-width: 768px)").matches)
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [motion, setMotion] = useState(false)
  const motionTimer = useRef<number | null>(null)
  useEffect(() => () => { if (motionTimer.current !== null) window.clearTimeout(motionTimer.current) }, [])
  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)")
    const changed = () => setVertical(media.matches)
    media.addEventListener("change", changed)
    return () => media.removeEventListener("change", changed)
  }, [])

  const status = loading ? "正在连接" : online ? "网关已连接" : "连接异常"
  const toggleCollapse = () => {
    const next = !collapsed
    setCollapsed(next)
    setMotion(true)
    if (motionTimer.current !== null) window.clearTimeout(motionTimer.current)
    motionTimer.current = window.setTimeout(() => setMotion(false), 560)
    try {
      localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0")
    } catch {
      /* 仅当前页面保留展开状态 */
    }
  }
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose

  return <aside className="console-sidebar" data-collapsed={collapsed} data-motion={motion} aria-label="墨驿控制台侧栏">
    <a href="#overview" onClick={() => onChange("overview")} className="sidebar-brand" aria-label="墨驿 · 返回总览" title={collapsed ? "墨驿 · 返回总览" : undefined}>
      <span className="brand-seal" aria-hidden="true">墨<br />驿</span>
      <span className="sidebar-brand-copy"><strong className="font-display text-xl tracking-[.2em]">墨驿</strong><span className="mt-1 block text-[10px] tracking-[.1em] text-muted-foreground">OpenAI 网关</span></span>
    </a>
    <nav id="sidebar-tabs" role="tablist" aria-label="控制台分区" aria-orientation={vertical ? "vertical" : "horizontal"} className="sidebar-tabs">
      {consoleTabs.map(({ id, label, icon: Icon }) => <button key={id} id={`tab-${id}`} type="button" role="tab"
        aria-selected={active === id} aria-controls={`panel-${id}`} tabIndex={active === id ? 0 : -1}
        aria-label={label} title={label} className={cn("sidebar-tab", active === id && "is-active")} onClick={() => onChange(id)}
        onKeyDown={(event) => {
          const row = window.matchMedia("(max-width: 609px)").matches ? 3 : 1
          const movement = { ArrowDown: row, ArrowRight: 1, ArrowUp: -row, ArrowLeft: -1 }[event.key]
          const next = event.key === "Home" ? 0 : event.key === "End" ? consoleTabs.length - 1
            : movement ? (consoleTabs.indexOf(consoleTabs.find((tab) => tab.id === id)!) + movement + consoleTabs.length) % consoleTabs.length : -1
          if (next < 0) return
          event.preventDefault()
          onChange(consoleTabs[next].id)
          document.getElementById(`tab-${consoleTabs[next].id}`)?.focus()
        }}>
        <Icon className="sidebar-tab-icon" aria-hidden="true" />
        <span className="sidebar-tab-label" aria-hidden="true">{label}</span>
      </button>)}
    </nav>
    <div className="sidebar-footer">
      <span className="sidebar-status" role="status" aria-label={status} title={collapsed ? status : undefined}>
        <span className={cn("size-2 shrink-0 rounded-full", loading ? "bg-muted-foreground" : online ? "bg-positive" : "bg-destructive")} />
        <span className="sidebar-status-text" aria-hidden="true">{status}</span>
      </span>
      <button type="button" className="sidebar-toggle" onClick={toggleCollapse}
        aria-label={collapsed ? "展开侧栏" : "收起侧栏"} aria-expanded={!collapsed} aria-controls="sidebar-tabs" title={collapsed ? "展开侧栏" : "收起侧栏"}>
        <span key={collapsed ? "expanded" : "collapsed"} className="sidebar-toggle-icon" data-pop={motion}><ToggleIcon aria-hidden="true" /></span>
      </button>
    </div>
  </aside>
}
