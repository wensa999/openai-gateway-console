import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { ArrowRight, KeyRound, Loader2, ShieldCheck } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { clearAdminToken, getAdminToken, setAdminToken } from "@/lib/adminAuth"
import { ApiError, dashboardPath, request } from "@/lib/gatewayApi"
import type { Dashboard } from "@/pages/Home/useHome"

type Gate = { status: "checking" | "locked" | "error" } | { status: "setup"; minLength: number } | { status: "ready"; initial: Dashboard | null }

// 成功的首屏请求已通过管理口令校验，复用响应，不再额外请求 status 和 state。
async function enter(token: string): Promise<Gate> {
  try {
    const initial = await request<Dashboard>(dashboardPath(), {}, token)
    if (!Array.isArray(initial.chains) || !Array.isArray(initial.keys) || !Array.isArray(initial.nodes) ||
        !Array.isArray(initial.origins) || !initial.summary || !initial.settings) throw new Error("管理台数据不完整，请重新加载")
    return { status: "ready", initial }
  } catch (err) {
    if (!(err instanceof ApiError)) throw err
    if (err.status === 401) {
      return err.code === "admin_setup_required" ? { status: "setup", minLength: err.minLength } : { status: "locked" }
    }
    if (err.status !== 404) throw err
    // 兼容没有聚合接口的本地 PocketBase 和旧版 Worker。
    try {
      await request("/api/gw/state", {}, token)
      return { status: "ready", initial: null }
    } catch (legacy) {
      if (!(legacy instanceof ApiError) || legacy.status !== 401) throw legacy
      return legacy.code === "admin_setup_required" ? { status: "setup", minLength: 6 } : { status: "locked" }
    }
  }
}

export function AdminGate({ children }: { children: (initial: Dashboard | null) => ReactNode }) {
  const [gate, setGate] = useState<Gate>({ status: "checking" })
  const [token, setToken] = useState("")
  const [confirm, setConfirm] = useState("")
  const [message, setMessage] = useState("")
  const [submitting, setSubmitting] = useState(false)

  const startup = useRef<Promise<Gate> | null>(null)
  useEffect(() => {
    let alive = true
    startup.current ??= enter(getAdminToken())
    void startup.current.then((next) => {
      if (!alive) return
      startup.current = null
      if (next.status !== "ready") clearAdminToken()
      setGate(next)
    }).catch((err) => {
      if (!alive) return
      startup.current = null
      setGate({ status: "error" })
      setMessage(err instanceof Error ? err.message : "管理接口连接失败")
    })
    return () => { alive = false }
  }, [])

  if (gate.status === "ready") return <>{children(gate.initial)}</>
  const isSetup = gate.status === "setup"
  const minLength = isSetup ? gate.minLength : 1

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = token.trim()
    if (submitting || !value) return
    if (value.length < minLength) return setMessage(`口令至少 ${minLength} 位`)
    if (isSetup && token !== confirm) return setMessage("两次输入的口令不一致")
    setSubmitting(true)
    setMessage("")
    try {
      if (isSetup) {
        await request("/api/gw/auth/setup", { method: "POST", body: JSON.stringify({ token: value }) })
        setGate({ status: "locked" })
      }
      const next = await enter(value)
      if (next.status === "ready") {
        setAdminToken(value)
        setToken("")
        setConfirm("")
      } else setMessage("口令不正确，请重新输入")
      setGate(next)
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "验证失败，请稍后重试")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="gate-surface relative isolate grid min-h-dvh place-items-center overflow-hidden px-5 py-10">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[38vh] min-h-[200px] max-h-[480px] overflow-hidden sm:h-[52vh] sm:min-h-[280px]">
        <span className="absolute right-[9%] top-[12%] aspect-square w-[min(17vw,10rem)] rounded-full bg-seal/[.11] shadow-[0_0_0_1px_hsl(var(--gold)/.12)]" />
        <svg viewBox="0 0 1440 360" preserveAspectRatio="xMidYMax slice" className="h-full w-full">
          <path className="gate-ridge-1" d="M0 310Q54 274 94 238L120 220Q154 237 178 248L224 262Q292 206 334 151L360 132Q408 169 444 215L486 234Q558 228 590 198L616 184Q686 222 720 259L760 276Q827 225 873 176L900 156Q958 195 991 226L1024 242Q1083 208 1127 192L1148 180Q1212 212 1254 248L1290 266Q1370 237 1440 204V360H0Z" />
          <path className="gate-ridge-2" d="M0 342Q98 322 160 282L188 270Q250 278 320 310Q402 285 446 246L472 232Q550 266 640 296Q724 278 790 250L816 244Q906 268 980 308Q1048 273 1100 244L1124 238Q1194 271 1292 302Q1360 287 1440 262V360H0Z" />
          <path className="gate-ridge-3" d="M0 360Q120 347 218 334Q308 336 392 350Q484 332 566 316Q656 329 740 346Q848 328 922 320Q1010 327 1108 346Q1210 336 1300 326Q1380 333 1440 342V360Z" />
          <g className="gate-clouds" fill="none" strokeWidth=".9" opacity=".38">
            <path d="M804 112q28-20 56 0 28 20 56 0M856 94q24-17 48 0 24 17 48 0" />
            <path d="M180 188q25-18 50 0 25 18 50 0M1074 182q28-20 56 0 28 20 56 0" />
            <path d="M404 132q20-14 40 0 20 14 40 0" />
          </g>
        </svg>
      </div>
      <section className="dialog-paper relative w-full max-w-[420px] rounded-[12px] border border-border bg-card p-7 sm:p-9">
        <div className="pointer-events-none absolute inset-2 rounded-[7px] border border-gold/15" aria-hidden="true" />
        <div className="relative flex items-center gap-3">
          <span aria-hidden="true" className="brand-seal">墨<br />驿</span>
          <span className="font-calligraphy text-[26px] font-bold leading-none tracking-[0.12em]">墨驿</span>
          <span className="border-l border-border pl-3 text-xs font-medium leading-relaxed tracking-[0.08em] text-muted-foreground">Relay<br />网关控制台</span>
        </div>
        {gate.status === "checking" ? (
          <p className="mt-8 flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin text-primary" /> 正在连接网关…
          </p>
        ) : gate.status === "error" ? (
          <div className="mt-8 space-y-4">
            <p className="text-sm text-destructive" role="alert">{message}</p>
            <Button type="button" className="w-full" onClick={() => window.location.reload()}>重新加载</Button>
          </div>
        ) : (
          <form className="relative mt-8 space-y-4" onSubmit={submit}>
            <div>
              <p className="mb-1 font-display text-xs tracking-[0.32em] text-destructive">山水入卷 · 一钥通行</p>
              <h1 className="font-display text-2xl font-semibold tracking-[0.06em]">{isSetup ? "设置管理口令" : "登录管理台"}</h1>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {isSetup ? `首次使用，请设置至少 ${minLength} 位的管理口令。` : "请输入管理口令，不是客户端调用的网关密钥。"}
            </p>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input autoFocus type="password" value={token} onChange={(event) => setToken(event.target.value)}
                aria-label="管理口令" placeholder="管理口令" className="h-11 pl-10" autoComplete={isSetup ? "new-password" : "current-password"} />
            </div>
            {isSetup && <Input type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)}
              placeholder="再输入一次" aria-label="确认口令" className="h-11" autoComplete="new-password" />}
            {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
            <Button type="submit" className="h-11 w-full" disabled={!token.trim() || submitting || (isSetup && !confirm.trim())}>
              {isSetup ? "保存并进入" : "进入管理台"}
              {submitting ? <Loader2 className="animate-spin" /> : <ArrowRight />}
            </Button>
            <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
              {isSetup ? "忘记口令时，可设置 Worker 的 ADMIN_TOKEN 覆盖。" : "共享设备使用完毕后，请点击右上角的锁定按钮。"}
            </p>
          </form>
        )}
      </section>
    </main>
  )
}
