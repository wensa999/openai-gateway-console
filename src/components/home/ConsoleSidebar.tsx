import { useEffect, useState } from "react"
import { cn } from "@/lib/utils"
import { consoleTabs, type ConsoleTab } from "@/lib/consoleTabs"

export function ConsoleSidebar({ active, onChange, online, loading }: {
  active: ConsoleTab; onChange: (tab: ConsoleTab) => void; online: boolean; loading: boolean
}) {
  const [vertical, setVertical] = useState(() => window.matchMedia("(min-width: 768px)").matches)
  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)")
    const changed = () => setVertical(media.matches)
    media.addEventListener("change", changed)
    return () => media.removeEventListener("change", changed)
  }, [])
  return <aside className="console-sidebar">
    <a href="#overview" onClick={() => onChange("overview")} className="sidebar-brand" aria-label="墨驿 · 返回总览">
      <span className="brand-seal">墨<br />驿</span>
      <span><strong className="font-display text-xl tracking-[.2em]">墨驿</strong><span className="mt-1 block text-[10px] tracking-[.15em] text-muted-foreground">OPENAI GATEWAY</span></span>
    </a>
    <div className="sidebar-rule" aria-hidden="true"><span>一方墨色 · 万端相连</span></div>
    <nav role="tablist" aria-label="控制台分区" aria-orientation={vertical ? "vertical" : "horizontal"} className="sidebar-tabs">
      {consoleTabs.map(({ id, label, subtitle, icon: Icon }, index) => <button key={id} id={`tab-${id}`} type="button" role="tab"
        aria-selected={active === id} aria-controls={`panel-${id}`} tabIndex={active === id ? 0 : -1}
        className={cn("sidebar-tab", active === id && "is-active")} onClick={() => onChange(id)}
        onKeyDown={(event) => {
          const row = window.matchMedia("(max-width: 609px)").matches ? 3 : 1
          const movement = { ArrowDown: row, ArrowRight: 1, ArrowUp: -row, ArrowLeft: -1 }[event.key]
          const next = event.key === "Home" ? 0 : event.key === "End" ? consoleTabs.length - 1
            : movement ? (index + movement + consoleTabs.length) % consoleTabs.length : -1
          if (next < 0) return
          event.preventDefault()
          onChange(consoleTabs[next].id)
          document.getElementById(`tab-${consoleTabs[next].id}`)?.focus()
        }}>
        <Icon className="size-[18px] shrink-0" strokeWidth={1.7} />
        <span className="sidebar-tab-label">{label}<small aria-hidden="true">{subtitle}</small></span>
        <span className="sidebar-tab-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
      </button>)}
    </nav>
    <div className="sidebar-footer">
      <span className={cn("size-2 shrink-0 rounded-full", loading ? "bg-muted-foreground" : online ? "bg-positive" : "bg-destructive")} />
      <span>{loading ? "正在连接" : online ? "网关已连接" : "连接异常"}</span>
      <span className="ml-auto font-mono text-[10px]">/v1</span>
    </div>
  </aside>
}
