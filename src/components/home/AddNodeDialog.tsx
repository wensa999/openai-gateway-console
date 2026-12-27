import { useState } from "react"
import { Loader2, RefreshCw } from "lucide-react"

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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { useHome } from "@/pages/Home/useHome"

type AddNodeDialogProps = { p: ReturnType<typeof useHome> }

export function AddNodeDialog({ p }: AddNodeDialogProps) {
  const [originId, setOriginId] = useState("")
  const [model, setModel] = useState("")
  const [submitting, setSubmitting] = useState(false)

  const selectedOriginId = originId || p.origins[0]?.id || ""
  const probe = selectedOriginId ? p.probeResults[selectedOriginId] : undefined
  const fetchedModels = probe?.models || []

  const handleSubmit = async () => {
    if (!selectedOriginId || !model.trim()) return
    setSubmitting(true)
    await p.addNode({ originId: selectedOriginId, model: model.trim() })
    setSubmitting(false)
  }

  return (
    <Dialog open={p.nodeDialogOpen} onOpenChange={p.setNodeDialogOpen}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">NEW NODE</p>
          <DialogTitle className="font-display">添加调用节点</DialogTitle>
          <DialogDescription>
            先选上游，再从已拉取的模型里挑；取不到列表时也可以手输任意模型名。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">上游</span>
            <Select value={selectedOriginId} onValueChange={setOriginId}>
              <SelectTrigger aria-label="上游">
                <SelectValue placeholder="选择上游" />
              </SelectTrigger>
              <SelectContent>
                {p.origins.map((originRow) => (
                  <SelectItem key={originRow.id} value={originRow.id}>
                    {originRow.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="node-model" className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                模型名
              </label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 font-mono text-xs text-primary"
                disabled={p.probingId === selectedOriginId || !p.origins.some((row) => row.id === selectedOriginId && row.enabled)
                  || !p.keyRows.some((row) => row.originId === selectedOriginId && row.enabled)}
                onClick={() => void p.probeOrigin(selectedOriginId)}
              >
                {p.probingId === selectedOriginId ? (
                  <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                ) : (
                  <RefreshCw className="mr-1 h-3 w-3" />
                )}
                拉取模型
              </Button>
            </div>
            <Input
              id="node-model"
              value={model}
              onChange={(event) => setModel(event.target.value)}
              placeholder={fetchedModels.length ? "从下方标签选择，或直接输入" : "例如 gpt-4o-mini"}
              className="font-mono"
              list="node-model-options"
            />
            <datalist id="node-model-options">
              {fetchedModels.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
            {fetchedModels.length ? (
              <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                {fetchedModels.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setModel(item)}
                    className="max-w-full break-all rounded-sm border border-border bg-background px-2 py-1 font-mono text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary"
                  >
                    {item}
                  </button>
                ))}
              </div>
            ) : (
              <p className="font-mono text-xs text-muted-foreground">
                还没拉取模型列表，可直接手填任意模型名。
              </p>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => p.setNodeDialogOpen(false)}>
            取消
          </Button>
          <Button
            type="button"
            disabled={submitting || !selectedOriginId || !model.trim()}
            onClick={() => void handleSubmit()}
          >
            {submitting ? "加入中…" : "加入链路"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
