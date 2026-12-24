// The single user's password and sessions. The password is a scrypt hash in auth.json (0600) or BILIMIND_PASSWORD_HASH;
// BILIMIND_PASSWORD only bootstraps the file on first start. A session token is 256 random bits handed to the SPA once
// and kept here as its SHA-256 hash, valid for 30 days and revocable (`revoked_at`).
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

export const MIN_PASSWORD = 12
const SESSION_MS = 30 * 86_400_000
const SCRYPT = { N: 32768, r: 8, p: 1, keylen: 32 }

function scryptOptions(N: number, r: number, p: number) {
  return { N, r, p, maxmem: 128 * N * r * 2 + 1024 * 1024 }
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16)
  const hash = scryptSync(password, salt, SCRYPT.keylen, scryptOptions(SCRYPT.N, SCRYPT.r, SCRYPT.p))
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${hash.toString('base64url')}`
}

function parseHash(stored: string): { N: number; r: number; p: number; salt: Buffer; hash: Buffer } | null {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null
  const N = Number(parts[1]); const r = Number(parts[2]); const p = Number(parts[3])
  if (!Number.isInteger(N) || N < 1024 || N > 1 << 20 || (N & (N - 1)) !== 0) return null
  if (!Number.isInteger(r) || r < 1 || r > 32 || !Number.isInteger(p) || p < 1 || p > 16) return null
  const salt = Buffer.from(parts[4]!, 'base64url'); const hash = Buffer.from(parts[5]!, 'base64url')
  if (!salt.length || !hash.length) return null
  return { N, r, p, salt, hash }
}

export function isPasswordHash(value: unknown): value is string {
  return typeof value === 'string' && parseHash(value) !== null
}

export function verifyPassword(password: string, stored: string): boolean {
  const parsed = parseHash(stored)
  if (!parsed) return false
  let actual: Buffer
  try { actual = scryptSync(password, parsed.salt, parsed.hash.length, scryptOptions(parsed.N, parsed.r, parsed.p)) } catch { return false }
  return actual.length === parsed.hash.length && timingSafeEqual(actual, parsed.hash)
}

export interface PasswordConfig {
  hash: string
  source: 'env' | 'file' | 'bootstrap'
}

function writePasswordFile(file: string, hash: string): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  try {
    writeFileSync(tmp, `${JSON.stringify({ password_hash: hash, updated_at: new Date().toISOString() }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, file)
  } catch (error) {
    try { unlinkSync(tmp) } catch { /* nothing left to remove */ }
    throw error
  }
  try { chmodSync(file, 0o600) } catch { /* Windows */ }
}

export function loadPassword(opts: { envHash?: string; envPassword?: string; file: string; warn?: (message: string) => void }): PasswordConfig | null {
  const warn = opts.warn ?? (() => undefined)
  const envHash = opts.envHash?.trim()
  if (envHash) {
    if (!isPasswordHash(envHash)) throw new Error('BILIMIND_PASSWORD_HASH is not a scrypt$N$r$p$salt$hash value.')
    return { hash: envHash, source: 'env' }
  }
  if (existsSync(opts.file)) {
    try {
      const data = JSON.parse(readFileSync(opts.file, 'utf8')) as { password_hash?: unknown }
      if (isPasswordHash(data.password_hash)) return { hash: data.password_hash, source: 'file' }
      warn(`${opts.file} has no usable password hash.`)
    } catch {
      warn(`${opts.file} is not readable JSON.`)
    }
  }
  const envPassword = opts.envPassword
  if (envPassword) {
    if (envPassword.length < MIN_PASSWORD) throw new Error(`BILIMIND_PASSWORD must be at least ${MIN_PASSWORD} characters.`)
    const hash = hashPassword(envPassword)
    writePasswordFile(opts.file, hash)
    return { hash, source: 'bootstrap' }
  }
  return null
}

// ---------- login rate limit ----------

export interface LimiterOptions {
  /** Consecutive failures for one client before the backoff starts. */
  threshold?: number
  baseMs?: number
  maxMs?: number
  /** Failures older than this no longer count. */
  windowMs?: number
  globalThreshold?: number
  globalWindowMs?: number
  globalLockMs?: number
}

export class LoginLimiter {
  private entries = new Map<string, { failures: number; lastAt: number; lockedUntil: number }>()
  private globalFailures: number[] = []
  private globalUntil = 0
  private readonly o: Required<LimiterOptions>

  constructor(options: LimiterOptions = {}) {
    this.o = {
      threshold: options.threshold ?? 5,
      baseMs: options.baseMs ?? 30_000,
      maxMs: options.maxMs ?? 15 * 60_000,
      windowMs: options.windowMs ?? 15 * 60_000,
      globalThreshold: options.globalThreshold ?? 50,
      globalWindowMs: options.globalWindowMs ?? 10 * 60_000,
      globalLockMs: options.globalLockMs ?? 60_000,
    }
  }

  /** Seconds the client must wait, or null when it may try. */
  retryAfter(key: string, now = Date.now()): number | null {
    if (this.globalUntil > now) return Math.ceil((this.globalUntil - now) / 1000)
    const entry = this.entries.get(key)
    if (!entry) return null
    if (entry.lockedUntil > now) return Math.ceil((entry.lockedUntil - now) / 1000)
    return null
  }

  fail(key: string, now = Date.now()): void {
    const o = this.o
    this.globalFailures = this.globalFailures.filter((at) => now - at < o.globalWindowMs)
    this.globalFailures.push(now)
    if (this.globalFailures.length >= o.globalThreshold) { this.globalUntil = now + o.globalLockMs; this.globalFailures = [] }

    let entry = this.entries.get(key)
    if (!entry || now - entry.lastAt > o.windowMs) entry = { failures: 0, lastAt: now, lockedUntil: 0 }
    entry.failures += 1
    entry.lastAt = now
    if (entry.failures >= o.threshold) entry.lockedUntil = now + Math.min(o.maxMs, o.baseMs * 2 ** (entry.failures - o.threshold))
    this.entries.set(key, entry)
    if (this.entries.size > 10_000) {
      for (const [k, v] of this.entries) if (now - v.lastAt > o.windowMs && v.lockedUntil <= now) this.entries.delete(k)
    }
  }

  success(key: string): void {
    this.entries.delete(key)
  }
}

// ---------- sessions ----------

export interface AuthSession {
  tokenHash: string
  expiresAt: string
}

export interface LoginOutcome {
  status: number
  body: Record<string, unknown>
  headers?: Record<string, string>
  /** What the acceptance log records: never the password. */
  event?: { outcome: 'ok' | 'error' | 'blocked' }
}

export interface AuthDeps {
  db: DatabaseSync
  password: PasswordConfig | null
  /** The local user's `/auth/me` shape, from the companion API. */
  me: () => Record<string, unknown>
  limiter?: LoginLimiter
  now?: () => number
}

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex')

export function bearerToken(header: string | null): string | null {
  if (!header) return null
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim())
  return match ? match[1]! : null
}

export function createAuth(deps: AuthDeps) {
  const db = deps.db
  const now = deps.now ?? (() => Date.now())
  const limiter = deps.limiter ?? new LoginLimiter()
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS sessions_by_expiry ON sessions (expires_at);
  `)
  const insert = db.prepare('INSERT INTO sessions (token_hash, created_at, expires_at, revoked_at) VALUES (?, ?, ?, NULL)')
  const find = db.prepare('SELECT token_hash, expires_at, revoked_at FROM sessions WHERE token_hash = ?')
  const revokeOne = db.prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
  const revokeAllStmt = db.prepare('UPDATE sessions SET revoked_at = ? WHERE revoked_at IS NULL')
  const deleteStale = db.prepare('DELETE FROM sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)')

  function prune(): number {
    const t = now()
    const result = deleteStale.run(new Date(t).toISOString(), new Date(t - 7 * 86_400_000).toISOString())
    return Number(result.changes)
  }
  prune()

  function login(input: unknown, clientKey: string): LoginOutcome {
    if (!deps.password) {
      return {
        status: 503,
        body: { message: 'This instance has no password set. Set BILIMIND_PASSWORD_HASH or BILIMIND_PASSWORD on the server and restart.' },
        event: { outcome: 'blocked' },
      }
    }
    const data = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : null
    const password = data?.password
    if (typeof password !== 'string' || !password) {
      return { status: 422, body: { message: 'The password field is required.', errors: { password: ['The password field is required.'] } } }
    }
    if (password.length > 1024) {
      return { status: 422, body: { message: 'That password is too long.', errors: { password: ['That password is too long.'] } } }
    }
    const wait = limiter.retryAfter(clientKey, now())
    if (wait !== null) {
      return {
        status: 429,
        headers: { 'retry-after': String(wait) },
        body: { message: `Too many sign-in attempts. Wait ${wait} second${wait === 1 ? '' : 's'} and try again.`, retry_after: wait },
        event: { outcome: 'blocked' },
      }
    }
    if (!verifyPassword(password, deps.password.hash)) {
      limiter.fail(clientKey, now())
      return { status: 401, body: { message: 'That password is not right.' }, event: { outcome: 'error' } }
    }
    limiter.success(clientKey)
    const token = randomBytes(32).toString('hex')
    const created = now()
    insert.run(hashToken(token), new Date(created).toISOString(), new Date(created + SESSION_MS).toISOString())
    return { status: 200, body: { token, token_type: 'Bearer', ...deps.me() }, event: { outcome: 'ok' } }
  }

  function verify(token: string): AuthSession | null {
    if (!/^[0-9a-f]{64}$/.test(token)) return null
    const row = find.get(hashToken(token)) as { token_hash: string; expires_at: string; revoked_at: string | null } | undefined
    if (!row || row.revoked_at) return null
    if (Date.parse(row.expires_at) <= now()) return null
    return { tokenHash: row.token_hash, expiresAt: row.expires_at }
  }

  function revoke(token: string): boolean {
    if (!/^[0-9a-f]{64}$/.test(token)) return false
    return Number(revokeOne.run(new Date(now()).toISOString(), hashToken(token)).changes) > 0
  }

  function revokeAll(): number {
    return Number(revokeAllStmt.run(new Date(now()).toISOString()).changes)
  }

  return {
    configured: deps.password !== null,
    source: deps.password?.source ?? null,
    login,
    verify,
    revoke,
    revokeAll,
    prune,
  }
}
