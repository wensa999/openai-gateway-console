import { useState } from "react"
import { Activity, ArrowDown, ArrowUp, GripVertical, Loader2, Plus, Settings2, Trash2 } from "lucide-react"

import { PanelCard } from "@/components/home/PanelCard"
import { SettingNumber } from "./SettingNumber"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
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
  if (node.nodeStatus === "disabled") return { text: node.originEnabled ? "节点已停用" : "上游已停用", tone: "muted" as const }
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
  const [pending, setPending] = useState<{ id: string; name: string; alias: string; count: number; next: string } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState("")
  const nextChain = p.chains.find((chain) => chain.id !== p.activeChainId)

  const confirmDelete = async () => {
    if (!pending || deleting) return
    setDeleting(true)
    try {
      await p.deleteChain(pending.id, pending.count)
      setPending(null)
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "删除失败，请刷新重试")
    } finally {
      setDeleting(false)
    }
  }
  const orderedNodes = [...p.nodes].sort((a, b) => a.position - b.position)

  return (
    <PanelCard
        eyebrow="CHAIN"
        title="调用链"
        aside={
          <>
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen((prev) => !prev)}
              className="rounded-sm border border-border px-2 py-1 font-mono text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary"
            >
              {open ? "收起" : "展开"}
            </button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!p.activeChain || p.origins.length === 0}
              onClick={() => p.setNodeDialogOpen(true)}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              添加节点
            </Button>
          </>
        }
      >
        <div className={cn(!open && "hidden")}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <select value={p.activeChainId} onChange={(event) => p.setActiveChainId(event.target.value)}
            aria-label="选择链路" disabled={p.loading || deleting} className="h-9 min-w-0 flex-1 basis-28 rounded-md border border-input bg-card px-2 text-[13px] font-medium">
            {p.chains.map((chain) => <option key={chain.id} value={chain.id}>{chain.name}</option>)}
          </select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 shrink-0"
            disabled={p.loading || deleting}
            onClick={() => {
              let index = p.chains.length + 1
              while (p.chains.some((row) => row.name === `链路 ${index}`)) index++
              void p.createChain(`链路 ${index}`)
            }}
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            新建链路
          </Button>
          <Button type="button" variant="ghost" size="sm" className="shrink-0 text-destructive hover:text-destructive"
            disabled={!p.activeChain || !nextChain || p.loading || deleting}
            title={nextChain ? "删除当前链路" : "至少保留一条链路，请先新建链路"}
            onClick={() => {
              if (!p.activeChain || !nextChain) return
              setDeleteError("")
              setPending({ id: p.activeChain.id, name: p.activeChain.name, alias: p.activeAlias, count: p.nodes.length, next: nextChain.name })
            }}>
            <Trash2 /> 删除链路
          </Button>
        </div>
        {!nextChain && p.activeChain && <p className="mb-3 text-xs text-muted-foreground">至少保留一条链路。如需删除，请先新建链路。</p>}
        <Dialog open={!!pending} onOpenChange={(value) => { if (!value && !deleting) setPending(null) }}>
          <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
            <DialogHeader>
              <DialogTitle>删除当前链路？</DialogTitle>
              <DialogDescription className="break-all leading-relaxed">
                将永久删除「{pending?.name}」（别名 {pending?.alias}）及其 {pending?.count} 个节点。此操作不可撤销。
              </DialogDescription>
            </DialogHeader>
            <p className="break-all text-sm leading-relaxed">上游、密钥和历史日志都会保留。删除后切换到「{pending?.next}」。</p>
            {deleteError && <p role="alert" className="text-sm text-destructive">{deleteError}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={deleting} onClick={() => setPending(null)}>{deleteError ? "关闭提示" : "取消"}</Button>
              <Button type="button" variant="destructive" disabled={deleting || !!deleteError} onClick={() => void confirmDelete()}>
                {deleting && <Loader2 className="animate-spin" />}确认删除
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <div className="mb-3 space-y-1 rounded-sm border border-border bg-background px-2.5 py-2">
          <div className="flex items-center gap-2">
            <label
              htmlFor="chain-alias"
              className="shrink-0 font-mono text-xs uppercase tracking-widest text-muted-foreground"
            >
              对外别名
            </label>
            <Input
              key={`${p.activeChainId}-${p.activeAlias}`}
              id="chain-alias"
              defaultValue={p.activeAlias}
              disabled={!p.activeChain}
              className="h-8 min-w-0 flex-1 font-mono text-xs"
              onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur() }}
              onBlur={(event) => {
                const next = event.currentTarget.value.trim()
                event.currentTarget.value = p.activeAlias
                if (next !== p.activeAlias) void p.updateChainAlias(p.activeChainId, next)
              }}
            />
            <button type="button" className="shrink-0 rounded-sm px-1.5 py-1 text-xs text-primary hover:bg-primary/10"
              onClick={() => void p.copyText(p.activeAlias, "链路别名")}>复制别名</button>
          </div>
        </div>

        {orderedNodes.length === 0 ? (
          <div className="rounded-sm border border-dashed border-border bg-background px-4 py-10 text-center">
            <p className="text-sm text-muted-foreground">添加上游后，点击「添加节点」选择模型。</p>
            <p className="mt-1 font-mono text-xs text-muted-foreground/80">
              路由模式与故障转移可在下方「链路设置」中调整。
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
                  onDragEnd={() => setDraggingId("")}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => {
                    if (draggingId) void p.reorderNodes(draggingId, node.id)
                    setDraggingId("")
                  }}
                  className={cn(
                    "group rounded-xl border bg-card p-3 transition-colors hover:border-primary/30",
                    draggingId === node.id ? "border-primary opacity-60" : "border-border",
                    node.nodeStatus === "banned" && "opacity-70",
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <GripVertical className="hidden h-4 w-4 shrink-0 cursor-grab text-muted-foreground sm:block" />
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-primary/10 font-mono text-xs font-bold text-primary">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1 basis-28">
                      <p
                        className="truncate font-mono text-sm font-semibold text-foreground"
                        title={`${node.model}\n所属上游：${node.originName}`}
                      >
                        {node.model}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{node.originName}</p>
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
                        badge.tone === "ok" && "border-transparent bg-positive/10 text-positive",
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
                                    {item.removed ? "已移除" : item.ok ? "通" : "败"}
                                  </span>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <span className="font-mono text-xs text-muted-foreground">
                                    {item.status ? `HTTP ${item.status}` : "无响应"} · {item.elapsedMs}ms
                                  </span>
                                  {!item.ok && !item.removed ? (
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

                  <div className="mt-2 flex flex-wrap items-end justify-end gap-x-1 gap-y-2">
                    {!p.legacy && (p.settings.routing_mode === "weighted" || p.settings.routing_mode === "health_rr") && (
                      <div className="mr-auto w-20">
                        <SettingNumber id={`weight-${node.id}`} label="节点权重" min={1} max={1000} value={node.weight ?? 1}
                          onSave={(weight) => p.saveNodeWeight(node.id, weight)} />
                      </div>
                    )}
                    <div className="flex min-h-9 items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-muted-foreground hover:text-primary"
                      disabled={!nodeUsable || p.nodeProbingId === node.id}
                      onClick={() => void p.probeNode(node.id)}
                      aria-label="测活这个节点"
                      title={nodeUsable ? "测活：向上游发一次最小请求" : "请先启用所属上游和至少一把密钥"}
                    >
                      {p.nodeProbingId === node.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Activity className="h-3.5 w-3.5" />
                      )}
                    </Button>
                    <Toggle
                      checked={node.enabled}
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
                      onClick={() => { if (window.confirm(`从调用链移除 ${node.model}？`)) void p.removeNode(node.id) }}
                      aria-label="移除节点"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                    </div>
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
            aria-expanded={settingsOpen}
          >
            <span className="flex items-center gap-1.5 font-mono text-xs uppercase tracking-widest text-muted-foreground">
              <Settings2 className="h-3.5 w-3.5 text-primary" />
              链路设置
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              {p.settings.node_timeout_sec}s / 最多 {p.settings.max_attempts} 个节点
            </span>
          </button>

          {settingsOpen ? (
            <div className="space-y-3 border-t border-border px-3 py-3">
              <p className="text-xs leading-relaxed text-muted-foreground">以下设置对所有链路生效。{p.legacy ? "本地版按链路顺序尝试，冷却中的节点排在最后。" : "每次尝试取上游超时、全局上限与剩余预算的最小值。已开始的事件流按空闲超时管理。"}</p>
              <div className="grid grid-cols-2 gap-3">
                <SettingNumber id="chain-timeout" label={p.legacy ? "默认等待时间（秒）" : "单次等待上限（秒）"} value={p.settings.node_timeout_sec}
                  min={1} max={300} onSave={(value) => p.saveSettings({ node_timeout_sec: value })} />
                <SettingNumber id="chain-attempts" label="最多尝试节点数" value={p.settings.max_attempts}
                  min={1} max={16} onSave={(value) => p.saveSettings({ max_attempts: value })} />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">启用故障转移（失败自动切下一个）</span>
                <Toggle
                  checked={p.settings.failover_enabled}
                  label="启用故障转移"
                  onToggle={() => void p.saveSettings({ failover_enabled: !p.settings.failover_enabled })}
                />
              </div>

              {!p.legacy && <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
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
                    <option value="fallback">顺序切换</option>
                  </select>
                </div>
                <SettingNumber id="chain-budget" label="调度总预算（秒）" value={p.settings.request_budget_sec ?? 100}
                  min={5} max={600} onSave={(value) => p.saveSettings({ request_budget_sec: value })} />
                <SettingNumber id="chain-idle" label="流空闲超时（秒）" value={p.settings.stream_idle_sec ?? 90}
                  min={5} max={600} onSave={(value) => p.saveSettings({ stream_idle_sec: value })} />
              </div>
              {p.settings.routing_mode === "weighted" && <p className="text-xs text-muted-foreground">权重决定正常节点的调用比例，例如 2 : 1 表示每三次约分配两次和一次。</p>}
              {p.settings.routing_mode === "health_rr" && <p className="text-xs text-muted-foreground">健康评分相同时轮询。提高权重会提升优先级，如需按比例分配请选择加权轮询。</p>}

              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">无备用节点时重试临时故障（超时不重试）</span>
                <Toggle
                  checked={p.settings.retry_same_node !== false}
                  label="同节点重试"
                  onToggle={() => void p.saveSettings({ retry_same_node: p.settings.retry_same_node === false })}
                />
              </div>
              </>}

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
