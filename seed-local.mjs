// 本地回归：覆盖 wrangler dev 的本地 D1 测试数据，勿指向实际数据库。
// 用法：GW_BASE=http://127.0.0.1:8787 node seed-local.mjs
const BASE = process.env.GW_BASE
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(BASE)) throw new Error("请用 GW_BASE 显式指定隔离的本机测试库")
const ADMIN = "test-admin-dev"
const MOCK = "http://127.0.0.1:8798"

async function api(method, path, body, auth = ADMIN) {
  const res = await fetch(BASE + path, {
    method, redirect: "error",
    headers: { "content-type": "application/json", "x-admin-token": auth },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let data = null
  try {
    data = JSON.parse(text)
  } catch {
    data = text
  }
  return { status: res.status, data }
}

// 管理口令（未设置时走 setup）
await api("POST", "/api/gw/auth/setup", { token: ADMIN })
const mode = await api("GET", "/api/gw/auth/status")
console.log("auth mode:", JSON.stringify(mode.data))

// 仅允许空库或本地模拟种子，避免误覆盖另一个正在开发的网关。
const { status, data: state } = await api("GET", "/api/gw/dashboard")
if (status !== 200 || !Array.isArray(state.origins) || !Array.isArray(state.chains) || !Array.isArray(state.keys) ||
    !state.origins.every(o => o.base_url.startsWith(MOCK + "/")) ||
    ((state.origins.length || state.chains.length || state.keys.length || state.settings.gateway_key) &&
      state.settings.gateway_key !== "sk-gw-test-key")) throw new Error("当前不是空库或模拟测试库，未清理配置")

// 先建新链路，再清理旧链路，保证重置种子期间不会触发最后一条链路保护。
const chain = await api("POST", "/api/gw_chains", { name: "默认链路", alias: "auto", sort: 0, enabled: true })
const chainId = chain.data?.id
if (!chainId) throw new Error("无法创建测试链路")
for (const coll of ["gw_chain_nodes", "gw_keys", "gw_chains", "gw_origins"]) {
  const list = await api("GET", "/api/" + coll + "?perPage=200")
  const items = (list.data && (list.data.items || list.data)) || []
  for (const item of items) {
    if (coll === "gw_chains" && item.id === chainId) continue
    const deleted = await api("DELETE", "/api/" + coll + "/" + item.id)
    if (deleted.status !== 200) throw new Error("清理测试数据失败：" + coll)
  }
}

const origins = [
  { name: "edge403", base_url: MOCK + "/edge403/v1", keys: ["k1", "k2"], timeout_sec: 5 },
  { name: "req400", base_url: MOCK + "/req400/v1", keys: ["k1"], timeout_sec: 5 },
  { name: "err500", base_url: MOCK + "/err500/v1", keys: ["k1"], timeout_sec: 5 },
  { name: "limit429", base_url: MOCK + "/limit429/v1", keys: ["k1"], timeout_sec: 5 },
  { name: "slow", base_url: MOCK + "/slow/v1", keys: ["k1"], timeout_sec: 2 },
  { name: "flaky", base_url: MOCK + "/flaky/v1", keys: ["k1"], timeout_sec: 5 },
  { name: "good", base_url: MOCK + "/good/v1", keys: ["ka", "kb"], timeout_sec: 5 },
  { name: "badkey403", base_url: MOCK + "/badkey403/v1", keys: ["k1"], timeout_sec: 5 },
  { name: "g2", base_url: MOCK + "/g2/v1", keys: ["k1"], timeout_sec: 5 },
  { name: "g3", base_url: MOCK + "/g3/v1", keys: ["k1"], timeout_sec: 5 }
]

const originId = {}
for (let i = 0; i < origins.length; i++) {
  const o = origins[i]
  const created = await api("POST", "/api/gw_origins", {
    name: o.name,
    base_url: o.base_url,
    headers: {},
    timeout_sec: o.timeout_sec,
    enabled: true,
    sort: i,
  })
  const id = (created.data && created.data.id) || (created.data && created.data.data && created.data.data.id)
  if (!id) {
    console.log("origin create failed", JSON.stringify(created))
    continue
  }
  originId[o.name] = id
  for (const [index, k] of o.keys.entries()) {
    await api("POST", "/api/gw_keys", { origin: id, key: k, label: `key-${index + 1}`, enabled: true })
  }
}
console.log("origins:", JSON.stringify(originId))

console.log("chain:", chainId)

async function addNode(name, model, position, weight = 1) {
  const res = await api("POST", "/api/gw_chain_nodes", {
    chain_id: chainId,
    origin: originId[name],
    model,
    position,
    enabled: true,
    vision: true,
    weight,
  })
  if (!res.data || !(res.data.id || (res.data.data && res.data.data.id))) console.log("node create failed", name, JSON.stringify(res))
}

// 主链路：坏的排前面，好的排后面 → 检验「403 不中断、自动换下一个」
await addNode("edge403", "m-edge", 0)
await addNode("slow", "m-slow", 1)
await addNode("err500", "m-500", 2)
await addNode("flaky", "m-flaky", 3)
await addNode("good", "m-good", 4)

// 第二条链路：全坏（HTML 403 + 500 + 429 + 超时）
const chain2 = await api("POST", "/api/gw_chains", { name: "全坏链路", alias: "allbroken", sort: 1, enabled: true })
const chain2Id = chain2.data && (chain2.data.id || (chain2.data.data && chain2.data.data.id))
async function addNode2(name, model, position) {
  await api("POST", "/api/gw_chain_nodes", {
    chain_id: chain2Id,
    origin: originId[name],
    model,
    position,
    enabled: true,
    vision: true,
    weight: 1,
  })
}
await addNode2("edge403", "m-edge", 0)
await addNode2("err500", "m-500", 1)
await addNode2("slow", "m-slow", 2)

// 第三条链路：全 429
const chain3 = await api("POST", "/api/gw_chains", { name: "全 429 链路", alias: "all429", sort: 2, enabled: true })
const chain3Id = chain3.data && (chain3.data.id || (chain3.data.data && chain3.data.data.id))
await api("POST", "/api/gw_chain_nodes", { chain_id: chain3Id, origin: originId["limit429"], model: "m-429", position: 0, enabled: true, vision: true, weight: 1 })

// 第四条链路：只有一个 400
const chain4 = await api("POST", "/api/gw_chains", { name: "全 400 链路", alias: "all400", sort: 3, enabled: true })
const chain4Id = chain4.data && (chain4.data.id || (chain4.data.data && chain4.data.data.id))
await api("POST", "/api/gw_chain_nodes", { chain_id: chain4Id, origin: originId["req400"], model: "m-400", position: 0, enabled: true, vision: true, weight: 1 })

// 第五条链路：密钥轮询测试
const chain5 = await api("POST", "/api/gw_chains", { name: "轮询链路", alias: "keys", sort: 4, enabled: true })
const chain5Id = chain5.data && (chain5.data.id || (chain5.data.data && chain5.data.data.id))
await api("POST", "/api/gw_chain_nodes", { chain_id: chain5Id, origin: originId["good"], model: "m-keys", position: 0, enabled: true, vision: true, weight: 1 })

// 第六条链路：慢节点超时后切到 good
const chain6 = await api("POST", "/api/gw_chains", { name: "超时链路", alias: "timeout", sort: 5, enabled: true })
const chain6Id = chain6.data && (chain6.data.id || (chain6.data.data && chain6.data.data.id))
await api("POST", "/api/gw_chain_nodes", { chain_id: chain6Id, origin: originId["slow"], model: "m-slow", position: 0, enabled: true, vision: true, weight: 1 })
await api("POST", "/api/gw_chain_nodes", { chain_id: chain6Id, origin: originId["good"], model: "m-good", position: 1, enabled: true, vision: true, weight: 1 })

// 第七条链路：请求被拒 400 先试，再 good → 应该最终成功（400 不罚节点，继续切）
const chain7 = await api("POST", "/api/gw_chains", { name: "400 后切 good", alias: "clientok", sort: 6, enabled: true })
const chain7Id = chain7.data && (chain7.data.id || (chain7.data.data && chain7.data.data.id))
await api("POST", "/api/gw_chain_nodes", { chain_id: chain7Id, origin: originId["req400"], model: "m-400", position: 0, enabled: true, vision: true, weight: 1 })
await api("POST", "/api/gw_chain_nodes", { chain_id: chain7Id, origin: originId["good"], model: "m-good", position: 1, enabled: true, vision: true, weight: 1 })

// 第八条链路：flaky（第一次 503，第二次成功）
const chain8 = await api("POST", "/api/gw_chains", { name: "flaky 链路", alias: "flaky", sort: 7, enabled: true })
const chain8Id = chain8.data && (chain8.data.id || (chain8.data.data && chain8.data.data.id))
await api("POST", "/api/gw_chain_nodes", { chain_id: chain8Id, origin: originId["flaky"], model: "m-flaky", position: 0, enabled: true, vision: true, weight: 1 })

// 第九条链路：三个健康节点，用于验证轮询会把请求分到不同节点
const chain9 = await api("POST", "/api/gw_chains", { name: "轮询三节点", alias: "rr3", sort: 8, enabled: true })
const chain9Id = chain9.data && (chain9.data.id || (chain9.data.data && chain9.data.data.id))
for (const [i, nm] of ["good", "g2", "g3"].entries()) {
  await api("POST", "/api/gw_chain_nodes", { chain_id: chain9Id, origin: originId[nm], model: "m-" + nm, position: i, enabled: true, vision: true, weight: 1 })
}

// 设置
const st = await api("PATCH", "/api/gw/settings", {
  gateway_key: "sk-gw-test-key",
  failed_threshold: 2,
  cooldown_sec: 15,
  base_ban_sec: 60,
  ban_multiplier: 2,
  max_ban_sec: 600,
  node_timeout_sec: 5,
  max_attempts: 8,
  request_budget_sec: 60,
  retry_same_node: true,
  routing_mode: "health_rr",
  failover_enabled: true,
  key_rotation: true,
  stream_enabled: true,
})
console.log("settings:", st.status, st.data?.routing_mode)
if (st.status !== 200) throw new Error("测试数据初始化失败")
