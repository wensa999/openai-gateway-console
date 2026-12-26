import type { ReactNode } from "react"
import { Activity, Cable, Network, Settings2, ShieldCheck } from "lucide-react"
import { cn } from "@/lib/utils"

const icons = { UPSTREAM: Cable, CHAIN: Network, LIVE: Activity, GATEWAY: Settings2, POLICY: ShieldCheck }

type PanelCardProps = {
  eyebrow: keyof typeof icons
  title: string
  aside?: ReactNode
  children: ReactNode
  className?: string
}

export function PanelCard({ eyebrow, title, aside, children, className }: PanelCardProps) {
  const Icon = icons[eyebrow]
  return (
    <section className={cn("surface", className)} aria-label={title} id={eyebrow.toLowerCase()}>
      <header className="flex min-h-[60px] flex-wrap items-center justify-between gap-2 border-b border-border px-3.5 py-3 sm:px-4">
        <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
          <Icon className="size-[18px] text-primary" strokeWidth={2.2} />{title}
        </h2>
        {aside && <div className="flex items-center gap-2">{aside}</div>}
      </header>
      <div className="panel-body">{children}</div>
    </section>
  )
}
