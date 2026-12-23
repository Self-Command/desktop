import { describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createVault, loadMasterKey, parseMasterKey } from '../src/vault.ts'
import { hashPassword, isPasswordHash, LoginLimiter, loadPassword, verifyPassword } from '../src/auth.ts'
import { createEgressFetch, installEgressGuard, isBlockedHost } from '../src/egress.ts'

const tmp = () => mkdtempSync(join(tmpdir(), 'bm-web-unit-'))
const KEY32 = Buffer.alloc(32, 7)
const KEY_B64 = KEY32.toString('base64')
const KEY_HEX = KEY32.toString('hex')
const isPosix = process.platform !== 'win32'

describe('vault', () => {
  it('seals and opens with AES-256-GCM, never repeating a ciphertext', () => {
    const vault = createVault(KEY32)
    const sealed = vault.seal('sk-secret-value')
    expect(sealed.startsWith('v1.')).toBe(true)
    expect(sealed).not.toContain('sk-secret-value')
    expect(vault.open(sealed)).toBe('sk-secret-value')
    expect(vault.seal('sk-secret-value')).not.toBe(sealed)
  })

  it('refuses a tampered value and a different key', () => {
    const vault = createVault(KEY32)
    const sealed = vault.seal('sk-secret-value')
    const parts = sealed.split('.')
    const body = Buffer.from(parts[3]!, 'base64url')
    body[0] = body[0]! ^ 0xff
    const tampered = [parts[0], parts[1], parts[2], body.toString('base64url')].join('.')
    expect(() => vault.open(tampered)).toThrow()
    expect(() => createVault(Buffer.alloc(32, 9)).open(sealed)).toThrow()
    expect(() => vault.open('not sealed')).toThrow()
  })

  it('degrades to a plaintext pass-through when there is no master key', () => {
    const vault = createVault(null)
    expect(vault.available).toBe(false)
    expect(vault.seal('sk-plain')).toBe('sk-plain')
    expect(vault.open('sk-plain')).toBe('sk-plain')
  })

  it('reads a 32-byte master key from hex, base64, the env or master.key', () => {
    expect(parseMasterKey(KEY_HEX).equals(KEY32)).toBe(true)
    expect(parseMasterKey(KEY_B64).equals(KEY32)).toBe(true)
    expect(() => parseMasterKey('too short')).toThrow(/32 bytes/)

    const dir = tmp()
    try {
      expect(loadMasterKey(KEY_B64, dir)).toMatchObject({ source: 'env' })
      expect(loadMasterKey(undefined, dir)).toMatchObject({ source: 'none', key: null })
      writeFileSync(join(dir, 'master.key'), `${KEY_HEX}\n`, { mode: 0o600 })
      const fromFile = loadMasterKey(undefined, dir)
      expect(fromFile.source).toBe('file')
      expect(fromFile.key!.equals(KEY32)).toBe(true)
      expect(loadMasterKey(KEY_B64, dir).source).toBe('env')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('password', () => {
  it('hashes with scrypt and verifies only the right password', () => {
    const hash = hashPassword('correct horse battery staple')
    expect(hash.startsWith('scrypt$32768$8$1$')).toBe(true)
    expect(isPasswordHash(hash)).toBe(true)
    expect(hash).not.toContain('correct horse battery staple')
    expect(verifyPassword('correct horse battery staple', hash)).toBe(true)
    expect(verifyPassword('wrong password here', hash)).toBe(false)
    expect(verifyPassword('anything', 'scrypt$1$2$3$x$y')).toBe(false)
    expect(verifyPassword('anything', 'plaintext')).toBe(false)
    expect(isPasswordHash('plaintext')).toBe(false)
  })

  it('bootstraps auth.json from BILIMIND_PASSWORD once, then reads it back', () => {
    const dir = tmp()
    try {
      const file = join(dir, 'auth.json')
      const first = loadPassword({ envPassword: 'a long enough password', file })
      expect(first?.source).toBe('bootstrap')
      expect(existsSync(file)).toBe(true)
      if (isPosix) expect(statSync(file).mode & 0o777).toBe(0o600)
      expect(readFileSync(file, 'utf8')).not.toContain('a long enough password')

      const second = loadPassword({ file })
      expect(second?.source).toBe('file')
      expect(verifyPassword('a long enough password', second!.hash)).toBe(true)
      // The env password no longer overrides a stored hash.
      const third = loadPassword({ envPassword: 'another long password', file })
      expect(third?.source).toBe('file')
      expect(verifyPassword('a long enough password', third!.hash)).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('honours BILIMIND_PASSWORD_HASH and rejects malformed configuration', () => {
    const dir = tmp()
    try {
      const file = join(dir, 'auth.json')
      const hash = hashPassword('a long enough password')
      expect(loadPassword({ envHash: hash, envPassword: 'ignored long password', file })).toEqual({ hash, source: 'env' })
      expect(() => loadPassword({ envHash: 'not-a-hash', file })).toThrow(/BILIMIND_PASSWORD_HASH/)
      expect(() => loadPassword({ envPassword: 'short', file })).toThrow(/at least 12/)
      expect(loadPassword({ file })).toBeNull()

      writeFileSync(file, '{ not json')
      const warnings: string[] = []
      expect(loadPassword({ file, warn: (m) => warnings.push(m) })).toBeNull()
      expect(warnings.length).toBe(1)
      expect(loadPassword({ envPassword: 'a long enough password', file, warn: () => undefined })?.source).toBe('bootstrap')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('login limiter', () => {
  it('backs off exponentially after five failures and resets on success', () => {
    const limiter = new LoginLimiter()
    const t = 1_000_000
    for (let i = 0; i < 4; i++) { expect(limiter.retryAfter('1.2.3.4', t)).toBeNull(); limiter.fail('1.2.3.4', t) }
    expect(limiter.retryAfter('1.2.3.4', t)).toBeNull()
    limiter.fail('1.2.3.4', t)
    expect(limiter.retryAfter('1.2.3.4', t)).toBe(30)
    expect(limiter.retryAfter('1.2.3.4', t + 30_000)).toBeNull()
    limiter.fail('1.2.3.4', t + 30_000)
    expect(limiter.retryAfter('1.2.3.4', t + 30_000)).toBe(60)
    // another client is not affected
    expect(limiter.retryAfter('5.6.7.8', t + 30_000)).toBeNull()
    limiter.success('1.2.3.4')
    expect(limiter.retryAfter('1.2.3.4', t + 30_000)).toBeNull()
  })

  it('caps the backoff at fifteen minutes and locks everyone on a global flood', () => {
    const single = new LoginLimiter()
    const t = 1_000_000
    for (let i = 0; i < 25; i++) single.fail('client', t)
    expect(single.retryAfter('client', t)).toBe(900)
    expect(single.retryAfter('other-client', t)).toBeNull()

    const global = new LoginLimiter({ globalThreshold: 50 })
    const t2 = 2_000_000
    for (let i = 0; i < 49; i++) global.fail(`c${i}`, t2)
    expect(global.retryAfter('someone-new', t2)).toBeNull()
    global.fail('c49', t2)
    expect(global.retryAfter('someone-new', t2)).toBe(60)
    expect(global.retryAfter('someone-new', t2 + 61_000)).toBeNull()
  })
})

describe('egress guard', () => {
  it('blocks BiliMind hosts and nothing else', () => {
    expect(isBlockedHost('bilimind.com')).toBe(true)
    expect(isBlockedHost('desktop-api.bilimind.com')).toBe(true)
    expect(isBlockedHost('www.bilimind.com')).toBe(true)
    expect(isBlockedHost('api.deepseek.com')).toBe(false)
    expect(isBlockedHost('openrouter.ai')).toBe(false)
    expect(isBlockedHost('notbilimind.com')).toBe(false)
  })

  it('rejects a BiliMind request before the network is touched', async () => {
    const seen: string[] = []
    let baseCalls = 0
    const base = (async () => { baseCalls += 1; return new Response('ok') }) as typeof fetch
    const guarded = createEgressFetch((host, url) => seen.push(`${host} ${url}`), base)
    await expect(guarded('https://desktop-api.bilimind.com/v1/chat/completions', { method: 'POST' })).rejects.toThrow(/does not call desktop-api\.bilimind\.com/)
    expect(baseCalls).toBe(0)
    expect(seen[0]).toMatch(/^desktop-api\.bilimind\.com https:\/\/desktop-api\.bilimind\.com\/v1\/chat\/completions$/)
    const ok = await guarded('https://api.deepseek.com/chat/completions')
    expect(ok.status).toBe(200)
    expect(baseCalls).toBe(1)
  })

  it('installs on globalThis.fetch and keeps the original base across calls', async () => {
    const before = globalThis.fetch
    const guarded = installEgressGuard()
    expect(globalThis.fetch).toBe(guarded)
    await expect(fetch('https://bilimind.com/')).rejects.toThrow(/does not call bilimind\.com/)
    const again = installEgressGuard()
    expect(globalThis.fetch).toBe(again)
    await expect(fetch('https://desktop-api.bilimind.com/v1')).rejects.toThrow(/does not call/)
    globalThis.fetch = before
  })
})
