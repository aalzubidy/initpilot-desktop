// historyStore — records past *real* deploys for the Deployments History page.
// Split storage keeps listing/searching fast even with large script output:
//   - deploy-history.json : a small INDEX, one lightweight `meta` row per run.
//   - deploy-logs/<id>.json: the heavy stdout/stderr for ONE run, read lazily
//     only when that row is opened. A 5 MB log never slows down the list.
// The index is capped at MAX_RUNS; evicted runs have their log files unlinked.
// Same atomic write-then-rename + 0o600 convention as ConfigStore.
import { join } from 'node:path'
import { readFile, writeFile, mkdir, rename, unlink, readdir } from 'node:fs/promises'

const INDEX_FILE = 'deploy-history.json'
const LOGS_DIR = 'deploy-logs'
const MAX_RUNS = 200
const ERROR_MAX = 300

export class HistoryStore {
  constructor(dataDir) {
    this.dataDir = dataDir
    this.path = join(dataDir, INDEX_FILE)
    this.logsDir = join(dataDir, LOGS_DIR)
    this._data = null
  }

  async load() {
    try {
      this._data = JSON.parse(await readFile(this.path, 'utf8'))
    } catch {
      this._data = { runs: [] }
    }
    if (!Array.isArray(this._data.runs)) this._data.runs = []
    return this._data
  }

  _ensure() {
    if (!this._data) throw new Error('historyStore not loaded')
  }

  /** Lightweight index rows, newest-first (add() unshifts, so order is preserved). */
  list() {
    this._ensure()
    return this._data.runs
  }

  /** Full record for one run: index meta merged with the lazily-read log file. */
  async get(id) {
    this._ensure()
    const meta = this._data.runs.find((r) => r.id === id)
    let full = null
    try {
      full = JSON.parse(await readFile(this._logPath(id), 'utf8'))
    } catch {
      full = null
    }
    if (!meta && !full) return null
    return { ...(full || {}), ...(meta || {}) }
  }

  /**
   * Record a run: write the heavy log file, unshift the small meta into the
   * index, then evict overflow (oldest) runs and remove their log files.
   * @param {object} a
   * @param {object} a.meta  { id, app, server, status, exitCode, error, startedAt, finishedAt, durationMs }
   * @param {object} a.full  { id, app, server, mode, stdout, stderr, result, params }
   */
  async add({ meta, full }) {
    this._ensure()
    await mkdir(this.logsDir, { recursive: true })
    await this._writeJson(this._logPath(meta.id), full)

    const trimmed = { ...meta, error: meta.error ? String(meta.error).slice(0, ERROR_MAX) : undefined }
    this._data.runs.unshift(trimmed)

    const evicted = this._data.runs.splice(MAX_RUNS)
    for (const r of evicted) {
      try {
        await unlink(this._logPath(r.id))
      } catch {
        /* already gone */
      }
    }
    await this._writeJson(this.path, this._data)
  }

  /** Drop all history: empty the index and remove every per-run log file. */
  async clear() {
    this._ensure()
    this._data.runs = []
    await this._writeJson(this.path, this._data)
    let names = []
    try {
      names = await readdir(this.logsDir)
    } catch {
      names = []
    }
    for (const n of names) {
      try {
        await unlink(join(this.logsDir, n))
      } catch {
        /* ignore */
      }
    }
  }

  _logPath(id) {
    return join(this.logsDir, `${id}.json`)
  }

  async _writeJson(path, data) {
    await mkdir(this.dataDir, { recursive: true })
    const tmp = `${path}.tmp`
    await writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 })
    await rename(tmp, path)
  }
}
