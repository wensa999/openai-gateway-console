import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { PassThrough } from 'node:stream'
import { buildConnector } from 'undici'

// Only TLS handshakes compete. Undici gets exactly one verified socket and
// is the only component that writes HTTP headers or a request body.
export function createConnector({ delay = 700, timeout = 12000, resolve = lookup, preferIPv4 = false,
  dial = buildConnector({ allowH2: true, preferH2: true, timeout, keepAliveInitialDelay: 15000 }) } = {}) {
  let lastGood
  return (options, callback) => {
    if (options.protocol !== 'https:' || isIP(options.hostname) || delay === 0) return dial(options, callback)
    const sockets = new Set()
    // Undici destroys the returned stream if the queue empties during connection.
    const pending = new PassThrough()
    const queue = []
    let done = false, stagger
    const deadline = setTimeout(() => finish(new Error('Gateway connect timeout')), timeout)
    function finish(err, winner) {
      if (done) return
      done = true
      clearTimeout(deadline)
      clearTimeout(stagger)
      for (const s of sockets) if (s !== winner) s.destroy()
      sockets.clear()
      if (pending.destroyed) { winner?.destroy(); return }
      pending.destroy()
      callback(err, winner)
    }
    pending.once('close', () => finish())
    function start(address) {
      if (done || pending.destroyed) return
      let socket, settled = false
      function failed(error) {
        if (done || settled) return
        settled = true
        sockets.delete(socket)
        socket?.destroy()
        if (queue.length) startNext()
        else if (!sockets.size) finish(error)
      }
      try {
        socket = dial({ ...options, hostname: address, servername: options.hostname }, (err, connected) => {
          if (err) return failed(err)
          if (done || settled || pending.destroyed) return connected.destroy()
          settled = true
          lastGood = address
          finish(null, connected)
        })
        if (!done && !settled) {
          sockets.add(socket)
          // A close without a TLS error must not wait for the overall deadline.
          socket.once('close', () => failed(new Error('Socket closed before TLS handshake')))
        }
      } catch (err) { failed(err) }
    }
    function startNext() {
      clearTimeout(stagger)
      if (done || pending.destroyed) return
      const address = queue.shift()
      if (queue.length) stagger = setTimeout(startNext, delay)
      if (address) start(address)
    }
    resolve(options.hostname, { all: true }).then(rows => {
      if (done || pending.destroyed) return
      const addresses = [...new Set(rows.map(row => row.address).filter(a => isIP(a)))]
      if (!addresses.length) return finish(new Error('No gateway addresses'))
      // Never pin an IP across DNS changes. On dual-stack networks retain the
      // second IPv4 option even if the alternate family has no usable route.
      const first = addresses.includes(lastGood) ? lastGood :
        (preferIPv4 && addresses.find(a => isIP(a) === 4)) || addresses[0]
      const other = addresses.find(a => isIP(a) !== isIP(first))
      const same = addresses.find(a => a !== first && isIP(a) === isIP(first))
      queue.push(first)
      if (preferIPv4 && isIP(first) === 4) queue.push(...[same, other].filter(Boolean))
      else {
        const secondV4 = addresses.find(a => a !== first && a !== other && isIP(a) === 4)
        queue.push(...[other, secondV4 || same].filter(Boolean))
      }
      startNext()
    }, finish)
    return pending
  }
}
