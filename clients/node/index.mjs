import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { Client, fetch, Headers, Request } from 'undici'
import { createConnector } from './connect.mjs'

const compress = promisify(gzip)
const maxBytes = 4 * 1024 * 1024

/** One transport per gateway per process; pass fetch to the OpenAI Node SDK. */
export function createGatewayTransport(baseURL, { gzip = true, fallbackDelay = 700, preferIPv4 = false } = {}) {
  const base = new URL(baseURL)
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)
  if ((base.protocol !== 'https:' && !(local && base.protocol === 'http:')) ||
      base.username || base.password || base.search || base.hash || !/^\/(api\/gw\/)?v1\/?$/.test(base.pathname)) {
    throw new TypeError('Expected HTTPS gateway ending in /v1 or /api/gw/v1')
  }
  if (!Number.isInteger(fallbackDelay) || fallbackDelay < 0 || fallbackDelay > 10000) throw new RangeError('Invalid fallback delay')
  const prefix = base.pathname.replace(/\/?$/, '/')
  const client = new Client(base.origin, {
    allowH2: true, connect: createConnector({ delay: fallbackDelay, preferIPv4 }),
    keepAliveTimeout: 90000, keepAliveMaxTimeout: 95000,
    h2Options: { maxConcurrentStreams: 64, pingInterval: 0 },
  })
  let supportsGzip = false
  let warming

  async function send(input, init = {}) {
    // SDK calls use a URL and RequestInit. Don't replay Request/stream bodies to compress them.
    if (typeof input !== 'string' && !(input instanceof URL)) throw new TypeError('Expected a URL or URL string')
    const url = new URL(input)
    if (url.origin !== base.origin || !url.pathname.startsWith(prefix) || url.username || url.password) {
      throw new TypeError('URL outside configured gateway')
    }
    let { body, signal } = init
    signal?.throwIfAborted()
    let headers = new Headers(init.headers)
    if (headers.has('host')) throw new TypeError('Host override is not supported')
    const post = init.method?.toUpperCase() === 'POST'
    const bufferedPost = post && (typeof body === 'string' || Buffer.isBuffer(body))
    if (gzip && supportsGzip && bufferedPost &&
        /^application\/json(?:\s*;|$)/i.test(headers.get('content-type') || '') &&
        !['content-encoding', 'content-digest', 'digest', 'content-md5', 'signature'].some(h => headers.has(h))) {
      const bytes = Buffer.byteLength(body)
      if (bytes >= 16384 && bytes <= maxBytes) {
        const compressed = await compress(body, { level: 1 })
        signal?.throwIfAborted()
        if (compressed.length < bytes * 0.9) {
          headers.delete('content-length')
          headers.set('content-encoding', 'gzip')
          body = compressed
        }
      }
    }
    // Fetch can retry 421 for replayable bodies. Make string/Buffer POSTs a
    // one-shot stream; Request serializes Blob, FormData and streams once.
    // This never affects a 503/429/SSE error or an aborted upload.
    if (bufferedPost) {
      if (typeof body === 'string' && !headers.has('content-type')) headers.set('content-type', 'text/plain;charset=UTF-8')
      const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body)
      headers.set('content-length', String(bytes.length))
      body = new ReadableStream({ start(controller) {
        if (bytes.length) controller.enqueue(bytes)
        controller.close()
      } })
      init = { ...init, duplex: 'half', keepalive: false }
    } else if (post && body !== null && body !== undefined) {
      const request = new Request(url, { method: 'POST', headers, body, duplex: 'half' })
      headers = new Headers(request.headers)
      body = request.body
      init = { ...init, duplex: 'half' }
    }
    return fetch(url, { ...init, body, headers, dispatcher: client, redirect: 'error' })
  }

  function warmup() {
    // No token, model or conversation. No extra round trip on the request path.
    if (warming) return warming
    supportsGzip = false
    warming = send(base.origin + prefix + 'chat/completions', {
      method: 'OPTIONS', signal: AbortSignal.timeout(15000),
    }).then(async response => {
      await response.body?.cancel()
      if (!response.ok) throw new Error('Gateway preflight HTTP ' + response.status)
      supportsGzip = (response.headers.get('accept-encoding') || '').split(',').some(v => v.trim().toLowerCase() === 'gzip')
      return { gzip: gzip && supportsGzip }
    }).finally(() => { warming = undefined })
    return warming
  }
  return { fetch: send, warmup, close: () => client.close(), destroy: () => client.destroy() }
}
