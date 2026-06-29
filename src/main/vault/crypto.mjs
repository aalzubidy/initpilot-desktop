// crypto — vault primitives using ONLY Node's built-in crypto (no native deps).
// scrypt-derived key from the master password + AES-256-GCM authenticated encryption.
import { randomBytes, scrypt as scryptCb, createCipheriv, createDecipheriv } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCb)

// scrypt cost params. N=2^15 is a sensible interactive default; r/p standard.
export const DEFAULT_KDF = { N: 1 << 15, r: 8, p: 1, keylen: 32 }
const SALT_LEN = 16
const IV_LEN = 12 // GCM standard

/** Derive a 32-byte key from a password + salt. */
export async function deriveKey(password, salt, kdf = DEFAULT_KDF) {
  // maxmem must exceed 128*N*r bytes; give headroom.
  const maxmem = 256 * kdf.N * kdf.r
  return scrypt(Buffer.from(String(password), 'utf8'), salt, kdf.keylen, {
    N: kdf.N,
    r: kdf.r,
    p: kdf.p,
    maxmem
  })
}

export function newSalt() {
  return randomBytes(SALT_LEN)
}

/**
 * Encrypt a UTF-8 string with a 32-byte key.
 * @returns {{ iv: string, ciphertext: string, authTag: string }} (all hex)
 */
export function encryptString(plaintext, key) {
  const iv = randomBytes(IV_LEN)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([cipher.update(Buffer.from(plaintext, 'utf8')), cipher.final()])
  const tag = cipher.getAuthTag()
  return { iv: iv.toString('hex'), ciphertext: ct.toString('hex'), authTag: tag.toString('hex') }
}

/**
 * Decrypt. A wrong key / tampered blob fails the GCM auth tag and throws —
 * this is how a wrong master password is detected (no separate verifier stored).
 * @returns {string} plaintext
 */
export function decryptString({ iv, ciphertext, authTag }, key) {
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'hex'))
  decipher.setAuthTag(Buffer.from(authTag, 'hex'))
  const pt = Buffer.concat([decipher.update(Buffer.from(ciphertext, 'hex')), decipher.final()])
  return pt.toString('utf8')
}

/** Best-effort wipe of a key buffer when locking. */
export function wipe(buf) {
  if (Buffer.isBuffer(buf)) buf.fill(0)
}
