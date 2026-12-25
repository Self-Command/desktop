// Browser end-to-end check of the M2 acceptance B non-chat AI entries (DEV-49, AC-AI-01 R-1) on the built
// self-hosted web host: Today's Ask box and plan suggestions, Notes' AI actions ("What did I miss?", the dock),
// the board's "Map the topics", Check question generation and marking, the search palette's "Ask Bili" row,
// and the Settings AI key / Spending screens.
//
// Runs the real apps/web/dist/main.cjs with the built SPA, a local OpenAI-compatible fake provider (no money, no
// network), and a real Chromium-based browser. Same harness as e2e-m2-chat.mjs: a preload shim redirects
// api.deepseek.com / openrouter.ai to the fake provider and logs every host the host process tries to reach; the
// browser records every request whose origin is not the instance. Every non-chat flow asserts that the provider was
// really called and that its result reached the screen.
//
// Prerequisites (same as e2e-m1 / CI web smoke):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-m2-nonchat-ai.mjs
// Env: M2_EVIDENCE_DIR (default docs/qa/m2-b-evidence) for screenshots; M2_SCREENSHOTS=0 to skip them.
// Needs a Chrome/Edge binary (or a Playwright-managed Chromium); when none is found the run reports SKIP and
// exits 0, so the script can sit next to the node-only suites without failing a browserless machine.
// Under CI (CI=true) or with BILIMIND_E2E_STRICT=1, a skipped browser run fails instead of passing silently.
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
const evidenceDir = process.env.M2_EVIDENCE_DIR || join(repoDir, 'docs', 'qa', 'm2-b-evidence')
const screenshots = process.env.M2_SCREENSHOTS !== '0'
const PASSWORD = 'e2e password 2026!'
const FAKE_KEY = `sk-${'q'.repeat(20)}wxyz`
const dir = mkdtempSync(join(tmpdir(), 'bm-web-m2b-r1-'))
const hostsLog = join(dir, 'hosts.log')

let failed = 0
let skipped = false
const strict = process.env.BILIMIND_E2E_STRICT === '1' || process.env.CI === 'true'
function check(name, ok, extra = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? `  ${extra}` : ''}`)
}
function shot(page, name) {
  if (!screenshots) return Promise.resolve()
  try { mkdirSync(evidenceDir, { recursive: true }) } catch { /* evidence is best effort */ }
  return page.screenshot({ path: join(evidenceDir, `${name}.png`), animations: 'disabled' }).catch(() => undefined)
}

const requireFromCompanion = createRequire(join(webDir, '..', 'companion', 'package.json'))
let chromium
try {
  ;({ chromium } = requireFromCompanion('playwright-core'))
} catch (error) {
  console.log(`SKIP playwright-core is not installed: ${error instanceof Error ? error.message : error}`)
  skipped = true
}

/* ---------- fake provider (OpenAI-compatible, streaming + JSON) ---------- */

const requests = []
const consoleErrors = []
const errorsOnPage = []
const failedResponses = []

function wholeOf(reqOrBody) {
  const msgs = reqOrBody?.body?.messages ?? reqOrBody?.messages ?? []
  return msgs.map((m) => String(m.content ?? '')).join('\n')
}
const inPieces = (text, size = 16) => text.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? []
const lastUserOf = (body) => {
  const msgs = body.messages ?? []
  return String(msgs[msgs.length - 1]?.content ?? '')
}

/** What kind of model call this request is, from the system prompt the server sends. */
function kindOf(body) {
  const system = String(body.messages?.[0]?.content ?? '')
  if (system.startsWith('You help a university student check their lecture notes')) return 'gaps'
  if (system.startsWith('You draw a revision mind map of a university course')) return 'map'
  if (system.startsWith('You write a check for one learner')) return 'check_write'
  if (system.startsWith('You mark one answer a learner gave from memory')) return 'check_grade'
  if (system.startsWith('You read one thing a university student received')) return 'signals'
  if (system.startsWith('You are the lesson writer')) return 'lesson_write'
  if (system.startsWith('You turn what a learner gives you')) return 'proposal'
  if (system.startsWith('You classify one lesson')) return 'classify'
  return 'ask'
}

/** Excerpt blocks the server writes into the gaps and map prompts: `[E1 · Slides]` / `[T1 · Joins and keys]`. */
function excerptsIn(text) {
  const out = []
  let cur = null
  for (const line of text.split('\n')) {
    const m = line.match(/^\[((?:E|T|L)\d+(?:-\d+)?)\s*·\s*(.+?)\]\s*$/)
    if (m) {
      cur = { id: m[1], header: m[2], lines: [] }
      out.push(cur)
      continue
    }
    if (cur) cur.lines.push(line)
  }
  return out.map((e) => ({ id: e.id, header: e.header, text: e.lines.join('\n').trim() }))
}

/** The first sentence of a text, as a quote the server can find in it word for word. */
function firstSentence(text) {
  const flat = text.replace(/\s+/g, ' ').trim()
  const m = flat.match(/^(.{8,220}?[.!?])(?:\s|$)/)
  return (m ? m[1] : flat.slice(0, 120)).trim()
}

function replyFor(body) {
  const kind = kindOf(body)
  const user = lastUserOf(body)
  const whole = wholeOf(body)

  if (kind === 'gaps') {
    const ex = excerptsIn(user)
    // notes-ai's prompt header names a slide or page but not a transcript's second; the recording is named in its title.
    const slides = ex.find((e) => /slides/i.test(e.header)) ?? ex.find((e) => !/recording/i.test(e.header))
    const transcript = ex.find((e) => /recording/i.test(e.header))
    const sources = []
    for (const e of [slides, transcript].filter(Boolean)) sources.push({ excerpt: e.id, quote: firstSentence(e.text) })
    const gaps = sources.length
      ? [{
          title: 'Foreign keys and joins',
          body: 'A foreign key points at another table\'s primary key, and a join matches rows on a shared key.',
          why: 'in the slides and the recording, not in your notes',
          sources,
        }]
      : []
    return { pieces: inPieces(JSON.stringify({ gaps }), 24) }
  }

  if (kind === 'map') {
    const topics = [...user.matchAll(/^## (T\d+) · (.+)$/gm)].map((m) => ({ alias: m[1], title: m[2].trim() }))
    const ex = excerptsIn(user)
    const labels = ['Matching rows on a shared key', 'Removing partial dependencies', 'Atomic values only']
    const ideas = []
    topics.forEach((t, i) => {
      const own = ex.find((e) => e.id === t.alias) ?? ex.find((e) => /^E\d+$/.test(e.id))
      if (!own) return
      const lines = own.text.split('\n').map((s) => s.trim()).filter(Boolean)
      const line = lines.find((l) => l !== t.title) ?? lines.join(' ')
      ideas.push({ topic: t.alias, label: labels[i % labels.length], source: own.id, quote: firstSentence(line) })
    })
    return { pieces: inPieces(JSON.stringify({ ideas }), 24) }
  }

  if (kind === 'check_write') {
    const topics = [...user.matchAll(/^(T\d+) · .+? · ask (\d+)\s*$/gm)].map((m) => ({ alias: m[1], count: Number(m[2]) }))
    const pool = [
      { kind: 'recall', prompt: 'What does an inner join keep?', expected: 'Only the rows that match in both tables.', rubric: ['says only matching rows'] },
      { kind: 'apply', prompt: 'What does a left join keep?', expected: 'Every row of the left table, with nulls where the right has no match.', rubric: ['says all rows of the left table'] },
      { kind: 'why', prompt: 'Why can a join return more rows than either table?', expected: 'Because one row can match several rows in the other table.', rubric: ['says one row can match many'] },
    ]
    const questions = []
    let n = 0
    for (const t of topics) {
      for (let i = 0; i < Math.min(t.count, 4); i++) {
        const q = pool[n % pool.length]
        n++
        questions.push({ topic: t.alias, kind: q.kind, prompt: q.prompt, expected: q.expected, rubric: q.rubric, source: null })
      }
    }
    return { pieces: inPieces(JSON.stringify({ questions }), 40) }
  }

  if (kind === 'check_grade') {
    const block = whole.match(/POINTS A RIGHT ANSWER MAKES\n([\s\S]*?)(?:\n\n|$)/)
    const points = (block?.[1] ?? '').split('\n').map((l) => l.trim()).filter((l) => /^\d+\.\s/.test(l)).length || 1
    const marks = Array.from({ length: points }, (_, i) => ({ point: i + 1, verdict: 'met' }))
    return { pieces: inPieces(JSON.stringify({ points: marks, feedback: 'You said it clearly.', tempting: '' }), 32) }
  }

  if (kind !== 'ask') return { pieces: inPieces('ok') }

  const marker = user.match(/THE QUESTION\n([\s\S]*)$/)
  const q = (marker ? marker[1] : user).trim()
  if (q.includes('NONCHAT-TODAY-ASK')) return { pieces: inPieces('Today asked: a primary key identifies one row in a table.') }
  if (q.includes('Plan my week, around my classes and deadlines.')) return { pieces: inPieces('Plan ready: study joins on Monday and review on Wednesday.') }
  if (q.includes('Help me with Review joins')) return { pieces: inPieces('Start with the ON clause, then check how NULL keys are handled.') }
  if (q.includes('NONCHAT-PALETTE')) return { pieces: inPieces('Joins duplicate rows when the join key is not unique.') }
  if (q.includes('NONCHAT-NOTE-DOCK')) return { pieces: inPieces('These notes cover joins and keys.') }
  return { pieces: inPieces(`Answer to: ${q.slice(0, 60)}`) }
}

const sockets = new Set()
const provider = createServer((req, res) => {
  let raw = ''
  req.on('data', (chunk) => { raw += chunk })
  req.on('end', () => {
    if (!raw) { res.writeHead(404); res.end(); return }
    let body
    try { body = JSON.parse(raw) } catch { res.writeHead(400); res.end(); return }
    requests.push({ body, kind: kindOf(body), authorization: req.headers.authorization })
    const out = replyFor(body)
    if (out.status) {
      res.writeHead(out.status, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'fake failure' } }))
      return
    }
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
        await new Promise((r) => setTimeout(r, out.delayMs ?? 2))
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

/* ---------- host process with the provider redirect ---------- */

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
      BILIMIND_LLM_TIMEOUT_MS: '1500',
      BILIMIND_QA_PROVIDER_URL: providerUrl,
      BILIMIND_QA_HOSTS_LOG: hostsLog,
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
  return { child, base }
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
const waitText = (page, text, timeout = 20_000) => page.getByText(text, { exact: false }).first().waitFor({ timeout })
const tokenFromContext = async (context) => (await context.cookies()).find((c) => c.name === 'bilimind_token')?.value ?? ''
const todayKey = () => {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const daysAgoAt = (days, hour, minutes = 0) => {
  const d = new Date(Date.now() - days * 86_400_000)
  d.setHours(hour, minutes, 0, 0)
  return d.toISOString()
}

let browser
let contextA
let pageA
const external = []
function track(page) {
  page.on('request', (request) => {
    const raw = request.url()
    if (raw.startsWith('data:') || raw.startsWith('blob:')) return
    try { if (new URL(raw).origin !== new URL(base).origin) external.push(raw) } catch { external.push(raw) }
  })
}
function watchPage(page, label) {
  page.on('pageerror', (e) => errorsOnPage.push(`${label}: ${String(e).slice(0, 200)}`))
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`${label}: ${m.text().slice(0, 200)}`) })
  page.on('response', (r) => {
    if (r.status() >= 400) {
      try { failedResponses.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`) } catch { failedResponses.push(`${r.status()} ${r.url()}`) }
    }
  })
}
async function runSection(name, fn) {
  try {
    await fn()
  } catch (error) {
    const message = String(error?.message ?? error).replace(/\s+/g, ' ').slice(0, 500)
    check(`${name} section completed`, false, message)
    try { if (pageA) console.log(`INFO ${name} page text: ${(await pageA.locator('body').innerText()).replace(/\s+/g, ' ').slice(-400)}`) } catch { /* best effort */ }
  }
}

/* ---------- seeded rows ---------- */

const seeded = { subject: '', topicA: '', topicB: '', board: '', page: '', sessionA: '', sessionB: '', ownTask: '' }

/* ---------- the run ---------- */

try {
  if (!skipped) {
    host = await startHost()
    base = host.base
    browser = await launchBrowser()
    if (!browser) skipped = true
  }
  if (!skipped) {
    contextA = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
    pageA = await contextA.newPage()
    track(pageA)
    watchPage(pageA, 'A')
    await pageA.goto(`${base}/app/chat`)
    await pageA.waitForURL((url) => url.pathname === '/login', { timeout: 15_000 })
    await login(pageA)
    await pageA.waitForURL((url) => url.pathname === '/app/chat', { timeout: 15_000 })
    token = await tokenFromContext(contextA)
    check('signed in on the web host', token.length === 64, `token ${token.length}`)

    const added = await api('POST', '/credentials', { body: { provider: 'deepseek', key: FAKE_KEY } })
    check('fake provider credential stored', added.status === 201 && added.json?.data?.last_four === 'wxyz')
    // Start from an empty account so Today's hero state is deterministic (the starter kit would add a sample course).
    const cleared = await api('DELETE', '/companion/samples')
    check('starter samples removed for a deterministic Today', cleared.status < 300, `status=${cleared.status}`)

    const subject = await post('/companion/subjects', { id: uuid(), title: 'Databases', code: 'CS101', format: 'weeks', color: 'c8' })
    const topicA = await post('/companion/topics', { id: uuid(), subject_id: subject.id, title: 'Joins and keys', summary: 'Joins match rows from two tables on a shared key.', position: 0 })
    const board = await post('/companion/items', { id: uuid(), kind: 'board', title: 'Course map board', subject_id: subject.id, source: 'made' })
    Object.assign(seeded, { subject: subject.id, topicA: topicA.id, board: board.id })
    check('seeded course, topic and board', Boolean(seeded.subject && seeded.topicA && seeded.board))

    // -------- R-1: Today — Ask box, hero "Plan my week", plan row "Ask for help" --------
    await runSection('today', async () => {
      await pageA.goto(`${base}/app`)
      const box = pageA.locator('main textarea[aria-label="Ask Bili"]').first()
      await box.waitFor({ timeout: 20_000 })
      await box.fill('NONCHAT-TODAY-ASK: what is a primary key?')
      await shot(pageA, '18-today-ask')
      const before = requests.length
      await box.press('Enter')
      await waitText(pageA, 'Today asked: a primary key identifies one row in a table.', 25_000)
      await pageA.waitForURL(/\/app\/chat\/[0-9a-f-]{36}$/, { timeout: 20_000 })
      const threadId = pageA.url().match(/chat\/([0-9a-f-]{36})$/)?.[1] ?? ''
      const thread = threadId ? data(await api('GET', `/companion/ask/threads/${threadId}`)) : null
      const asked = requests.slice(before).find((r) => r.kind === 'ask' && wholeOf(r.body).includes('NONCHAT-TODAY-ASK: what is a primary key?'))
      check('AC-AI-01 R-1 Today Ask box: sends to the model and opens the answer in a chat', Boolean(asked) && (thread?.messages ?? []).some((m) => m.role === 'assistant' && String(m.text).includes('Today asked')), `thread=${threadId.slice(0, 8)} messages=${thread?.messages?.length ?? 0}`)

      // Hero "Plan my week" — no plan tasks, no deadline, no cards, one school course: the card offers the plan.
      await pageA.goto(`${base}/app`)
      const planWeek = pageA.getByRole('button', { name: 'Plan my week', exact: true }).first()
      await planWeek.waitFor({ timeout: 20_000 })
      const beforePlan = requests.length
      await planWeek.click()
      const drawer = pageA.locator('aside[aria-label="Ask Bili"]').first()
      await drawer.waitFor({ timeout: 15_000 })
      await waitText(pageA, 'Plan ready: study joins on Monday and review on Wednesday.', 25_000)
      const planReq = requests.slice(beforePlan).find((r) => r.kind === 'ask' && wholeOf(r.body).includes('Plan my week, around my classes and deadlines.'))
      check('AC-AI-01 R-1 Today hero "Plan my week": calls the model from the assistant drawer and shows its answer', Boolean(planReq) && (await drawer.innerText()).includes('Plan ready: study joins on Monday'), `kind=${planReq?.kind ?? 'none'}`)
      await shot(pageA, '19-today-plan-my-week')

      // Plan row menu "Ask for help" — an own task carries the menu item.
      const own = await post('/companion/plan-tasks', { id: uuid(), date: todayKey(), kind: 'own', title: 'Review joins', minutes: 20, position: 0, subject_id: null, done_at: null })
      seeded.ownTask = own.id
      await pageA.goto(`${base}/app`)
      await waitText(pageA, 'Review joins', 20_000)
      await pageA.getByRole('button', { name: 'More for Review joins', exact: true }).click()
      const beforeTask = requests.length
      await pageA.getByRole('menuitem', { name: 'Ask for help', exact: true }).click()
      await drawer.waitFor({ timeout: 15_000 })
      await waitText(pageA, 'Start with the ON clause, then check how NULL keys are handled.', 25_000)
      const taskReq = requests.slice(beforeTask).find((r) => r.kind === 'ask' && wholeOf(r.body).includes('Help me with Review joins'))
      check('AC-AI-01 R-1 Today plan row "Ask for help": calls the model and shows its answer in the assistant', Boolean(taskReq) && (await drawer.innerText()).includes('Start with the ON clause'), `kind=${taskReq?.kind ?? 'none'}`)
      await shot(pageA, '20-today-plan-ask')
    })

    // -------- R-1: command palette — "Ask Bili: …" opens a chat with the question sent --------
    // Ctrl+K opens the global search (DEV-97 R7); the companion's quick-launch palette lives on `/`.
    await runSection('palette', async () => {
      await pageA.goto(`${base}/app`)
      await pageA.locator('main textarea[aria-label="Ask Bili"]').first().waitFor({ timeout: 20_000 })
      await pageA.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
      await pageA.keyboard.press('/')
      const field = pageA.locator('input[role="combobox"]').first()
      await field.waitFor({ timeout: 10_000 })
      await field.fill('NONCHAT-PALETTE: why do joins duplicate rows?')
      const askRow = pageA.getByRole('option', { name: /Ask Bili: “NONCHAT-PALETTE: why do joins duplicate rows\?”/ }).first()
      await askRow.waitFor({ timeout: 10_000 })
      await shot(pageA, '21-palette-ask')
      const before = requests.length
      await askRow.click()
      await waitText(pageA, 'Joins duplicate rows when the join key is not unique.', 25_000)
      await pageA.waitForURL(/\/app\/chat\/[0-9a-f-]{36}$/, { timeout: 20_000 })
      const asked = requests.slice(before).find((r) => r.kind === 'ask' && wholeOf(r.body).includes('NONCHAT-PALETTE: why do joins duplicate rows?'))
      check('AC-AI-01 R-1 palette "Ask Bili": calls the model and opens the answer in a chat', Boolean(asked), `kind=${asked?.kind ?? 'none'}`)
    })

    // -------- R-1: board — "Map the topics" calls the map endpoint and writes the map onto the board --------
    await runSection('board', async () => {
      await pageA.goto(`${base}/app/notes/${seeded.board}`)
      const mapBtn = pageA.getByRole('button', { name: 'Map the topics' }).first()
      await mapBtn.waitFor({ timeout: 25_000 })
      await mapBtn.click()
      const popover = pageA.getByRole('dialog', { name: 'Map the topics' })
      await popover.waitFor({ timeout: 10_000 })
      const before = requests.length
      await popover.locator('[data-act="map-course"]').click()
      await waitText(pageA, 'Mapped Databases', 25_000)
      const mapReq = requests.slice(before).find((r) => r.kind === 'map')
      const popText = await popover.innerText()
      const docAfter = await until(async () => {
        const doc = data(await api('GET', `/companion/items/${seeded.board}/doc`))
        return (doc?.updates?.length ?? 0) > 0 ? doc : null
      }, 12_000, 300).catch(() => null)
      check('AC-AI-01 R-1 board "Map the topics": calls the model (map endpoint) and lays the map on the board', Boolean(mapReq) && popText.includes('Mapped Databases') && (await popover.locator('[data-act="undo-map"]').count()) > 0, `ideas=${mapReq ? 'asked' : 'none'} summary=${popText.replace(/\s+/g, ' ').slice(0, 90)}`)
      check('AC-AI-01 R-1 board map is saved to the board document', Boolean(docAfter), `doc updates=${docAfter?.updates?.length ?? 0}`)
      await shot(pageA, '22-board-map-topics')
    })

    // -------- seed class material + a studied topic for Notes' gaps and Check --------
    const sessionA = await post('/companion/sessions', { id: uuid(), subject_id: seeded.subject, title: 'Lecture 8', starts_at: daysAgoAt(2, 10), ends_at: daysAgoAt(2, 12), topic_id: seeded.topicA })
    seeded.sessionA = sessionA.id
    const slides = await post('/companion/items', { id: uuid(), kind: 'file', title: 'Joins slides', subject_id: seeded.subject, topic_id: seeded.topicA, session_id: sessionA.id, source: 'moodle', preview: 'A foreign key references a primary key in another table. A join matches rows on a shared key.' })
    const recording = await post('/companion/items', { id: uuid(), kind: 'recording', title: 'Lecture 8 recording', subject_id: seeded.subject, topic_id: seeded.topicA, session_id: sessionA.id, source: 'moodle', meta: { transcript: [{ start: 47, text: 'A join combines rows from two tables on a shared key.' }, { start: 130, text: 'The primary key uniquely identifies each row of a table.' }] } })
    const page = await post('/companion/items', { id: uuid(), kind: 'page', title: 'Lecture 8 notes', subject_id: seeded.subject, topic_id: seeded.topicA, session_id: sessionA.id, source: 'made', preview: 'My notes from the joins lecture.' })
    seeded.page = page.id
    // A second topic learnt only through a class two days ago: due for a cold check (never touched since).
    const topicB = await post('/companion/topics', { id: uuid(), subject_id: seeded.subject, title: 'Normalisation', summary: 'Normalisation removes partial dependencies.', position: 1 })
    seeded.topicB = topicB.id
    const sessionB = await post('/companion/sessions', { id: uuid(), subject_id: seeded.subject, title: 'Lecture 9', starts_at: daysAgoAt(2, 14), ends_at: daysAgoAt(2, 16), topic_id: topicB.id })
    seeded.sessionB = sessionB.id
    check('seeded class material (slides, transcript recording, page) and a due topic', Boolean(seeded.page && slides.id && recording.id && seeded.topicB))

    // -------- R-1: Notes — "What did I miss?" (gaps) and the dock's Ask Bili --------
    await runSection('notes', async () => {
      await pageA.goto(`${base}/app/notes/${seeded.page}`)
      await pageA.locator('.ProseMirror').first().waitFor({ timeout: 25_000 })
      const missBtn = pageA.getByRole('button', { name: 'What did I miss?' }).first()
      await missBtn.waitFor({ timeout: 20_000 })
      const before = requests.length
      await missBtn.click()
      await waitText(pageA, 'Foreign keys and joins', 25_000)
      const gapReq = requests.slice(before).find((r) => r.kind === 'gaps')
      const panel = pageA.locator('section.pg-gaps').first()
      const panelText = await panel.innerText()
      check('AC-AI-01 R-1 Notes "What did I miss?": calls the model (gaps endpoint) and lists the gap with its sources', Boolean(gapReq) && panelText.includes('Foreign keys and joins') && panelText.includes('Joins slides') && panelText.includes('0:47'), `gap=${gapReq ? 'asked' : 'none'} sources=${panelText.includes('Joins slides')}/${panelText.includes('0:47')}`)
      await shot(pageA, '23-note-what-did-i-miss')
      // add it to the page: the gap lands as a callout
      await panel.locator('.pg-gap button').first().click()
      await until(async () => (await panel.innerText()).includes('Added') || (await pageA.locator('.ProseMirror').first().innerText()).includes('Foreign keys and joins'), 10_000, 250).catch(() => null)
      const editorText = await pageA.locator('.ProseMirror').first().innerText()
      check('AC-AI-01 R-1 Notes gap result can be added to the page', editorText.includes('Foreign keys and joins'), editorText.replace(/\s+/g, ' ').slice(0, 80))

      // Dock: the shared assistant beside the note answers with the page in view.
      const dock = pageA.locator('aside[aria-label="Bili, your study assistant"]').first()
      await dock.waitFor({ timeout: 15_000 })
      const dockBox = dock.locator('textarea[aria-label="Ask Bili"]').first()
      await dockBox.waitFor({ timeout: 10_000 })
      const beforeDock = requests.length
      await dockBox.fill('NONCHAT-NOTE-DOCK: what are these notes about?')
      await dockBox.press('Enter')
      await waitText(pageA, 'These notes cover joins and keys.', 25_000)
      const dockReq = requests.slice(beforeDock).find((r) => r.kind === 'ask' && wholeOf(r.body).includes('NONCHAT-NOTE-DOCK: what are these notes about?'))
      check('AC-AI-01 R-1 Notes dock Ask Bili: calls the model with the page on screen and shows its answer', Boolean(dockReq) && wholeOf(dockReq.body).includes('Lecture 8 notes'), `kind=${dockReq?.kind ?? 'none'}`)
      await shot(pageA, '24-note-dock-ask')
    })

    // -------- R-1: Check — the model writes the questions and marks the answers --------
    await runSection('check', async () => {
      await pageA.goto(`${base}/app/check`)
      const startBtn = pageA.getByRole('button', { name: 'Start', exact: true }).first()
      await startBtn.waitFor({ timeout: 25_000 })
      // The intro renders before the page's POST /checks reaches the provider, so wait on the provider request itself.
      const wrote = await until(() => requests.find((r) => r.kind === 'check_write'), 15_000).catch(() => undefined)
      check('AC-AI-01 R-1 Check: opening /app/check asks the model to write the sitting', Boolean(wrote) && wholeOf(wrote.body).includes('Normalisation'), `kind=${wrote?.kind ?? 'none'}`)
      await shot(pageA, '25-check-intro')
      await startBtn.click()
      let firstQuestion = true
      const SURE = ['Sure', 'Think so', 'Guessing']
      for (const [prompt, answer, hintLabel] of [
        ['What does an inner join keep?', 'Only the rows that match in both tables.', 'In your own words'],
        ['What does a left join keep?', 'All rows of the left table.', 'Work it out'],
      ]) {
        await waitText(pageA, prompt, 20_000)
        // D-4 guard: the exported check locale never shipped `check.hint.*` / `check.sure.*`, so any raw key here is a regression.
        const hint = (await pageA.locator('main label[for^="check-"]').first().innerText()).trim()
        const sure = (await pageA.getByRole('group', { name: 'How sure are you?' }).getByRole('button').allInnerTexts())
          .map((text) => text.replace(/\s+/g, ' ').replace(/^\d+\s*/, '').trim())
        const echoed = (await pageA.locator('main').innerText()).match(/check\.(?:hint|sure)\.[a-z]+/g) ?? []
        check('AC-AI-01 R-1 Check: question hint and confidence labels are translated, not raw i18n keys', echoed.length === 0 && hint === hintLabel && JSON.stringify(sure) === JSON.stringify(SURE), `hint="${hint}" sure=${JSON.stringify(sure)} raw=${echoed.join(',') || 'none'}`)
        if (firstQuestion) {
          await shot(pageA, '25b-check-question')
          firstQuestion = false
        }
        const field = pageA.locator('textarea[placeholder="Your answer"]').first()
        await field.fill(answer)
        await pageA.getByRole('group', { name: 'How sure are you?' }).getByRole('button').first().click()
      }
      await waitText(pageA, '2 of 2 right', 25_000)
      const graded = requests.filter((r) => r.kind === 'check_grade')
      const rows = data(await api('GET', '/companion/checks')) ?? []
      const marked = rows.filter((c) => c.result === 'right' && c.prompt)
      check('AC-AI-01 R-1 Check: each answer is marked by the model and the marked paper shows the score', graded.length >= 2 && marked.length >= 2 && (await pageA.locator('main').innerText()).includes('Right'), `graded=${graded.length} rows=${rows.length} right=${marked.length}`)
      await shot(pageA, '26-check-results')
    })

    // -------- R-1: Settings — the screened AI key / Spending screens (M1 accepted; not a model call) --------
    await runSection('settings', async () => {
      await pageA.goto(`${base}/app/settings?section=keys`)
      await waitText(pageA, 'ends in', 20_000).catch(() => undefined)
      const keysText = await pageA.locator('main, body').first().innerText()
      check('AC-AI-01 R-1 Settings → AI key shows the stored provider key (masked)', keysText.includes('DeepSeek') && keysText.includes('wxyz') && keysText.includes('In use'), keysText.replace(/\s+/g, ' ').slice(0, 100))
      await pageA.goto(`${base}/app/settings?section=spending`)
      await waitText(pageA, 'daily limit', 20_000).catch(() => undefined)
      const spendText = await pageA.locator('body').innerText()
      check('AC-AI-01 R-1 Settings → Spending shows the local spending view', spendText.includes('Spending') && /daily limit/i.test(spendText), spendText.replace(/\s+/g, ' ').slice(0, 100))
      await shot(pageA, '27-settings-spending')
    })

    // -------- cross-cutting: 0 external requests, allowed provider hosts only, no page errors --------
    await runSection('cross-cutting', async () => {
      const hosts = existsSync(hostsLog) ? [...new Set(readFileSync(hostsLog, 'utf8').split('\n').filter(Boolean))] : []
      check('host made zero requests to bilimind.com or any unexpected host', !hosts.some((h) => /bilimind\.com$/i.test(h)) && hosts.every((h) => h === 'api.deepseek.com' || h === 'openrouter.ai' || h === '127.0.0.1'), hosts.join(','))
      check('browser made zero requests to any host other than the instance', external.length === 0, external.slice(0, 5).join(' '))
      check('no page errors across the non-chat AI entries', errorsOnPage.length === 0, errorsOnPage.slice(0, 3).join(' | '))
      const kinds = requests.reduce((m, r) => { m[r.kind] = (m[r.kind] ?? 0) + 1; return m }, {})
      console.log(`INFO provider calls by kind: ${Object.entries(kinds).map(([k, n]) => `${k}=${n}`).join(' ')}`)
      if (failedResponses.length) console.log(`INFO http errors seen: ${[...new Set(failedResponses)].slice(0, 5).join(' | ')}`)
      if (consoleErrors.length) console.log(`INFO console errors seen: ${[...new Set(consoleErrors)].slice(0, 5).join(' | ')}`)
    })
  }
} catch (error) {
  failed++
  console.log(`FAIL e2e-m2-nonchat-ai run threw: ${error instanceof Error ? error.stack : String(error)}`)
} finally {
  if (browser) await Promise.race([browser.close().catch(() => undefined), new Promise((r) => setTimeout(r, 5000))])
  await Promise.race([stopHost(), new Promise((r) => setTimeout(r, 6000))])
  await Promise.race([closeProvider(), new Promise((r) => setTimeout(r, 3000))])
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* temp dir */ }
}

if (skipped) {
  if (strict) {
    console.log('e2e-m2-nonchat-ai: FAIL browser run was skipped in strict mode (CI / BILIMIND_E2E_STRICT=1)')
    process.exit(1)
  }
  console.log('e2e-m2-nonchat-ai: skipped (no browser run; set BILIMIND_E2E_STRICT=1 to make a skip fail)')
  process.exit(0)
}
console.log(`e2e-m2-nonchat-ai: ${failed === 0 ? 'all checks passed' : `${failed} check(s) failed`}`)
process.exit(failed === 0 ? 0 : 1)
