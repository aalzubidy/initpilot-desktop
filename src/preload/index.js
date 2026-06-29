// Preload — the ONLY surface the renderer can touch. contextIsolation is on.
// Secret values never come back across this bridge: the renderer sends intent
// (set password/token) and reads back only metadata + op results.
const { contextBridge, ipcRenderer } = require('electron')

const sub = (channel) => (cb) => {
  const handler = (_e, data) => cb(data)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api = {
  system: {
    preflight: () => ipcRenderer.invoke('system:preflight'),
    engineVersion: () => ipcRenderer.invoke('system:engineVersion'),
    backendInfo: () => ipcRenderer.invoke('system:backendInfo'),
    queueState: () => ipcRenderer.invoke('system:queueState'),
    pingUrl: (url, timeoutMs) => ipcRenderer.invoke('system:pingUrl', { url, timeoutMs }),
    pingHost: (host, port, timeoutMs) =>
      ipcRenderer.invoke('system:pingHost', { host, port, timeoutMs })
  },
  vault: {
    status: () => ipcRenderer.invoke('vault:status'),
    init: (masterPassword) => ipcRenderer.invoke('vault:init', { masterPassword }),
    unlock: (masterPassword) => ipcRenderer.invoke('vault:unlock', { masterPassword }),
    unlockFromDevice: () => ipcRenderer.invoke('vault:unlockFromDevice'),
    setRememberDevice: (enabled) => ipcRenderer.invoke('vault:setRememberDevice', { enabled }),
    lock: () => ipcRenderer.invoke('vault:lock'),
    changeMasterPassword: (oldPassword, newPassword) =>
      ipcRenderer.invoke('vault:changeMasterPassword', { oldPassword, newPassword })
  },
  servers: {
    list: () => ipcRenderer.invoke('servers:list'),
    get: (alias) => ipcRenderer.invoke('servers:get', { alias }),
    upsert: (alias, record, password) =>
      ipcRenderer.invoke('servers:upsert', { alias, record, password }),
    remove: (alias) => ipcRenderer.invoke('servers:remove', { alias })
  },
  deployments: {
    list: () => ipcRenderer.invoke('deployments:list'),
    get: (name) => ipcRenderer.invoke('deployments:get', { name }),
    upsert: (name, record, githubToken) =>
      ipcRenderer.invoke('deployments:upsert', { name, record, githubToken }),
    remove: (name) => ipcRenderer.invoke('deployments:remove', { name })
  },
  history: {
    list: () => ipcRenderer.invoke('history:list'),
    get: (id) => ipcRenderer.invoke('history:get', { id }),
    clear: () => ipcRenderer.invoke('history:clear')
  },
  ops: {
    run: (req) => ipcRenderer.invoke('ops:run', req),
    cancel: (opId) => ipcRenderer.invoke('ops:cancel', { opId })
  },
  events: {
    onProgress: sub('engine:progress'),
    onQueueState: sub('queue:state'),
    onVaultLocked: sub('vault:locked')
  }
}

contextBridge.exposeInMainWorld('initpilot', api)
