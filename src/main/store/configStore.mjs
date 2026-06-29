// configStore — the NON-secret index (userData/config.json). Holds everything the
// UI needs to render lists/forms and everything materialize() needs to build the
// engine's servers.json/deployments.json EXCEPT secrets (SSH password, GitHub PAT),
// which live in the Vault. SSH key_path is a path, not a secret, so it stays here.
import { join } from 'node:path'
import { readFile, writeFile, mkdir, rename, access } from 'node:fs/promises'

const CONFIG_FILE = 'config.json'
const SECRET_SERVER_FIELDS = ['password']
const SECRET_APP_FIELDS = ['github_token']

export class ConfigStore {
  constructor(dataDir) {
    this.dataDir = dataDir
    this.path = join(dataDir, CONFIG_FILE)
    this._data = null
  }

  async load() {
    try {
      this._data = JSON.parse(await readFile(this.path, 'utf8'))
    } catch {
      this._data = { servers: {}, apps: {} }
    }
    if (!this._data.servers) this._data.servers = {}
    if (!this._data.apps) this._data.apps = {}
    return this._data
  }

  _ensure() {
    if (!this._data) throw new Error('configStore not loaded')
  }

  listServers() {
    this._ensure()
    return Object.entries(this._data.servers).map(([alias, r]) => ({ alias, ...r }))
  }

  getServer(alias) {
    this._ensure()
    return this._data.servers[alias] ? { alias, ...this._data.servers[alias] } : null
  }

  /** Upsert a server record. Secret fields are stripped (callers route those to the Vault). */
  async upsertServer(alias, record) {
    this._ensure()
    this._data.servers[alias] = strip(record, SECRET_SERVER_FIELDS)
    await this._persist()
  }

  async removeServer(alias) {
    this._ensure()
    delete this._data.servers[alias]
    await this._persist()
  }

  listApps() {
    this._ensure()
    return Object.entries(this._data.apps).map(([name, r]) => ({ name, ...r }))
  }

  getApp(name) {
    this._ensure()
    return this._data.apps[name] ? { name, ...this._data.apps[name] } : null
  }

  async upsertApp(name, record) {
    this._ensure()
    this._data.apps[name] = strip(record, SECRET_APP_FIELDS)
    await this._persist()
  }

  async removeApp(name) {
    this._ensure()
    delete this._data.apps[name]
    await this._persist()
  }

  /** Raw maps (used by materialize). */
  servers() {
    this._ensure()
    return this._data.servers
  }
  apps() {
    this._ensure()
    return this._data.apps
  }

  async _persist() {
    await mkdir(this.dataDir, { recursive: true })
    const tmp = `${this.path}.tmp`
    await writeFile(tmp, JSON.stringify(this._data, null, 2), { mode: 0o600 })
    await rename(tmp, this.path)
  }
}

function strip(record, secretFields) {
  const copy = { ...record }
  for (const f of secretFields) delete copy[f]
  // never persist an 'alias'/'name' key inside the record body
  delete copy.alias
  delete copy.name_key
  return copy
}

export async function pathExists(p) {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}
