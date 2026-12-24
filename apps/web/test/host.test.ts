import { afterEach, describe, expect, it } from 'vitest'
import { appendFileSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeProvider } from '../../companion/test/fake-provider.ts'
import { call, KEY, login, PASSWORD, parseEvents, PNG, rawGet, startHost, type Running } from './helpers.ts'

const running: Running[] = []
const providers: { close(): Promise<unknown> }[] = []

async function host(overrides: Parameters<typeof startHost>[0] = {}): Promise<Running> {
  const started = await startHost(overrides)
  running.push(started)
  return started
}

async function startProvider(reply: (body: any) => any) {
  const provider = await fakeProvider(reply)
  providers.push(provider)
  return provider
}

afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
  while (providers.length) await providers.pop()!.close()
})

describe('health and the sign-in gate', () => {
  it('answers /api/health without a session', async () => {
    const h = await host()
    const res = await call(h.base, 'GET', '/api/health')
    expect(res.status).toBe(200)
    expect(res.json).toMatchObject({ ok: true, version: '1.1.0' })
    expect(Number.isNaN(Date.parse(res.json.time))).toBe(false)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-request-id')).toBeTruthy()
    expect((await call(h.base, 'POST', '/api/health')).status).toBe(405)
  })

  it('401s every protected route without a valid Bearer token', async () => {
    const h = await host()
    const paths = [
      '/api/auth/me', '/api/companion/bootstrap', '/api/companion/spending', '/api/credentials', '/api/logs',
      '/api/logs/export', '/api/companion-files/00000000-0000-0000-0000-000000000000', '/api/attachments/x/file',
    ]
    for (const path of paths) {
      const res = await call(h.base, 'GET', path)
      expect(res.status, path).toBe(401)
      expect(res.headers.get('www-authenticate')).toBe('Bearer')
      expect(res.json).toEqual({ message: 'Sign in to continue.' })
    }
    expect((await call(h.base, 'POST', '/api/companion/ask', { body: { message: 'hi' } })).status).toBe(401)
    expect((await call(h.base, 'POST', '/api/auth/logout')).status).toBe(401)
    expect((await call(h.base, 'POST', '/api/companion/subjects', { token: 'f'.repeat(64), body: {} })).status).toBe(401)
  })

  it('refuses sign-up and password reset in one sentence', async () => {
    const h = await host()
    const register = await call(h.base, 'POST', '/api/auth/register', { body: { name: 'x', email: 'x@example.com', password: 'longenoughpassword' } })
    expect(register.status).toBe(403)
    expect(register.json.message).toMatch(/single-user/)
    expect((await call(h.base, 'POST', '/api/auth/forgot-password', { body: { email: 'x@example.com' } })).status).toBe(403)
  })
})

describe('the SPA from disk', () => {
  it('serves the shell for routes, hashed assets immutable, missing assets 404, with CSP', async () => {
    const h = await host()
    const page = await call(h.base, 'GET', '/app/courses/42')
    expect(page.status).toBe(200)
    expect(page.headers.get('content-type')).toContain('text/html')
    const csp = page.headers.get('content-security-policy') ?? ''
    expect(csp).toContain("connect-src 'self'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'")
    expect(page.text).toContain('__NUXT__')
    expect(page.headers.get('cache-control')).toBe('no-cache')

    const asset = await call(h.base, 'GET', '/_nuxt/app.js')
    expect(asset.status).toBe(200)
    expect(asset.headers.get('content-type')).toContain('text/javascript')
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')

    expect((await call(h.base, 'GET', '/_nuxt/gone.js')).status).toBe(404)
    expect((await call(h.base, 'POST', '/app')).status).toBe(405)

    // A raw path that escapes the SPA directory is a 404, never a file.
    const traversal = await rawGet(h.base, '/..%2f..%2fpackage.json')
    expect(traversal.status).toBe(404)
  })

  it('reports a missing SPA build instead of crashing', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'bm-web-empty-'))
    try {
      const h = await host({ spaDir: empty })
      const res = await call(h.base, 'GET', '/app')
      expect(res.status).toBe(503)
      expect(res.text).toContain('not built')
    } finally {
      rmSync(empty, { recursive: true, force: true })
    }
  })
})

describe('single-user sign-in', () => {
  it('logs in with the password, answers the SPA session shape, and revokes on logout', async () => {
    const h = await host()
    const wrong = await call(h.base, 'POST', '/api/auth/login', { body: { email: 'a@b.c', password: 'not the password' } })
    expect(wrong.status).toBe(401)
    expect(wrong.json).toEqual({ message: 'That password is not right.' })

    const missing = await call(h.base, 'POST', '/api/auth/login', { body: { email: 'a@b.c' } })
    expect(missing.status).toBe(422)
    expect(missing.json.errors.password).toBeTruthy()
    expect((await call(h.base, 'POST', '/api/auth/login', { body: 'not json' })).status).toBe(422)

    const good = await call(h.base, 'POST', '/api/auth/login', { body: { email: 'anyone@example.com', password: PASSWORD } })
    expect(good.status).toBe(200)
    expect(good.json.token).toMatch(/^[0-9a-f]{64}$/)
    expect(good.json.token_type).toBe('Bearer')
    expect(good.json.user).toMatchObject({ id: 1, name: 'Ada' })
    expect(good.json.organization).toMatchObject({ type: 'individual', plan: 'local', is_owner: true, role: 'owner' })
    expect(good.json.subscription).toMatchObject({ status: 'active', plan: 'local', is_active: true })
    const token = good.json.token as string

    const me = await call(h.base, 'GET', '/api/auth/me', { token })
    expect(me.status).toBe(200)
    expect(me.json.user.name).toBe('Ada')
    expect(me.json.token).toBeUndefined()

    const boot = await call(h.base, 'GET', '/api/companion/bootstrap', { token })
    expect(boot.status).toBe(200)
    expect(boot.json.data).toHaveProperty('subjects')

    expect((await call(h.base, 'POST', '/api/auth/logout', { token })).status).toBe(204)
    expect((await call(h.base, 'GET', '/api/auth/me', { token })).status).toBe(401)
    expect((await call(h.base, 'POST', '/api/auth/logout', { token })).status).toBe(401)
  })

  it('rate-limits after five failed attempts, even with the right password', async () => {
    const h = await host()
    for (let i = 0; i < 5; i++) {
      expect((await call(h.base, 'POST', '/api/auth/login', { body: { password: 'wrong password!' } })).status).toBe(401)
    }
    const locked = await call(h.base, 'POST', '/api/auth/login', { body: { password: PASSWORD } })
    expect(locked.status).toBe(429)
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(locked.json.retry_after).toBeGreaterThan(0)
    expect(locked.json.message).toMatch(/Too many sign-in attempts/)
  })

  it('keeps sessions and data across a restart, and expires old sessions', async () => {
    const h = await host()
    const token = await login(h.base)
    const subjectId = crypto.randomUUID()
    const made = await call(h.base, 'POST', '/api/companion/subjects', { token, body: { id: subjectId, title: 'Databases' } })
    expect(made.status).toBe(201)
    await h.close()

    // No BILIMIND_PASSWORD on the second start: auth.json holds the hash, sessions live in companion.db.
    const again = await host({ dir: h.dir, password: undefined })
    expect((await call(again.base, 'GET', '/api/auth/me', { token })).status).toBe(200)
    const boot = await call(again.base, 'GET', '/api/companion/bootstrap', { token })
    expect(boot.json.data.subjects.map((s: any) => s.id)).toContain(subjectId)
    expect(await login(again.base)).toMatch(/^[0-9a-f]{64}$/)
    await again.close()

    let clock = Date.now()
    const timed = await host({ dir: h.dir, password: undefined, now: () => clock })
    const fresh = await login(timed.base)
    expect((await call(timed.base, 'GET', '/api/auth/me', { token: fresh })).status).toBe(200)
    clock += 31 * 86_400_000
    expect((await call(timed.base, 'GET', '/api/auth/me', { token: fresh })).status).toBe(401)
  })

  it('revokes every session at once', async () => {
    const h = await host()
    const token = await login(h.base)
    expect(h.host.auth.revokeAll()).toBe(1)
    expect((await call(h.base, 'GET', '/api/auth/me', { token })).status).toBe(401)
  })

  it('answering 503 without a configured password', async () => {
    const h = await host({ password: undefined })
    const res = await call(h.base, 'POST', '/api/auth/login', { body: { password: PASSWORD } })
    expect(res.status).toBe(503)
    expect(res.json.message).toMatch(/no password set/i)
  })
})

describe('keys and the server vault', () => {
  it('keeps keys.json plaintext 0600 without a master key, and says so', async () => {
    const h = await host()
    const token = await login(h.base)
    const storage = await call(h.base, 'GET', '/api/credentials/storage', { token })
    expect(storage.json.data.encrypted).toBe(false)
    const added = await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: KEY } })
    expect(added.status).toBe(201)
    expect(added.json.data).toMatchObject({ provider: 'deepseek', active: true, last_four: KEY.slice(-4) })
    const file = join(h.dataDir, 'keys.json')
    expect(readFileSync(file, 'utf8')).toContain(KEY)
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)
  })

  it('seals keys with AES-256-GCM when BILIMIND_MASTER_KEY is set', async () => {
    const h = await host({ masterKey: Buffer.alloc(32, 3).toString('base64') })
    const token = await login(h.base)
    expect(h.host.vault).toMatchObject({ available: true, source: 'env' })
    const storage = await call(h.base, 'GET', '/api/credentials/storage', { token })
    expect(storage.json.data.encrypted).toBe(true)
    expect((await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'openrouter', key: KEY } })).status).toBe(201)
    const content = readFileSync(join(h.dataDir, 'keys.json'), 'utf8')
    expect(content).not.toContain(KEY)
    expect(content).toContain('"sealed": "v1.')
    const list = await call(h.base, 'GET', '/api/credentials', { token })
    expect(list.json.data[0]).toMatchObject({ provider: 'openrouter', last_four: KEY.slice(-4), active: true })
  })
})

describe('uploads and downloads', () => {
  it('accepts a multipart upload through the adapter and streams ranges', async () => {
    const h = await host()
    const token = await login(h.base)
    const form = new FormData()
    form.set('file', new Blob([PNG], { type: 'image/png' }), 'pic.png')
    const up = await call(h.base, 'POST', '/api/companion/items/upload', { token, body: form })
    expect(up.status).toBe(201)
    const id = up.json.data.id as string

    expect((await call(h.base, 'GET', `/api/companion-files/${id}`)).status).toBe(401)
    const full = await fetch(`${h.base}/api/companion-files/${id}`, { headers: { authorization: `Bearer ${token}` } })
    expect(full.status).toBe(200)
    expect(Buffer.from(await full.arrayBuffer()).equals(PNG)).toBe(true)

    const part = await fetch(`${h.base}/api/companion-files/${id}`, { headers: { authorization: `Bearer ${token}`, range: 'bytes=0-3' } })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe(`bytes 0-3/${PNG.length}`)
    expect(Buffer.from(await part.arrayBuffer())).toEqual(PNG.subarray(0, 4))
  })

  it('hands back file links on the origin the browser used, never app://bilimind', async () => {
    const h = await host()
    const token = await login(h.base)
    const form = new FormData()
    form.set('file', new Blob([PNG], { type: 'image/png' }), 'pic.png')
    const up = await call(h.base, 'POST', '/api/companion/items/upload', { token, body: form })
    expect(up.status).toBe(201)
    const id = up.json.data.id as string
    const expected = `${h.base}/api/companion-files/${id}`

    expect(up.json.data.file_url).toBe(expected)
    expect((await call(h.base, 'GET', `/api/companion/items/${id}`, { token })).json.data.file_url).toBe(expected)
    expect((await call(h.base, 'GET', '/api/companion/items?kind=photo', { token })).json.data.find((i: any) => i.id === id).file_url).toBe(expected)
    const boot = (await call(h.base, 'GET', '/api/companion/bootstrap', { token })).json.data
    expect(boot.items.find((i: any) => i.id === id).file_url).toBe(expected)
  })

  it('builds file links from the forwarded origin when the host is behind a trusted proxy', async () => {
    const h = await host({ trustProxy: true })
    const token = await login(h.base)
    const form = new FormData()
    form.set('file', new Blob([PNG], { type: 'image/png' }), 'pic.png')
    const forwarded = { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'bilimind.example.com' }
    const up = await call(h.base, 'POST', '/api/companion/items/upload', { token, body: form, headers: forwarded })
    expect(up.status).toBe(201)
    expect(up.json.data.file_url).toBe(`https://bilimind.example.com/api/companion-files/${up.json.data.id}`)

    // Without the trust flag the forwarded headers are ignored: a client cannot point the links elsewhere.
    const direct = await host()
    const token2 = await login(direct.base)
    const plain = await call(direct.base, 'POST', '/api/companion/items/upload', { token: token2, body: form, headers: forwarded })
    expect(plain.status).toBe(201)
    expect(plain.json.data.file_url).toBe(`${direct.base}/api/companion-files/${plain.json.data.id}`)
  })

  it('lets the session cookie read file routes only, and stops when the session is revoked', async () => {
    const h = await host()
    const token = await login(h.base)
    const form = new FormData()
    form.set('file', new Blob([PNG], { type: 'image/png' }), 'pic.png')
    const up = await call(h.base, 'POST', '/api/companion/items/upload', { token, body: form })
    const id = up.json.data.id as string
    const cookie = { cookie: `theme=dark; bilimind_token=${token}; other=1` }

    // What an <img> or a[download] sends: no Authorization header, the SPA's cookie.
    const img = await fetch(`${h.base}/api/companion-files/${id}`, { headers: cookie })
    expect(img.status).toBe(200)
    expect(Buffer.from(await img.arrayBuffer()).equals(PNG)).toBe(true)
    expect((await fetch(`${h.base}/api/companion-files/${id}`, { method: 'HEAD', headers: cookie })).status).toBe(200)

    // The cookie never authorizes another route or a write.
    expect((await call(h.base, 'GET', '/api/auth/me', { headers: cookie })).status).toBe(401)
    expect((await call(h.base, 'GET', '/api/companion/bootstrap', { headers: cookie })).status).toBe(401)
    expect((await call(h.base, 'POST', '/api/companion/subjects', { headers: cookie, body: { id: crypto.randomUUID(), title: 'Cookie' } })).status).toBe(401)

    // A bad or revoked cookie is refused like a bad token.
    expect((await call(h.base, 'GET', `/api/companion-files/${id}`, { headers: { cookie: `bilimind_token=${'f'.repeat(64)}` } })).status).toBe(401)
    expect((await call(h.base, 'GET', `/api/companion-files/${id}`, { headers: { cookie: 'bilimind_token=' } })).status).toBe(401)
    expect((await call(h.base, 'POST', '/api/auth/logout', { token })).status).toBe(204)
    expect((await call(h.base, 'GET', `/api/companion-files/${id}`, { headers: cookie })).status).toBe(401)
  })
})

describe('AI, spending and the local acceptance log', () => {
  async function withProvider(reply: (body: any) => any) {
    const provider = await startProvider(reply)
    const h = await host({ providerBaseUrl: provider.url })
    const token = await login(h.base)
    expect((await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: KEY } })).status).toBe(201)
    return { provider, h, token }
  }

  const ask = (h: Running, token: string, body: Record<string, unknown> = {}) => call(h.base, 'POST', '/api/companion/ask', {
    token,
    body: { scope: 'everything', context: { kind: 'everything' }, ...body },
  })

  it('streams a chat answer over SSE, records cost, and shows it in Spending', async () => {
    const { provider, h, token } = await withProvider(() => ({ pieces: ['Hello', ' from', ' the', ' web'] }))
    const res = await ask(h, token, { message: 'Say hello' })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    const events = parseEvents(res.text)
    expect(events[0]!.event).toBe('start')
    expect(events.filter((e) => e.event === 'delta').map((e) => e.data.text).join('')).toBe('Hello from the web')
    expect(events.at(-1)!.event).toBe('done')
    expect(provider.requests.length).toBeGreaterThan(0)
    expect(provider.requests[0]!.authorization).toBe(`Bearer ${KEY}`)

    const spending = await call(h.base, 'GET', '/api/companion/spending', { token })
    expect(spending.json.data.today_usd).toBeGreaterThan(0)
    expect(spending.json.data.caps).toEqual({ run_usd: 1, day_usd: 2 })
    expect(spending.json.data.recent.map((r: any) => r.what)).toContain('Answering in the chat')

    const caps = await call(h.base, 'PUT', '/api/companion/spending/caps', { token, body: { run_usd: 0.5, day_usd: 0.01 } })
    expect(caps.status).toBe(200)
    expect(caps.json.data).toEqual({ run_usd: 0.5, day_usd: 0.01 })
  })

  it('aborts the provider call when the browser stops reading the stream', async () => {
    const { provider, h, token } = await withProvider(() => ({ pieces: Array.from({ length: 60 }, () => 'word '), delayMs: 25 }))
    const controller = new AbortController()
    const res = await fetch(`${h.base}/api/companion/ask`, {
      method: 'POST',
      signal: controller.signal,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify({ message: 'Long one', scope: 'everything', context: { kind: 'everything' } }),
    })
    const reader = res.body!.getReader()
    await reader.read() // the stream is open
    controller.abort()
    await expect.poll(() => provider.dropped(), { timeout: 5000 }).toBe(1)
    await reader.cancel().catch(() => undefined)
  })

  it('logs AI calls, failures, blocked caps and key operations without secrets or bodies', async () => {
    let reply: any = { pieces: ['ok'] }
    const { h, token } = await withProvider(() => reply)

    const first = await ask(h, token, { message: 'my private question text' })
    expect(first.status).toBe(200)
    expect(first.text).toContain('event: done')

    reply = { status: 401 }
    const failed = await ask(h, token, { message: 'my private question text' })
    expect(failed.text).toContain('event: error')

    await call(h.base, 'PUT', '/api/companion/spending/caps', { token, body: { run_usd: 1, day_usd: 0.01 } })
    appendFileSync(join(h.dataDir, 'config', 'ledger.jsonl'), `${JSON.stringify({ ts: new Date().toISOString(), course: '', cmd: 'companion_ask', provider: 'deepseek', model: 'm', prompt_tokens: 1, completion_tokens: 1, cost_usd: 0.02, cached: false })}\n`)
    const blocked = await ask(h, token, { message: 'over the cap' })
    expect(blocked.text).toContain('event: error')
    expect(blocked.text).toContain('Settings')

    const logs = await call(h.base, 'GET', '/api/logs?limit=500', { token })
    expect(logs.status).toBe(200)
    const data = logs.json.data
    expect(data.summary.ai.calls).toBeGreaterThanOrEqual(2)
    expect(data.summary.ai.cost_usd).toBeGreaterThan(0)
    expect(data.summary.ai.today.calls).toBeGreaterThanOrEqual(2)
    expect(data.summary.ai.failures).toBe(1)
    expect(data.summary.ai.blocked).toBe(1)
    expect(data.summary.backup).toEqual({ runs: 0, failed: 0, last_at: null })
    expect(data.total).toBe(data.events.length)

    const tags = data.events.map((e: any) => `${e.kind}:${e.action}:${e.outcome}`)
    expect(tags).toContain('auth:login:ok')
    expect(tags).toContain('config:credential.add:ok')
    expect(tags).toContain('config:spending.caps:ok')
    expect(tags).toContain('server:start:ok')
    expect(data.events.some((e: any) => e.kind === 'ai' && e.outcome === 'ok' && e.provider === 'deepseek' && typeof e.cost_usd === 'number' && e.duration_ms >= 0)).toBe(true)
    expect(data.events.some((e: any) => e.kind === 'ai' && e.outcome === 'error' && /key/i.test(String(e.message)) && e.category === 'auth')).toBe(true)
    expect(data.events.some((e: any) => e.kind === 'ai' && e.outcome === 'blocked')).toBe(true)
    const credential = data.events.find((e: any) => e.kind === 'config' && e.action === 'credential.add')
    expect(credential).toMatchObject({ provider: 'deepseek', last_four: KEY.slice(-4) })
    expect(Date.parse(data.events[0].at)).toBeGreaterThanOrEqual(Date.parse(data.events.at(-1).at))

    const onlyConfig = await call(h.base, 'GET', '/api/logs?kind=config', { token })
    expect(onlyConfig.json.data.events.length).toBeGreaterThan(0)
    expect(onlyConfig.json.data.events.every((e: any) => e.kind === 'config')).toBe(true)
    expect((await call(h.base, 'GET', '/api/logs?since=nonsense', { token })).status).toBe(400)

    const exportJsonl = await call(h.base, 'GET', '/api/logs/export', { token })
    expect(exportJsonl.status).toBe(200)
    expect(exportJsonl.headers.get('content-disposition')).toMatch(/^attachment; filename="bilimind-logs-\d{4}-\d{2}-\d{2}\.jsonl"$/)
    expect(exportJsonl.headers.get('content-type')).toContain('application/x-ndjson')
    for (const line of exportJsonl.text.trim().split('\n')) expect(() => JSON.parse(line)).not.toThrow()
    const exportJson = await call(h.base, 'GET', '/api/logs/export?format=json', { token })
    expect(exportJson.headers.get('content-disposition')).toMatch(/\.json"$/)
    expect(exportJson.json.summary.ai.blocked).toBe(1)

    const everything = exportJsonl.text + exportJson.text + logs.text
    expect(everything).not.toContain(PASSWORD)
    expect(everything).not.toContain(KEY)
    expect(everything).not.toContain('my private question text')
    expect(everything).not.toMatch(/Bearer\s+[0-9a-f]{64}/)
  })

  it('blocks outbound requests to BiliMind hosts and records them', async () => {
    const h = await host()
    const token = await login(h.base)
    await expect(fetch('https://desktop-api.bilimind.com/v1/chat/completions', { method: 'POST', body: '{}' })).rejects.toThrow(/does not call/)
    await expect(fetch('https://bilimind.com/')).rejects.toThrow(/does not call/)
    const logs = await call(h.base, 'GET', '/api/logs?kind=server', { token })
    expect(logs.json.data.events.some((e: any) => e.action === 'egress_blocked' && e.outcome === 'blocked' && e.host === 'desktop-api.bilimind.com')).toBe(true)
  })
})
