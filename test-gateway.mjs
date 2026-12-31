// 网关回归测试：验证 403 HTML 边缘错误被当成上游故障并继续故障转移、全部失败时返回 5xx + x-should-retry
// 用法：GW_BASE=http://127.0.0.1:8787 node test-gateway.mjs（仅限 seed-local 的隔离测试库）
import assert from 'node:assert/strict'
const BASE = process.env.GW_BASE
assert.match(BASE, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/, '用 GW_BASE 指定隔离的本机测试库')
const KEY = process.env.GW_KEY || "sk-gw-test-key"
const AUTH = { authorization: "Bearer " + KEY, "content-type": "application/json" }

async function fixtureApi(path, patch) {
  const r = await fetch(`${BASE}/api/${path}`, {
    headers: { 'content-type': 'application/json', 'x-admin-token': 'test-admin-dev' },
    method: patch ? 'PATCH' : 'GET', body: JSON.stringify(patch), redirect: 'error',
  })
  assert.equal(r.status, 200, path)
  return r.json()
}
const fixture = await fixtureApi('gw/dashboard')
assert.ok(fixture.origins.length === 10 && fixture.origins.every(o => o.base_url.startsWith('http://127.0.0.1:8798/')) &&
  fixture.settings.gateway_key === 'sk-gw-test-key', '需要先初始化本地模拟上游和独立测试库')
const hits = () => fetch('http://127.0.0.1:8798/').then(r => r.json())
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

// 只复用预检，不在客户端缓存模型和授权结果。两种 API 前缀保持一致。
{
  for (const prefix of ['/v1', '/api/gw/v1']) {
    const r = await fetch(BASE + prefix + '/chat/completions', {
      method: 'OPTIONS', redirect: 'error', headers: {
        origin: 'https://example.org', 'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization,content-type',
      },
    })
    check(prefix + ' 预检可复用', r.status === 204 && r.headers.get('access-control-max-age') === '7200' &&
      r.headers.get('access-control-allow-headers').includes('authorization'))
  }
  const admin = await fetch(BASE + '/api/gw/dashboard', { method: 'OPTIONS', redirect: 'error' })
  check('管理接口不延长预检有效期', !admin.headers.has('access-control-max-age'))
  const models = async () => {
    const r = await fetch(BASE + '/v1/models', { redirect: 'error' })
    assert.equal(r.status, 200)
    assert.match(r.headers.get('cache-control'), /no-store/)
    assert.match(r.headers.get('server-timing'), /models;dur=\d+/)
    const { data } = await r.json()
    return data.map(m => m.id)
  }
  const origin = fixture.origins.find(o => o.name === 'g3')
  const before = await models()
  assert.ok(origin.enabled && before.includes('m-g3') && before.includes('rr3'))
  try {
    await fixtureApi('gw_origins/' + origin.id, { enabled: false })
    const list = await models()
    check('模型列表立即排除已停用上游且保留链路', !list.includes('m-g3') && list.includes('rr3'))
  } finally {
    await fixtureApi('gw_origins/' + origin.id, { enabled: true })
  }
  assert.deepEqual(await models(), before)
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
  // 主链路可能已经访问过 flaky；对齐下一次命中为奇数（503），避免首试成功的假阳性。
  if ((await hits()).flaky % 2 === 1) await chat('flaky')
  const r = await chat('flaky')
  check('单节点 503 仅重试一次并成功', r.status === 200 && r.headers.get('x-gateway-attempts') === '2' && r.text.includes('ok from flaky'))
}

// ---------- 8. 慢节点超时后继续切换，不整体失败 ----------
{
  const t0 = Date.now()
  const r = await chat("timeout")
  check("慢节点超时后自动换节点成功", r.status === 200, "status=" + r.status + " elapsed=" + (Date.now() - t0) + "ms")
}

// ---------- 9. 密钥轮询：同一上游多把 key 轮流用 ----------
{
  const before = await hits()
  for (let i = 0; i < 4; i++) assert.equal((await chat('keys')).status, 200)
  const after = await hits()
  check('密钥轮询：4 次各 2 次', ['keyA', 'keyB'].every(k => after[k] - (before[k] || 0) === 2))
}

// ---------- 10. 三个健康节点：验证实际路由比例、精确模型选择和冷却避让
{
  const chain = fixture.chains.find(c => c.alias === 'rr3')
  const dashboard = () => fixtureApi('gw/dashboard?chain_id=' + chain.id)
  const { nodes } = await dashboard()
  const labels = nodes.map(n => `${n.originName}/${n.model}`)
  assert.deepEqual(labels, ['good/m-good', 'g2/m-g2', 'g3/m-g3'])
  const patch = (i, values) => fixtureApi('gw_chain_nodes/' + nodes[i].id, values)
  const mode = routing_mode => fixtureApi('gw/settings', { routing_mode })
  async function expectCounts(name, counts, model = 'rr3') {
    const seen = [0, 0, 0]
    for (let i = 0; i < counts.reduce((a, b) => a + b, 0); i++) {
      const r = await chat(model)
      const index = labels.indexOf(r.headers.get('x-gateway-node'))
      assert.ok(index >= 0 && r.status === 200 && r.headers.get('x-gateway-attempts') === '1', name)
      assert.equal(JSON.parse(r.text).choices[0].message.content, 'ok from ' + nodes[index].originName)
      seen[index]++
    }
    check(name, counts.every((n, i) => n === seen[i]), seen.join(':'))
  }
  const cooldown = new Date(Date.now() + 60000).toISOString()
  try {
    for (const routing of ['round_robin', 'health_rr']) {
      await mode(routing)
      await expectCounts(routing + ' 三节点均分', [2, 2, 2])
      await expectCounts(routing + ' 指定模型不被轮询覆盖', [0, 3, 0], 'm-g2')
      await patch(1, { cooldown_until: cooldown })
      await expectCounts(routing + ' 冷却不占轮次', [3, 0, 3])
      await patch(1, { cooldown_until: '' })
    }
    await mode('weighted')
    await patch(0, { weight: 3 })
    await patch(1, { weight: 2 })
    check('仪表盘返回实际权重', (await dashboard()).nodes.map(n => n.weight).join(':') === '3:2:1')
    await expectCounts('加权轮询 3:2:1', [6, 4, 2])
    await patch(0, { cooldown_until: cooldown })
    await expectCounts('加权轮询排除冷却节点', [0, 4, 2])
    await mode('fallback')
    await expectCounts('顺序切换避开冷却节点', [0, 3, 0])
    await patch(0, { cooldown_until: '' })
    await expectCounts('顺序切换优先首节点', [3, 0, 0])
    await patch(2, { enabled: false })
    await mode('round_robin')
    const keyCounts = async () => (await dashboard()).keys.filter(k => k.originName === 'good').map(k => k.req_count)
    const before = await keyCounts()
    await expectCounts('禁用节点不占轮次', [4, 4, 0])
    // 成功统计由 waitUntil 提交，允许最后一个请求的计数稍后可见。
    let delta
    for (let i = 0; i < 20; i++) {
      delta = (await keyCounts()).map((n, j) => n - before[j])
      if (delta.join(':') === '2:2') break
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    check('二节点与双密钥同时轮询时两把均被使用', delta.join(':') === '2:2', delta.join(':'))

    // 并发争抢同一条链路，过期的预测不得让未命中上游的密钥指针前进。
    const start = await keyCounts()
    const replies = await Promise.all(Array.from({ length: 16 }, () => chat('rr3')))
    const routes = replies.map(r => r.headers.get('x-gateway-node'))
    check('并发请求按真实节点号均分', replies.every(r => r.status === 200 && r.headers.get('x-gateway-attempts') === '1') &&
      labels.slice(0, 2).every(label => routes.filter(n => n === label).length === 8))
    for (let i = 0; i < 40; i++) {
      delta = (await keyCounts()).map((n, j) => n - start[j])
      if (delta.reduce((sum, n) => sum + n, 0) >= 8) break
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    check('并发切换时只轮换实际命中的密钥池', delta.join(':') === '4:4', delta.join(':'))
  } finally {
    for (const [i, n] of nodes.entries()) await patch(i, { weight: n.weight, enabled: n.enabled, cooldown_until: n.cooldownUntil || '' })
    await mode(fixture.settings.routing_mode)
  }
}

// ---------- 11. 鉴权、脱敏、单把复制及失败后的状态一致性（仅对本地测试数据执行）
if (["127.0.0.1", "localhost"].includes(new URL(BASE).hostname)) {
  const admin = { "x-admin-token": "test-admin-dev", "content-type": "application/json" }
  const adminGet = (path) => fetch(BASE + "/__pb/api/gw/" + path, { headers: admin })
  const initial = await adminGet("dashboard")
  const data = await initial.json()
  const row = data.keys.find((k) => k.originName === "good")
  const encoded = await fetch(BASE + "/api/gw/dashboard", { headers: { "x-admin-token-utf8": encodeURIComponent("test-admin-dev") } })
  check("兼容 UTF-8 口令请求头", encoded.status === 200)
  check("聚合接口只返回脱敏密钥，且禁止缓存", initial.headers.get("cache-control")?.includes("no-store") && row?.masked === "••••" && data.keys.every((k) => !("key" in k) && k.label !== "ka"))
  const live = await (await adminGet("dashboard?live=1&chain_id=" + data.chainId)).json()
  check("状态增量不下发设置或上游配置", !live.settings && !live.origins && live.nodes.length === data.nodes.length && live.cursors.every((v) => v.id && typeof v.enabled === 'boolean'))
  const list = await (await fetch(BASE + "/api/gw_keys", { headers: admin })).json()
  check("CRUD 列表不回传上游密钥", list.items.every((item) => !("key" in item)))
  const path = BASE + "/__pb/api/gw/keys/" + row.id + "/copy"
  for (const [label, headers, expected] of [["未登录", {}, 401], ["网关密钥", AUTH, 401], ["跨域", { ...admin, origin: "https://example.org" }, 403]]) {
    const r = await fetch(path, { method: "POST", headers })
    check(label + "不能复制上游密钥", r.status === expected)
  }
  const copy = await fetch(path, { method: "POST", headers: admin })
  check("管理员仅复制指定的一把，禁止缓存", (await copy.json()).key === "ka" && copy.headers.get("cache-control")?.includes("no-store") && !copy.headers.has("access-control-allow-origin"))
  check("GET 不可复制", (await fetch(path, { headers: admin })).status === 405)
  check("不存在的密钥返回 404", (await fetch(BASE + "/api/gw/keys/missing/copy", { method: "POST", headers: admin })).status === 404)
  const badRequest = await fetch(BASE + "/v1/chat/completions", { method: "POST", headers: AUTH, body: "[" })
  check("无效 JSON 不会转发到上游", badRequest.status === 400)
  const badImport = await fetch(BASE + "/api/gw/import", { method: "POST", headers: admin, body: JSON.stringify({ settings: {}, origins: [], chains: [{ name: "bad", nodes: [{ origin_name: "missing" }] }] }) })
  const after = await (await adminGet("dashboard")).json()
  check("导入校验失败保留原配置", badImport.status === 400 && after.chainId === data.chainId && after.keys.length === data.keys.length)

  const good = data.origins.find((o) => o.name === "good")
  const change = (patch) => fetch(BASE + "/api/gw_origins/" + good.id, { method: "PATCH", headers: admin, body: JSON.stringify(patch) })
  try {
    await change({ name: "测试上游" })
    const success = await chat("keys")
    check("中文上游名称可安全写入响应头", success.status === 200 && decodeURI(success.headers.get("x-gateway-node")) === "测试上游/m-keys")
    check("响应携带调度和处理计时", /dispatch;dur=\d+, gateway;dur=\d+/.test(success.headers.get("server-timing")))
    await change({ base_url: "http://127.0.0.1:8798/edge200/v1" })
    const badPage = await chat("keys")
    check("200 HTML 错误页不判成功、不重复尝试同站密钥", badPage.status === 503 && badPage.headers.get("x-gateway-attempts") === "1" && !/<html/i.test(badPage.text))
    const probe = await fetch(BASE + "/api/gw/origins/" + good.id + "/probe", { method: "POST", headers: admin })
    check("测活忽略 HTML 假成功", (await probe.json()).ok === false)
  } finally {
    await change({ name: good.name, base_url: good.base_url })
  }
}
const failed = results.filter((r) => !r.ok)
console.log("\n" + (failed.length ? "FAILED " + failed.length + " / " + results.length : "ALL PASS " + results.length))
process.exit(failed.length ? 1 : 0)
