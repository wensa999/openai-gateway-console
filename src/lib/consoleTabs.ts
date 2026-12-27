import { Activity, Cable, FlaskConical, LayoutDashboard, Network, Settings2 } from "lucide-react"

export const consoleTabs = [
  { id: "overview", label: "总览", subtitle: "观全局", icon: LayoutDashboard, title: "一览 · 网关运行概况", description: "查看调用概况、节点健康与接入信息。" },
  { id: "upstreams", label: "上游服务", subtitle: "纳百川", icon: Cable, title: "百川 · 上游服务", description: "管理服务地址、密钥池与可用模型。" },
  { id: "routing", label: "调用链路", subtitle: "通经络", icon: Network, title: "经络 · 调用链路", description: "编排模型节点，设置路由、权重与故障转移。" },
  { id: "activity", label: "实时状态", subtitle: "察脉息", icon: Activity, title: "脉息 · 实时状态", description: "检查节点状态、冷却时间与请求日志。" },
  { id: "playground", label: "请求测试", subtitle: "试锋芒", icon: FlaskConical, title: "试墨 · 请求测试", description: "验证网关请求与上游响应，排查调用问题。" },
  { id: "settings", label: "网关设置", subtitle: "定规矩", icon: Settings2, title: "章法 · 网关设置", description: "管理网关密钥、流式开关与节点封禁策略。" },
] as const
export type ConsoleTab = typeof consoleTabs[number]["id"]

export function readConsoleTab(): ConsoleTab {
  const value = window.location.hash.slice(1)
  return consoleTabs.find((tab) => tab.id === value)?.id ?? "overview"
}
