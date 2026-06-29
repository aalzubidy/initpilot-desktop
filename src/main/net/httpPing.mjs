// Lightweight liveness probe for deployment URLs — the "just curl the URL and
// see if it's alive" check the dashboard uses. No external dependency; uses the
// Node http/https clients. Read-only: it never touches the engine or the queue.
//
// Returns { ok, status, ms, error? }:
//   ok      — true if the host answered with any HTTP status (it's reachable)
//   status  — the HTTP status code, when one came back
//   ms      — round-trip time in milliseconds
//   error   — a short reason string when the host could not be reached
import http from 'node:http'
import https from 'node:https'

const DEFAULT_TIMEOUT = 6000

export function pingUrl(rawUrl, { timeoutMs = DEFAULT_TIMEOUT } = {}) {
  return new Promise((resolve) => {
    let url
    try {
      url = new URL(rawUrl)
    } catch {
      resolve({ ok: false, error: 'invalid url' })
      return
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      resolve({ ok: false, error: 'unsupported protocol' })
      return
    }

    const client = url.protocol === 'https:' ? https : http
    const start = Date.now()
    let settled = false
    const done = (val) => {
      if (settled) return
      settled = true
      resolve({ ms: Date.now() - start, ...val })
    }

    const req = client.request(
      url,
      {
        method: 'GET',
        timeout: timeoutMs,
        // Self-signed / fresh Let's Encrypt certs shouldn't read as "down" —
        // reachability is what we're probing, not certificate validity.
        rejectUnauthorized: false,
        headers: { 'User-Agent': 'InitPilot-Desktop/health' }
      },
      (res) => {
        // Any HTTP response means the host is reachable. 2xx/3xx = healthy.
        const status = res.statusCode
        res.resume() // drain & free the socket
        done({ ok: status != null && status < 500, status })
      }
    )

    req.on('timeout', () => {
      req.destroy()
      done({ ok: false, error: 'timeout' })
    })
    req.on('error', (err) => {
      done({ ok: false, error: shortError(err) })
    })
    req.end()
  })
}

function shortError(err) {
  const code = err?.code
  if (code === 'ENOTFOUND') return 'host not found'
  if (code === 'ECONNREFUSED') return 'connection refused'
  if (code === 'ETIMEDOUT') return 'timeout'
  if (code === 'ECONNRESET') return 'connection reset'
  return code || err?.message || 'unreachable'
}
