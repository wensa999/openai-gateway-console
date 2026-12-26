import { Component, type ReactNode } from "react"

// 发版后旧标签页的按需模块可能失效，提供明确恢复入口，避免白屏和自动刷新循环。
export class ConsoleBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="grid min-h-dvh place-items-center p-4">
        <div className="surface max-w-sm space-y-4 p-6" role="alert">
          <h1 className="text-xl font-semibold">管理台加载失败</h1>
          <p className="text-sm text-muted-foreground">请检查网络后重新加载，以获取最新的页面资源。</p>
          <button className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground" onClick={() => window.location.reload()}>重新加载</button>
        </div>
      </main>
    )
  }
}
