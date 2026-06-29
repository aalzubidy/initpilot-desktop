// rememberDevice — optional convenience. Wraps the vault's *derived key* (never
// the master password) with Electron safeStorage (macOS Keychain / Windows DPAPI
// / Linux libsecret) so the app can auto-unlock on this device without retyping.
//
// On Linux, safeStorage can silently fall back to a weak backend when no keyring
// is present; isAvailable() reports that so the UI can warn / refuse to enable.
//
// Default electron import so this module also loads under plain Node (headless
// tests); safeStorage is only dereferenced inside the guarded calls.
import electron from 'electron'
import { readFile, writeFile, rm } from 'node:fs/promises'

const WEAK_BACKENDS = new Set(['basic_text'])

function safe() {
  return electron && electron.safeStorage ? electron.safeStorage : null
}

/** @returns {{ available: boolean, strong: boolean, backend: string|null }} */
export function availability() {
  const s = safe()
  if (!s || !s.isEncryptionAvailable || !s.isEncryptionAvailable()) {
    return { available: false, strong: false, backend: null }
  }
  let backend = null
  try {
    backend = s.getSelectedStorageBackend ? s.getSelectedStorageBackend() : null
  } catch {
    backend = null
  }
  const strong = !backend || !WEAK_BACKENDS.has(backend)
  return { available: true, strong, backend }
}

export async function readMeta(metaPath) {
  try {
    return JSON.parse(await readFile(metaPath, 'utf8'))
  } catch {
    return {}
  }
}

async function writeMeta(metaPath, meta) {
  await writeFile(metaPath, JSON.stringify(meta), { mode: 0o600 })
}

/** Wrap and persist the derived key. Throws if safeStorage is unavailable. */
export async function enable(metaPath, keyBuf) {
  const s = safe()
  if (!s || !s.isEncryptionAvailable()) throw new Error('secure device storage is not available')
  const wrapped = s.encryptString(Buffer.from(keyBuf).toString('base64'))
  await writeMeta(metaPath, { rememberDevice: true, wrappedKey: wrapped.toString('base64') })
}

/** Stop remembering: drop the wrapped key. */
export async function disable(metaPath) {
  await writeMeta(metaPath, { rememberDevice: false })
}

export async function isEnabled(metaPath) {
  const meta = await readMeta(metaPath)
  return !!(meta.rememberDevice && meta.wrappedKey)
}

/** Recover the derived key, or null if not remembered / unavailable. */
export async function unwrapKey(metaPath) {
  const s = safe()
  if (!s || !s.isEncryptionAvailable()) return null
  const meta = await readMeta(metaPath)
  if (!meta.wrappedKey) return null
  try {
    const b64 = s.decryptString(Buffer.from(meta.wrappedKey, 'base64'))
    return Buffer.from(b64, 'base64')
  } catch {
    return null
  }
}

export async function clear(metaPath) {
  await rm(metaPath, { force: true })
}
