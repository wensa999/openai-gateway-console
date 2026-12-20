import { useState } from "react"
import { ShieldAlert } from "lucide-react"

import { PanelCard } from "@/components/home/PanelCard"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import type { useHome } from "@/pages/Home/useHome"

type BanPolicyPanelProps = { p: ReturnType<typeof useHome> }

function humanDuration(seconds: number) {
  if (seconds < 60) return `${Math.round(seconds)} 秒`
  const minutes = seconds / 60
  if (Number.isInteger(minutes)) return `${minutes} 分钟`
  return `${minutes.toFixed(1)} 分钟`
}

function Toggle({
  checked,
  onToggle,
  label,
}: {
  checked: boolean
  onToggle: () => void
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      className={cn(
        "relative h-5 w-9 shrink-0 rounded-full border border-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        checked ? "bg-primary" : "bg-background",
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

export function BanPolicyPanel({ p }: BanPolicyPanelProps) {
  const [open, setOpen] = useState(true)
  const [thresholdDraft, setThresholdDraft] = useState(String(p.settings.failed_threshold))
  const [baseDraft, setBaseDraft] = useState(String(p.settings.base_ban_sec))
  const [multDraft, setMultDraft] = useState(String(p.settings.ban_multiplier))
  const [maxDraft, setMaxDraft] = useState(String(p.settings.max_ban_sec))
  const [cooldownDraft, setCooldownDraft] = useState(String(p.settings.cooldown_sec))

  const summaryText = `连续失败 ${Math.max(1, Number(thresholdDraft) || 3)} 次封 ${humanDuration(
    Math.max(1, Number(baseDraft) || 60),
  )}，再犯翻倍，最长 ${humanDuration(Math.max(1, Number(maxDraft) || 1800))}；未到封禁前的失败先冷却 ${humanDuration(
    Math.max(1, Number(cooldownDraft) || 15),
  )}`

  return (
    <PanelCard
      eyebrow="POLICY"
      title="智能封禁策略"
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
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-mono text-xs text-muted-foreground" htmlFor="policy-threshold">
                失败几次触发封禁
              </label>
              <Input
                id="policy-threshold"
                type="number"
                min={1}
                max={50}
                className="h-8 font-mono text-xs"
                value={thresholdDraft}
                onChange={(event) => setThresholdDraft(event.target.value)}
                onBlur={() =>
                  void p.saveSettings({ failed_threshold: Math.max(1, Number(thresholdDraft) || 3) })
                }
              />
            </div>
            <div className="space-y-1">
              <label className="font-mono text-xs text-muted-foreground" htmlFor="policy-base">
                首次封禁（秒）
              </label>
              <Input
                id="policy-base"
                type="number"
                min={1}
                max={86400}
                className="h-8 font-mono text-xs"
                value={baseDraft}
                onChange={(event) => setBaseDraft(event.target.value)}
                onBlur={() => void p.saveSettings({ base_ban_sec: Math.max(1, Number(baseDraft) || 60) })}
              />
            </div>
            <div className="space-y-1">
              <label className="font-mono text-xs text-muted-foreground" htmlFor="policy-mult">
                递增倍数
              </label>
              <Input
                id="policy-mult"
                type="number"
                min={1}
                max={10}
                step={0.5}
                className="h-8 font-mono text-xs"
                value={multDraft}
                onChange={(event) => setMultDraft(event.target.value)}
                onBlur={() => void p.saveSettings({ ban_multiplier: Math.max(1, Number(multDraft) || 2) })}
              />
            </div>
            <div className="space-y-1">
              <label className="font-mono text-xs text-muted-foreground" htmlFor="policy-max">
                封禁上限（秒）
              </label>
              <Input
                id="policy-max"
                type="number"
                min={1}
                max={86400}
                className="h-8 font-mono text-xs"
                value={maxDraft}
                onChange={(event) => setMaxDraft(event.target.value)}
                onBlur={() => void p.saveSettings({ max_ban_sec: Math.max(1, Number(maxDraft) || 1800) })}
              />
            </div>
            <div className="space-y-1">
              <label className="font-mono text-xs text-muted-foreground" htmlFor="policy-cooldown">
                失败后冷却（秒）
              </label>
              <Input
                id="policy-cooldown"
                type="number"
                min={1}
                max={3600}
                className="h-8 font-mono text-xs"
                value={cooldownDraft}
                onChange={(event) => setCooldownDraft(event.target.value)}
                onBlur={() => void p.saveSettings({ cooldown_sec: Math.max(1, Number(cooldownDraft) || 15) })}
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-sm border border-border bg-background px-2.5 py-2">
            <span className="text-xs text-muted-foreground">成功一次后清零连续失败与封禁次数</span>
            <Toggle
              checked={p.settings.reset_on_success}
              label="成功重置失败计数"
              onToggle={() => void p.saveSettings({ reset_on_success: !p.settings.reset_on_success })}
            />
          </div>

          <p className="flex items-start gap-2 rounded-sm border border-dashed border-primary/40 bg-card px-2.5 py-2 text-xs leading-relaxed text-card-foreground">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            {summaryText}；冷却和封禁都会到点自动恢复，成功后连续失败与封禁次数归零。
          </p>
        </div>
      ) : (
        <p className="font-mono text-xs text-muted-foreground">{summaryText}</p>
      )}
    </PanelCard>
  )
}
