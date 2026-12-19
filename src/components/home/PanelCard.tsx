import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

type PanelCardProps = {
  eyebrow: string
  title: string
  aside?: ReactNode
  children: ReactNode
  className?: string
}

export function PanelCard({ eyebrow, title, aside, children, className }: PanelCardProps) {
  return (
    <section
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-sm border border-border bg-card shadow-md transition-shadow hover:shadow-lg",
        className,
      )}
    >
      <header className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">{eyebrow}</p>
          <h2 className="truncate font-display text-lg font-semibold text-card-foreground">{title}</h2>
        </div>
        {aside ? <div className="flex shrink-0 items-center gap-2">{aside}</div> : null}
      </header>
      <div className="flex-1 px-4 py-4">{children}</div>
    </section>
  )
}
