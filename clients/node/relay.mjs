import { createServer } from 'node:http'
import { once } from 'node:events'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGatewayTransport } from './index.mjs'

const postPath = /^\/v1\/(?:chat\/completions|completions|embeddings|moderations|audio\/(?:speech|transcriptions|translations)|images\/(?:generations|edits|variations)|responses|rerank)\/?$/
const forwardHeaders = ['authorization', 'content-type', 'content-encoding', 'accept',
  'idempotency-key', 'x-client-request-id', 'digest', 'content-digest', 'content-md5', 'signature']
const responseHeader = /^(content-type|content-disposition|retry-after|request-id|x-request-id|x-should-retry|x-accel-buffering|x-gateway-(?:attempts|node)|x-ratelimit-[a-z-]+|server-timing|www-authenticate|cf-ray|cf-placement)$/
const maxBuffered = 4 * 1024 * 1024

function fail(res, status, message) {
  if (res.destroyed) return
  if (res.headersSent) return res.destroy()
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-should-retry': 'false', connection: 'close' })
  res.end(JSON.stringify({ error: { type: 'local_transport_error', message } }))
}

// The destination is supplied only at server creation, never by an incoming URL.
// CLI uses the single production gateway. Loopback destinations are for tests.
export async function startRelay({ baseURL, port = 0, gzip = true, fallbackDelay = 400 } = {}) {
  const target = new URL(baseURL)
  if (target.href !== 'https://llm.ws6.us.ci/v1' &&
      !/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(target.href)) throw new TypeError('Invalid gateway')
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError('Invalid local port')
  const transport = createGatewayTransport(target, { gzip, preferIPv4: true, fallbackDelay })
  const server = createServer({ headersTimeout: 15000, requestTimeout: 120000, keepAliveTimeout: 60000 })
  let authority
  const active = new Map()
  let buffered = 0
  let stopping

  async function handle(req, res) {
    if (stopping) return fail(res, 503, 'Stopping')
    if (req.headers.host !== authority || req.headers.origin !== undefined || req.headers['sec-fetch-site'] !== undefined) {
      return fail(res, 403, 'Local native clients only')
    }
    const path = req.url.split('?', 1)[0]
    const post = req.method === 'POST' && postPath.test(path)
    if (!post && !(req.method === 'GET' && path === '/v1/models')) return fail(res, 404, 'Unknown API path')
    if (post && !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
      return fail(res, 415, 'Gateway expects application/json')
    }
    if (active.size >= 64) return fail(res, 503, 'Too many active calls')
    const controller = new AbortController()
    active.set(req, controller)
    const { signal } = controller
    const cancel = () => { if (!res.writableFinished) controller.abort() }
    res.once('close', cancel)
    req.once('aborted', cancel)
    try {
      const headers = {}
      for (const key of forwardHeaders) if (req.headers[key] !== undefined) headers[key] = req.headers[key]
      // Forward the only query used by this Worker, never credentials from a URL.
      const url = new URL(path, target.origin)
      const chain = new URL(req.url, target.origin).searchParams.get('chain_id')
      if (post && chain) url.searchParams.set('chain_id', chain)
      const init = { method: req.method, headers, signal }
      let reserve = 0
      if (post) {
        const length = req.headers['content-length']
        if (length !== undefined && !/^\d+$/.test(length)) return fail(res, 400, 'Invalid Content-Length')
        const size = Number(length)
        if (Number.isSafeInteger(size) && size <= maxBuffered && buffered + size <= 16 * 1024 * 1024) {
          reserve = size
          buffered += reserve
        } else {
          // Avoid full buffering on larger requests and streamed/chunked uploads.
          init.body = req
          init.duplex = 'half'
        }
      }
      let upstream
      try {
        if (post && !init.body) {
          // A single allocation also bounds memory for many tiny incoming chunks.
          const bytes = Buffer.alloc(reserve)
          let offset = 0
          for await (const chunk of req) {
            signal.throwIfAborted()
            if (offset + chunk.length > reserve) throw new Error('Invalid buffered request')
            offset += chunk.copy(bytes, offset)
          }
          if (offset !== reserve) throw new Error('Incomplete request')
          init.body = bytes
        }
        signal.throwIfAborted()
        upstream = await transport.fetch(url, init)
      } finally {
        buffered -= reserve
        delete init.body
      }
      // Fetch has decoded Content-Encoding. Never forward its original length,
      // cookies, hop-by-hop headers or a compressed-body marker to the caller.
      const out = { 'cache-control': 'private, no-store, no-transform' }
      for (const [name, value] of upstream.headers) if (responseHeader.test(name)) out[name] = value
      res.writeHead(upstream.status, out)
      if (!upstream.body) return res.end()
      res.flushHeaders()
      await pipeline(Readable.fromWeb(upstream.body), res, { signal })
    } finally {
      active.delete(req)
      res.off('close', cancel)
      req.off('aborted', cancel)
    }
  }

  server.on('request', (req, res) => {
    handle(req, res).catch(() => fail(res, 502, 'Gateway request interrupted; not replayed'))
  })
  server.on('connect', (_, socket) => socket.destroy())
  server.on('upgrade', (_, socket) => socket.destroy())
  server.listen({ host: '127.0.0.1', port, exclusive: true })
  try { await once(server, 'listening') } catch (err) { await transport.destroy(); throw err }
  authority = '127.0.0.1:' + server.address().port
  function close() {
    if (stopping) return stopping
    const stopped = new Promise(resolve => server.close(resolve))
    stopping = Promise.all([stopped, transport.destroy()]).then(() => {})
    for (const [req, controller] of active) {
      controller.abort()
      req.destroy()
    }
    server.closeAllConnections()
    return stopping
  }
  return { baseURL: 'http://' + authority + '/v1', warmup: transport.warmup, close }
}
