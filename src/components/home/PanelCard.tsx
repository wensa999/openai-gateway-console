import type { ReactNode } from "react"
import { Activity, Cable, Network, Settings2, ShieldCheck } from "lucide-react"
import { cn } from "@/lib/utils"
import { CardEdge, type EdgeMotif } from "./CardEdge"

const motifs: Record<string, EdgeMotif> = { UPSTREAM: "bamboo", CHAIN: "cloud", LIVE: "lotus", GATEWAY: "lattice", POLICY: "plum" }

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
    <section className={cn("surface panel-card", className)} aria-label={title} id={eyebrow.toLowerCase()}>
      <header className="flex min-h-[60px] flex-wrap items-center justify-between gap-2 border-b border-border px-3.5 py-3 pl-4 sm:px-4 sm:pl-5">
        <h2 className="flex items-center gap-2.5 font-display text-[17px] font-semibold tracking-[0.08em]">
          <span className="grid size-7 shrink-0 place-items-center rounded-[4px] border border-primary/20 bg-primary/[0.07] text-primary">
            <Icon className="size-4" strokeWidth={1.8} />
          </span>
          {title}
        </h2>
        {aside && <div className="flex flex-wrap items-center gap-2">{aside}</div>}
      </header>
      <div className="panel-body">{children}</div>
      <CardEdge motif={motifs[eyebrow]} />
    </section>
  )
}
