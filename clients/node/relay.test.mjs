import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { once } from 'node:events'
import { gzipSync, gunzipSync } from 'node:zlib'
import { startRelay } from './relay.mjs'

const text = JSON.stringify({ model: 'test', input: '新会话🌏'.repeat(6200) })
const post = { method: 'POST', body: text, headers: { authorization: 'Bearer fixture', 'content-type': 'application/json' } }
async function setup(t, options = {}) {
  const seen = []
  const active = new Set()
  const srv = createServer(async (req, res) => {
    const parts = []
    for await (const part of req) parts.push(part)
    const raw = Buffer.concat(parts)
    const gzip = req.headers['content-encoding'] === 'gzip'
    const entry = { url: req.url, headers: req.headers, port: req.socket.remotePort, gzip,
      bytes: raw.length, body: (gzip ? gunzipSync(raw) : raw).toString() }
    seen.push(entry)
    if (req.method === 'OPTIONS') return res.writeHead(204, options.legacy ? {} : { 'accept-encoding': 'gzip, identity' }).end()
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: String(seen.length) }] }))
    if (!req.headers.authorization) return res.writeHead(401).end('not authenticated')
    if (req.url === '/v1/audio/speech') {
      res.writeHead(201, { 'content-type': 'audio/wav', 'x-request-id': 'fixture', 'x-ratelimit-remaining-requests': '6' })
      if (options.blob) {
        for (let i = 0; i < options.blob.length; i += 65536) {
          if (!res.write(options.blob.subarray(i, i + 65536))) await once(res, 'drain')
        }
        return res.end()
      }
      return res.end(Buffer.from([0, 254, 255, 13, 10]))
    }
    if (entry.body.includes('"mode":"wait"')) {
      entry.closed = once(res, 'close')
      options.waiting.resolve(entry)
      return
    }
    if (req.url === '/v1/chat/completions') {
      active.add(res)
      entry.closed = once(res, 'close')
      res.once('close', () => active.delete(res))
      res.writeHead(200, { 'content-type': 'text/event-stream', 'x-accel-buffering': 'no' })
      return res.write('data: first\r\n\r\n')
    }
    if (req.url === '/v1/rerank') return res.writeHead(429, { 'retry-after': '9' }).end('slow')
    if (entry.body.includes('"mode":"redirect"')) return res.writeHead(307, { location: '/v1/completions' }).end()
    if (entry.body.includes('"mode":"reset"')) return req.socket.destroy()
    const value = gzipSync('response 🌏')
    res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip', 'content-length': value.length,
      'x-should-retry': 'true', 'set-cookie': 'unused=1', 'x-gateway-attempts': '1', 'server-timing': 'input;dur=7' })
    res.end(value)
  })
  srv.listen(0, '127.0.0.1')
  await once(srv, 'listening')
  const relay = await startRelay({ baseURL: 'http://127.0.0.1:' + srv.address().port + '/v1' })
  t.after(async () => { await relay.close(); srv.closeAllConnections(); srv.close() })
  return { relay, url: relay.baseURL, seen, active }
}

test('gzip via loopback preserves UTF-8, strips cookies, keeps only chain_id and reuses transport', async t => {
  const { relay, url, seen } = await setup(t)
  assert.deepEqual(await relay.warmup(), { gzip: true })
  const r = await fetch(url + '/responses?chain_id=abc&unknown=no', {
    ...post, headers: { ...post.headers, cookie: 'unused=0', 'x-admin-token': 'unused' },
  })
  assert.equal(await r.text(), 'response 🌏')
  assert.equal(r.headers.get('server-timing'), 'input;dur=7')
  assert.equal(r.headers.get('x-gateway-attempts'), '1')
  for (const key of ['content-encoding', 'content-length', 'set-cookie']) assert.equal(r.headers.get(key), null)
  assert.equal(r.headers.get('x-should-retry'), 'true')
  assert.equal(seen.length, 2)
  const [pre, main] = seen
  assert.equal(pre.port, main.port)
  assert.equal(pre.headers.authorization, undefined)
  assert.equal(main.headers.cookie, undefined)
  assert.equal(main.headers['x-admin-token'], undefined)
  assert.equal(main.headers.authorization, 'Bearer fixture')
  assert.equal(main.url, '/v1/responses?chain_id=abc')
  assert.equal(main.body, text)
  assert.ok(main.gzip && main.bytes < Buffer.byteLength(text) / 2)
})

test('legacy gateway, already compressed, chunked and >4 MiB JSON are passed through', async t => {
  const { relay, url, seen } = await setup(t, { legacy: true })
  assert.deepEqual(await relay.warmup(), { gzip: false })
  for (const body of [text, gzipSync(text), 'x'.repeat(4194305), (async function* () { yield text.slice(0, 5); yield text.slice(5) })()]) {
    const headers = { ...post.headers }
    if (Buffer.isBuffer(body)) headers['content-encoding'] = 'gzip'
    const r = await fetch(url + '/embeddings', { ...post, headers, body, duplex: 'half' })
    assert.equal(r.status, 200)
    await r.text()
    assert.equal(seen.at(-1).gzip, Buffer.isBuffer(body))
    assert.equal(seen.at(-1).body, typeof body === 'string' ? body : text)
  }
})

test('no cached models or auth, response status and headers survive, no retries', async t => {
  const { url, seen } = await setup(t)
  const list = async () => (await (await fetch(url + '/models')).json()).data[0].id
  assert.notEqual(await list(), await list())
  const r = await fetch(url + '/rerank', post)
  assert.equal(r.status, 429)
  assert.equal(r.headers.get('retry-after'), '9')
  assert.equal(await r.text(), 'slow')
  const missing = await fetch(url + '/responses', { ...post, headers: { 'content-type': 'application/json' } })
  assert.equal(missing.status, 401)
  assert.equal(await missing.text(), 'not authenticated')
  for (const mode of ['redirect', 'reset']) {
    const bad = await fetch(url + '/responses', { ...post, body: JSON.stringify({ mode }) })
    assert.equal(bad.status, 502)
    assert.equal(bad.headers.get('x-should-retry'), 'false')
    assert.ok(!(await bad.text()).includes('fixture'))
  }
  assert.equal(seen.length, 6)
})

test('binary status and bytes are intact', async t => {
  const { url } = await setup(t)
  const r = await fetch(url + '/audio/speech', post)
  assert.equal(r.status, 201)
  assert.equal(r.headers.get('x-request-id'), 'fixture')
  assert.equal(r.headers.get('x-ratelimit-remaining-requests'), '6')
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [0, 254, 255, 13, 10])
})

test('first SSE is delivered before EOF, cancelling closes the upstream without a replay', { timeout: 4500 }, async t => {
  const { relay, url, seen } = await setup(t)
  await relay.warmup()
  const ac = new AbortController()
  const r = await fetch(url + '/chat/completions', { ...post, signal: ac.signal })
  assert.equal(r.headers.get('x-accel-buffering'), 'no')
  const reader = r.body.getReader()
  assert.equal(new TextDecoder().decode((await reader.read()).value), 'data: first\r\n\r\n')
  ac.abort()
  await seen.at(-1).closed
  assert.equal(seen.length, 2)
})

test('cancellation before upstream headers aborts the call and is never retried', { timeout: 4500 }, async t => {
  const waiting = Promise.withResolvers()
  const { relay, url, seen } = await setup(t, { waiting })
  await relay.warmup()
  const ac = new AbortController()
  const result = assert.rejects(fetch(url + '/responses', {
    ...post, body: '{"mode":"wait"}', signal: ac.signal,
  }), { name: 'AbortError' })
  const entry = await waiting.promise
  ac.abort()
  await Promise.all([result, entry.closed])
  assert.equal(seen.length, 2)
})

test('normal SSE and DONE are not rewritten', { timeout: 4500 }, async t => {
  const { url, active } = await setup(t)
  const r = await fetch(url + '/chat/completions', post)
  for (const res of active) res.end('data: [DONE]\n\n')
  assert.equal(await r.text(), 'data: first\r\n\r\ndata: [DONE]\n\n')
})

test('loopback, fixed destination, exact Host and native API methods only', async t => {
  const { url, seen } = await setup(t)
  await assert.rejects(startRelay({ baseURL: 'https://example.org/v1' }), /Invalid gateway/)
  await assert.rejects(startRelay({ baseURL: 'https://llm.ws6.us.ci/v1?q=1' }), /Invalid gateway/)
  assert.equal(new URL(url).hostname, '127.0.0.1')
  for (const [path, options, status] of [['/models', { headers: { origin: 'https://example.org' } }, 403],
    ['/models', { headers: { 'sec-fetch-site': 'cross-site' } }, 403], ['/../api/gw/dashboard', {}, 404],
    ['/models', post, 404], ['/responses', { ...post, headers: { 'content-type': 'text/plain' } }, 415]]) {
    const r = await fetch(url + path, options)
    assert.equal(r.status, status)
    await r.text()
  }
  const req = request(url + '/models', { headers: { host: 'example.org' } })
  req.end()
  const [res] = await once(req, 'response')
  res.resume()
  assert.equal(res.statusCode, 403)
  assert.equal(seen.length, 0)
})

test('disconnect during a chunked upload closes the upstream before EOF', { timeout: 5000 }, async t => {
  const started = Promise.withResolvers()
  const closed = Promise.withResolvers()
  const seen = []
  const upstream = createServer((req, res) => {
    seen.push(req.url)
    req.on('error', () => {})
    req.once('data', chunk => started.resolve(chunk.toString()))
    res.once('close', () => closed.resolve(req.complete))
    req.resume()
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  t.after(() => { upstream.closeAllConnections(); upstream.close() })
  const relay = await startRelay({ baseURL: 'http://127.0.0.1:' + upstream.address().port + '/v1' })
  t.after(() => relay.close())
  const req = request(relay.baseURL + '/responses', { method: 'POST', headers: post.headers })
  req.on('error', () => {})
  t.after(() => req.destroy())
  req.write('{"input":') // No Content-Length and no end(): forward the first chunk now.
  assert.equal(await started.promise, '{"input":')
  req.destroy()
  assert.equal(await closed.promise, false)
  assert.deepEqual(seen, ['/v1/responses'])
})

test('shutdown releases a partial fixed-size input and a live SSE without replay', { timeout: 5000 }, async t => {
  const { relay, url, seen } = await setup(t)
  const r = await fetch(url + '/chat/completions', post)
  const reader = r.body.getReader()
  assert.equal(new TextDecoder().decode((await reader.read()).value), 'data: first\r\n\r\n')
  const req = request(url + '/responses', { method: 'POST', headers: {
    ...post.headers, 'content-length': '1048576', expect: '100-continue',
  } })
  req.on('error', () => {})
  t.after(() => req.destroy())
  const disconnected = new Promise(resolve => req.once('close', resolve))
  const accepted = once(req, 'continue')
  req.flushHeaders()
  await accepted
  await new Promise(resolve => req.write(Buffer.alloc(128, 1), resolve))
  const interrupted = assert.rejects(reader.read())
  const stopping = relay.close()
  assert.equal(relay.close(), stopping)
  await Promise.all([stopping, disconnected, interrupted, seen[0].closed])
  assert.deepEqual(seen.map(row => row.url), ['/v1/chat/completions'])
  await assert.rejects(fetch(url + '/models'))
})

test('large chunked binary reply reaches the client byte-for-byte', { timeout: 5000 }, async t => {
  const blob = Buffer.alloc(5 * 1024 * 1024 + 7, Buffer.from([0, 0xfe, 0xff, 13, 10]))
  const { url, seen } = await setup(t, { blob })
  const response = await fetch(url + '/audio/speech', post)
  assert.equal(response.status, 201)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), blob)
  assert.equal(seen.length, 1)
})
