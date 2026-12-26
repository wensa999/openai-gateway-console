import { useState } from "react"
import { ShieldAlert } from "lucide-react"
import { PanelCard } from "./PanelCard"
import { SettingNumber } from "./SettingNumber"
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

const fields = [
  { name: "failed_threshold", label: "连续失败次数", max: 50 },
  { name: "base_ban_sec", label: "首次封禁（秒）", max: 86400 },
  { name: "ban_multiplier", label: "递增倍数", max: 10 },
  { name: "max_ban_sec", label: "封禁上限（秒）", max: 86400 },
  { name: "cooldown_sec", label: "失败后冷却（秒）", max: 3600 },
] as const

export function BanPolicyPanel({ p }: { p: ReturnType<typeof useHome> }) {
  const [open, setOpen] = useState(true)
  const s = p.settings
  return (
    <PanelCard eyebrow="POLICY" title="智能封禁策略" aside={
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="rounded-sm border border-border px-2 py-1 text-xs text-muted-foreground hover:border-primary hover:text-primary">
        {open ? "收起" : "展开"}
      </button>
    }>
      <div className="space-y-4">
        {open && <>
          <div className="grid grid-cols-2 gap-3">
            {fields.map(({ name, label, max }) => <SettingNumber key={name} id={`policy-${name}`} label={label}
              min={1} max={max} step={name === "ban_multiplier" ? 0.5 : 1} value={s[name]}
              onSave={(value) => p.saveSettings({ [name]: value })} />)}
          </div>
          <div className="flex items-center justify-between gap-2 rounded-sm bg-muted px-3 py-2.5 text-[13px]">
            成功后清零连续失败与封禁次数
            <button type="button" role="switch" aria-checked={s.reset_on_success} aria-label="成功重置失败计数"
              onClick={() => void p.saveSettings({ reset_on_success: !s.reset_on_success })}
              className={cn("relative h-5 w-9 shrink-0 rounded-full border transition-colors", s.reset_on_success && "bg-primary")}>
              <span className={cn("absolute top-0.5 size-3.5 rounded-full transition-all",
                s.reset_on_success ? "left-[18px] bg-primary-foreground" : "left-0.5 bg-muted-foreground")} />
            </button>
          </div>
        </>}
        <p className="flex items-start gap-2 rounded-md bg-primary/5 p-3 text-xs leading-relaxed text-muted-foreground">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-primary" />
          连续失败 {s.failed_threshold} 次后封禁 {s.base_ban_sec} 秒，后续时长按 {s.ban_multiplier} 倍递增，最多 {s.max_ban_sec} 秒。未达阈值时先冷却 {s.cooldown_sec} 秒。
        </p>
      </div>
    </PanelCard>
  )
}
