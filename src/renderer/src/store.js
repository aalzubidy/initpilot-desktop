import { create } from 'zustand'
import { ip } from './api.js'

// Central app state: vault status, the non-secret config (servers/apps), the
// mutation-queue state, and engine/backend info. Screens read slices and call
// the refresh actions after mutations.
export const useStore = create((set, get) => ({
  vault: { exists: false, unlocked: false },
  servers: [],
  apps: [],
  queue: { busy: false, current: null, queued: [] },
  engine: '',
  backend: null,
  ready: false,
  toasts: [],
  _toastSeq: 0,

  // --- transient toast notifications ---
  pushToast(toast) {
    const id = get()._toastSeq + 1
    set({
      _toastSeq: id,
      toasts: [...get().toasts, { id, severity: 'info', ...toast }]
    })
    return id
  },
  dismissToast(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) })
  },

  async bootstrap() {
    const [engine, backend] = await Promise.all([
      ip().system.engineVersion(),
      ip().system.backendInfo()
    ])
    set({ engine, backend })
    await get().refreshVault()
    // try device auto-unlock before showing the gate
    if (!get().vault.unlocked && get().vault.rememberEnabled) {
      try {
        await ip().vault.unlockFromDevice()
        await get().refreshVault()
      } catch {
        /* fall through to the gate */
      }
    }
    if (get().vault.unlocked) await get().refreshConfig()
    set({ ready: true })
  },

  async refreshVault() {
    set({ vault: await ip().vault.status() })
  },
  async refreshConfig() {
    const [servers, apps] = await Promise.all([ip().servers.list(), ip().deployments.list()])
    set({ servers, apps })
  },
  setQueue(queue) {
    set({ queue })
  },

  async unlock(pw, remember = false) {
    await ip().vault.unlock(pw)
    if (remember) await ip().vault.setRememberDevice(true)
    await get().refreshVault()
    await get().refreshConfig()
  },
  async initVault(pw, remember = false) {
    await ip().vault.init(pw)
    if (remember) await ip().vault.setRememberDevice(true)
    await get().refreshVault()
    await get().refreshConfig()
  },
  async lock() {
    await ip().vault.lock()
    set({ servers: [], apps: [] })
    await get().refreshVault()
  }
}))
