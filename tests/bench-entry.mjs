// Measure the public HTTPS entry, never send a token or run inference.
// node tests/bench-entry.mjs https://your-domain/v1 [rounds] [4|6|auto]
import { connect } from 'node:http2'
import { once } from 'node:events'
import { performance } from 'node:perf_hooks'

const [base, count = '5', family = 'auto'] = process.argv.slice(2)
const url = new URL(base)
const rounds = Number(count)
if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
    !/^\/v1\/?$/.test(url.pathname) || !Number.isInteger(rounds) || rounds < 1 || rounds > 20 ||
    !['auto', '4', '6'].includes(family)) throw new Error('Expected https://HOST/v1 [1..20] [auto|4|6]')

async function request(session, method, path) {
  const start = performance.now()
  const stream = session.request({ ':method': method, ':path': path,
    ...(method === 'OPTIONS' ? { origin: 'https://example.org', 'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,content-type' } : {}) })
  let headers, first, text = ''
  stream.on('response', h => { headers = h; first = performance.now() - start })
  stream.setEncoding('utf8')
  stream.end()
  for await (const chunk of stream) {
    text += chunk
    if (text.length > 1024 * 1024) throw new Error('Response too large')
  }
  if (!headers || headers[':status'] !== (method === 'OPTIONS' ? 204 : 200)) throw new Error(`Unexpected HTTP ${headers?.[':status']}`)
  if (path === '/v1/models' && !Array.isArray(JSON.parse(text).data)) throw new Error('Invalid model list')
  return { first, headers, text }
}

const rows = []
for (let i = 0; i < rounds; i++) {
  const start = performance.now()
  const session = connect(url.origin, { ...(family === 'auto' ? {} : { family: Number(family) }), settings: { enablePush: false } })
  session.on('error', () => {}) // connect errors also reject once(); stream errors reject the iterator
  const timer = setTimeout(() => session.destroy(new Error('Round timed out')), 20000)
  try {
    await once(session, 'connect')
    if (session.alpnProtocol !== 'h2') throw new Error('HTTP/2 required')
    const setup = performance.now() - start
    const ip = session.socket.remoteFamily
    const cold = await request(session, 'GET', '/v1/models')
    const options = await request(session, 'OPTIONS', '/v1/chat/completions')
    const warm = await request(session, 'GET', '/v1/models')
    const row = { ip, edge: warm.headers['cf-ray']?.split('-').pop(), placement: warm.headers['cf-placement'],
      setup: Math.round(setup), cold: Math.round(setup + cold.first), options: Math.round(options.first),
      warm: Math.round(warm.first), maxAgeSec: Number(options.headers['access-control-max-age'] || 0),
      timing: warm.headers['server-timing'] }
    rows.push(row)
    console.log(JSON.stringify(row))
    if (i === 0) {
      try {
        const { text } = await request(session, 'GET', '/cdn-cgi/trace')
        console.log(text.split(/\r?\n/).filter(line => /^(colo|loc|warp|http)=/.test(line)).join(' '))
      } catch { console.log('Cloudflare trace unavailable') }
    }
  } catch (err) {
    console.error(`Round ${i + 1}: ${err.code || err.message}`)
  } finally {
    clearTimeout(timer)
    session.destroy()
  }
}
if (rows.length !== rounds) process.exitCode = 1
if (rows.length) {
  const result = { successes: rows.length, rounds, unit: 'ms' }
  for (const key of ['setup', 'cold', 'options', 'warm']) {
    const values = rows.map(r => r[key]).sort((a, b) => a - b)
    const mid = Math.floor(values.length / 2)
    result[key] = { median: (values[mid] + values[Math.floor((values.length - 1) / 2)]) / 2,
      p95: values[Math.ceil(values.length * 0.95) - 1] }
  }
  console.log(JSON.stringify(result))
}
