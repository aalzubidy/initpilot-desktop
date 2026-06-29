// runner — execute one engine op end-to-end: build argv (opSpec) -> spawn (backend)
// -> stream stderr as progress -> buffer stdout -> parse per spec. Never throws to
// the caller; failures come back as a structured result with status:'failed'.
//
// NOTE (M0): `cwd` (the sandbox dir holding servers.json/deployments.json) is passed
// in by the caller. M1 replaces this with workspace/materialize.js + the vault, and
// wraps mutating ops in queue/mutationQueue.js.
import { OP_SPEC, resolveParse } from './opSpec.mjs'
import { parseJson, parseResult } from './outputParser.mjs'
import { getBinPath } from './enginePaths.mjs'
import { getBackend } from '../backends/index.mjs'

/**
 * @param {object} opts
 * @param {string} opts.op
 * @param {object} opts.params           { app?, server?, mode?, subcmd?, extra? }
 * @param {string} opts.cwd              sandbox dir (configs live here)
 * @param {object} [opts.env]
 * @param {(ev: { line: string }) => void} [opts.onProgress]
 * @param {object} [opts.backend]        override (tests)
 * @returns {{ result: Promise<object>, kill: (sig?: string) => void }}
 */
export function runOp({ op, params, cwd, env = {}, onProgress, backend }) {
  const spec = OP_SPEC[op]
  if (!spec) {
    return {
      result: Promise.resolve({ op, status: 'failed', error: `unknown op: ${op}`, exitCode: null }),
      kill: () => {}
    }
  }

  const args = spec.argv(params)
  const parseMode = resolveParse(spec, params)
  const be = backend || getBackend()

  let child
  try {
    const binPath = getBinPath(op) // throws (clear msg) if the engine bin is missing
    child = be.spawn({ engineBinPath: binPath, args, cwd, env })
  } catch (err) {
    return {
      result: Promise.resolve({ op, params, status: 'failed', error: String(err), exitCode: null }),
      kill: () => {}
    }
  }

  let stdout = ''
  let stderr = ''
  let lineBuf = ''

  child.stdout.on('data', (d) => {
    stdout += d
  })
  child.stderr.on('data', (d) => {
    stderr += d
    lineBuf += d
    let idx
    while ((idx = lineBuf.indexOf('\n')) >= 0) {
      const line = lineBuf.slice(0, idx)
      lineBuf = lineBuf.slice(idx + 1)
      onProgress?.({ line })
    }
  })

  const result = new Promise((resolve) => {
    child.on('error', (err) => {
      resolve({ op, params, status: 'failed', error: String(err), exitCode: null, parseMode, stdout, stderr })
    })
    child.on('close', (code) => {
      if (lineBuf) onProgress?.({ line: lineBuf }) // flush trailing partial line
      resolve(finalize({ op, params, parseMode, stdout, stderr, exitCode: code }))
    })
  })

  return { result, kill: (sig) => child.kill(sig || 'SIGTERM') }
}

function finalize({ op, params, parseMode, stdout, stderr, exitCode }) {
  const base = { op, params, exitCode, parseMode, stdout, stderr }

  // Resolve json-or-result to a concrete mode for this invocation.
  let mode = parseMode
  if (mode === 'json-or-result') mode = params.mode === 'apply' ? 'result' : 'json'

  if (mode === 'result') {
    const r = parseResult(stdout, exitCode)
    // A failed apply produces no RESULT-success line; the actual reason (SSH/build/config)
    // is on stderr — or stdout if the script printed there. Surface it as `error`, mirroring
    // the json branch, so the UI shows more than a bare exit code.
    if (r.status === 'failed') {
      const reason = stderrReason(stderr, exitCode)
      const fromStdout =
        !String(stderr).trim() && String(stdout).trim() ? stderrReason(stdout, exitCode) : null
      return { ...base, status: 'failed', error: fromStdout || reason, result: r }
    }
    return { ...base, status: r.status, result: r }
  }

  // json
  const r = parseJson(stdout)
  if (r.ok) {
    return { ...base, status: exitCode === 0 ? 'success' : 'failed', data: r.data }
  }
  // No parseable JSON. If the engine exited non-zero, the actual reason is on
  // stderr (SSH connection/auth failure, missing dependency, bad config) — surface
  // it instead of a useless "empty stdout" parse error.
  if (exitCode !== 0) {
    return { ...base, status: 'failed', error: stderrReason(stderr, exitCode), parseError: r.parseError }
  }
  return { ...base, status: 'failed', parseError: r.parseError }
}

/** Concise failure reason from stderr: drop `==>` progress markers, keep the tail. */
function stderrReason(stderr, exitCode) {
  const raw = String(stderr || '')
  // SSH password auth rejection (sshpass with a wrong/empty password) surfaces as the
  // cryptic "Permission denied, please try again" — translate it into an actionable hint.
  if (/Permission denied, please try again/i.test(raw) || /sshpass: .*[Pp]assword/i.test(raw)) {
    return 'SSH authentication failed — check the saved password for this server.'
  }
  const lines = raw
    .split('\n')
    .map((l) => l.replace(/\r$/, '').trimEnd())
    .filter((l) => l.trim() && !l.trim().startsWith('==>'))
  const tail = lines.slice(-8).join('\n').trim()
  return tail || `engine exited with code ${exitCode} and produced no output`
}
