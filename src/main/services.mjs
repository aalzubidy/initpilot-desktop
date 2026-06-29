// services — wires the main-process singletons (vault, config store, backend,
// mutation queue) to Electron's userData dir, and runs managed engine ops:
// materialize secrets -> spawn -> stream -> shred, serializing mutations.
// Default import (not named): lets this module load under plain Node for headless
// tests. `electron` is only dereferenced when dataDir isn't injected (Electron runtime).
import electron from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { Vault } from './vault/vault.mjs'
import * as remember from './vault/rememberDevice.mjs'
import { ConfigStore } from './store/configStore.mjs'
import { HistoryStore } from './store/historyStore.mjs'
import { materialize } from './workspace/materialize.mjs'
import { mutationQueue } from './queue/mutationQueue.mjs'
import { getBackend } from './backends/index.mjs'
import { runOp } from './engine/runner.mjs'
import { OP_SPEC, isMutating } from './engine/opSpec.mjs'

let services = null
const liveOps = new Map() // opId -> { kill }

export function initServices({ dataDir } = {}) {
  if (services) return services
  // dataDir is injectable for headless tests; in Electron it defaults to userData.
  const resolvedDir = dataDir || electron.app.getPath('userData')
  const vault = new Vault(resolvedDir)
  const configStore = new ConfigStore(resolvedDir)
  const historyStore = new HistoryStore(resolvedDir)
  const backend = getBackend()
  const metaPath = join(resolvedDir, 'vault.meta.json')
  services = { dataDir: resolvedDir, vault, configStore, historyStore, backend, metaPath }
  return services
}

export function getServices() {
  if (!services) throw new Error('services not initialized')
  return services
}

export async function ensureConfigLoaded() {
  const { configStore, historyStore } = getServices()
  await configStore.load()
  await historyStore.load()
}

// ---- vault status + rememberDevice ----

/** Full vault status including device-remember availability/state. */
export async function vaultStatus() {
  const { vault, metaPath } = getServices()
  const base = await vault.status()
  const avail = remember.availability()
  return {
    ...base,
    rememberAvailable: avail.available,
    rememberStrong: avail.strong,
    rememberBackend: avail.backend,
    rememberEnabled: await remember.isEnabled(metaPath)
  }
}

/** Enable/disable "remember on this device". Enabling requires an unlocked vault. */
export async function setRememberDevice(enabled) {
  const { vault, metaPath } = getServices()
  if (enabled) {
    if (!vault.isUnlocked()) throw new Error('unlock the vault before enabling device unlock')
    await remember.enable(metaPath, vault.currentKey())
  } else {
    await remember.disable(metaPath)
  }
  return { rememberEnabled: enabled }
}

/** Attempt to unlock using the device-stored wrapped key. Returns { unlocked }. */
export async function unlockFromDevice() {
  const { vault, metaPath } = getServices()
  if (vault.isUnlocked()) return { unlocked: true }
  if (!(await vault.exists())) return { unlocked: false }
  const key = await remember.unwrapKey(metaPath)
  if (!key) return { unlocked: false }
  try {
    await vault.unlockWithKey(key)
    return { unlocked: true }
  } catch {
    // stale wrapped key (e.g. password changed elsewhere) — drop it
    await remember.disable(metaPath)
    return { unlocked: false }
  }
}

/** Change the master password, re-wrapping the device key if remember is on. */
export async function changeMasterPassword(oldPassword, newPassword) {
  const { vault, metaPath } = getServices()
  await vault.changeMasterPassword(oldPassword, newPassword)
  if (await remember.isEnabled(metaPath)) {
    await remember.enable(metaPath, vault.currentKey()) // re-wrap with the new derived key
  }
}

/**
 * Run an engine op end-to-end with secret materialization, streaming, and
 * (for mutating ops) queue serialization.
 * @param {object} a
 * @param {string} a.op
 * @param {object} a.params
 * @param {(ev: object) => void} a.onProgress  receives { opId, op, line }
 * @param {string} [a.opId]
 * @returns {Promise<object>} the runner's structured result (+ opId)
 */
export async function runManagedOp({ op, params = {}, onProgress, opId = randomUUID() }) {
  const { vault, configStore, backend } = getServices()
  if (!OP_SPEC[op]) return { opId, op, status: 'failed', error: `unknown op: ${op}` }
  if (!vault.isUnlocked()) {
    return { opId, op, status: 'failed', error: 'vault is locked' }
  }

  const exec = async () => {
    const startedAt = Date.now()
    let materialized
    try {
      materialized = await materialize({
        configStore,
        vault,
        backend,
        rewriteServer: backend.rewriteServer ? backend.rewriteServer.bind(backend) : undefined
      })
    } catch (err) {
      return { opId, op, status: 'failed', error: `materialize failed: ${err.message}` }
    }
    try {
      const handle = runOp({
        op,
        params,
        cwd: materialized.cwd,
        onProgress: (ev) => onProgress?.({ opId, op, line: ev.line })
      })
      liveOps.set(opId, handle)
      const res = await handle.result
      const out = { ...res, opId }
      await recordDeployHistory({ op, params, opId, res: out, startedAt })
      return out
    } finally {
      liveOps.delete(opId)
      await materialized.cleanup()
    }
  }

  if (isMutating(op, params)) {
    const label = `${op} ${params.app || params.server || ''}`.trim()
    return mutationQueue.runExclusive(label, exec)
  }
  return exec()
}

/**
 * Persist a finished *real* deploy (op 'deploy', mode 'apply') to the history
 * store — successes and failures both. Best-effort: a logging failure must never
 * break the deploy itself.
 */
async function recordDeployHistory({ op, params, opId, res, startedAt }) {
  if (op !== 'deploy' || params.mode !== 'apply') return
  try {
    const finishedAt = Date.now()
    const meta = {
      id: opId,
      app: params.app,
      server: params.server,
      status: res.status,
      exitCode: res.exitCode,
      error: res.error || res.parseError,
      startedAt,
      finishedAt,
      durationMs: finishedAt - startedAt
    }
    const full = {
      id: opId,
      app: params.app,
      server: params.server,
      mode: params.mode,
      stdout: res.stdout || '',
      stderr: res.stderr || '',
      result: res.result ?? res.data,
      params
    }
    await getServices().historyStore.add({ meta, full })
  } catch (err) {
    console.error('failed to record deploy history:', err)
  }
}

export function cancelOp(opId) {
  const handle = liveOps.get(opId)
  if (handle) {
    handle.kill('SIGTERM')
    return true
  }
  return false
}

export { mutationQueue }
