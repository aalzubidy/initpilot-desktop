// M3 smoke — exercises the main-process SERVICE layer that the IPC handlers call
// (initServices + runManagedOp), headlessly, with an injected dataDir. Proves the
// integration the renderer depends on: vault-gated ops, secret materialization
// through services, streamed progress with opId, and the locked-vault guard.
//
// Run: npm run smoke:m3
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  initServices,
  getServices,
  runManagedOp,
  vaultStatus,
  setRememberDevice,
  unlockFromDevice
} from '../src/main/services.mjs'

let failures = 0
const ok = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!cond) failures++
}

async function main() {
  const dataDir = await mkdtemp(join(tmpdir(), 'initpilot-m3-'))
  const { vault, configStore } = initServices({ dataDir })

  // locked vault rejects ops
  const lockedRes = await runManagedOp({ op: 'dns', params: { app: 'x', server: 'y' } })
  ok(lockedRes.status === 'failed' && /locked/.test(lockedRes.error || ''), 'op rejected while vault locked')

  // set up vault + config
  await vault.init('pw')
  await configStore.load()
  await configStore.upsertServer('vps1', {
    host: '203.0.113.10', port: 22, user: 'deployer', auth: 'password', password: 'will-be-stripped'
  })
  await vault.set('servers.vps1.password', 'sshpw')
  await configStore.upsertApp('site', {
    type: 'static', repo: 'owner/site', branch: 'main', domain: 'site.example.com', log_dir: '/var/log/site'
  })

  // runManagedOp drives materialize -> runner -> parser, streaming progress
  const lines = []
  const res = await runManagedOp({
    op: 'dns',
    params: { app: 'site', server: 'vps1' },
    onProgress: (ev) => lines.push(ev)
  })
  ok(res.status === 'success', `runManagedOp dns success (got ${res.status})`)
  ok(res.data?.dns_required === true, 'dns_required=true via services path')
  ok(!!res.opId, 'result carries an opId')
  ok(lines.length > 0 && lines.every((l) => l.opId === res.opId), 'progress events tagged with the op opId')

  // unknown op handled
  const bad = await runManagedOp({ op: 'nope', params: {} })
  ok(bad.status === 'failed', 'unknown op returns failed (no throw)')

  // rememberDevice degrades gracefully when safeStorage is absent (headless Node)
  const status = await vaultStatus()
  ok(status.rememberAvailable === false, 'rememberAvailable=false under headless Node (no safeStorage)')
  ok(status.rememberEnabled === false, 'rememberEnabled=false by default')
  let rememberThrew = false
  try {
    await setRememberDevice(true)
  } catch {
    rememberThrew = true
  }
  ok(rememberThrew, 'enabling remember without secure storage fails clearly (no silent weak persist)')
  const ud = await unlockFromDevice()
  ok(ud.unlocked === true, 'unlockFromDevice is a no-op when already unlocked')

  console.log(failures === 0 ? '\n\x1b[32mM3 SMOKE: ALL PASS\x1b[0m' : `\n\x1b[31mM3 SMOKE: ${failures} FAILURE(S)\x1b[0m`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error('m3 smoke crashed:', e)
  process.exit(2)
})
