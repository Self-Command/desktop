// Server-side replacement for Electron's safeStorage: AES-256-GCM with a 32-byte master key from BILIMIND_MASTER_KEY
// or a 0600 file in the data root. Without either, keys stay in the 0600 plaintext file the desktop already falls back
// to, and the settings screen says so (`available: false`).
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Vault {
  available: boolean
  seal(plain: string): string
  open(sealed: string): string
}

const AAD = Buffer.from('bilimind-keys-v1')
const PREFIX = 'v1'

/** 32 bytes, as 64 hex characters or base64 (openssl rand -base64 32). */
export function parseMasterKey(raw: string): Buffer {
  const value = raw.trim()
  const bytes = /^[0-9a-fA-F]{64}$/.test(value)
    ? Buffer.from(value, 'hex')
    : Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
  if (bytes.length !== 32) throw new Error('The master key must be 32 bytes: 64 hex characters or base64 (openssl rand -base64 32).')
  return bytes
}

export interface MasterKey {
  key: Buffer | null
  source: 'env' | 'file' | 'none'
}

export function loadMasterKey(envValue: string | undefined, dataDir: string): MasterKey {
  if (envValue && envValue.trim()) return { key: parseMasterKey(envValue), source: 'env' }
  const file = join(dataDir, 'master.key')
  if (existsSync(file)) {
    const key = parseMasterKey(readFileSync(file, 'utf8'))
    // Windows has no POSIX modes; the call is a no-op there.
    try { chmodSync(file, 0o600) } catch { /* Windows */ }
    return { key, source: 'file' }
  }
  return { key: null, source: 'none' }
}

export function createVault(key: Buffer | null): Vault {
  if (!key) return { available: false, seal: (plain) => plain, open: (sealed) => sealed }
  return {
    available: true,
    seal(plain) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      cipher.setAAD(AAD)
      const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
      const tag = cipher.getAuthTag()
      return [PREFIX, iv.toString('base64url'), tag.toString('base64url'), body.toString('base64url')].join('.')
    },
    open(sealed) {
      const [version, ivRaw, tagRaw, bodyRaw] = sealed.split('.')
      if (version !== PREFIX || !ivRaw || !tagRaw || bodyRaw === undefined) throw new Error('This key is not in the vault format.')
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivRaw, 'base64url'))
      decipher.setAAD(AAD)
      decipher.setAuthTag(Buffer.from(tagRaw, 'base64url'))
      return Buffer.concat([decipher.update(Buffer.from(bodyRaw, 'base64url')), decipher.final()]).toString('utf8')
    },
  }
}
