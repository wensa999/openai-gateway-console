// Only a credential-free OPTIONS and public model lists. Alternate sample order.
import assert from 'node:assert/strict'
import { channel } from 'node:diagnostics_channel'
import { createGatewayTransport } from './index.mjs'
import { startRelay } from './relay.mjs'

const args = process.argv.slice(2)
const [url, rounds = '5'] = args.filter(arg => !arg.startsWith('--'))
const base = new URL(url)
const count = Number(rounds)
assert.ok(Number.isInteger(count) && count >= 1 && count <= 20)
const via = args.includes('--relay') ? 'relay' : 'node'
const human = args.includes('--text')
const models = base.href.replace(/\/?$/, '/models')
const rows = []
const connections = { warmup: [], fresh: [], reuse: [] }
let phase = 'warmup'
// Measurements run serially in this process. Exclude the local hop to each relay.
const connected = channel('undici:client:connected')
function record({ socket }) {
  if (base.protocol === 'https:' ? !socket.encrypted : socket.remotePort !== Number(base.port || 80)) return
  connections[phase].push(socket.encrypted ? socket.alpnProtocol || 'no-alpn' : 'http')
}

async function open() {
  if (via === 'relay') {
    const relay = await startRelay({ baseURL: base.href.replace(/\/$/, '') })
    return { warmup: relay.warmup, get: signal => fetch(relay.baseURL + '/models', { signal, redirect: 'error' }), close: relay.close }
  }
  const tr = createGatewayTransport(base)
  return { warmup: tr.warmup, get: signal => tr.fetch(models, { signal }), close: tr.destroy }
}
async function measure(client, kind) {
  phase = kind
  const start = performance.now()
  try {
    const response = await client.get(AbortSignal.timeout(16000))
    const ms = Math.round(performance.now() - start)
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error('HTTP ' + response.status)
    }
    if (!Array.isArray((await response.json()).data)) throw new Error('Invalid model list')
    rows.push({ kind, ms, edge: response.headers.get('cf-ray')?.split('-').pop(), placement: response.headers.get('cf-placement') })
  } catch (err) {
    rows.push({ kind, error: err.cause?.code || err.message })
    process.exitCode = 1
  }
}
function stats(kind) {
  const v = rows.filter(row => row.kind === kind && !row.error).map(row => row.ms).sort((a, b) => a - b)
  const n = v.length
  return { ok: n, count, medianMs: n ? (v[Math.floor(n / 2)] + v[Math.floor((n - 1) / 2)]) / 2 : null }
}

const pooled = await open()
connected.subscribe(record)
try {
  if (human) console.log('Public /models only. No API key or chat. Measuring ' + count + ' pairs...')
  const start = performance.now()
  let gzip = false, preflightError
  try { ({ gzip } = await pooled.warmup()) } catch (err) {
    preflightError = err.cause?.code || err.message
    process.exitCode = 1
  }
  const preflightMs = Math.round(performance.now() - start)
  for (let i = 0; i < count; i++) {
    if (i % 2) await measure(pooled, 'reuse')
    const cold = await open()
    try { await measure(cold, 'fresh') } finally { await cold.close() }
    if (!(i % 2)) await measure(pooled, 'reuse')
    if (human) console.log('  ' + (i + 1) + '/' + count + '  ' + rows.slice(-2).map(row => row.kind + ': ' + (row.error || row.ms + ' ms')).join('  '))
  }
  const fresh = stats('fresh'), reuse = stats('reuse')
  if (human) {
    const show = x => (x.ok ? x.medianMs + ' ms' : 'n/a') + ' (' + x.ok + '/' + count + ' OK)'
    console.log('Median to response headers (not model inference):')
    console.log('  Fresh: ' + show(fresh) + '   Reuse: ' + show(reuse))
    console.log('  Warmup: ' + (preflightError || preflightMs + ' ms') + '   JSON upload gzip: ' + (gzip ? 'on' : 'off'))
    console.log('  Upstream connections: fresh=' + connections.fresh.length + ', warmup=' + connections.warmup.length + ', reconnects=' + connections.reuse.length)
    console.log('  Protocol: ' + ([...new Set(Object.values(connections).flat())].join(', ') || 'n/a'))
  } else {
    console.log(JSON.stringify({ base: base.origin + base.pathname, via, gzip, preflightMs, preflightError, fresh, reuse, connections, rows }))
  }
} finally {
  connected.unsubscribe(record)
  await pooled.close()
}
