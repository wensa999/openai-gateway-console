import { startRelay } from './relay.mjs'

async function main() {
  const relay = await startRelay({ baseURL: 'https://llm.ws6.us.ci/v1', port: 18931 })
  console.log('Local API: ' + relay.baseURL)
  console.log('Upstream: https://llm.ws6.us.ci/v1 | Keep the original API key in your client.')
  console.log('Ctrl+C stops the relay. No system proxy or DNS settings are changed.')
  let running = true
  const stop = () => { running = false; void relay.close() }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  if (process.platform === 'win32') process.once('SIGBREAK', stop)
  try {
    const cap = await relay.warmup()
    if (running) console.log('Ready. JSON upload gzip: ' + (cap.gzip ? 'on' : 'off'))
  } catch {
    if (running) console.log('Warmup unavailable; uncompressed requests are still allowed. Restart to retry warmup.')
  }
}

main().catch(err => {
  console.error(err.code === 'EADDRINUSE' ? 'Port 18931 in use. Check the existing process.' : 'Relay startup failed.')
  process.exitCode = 1
})
