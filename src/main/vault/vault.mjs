// Vault — the encrypted secret store. Holds ONLY secrets (SSH passwords, GitHub
// PATs). The master password is never persisted; only salt + iv + ciphertext +
// authTag land on disk. A wrong password fails the GCM tag on unlock. The derived
// key + decrypted secrets live in memory only while unlocked.
//
// Headless-testable: pass an explicit dataDir. In Electron, main passes
// app.getPath('userData').
import { join } from 'node:path'
import { readFile, writeFile, mkdir, rename, access } from 'node:fs/promises'
import { DEFAULT_KDF, deriveKey, newSalt, encryptString, decryptString, wipe } from './crypto.mjs'

const VAULT_FILE = 'vault.enc'
const META_FILE = 'vault.meta.json'
const EMPTY_SECRETS = { servers: {}, apps: {} }

export class Vault {
  /** @param {string} dataDir */
  constructor(dataDir) {
    this.dataDir = dataDir
    this.vaultPath = join(dataDir, VAULT_FILE)
    this.metaPath = join(dataDir, META_FILE)
    /** @type {Buffer|null} */
    this._key = null
    /** @type {object|null} */
    this._secrets = null
    /** @type {object|null} */
    this._kdf = null
  }

  async exists() {
    return fileExists(this.vaultPath)
  }

  isUnlocked() {
    return this._secrets !== null
  }

  async status() {
    return {
      exists: await this.exists(),
      unlocked: this.isUnlocked()
    }
  }

  /** Create a brand-new empty vault. Throws if one already exists. */
  async init(masterPassword) {
    if (await this.exists()) throw new Error('vault already initialized')
    requirePassword(masterPassword)
    await mkdir(this.dataDir, { recursive: true })
    const salt = newSalt()
    this._kdf = { ...DEFAULT_KDF, salt: salt.toString('hex') }
    this._key = await deriveKey(masterPassword, salt, DEFAULT_KDF)
    this._secrets = structuredClone(EMPTY_SECRETS)
    await this._persist()
  }

  /** Decrypt with the supplied password. Throws 'invalid master password' on mismatch. */
  async unlock(masterPassword) {
    requirePassword(masterPassword)
    const raw = JSON.parse(await readFile(this.vaultPath, 'utf8'))
    const salt = Buffer.from(raw.kdf.salt, 'hex')
    const kdf = { N: raw.kdf.N, r: raw.kdf.r, p: raw.kdf.p, keylen: raw.kdf.keylen }
    const key = await deriveKey(masterPassword, salt, kdf)
    let plaintext
    try {
      plaintext = decryptString(raw, key)
    } catch {
      wipe(key)
      throw new Error('invalid master password')
    }
    this._key = key
    this._kdf = raw.kdf
    this._secrets = JSON.parse(plaintext)
    if (!this._secrets.servers) this._secrets.servers = {}
    if (!this._secrets.apps) this._secrets.apps = {}
    return true
  }

  /** Adopt an already-derived key (used by rememberDevice auto-unlock). */
  async unlockWithKey(keyBuf) {
    const raw = JSON.parse(await readFile(this.vaultPath, 'utf8'))
    const plaintext = decryptString(raw, keyBuf) // throws if wrong
    this._key = Buffer.from(keyBuf)
    this._kdf = raw.kdf
    this._secrets = JSON.parse(plaintext)
    if (!this._secrets.servers) this._secrets.servers = {}
    if (!this._secrets.apps) this._secrets.apps = {}
    return true
  }

  /** Expose the current derived key (for rememberDevice wrapping). Unlocked only. */
  currentKey() {
    this._assertUnlocked()
    return Buffer.from(this._key)
  }

  lock() {
    if (this._key) wipe(this._key)
    this._key = null
    this._secrets = null
  }

  /** Dot-path getter, e.g. get('servers.prod.password'). Returns undefined if absent. */
  get(path) {
    this._assertUnlocked()
    return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), this._secrets)
  }

  /** Dot-path setter; persists immediately. value=undefined deletes the leaf. */
  async set(path, value) {
    this._assertUnlocked()
    const keys = path.split('.')
    const leaf = keys.pop()
    let node = this._secrets
    for (const k of keys) {
      if (node[k] == null || typeof node[k] !== 'object') node[k] = {}
      node = node[k]
    }
    if (value === undefined) delete node[leaf]
    else node[leaf] = value
    await this._persist()
  }

  async changeMasterPassword(oldPassword, newPassword) {
    await this.unlock(oldPassword) // verifies old; refreshes key/secrets
    requirePassword(newPassword)
    const salt = newSalt()
    wipe(this._key)
    this._key = await deriveKey(newPassword, salt, DEFAULT_KDF)
    this._kdf = { ...DEFAULT_KDF, salt: salt.toString('hex') }
    await this._persist()
  }

  async _persist() {
    const blob = encryptString(JSON.stringify(this._secrets), this._key)
    const payload = {
      version: 1,
      kdf: this._kdf,
      ...blob
    }
    // atomic write: tmp + rename
    const tmp = `${this.vaultPath}.tmp`
    await writeFile(tmp, JSON.stringify(payload), { mode: 0o600 })
    await rename(tmp, this.vaultPath)
  }

  _assertUnlocked() {
    if (!this.isUnlocked()) throw new Error('vault is locked')
  }
}

function requirePassword(pw) {
  if (!pw || String(pw).length < 1) throw new Error('master password required')
}

async function fileExists(p) {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}
