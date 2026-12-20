import { useEffect, useState, type FormEvent, type ReactNode } from "react"
import { KeyRound, Loader2, ShieldCheck } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { getAdminToken, setAdminToken } from "@/lib/adminAuth"
import { getPocketBaseUrl } from "@/lib/pb"

type GateStatus = "checking" | "ready" | "locked" | "setup" | "error"

type AuthStatus = { mode: "env" | "db" | "setup"; min_length: number }

async function fetchAuthStatus(): Promise<AuthStatus | null> {
  const res = await fetch(`${getPocketBaseUrl()}/api/gw/auth/status`)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`管理接口返回 ${res.status}`)
  const body = (await res.json()) as Partial<AuthStatus>
  const mode = body?.mode === "env" || body?.mode === "db" || body?.mode === "setup" ? body.mode : "db"
  return { mode, min_length: Number(body?.min_length) || 6 }
}

async function verifyToken(token: string): Promise<boolean> {
  const headers: Record<string, string> = {}
  if (token) headers["x-admin-token"] = token
  const res = await fetch(`${getPocketBaseUrl()}/api/gw/state`, { headers })
  if (res.status === 401) return false
  if (!res.ok) throw new Error(`管理接口返回 ${res.status}`)
  return true
}

async function submitSetup(token: string): Promise<void> {
  const res = await fetch(`${getPocketBaseUrl()}/api/gw/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token }),
  })
  const body = (await res.json().catch(() => ({}))) as { message?: string }
  if (!res.ok) throw new Error(body?.message || `设置失败（${res.status}）`)
}

export function AdminGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<GateStatus>("checking")
  const [mode, setMode] = useState<AuthStatus["mode"]>("db")
  const [minLength, setMinLength] = useState(6)
  const [token, setToken] = useState("")
  const [confirm, setConfirm] = useState("")
  const [message, setMessage] = useState("")
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const info = await fetchAuthStatus()
        if (!alive) return
        // 本地 PocketBase 版没有口令接口，沿用“能进就进”的旧行为
        if (!info) {
          const ok = await verifyToken(getAdminToken())
          if (alive) setStatus(ok ? "ready" : "locked")
          return
        }
        setMode(info.mode)
        setMinLength(info.min_length)
        if (info.mode === "setup") {
          setStatus("setup")
          return
        }
        const ok = await verifyToken(getAdminToken())
        if (alive) setStatus(ok ? "ready" : "locked")
      } catch (err) {
        if (!alive) return
        setStatus("error")
        setMessage(err instanceof Error ? err.message : "管理接口连接失败")
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  async function onSubmitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token.trim() || submitting) return
    setSubmitting(true)
    setMessage("")
    try {
      const ok = await verifyToken(token.trim())
      if (ok) {
        setAdminToken(token)
        setStatus("ready")
      } else {
        setMessage("口令不正确，请重新输入")
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "验证失败，请稍后重试")
    } finally {
      setSubmitting(false)
    }
  }

  async function onSubmitSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    if (token.trim().length < minLength) {
      setMessage(`口令至少 ${minLength} 位`)
      return
    }
    if (token !== confirm) {
      setMessage("两次输入的口令不一致")
      return
    }
    setSubmitting(true)
    setMessage("")
    try {
      await submitSetup(token.trim())
      setAdminToken(token.trim())
      setStatus("ready")
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "设置失败，请稍后重试")
    } finally {
      setSubmitting(false)
    }
  }

  if (status === "ready") return <>{children}</>

  const isSetup = status === "setup"

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-gradient-to-br from-background via-card to-background" />
      <div className="relative w-full max-w-sm rounded-sm border border-border bg-card p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-sm bg-primary font-mono text-sm font-bold text-primary-foreground">
            GW
          </div>
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">GATEWAY CONSOLE</p>
            <h1 className="font-display text-lg font-semibold text-foreground">
              {isSetup ? "设置管理口令" : "管理台已锁定"}
            </h1>
          </div>
        </div>

        {status === "checking" ? (
          <div className="mt-8 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在检查访问权限…
          </div>
        ) : status === "error" ? (
          <div className="mt-6 space-y-4">
            <p className="text-sm text-muted-foreground">{message || "管理接口暂时不可用"}</p>
            <Button type="button" className="w-full" onClick={() => window.location.reload()}>
              重新加载
            </Button>
          </div>
        ) : (
          <form className="mt-6 space-y-3" onSubmit={isSetup ? onSubmitSetup : onSubmitLogin}>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {isSetup
                ? `首次使用，先设置一个只有你知道的管理口令。它只用于管理台，不影响给 agent 使用的网关密钥。`
                : "请输入部署时设置的管理口令。它只用于管理台，不影响给 agent 使用的网关密钥。"}
            </p>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                type="password"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder={isSetup ? `管理口令（至少 ${minLength} 位）` : "管理口令"}
                className="pl-9"
                autoComplete={isSetup ? "new-password" : "current-password"}
              />
            </div>
            {isSetup ? (
              <Input
                type="password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                placeholder="再输入一次"
                autoComplete="new-password"
              />
            ) : null}
            {message ? <p className="text-sm text-destructive">{message}</p> : null}
            <Button
              type="submit"
              className="w-full"
              disabled={!token.trim() || submitting || (isSetup && !confirm.trim())}
            >
              {submitting ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="mr-1.5 h-4 w-4" />
              )}
              {isSetup ? "保存并进入" : "进入管理台"}
            </Button>
            {isSetup && mode === "setup" ? (
              <p className="text-xs leading-relaxed text-muted-foreground">
                设置后若忘记口令，可在 Cloudflare 的 Worker 变量里添加 ADMIN_TOKEN 覆盖。
              </p>
            ) : null}
          </form>
        )}
      </div>
    </div>
  )
}
