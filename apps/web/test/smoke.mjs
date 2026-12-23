// CI smoke for the built web host: starts the real apps/web/dist/main.cjs, a fake OpenAI-compatible provider on
// localhost (apps/companion/test/fake-provider.ts, no money, no network), and checks the M1 path end to end:
// health -> 401 gate -> login -> bootstrap -> SSE chat -> logout.
//
// The host has no supported override for the model endpoint (credentials.keyState() uses the DeepSeek/OpenRouter
// presets), so a tiny preload redirects requests sent to api.deepseek.com to the fake provider. Nothing else is
// intercepted: every check below goes through the compiled bundle, its HTTP adapter, auth, SQLite store and SSE path.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fakeProvider } from '../../companion/test/fake-provider.ts'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')

const PASSWORD = 'smoke password 2026!'
const KEY = `sk-${'a'.repeat(24)}`
const dir = mkdtempSync(join(tmpdir(), 'bm-web-smoke-'))

let failed = 0
function check(name, ok, extra = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? `  ${extra}` : ''}`)
}

function parseEvents(text) {
  return text.split('\n\n').filter((block) => block.trim()).map((block) => ({
    event: block.match(/^event: (.*)$/m)?.[1] ?? '',
    data: JSON.parse(block.match(/^data: (.*)$/m)?.[1] ?? 'null'),
  }))
}

async function call(base, method, path, { token, body, headers = {} } = {}) {
  const h = { ...headers }
  if (token) h.authorization = `Bearer ${token}`
  const res = await fetch(`${base}${path}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { /* HTML or empty */ }
  return { status: res.status, headers: res.headers, text, json }
}

const provider = await fakeProvider(() => ({ pieces: ['Hello', ' from', ' the', ' web'] }))

// Preload for the host process: send the DeepSeek preset's requests to the fake provider kept in this process.
const shim = join(dir, 'redirect-provider.cjs')
writeFileSync(shim, `
const realFetch = globalThis.fetch
const target = process.env.BILIMIND_SMOKE_PROVIDER_URL
globalThis.fetch = (input, init) => {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  let url
  try { url = new URL(raw) } catch { return realFetch(input, init) }
  if (url.hostname !== 'api.deepseek.com') return realFetch(input, init)
  const rewritten = new URL(url.pathname + url.search, target)
  return realFetch(rewritten, init)
}
`)

const child = spawn(process.execPath, ['--require', shim, mainCjs], {
  env: {
    ...process.env,
    BILIMIND_DATA_DIR: join(dir, 'data'),
    BILIMIND_SPA_DIR: spaDir,
    BILIMIND_HOST: '127.0.0.1',
    BILIMIND_PORT: '0',
    BILIMIND_PASSWORD: PASSWORD,
    BILIMIND_USER_NAME: 'Smoke',
    BILIMIND_ACCESS_LOG: '0',
    BILIMIND_SMOKE_PROVIDER_URL: provider.url,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})

let stderr = ''
child.stderr.on('data', (chunk) => { stderr += chunk })
const base = await new Promise((resolveUrl, reject) => {
  const timer = setTimeout(() => reject(new Error(`host did not start in 30s\n${stderr}`)), 30_000)
  let out = ''
  child.stdout.on('data', (chunk) => {
    out += chunk
    for (const line of out.split('\n')) {
      if (!line.trim()) continue
      try {
        const event = JSON.parse(line)
        if (event.msg === 'listening' && typeof event.url === 'string') {
          clearTimeout(timer)
          resolveUrl(event.url)
        }
      } catch { /* not a JSON log line */ }
    }
  })
  child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`host exited (${code}) before listening\n${stderr}`)) })
})

async function stopHost() {
  if (child.exitCode !== null) return
  await new Promise((done) => {
    child.once('exit', done)
    child.kill('SIGTERM')
    setTimeout(() => { if (child.exitCode === null) child.kill('SIGKILL') }, 3000).unref()
  })
}

try {
  const health = await call(base, 'GET', '/api/health')
  check('health answers without a session', health.status === 200 && health.json?.ok === true && typeof health.json.version === 'string')

  const me401 = await call(base, 'GET', '/api/auth/me')
  check('unauthenticated /api/auth/me is 401', me401.status === 401 && me401.headers.get('www-authenticate') === 'Bearer')
  const boot401 = await call(base, 'GET', '/api/companion/bootstrap')
  check('unauthenticated /api/companion/bootstrap is 401', boot401.status === 401)

  const wrong = await call(base, 'POST', '/api/auth/login', { body: { password: 'not the password' } })
  check('wrong password is 401', wrong.status === 401)

  const login = await call(base, 'POST', '/api/auth/login', { body: { password: PASSWORD } })
  const token = login.json?.token
  check('login returns a bearer token', login.status === 200 && /^[0-9a-f]{64}$/.test(String(token)))

  const boot = await call(base, 'GET', '/api/companion/bootstrap', { token })
  check('bootstrap returns data with the token', boot.status === 200 && Array.isArray(boot.json?.data?.subjects))

  const page = await call(base, 'GET', '/app')
  check('SPA shell is served at /app', page.status === 200 && page.text.includes('__NUXT__') && (page.headers.get('content-security-policy') ?? '').includes("connect-src 'self'"))

  const added = await call(base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: KEY } })
  check('fake provider key is stored', added.status === 201 && added.json?.data?.last_four === KEY.slice(-4))

  const ask = await fetch(`${base}/api/companion/ask`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify({ message: 'Say hello', scope: 'everything', context: { kind: 'everything' } }),
  })
  const body = await ask.text()
  const events = ask.status === 200 ? parseEvents(body) : []
  const text = events.filter((e) => e.event === 'delta').map((e) => e.data.text).join('')
  check('ask streams SSE from the fake provider', ask.status === 200 && (ask.headers.get('content-type') ?? '').includes('text/event-stream'))
  check('SSE has start, deltas and done', events[0]?.event === 'start' && text === 'Hello from the web' && events.at(-1)?.event === 'done', text ? `got "${text}"` : '')
  check('fake provider received the request with the stored key', provider.requests.length > 0 && provider.requests[0].authorization === `Bearer ${KEY}`)

  const logs = await call(base, 'GET', '/api/logs', { token })
  check('acceptance log recorded the AI call', logs.status === 200 && logs.json?.data?.events?.some((e) => e.kind === 'ai' && e.outcome === 'ok'))

  const logout = await call(base, 'POST', '/api/auth/logout', { token })
  const after = await call(base, 'GET', '/api/auth/me', { token })
  check('logout revokes the token', logout.status === 204 && after.status === 401)
} catch (error) {
  failed++
  console.log(`FAIL smoke run threw: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  await stopHost()
  await provider.close()
  rmSync(dir, { recursive: true, force: true })
}

console.log(`smoke: ${failed === 0 ? 'all checks passed' : `${failed} check(s) failed`}`)
process.exit(failed === 0 ? 0 : 1)
