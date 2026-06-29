// M0 smoke test — proves the wrap pipeline (runner -> backend -> bash engine -> parser)
// WITHOUT Electron and WITHOUT a network/VPS, by driving the offline `dns` op.
// Also exercises the LocalBashBackend preflight and an error path.
//
// Run: npm run smoke   (from desktop/)
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { runOp } from '../src/main/engine/runner.mjs'
import { getBackend } from '../src/main/backends/index.mjs'
import { getEngineVersion, getEngineDir } from '../src/main/engine/enginePaths.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const SANDBOX = resolve(HERE, '..', 'fixtures')

let failures = 0
const ok = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!cond) failures++
}

function progress(prefix) {
  return ({ line }) => process.stdout.write(`  \x1b[2m[${prefix}] ${line}\x1b[0m\n`)
}

async function main() {
  console.log(`engine dir : ${getEngineDir()}`)
  console.log(`engine ver : ${getEngineVersion()}\n`)

  // 0. preflight
  const pre = await getBackend().preflight()
  console.log('preflight  :', JSON.stringify(pre))
  ok(pre.ok, 'backend preflight reports ok (all required deps + bash>=4 present)')
  console.log()

  // 1. dns for a real-domain app -> JSON with a DNS record, dns_required:true
  console.log('• dns demo-site test-vps')
  const a = await runOp({
    op: 'dns',
    params: { app: 'demo-site', server: 'test-vps' },
    cwd: SANDBOX,
    onProgress: progress('dns')
  }).result
  ok(a.status === 'success', `status=success (got ${a.status})`)
  ok(a.data && typeof a.data === 'object', 'stdout parsed as JSON object')
  ok(a.data?.dns_required === true, `dns_required=true for a real domain (got ${a.data?.dns_required})`)
  ok(!!a.data?.record, 'record present for a real domain')
  console.log('  record   :', JSON.stringify(a.data?.record))
  console.log()

  // 2. dns for a bare IP:port app -> dns_required:false (deterministic, offline)
  console.log('• dns ip-site test-vps')
  const b = await runOp({
    op: 'dns',
    params: { app: 'ip-site', server: 'test-vps' },
    cwd: SANDBOX,
    onProgress: progress('dns')
  }).result
  ok(b.status === 'success', `status=success (got ${b.status})`)
  ok(b.data?.dns_required === false, `dns_required=false for IP:port (got ${b.data?.dns_required})`)
  console.log()

  // 3. error path — unknown app should fail cleanly, non-zero exit, no crash
  console.log('• dns nonexistent-app test-vps  (expected failure)')
  const c = await runOp({
    op: 'dns',
    params: { app: 'nonexistent-app', server: 'test-vps' },
    cwd: SANDBOX,
    onProgress: progress('dns')
  }).result
  ok(c.status === 'failed', `status=failed for unknown app (got ${c.status})`)
  ok(c.exitCode !== 0, `non-zero exit code (got ${c.exitCode})`)
  console.log()

  console.log(failures === 0 ? '\n\x1b[32mM0 SMOKE: ALL PASS\x1b[0m' : `\n\x1b[31mM0 SMOKE: ${failures} FAILURE(S)\x1b[0m`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error('smoke harness crashed:', e)
  process.exit(2)
})
