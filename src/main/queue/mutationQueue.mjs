// mutationQueue — a single in-process FIFO mutex that serializes mutating engine
// ops, mirroring the engine's flock so the app never races (and never hits the
// engine's "another operation is already running" failure under normal use).
// Read-only ops bypass this entirely.
//
// Emits 'state' changes ({ busy, current, queued }) so the UI can disable apply
// buttons while a mutation runs.
import { EventEmitter } from 'node:events'

export class MutationQueue extends EventEmitter {
  constructor() {
    super()
    this._busy = false
    this._current = null
    this._waiters = [] // { label, resolve }
  }

  state() {
    return {
      busy: this._busy,
      current: this._current,
      queued: this._waiters.map((w) => w.label)
    }
  }

  /**
   * Acquire the lock. Resolves with a release() fn. Await this before spawning a
   * mutating op; call release() in a finally.
   * @param {string} label  shown in queue state (e.g. "deploy myapp")
   */
  acquire(label = 'op') {
    return new Promise((resolve) => {
      const grant = () => {
        this._busy = true
        this._current = label
        this._emit()
        resolve(() => this._release())
      }
      if (!this._busy) grant()
      else {
        this._waiters.push({ label, grant })
        this._emit()
      }
    })
  }

  /**
   * Convenience: run an async fn while holding the lock.
   * @template T
   * @param {string} label
   * @param {() => Promise<T>} fn
   * @returns {Promise<T>}
   */
  async runExclusive(label, fn) {
    const release = await this.acquire(label)
    try {
      return await fn()
    } finally {
      release()
    }
  }

  _release() {
    const next = this._waiters.shift()
    if (next) {
      this._current = next.label
      this._emit()
      next.grant()
    } else {
      this._busy = false
      this._current = null
      this._emit()
    }
  }

  _emit() {
    this.emit('state', this.state())
  }
}

// A process-wide singleton (one VPS state, one queue).
export const mutationQueue = new MutationQueue()
