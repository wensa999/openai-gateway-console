import { useMemo, useState, type Dispatch, type SetStateAction } from "react"
import { Activity, Boxes, ChevronDown, Pencil, Plus, Search, Trash2 } from "lucide-react"
import { CopyUpstreamKey } from "@/components/home/CopyUpstreamKey"

import { PanelCard } from "@/components/home/PanelCard"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

type OriginsPanelProps = {
  p: ReturnType<typeof useHome>
  search: string
  setSearch: (value: string) => void
  keyExpanded: Record<string, boolean>
  setKeyExpanded: Dispatch<SetStateAction<Record<string, boolean>>>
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
      title={title}
      disabled={disabled}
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

const KEY_PREVIEW_COUNT = 5

export function OriginsPanel({ p, search, setSearch, keyExpanded, setKeyExpanded }: OriginsPanelProps) {
  const [open, setOpen] = useState(true)
  const [probeOpenId, setProbeOpenId] = useState("")
  const keyword = search.trim().toLowerCase()
  const filtered = p.origins.filter((row) => `${row.name} ${row.base_url}`.toLowerCase().includes(keyword))
  const { keyRows } = p
  const keysByOrigin = useMemo(() => {
    const groups = new Map<string, typeof keyRows>()
    for (const key of keyRows) {
      const pool = groups.get(key.originId)
      if (pool) pool.push(key)
      else groups.set(key.originId, [key])
    }
    return groups
  }, [keyRows])
  const liveByOrigin = useMemo(() => new Map(p.liveOrigins.map((row) => [row.id, row])), [p.liveOrigins])

  return (
    <PanelCard
      eyebrow="UPSTREAM"
      title="上游与密钥"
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
          <Button type="button" size="sm" onClick={p.openOriginCreate}>
            <Plus className="mr-1 h-3.5 w-3.5" />
            添加上游
          </Button>
        </>
      }
    >
      {!open ? null : p.origins.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-sm border border-dashed border-border bg-background px-4 py-10 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-sm bg-primary/10 font-mono text-sm font-bold text-primary">
            API
          </div>
          <p className="text-sm text-muted-foreground">
            还没有上游。先填一个 OpenAI 兼容地址，再把密钥粘进来。
          </p>
          <Button type="button" variant="outline" size="sm" onClick={p.openOriginCreate}>
            添加上游
          </Button>
        </div>
      ) : (
        <div className={cn("grid grid-cols-1 items-start gap-3", filtered.length > 1 && "xl:grid-cols-2")}>
          {(p.origins.length > 3 || keyword) && <label className="relative col-span-full block">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input type="search" aria-label="搜索上游" placeholder="搜索上游名称或地址" value={search} onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-muted/70 pl-9 pr-3 text-[13px] placeholder:text-muted-foreground focus:border-primary focus:outline-none" />
          </label>}
          {!filtered.length && <p className="py-6 text-center text-sm text-muted-foreground">未找到匹配的上游</p>}
          {filtered.map((originRow) => {
            const originKeys = keysByOrigin.get(originRow.id) ?? []
            const enabledKeys = originKeys.filter((row) => row.enabled)
            const live = liveByOrigin.get(originRow.id)
            const cursorIndex = p.settings.key_rotation && live ? live.cursorIndex : 0
            const cursorKey = originRow.enabled ? enabledKeys[cursorIndex] : undefined
            // 优先用全链路统计；状态还没回来时退回到当前链路的节点数
            const nodeCount =
              live && typeof live.nodeCount === "number"
                ? live.nodeCount
                : p.nodes.filter((row) => row.originId === originRow.id).length
            const probe = p.probeResults[originRow.id]
            const keysExpanded = keyExpanded[originRow.id] ?? originKeys.length <= KEY_PREVIEW_COUNT
            const keyListId = `origin-keys-${originRow.id}`
            const lampState = !originRow.enabled
              ? "off"
              : enabledKeys.length === 0
                ? "degraded"
                : probe && !probe.ok
                  ? "degraded"
                  : "online"

            return (
              <article
                key={originRow.id}
                className="min-w-0 rounded-xl border border-border p-3 hover:border-primary/30"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={cn(
                        "h-2 w-2 shrink-0 rounded-full",
                        lampState === "online"
                          ? "bg-positive ring-[3px] ring-positive/10"
                          : lampState === "degraded"
                            ? "bg-warning"
                            : "bg-muted-foreground",
                      )}
                    />
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-[15px] font-semibold text-foreground" title={originRow.name}>
                        {originRow.name}
                      </h3>
                      <p className="truncate font-mono text-xs text-muted-foreground" title={originRow.base_url}>{originRow.base_url}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Toggle
                      checked={originRow.enabled}
                      label="启用上游"
                      title={originRow.enabled ? "停用上游，保留各把密钥的开关" : "恢复上游，按各把密钥的开关生效"}
                      onToggle={() => void p.toggleOrigin(originRow.id, !originRow.enabled)}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      onClick={() => { if (window.confirm(`删除上游「${originRow.name}」及其密钥、关联节点？`)) void p.removeOrigin(originRow.id) }}
                      aria-label="删除上游"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">密钥 {originKeys.length} · 节点 {nodeCount} · {originRow.timeout_sec}s</span>
                  {originRow.enabled && originKeys.length > 0 && enabledKeys.length === 0 ? (
                    <>
                      <Badge variant="outline" className="border-destructive/40 font-mono text-xs text-destructive">
                        密钥全关
                      </Badge>
                      <button
                        type="button"
                        className="font-mono text-xs text-primary underline-offset-2 hover:underline"
                        onClick={() => void p.enableOriginKeys(originRow.id)}
                      >
                        全部启用
                      </button>
                    </>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="ml-auto h-7 px-1.5 text-xs text-primary"
                    disabled={!originRow.enabled || p.probingId === originRow.id || !enabledKeys.length}
                    onClick={() => void p.probeOrigin(originRow.id)}
                  >
                    <Activity className="mr-1 h-3 w-3" />
                    {p.probingId === originRow.id ? "测活中…" : "测活"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-1.5 text-xs text-primary"
                    onClick={() => p.setModelDrawerOriginId(originRow.id)}
                  >
                    <Boxes className="mr-1 h-3 w-3" />
                    模型
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-1.5 text-xs text-primary"
                    onClick={() => p.openOriginEditor(originRow.id)}
                  >
                    <Pencil className="mr-1 h-3 w-3" />
                    编辑
                  </Button>
                </div>

                {originRow.auto_remove_exhausted && (
                  <p className="mt-1 text-xs text-warning">额度用尽自动移除密钥 · 已开启</p>
                )}
                {probe ? (
                  <div className="mt-2">
                    <button
                      type="button"
                      aria-expanded={probeOpenId === originRow.id}
                      onClick={() => setProbeOpenId((prev) => (prev === originRow.id ? "" : originRow.id))}
                      className={cn(
                        "w-full rounded-sm border px-2 py-1 text-left font-mono text-xs transition-colors",
                        probe.ok
                          ? "border-primary/40 bg-primary/5 text-primary"
                          : "border-destructive/40 bg-destructive/5 text-destructive",
                      )}
                    >
                      {probe.summary.total === 0
                        ? "没有启用的密钥"
                        : `测了 ${probe.summary.total} 把启用的 · ${probe.summary.ok} 通 ${probe.summary.failed} 败${
                            probe.summary.fastestMs ? ` · 最快 ${probe.summary.fastestMs}ms` : ""
                          }`}
                      {probe.truncated ? ` · 仅测前 ${probe.summary.probed} 把` : ""}
                      {!probe.truncated && originKeys.length > probe.summary.total
                        ? ` · 共 ${originKeys.length} 把，关着的没测`
                        : ""}
                      <span className="ml-1 text-muted-foreground">
                        {probeOpenId === originRow.id ? "收起明细" : "看明细"}
                      </span>
                    </button>

                    {probeOpenId === originRow.id ? (
                      <div className="mt-1 space-y-1">
                        {probe.keys.length === 0 ? (
                          <p className="rounded-sm border border-dashed border-border px-2 py-1.5 font-mono text-xs text-muted-foreground">
                            该上游没有可测的启用密钥
                          </p>
                        ) : (
                          probe.keys.map((item) => (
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
                        {probe.keys.some((item) => !item.ok && item.error) ? (
                          <p className="break-all font-mono text-xs text-destructive">
                            {probe.keys.find((item) => !item.ok && item.error)?.error}
                          </p>
                        ) : null}
                        <p className="font-mono text-xs text-muted-foreground">
                          可用模型 {probe.modelCount} 个
                          {probe.modelsNote ? ` · ${probe.modelsNote}` : ""}
                        </p>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {!originRow.enabled ? (
                  <p className="mt-2 rounded-sm border border-dashed border-border bg-background px-2 py-1 font-mono text-xs text-muted-foreground">
                    上游已停用，不参与调度。恢复后沿用各把密钥的开关。
                  </p>
                ) : null}
                {originKeys.length === 0 ? (
                  <p className="mt-2 rounded-sm border border-dashed border-border bg-background px-2 py-2 text-center font-mono text-xs text-muted-foreground">
                    暂无密钥 · 点击「编辑」追加密钥
                  </p>
                ) : (
                  <div className="mt-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-muted-foreground">
                        密钥池 · {enabledKeys.length}/{originKeys.length} 启用
                      </span>
                      <button
                        type="button"
                        aria-expanded={keysExpanded}
                        aria-controls={keyListId}
                        onClick={() => setKeyExpanded((prev) => ({ ...prev, [originRow.id]: !keysExpanded }))}
                        className="inline-flex items-center gap-1 rounded-sm border border-border px-2 py-1 font-mono text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary"
                      >
                        {keysExpanded ? "收起" : `展开 ${originKeys.length} 把`}
                        <ChevronDown
                          className={cn("h-3.5 w-3.5 transition-transform", keysExpanded && "rotate-180")}
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                    <div
                      id={keyListId}
                      hidden={!keysExpanded}
                      className="mt-1.5 space-y-1"
                    >
                      {keysExpanded && originKeys.map((keyRow) => (
                        <div
                          key={keyRow.id}
                          className={cn(
                            "flex flex-wrap items-center justify-between gap-1 rounded-sm border border-transparent px-2 py-1",
                            keyRow.id === cursorKey?.id ? "bg-primary/[0.06]" : "bg-muted",
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate font-mono text-xs text-foreground">{keyRow.masked}</span>
                            <CopyUpstreamKey row={keyRow} flash={p.flash} />
                            {enabledKeys.length > 1 && keyRow.id === cursorKey?.id ? (
                              <span className="shrink-0 rounded-md bg-primary/10 px-1.5 text-xs text-primary">
                                {p.settings.key_rotation ? "下一把" : "首选"}
                              </span>
                            ) : null}
                            {keyRow.fail_count > 0 ? (
                              <span className="shrink-0 font-mono text-xs text-destructive">
                                失败 {keyRow.fail_count}
                              </span>
                            ) : null}
                          </div>
                          <div className="ml-auto flex shrink-0 items-center gap-2">
                            <span className="text-xs text-muted-foreground">{keyRow.req_count} 次</span>
                            <Toggle
                              checked={keyRow.enabled}
                              label="启用密钥"
                              disabled={!originRow.enabled}
                              onToggle={() => void p.toggleKey(keyRow.id, !keyRow.enabled)}
                            />
                            <button
                              type="button"
                              className="grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                              onClick={() => { if (window.confirm(`确认删除密钥 ${keyRow.masked}？`)) void p.removeKey(keyRow.id) }}
                              aria-label="删除密钥"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}
    </PanelCard>
  )
}
