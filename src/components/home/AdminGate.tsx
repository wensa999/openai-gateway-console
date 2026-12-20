import { useEffect, useState, type FormEvent, type ReactNode } from "react"
import { KeyRound, Loader2, ShieldCheck } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { getAdminToken, setAdminToken } from "@/lib/adminAuth"
import { getPocketBaseUrl } from "@/lib/pb"

type GateStatus = "checking" | "ready" | "locked" | "error"

async function verifyToken(token: string): Promise<boolean> {
  const headers: Record<string, string> = {}
  if (token) headers["x-admin-token"] = token
  const res = await fetch(`${getPocketBaseUrl()}/api/gw/state`, { headers })
  if (res.status === 401) return false
  if (!res.ok) throw new Error(`管理接口返回 ${res.status}`)
  return true
}

export function AdminGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<GateStatus>("checking")
  const [token, setToken] = useState("")
  const [message, setMessage] = useState("")
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    let alive = true
    verifyToken(getAdminToken())
      .then((ok) => {
        if (alive) setStatus(ok ? "ready" : "locked")
      })
      .catch((err) => {
        if (!alive) return
        setStatus("error")
        setMessage(err instanceof Error ? err.message : "管理接口连接失败")
      })
    return () => {
      alive = false
    }
  }, [])

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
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

  if (status === "ready") return <>{children}</>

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
            <h1 className="font-display text-lg font-semibold text-foreground">管理台已锁定</h1>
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
          <form className="mt-6 space-y-3" onSubmit={onSubmit}>
            <p className="text-sm leading-relaxed text-muted-foreground">
              请输入部署时设置的管理口令。它只用于管理台，不影响给 agent 使用的网关密钥。
            </p>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                type="password"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder="管理口令"
                className="pl-9"
                autoComplete="current-password"
              />
            </div>
            {message ? <p className="text-sm text-destructive">{message}</p> : null}
            <Button type="submit" className="w-full" disabled={!token.trim() || submitting}>
              {submitting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-1.5 h-4 w-4" />}
              进入管理台
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}
