// Browser end-to-end guard for D-9 / AC-PRC-09 (DEV-60): the sandbox runtime consent gate on every surface that
// downloads a runtime from the CDN. Not about code grading itself — that stays in e2e-m3b.mjs.
//
// What it guards:
//   - nothing is fetched from cdn.jsdelivr.net before the learner allows it (not on mount, not on editor focus);
//   - "Not now" downloads nothing and does not warm, and Run asks again;
//   - Allow downloads, runs, and is remembered per language (python / sql) across a reload;
//   - JavaScript (bundled QuickJS) and HTML (no runtime) never ask;
//   - a blocked CDN and an offline browser each explain why and offer Retry, which recovers;
//   - a browser without Web Workers shows the unsupported message instead of a permission prompt;
//   - the seven locales carry the same sandbox keys with their placeholders;
//   - every surface is gated: /sandbox, the lesson's code exercise, the workspace sandbox tab, and a code block on
//     a page (the modal dialog).
//
// Prerequisites (same as the CI web smoke job):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-d9-consent.mjs
// Env: D9_EVIDENCE_DIR (default docs/qa/d9-evidence) for screenshots; D9_SCREENSHOTS=0 to skip them.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const repoDir = resolve(webDir, '..', '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')
const evidenceDir = process.env.D9_EVIDENCE_DIR || join(repoDir, 'docs', 'qa', 'd9-evidence')
const screenshots = process.env.D9_SCREENSHOTS !== '0'
const PASSWORD = 'e2e password 2026!'
const FAKE_KEY = `sk-${'m'.repeat(20)}wxyz`
const CONSENT_PREFIX = 'bilimind:sandbox-consent:'
const CDN_HOST = 'cdn.jsdelivr.net'
const LANGUAGES = ['en', 'es', 'fr', 'pt', 'ru', 'tr', 'uz']
const dir = mkdtempSync(join(tmpdir(), 'bm-web-d9-'))
const hostsLog = join(dir, 'hosts.log')

let failed = 0
let skipped = false
function check(name, ok, extra = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? `  ${extra}` : ''}`)
}
function shot(page, name, fullPage = false) {
  if (!screenshots) return Promise.resolve()
  try { mkdirSync(evidenceDir, { recursive: true }) } catch { /* evidence is best effort */ }
  return page.screenshot({ path: join(evidenceDir, `${name}.png`), animations: 'disabled', fullPage }).catch(() => undefined)
}

const requireFromCompanion = createRequire(join(webDir, '..', 'companion', 'package.json'))
let chromium
try {
  ;({ chromium } = requireFromCompanion('playwright-core'))
} catch (error) {
  console.log(`SKIP playwright-core is not installed: ${error instanceof Error ? error.message : error}`)
  skipped = true
}

/* ---------- fake provider (lesson generation for the workshop surfaces) ---------- */

const requests = []
const inPieces = (text, size = 24) => text.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? []
function kindOf(body) {
  const system = String(body.messages?.[0]?.content ?? '')
  if (system.startsWith('You classify one lesson')) return 'classify'
  if (system.startsWith('You are the lesson writer')) return 'lesson_write'
  if (system.startsWith('You are the assessment designer')) return 'higher_order'
  return 'other'
}
const lastUserOf = (body) => {
  const msgs = body.messages ?? []
  return String(msgs[msgs.length - 1]?.content ?? '')
}
const lessonBlocks = (explainer, extra = []) => [
  { type: 'explainer', payload: { markdown: explainer } },
  { type: 'diagram', payload: { format: 'mermaid', source: 'flowchart TD\n  A[Verb] --> B[Essere]', caption: 'Which helper', alt_text: 'A verb splits into essere or avere' } },
  { type: 'analogy', payload: { markdown: 'Essere is a mirror.', breaks_down_when: 'Avere verbs do not mirror.' } },
  ...extra,
]
const codeAssessment = (prompt) => [{ kind: 'code', prompt, bloom: 'apply', grader: 'deterministic', answer_key: {}, max_score: 100 }]
const LESSON_ORDERING = { blocks: lessonBlocks('Mangiare takes avere. Ordinare takes avere.') }
const LESSON_DIRECTIONS = { blocks: lessonBlocks('Directions need prepositions. Gira a destra means turn right.', [
  { type: 'code', payload: { mode: 'function', language: 'python', starter_code: 'def add(a, b):\n    return a + b\n', instructions_markdown: 'Return the sum.', tests: [{ name: 'adds', call: 'add(1, 2)', expect: 3 }] }, assessments: codeAssessment('Return the sum.') },
]) }
const LESSON_ALL = { blocks: lessonBlocks('This lab covers every assessment kind. Essere pairs with verbs of motion. Mangiare takes avere.', [
  { type: 'code', payload: { mode: 'function', language: 'javascript', starter_code: 'function add(a, b) { return a + b; }', instructions_markdown: 'Return the sum.', tests: [{ name: 'adds', call: 'add(1, 2)', expect: 3 }] }, assessments: codeAssessment('Return the sum.') },
]) }
function lessonFor(user) {
  const title = user.match(/^- Title: (.+)$/m)?.[1]?.trim()
  if (title === 'Giving directions') return LESSON_DIRECTIONS
  if (title === 'Assessment lab') return LESSON_ALL
  return LESSON_ORDERING
}
function replyFor(body) {
  const kind = kindOf(body)
  if (kind === 'classify') return { pieces: [JSON.stringify({ archetype: 'conceptual' })] }
  if (kind === 'lesson_write') return { pieces: inPieces(JSON.stringify(lessonFor(lastUserOf(body))), 200) }
  if (kind === 'higher_order') return { pieces: [JSON.stringify({ assessments: [] })] }
  return { pieces: inPieces('Ok.') }
}

const sockets = new Set()
const provider = createServer((req, res) => {
  let raw = ''
  req.on('data', (chunk) => { raw += chunk })
  req.on('end', () => {
    if (!raw) { res.writeHead(404); res.end(); return }
    let body
    try { body = JSON.parse(raw) } catch { res.writeHead(400); res.end(); return }
    requests.push({ body, kind: kindOf(body) })
    const out = replyFor(body)
    if (!body.stream) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: (out.pieces ?? []).join('') }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 8 } }))
      return
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    let gone = false
    res.on('close', () => { if (!res.writableFinished) gone = true })
    ;(async () => {
      for (const piece of out.pieces ?? []) {
        if (gone) return
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`)
        await new Promise((r) => setTimeout(r, out.delayMs ?? 1))
      }
      if (gone) return
      res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 8 } })}\n\n`)
      res.end('data: [DONE]\n\n')
    })()
  })
})
provider.on('connection', (socket) => {
  sockets.add(socket)
  socket.on('close', () => sockets.delete(socket))
})
await new Promise((r) => provider.listen(0, '127.0.0.1', r))
const providerUrl = `http://127.0.0.1:${provider.address().port}`
const closeProvider = () => new Promise((r) => {
  for (const socket of sockets) socket.destroy()
  provider.close(() => r())
  setTimeout(r, 2000).unref()
})

/* ---------- host process ---------- */

const shim = join(dir, 'redirect-provider.cjs')
writeFileSync(shim, `
const realFetch = globalThis.fetch
const fs = require('node:fs')
const target = process.env.BILIMIND_QA_PROVIDER_URL
const log = process.env.BILIMIND_QA_HOSTS_LOG
const ALLOW = new Set(['api.deepseek.com', 'openrouter.ai'])
globalThis.fetch = (input, init) => {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  let url
  try { url = new URL(raw) } catch { return realFetch(input, init) }
  try { fs.appendFileSync(log, url.hostname + '\\n') } catch {}
  if (ALLOW.has(url.hostname)) return realFetch(new URL(url.pathname + url.search, target), init)
  return realFetch(input, init)
}
`)

let host = null
async function startHost() {
  const child = spawn(process.execPath, ['--require', shim, mainCjs], {
    env: {
      ...process.env,
      BILIMIND_DATA_DIR: join(dir, 'data'),
      BILIMIND_SPA_DIR: spaDir,
      BILIMIND_HOST: '127.0.0.1',
      BILIMIND_PORT: '0',
      BILIMIND_PASSWORD: PASSWORD,
      BILIMIND_USER_NAME: 'Operator',
      BILIMIND_ACCESS_LOG: '0',
      BILIMIND_LLM_TIMEOUT_MS: '5000',
      BILIMIND_QA_PROVIDER_URL: providerUrl,
      BILIMIND_QA_HOSTS_LOG: hostsLog,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stderr = ''
  child.stderr.on('data', (chunk) => { stderr += chunk })
  const baseUrl = await new Promise((resolveUrl, reject) => {
    const timer = setTimeout(() => reject(new Error(`host did not start in 30s\n${stderr}`)), 30_000)
    let out = ''
    child.stdout.on('data', (chunk) => {
      out += chunk
      for (const line of out.split('\n')) {
        if (!line.trim()) continue
        try {
          const event = JSON.parse(line)
          if (event.msg === 'listening' && typeof event.url === 'string') { clearTimeout(timer); resolveUrl(event.url) }
        } catch { /* not a JSON log line */ }
      }
    })
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`host exited (${code}) before listening\n${stderr}`)) })
  })
  return { child, base: baseUrl }
}
async function stopHost() {
  const child = host?.child
  if (!child || child.exitCode !== null) return
  await new Promise((done) => {
    child.once('exit', done)
    child.kill('SIGTERM')
    setTimeout(() => { if (child.exitCode === null) child.kill('SIGKILL') }, 3000).unref()
    setTimeout(done, 5000).unref()
  })
}

async function launchBrowser() {
  const attempts = [{ channel: 'chrome' }, { channel: 'msedge' }, {}]
  const errors = []
  for (const options of attempts) {
    try { return await chromium.launch({ headless: true, ...options }) } catch (error) { errors.push(`${options.channel ?? 'chromium'}: ${error instanceof Error ? error.message.split('\n')[0] : error}`) }
  }
  console.log(`SKIP no browser could be launched (${errors.join(' | ')})`)
  return null
}

/* ---------- helpers ---------- */

const uuid = () => crypto.randomUUID()
let base = ''
let token = ''
async function api(method, path, { body, tok = token } = {}) {
  const headers = {}
  if (tok) headers.authorization = `Bearer ${tok}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(`${base}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
  return { status: res.status, json, text }
}
const data = (res) => res.json?.data
async function post(path, body) {
  const res = await api('POST', path, { body })
  if (res.status >= 300) throw new Error(`POST ${path} -> ${res.status} ${res.text.slice(0, 200)}`)
  return data(res)
}
async function until(fn, timeout = 15_000, every = 150) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    const value = await fn()
    if (value) return value
    await new Promise((r) => setTimeout(r, every))
  }
  throw new Error('condition timed out')
}
const login = async (page) => {
  await page.getByRole('textbox', { name: /password/i }).fill(PASSWORD)
  await page.getByRole('button', { name: /^sign in$/i }).click()
}
const tokenFromContext = async (context) => (await context.cookies()).find((c) => c.name === 'bilimind_token')?.value ?? ''

const errorsOnPage = []
const consoleErrors = []
const externalBuckets = new Map()
function trackContext(context, tag) {
  const bucket = []
  externalBuckets.set(tag, bucket)
  context.on('request', (request) => {
    const raw = request.url()
    if (raw.startsWith('data:') || raw.startsWith('blob:')) return
    try {
      if (new URL(raw).origin !== new URL(base).origin) bucket.push(raw)
    } catch { bucket.push(raw) }
  })
  return bucket
}
const cdnHits = (bucket) => bucket.filter((raw) => { try { return new URL(raw).hostname === CDN_HOST } catch { return false } })
const allowedExternal = (bucket) => bucket.filter((raw) => { try { return new URL(raw).hostname !== CDN_HOST } catch { return true } })

let browser
async function newScene(storageState, { locale = 'en-US', tag, initScript } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale, storageState })
  const bucket = trackContext(context, tag)
  if (initScript) await context.addInitScript(initScript)
  const page = await context.newPage()
  page.on('pageerror', (e) => errorsOnPage.push(`${tag}: ${String(e).slice(0, 200)}`))
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const text = m.text().slice(0, 200)
    if (/ERR_INTERNET_DISCONNECTED|ERR_FAILED|net::ERR/.test(text)) return // the deliberate offline / blocked-CDN checks
    consoleErrors.push(`${tag}: ${text}`)
  })
  return { context, page, bucket, cdn: () => cdnHits(bucket).length }
}
async function section(name, fn) {
  try {
    await fn()
  } catch (error) {
    check(`${name} section completed`, false, String(error?.message ?? error).replace(/\s+/g, ' ').slice(0, 800))
  }
}
const consentKey = (lang, page) => page.evaluate((key) => window.localStorage.getItem(key), `${CONSENT_PREFIX}${lang}`)
/** The header's runtime status word for `lang` (`ready`, `downloading`, `unavailable`, ...). */
const runtimeWord = (page, label) => page.locator(`[title="${label} runtime"]`).innerText().catch(() => '')
async function waitRuntimeWord(page, label, word, timeout = 180_000) {
  await page.waitForFunction(
    ([l, w]) => {
      const el = document.querySelector(`[title="${l} runtime"]`)
      return !!el && el.textContent.trim().toLowerCase() === w
    },
    [label, word],
    { timeout },
  )
}
/** A small settle so a download that fires on mount has had its chance to show up in the request log. */
const settle = (page, ms = 700) => page.waitForTimeout(ms)
/** The inline runtime card is a group named by its title (aria-labelledby), so this query is exact. */
const runtimeGroup = (scope, name) => scope.getByRole('group', { name })
const firstVisible = (scope, text) => scope.getByText(text, { exact: false }).filter({ visible: true }).first()

/* ---------- the run ---------- */

const seeded = { subjectId: '', nodes: {} }
let freshState

try {
  if (!skipped) {
    host = await startHost()
    base = host.base
    browser = await launchBrowser()
    if (!browser) skipped = true
  }
  if (!skipped) {
    // One sign-in; every scene below starts from that cookie with an empty localStorage (no consent granted).
    const auth = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
    const authPage = await auth.newPage()
    await authPage.goto(`${base}/app`)
    await authPage.waitForURL((url) => url.pathname === '/login', { timeout: 15_000 })
    await login(authPage)
    await authPage.waitForURL((url) => url.pathname === '/app', { timeout: 15_000 })
    token = await tokenFromContext(auth)
    check('signed in on the web host', token.length === 64, `token ${token.length}`)
    freshState = await auth.storageState()
    await auth.close()

    /* ---------- locale parity: every locale carries the sandbox keys ---------- */
    await section('locales', async () => {
      const read = (lang) => JSON.parse(readFileSync(join(repoDir, 'apps', 'companion', 'overlay', 'i18n', 'locales', lang, 'selfhosted.json'), 'utf8')).sandbox
      const en = read('en')
      const keys = Object.keys(en).sort()
      check('sandbox locale keys exist in English', keys.length >= 9, `keys=${keys.join(',')}`)
      for (const lang of LANGUAGES) {
        const table = read(lang)
        const missing = keys.filter((k) => typeof table[k] !== 'string' || !table[k].trim())
        const placeholders = String(table.consentTitle ?? '').includes('{lang}')
          && String(table.consentBody ?? '').includes('{lang}')
          && String(table.consentBody ?? '').includes('{source}')
          && String(table.consentDeniedTitle ?? '').includes('{lang}')
        check(`locale ${lang}: every sandbox key is translated with its placeholders`, missing.length === 0 && placeholders, missing.join('|'))
      }
    })

    /* ---------- standalone /sandbox: consent before any CDN request, deny, allow + persistence ---------- */
    await section('sandbox page', async () => {
      const { context, page, bucket, cdn } = await newScene(freshState, { tag: 'sandbox' })
      try {
        await page.goto(`${base}/sandbox?lang=python`)
        const pyConsent = runtimeGroup(page, 'Download the Python runtime?')
        await pyConsent.waitFor({ timeout: 20_000 })
        await settle(page)
        const card = await pyConsent.innerText()
        check('consent: the Python prompt names the language, the CDN and the size', card.includes('Download the Python runtime?') && card.includes(CDN_HOST) && card.includes('Downloads about 10 MB the first time.'))
        check('consent: both choices are offered', await pyConsent.getByRole('button', { name: 'Allow download' }).isVisible() && await pyConsent.getByRole('button', { name: 'Not now' }).isVisible())
        check('consent: zero CDN requests before the learner allows it', cdn() === 0, `cdn=${cdnHits(bucket).join(' ')}`)
        check('consent: nothing is remembered in storage before a choice', (await consentKey('python', page)) === null)
        await shot(page, '01-sandbox-python-consent')

        await pyConsent.getByRole('button', { name: 'Not now' }).click()
        const pyDeclined = runtimeGroup(page, "The Python runtime wasn't downloaded.")
        await pyDeclined.waitFor({ timeout: 5000 })
        await settle(page, 400)
        check('deny: explains nothing was downloaded and leaves storage empty', (await pyDeclined.innerText()).includes("You can keep coding; allow the download whenever you're ready.") && (await consentKey('python', page)) === null)
        check('deny: does not download anything', cdn() === 0, `cdn=${cdnHits(bucket).length}`)
        await shot(page, '02-sandbox-python-declined')

        await page.getByRole('button', { name: /^Run/ }).click()
        await runtimeGroup(page, 'Download the Python runtime?').waitFor({ timeout: 5000 })
        await settle(page, 400)
        check('deny: pressing Run asks again instead of downloading', await page.getByRole('button', { name: 'Allow download' }).isVisible() && cdn() === 0, `cdn=${cdnHits(bucket).length}`)

        await page.getByRole('button', { name: 'Allow download' }).click()
        await waitRuntimeWord(page, 'Python', 'ready')
        check('allow: the runtime is fetched from the CDN as a result of the choice', cdn() > 0, `requests=${cdnHits(bucket).length} first=${cdnHits(bucket)[0] ?? ''}`)
        check('allow: the grant is stored for python', (await consentKey('python', page)) === 'granted', `stored=${await consentKey('python', page)}`)
        await page.getByRole('button', { name: /^Run/ }).waitFor({ timeout: 10_000 })
        await page.getByRole('button', { name: /^Run/ }).click()
        await page.getByText('Hello from Python', { exact: true }).waitFor({ timeout: 20_000 })
        check('allow: the Python runtime runs the starter program', true)
        await shot(page, '03-sandbox-python-ready')

        const cdnBeforeReload = cdn()
        await page.reload()
        await page.getByRole('button', { name: /^Run/ }).waitFor({ timeout: 20_000 })
        await settle(page, 500)
        check('persisted: a reload does not ask for python again', (await runtimeGroup(page, 'Download the Python runtime?').count()) === 0 && (await page.getByRole('button', { name: 'Allow download' }).count()) === 0)
        await waitRuntimeWord(page, 'Python', 'ready')
        check('persisted: the runtime warms without a new prompt after a reload', cdn() >= cdnBeforeReload)
        await page.getByRole('button', { name: /^Run/ }).click()
        await page.getByText('Hello from Python', { exact: true }).waitFor({ timeout: 20_000 })
        check('persisted: Python still runs after the reload', true)

        // SQL asks on its own, separately from Python.
        await page.getByRole('tab', { name: 'SQL' }).click()
        const sqlConsent = runtimeGroup(page, 'Download the SQL runtime?')
        await sqlConsent.waitFor({ timeout: 10_000 })
        await settle(page, 500)
        const cdnAtSqlAsk = cdn()
        check('sql: asks separately and names its small runtime', (await sqlConsent.innerText()).includes('Downloads a small runtime the first time.') && cdn() === cdnAtSqlAsk)
        await shot(page, '04-sandbox-sql-consent')
        await sqlConsent.getByRole('button', { name: 'Not now' }).click()
        await runtimeGroup(page, "The SQL runtime wasn't downloaded.").waitFor({ timeout: 5000 })
        await page.getByRole('button', { name: /^Run/ }).click()
        await runtimeGroup(page, 'Download the SQL runtime?').waitFor({ timeout: 5000 })
        check('sql: denying leaves python granted but sql not', (await consentKey('python', page)) === 'granted' && (await consentKey('sql', page)) === null)
        await page.getByRole('button', { name: 'Allow download' }).click()
        await waitRuntimeWord(page, 'SQL', 'ready')
        check('sql: allowing stores the sql grant', (await consentKey('sql', page)) === 'granted' && cdn() > cdnAtSqlAsk)
        await page.getByRole('button', { name: /^Run/ }).click()
        await page.getByRole('table').waitFor({ timeout: 20_000 })
        check('sql: the query runs and renders its result grid', (await page.locator('body').innerText()).includes('ok'))
        await shot(page, '05-sandbox-sql-ready')

        // Python is still granted after switching back.
        await page.getByRole('tab', { name: 'Python' }).click()
        await settle(page, 400)
        check('per language: switching back to python does not ask again', (await runtimeGroup(page, 'Download the Python runtime?').count()) === 0)

        // JavaScript ships with the app and HTML needs no runtime: neither asks, neither touches the CDN.
        const cdnBeforeJsHtml = cdn()
        await page.getByRole('tab', { name: 'JavaScript' }).click()
        await settle(page, 500)
        check('javascript: never asks for permission', (await page.getByText(/^Download the JavaScript runtime\?$/).count()) === 0 && (await page.getByRole('button', { name: 'Allow download' }).count()) === 0)
        await page.getByRole('button', { name: /^Run/ }).click()
        await page.getByText('Hello from JavaScript', { exact: true }).waitFor({ timeout: 20_000 }).catch(async () => {
          console.log(`INFO javascript run output: ${(await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(-200)}`)
        })
        check('javascript: runs without any CDN request', cdn() === cdnBeforeJsHtml, `newCdn=${cdn() - cdnBeforeJsHtml}`)

        await page.getByRole('tab', { name: 'HTML' }).click()
        await settle(page, 500)
        check('html: never asks for permission', (await page.getByText(/^Download the HTML runtime\?$/).count()) === 0 && (await page.getByRole('button', { name: 'Allow download' }).count()) === 0)
        await page.getByRole('button', { name: /^Run/ }).click()
        await page.locator('iframe').first().waitFor({ timeout: 15_000 })
        check('html: runs without any CDN request and shows its preview', cdn() === cdnBeforeJsHtml, `newCdn=${cdn() - cdnBeforeJsHtml}`)
        await shot(page, '06-sandbox-html')

        check('sandbox page: no external host besides the CDN it was allowed to use', allowedExternal(bucket).length === 0, allowedExternal(bucket).slice(0, 4).join(' '))
        check('sandbox page: no page errors', errorsOnPage.filter((e) => e.startsWith('sandbox:')).length === 0, errorsOnPage.filter((e) => e.startsWith('sandbox:')).slice(0, 3).join(' | '))
      } finally {
        await context.close()
      }
    })

    /* ---------- blocked CDN: explains why, offers Retry, recovers ---------- */
    await section('blocked CDN', async () => {
      const { context, page } = await newScene(freshState, { tag: 'blocked' })
      try {
        await context.route(`**/${CDN_HOST}/**`, (route) => route.abort())
        await page.goto(`${base}/sandbox?lang=python`)
        await runtimeGroup(page, 'Download the Python runtime?').waitFor({ timeout: 20_000 })
        await page.getByRole('button', { name: 'Allow download' }).click()
        await page.locator('p').filter({ hasText: 'The Python runtime could not be loaded.' }).first().waitFor({ timeout: 60_000 })
        const text = await page.locator('body').innerText()
        check('blocked CDN: says the runtime could not be loaded and gives the reason', text.includes('The Python runtime could not be loaded.') && /Could not load Pyodide/i.test(text), text.match(/Could not load Pyodide[^\n]*/)?.[0] ?? 'no loader reason')
        check('blocked CDN: offers Retry', await page.getByRole('button', { name: 'Try again' }).first().isVisible())
        check('blocked CDN: the header shows the runtime unavailable', (await runtimeWord(page, 'Python')).toLowerCase() === 'unavailable', await runtimeWord(page, 'Python'))
        await shot(page, '07-sandbox-blocked')
        await context.unroute(`**/${CDN_HOST}/**`)
        await page.getByRole('button', { name: 'Try again' }).first().click()
        await waitRuntimeWord(page, 'Python', 'ready')
        await page.getByRole('button', { name: /^Run/ }).click()
        await page.getByText('Hello from Python', { exact: true }).waitFor({ timeout: 20_000 })
        check('blocked CDN: Retry recovers once the CDN is reachable again', true)
      } finally {
        await context.close()
      }
    })

    /* ---------- offline: its own sentence, then Retry recovers ---------- */
    await section('offline', async () => {
      const { context, page } = await newScene(freshState, { tag: 'offline' })
      try {
        await page.goto(`${base}/sandbox?lang=python`)
        await runtimeGroup(page, 'Download the Python runtime?').waitFor({ timeout: 20_000 })
        await context.setOffline(true)
        await page.waitForFunction(() => navigator.onLine === false, null, { timeout: 5000 }).catch(() => undefined)
        const offlineAtClick = await page.evaluate(() => navigator.onLine)
        await page.getByRole('button', { name: 'Allow download' }).click()
        // The worker wait has its own 60s budget, so a blocked network can surface through that path.
        await page.locator('p').filter({ hasText: 'The Python runtime could not be loaded.' }).first().waitFor({ timeout: 100_000 }).catch(async () => {
          console.log(`INFO offline body after wait: ${(await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(-400)}`)
        })
        const text = await page.locator('body').innerText()
        check('offline: says the browser is offline and offers Retry', offlineAtClick === false && text.includes('You appear to be offline. Reconnect and try again.') && await page.getByRole('button', { name: 'Try again' }).first().isVisible(), `onLine=${offlineAtClick}`)
        await shot(page, '08-sandbox-offline')
        await context.setOffline(false)
        await page.getByRole('button', { name: 'Try again' }).first().click()
        await waitRuntimeWord(page, 'Python', 'ready')
        check('offline: Retry recovers once the connection is back', true)
      } finally {
        await context.setOffline(false).catch(() => undefined)
        await context.close()
      }
    })

    /* ---------- no Web Workers: unsupported, not a permission prompt ---------- */
    await section('unsupported', async () => {
      const { context, page, cdn } = await newScene(freshState, {
        tag: 'noworker',
        initScript: () => { Object.defineProperty(window, 'Worker', { value: undefined, configurable: true }) },
      })
      try {
        await page.goto(`${base}/sandbox?lang=python`)
        await page.locator('p').filter({ hasText: "This browser can't run the code sandbox because Web Workers are unavailable." }).first().waitFor({ timeout: 20_000 })
        await settle(page, 400)
        check('unsupported: explains the missing Web Workers instead of asking for consent', (await runtimeGroup(page, 'Download the Python runtime?').count()) === 0 && cdn() === 0)
        check('unsupported: Run is disabled', await page.getByRole('button', { name: /^Run/ }).isDisabled())
        await shot(page, '09-sandbox-unsupported')
      } finally {
        await context.close()
      }
    })

    /* ---------- Spanish locale renders the consent copy ---------- */
    await section('locale es', async () => {
      // The account's saved locale is the first source the interface language picks, so switch it for this check.
      const setLocale = (locale) => api('PATCH', '/auth/profile', { body: { locale } })
      const { context, page, cdn } = await newScene(freshState, { locale: 'es-ES', tag: 'es' })
      try {
        const switched = await setLocale('es')
        check('locale es: the account locale can be switched to Spanish', switched.status < 300)
        await page.goto(`${base}/sandbox?lang=python`)
        const esConsent = runtimeGroup(page, '¿Descargar el entorno Python?')
        await esConsent.waitFor({ timeout: 20_000 })
        const card = await esConsent.innerText()
        check('locale es: the consent prompt is translated', card.includes('cdn.jsdelivr.net') && await esConsent.getByRole('button', { name: 'Permitir descarga' }).isVisible() && await esConsent.getByRole('button', { name: 'Ahora no' }).isVisible(), `lang=${await page.evaluate(() => document.documentElement.lang)}`)
        check('locale es: still zero CDN requests before consent', cdn() === 0)
        await shot(page, '10-sandbox-es-consent')
      } finally {
        await setLocale('en').catch(() => undefined)
        await context.close()
      }
    })

    /* ---------- seed one lesson with code exercises for the lesson / workspace surfaces ---------- */
    await section('seed lessons', async () => {
      const added = await api('POST', '/credentials', { body: { provider: 'deepseek', key: FAKE_KEY } })
      check('fake provider credential stored', added.status === 201)
      const cleared = await api('DELETE', '/companion/samples')
      check('starter samples removed', cleared.status < 300)
      const created = await api('POST', '/companion/courses', { body: {
        proposal: {
          title: 'Italian to B1', kind: 'self', summary: 'You will hold a conversation in Italian.',
          finish: { kind: 'none', label: null, date: null }, minutes_per_week: 150,
          units: [{ title: 'Unit 1', topics: ['Assessment lab', 'Giving directions', 'Ordering food'].map((title) => ({ title, summary: `About ${title}.` })) }],
          deadlines: [],
        },
      } })
      check('seeded the course', created.status === 201, `status=${created.status}`)
      seeded.subjectId = created.json.data.subject_id
      const topics = (await api('GET', '/companion/topics')).json.data.filter((t) => t.subject_id === seeded.subjectId && t.parent_id)
      for (const title of ['Assessment lab', 'Giving directions']) {
        const topic = topics.find((t) => t.title === title)
        const bridge = await post(`/companion/topics/${topic.id}/lesson`, undefined)
        seeded.nodes[title] = { courseId: bridge.course_id, nodeId: bridge.node_id }
        const exp = await api('POST', `/courses/${bridge.course_id}/expand`, { body: { node_ids: [bridge.node_id] } })
        if (exp.status !== 202) throw new Error(`expand ${title} -> ${exp.status}`)
      }
      for (const title of ['Assessment lab', 'Giving directions']) {
        const node = await until(async () => {
          const got = data(await api('GET', `/nodes/${seeded.nodes[title].nodeId}`))
          return got?.status === 'ready' || got?.status === 'failed' ? got : null
        }, 30_000, 250)
        check(`lesson generated for ${title}`, node.status === 'ready', `status=${node.status} blocks=${node.blocks?.length} assessments=${node.assessments?.length}`)
      }
      const directions = data(await api('GET', `/nodes/${seeded.nodes['Giving directions'].nodeId}`))
      const py = directions.blocks.find((b) => b.type === 'code')
      check('the lesson carries the Python code exercise for the consent surface', py?.payload?.language === 'python' && directions.assessments.some((a) => a.kind === 'code'))
    })

    /* ---------- lesson code exercise: focus asks, never downloads; deny; Run re-asks; allow runs ---------- */
    await section('lesson code exercise', async () => {
      const { context, page, bucket, cdn } = await newScene(freshState, { tag: 'lesson' })
      try {
        await page.goto(`${base}/app/courses/${seeded.subjectId}?open=lesson:${seeded.nodes['Giving directions'].nodeId}`)
        await page.getByText('Return the sum.').first().waitFor({ timeout: 30_000 })
        const card = page.locator('.lesson-section').filter({ hasText: 'Return the sum.' }).first()
        await card.scrollIntoViewIfNeeded()
        await settle(page, 600)
        check('lesson: the Python exercise starts cold with no consent card and no CDN request', (await runtimeGroup(page, 'Download the Python runtime?').count()) === 0 && cdn() === 0, `cdn=${cdnHits(bucket).length}`)

        // Focusing the editor is intent, not permission: it must ask, not download.
        await card.locator('.cm-content').first().click()
        await runtimeGroup(page, 'Download the Python runtime?').waitFor({ timeout: 8000 })
        await settle(page, 600)
        check('lesson: focusing the editor asks before downloading anything', cdn() === 0, `cdn=${cdnHits(bucket).length}`)
        await shot(page, '11-lesson-python-consent')

        await card.getByRole('button', { name: 'Not now' }).click()
        await runtimeGroup(page, "The Python runtime wasn't downloaded.").waitFor({ timeout: 5000 })
        await settle(page, 400)
        check('lesson: Not now downloads nothing and stores no grant', cdn() === 0 && (await consentKey('python', page)) === null)
        check('lesson: the editor still stays usable after Not now', await card.locator('.cm-content').first().isVisible())

        await card.getByRole('button', { name: /^Run/ }).click()
        await runtimeGroup(page, 'Download the Python runtime?').waitFor({ timeout: 5000 })
        await settle(page, 400)
        check('lesson: Run asks again after Not now, still without downloading', cdn() === 0, `cdn=${cdnHits(bucket).length}`)

        await card.getByRole('button', { name: 'Allow download' }).click()
        await card.getByText(/1\/1 passing/).first().waitFor({ timeout: 120_000 })
        check('lesson: Allow downloads, runs the Python check and reports 1/1 passing', cdn() > 0 && (await consentKey('python', page)) === 'granted', `cdnRequests=${cdnHits(bucket).length}`)
        await shot(page, '12-lesson-python-passing')

        // The workspace sandbox tab opened from the same exercise is gated too.
        await card.getByRole('button', { name: /Open in sandbox/ }).click()
        await page.getByRole('tab', { name: /Sandbox/ }).waitFor({ timeout: 10_000 })
        await settle(page, 500)
        const cdnAtTab = cdn()
        check('workspace tab: opens with python already granted and asks nothing', (await runtimeGroup(page, 'Download the Python runtime?').count()) === 0)
        // Switch to SQL: it was never granted, so the tab must ask before fetching.
        await page.getByRole('tab', { name: 'SQL' }).click()
        await runtimeGroup(page, 'Download the SQL runtime?').waitFor({ timeout: 8000 })
        await settle(page, 500)
        check('workspace tab: SQL asks before downloading anything', cdn() === cdnAtTab, `newCdn=${cdn() - cdnAtTab}`)
        await shot(page, '13-workspace-tab-sql-consent')
        await page.getByRole('button', { name: 'Not now' }).click()
        await runtimeGroup(page, "The SQL runtime wasn't downloaded.").waitFor({ timeout: 5000 })
        await page.getByRole('button', { name: /^Run/ }).click()
        await runtimeGroup(page, 'Download the SQL runtime?').waitFor({ timeout: 5000 })
        check('workspace tab: Not now then Run asks again', cdn() === cdnAtTab)
        await page.getByRole('button', { name: 'Allow download' }).click()
        await waitRuntimeWord(page, 'SQL', 'ready')
        check('workspace tab: Allow stores the sql grant and downloads', (await consentKey('sql', page)) === 'granted' && cdn() > cdnAtTab)

        check('lesson and workspace tab: no external host besides the allowed CDN', allowedExternal(bucket).length === 0, allowedExternal(bucket).slice(0, 4).join(' '))
      } finally {
        await context.close()
      }
    })

    /* ---------- the JavaScript exercise never asks, and the page code block has its own modal gate ---------- */
    await section('page code block', async () => {
      const item = await post('/companion/items', { id: uuid(), kind: 'page', source: 'made', title: 'D-9 code page' })
      const { context, page, bucket, cdn } = await newScene(freshState, { tag: 'page' })
      try {
        await page.goto(`${base}/app/notes/${item.id}`)
        const editor = page.locator('.ProseMirror').first()
        await editor.waitFor({ timeout: 20_000 })
        await editor.click()
        await page.keyboard.type('```python')
        await page.keyboard.press('Space')
        const codeBlock = page.locator('.pg-code').first()
        await codeBlock.waitFor({ timeout: 8000 })
        await page.keyboard.type('print("hi from page")')
        await settle(page, 300)

        const langValue = await page.getByRole('combobox', { name: 'Language' }).inputValue().catch(() => 'missing')
        check('page: the code block is Python with no consent prompt until Run', langValue === 'python' && (await page.getByRole('dialog').count()) === 0 && cdn() === 0, `lang=${langValue} dialog=${await page.getByRole('dialog').count()} cdn=${cdn()} body=${langValue === 'python' ? '' : (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(-200)}`)

        await codeBlock.getByRole('button', { name: /^Run/ }).click()
        const dialog = page.getByRole('dialog')
        await dialog.waitFor({ timeout: 8000 })
        const dialogText = await dialog.innerText()
        check('page: Run opens the consent dialog naming the CDN and size', dialogText.includes('Download the Python runtime?') && dialogText.includes(CDN_HOST) && dialogText.includes('Downloads about 10 MB the first time.'))
        check('page: Not now is the default focus', (await page.evaluate(() => document.activeElement?.textContent?.trim())) === 'Not now', await page.evaluate(() => document.activeElement?.textContent?.trim()))
        check('page: opening the dialog fetches nothing', cdn() === 0, `cdn=${cdnHits(bucket).length}`)
        await shot(page, '14-page-consent-dialog')

        // Escape dismisses the dialog and counts as "not now".
        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'detached', timeout: 5000 })
        await page.getByText("The Python runtime wasn't downloaded.").waitFor({ timeout: 5000 })
        await settle(page, 400)
        check('page: dismissing the dialog is a decline and downloads nothing', cdn() === 0 && (await consentKey('python', page)) === null)

        await codeBlock.getByRole('button', { name: /^Run/ }).click()
        await dialog.waitFor({ timeout: 5000 })
        await dialog.getByRole('button', { name: 'Allow download' }).click()
        await page.locator('.pg-code-out').getByText('hi from page').waitFor({ timeout: 120_000 })
        check('page: Allow downloads, runs the block and stores the python grant', cdn() > 0 && (await consentKey('python', page)) === 'granted')
        await shot(page, '15-page-python-output')

        // JavaScript on a page never opens the dialog.
        await page.getByRole('combobox', { name: 'Language' }).selectOption('javascript')
        const cdnBeforeJs = cdn()
        await codeBlock.getByRole('button', { name: /^Run/ }).click()
        await page.locator('.pg-code-out').waitFor({ timeout: 20_000 }).catch(async () => {
          console.log(`INFO page JS output: ${(await page.locator('.pg-code-out').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)}`)
        })
        check('page: JavaScript never opens the consent dialog', (await page.getByRole('dialog').count()) === 0 && cdn() === cdnBeforeJs, `newCdn=${cdn() - cdnBeforeJs}`)

        check('page: no external host besides the allowed CDN', allowedExternal(bucket).length === 0, allowedExternal(bucket).slice(0, 4).join(' '))
      } finally {
        await context.close()
      }
    })

    /* ---------- the JS exercise in the other lesson never shows a consent card ---------- */
    await section('javascript exercise', async () => {
      const { context, page, cdn } = await newScene(freshState, { tag: 'jslesson' })
      try {
        await page.goto(`${base}/app/courses/${seeded.subjectId}?open=lesson:${seeded.nodes['Assessment lab'].nodeId}`)
        await page.getByText('Return the sum.').first().waitFor({ timeout: 30_000 })
        const card = page.locator('.lesson-section').filter({ hasText: 'Return the sum.' }).first()
        await card.scrollIntoViewIfNeeded()
        await card.locator('.cm-content').first().click()
        await settle(page, 800)
        const body = await page.locator('body').innerText()
        check('javascript exercise: never asks for consent on focus', !/Download the JavaScript runtime\?/.test(body) && (await page.getByRole('button', { name: 'Allow download' }).count()) === 0)
        await card.getByRole('button', { name: /^Run/ }).click()
        await settle(page, 1500)
        check('javascript exercise: never asks for consent on Run and makes no CDN request', (await page.getByRole('button', { name: 'Allow download' }).count()) === 0 && cdn() === 0, `cdn=${cdn()}`)
      } finally {
        await context.close()
      }
    })

    /* ---------- cross-cutting ---------- */
    await section('cross-cutting', async () => {
      const hosts = existsSync(hostsLog) ? [...new Set(readFileSync(hostsLog, 'utf8').split('\n').filter(Boolean))] : []
      check('the host process never reached bilimind.com or an unexpected host', !hosts.some((h) => /bilimind\.com$/i.test(h)) && hosts.every((h) => h === 'api.deepseek.com' || h === 'openrouter.ai' || h === '127.0.0.1'), hosts.join(','))
      const external = [...externalBuckets.values()].flat()
      check('the browser never reached bilimind.com', !external.some((raw) => { try { return /bilimind\.com$/i.test(new URL(raw).hostname) } catch { return false } }), external.slice(0, 3).join(' '))
      check('the browser only reached the instance and cdn.jsdelivr.net (after consent)', external.every((raw) => { try { return new URL(raw).hostname === CDN_HOST || new URL(raw).origin === new URL(base).origin } catch { return false } }), [...new Set(external.map((raw) => { try { return new URL(raw).hostname } catch { return raw } }))].join(','))
      check('no page errors across the consent pass', errorsOnPage.length === 0, errorsOnPage.slice(0, 3).join(' | '))
      if (consoleErrors.length) console.log(`INFO console errors seen: ${consoleErrors.length} (${[...new Set(consoleErrors)].slice(0, 4).join(' | ')})`)
    })
  }
} catch (error) {
  failed++
  console.log(`FAIL e2e-d9-consent run threw: ${error instanceof Error ? error.stack : String(error)}`)
} finally {
  if (browser) await Promise.race([browser.close().catch(() => undefined), new Promise((r) => setTimeout(r, 5000))])
  await Promise.race([stopHost(), new Promise((r) => setTimeout(r, 6000))])
  await Promise.race([closeProvider(), new Promise((r) => setTimeout(r, 3000))])
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* temp dir */ }
}

if (!skipped) console.log(`e2e-d9-consent: ${failed === 0 ? 'all checks passed' : `${failed} check(s) failed`}`)
process.exit(skipped ? 0 : failed === 0 ? 0 : 1)
