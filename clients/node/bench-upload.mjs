// Two independent seeded local Workers only. Pace bytes delivered to each Worker,
// not inference time. No credentials or payloads are printed.
import { createServer, request } from 'node:http'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { createGatewayTransport } from './index.mjs'
import { startRelay } from './relay.mjs'

const bases = (process.env.BENCH_BASES || '').split(',')
assert.equal(bases.length, 2)
assert.equal(new Set(bases).size, 2)
const rate = Number(process.env.UPLOAD_MBPS || 4)
assert.ok(rate >= 1 && rate <= 1000)
const ids = []
for (const base of bases) {
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/)
  const res = await fetch(base + '/api/gw/dashboard', { redirect: 'error', headers: { 'x-admin-token': 'test-admin-dev' } })
  assert.equal(res.status, 200)
  const state = await res.json()
  assert.ok(state.settings.gateway_key === 'sk-gw-test-key' && state.origins.length === 10 &&
    state.origins.every(o => o.base_url.startsWith('http://127.0.0.1:8798/')))
  const id = state.chains.find(c => c.enabled && c.alias === 'keys')?.id
  assert.ok(id && !ids.includes(id))
  ids.push(id)
}

// Reproducible mixed-language fixture including unique inputs, not one repeated character.
let seed = 47
function word() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
  return seed.toString(36)
}
const body = JSON.stringify({ model: 'keys', stream: true,
  messages: Array.from({ length: 480 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user',
    content: '第 ' + i + ' 轮。Check region and status for each ID; 保留响应顺序和原始数值。\n' +
      Array.from({ length: 8 }, () => JSON.stringify({ region: word(), id: word(), value: word() })).join('\n') })),
})
const auth = { authorization: 'Bearer sk-gw-test-key', 'content-type': 'application/json' }
const entries = []
async function setup(name, base, gzip, viaRelay = false) {
  let wire, encoded
  const proxy = createServer((req, res) => {
    if (req.url !== '/v1/chat/completions' || !['OPTIONS', 'POST'].includes(req.method)) return res.writeHead(404).end()
    const { host, connection, ...headers } = req.headers
    const forward = request(base + req.url, { method: req.method, headers }, r => {
      res.writeHead(r.statusCode, r.headers)
      r.pipe(res)
    })
    forward.on('error', err => res.destroy(err))
    res.on('close', () => { if (!res.writableFinished) forward.destroy() })
    if (req.method === 'OPTIONS') return forward.end()
    wire = 0
    encoded = headers['content-encoding'] === 'gzip'
    const start = performance.now()
    async function pump() {
      for await (const chunk of req) {
        wire += chunk.length
        const ms = wire * 8 / (rate * 1000) - (performance.now() - start)
        if (ms > 0) await wait(ms)
        forward.write(chunk)
      }
      forward.end()
    }
    pump().catch(e => forward.destroy(e))
  })
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  const url = 'http://127.0.0.1:' + proxy.address().port + '/v1'
  const relay = viaRelay ? await startRelay({ baseURL: url }) : undefined
  const client = relay || createGatewayTransport(url, { gzip })
  const values = []
  async function run(record) {
    const start = performance.now()
    const send = viaRelay ? fetch : client.fetch
    const response = await send((relay?.baseURL || url) + '/chat/completions', {
      method: 'POST', body, headers: auth, signal: AbortSignal.timeout(15000), redirect: 'error',
    })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('x-gateway-attempts'), '1')
    assert.equal(encoded, gzip)
    let first, text = ''
    for await (const chunk of response.body) {
      text += Buffer.from(chunk).toString()
      if (first === undefined && text.includes('hello ')) first = performance.now() - start
    }
    assert.ok(first > 0 && text.includes('stream') && text.includes('[DONE]'))
    if (record) values.push(Math.round(first))
  }
  entries.push({ run, summary: () => ({ name, bytes: wire, firstEventMedianMs: [...values].sort((a,b) => a-b)[2], samplesMs: values }),
    async close() { await client.close(); proxy.closeAllConnections(); proxy.close() } })
  const cap = await client.warmup()
  assert.equal(cap.gzip, gzip)
}
const hits = async () => (await (await fetch('http://127.0.0.1:8798/')).json()).good || 0
try {
  await setup('old', bases[0], false)
  await setup('new', bases[1], false)
  await setup('new-gzip', bases[1], true)
  if (process.env.BENCH_RELAY === '1') await setup('new-relay', bases[1], true, true)
  const start = await hits()
  for (let round = 0; round <= 5; round++) {
    for (let j = 0; j < entries.length; j++) await entries[(round + j) % entries.length].run(round !== 0)
  }
  const upstreamHits = (await hits()) - start
  assert.equal(upstreamHits, 6 * entries.length)
  console.log(JSON.stringify({ fixture: 'local SSE', simulatedUploadMbps: rate, upstreamHits, samples: entries.map(e => e.summary()) }))
} finally {
  await Promise.all(entries.map(e => e.close()))
}
