import { useState } from "react"
import { KeyRound, Radio } from "lucide-react"

import { PanelCard } from "@/components/home/PanelCard"
import { cn } from "@/lib/utils"
import type { NodeState, useHome } from "@/pages/Home/useHome"

type LiveStatusPanelProps = { p: ReturnType<typeof useHome> }

function formatRemain(totalSeconds: number) {
  const mm = Math.floor(totalSeconds / 60)
  const ss = totalSeconds % 60
  return `${mm < 10 ? `0${mm}` : mm}:${ss < 10 ? `0${ss}` : ss}`
}

function countdownText(node: NodeState, clock: number) {
  if (!node.bannedUntil) return ""
  const remain = new Date(node.bannedUntil).getTime() - clock
  if (remain <= 0) return "00:00"
  return formatRemain(Math.ceil(remain / 1000))
}

function cooldownText(node: NodeState, clock: number) {
  if (!node.cooldownUntil) return ""
  const remain = new Date(node.cooldownUntil).getTime() - clock
  if (remain <= 0) return ""
  return formatRemain(Math.ceil(remain / 1000))
}

const TONE = {
  healthy: {
    label: "正常",
    badge: "border-primary/40 bg-primary/10 text-primary",
    dot: "bg-primary",
  },
  cooling: {
    label: "冷却中",
    badge: "border-border bg-background text-muted-foreground",
    dot: "bg-muted-foreground",
  },
  banned: {
    label: "已封禁",
    badge: "border-destructive/40 bg-destructive/10 text-destructive",
    dot: "bg-destructive",
  },
  disabled: {
    label: "停用",
    badge: "border-border bg-background text-muted-foreground",
    dot: "bg-border",
  },
  nokey: {
    label: "无密钥",
    badge: "border-border bg-background text-muted-foreground",
    dot: "bg-border",
  },
} as const

export function LiveStatusPanel({ p }: LiveStatusPanelProps) {
  const [open, setOpen] = useState(true)
  const orderedNodes = [...p.nodes].sort((a, b) => a.position - b.position)

  return (
    <PanelCard
      eyebrow="LIVE"
      title="实时状态"
      aside={
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="rounded-sm border border-border px-2 py-1 font-mono text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary"
        >
          {open ? "收起" : "展开"}
        </button>
      }
    >
      {open ? (
        <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-sm border border-border bg-background px-2.5 py-2">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">可用节点</p>
          <p className="font-display text-2xl font-bold text-primary">{p.summary.available}</p>
        </div>
        <div className="rounded-sm border border-border bg-background px-2.5 py-2">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">冷却中</p>
          <p className="font-display text-2xl font-bold text-foreground">{p.summary.cooling}</p>
        </div>
        <div className="rounded-sm border border-border bg-background px-2.5 py-2">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">已封禁</p>
          <p className="font-display text-2xl font-bold text-destructive">{p.summary.banned}</p>
        </div>
        <div className="rounded-sm border border-border bg-background px-2.5 py-2">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">今日请求</p>
          <p className="font-display text-2xl font-bold text-foreground">{p.summary.todayRequests}</p>
        </div>
      </div>

      {(p.summary.noKey ?? 0) > 0 ? (
        <p className="font-mono text-xs text-destructive">
          有 {p.summary.noKey} 个节点没有可用密钥，请求会直接跳过它们
        </p>
      ) : null}

      <div className="mt-3 flex items-center gap-1.5">
        <Radio className="h-3.5 w-3.5 text-primary" />
        <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">节点健康</span>
        <span className="ml-auto font-mono text-xs text-muted-foreground">{orderedNodes.length} 个节点</span>
      </div>

      {orderedNodes.length === 0 ? (
        <div className="mt-2 rounded-sm border border-dashed border-border bg-background px-3 py-8 text-center">
          <p className="text-sm text-muted-foreground">链路还没有节点，状态会在这里出现。</p>
        </div>
      ) : (
        <div className="mt-2 space-y-2">
          {orderedNodes.map((node) => {
            const tone = TONE[node.nodeStatus]
            const remain = countdownText(node, p.clock)
            const coolRemain = cooldownText(node, p.clock)
            const rate = node.successRate
            return (
              <article
                key={node.id}
                className={cn(
                  "rounded-sm border bg-background p-2.5 transition-shadow hover:shadow-md",
                  node.nodeStatus === "banned" ? "border-destructive/40" : "border-border",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p
                      className="truncate font-mono text-sm font-semibold text-foreground"
                      title={`${node.model}\n所属上游：${node.originName}`}
                    >
                      {node.model}
                    </p>
                    <p className="truncate font-mono text-xs text-muted-foreground">{node.originName}</p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-sm border px-1.5 py-0.5 font-mono text-xs",
                      tone.badge,
                    )}
                  >
                    {tone.label}
                  </span>
                </div>

                {node.nodeStatus === "banned" && remain ? (
                  <p className="mt-1.5 font-mono text-lg font-bold text-destructive">
                    {remain}
                    <span className="ml-1 font-mono text-xs font-normal text-muted-foreground">后恢复</span>
                  </p>
                ) : null}

                {node.nodeStatus === "cooling" && coolRemain ? (
                  <p className="mt-1.5 font-mono text-lg font-bold text-foreground">
                    {coolRemain}
                    <span className="ml-1 font-mono text-xs font-normal text-muted-foreground">后恢复调度</span>
                  </p>
                ) : null}

                <div className="mt-1.5 flex items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground">成功率</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
                    <div
                      className={cn("h-full rounded-full", rate >= 0 ? "bg-primary" : "bg-border")}
                      style={{ width: `${rate >= 0 ? Math.min(100, Math.max(0, rate)) : 0}%` }}
                    />
                  </div>
                  <span className="font-mono text-xs text-muted-foreground">
                    {rate >= 0 ? `${rate}%` : "—"}
                  </span>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-muted-foreground">
                  <span>成功 {node.okCount}</span>
                  <span className="text-muted-foreground/60">·</span>
                  <span>失败 {node.failTotal}</span>
                  <span className="text-muted-foreground/60">·</span>
                  <span>封禁 {node.banCount} 次</span>
                  {node.failCount > 0 ? (
                    <span className="text-destructive">· 连续失败 {node.failCount}</span>
                  ) : null}
                </div>

                {node.lastError ? (
                  <p className="mt-1 line-clamp-2 break-all rounded-sm bg-destructive/5 px-1.5 py-1 font-mono text-xs text-destructive">
                    {node.lastError}
                  </p>
                ) : null}
              </article>
            )
          })}
        </div>
      )}

      <div className="mt-3 rounded-sm border border-border bg-background p-2.5">
        <p className="flex items-center gap-1.5 font-mono text-xs uppercase tracking-widest text-muted-foreground">
          <KeyRound className="h-3.5 w-3.5 text-primary" />
          密钥轮询
        </p>
        {p.liveOrigins.length === 0 ? (
          <p className="mt-1 font-mono text-xs text-muted-foreground">暂无上游</p>
        ) : (
          <ul className="mt-1.5 space-y-1">
            {p.liveOrigins.map((originRow) => (
              <li key={originRow.id} className="flex items-center justify-between gap-2 font-mono text-xs">
                <span className="truncate text-muted-foreground">{originRow.originName}</span>
                <span className="shrink-0 text-foreground">
                  {originRow.keyCount > 0
                    ? `第 ${originRow.cursorIndex + 1}/${originRow.keyCount} 把`
                    : "无可用密钥"}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1.5 flex items-center gap-1 font-mono text-xs text-muted-foreground">
          <span className={cn("h-1.5 w-1.5 rounded-full", p.settings.key_rotation ? "bg-primary" : "bg-border")} />
          {p.settings.key_rotation ? "轮询已开启" : "轮询已关闭"}
        </p>
      </div>
        </div>
      ) : (
        <p className="font-mono text-xs text-muted-foreground">
          可用 {p.summary.available} · 冷却 {p.summary.cooling} · 封禁 {p.summary.banned} · 今日{" "}
          {p.summary.todayRequests}
        </p>
      )}
    </PanelCard>
  )
}
