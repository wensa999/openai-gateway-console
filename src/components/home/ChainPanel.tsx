import { useState } from "react"
import { Activity, ArrowDown, ArrowUp, GripVertical, Loader2, Plus, Settings2, Trash2 } from "lucide-react"

import { PanelCard } from "@/components/home/PanelCard"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import type { NodeState, useHome } from "@/pages/Home/useHome"

type ChainPanelProps = { p: ReturnType<typeof useHome> }

function formatCountdown(seconds: number) {
  if (seconds < 60) return `${seconds}s`
  const mm = Math.floor(seconds / 60)
  const ss = seconds % 60
  return `${mm}:${ss < 10 ? `0${ss}` : ss}`
}

function statusLabel(node: NodeState, nowMs: number) {
  if (node.nodeStatus === "banned") {
    const remain = node.bannedUntil ? Math.max(0, Math.ceil((new Date(node.bannedUntil).getTime() - nowMs) / 1000)) : 0
    return { text: remain > 0 ? `已封禁 ${formatCountdown(remain)}` : "已封禁", tone: "banned" as const }
  }
  if (node.nodeStatus === "disabled") return { text: "停用", tone: "muted" as const }
  if (node.nodeStatus === "cooling") {
    const remain = node.cooldownUntil
      ? Math.max(0, Math.ceil((new Date(node.cooldownUntil).getTime() - nowMs) / 1000))
      : 0
    return { text: remain > 0 ? `冷却 ${formatCountdown(remain)}` : "冷却结束", tone: "muted" as const }
  }
  if (node.nodeStatus === "nokey") return { text: "无密钥", tone: "muted" as const }
  return { text: "正常", tone: "ok" as const }
}

function Toggle({
  checked,
  onToggle,
  label,
  disabled,
  title,
}: {
  checked: boolean
  onToggle: () => void
  label: string
  disabled?: boolean
  title?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      title={title}
      onClick={onToggle}
      className={cn(
        "relative h-5 w-9 shrink-0 rounded-full border border-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        checked ? "bg-primary" : "bg-background",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 h-3.5 w-3.5 rounded-full transition-all",
          checked ? "left-[18px] bg-primary-foreground" : "left-0.5 bg-muted-foreground",
        )}
      />
    </button>
  )
}

export function ChainPanel({ p }: ChainPanelProps) {
  const [draggingId, setDraggingId] = useState("")
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [open, setOpen] = useState(true)
  const [probeOpenId, setProbeOpenId] = useState("")
  const [timeoutDraft, setTimeoutDraft] = useState(String(p.settings.node_timeout_sec))
  const [attemptsDraft, setAttemptsDraft] = useState(String(p.settings.max_attempts))
  const [budgetDraft, setBudgetDraft] = useState(String(p.settings.request_budget_sec ?? 100))
  const orderedNodes = [...p.nodes].sort((a, b) => a.position - b.position)

  return (
    <PanelCard
        eyebrow="CHAIN"
        title="调用链"
        aside={
          <>
            <button
              type="button"
              onClick={() => setOpen((prev) => !prev)}
              className="rounded-sm border border-border px-2 py-1 font-mono text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary"
            >
              {open ? "收起" : "展开"}
            </button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={p.origins.length === 0}
              onClick={() => p.setNodeDialogOpen(true)}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              添加节点
            </Button>
          </>
        }
      >
        <div className={cn(!open && "hidden")}>
        <div className="mb-3 flex items-center gap-2">
          <Select value={p.activeChainId} onValueChange={p.setActiveChainId}>
            <SelectTrigger className="h-8 flex-1 font-mono text-xs">
              <SelectValue placeholder="选择链路" />
            </SelectTrigger>
            <SelectContent>
              {p.chains.map((chain) => (
                <SelectItem key={chain.id} value={chain.id}>
                  {chain.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 shrink-0"
            onClick={() => void p.createChain(`链路 ${p.chains.length + 1}`)}
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            新建链路
          </Button>
        </div>

        <div className="mb-3 space-y-1 rounded-sm border border-border bg-background px-2.5 py-2">
          <div className="flex items-center gap-2">
            <label
              htmlFor="chain-alias"
              className="shrink-0 font-mono text-xs uppercase tracking-widest text-muted-foreground"
            >
              对外别名
            </label>
            <Input
              key={`${p.activeChainId}-${p.activeChain?.alias || ""}`}
              id="chain-alias"
              defaultValue={p.activeChain?.alias || ""}
              placeholder="auto"
              className="h-7 flex-1 font-mono text-xs"
              onBlur={(event) => {
                const nextAlias = event.target.value.trim()
                const currentAlias = p.activeChain?.alias || ""
                if (nextAlias && nextAlias !== currentAlias) {
                  void p.updateChainAlias(p.activeChainId, nextAlias)
                }
              }}
            />
            <span className="shrink-0 rounded-sm bg-primary/10 px-1.5 py-0.5 font-mono text-xs text-primary">
              auto
            </span>
          </div>
          <p className="font-mono text-xs text-muted-foreground">
            agent 里把模型名填 auto 就走这条链；填别名则直接命中本链。
          </p>
        </div>

        {orderedNodes.length === 0 ? (
          <div className="rounded-sm border border-dashed border-border bg-background px-4 py-10 text-center">
            <p className="text-sm text-muted-foreground">先在左侧添加上游，再把模型拖进来。</p>
            <p className="mt-1 font-mono text-xs text-muted-foreground/80">
              请求会按顺序尝试，失败的自动切下一个。
            </p>
          </div>
        ) : (
          <ol className="space-y-2">
            {orderedNodes.map((node, index) => {
              const badge = statusLabel(node, p.clock)
              const currentNodeProbe = p.nodeProbeResults[node.id]
              const nodeUsable = node.originEnabled && node.enabledKeyCount > 0
              return (
                <li
                  key={node.id}
                  draggable
                  onDragStart={() => setDraggingId(node.id)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => {
                    if (draggingId) void p.reorderNodes(draggingId, node.id)
                    setDraggingId("")
                  }}
                  className={cn(
                    "group rounded-sm border bg-background p-2.5 transition-all",
                    draggingId === node.id ? "border-primary opacity-60" : "border-border",
                    node.nodeStatus === "banned" && "opacity-70",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground" />
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-primary/10 font-mono text-xs font-bold text-primary">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate font-mono text-sm font-semibold text-foreground"
                        title={`${node.model}\n所属上游：${node.originName}`}
                      >
                        {node.model}
                        <span className="ml-1 font-sans text-xs font-normal text-muted-foreground">
                          › {node.originName}
                        </span>
                      </p>
                      {node.lastError ? (
                        <p className="truncate font-mono text-xs text-destructive">{node.lastError}</p>
                      ) : node.enabledKeyCount === 0 ? (
                        <p className="font-mono text-xs text-destructive">
                          所属上游没有启用的密钥 · 成功 {node.okCount}
                        </p>
                      ) : (
                        <p className="font-mono text-xs text-muted-foreground">
                          成功 {node.okCount} · 失败 {node.failTotal}
                          {node.failCount > 0 ? ` · 连续失败 ${node.failCount}` : ""}
                        </p>
                      )}
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-sm border px-1.5 py-0.5 font-mono text-xs",
                        badge.tone === "ok" && "border-primary/40 bg-primary/10 text-primary",
                        badge.tone === "banned" && "border-destructive/40 bg-destructive/10 text-destructive",
                        badge.tone === "muted" && "border-border bg-background text-muted-foreground",
                      )}
                    >
                      {badge.text}
                    </span>
                    <button
                      type="button"
                      onClick={() => void p.toggleNodeVision(node.id, !node.vision)}
                      title={
                        node.vision
                          ? "这个模型能看图；带图请求会走它。点一下标记为不支持图片"
                          : "已标记为不能看图；带图请求会跳过它，也不计失败"
                      }
                      className={cn(
                        "shrink-0 rounded-sm border px-1.5 py-0.5 font-mono text-xs transition-colors",
                        node.vision
                          ? "border-primary/40 bg-primary/10 text-primary"
                          : "border-border bg-background text-muted-foreground",
                      )}
                    >
                      图片{node.vision ? "✓" : "✕"}
                    </button>
                  </div>

                  {currentNodeProbe ? (
                    <div className="mt-1.5">
                      <button
                        type="button"
                        aria-expanded={probeOpenId === node.id}
                        onClick={() => setProbeOpenId((prev) => (prev === node.id ? "" : node.id))}
                        className={cn(
                          "w-full rounded-sm border px-2 py-1 text-left font-mono text-xs transition-colors",
                          currentNodeProbe.ok
                            ? "border-primary/40 bg-primary/5 text-primary"
                            : "border-destructive/40 bg-destructive/5 text-destructive",
                        )}
                      >
                        {currentNodeProbe.summary.total === 0
                          ? "没有启用的密钥"
                          : `${currentNodeProbe.summary.total} 把钥匙 · ${currentNodeProbe.summary.ok} 通 ${currentNodeProbe.summary.failed} 败${
                              currentNodeProbe.summary.fastestMs
                                ? ` · 最快 ${currentNodeProbe.summary.fastestMs}ms`
                                : ""
                            }`}
                        {currentNodeProbe.truncated ? ` · 仅测前 ${currentNodeProbe.summary.probed} 把` : ""}
                        <span className="ml-1 text-muted-foreground">
                          {probeOpenId === node.id ? "收起明细" : "看明细"}
                        </span>
                      </button>

                      {probeOpenId === node.id ? (
                        <div className="mt-1 space-y-1">
                          {currentNodeProbe.keys.length === 0 ? (
                            <p className="rounded-sm border border-dashed border-border px-2 py-1.5 font-mono text-xs text-muted-foreground">
                              该上游没有可测的启用密钥
                            </p>
                          ) : (
                            currentNodeProbe.keys.map((item) => (
                              <div
                                key={item.keyId}
                                className="flex items-center justify-between gap-2 rounded-sm border border-border bg-card px-2 py-1"
                              >
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <span className="truncate font-mono text-xs text-foreground">{item.masked}</span>
                                  <span
                                    className={cn(
                                      "shrink-0 rounded-sm px-1 font-mono text-xs",
                                      item.ok
                                        ? "bg-primary/10 text-primary"
                                        : "bg-destructive/10 text-destructive",
                                    )}
                                  >
                                    {item.ok ? "通" : "败"}
                                  </span>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <span className="font-mono text-xs text-muted-foreground">
                                    {item.status ? `HTTP ${item.status}` : "无响应"} · {item.elapsedMs}ms
                                  </span>
                                  {!item.ok ? (
                                    <button
                                      type="button"
                                      className="font-mono text-xs text-destructive underline-offset-2 hover:underline"
                                      onClick={() => void p.toggleKey(item.keyId, false)}
                                    >
                                      停用
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                            ))
                          )}
                          {currentNodeProbe.keys.some((item) => !item.ok && item.error) ? (
                            <p className="break-all font-mono text-xs text-destructive">
                              {currentNodeProbe.keys.find((item) => !item.ok && item.error)?.error}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="mt-1.5 flex items-center justify-end gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-muted-foreground hover:text-primary"
                      disabled={p.nodeProbingId === node.id}
                      onClick={() => void p.probeNode(node.id)}
                      aria-label="测活这个节点"
                      title="测活：向上游发一次最小请求"
                    >
                      {p.nodeProbingId === node.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Activity className="h-3.5 w-3.5" />
                      )}
                    </Button>
                    <Toggle
                      checked={node.enabled && nodeUsable}
                      label="启用节点"
                      disabled={!nodeUsable}
                      title={
                        !node.originEnabled
                          ? "所属上游已停用，先在上游处打开"
                          : node.enabledKeyCount === 0
                            ? "所属上游没有启用的密钥，先启用至少一把密钥"
                            : "启用 / 停用这个节点"
                      }
                      onToggle={() => void p.toggleNode(node.id, !node.enabled)}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-muted-foreground"
                      disabled={index === 0}
                      onClick={() => void p.moveNode(node.id, -1)}
                      aria-label="上移"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-muted-foreground"
                      disabled={index === orderedNodes.length - 1}
                      onClick={() => void p.moveNode(node.id, 1)}
                      aria-label="下移"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-muted-foreground hover:text-destructive"
                      onClick={() => void p.removeNode(node.id)}
                      aria-label="移除节点"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </li>
              )
            })}
          </ol>
        )}

        <div className="mt-3 rounded-sm border border-border bg-card">
          <button
            type="button"
            className="flex w-full items-center justify-between px-3 py-2 text-left"
            onClick={() => setSettingsOpen((prev) => !prev)}
          >
            <span className="flex items-center gap-1.5 font-mono text-xs uppercase tracking-widest text-muted-foreground">
              <Settings2 className="h-3.5 w-3.5 text-primary" />
              链路设置
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              {p.settings.node_timeout_sec}s / 最多 {p.settings.max_attempts} 次
            </span>
          </button>

          {settingsOpen ? (
            <div className="space-y-3 border-t border-border px-3 py-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-mono text-xs text-muted-foreground" htmlFor="chain-timeout">
                    单节点超时（秒）
                  </label>
                  <Input
                    id="chain-timeout"
                    type="number"
                    min={1}
                    max={300}
                    className="h-8 font-mono text-xs"
                    value={timeoutDraft}
                    onChange={(event) => setTimeoutDraft(event.target.value)}
                    onBlur={() =>
                      void p.saveSettings({ node_timeout_sec: Math.max(1, Number(timeoutDraft) || 30) })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-mono text-xs text-muted-foreground" htmlFor="chain-attempts">
                    最大尝试次数
                  </label>
                  <Input
                    id="chain-attempts"
                    type="number"
                    min={1}
                    max={20}
                    className="h-8 font-mono text-xs"
                    value={attemptsDraft}
                    onChange={(event) => setAttemptsDraft(event.target.value)}
                    onBlur={() =>
                      void p.saveSettings({ max_attempts: Math.max(1, Number(attemptsDraft) || 3) })
                    }
                  />
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">启用故障转移（失败自动切下一个）</span>
                <Toggle
                  checked={p.settings.failover_enabled}
                  label="启用故障转移"
                  onToggle={() => void p.saveSettings({ failover_enabled: !p.settings.failover_enabled })}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-mono text-xs text-muted-foreground" htmlFor="chain-routing">
                    路由模式
                  </label>
                  <select
                    id="chain-routing"
                    className="h-8 w-full rounded-sm border border-border bg-card px-2 font-mono text-xs"
                    value={p.settings.routing_mode || "health_rr"}
                    onChange={(event) => void p.saveSettings({ routing_mode: event.target.value })}
                  >
                    <option value="health_rr">健康优先 + 轮询</option>
                    <option value="round_robin">纯轮询</option>
                    <option value="weighted">加权轮询</option>
                    <option value="fallback">按顺序（旧行为）</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-mono text-xs text-muted-foreground" htmlFor="chain-budget">
                    请求总预算（秒）
                  </label>
                  <Input
                    id="chain-budget"
                    type="number"
                    min={5}
                    max={600}
                    className="h-8 font-mono text-xs"
                    value={budgetDraft}
                    onChange={(event) => setBudgetDraft(event.target.value)}
                    onBlur={() =>
                      void p.saveSettings({ request_budget_sec: Math.max(5, Number(budgetDraft) || 100) })
                    }
                  />
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">同一节点遇网络/5xx 先重试一次</span>
                <Toggle
                  checked={p.settings.retry_same_node !== false}
                  label="同节点重试"
                  onToggle={() => void p.saveSettings({ retry_same_node: p.settings.retry_same_node === false })}
                />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">启用密钥轮询（多把钥匙轮流用）</span>
                <Toggle
                  checked={p.settings.key_rotation}
                  label="启用密钥轮询"
                  onToggle={() => void p.saveSettings({ key_rotation: !p.settings.key_rotation })}
                />
              </div>

            </div>
          ) : null}
        </div>
        </div>
    </PanelCard>
  )
}
