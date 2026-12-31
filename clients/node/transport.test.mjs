import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { PassThrough } from 'node:stream'
import { setTimeout as wait } from 'node:timers/promises'
import { gunzipSync } from 'node:zlib'
import { createGatewayTransport } from './index.mjs'
import { createConnector } from './connect.mjs'

const big = JSON.stringify({ messages: [{ role: 'user', content: 'Hello 你好 🌏 '.repeat(4096) }] })
const post = { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: big }
async function setup(t, gzip = true, config) {
  const seen = []
  const srv = createServer(async (req, res) => {
    const parts = []
    for await (const chunk of req) parts.push(chunk)
    const data = Buffer.concat(parts)
    const encoded = req.headers['content-encoding']
    seen.push({ path: req.url, auth: req.headers.authorization, port: req.socket.remotePort,
      encoded, length: data.length, body: (encoded === 'gzip' ? gunzipSync(data) : data).toString() })
    if (req.method === 'OPTIONS') res.writeHead(204, gzip ? { 'accept-encoding': 'gzip, identity' } : {}).end()
    else if (req.url.endsWith('/misdirected')) res.writeHead(421).end('misdirected')
    else if (req.url.endsWith('/redirect')) res.writeHead(307, { location: '/v1/replay' }).end()
    else if (req.url.endsWith('/stream')) res.writeHead(200, { 'content-type': 'text/event-stream' }).write('data: first\n\n')
    else res.end('ok')
  })
  srv.listen(0, '127.0.0.1')
  await once(srv, 'listening')
  const url = 'http://127.0.0.1:' + srv.address().port + '/api/gw/v1'
  const transport = createGatewayTransport(url, config)
  t.after(async () => { await transport.destroy(); srv.closeAllConnections(); srv.close() })
  return { url, transport, seen }
}

test('preflight has no credentials, coalesces, and enables gzip on a reused connection', async t => {
  const { url, transport, seen } = await setup(t)
  const headers = new Headers({ ...post.headers, authorization: 'Bearer fixture', 'content-length': String(Buffer.byteLength(big)) })
  const [cap] = await Promise.all([transport.warmup(), transport.warmup()])
  assert.equal(cap.gzip, true)
  const response = await transport.fetch(new URL(url + '/responses'), { ...post, headers })
  assert.equal(await response.text(), 'ok')
  assert.equal(seen.length, 2)
  assert.equal(seen[0].auth, undefined)
  assert.equal(seen[0].port, seen[1].port)
  assert.equal(seen[1].auth, 'Bearer fixture')
  assert.equal(seen[1].encoded, 'gzip')
  assert.ok(seen[1].length < Buffer.byteLength(big) / 2)
  assert.equal(seen[1].body, big)
  assert.ok(!headers.has('content-encoding'))
  await transport.close()
})

test('no automatic preflight on request path; old Worker remains compatible', async t => {
  const { url, transport, seen } = await setup(t, false)
  await (await transport.fetch(url + '/responses', post)).text()
  assert.equal((await transport.warmup()).gzip, false)
  await (await transport.fetch(url + '/responses', post)).text()
  assert.deepEqual(seen.map(x => x.body), [big, '', big])
  assert.ok(seen.every(x => !x.encoded))
})

test('small, signed, already encoded, oversized and non-JSON bodies are not changed', async t => {
  const { url, transport, seen } = await setup(t)
  await transport.warmup()
  for (const patch of [{ body: '{}' }, { headers: { ...post.headers, digest: 'fixture' } },
    { headers: { ...post.headers, 'content-encoding': 'identity' } }, { body: 'a'.repeat(4194305) },
    { headers: { 'content-type': 'text/plain' } }]) {
    const init = { ...post, ...patch }
    await (await transport.fetch(url + '/responses', init)).text()
    assert.equal(seen.at(-1).body, init.body)
    assert.notEqual(seen.at(-1).encoded, 'gzip')
  }
})

test('421 is returned intact without a second dispatch of plain or gzip POSTs', async t => {
  const { url, transport, seen } = await setup(t)
  await transport.warmup()
  for (const body of ['{}', Buffer.from(big), new Blob([big])]) {
    const res = await transport.fetch(url + '/misdirected', { ...post, body })
    assert.equal(res.status, 421)
    assert.equal(await res.text(), 'misdirected')
  }
  assert.deepEqual(seen.slice(1).map(row => row.body), ['{}', big, big])
  assert.equal(seen[2].encoded, 'gzip')
})

test('rejects cross-origin/other-prefix targets, Host overrides, and redirects without replay', async t => {
  const { url, transport, seen } = await setup(t)
  assert.throws(() => createGatewayTransport('http://example.org/v1'))
  await assert.rejects(transport.fetch('https://example.org/v1/responses', post), /outside/)
  await assert.rejects(transport.fetch(url + '/../dashboard', post), /outside/)
  await assert.rejects(transport.fetch(url + '/responses', { headers: { host: 'example.org' } }), /Host/)
  await assert.rejects(transport.fetch(url + '/redirect', post))
  assert.equal(seen.length, 1)
})

test('SSE first chunk is readable before EOF; abort is propagated', { timeout: 4000 }, async t => {
  const { url, transport, seen } = await setup(t)
  const ac = new AbortController()
  const res = await transport.fetch(url + '/stream', { ...post, signal: ac.signal })
  const reader = res.body.getReader()
  assert.equal(new TextDecoder().decode((await reader.read()).value), 'data: first\n\n')
  ac.abort()
  await assert.rejects(reader.read())
  await assert.rejects(transport.fetch(url + '/responses', { ...post, signal: ac.signal }))
  assert.equal(seen.length, 1)
})

const target = { protocol: 'https:', hostname: 'gateway.example', host: 'gateway.example', port: 443 }
const resolve = async () => [{ address: '192.0.2.1' }, { address: '192.0.2.2' }]

test('a stalled handshake loses to a second verified socket; callback runs once', async () => {
  const calls = []
  const connect = createConnector({ resolve, delay: 10, dial(options, cb) {
    const s = new PassThrough()
    calls.push({ s, options })
    if (calls.length === 2) setImmediate(() => cb(null, s))
    return s
  } })
  let count = 0
  const winner = await new Promise((resolve, reject) => connect(target, (err, s) => { count++; err ? reject(err) : resolve(s) }))
  assert.equal(winner, calls[1].s)
  assert.ok(calls[0].s.destroyed)
  assert.ok(calls.every(c => c.options.servername === target.hostname))
  assert.equal(count, 1)
  winner.destroy()
})

test('dual-stack fallback includes a second IPv4 and forgets addresses removed from DNS', async () => {
  const addresses = ['2001:db8::1', '192.0.2.1', '192.0.2.2']
  const attempts = []
  const connect = createConnector({ delay: 10, preferIPv4: true,
    resolve: async () => addresses.map(address => ({ address })),
    dial(options, cb) {
      const s = new PassThrough()
      attempts.push(options.hostname)
      if (options.hostname === '192.0.2.1') setImmediate(() => s.destroy())
      else setImmediate(() => cb(null, s))
      return s
    },
  })
  const open = () => new Promise((resolve, reject) => connect(target, (err, s) => err ? reject(err) : resolve(s)))
  ;(await open()).destroy()
  assert.deepEqual(attempts, ['192.0.2.1', '192.0.2.2'])
  addresses.splice(1, 2, '192.0.2.3')
  ;(await open()).destroy()
  assert.deepEqual(attempts.slice(2), ['192.0.2.3'])
})

test('unusable v6 plus a stalled v4 cannot exclude the second v4', async () => {
  const attempts = []
  const connect = createConnector({ delay: 10,
    resolve: async () => ['192.0.2.1', '2001:db8::1', '192.0.2.2'].map(address => ({ address })),
    dial(options, cb) {
      const s = new PassThrough()
      attempts.push(s)
      if (options.hostname === '2001:db8::1') setImmediate(() => cb(new Error('no route')))
      if (options.hostname === '192.0.2.2') setImmediate(() => cb(null, s))
      return s
    },
  })
  const winner = await new Promise((resolve, reject) => connect(target, (err, s) => err ? reject(err) : resolve(s)))
  assert.equal(winner, attempts[2])
  assert.ok(attempts[0].destroyed && attempts[1].destroyed)
  winner.destroy()
})

test('IPv6-first DNS still tries both IPv4 addresses, even with a second IPv6 record', async () => {
  const rows = ['2001:db8::1', '2001:db8::2', '192.0.2.1', '192.0.2.2']
  const attempts = []
  const connect = createConnector({ delay: 10, timeout: 1500,
    resolve: async () => rows.map(address => ({ address })),
    dial({ hostname }, cb) {
      const s = new PassThrough()
      attempts.push(hostname)
      if (hostname === rows[0]) setImmediate(() => s.destroy())
      if (hostname === rows[3]) setImmediate(() => cb(null, s))
      return s
    },
  })
  const winner = await new Promise((resolve, reject) => connect(target, (err, s) => err ? reject(err) : resolve(s)))
  winner.destroy()
  assert.deepEqual(attempts, [rows[0], rows[2], rows[3]])
})

test('one failure starts backup immediately; both failures close the attempt', async () => {
  let n = 0
  const connect = createConnector({ resolve, delay: 5000, dial(_, cb) {
    n++
    const s = new PassThrough()
    setImmediate(() => { s.destroy(); cb(new Error('failed')) })
    return s
  } })
  await assert.rejects(new Promise((resolve, reject) => connect(target, e => e ? reject(e) : resolve())), /failed/)
  assert.equal(n, 2)
})

test('cancelling during handshake destroys pending sockets and cancels backup', async () => {
  const sockets = []
  const connect = createConnector({ resolve, delay: 30, dial() {
    const s = new PassThrough(); sockets.push(s); return s
  } })
  const pending = connect(target, () => assert.fail('cancelled'))
  await new Promise(resolve => setImmediate(resolve))
  pending.destroy()
  await wait(50)
  assert.equal(sockets.length, 1)
  assert.ok(sockets[0].destroyed)
})
