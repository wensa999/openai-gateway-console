// Compare isolated local Workers seeded from the same fixture, never production.
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'

const bases = (process.env.BENCH_BASES || '').split(',')
const samples = Number(process.env.BENCH_SAMPLES || 30)
const failures = Number(process.env.BENCH_FAILURES || 5)
assert.equal(new Set(bases).size, 2, 'Set BENCH_BASES to two distinct local Workers with isolated D1 stores')
assert.equal(bases.length, 2)
for (const n of [samples, failures]) assert.ok(Number.isInteger(n) && n > 0)
const mock = 'http://127.0.0.1:8798/'
const hits = async () => (await fetch(mock, { redirect: 'error' })).json()
const policy = { routing_mode: 'round_robin', key_rotation: true, failover_enabled: true,
  retry_same_node: true, request_budget_sec: 20, node_timeout_sec: 2, max_attempts: 8 }
const admin = { 'x-admin-token': 'test-admin-dev', 'content-type': 'application/json' }
const auth = { authorization: 'Bearer sk-gw-test-key', 'content-type': 'application/json' }

async function prepare(base) {
  assert.match(base, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/)
  async function api(path, method = 'GET', body) {
    const r = await fetch(base + '/api/' + path, { method, headers: admin, redirect: 'error', body: JSON.stringify(body) })
    assert.equal(r.status, 200, path)
    return r.json()
  }
  const state = await api('gw/dashboard')
  assert.ok(state.settings.gateway_key === 'sk-gw-test-key' && state.origins.length === 10, 'seed-local fixture required')
  assert.ok(state.origins.every(o => o.base_url.startsWith(mock)))
  const chains = {}
  for (const alias of ['keys', 'rr3', 'timeout']) {
    const chain = state.chains.find(c => c.enabled && c.alias === alias)
    assert.ok(chain, `Missing fixture ${alias}`)
    chains[alias] = (await api('gw/dashboard?chain_id=' + chain.id)).nodes
    assert.ok(chains[alias].every(n => n.enabled && n.originEnabled && n.enabledKeyCount > 0))
  }
  assert.deepEqual(chains.keys.map(n => n.model), ['m-keys'])
  assert.deepEqual(chains.rr3.map(n => n.model), ['m-good', 'm-g2', 'm-g3'])
  assert.deepEqual(chains.timeout.map(n => n.model), ['m-slow', 'm-good'])
  assert.equal(state.origins.find(o => o.name === 'slow')?.timeout_sec, 2)
  const restore = Object.fromEntries(Object.keys(policy).map(k => [k, state.settings[k]]))
  return { base, api, restore, chains, keys: [], rr3: [], timeout: [] }
}

async function post(worker, model) {
  const start = performance.now()
  const res = await fetch(worker.base + '/v1/chat/completions', { method: 'POST', headers: auth,
    body: JSON.stringify({ model, messages: [{ role: 'user', content: 'bench' }] }),
    redirect: 'error', signal: AbortSignal.timeout(25000) })
  const body = await res.json()
  const wall = performance.now() - start
  assert.equal(res.status, 200)
  const node = res.headers.get('x-gateway-node')
  const attempts = Number(res.headers.get('x-gateway-attempts'))
  const timing = res.headers.get('server-timing')?.match(/dispatch;dur=(\d+), gateway;dur=(\d+)/)
  assert.ok(timing && Number(timing[2]) >= Number(timing[1]), 'Missing or invalid Server-Timing')
  const choices = worker.chains[model].map(n => `${n.originName}/${n.model}`)
  assert.ok(choices.includes(node), `Unexpected route ${model} -> ${node}`)
  assert.equal(body.choices[0].message.content, 'ok from ' + node.split('/')[0])
  if (model === 'timeout') {
    assert.equal(node, 'good/m-good')
    assert.ok(attempts >= 2 && wall >= 1900, 'Timeout node was bypassed')
  } else assert.equal(attempts, 1)
  return { wall, dispatch: Number(timing[1]), gateway: Number(timing[2]), node, attempts }
}

function stats(rows) {
  const metrics = {}
  for (const key of ['wall', 'dispatch', 'gateway']) {
    const sorted = rows.map(r => r[key]).sort((a, b) => a - b)
    const mid = Math.floor(sorted.length / 2)
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
    metrics[key + 'MedianMs'] = +median.toFixed(1)
    metrics[key + 'P95Ms'] = +sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(1)
  }
  return { samples: rows.length, ...metrics, attempts: [...new Set(rows.map(r => r.attempts))] }
}

const workers = await Promise.all(bases.map(prepare))
assert.notEqual(workers[0].chains.keys[0].id, workers[1].chains.keys[0].id, 'Shared D1 detected')
const order = i => i % 2 ? [...workers].reverse() : workers
try {
  for (const w of workers) await w.api('gw/settings', 'PATCH', policy)
  for (const model of ['keys', 'rr3']) {
    const before = await hits()
    const expected = { good: 0, g2: 0, g3: 0 }
    for (let i = -5; i < samples; i++) {
      for (const w of order(i)) {
        const row = await post(w, model)
        expected[row.node.split('/')[0]]++
        if (i >= 0) w[model].push(row)
      }
    }
    const after = await hits()
    for (const [name, count] of Object.entries(expected)) {
      assert.equal((after[name] || 0) - (before[name] || 0), count, `Unexpected ${name} requests; run benchmark in isolation`)
    }
  }
  for (const w of workers) {
    assert.equal(new Set(w.rr3.map(r => r.node)).size, Math.min(3, samples))
    await w.api('gw/settings', 'PATCH', { routing_mode: 'fallback' })
  }
  for (let i = 0; i < failures; i++) {
    for (const w of order(i)) {
      await w.api('gw_chain_nodes/' + w.chains.timeout[0].id, 'PATCH', {
        fail_count: 0, ban_count: 0, last_error: '', banned_until: '', cooldown_until: '',
      })
      const before = await hits()
      const row = await post(w, 'timeout')
      const after = await hits()
      assert.equal(after.slow - (before.slow || 0), row.attempts - 1, 'Unexpected slow requests; run benchmark in isolation')
      assert.equal(after.good - before.good, 1, 'Expected one successful backup request')
      w.timeout.push(row)
    }
  }
} finally {
  await Promise.all(workers.map(w => w.api('gw/settings', 'PATCH', w.restore)))
}
const results = workers.map(w => ({ base: w.base, keys: stats(w.keys), rr3: stats(w.rr3), timeout: stats(w.timeout) }))
console.log(JSON.stringify(results, null, 2))
if (process.env.BENCH_OUTPUT) await writeFile(process.env.BENCH_OUTPUT, JSON.stringify(results, null, 2))
