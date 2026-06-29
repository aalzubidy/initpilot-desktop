// IPC handlers — the validated boundary between renderer and main. Secrets cross
// INTO main (set password/token) but never come back out: reads return only
// metadata (hasPassword/hasToken) + op results.
import { ipcMain, webContents } from 'electron'
import {
  initServices,
  getServices,
  ensureConfigLoaded,
  runManagedOp,
  cancelOp,
  mutationQueue,
  vaultStatus,
  setRememberDevice,
  unlockFromDevice,
  changeMasterPassword
} from '../services.mjs'
import { getBackend } from '../backends/index.mjs'
import { getEngineVersion } from '../engine/enginePaths.mjs'
import { OP_SPEC } from '../engine/opSpec.mjs'
import { pingUrl } from '../net/httpPing.mjs'
import { pingHost } from '../net/tcpPing.mjs'

const KEY_RE = /^[A-Za-z0-9._-]+$/

function assertKey(kind, val) {
  if (!KEY_RE.test(String(val || ''))) throw new Error(`invalid ${kind}: ${val}`)
}

function broadcast(channel, payload) {
  for (const wc of webContents.getAllWebContents()) {
    if (!wc.isDestroyed()) wc.send(channel, payload)
  }
}

export async function registerIpcHandlers() {
  initServices()
  await ensureConfigLoaded()

  mutationQueue.on('state', (s) => broadcast('queue:state', s))

  // ---- system ----
  ipcMain.handle('system:preflight', () => getBackend().preflight())
  ipcMain.handle('system:engineVersion', () => getEngineVersion())
  ipcMain.handle('system:backendInfo', () => ({ id: getBackend().id, platform: process.platform }))
  ipcMain.handle('system:queueState', () => mutationQueue.state())
  // Read-only liveness probe for a deployment URL (never touches the queue).
  ipcMain.handle('system:pingUrl', (_e, { url, timeoutMs }) => pingUrl(url, { timeoutMs }))
  // Read-only TCP reachability probe for a server's SSH port (no auth, no prompt).
  ipcMain.handle('system:pingHost', (_e, { host, port, timeoutMs }) =>
    pingHost(host, port, { timeoutMs })
  )

  // ---- vault ----
  ipcMain.handle('vault:status', () => vaultStatus())
  ipcMain.handle('vault:init', (_e, { masterPassword }) => getServices().vault.init(masterPassword))
  ipcMain.handle('vault:unlock', async (_e, { masterPassword }) => {
    await getServices().vault.unlock(masterPassword)
    return { unlocked: true }
  })
  ipcMain.handle('vault:unlockFromDevice', () => unlockFromDevice())
  ipcMain.handle('vault:setRememberDevice', (_e, { enabled }) => setRememberDevice(enabled))
  ipcMain.handle('vault:lock', () => {
    getServices().vault.lock()
    broadcast('vault:locked', {})
    return { unlocked: false }
  })
  ipcMain.handle('vault:changeMasterPassword', (_e, { oldPassword, newPassword }) =>
    changeMasterPassword(oldPassword, newPassword)
  )

  // ---- servers (non-secret record + password routed to vault) ----
  ipcMain.handle('servers:list', () => {
    const { configStore, vault } = getServices()
    return configStore.listServers().map((s) => ({
      ...s,
      hasPassword: vault.isUnlocked() ? vault.get(`servers.${s.alias}.password`) != null : undefined
    }))
  })
  ipcMain.handle('servers:get', (_e, { alias }) => {
    assertKey('alias', alias)
    return getServices().configStore.getServer(alias)
  })
  ipcMain.handle('servers:upsert', async (_e, { alias, record, password }) => {
    assertKey('alias', alias)
    const { configStore, vault } = getServices()
    await configStore.upsertServer(alias, record)
    if (password !== undefined) {
      if (!vault.isUnlocked()) throw new Error('vault is locked')
      await vault.set(`servers.${alias}.password`, password || undefined)
    }
    return { ok: true }
  })
  ipcMain.handle('servers:remove', async (_e, { alias }) => {
    assertKey('alias', alias)
    const { configStore, vault } = getServices()
    await configStore.removeServer(alias)
    if (vault.isUnlocked()) await vault.set(`servers.${alias}`, undefined)
    return { ok: true }
  })

  // ---- deployments (non-secret record + github_token routed to vault) ----
  ipcMain.handle('deployments:list', () => {
    const { configStore, vault } = getServices()
    return configStore.listApps().map((a) => ({
      ...a,
      hasToken: vault.isUnlocked() ? vault.get(`apps.${a.name}.github_token`) != null : undefined
    }))
  })
  ipcMain.handle('deployments:get', (_e, { name }) => {
    assertKey('name', name)
    return getServices().configStore.getApp(name)
  })
  ipcMain.handle('deployments:upsert', async (_e, { name, record, githubToken }) => {
    assertKey('name', name)
    const { configStore, vault } = getServices()
    await configStore.upsertApp(name, record)
    if (githubToken !== undefined) {
      if (!vault.isUnlocked()) throw new Error('vault is locked')
      await vault.set(`apps.${name}.github_token`, githubToken || undefined)
    }
    return { ok: true }
  })
  ipcMain.handle('deployments:remove', async (_e, { name }) => {
    assertKey('name', name)
    const { configStore, vault } = getServices()
    await configStore.removeApp(name)
    if (vault.isUnlocked()) await vault.set(`apps.${name}`, undefined)
    return { ok: true }
  })

  // ---- deploy history (read-only index + per-run captured output) ----
  ipcMain.handle('history:list', () => getServices().historyStore.list())
  ipcMain.handle('history:get', (_e, { id }) => {
    assertKey('id', id)
    return getServices().historyStore.get(id)
  })
  ipcMain.handle('history:clear', () => getServices().historyStore.clear())

  // ---- ops ----
  ipcMain.handle('ops:run', async (evt, req) => {
    if (!OP_SPEC[req.op]) throw new Error(`unknown op: ${req.op}`)
    if (req.params?.app != null) assertKey('app', req.params.app)
    if (req.params?.server != null) assertKey('server', req.params.server)
    return runManagedOp({
      op: req.op,
      params: req.params || {},
      opId: req.opId,
      onProgress: (ev) => {
        if (!evt.sender.isDestroyed()) evt.sender.send('engine:progress', ev)
      }
    })
  })
  ipcMain.handle('ops:cancel', (_e, { opId }) => ({ cancelled: cancelOp(opId) }))
}
