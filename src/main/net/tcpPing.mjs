// TCP reachability probe — answers "is this server reachable on its SSH port?"
// with a plain socket connect. No SSH, no auth, no shell, so it never prompts for
// a password or hangs. Used by the dashboard server cards.
//
// Returns { ok, ms, error? }:
//   ok    — true if the TCP handshake completed (the port is open & reachable)
//   ms    — round-trip time in milliseconds
//   error — short reason when the connection failed
import net from 'node:net'

const DEFAULT_TIMEOUT = 4000

export function pingHost(host, port = 22, { timeoutMs = DEFAULT_TIMEOUT } = {}) {
  return new Promise((resolve) => {
    if (!host) {
      resolve({ ok: false, error: 'no host' })
      return
    }
    const start = Date.now()
    let settled = false
    const done = (val) => {
      if (settled) return
      settled = true
      try {
        socket.destroy()
      } catch {
        /* ignore */
      }
      resolve({ ms: Date.now() - start, ...val })
    }

    const socket = net.createConnection({ host, port: Number(port) || 22 })
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => done({ ok: true }))
    socket.once('timeout', () => done({ ok: false, error: 'timeout' }))
    socket.once('error', (err) => done({ ok: false, error: shortError(err) }))
  })
}

function shortError(err) {
  const code = err?.code
  if (code === 'ENOTFOUND') return 'host not found'
  if (code === 'ECONNREFUSED') return 'connection refused'
  if (code === 'ETIMEDOUT') return 'timeout'
  if (code === 'EHOSTUNREACH') return 'host unreachable'
  if (code === 'ENETUNREACH') return 'network unreachable'
  return code || err?.message || 'unreachable'
}
