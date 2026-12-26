import { useState } from "react"
import { Input } from "@/components/ui/input"

type Props = {
  id: string
  label: string
  value: number
  min: number
  max: number
  step?: number
  onSave: (value: number) => Promise<boolean>
}

// 只在编辑期间保留草稿。失焦后显示服务器确认值，导入、刷新、保存失败都不留过期数字。
export function SettingNumber({ id, label, value, min, max, step = 1, onSave }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  return (
    <div className="space-y-1">
      <label className="text-xs text-muted-foreground" htmlFor={id}>{label}</label>
      <Input id={id} type="number" min={min} max={max} step={step} className="h-9 bg-card font-mono text-sm"
        value={draft ?? value} disabled={saving} onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur() }}
        onBlur={async (e) => {
          if (draft === null) return
          const next = e.currentTarget.valueAsNumber
          if (!e.currentTarget.validity.valid || !Number.isFinite(next) || next === value) {
            setDraft(null)
            return
          }
          setSaving(true)
          try { await onSave(next) } finally { setDraft(null); setSaving(false) }
        }} />
    </div>
  )
}
