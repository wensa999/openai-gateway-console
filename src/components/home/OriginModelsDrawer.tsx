import { useEffect, useMemo, useRef, useState } from "react"
import { Activity, Check, Loader2, Plus, RefreshCw, Search } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { request } from "@/lib/gatewayApi"
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

type ModelResult = { ok: boolean; elapsedMs: number; status: number; error: string }
const BATCH_LIMIT = 20

type OriginModelsDrawerProps = { p: ReturnType<typeof useHome> }

export function OriginModelsDrawer({ p }: OriginModelsDrawerProps) {
  const originId = p.modelDrawerOriginId
  const origin = p.origins.find((row) => row.id === originId) || null
  const probe = originId ? p.probeResults[originId] : undefined
  const fetchedModels = probe?.models

  const [selected, setSelected] = useState<string[]>([])
  const [joining, setJoining] = useState(false)
  const [manualModels, setManualModels] = useState<string[]>([])
  const [manualDraft, setManualDraft] = useState("")
  const [search, setSearch] = useState("")
  const [confirm, setConfirm] = useState<string[]>([])
  const [running, setRunning] = useState("")
  const [results, setResults] = useState(new Map<string, ModelResult>())
  const [progress, setProgress] = useState("")
  const active = useRef<AbortController | null>(null)
  const confirmation = useRef<HTMLDivElement>(null)
  useEffect(() => () => active.current?.abort(), [])
  useEffect(() => {
    if (confirm.length) confirmation.current?.scrollIntoView({ block: "nearest" })
  }, [confirm])

  const enabledKeys = p.keyRows.filter((row) => row.originId === originId && row.enabled)
  const key = probe?.modelsKeyId ? enabledKeys.find((row) => row.id === probe.modelsKeyId) : enabledKeys[0]
  const locked = Boolean(running || confirm.length || joining || p.probingId === originId)
  const canProbe = origin?.enabled && key && !locked

  const runProbes = async () => {
    if (!key || !confirm.length || active.current) return
    const controller = new AbortController()
    active.current = controller
    setConfirm([])
    setResults((prev) => {
      const next = new Map(prev)
      for (const model of confirm) next.delete(model)
      return next
    })
    let done = 0
    let passed = 0
    try {
      for (const model of confirm) {
        if (controller.signal.aborted) break
        setRunning(model)
        setProgress(`正在测活 ${done + 1}/${confirm.length} · ${model}`)
        let result: ModelResult
        try {
          result = await request<ModelResult>(`/api/gw/origins/${originId}/models/probe`, {
            method: "POST", body: JSON.stringify({ model, keyId: key.id }),
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
          })
        } catch (err) {
          if (controller.signal.aborted) break
          result = { ok: false, status: 0, elapsedMs: 0, error: err instanceof Error ? err.message : "测活失败" }
        }
        if (controller.signal.aborted) break
        setResults((prev) => new Map(prev).set(model, result))
        done++
        if (result.ok) passed++
        // 管理接口故障、密钥失效或限流时停止排队，不重复提交。
        if (!result.status || [401, 429].includes(result.status)) break
      }
      setProgress(`${done === confirm.length ? "测活完成" : "测活已停止"} · ${passed} 成功 / ${done - passed} 失败${done < confirm.length ? ` / ${confirm.length - done} 未完成` : ""}`)
    } finally {
      active.current = null
      setRunning("")
    }
  }

  const allModels = useMemo(() => {
    return [...new Set([...(fetchedModels ?? []), ...manualModels, ...selected])]
  }, [fetchedModels, manualModels, selected])

  const keyword = search.trim().toLowerCase()
  const visibleModels = keyword
    ? allModels.filter((model) => model.toLowerCase().includes(keyword))
    : allModels

  const toggleModel = (model: string) => {
    setSelected((prev) => (prev.includes(model) ? prev.filter((row) => row !== model) : [...prev, model]))
  }

  const addManual = () => {
    const value = manualDraft.trim()
    if (!value) return
    setManualModels((prev) => (prev.includes(value) ? prev : [...prev, value]))
    setSelected((prev) => (prev.includes(value) ? prev : [...prev, value]))
    setManualDraft("")
  }

  const handleJoin = async () => {
    if (!originId || !selected.length || joining) return
    setJoining(true)
    try {
      if (await p.addNodesFromModels(originId, selected)) p.setModelDrawerOriginId("")
    } finally {
      setJoining(false)
    }
  }

  return (
    <Dialog
      open={Boolean(originId)}
      onOpenChange={(open) => {
        if (!open) p.setModelDrawerOriginId("")
      }}
    >
      <DialogContent className="max-h-[82vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">UPSTREAM MODELS</p>
          <DialogTitle className="break-all font-display">{origin ? origin.name : "上游模型"}</DialogTitle>
          <DialogDescription className="break-words">
            选中的模型将加入「{p.activeChain?.name ?? "未选择链路"}」，已存在的同一上游、同名模型会跳过。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={locked || !origin?.enabled || !enabledKeys.length}
              onClick={() => {
                setResults(new Map())
                setProgress("")
                void p.probeOrigin(originId)
              }}
            >
              {p.probingId === originId ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              )}
              拉取模型列表
            </Button>
            <span className="font-mono text-xs text-muted-foreground">
              {probe ? `${probe.modelCount} 个模型 · ${probe.elapsedMs}ms` : "还没有拉取"}
            </span>
            <span className="ml-auto rounded-sm bg-primary/10 px-2 py-1 font-mono text-xs text-primary">
              已选 {selected.length}
            </span>
          </div>

          {probe && !probe.ok ? (
            <p className="rounded-sm border border-destructive/40 bg-destructive/5 px-2.5 py-2 font-mono text-xs text-destructive">
              拉取失败：{probe.error || `HTTP ${probe.status}`}
            </p>
          ) : null}

          {probe && probe.ok && probe.modelsNote ? (
            <p className="font-mono text-xs text-muted-foreground">{probe.modelsNote}</p>
          ) : null}

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setConfirm(selected)}
                disabled={!canProbe || !selected.length || selected.length > BATCH_LIMIT}>
                <Activity /> 测活所选（{selected.length}）
              </Button>
              {running && <Button type="button" variant="ghost" size="sm" onClick={() => active.current?.abort()}>停止测活</Button>}
              <span className="text-xs text-muted-foreground">仅测对话接口 · 可能计费</span>
            </div>
            {!origin?.enabled || !key ? (
              <p className="text-xs text-muted-foreground">请启用上游和密钥，或重新拉取模型列表后测活。</p>
            ) : selected.length > BATCH_LIMIT ? (
              <p className="text-xs text-destructive">一次最多测活 {BATCH_LIMIT} 个模型，请减少选择。</p>
            ) : null}
            {confirm.length ? (
              <div ref={confirmation} className="space-y-2 rounded-sm border border-primary/40 bg-primary/5 p-3 text-xs">
                <p className="leading-relaxed">将用密钥 {key?.masked} 逐个发送 {confirm.length} 次简短对话，可能产生上游费用。不会加入链路或自动重试。</p>
                <p className="max-h-16 overflow-y-auto break-all font-mono">{confirm.join("、")}</p>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm([])}>取消测活</Button>
                  <Button type="button" size="sm" disabled={!origin?.enabled || !key} onClick={() => void runProbes()}>确认测活</Button>
                </div>
              </div>
            ) : <p role="status" className="break-all text-xs text-muted-foreground empty:hidden">{progress}</p>}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="搜索模型名"
                className="pl-8 font-mono text-xs"
              />
            </div>

            <div className="max-h-64 divide-y divide-border overflow-y-auto rounded-sm border border-border bg-background px-2">
              {visibleModels.length === 0 ? (
                <p className="px-1 py-2 text-xs text-muted-foreground">
                  {allModels.length === 0
                    ? "点「拉取模型列表」获取上游模型，或在下方手填模型名。"
                    : "没有匹配的模型。"}
                </p>
              ) : (
                visibleModels.map((model) => {
                  const picked = selected.includes(model)
                  const result = results.get(model)
                  return (
                    <div key={model} className="flex items-center gap-2 py-1.5">
                      <div className="min-w-0 flex-1">
                        <button type="button" aria-pressed={picked} disabled={locked} onClick={() => toggleModel(model)}
                          className={cn("flex w-full items-center gap-2 rounded-sm px-1 py-1.5 text-left font-mono text-xs hover:text-primary",
                            picked && "bg-primary/10 text-primary")}>
                          <span className={cn("grid size-4 shrink-0 place-items-center rounded-sm border", picked && "border-primary")}>
                            {picked && <Check className="size-3" />}
                          </span>
                          <span className="min-w-0 break-all">{model}</span>
                        </button>
                        {result && running !== model && (
                          <p className={cn("break-all pl-1 text-xs", result.ok ? "text-primary" : "text-destructive")}>
                            {result.ok ? "可用" : result.error || "测活失败"}
                            {result.status > 0 && ` · HTTP ${result.status}`} · {result.elapsedMs}ms
                          </p>
                        )}
                      </div>
                      <Button type="button" size="sm" variant="ghost" className="shrink-0 px-2" disabled={!canProbe}
                        aria-label={`测活模型：${model}`} onClick={() => setConfirm([model])}>
                        {running === model ? <Loader2 className="animate-spin" /> : <Activity />} 测活
                      </Button>
                    </div>
                  )
                })
              )}
            </div>

            <div className="flex items-center gap-2">
              <Input
                value={manualDraft}
                disabled={locked}
                maxLength={200}
                onChange={(event) => setManualDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") addManual()
                }}
                placeholder="手填模型名，回车加入"
                className="font-mono text-xs"
              />
              <Button type="button" variant="outline" size="sm" className="shrink-0" disabled={locked} onClick={addManual}>
                <Plus className="mr-1 h-3.5 w-3.5" />
                添加
              </Button>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => p.setModelDrawerOriginId("")}>
            {running ? "停止并关闭" : "取消"}
          </Button>
          <Button type="button" disabled={!p.activeChainId || !selected.length || locked} onClick={() => void handleJoin()}>
            {joining ? "加入中…" : `加入调用链（${selected.length}）`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
