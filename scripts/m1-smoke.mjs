// M1 smoke test — vault + configStore + materialize + mutationQueue, headless.
// Proves: secrets encrypt/round-trip, wrong password fails cleanly, the non-secret
// store never persists secrets, materialize builds 0600 configs that the engine
// actually consumes (dns), cleanup shreds them, and the queue serializes mutations.
//
// Run: npm run smoke:m1
import { mkdtemp, readFile, stat, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Vault } from '../src/main/vault/vault.mjs'
import { ConfigStore } from '../src/main/store/configStore.mjs'
import { materialize } from '../src/main/workspace/materialize.mjs'
import { MutationQueue } from '../src/main/queue/mutationQueue.mjs'
import { getBackend } from '../src/main/backends/index.mjs'
import { runOp } from '../src/main/engine/runner.mjs'

let failures = 0
const ok = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!cond) failures++
}
const exists = async (p) => {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}

async function main() {
  const dataDir = await mkdtemp(join(tmpdir(), 'initpilot-m1-'))
  const backend = getBackend()

  // ---- Vault ----
  const vault = new Vault(dataDir)
  ok(!(await vault.exists()), 'fresh vault does not exist yet')
  await vault.init('correct horse battery staple')
  ok(await vault.exists(), 'vault file created on init')
  ok(vault.isUnlocked(), 'vault unlocked after init')

  await vault.set('servers.test-vps.password', 's3cr3t-pw')
  await vault.set('apps.demo-site.github_token', 'ghp_smoketoken')

  // raw blob must NOT contain plaintext secrets
  const rawBlob = await readFile(join(dataDir, 'vault.enc'), 'utf8')
  ok(!rawBlob.includes('s3cr3t-pw'), 'vault.enc does not leak the SSH password in plaintext')
  ok(!rawBlob.includes('ghp_smoketoken'), 'vault.enc does not leak the GitHub token in plaintext')

  vault.lock()
  ok(!vault.isUnlocked(), 'vault locks (secrets cleared from memory)')

  let wrongFailed = false
  try {
    await vault.unlock('wrong password')
  } catch (e) {
    wrongFailed = /invalid master password/.test(e.message)
  }
  ok(wrongFailed, 'wrong master password is rejected via GCM tag')

  await vault.unlock('correct horse battery staple')
  ok(vault.get('servers.test-vps.password') === 's3cr3t-pw', 'secret round-trips after unlock')

  // ---- ConfigStore (non-secret) ----
  const cfg = new ConfigStore(dataDir)
  await cfg.load()
  await cfg.upsertServer('test-vps', {
    name: 'M1 VPS',
    host: '203.0.113.10',
    port: 22,
    user: 'deployer',
    auth: 'password',
    password: 's3cr3t-pw' // must be stripped on persist
  })
  await cfg.upsertApp('demo-site', {
    type: 'static',
    repo: 'owner/demo',
    branch: 'main',
    domain: 'demo.example.com',
    log_dir: '/var/log/demo-site',
    github_token: 'ghp_smoketoken' // must be stripped
  })
  await cfg.upsertApp('ip-site', {
    type: 'static',
    repo: 'owner/demo',
    branch: 'main',
    domain: '203.0.113.10:8081',
    log_dir: '/var/log/ip-site'
  })

  const rawCfg = await readFile(join(dataDir, 'config.json'), 'utf8')
  ok(!rawCfg.includes('s3cr3t-pw'), 'config.json does not persist the SSH password')
  ok(!rawCfg.includes('ghp_smoketoken'), 'config.json does not persist the GitHub token')

  // ---- materialize + run ----
  const { cwd, cleanup } = await materialize({ configStore: cfg, vault, backend })
  const serversPath = join(cwd, 'servers.json')
  const deploysPath = join(cwd, 'deployments.json')
  ok(await exists(serversPath), 'materialized servers.json exists in sandbox')

  const mode = (await stat(serversPath)).mode & 0o777
  ok(mode === 0o600, `servers.json mode is 600 (got ${mode.toString(8)})`)

  const matServers = JSON.parse(await readFile(serversPath, 'utf8'))
  ok(matServers['test-vps'].password === 's3cr3t-pw', 'secret injected back into materialized servers.json')
  const matDeploys = JSON.parse(await readFile(deploysPath, 'utf8'))
  ok(matDeploys['demo-site'].github_token === 'ghp_smoketoken', 'token injected into materialized deployments.json')

  // engine actually consumes the materialized configs
  const dnsRes = await runOp({ op: 'dns', params: { app: 'demo-site', server: 'test-vps' }, cwd }).result
  ok(dnsRes.status === 'success', `dns over materialized sandbox succeeds (got ${dnsRes.status})`)
  ok(dnsRes.data?.dns_required === true, 'dns_required=true through the materialized path')

  await cleanup()
  ok(!(await exists(serversPath)), 'cleanup() shreds + removes servers.json')
  ok(!(await exists(deploysPath)), 'cleanup() shreds + removes deployments.json')
  ok(!(await exists(cwd)), 'cleanup() removes the sandbox dir')

  // ---- mutationQueue ordering ----
  const q = new MutationQueue()
  const order = []
  const mk = (label, ms) => async () => {
    order.push(`start:${label}`)
    await new Promise((r) => setTimeout(r, ms))
    order.push(`end:${label}`)
  }
  await Promise.all([q.runExclusive('A', mk('A', 30)), q.runExclusive('B', mk('B', 5))])
  ok(
    order.join(',') === 'start:A,end:A,start:B,end:B',
    `queue serializes mutations (A fully before B): ${order.join(',')}`
  )

  console.log(failures === 0 ? '\n\x1b[32mM1 SMOKE: ALL PASS\x1b[0m' : `\n\x1b[31mM1 SMOKE: ${failures} FAILURE(S)\x1b[0m`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error('m1 smoke crashed:', e)
  process.exit(2)
})
