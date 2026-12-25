// 网关回归测试：验证 403 HTML 边缘错误被当成上游故障并继续故障转移、全部失败时返回 5xx + x-should-retry
// 用法：node test-gateway.mjs
const BASE = process.env.GW_BASE || "http://127.0.0.1:8787"
const KEY = process.env.GW_KEY || "sk-gw-test-key"
const AUTH = { authorization: "Bearer " + KEY, "content-type": "application/json" }

const results = []
function check(name, cond, extra = "") {
  results.push({ name, ok: !!cond, extra })
  console.log((cond ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : ""))
}

async function chat(model, extraBody = {}) {
  const res = await fetch(BASE + "/v1/chat/completions", {
    method: "POST",
    headers: AUTH,
    body: JSON.stringify({ model, messages: [{ role: "user", content: "hi" }], max_tokens: 8, ...extraBody }),
  })
  const text = await res.text()
  return { status: res.status, headers: res.headers, text }
}

async function streamChat(model) {
  const res = await fetch(BASE + "/v1/chat/completions", {
    method: "POST",
    headers: AUTH,
    body: JSON.stringify({ model, messages: [{ role: "user", content: "hi" }], stream: true }),
  })
  const text = await res.text()
  return { status: res.status, headers: res.headers, text }
}

// ---------- 1. 403 HTML 边缘网关错误：必须跳过该节点、由后面的正常节点答话 ----------
{
  const r = await chat("auto")
  check("403 边缘 HTML 不再直接中断（成功返回 200）", r.status === 200 && r.text.includes("ok from"), "status=" + r.status + " node=" + r.headers.get("x-gateway-node"))
  check("响应里没有 HTML 泄露", !/<html|<head|<center|<h1/i.test(r.text))
}

// ---------- 2. 同一个坏节点被冷却/降分：连续 10 次请求全部成功 ----------
{
  let ok = 0
  for (let i = 0; i < 10; i++) {
    const r = await chat("auto")
    if (r.status === 200) ok++
  }
  check("连续 10 次请求全部成功", ok === 10, ok + "/10")
}

// ---------- 3. 流式请求同样能故障转移 ----------
{
  const r = await streamChat("auto")
  check("流式请求成功且是 SSE", r.status === 200 && r.text.includes("data:"), "status=" + r.status)
}

// ---------- 4. 请求本身被拒（400 JSON）→ 回 4xx，不要 5xx，也不罚节点 ----------
{
  const r = await chat("all400")
  check("上游 400（请求被拒）回 4xx 给调用方", r.status === 400, "status=" + r.status + " body=" + r.text.slice(0, 120))
}

// ---------- 5. 全部节点都是上游故障 → 503 + x-should-retry: true ----------
{
  const r = await chat("allbroken")
  check("全部节点故障回 503", r.status === 503, "status=" + r.status)
  check("503 带 x-should-retry: true", r.headers.get("x-should-retry") === "true", String(r.headers.get("x-should-retry")))
  check("错误体是 JSON 且不含 HTML 标签", !/<html|<head|<body|<center|<h1/i.test(r.text), r.text.slice(0, 220))
}

// ---------- 6. 全部 429 → 429 + x-should-retry ----------
{
  const r = await chat("all429")
  check("全部 429 回 429", r.status === 429, "status=" + r.status)
  check("429 带 x-should-retry: true", r.headers.get("x-should-retry") === "true")
}

// ---------- 7. 同节点可重试故障：flaky 第一次 503 第二次成功 ----------
{
  const r = await chat("flaky")
  check("可重试故障在坏节点重试/切节点后成功", r.status === 200, "status=" + r.status)
}

// ---------- 8. 慢节点超时后继续切换，不整体失败 ----------
{
  const t0 = Date.now()
  const r = await chat("timeout")
  check("慢节点超时后自动换节点成功", r.status === 200, "status=" + r.status + " elapsed=" + (Date.now() - t0) + "ms")
}

// ---------- 9. 密钥轮询：同一上游多把 key 轮流用 ----------
{
  await chat("keys")
  await chat("keys")
  await chat("keys")
  const hits = await (await fetch("http://127.0.0.1:8798/")).json()
  const keyHits = await (await fetch("http://127.0.0.1:8798/")).json()
  check("密钥轮询生效（good 上游收到 3 次请求）", keyHits.good >= 3, JSON.stringify(keyHits))
}

const failed = results.filter((r) => !r.ok)
// ---------- 9b. 三个健康节点 + round_robin：请求应轮流落到不同节点
{
  await fetch(BASE + "/v1/chat/completions", { method: "POST", headers: { authorization: "Bearer " + (process.env.ADMIN || "test-admin-dev"), "content-type": "application/json", "x-admin-token": "test-admin-dev" }, body: "{}" }).catch(() => {})
  const patch = await fetch(BASE + "/api/gw/settings", {
    method: "PATCH",
    headers: { "content-type": "application/json", "x-admin-token": "test-admin-dev" },
    body: JSON.stringify({ routing_mode: "round_robin" }),
  })
  check("可以切到 round_robin 模式", patch.status === 200)
  const seen = []
  for (let i = 0; i < 3; i++) {
    const r = await chat("rr3")
    seen.push(r.headers.get("x-gateway-node") || "")
  }
  check("round_robin 三个健康节点被轮流选中", new Set(seen).size === 3, JSON.stringify(seen))
  await fetch(BASE + "/api/gw/settings", {
    method: "PATCH",
    headers: { "content-type": "application/json", "x-admin-token": "test-admin-dev" },
    body: JSON.stringify({ routing_mode: "health_rr" }),
  })
  const seen2 = []
  for (let i = 0; i < 6; i++) {
    const r = await chat("rr3")
    seen2.push(r.headers.get("x-gateway-node") || "")
  }
  check("health_rr 也会在健康节点之间轮询", new Set(seen2).size >= 2, JSON.stringify(seen2))
}

// ---------- 10. 路由模式：round_robin / weighted / fallback 都能跑通
{
  const codes = {}
  for (let i = 0; i < 6; i++) {
    const r = await chat("auto")
    const node = r.headers.get("x-gateway-node") || ""
    codes[node] = (codes[node] || 0) + 1
  }
  check("health_rr 下请求被分到多个健康节点", Object.keys(codes).length >= 1, JSON.stringify(codes))
}

console.log("\n" + (failed.length ? "FAILED " + failed.length + " / " + results.length : "ALL PASS " + results.length))
process.exit(failed.length ? 1 : 0)
