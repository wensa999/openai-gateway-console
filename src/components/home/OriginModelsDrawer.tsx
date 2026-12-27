import { useMemo, useState } from "react"
import { Check, Loader2, Plus, RefreshCw, Search } from "lucide-react"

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
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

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

  const allModels = useMemo(() => {
    const merged = [...(fetchedModels ?? [])]
    for (const model of manualModels) {
      if (!merged.includes(model)) merged.push(model)
    }
    return merged
  }, [fetchedModels, manualModels])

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
              disabled={p.probingId === originId || !origin?.enabled || !p.keyRows.some((row) => row.originId === originId && row.enabled)}
              onClick={() => void p.probeOrigin(originId)}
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
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="搜索模型名"
                className="pl-8 font-mono text-xs"
              />
            </div>

            <div className="flex max-h-56 flex-wrap gap-1.5 overflow-y-auto rounded-sm border border-dashed border-border bg-background p-2">
              {visibleModels.length === 0 ? (
                <p className="px-1 py-2 text-xs text-muted-foreground">
                  {allModels.length === 0
                    ? "点「拉取模型列表」获取上游模型，或在下方手填模型名。"
                    : "没有匹配的模型。"}
                </p>
              ) : (
                visibleModels.map((model) => {
                  const picked = selected.includes(model)
                  return (
                    <button
                      key={model}
                      type="button"
                      aria-pressed={picked}
                      onClick={() => toggleModel(model)}
                      className={cn(
                        "flex max-w-full items-center gap-1 break-all rounded-sm border px-2 py-1 font-mono text-xs transition-colors",
                        picked
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-muted-foreground hover:border-primary hover:text-primary",
                      )}
                    >
                      {picked ? <Check className="h-3 w-3" /> : null}
                      {model}
                    </button>
                  )
                })
              )}
            </div>

            <div className="flex items-center gap-2">
              <Input
                value={manualDraft}
                onChange={(event) => setManualDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") addManual()
                }}
                placeholder="手填模型名，回车加入"
                className="font-mono text-xs"
              />
              <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={addManual}>
                <Plus className="mr-1 h-3.5 w-3.5" />
                添加
              </Button>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => p.setModelDrawerOriginId("")}>
            取消
          </Button>
          <Button type="button" disabled={!p.activeChainId || !selected.length || joining} onClick={() => void handleJoin()}>
            {joining ? "加入中…" : `加入调用链（${selected.length}）`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
