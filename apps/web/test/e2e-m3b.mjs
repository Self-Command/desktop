// Browser end-to-end check of the M3 acceptance B slice (DEV-54): practice and review (AC-PRC-01..12, AC-AI-08),
// plan / tasks / calendar (AC-PLN-01..09) and Today (AC-HOME-03/04) on the built self-hosted web host.
//
// Runs the real apps/web/dist/main.cjs with the built SPA, a local OpenAI-compatible fake provider (no money, no
// network) and a real Chromium-based browser. Same harness as e2e-m2-nonchat-ai.mjs: a preload shim redirects
// api.deepseek.com / openrouter.ai to the fake provider and logs every host the host process tries to reach; the
// browser records every request whose origin is not the instance.
//
// Checks that guard a known, open defect are XFAIL: they assert the expected behaviour, print XFAIL while the defect
// is there, and turn into a failing XPASS once it is fixed (the guard is then removed and the check becomes PASS).
//
// Prerequisites (same as the CI web smoke job):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-m3b.mjs
// Env: M3B_EVIDENCE_DIR (default docs/qa/m3-b-evidence) for screenshots; M3B_SCREENSHOTS=0 to skip them.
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
const evidenceDir = process.env.M3B_EVIDENCE_DIR || join(repoDir, 'docs', 'qa', 'm3-b-evidence')
const screenshots = process.env.M3B_SCREENSHOTS !== '0'
const PASSWORD = 'e2e password 2026!'
const FAKE_KEY = `sk-${'m'.repeat(20)}wxyz`
const dir = mkdtempSync(join(tmpdir(), 'bm-web-m3b-'))
const hostsLog = join(dir, 'hosts.log')

let failed = 0
let xfailed = 0
let skipped = false
const strict = process.env.BILIMIND_E2E_STRICT === '1' || process.env.CI === 'true'
function check(name, ok, extra = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? `  ${extra}` : ''}`)
}
/** Guards an open defect: XFAIL while the expected behaviour is still missing, XPASS (and fails) once it works. */
function xfail(name, ok, extra = '') {
  if (ok) {
    failed++
    console.log(`XPASS ${name} (defect fixed — drop the XFAIL guard)${extra ? `  ${extra}` : ''}`)
  } else {
    xfailed++
    console.log(`XFAIL ${name}${extra ? `  ${extra}` : ''}`)
  }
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

/* ---------- fake provider ---------- */

const requests = []
const consoleErrors = []
const errorsOnPage = []
const failedResponses = []
const state = {
  failCheckGrade: false,
  rubricCalls: 0,
  checkGradeCalls: 0,
}

const inPieces = (text, size = 24) => text.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? []
const lastUserOf = (body) => {
  const msgs = body.messages ?? []
  return String(msgs[msgs.length - 1]?.content ?? '')
}
function kindOf(body) {
  const system = String(body.messages?.[0]?.content ?? '')
  if (system.startsWith('You classify one lesson')) return 'classify'
  if (system.startsWith('You are the lesson writer')) return 'lesson_write'
  if (system.startsWith('You are the assessment designer')) return 'higher_order'
  if (system.includes('exacting but generous teacher')) return 'rubric'
  if (system.startsWith('You write a check for one learner')) return 'check_write'
  if (system.startsWith('You mark one answer a learner gave from memory')) return 'check_grade'
  if (system.startsWith('You are a classmate who missed the class')) return 'check_follow_up'
  return 'ask'
}

const RUBRIC = [
  { criterion: 'Motion verbs', weight: 0.6, excellent: 'Says motion verbs take essere.', acceptable: 'Mentions motion verbs.', poor: 'Does not mention it.' },
  { criterion: 'Agreement', weight: 0.4, excellent: 'Says the participle agrees with the subject.', acceptable: 'Mentions agreement.', poor: 'Does not mention it.' },
]
const lessonBlocks = (explainer, extra = []) => [
  { type: 'explainer', payload: { markdown: explainer } },
  { type: 'diagram', payload: { format: 'mermaid', source: 'flowchart TD\n  A[Verb] --> B[Essere]', caption: 'Which helper', alt_text: 'A verb splits into essere or avere' } },
  { type: 'analogy', payload: { markdown: 'Essere is a mirror.', breaks_down_when: 'Avere verbs do not mirror.' } },
  ...extra,
]
const LESSON_PASSATO = { blocks: lessonBlocks('Essere pairs with verbs of motion. Andare is a motion verb. Partire is a motion verb. Mangiare is not.') }
const LESSON_ORDERING = { blocks: lessonBlocks('Mangiare takes avere. Ordinare takes avere.') }
const LESSON_DIRECTIONS = { blocks: lessonBlocks('Directions need prepositions. Gira a destra means turn right.', [
  { type: 'code', payload: { mode: 'function', language: 'python', starter_code: 'def add(a, b):\n    return a + b\n', instructions_markdown: 'Return the sum.', tests: [{ name: 'adds', call: 'add(1, 2)', expect: 3 }] }, assessments: [
    { kind: 'code', prompt: 'Return the sum.', bloom: 'apply', grader: 'deterministic', answer_key: {}, max_score: 100 },
  ] },
]) }
const LESSON_ALL = { blocks: lessonBlocks('This lab covers every assessment kind. Essere pairs with verbs of motion. Mangiare takes avere.', [
  { type: 'quiz', payload: { intro: 'Check it.' }, assessments: [
    { kind: 'mcq', prompt: 'Which helper does andare take?', bloom: 'apply', grader: 'deterministic', options: [{ id: 'a', text: 'avere' }, { id: 'b', text: 'essere' }], answer_key: { correct_option_ids: ['b'] }, max_score: 100, explanation: 'Andare is a motion verb, so it takes essere.' },
    { kind: 'multi_select', prompt: 'Which verbs are motion verbs? (Select all that apply.)', bloom: 'apply', grader: 'deterministic', options: [{ id: 'a', text: 'andare' }, { id: 'b', text: 'mangiare' }, { id: 'c', text: 'partire' }], answer_key: { correct_option_ids: ['a', 'c'] }, max_score: 100 },
    { kind: 'cloze', prompt: 'Io ____ andato a Roma.', bloom: 'remember', grader: 'deterministic', answer_key: { accepted: ['sono'] }, max_score: 100 },
    { kind: 'numeric', prompt: 'How many auxiliaries are there?', bloom: 'apply', grader: 'deterministic', answer_key: { value: 2 }, max_score: 100 },
    { kind: 'ordering', prompt: 'Put the steps in order.', bloom: 'apply', grader: 'deterministic', options: [{ id: 'a', text: 'Spot the verb' }, { id: 'b', text: 'Ask if it is motion' }, { id: 'c', text: 'Agree the participle' }], answer_key: { correct_order: ['a', 'b', 'c'] }, max_score: 100 },
    { kind: 'short_answer', prompt: 'When do you use essere?', bloom: 'understand', grader: 'llm_rubric', rubric: RUBRIC, max_score: 100 },
    { kind: 'essay', prompt: 'Explain the difference between essere and avere.', bloom: 'analyze', grader: 'llm_rubric', rubric: RUBRIC, max_score: 100 },
    { kind: 'short_answer', prompt: 'Self-check: write two sentences with essere.', bloom: 'remember', grader: 'self', max_score: 100 },
  ] },
  { type: 'project', payload: { title: 'My day', brief_markdown: 'Write six sentences about your day.', deliverables: ['Six sentences'] }, assessments: [
    { kind: 'project', prompt: 'My day: Write six sentences about your day.', bloom: 'create', grader: 'llm_rubric', rubric: RUBRIC, max_score: 100 },
  ] },
  { type: 'code', payload: { mode: 'function', language: 'javascript', starter_code: 'function add(a, b) { return a + b; }', instructions_markdown: 'Return the sum.', tests: [{ name: 'adds', call: 'add(1, 2)', expect: 3 }] }, assessments: [
    { kind: 'code', prompt: 'Return the sum.', bloom: 'apply', grader: 'deterministic', answer_key: {}, max_score: 100 },
  ] },
]) }

const CHECK_POOL = [
  { kind: 'recall', prompt: 'Which helper does andare take?', expected: 'Essere, because andare is a motion verb.', rubric: ['says essere', 'mentions motion verbs'] },
  { kind: 'apply', prompt: 'Fill in: Io ____ andato a Roma.', expected: 'sono, agreed with the subject.', rubric: ['says sono'] },
  { kind: 'why', prompt: 'Why does the participle agree with the subject?', expected: 'Essere verbs agree with the subject.', rubric: ['says agreement with the subject'] },
]

function lessonFor(user) {
  const title = user.match(/^- Title: (.+)$/m)?.[1]?.trim()
  if (title === 'Passato prossimo') return LESSON_PASSATO
  if (title === 'Ordering food') return LESSON_ORDERING
  if (title === 'Giving directions') return LESSON_DIRECTIONS
  if (title === 'Assessment lab') return LESSON_ALL
  return LESSON_PASSATO
}

function replyFor(body) {
  const kind = kindOf(body)
  const system = String(body.messages?.[0]?.content ?? '')
  const user = lastUserOf(body)
  if (kind === 'classify') return { pieces: [JSON.stringify({ archetype: 'conceptual' })] }
  if (kind === 'lesson_write') return { pieces: inPieces(JSON.stringify(lessonFor(user)), 200) }
  if (kind === 'higher_order') return { pieces: [JSON.stringify({ assessments: [] })] }
  if (kind === 'rubric') {
    state.rubricCalls++
    const criteria = [...user.matchAll(/^\d+\.\s+(.+?)\s+\(weight /gm)].map((m) => m[1].trim())
    const sub = user.match(/===== THE LEARNER'S SUBMISSION \([^)]*\) =====\n([\s\S]*?)\n===== END OF SUBMISSION =====/)?.[1]?.trim() ?? ''
    const quote = sub.split(/\s+/).slice(0, 4).join(' ') || 'your answer'
    const scores = criteria.map((criterion, i) => ({ criterion, score_0_to_1: i === 0 ? 1 : 0.5, comment: `You wrote "${quote}", which supports ${criterion.toLowerCase()}.` }))
    const feedback = `You wrote "${quote}" in your answer, which gets the main idea across. To improve it, name one concrete motion verb and show how the participle agrees with the subject.`
    return { pieces: inPieces(JSON.stringify({ criterion_scores: scores, score: 80, passed: true, feedback }), 60) }
  }
  if (kind === 'check_write') {
    const teach = system.includes('TEACH-BACK')
    const topics = [...user.matchAll(/^(T\d+) · (.+?) · .+? · ask (\d+)\s*$/gm)].map((m) => ({ alias: m[1], title: m[2].trim(), count: Number(m[3]) }))
    const questions = []
    let n = 0
    for (const t of topics) {
      // The lesson excerpt of this topic, when the prompt carries one: cite its first sentence word for word.
      const excerpt = user.match(new RegExp(`\\[(L\\d+-\\d+) · Lesson · ${t.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]\\n([^\\n]+)`))
      const line = excerpt ? excerpt[2].replace(/^## \S+ /, '').trim() : ''
      const sentence = line ? line.split(/(?<=[.!?])\s/)[0] : ''
      const source = excerpt && sentence ? { excerpt: excerpt[1], quote: sentence } : null
      for (let i = 0; i < t.count; i++) {
        if (teach) {
          questions.push({ topic: t.alias, kind: 'explain', prompt: `Explain ${t.title} to a classmate who missed the class.`, expected: `${t.title} is explained in the lesson.`, rubric: ['names the main idea', 'gives an example'], source })
        } else {
          const q = CHECK_POOL[n % CHECK_POOL.length]
          questions.push({ topic: t.alias, kind: q.kind, prompt: q.prompt, expected: q.expected, rubric: q.rubric, source })
        }
        n++
      }
    }
    return { pieces: inPieces(JSON.stringify({ questions }), 60) }
  }
  if (kind === 'check_grade') {
    state.checkGradeCalls++
    if (state.failCheckGrade) return { status: 500, error: 'grader down' }
    const points = [...user.matchAll(/^\d+\.\s+.+$/gm)].length || 1
    const verdict = /TOPIC: Ordering food/.test(user) ? 'missed' : 'met'
    return { pieces: inPieces(JSON.stringify({ points: Array.from({ length: points }, (_, i) => ({ point: i + 1, verdict })), feedback: verdict === 'met' ? 'You said it clearly.' : 'The main point was missing.', tempting: '' }), 48) }
  }
  if (kind === 'check_follow_up') return { pieces: [JSON.stringify({ follow_up: 'Why does mangiare take avere instead?' })] }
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
    const kind = kindOf(body)
    requests.push({ body, kind, authorization: req.headers.authorization })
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
  const base = await new Promise((resolveUrl, reject) => {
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
async function patch(path, body) {
  const res = await api('PATCH', path, { body })
  if (res.status >= 300) throw new Error(`PATCH ${path} -> ${res.status} ${res.text.slice(0, 200)}`)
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
const waitText = (page, text, timeout = 20_000) => page.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor({ timeout })
const tokenFromContext = async (context) => (await context.cookies()).find((c) => c.name === 'bilimind_token')?.value ?? ''
const todayKey = (offset = 0) => {
  const d = new Date(Date.now() + offset * 86_400_000)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const hoursAgo = (h) => new Date(Date.now() - h * 3_600_000).toISOString().replace(/\.\d+Z$/, '+00:00')
const wireTime = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, '+00:00')

/* ---------- reminders helpers (AC-PLN-09 / D-8) ---------- */

const bellButton = (page) => page.locator('button:has(svg path[d^="M18 8.5a6 6 0 1 0-12 0"])').first()

/** Client-side route change (no reload): keeps the module-level Activity state, unlike page.goto. */
async function spaGo(page, to) {
  await page.evaluate((target) => {
    const app = document.querySelector('#__nuxt')?.__vue_app__
    const router = app?.config?.globalProperties?.$router
    if (!router) throw new Error('Vue router not found')
    return router.push(target)
  }, to)
  await page.waitForURL((url) => url.pathname === to.split('?')[0], { timeout: 15_000 })
}

async function remPrefs(patch = {}) {
  const reminders = { plan: true, deadlines: true, reviews: true, browser: false, ...patch }
  const res = await api('PATCH', '/auth/profile', { body: { preferences: { companion: { reminders } } } })
  if (res.status >= 300) throw new Error(`PATCH reminders -> ${res.status} ${res.text.slice(0, 200)}`)
  return res.json?.user?.preferences?.companion?.reminders ?? res.json?.data?.user?.preferences?.companion?.reminders
}

async function notifications() {
  const res = await api('GET', '/notifications')
  if (res.status >= 300) throw new Error(`GET notifications -> ${res.status} ${res.text.slice(0, 200)}`)
  return data(res) ?? []
}

async function readAllNotifications() {
  for (const row of await notifications()) if (!row.read_at) await api('POST', `/notifications/${row.id}/read`)
}

async function soonDeadline(title, hours) {
  return post('/companion/deadlines', { subject_id: seeded.subjectId, kind: 'quiz', title, due_at: wireTime(Date.now() + hours * 3_600_000) })
}

/** A self-contained window.Notification stand-in for addInitScript (AC-R-11..13). */
function installNotificationStub(config) {
  const state = { permission: config.permission, askResult: config.askResult, asked: 0, calls: [] }
  window.__bmNotify = state
  class StubNotification {
    static get permission() {
      return state.permission
    }
    static requestPermission() {
      state.asked += 1
      state.permission = state.askResult
      return Promise.resolve(state.askResult)
    }
    constructor(title, options) {
      state.calls.push({ title, options })
      this.close = () => {}
      this.onclick = null
    }
  }
  window.Notification = StubNotification
}

/** Shrink Activity's 45s poll to 900ms on a dedicated test page, with a pause switch for setup steps. */
function accelerateActivityPoll() {
  const real = window.setInterval.bind(window)
  window.__bmPaused = false
  window.setInterval = (fn, ms, ...args) =>
    ms === 45_000 ? real(() => { if (!window.__bmPaused) fn(...args) }, 900) : real(fn, ms, ...args)
}

let browser
let contextA
let pageA
const external = []
function track(page, bucket = external) {
  page.on('request', (request) => {
    const raw = request.url()
    if (raw.startsWith('data:') || raw.startsWith('blob:')) return
    try {
      if (new URL(raw).origin !== new URL(base).origin) bucket.push(raw)
    } catch { bucket.push(raw) }
  })
}
function watchPage(page, label) {
  page.on('pageerror', (e) => errorsOnPage.push(`${label}: ${String(e).slice(0, 200)}`))
  page.on('response', (response) => { if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.request().method()} ${response.url().replace(base, '')}`) })
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const text = m.text().slice(0, 200)
    if (/ERR_INTERNET_DISCONNECTED|Failed to load resource: net::ERR_FAILED/.test(text)) return // the deliberate offline / blocked-CDN checks
    consoleErrors.push(`${label}: ${text}`)
  })
}
async function section(name, fn) {
  try {
    await fn()
  } catch (error) {
    const message = String(error?.message ?? error).replace(/\s+/g, ' ').slice(0, 1200)
    check(`${name} section completed`, false, message)
    try { if (pageA) console.log(`INFO ${name} page text: ${(await pageA.locator('body').innerText()).replace(/\s+/g, ' ').slice(-400)}`) } catch { /* best effort */ }
  }
}

/* ---------- the run ---------- */

const TOPICS = ['Passato prossimo', 'Ordering food', 'Giving directions', 'Assessment lab', 'Vocabulary']
const seeded = { subjectId: '', topics: {}, nodes: {}, quizId: '', finalId: '', cards: [], classToday: '' }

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
    await pageA.goto(`${base}/app`)
    await pageA.waitForURL((url) => url.pathname === '/login', { timeout: 15_000 })
    await login(pageA)
    await pageA.waitForURL((url) => url.pathname === '/app', { timeout: 15_000 })
    // Let the first dashboard load finish before seeding, so its own /today call cannot race the seed.
    await pageA.waitForFunction(() => !document.body.innerText.includes('Loading today'), null, { timeout: 25_000 }).catch(() => undefined)
    token = await tokenFromContext(contextA)
    check('signed in on the web host', token.length === 64, `token ${token.length}`)

    const added = await api('POST', '/credentials', { body: { provider: 'deepseek', key: FAKE_KEY } })
    check('fake provider credential stored', added.status === 201)
    const cleared = await api('DELETE', '/companion/samples')
    check('starter samples removed for a deterministic Today', cleared.status < 300)

    /* ---------- seed a course, four lessons, deadlines, classes and cards ---------- */
    const created = await api('POST', '/companion/courses', { body: {
      proposal: {
        title: 'Italian to B1', kind: 'self', summary: 'You will hold a conversation in Italian.',
        finish: { kind: 'none', label: null, date: null }, minutes_per_week: 150,
        units: [{ title: 'Unit 1', topics: TOPICS.map((title) => ({ title, summary: `About ${title}.` })) }],
        deadlines: [],
      },
    } })
    check('seeded the course', created.status === 201, `status=${created.status}`)
    seeded.subjectId = created.json.data.subject_id
    const topics = (await api('GET', '/companion/topics')).json.data.filter((t) => t.subject_id === seeded.subjectId && t.parent_id)
    for (const title of TOPICS) seeded.topics[title] = topics.find((t) => t.title === title)

    for (const title of TOPICS) {
      const bridge = await post(`/companion/topics/${seeded.topics[title].id}/lesson`, undefined)
      seeded.nodes[title] = { courseId: bridge.course_id, nodeId: bridge.node_id }
      const exp = await api('POST', `/courses/${bridge.course_id}/expand`, { body: { node_ids: [bridge.node_id] } })
      if (exp.status !== 202) throw new Error(`expand ${title} -> ${exp.status}`)
    }
    for (const title of TOPICS) {
      const node = await until(async () => {
        const got = data(await api('GET', `/nodes/${seeded.nodes[title].nodeId}`))
        return got?.status === 'ready' || got?.status === 'failed' ? got : null
      }, 30_000, 250)
      check(`lesson generated for ${title}`, node.status === 'ready', `status=${node.status} blocks=${node.blocks?.length} assessments=${node.assessments?.length} ${node.failure_reason ?? ''}`)
    }

    const directions = data(await api('GET', `/nodes/${seeded.nodes['Giving directions'].nodeId}`))
    const pyCode = directions.blocks.find((b) => b.type === 'code')
    check('AC-PRC-09 boundary: a Python code block from the model reaches the lesson with its tests and a code item',
      pyCode?.payload?.language === 'python' && pyCode?.payload?.mode === 'function' && pyCode?.payload?.tests?.[0]?.name === 'adds' && directions.assessments.length === 1 && directions.assessments[0].kind === 'code',
      `blocks=${directions.blocks.map((b) => b.type).join(',')} assessments=${directions.assessments.length} language=${pyCode?.payload?.language ?? 'none'}`)
    const quiz = await post('/companion/deadlines', { subject_id: seeded.subjectId, kind: 'quiz', title: 'Quiz 1', due_at: new Date(Date.now() + 2 * 86_400_000).toISOString().replace(/\.\d+Z$/, '+00:00'), weight_pct: 30, topic_ids: [seeded.topics['Passato prossimo'].id, seeded.topics['Ordering food'].id] })
    const final = await post('/companion/deadlines', { subject_id: seeded.subjectId, kind: 'final', title: 'Final', due_at: new Date(Date.now() + 10 * 86_400_000).toISOString().replace(/\.\d+Z$/, '+00:00'), weight_pct: 70 })
    seeded.quizId = quiz.id
    seeded.finalId = final.id
    // Classes two days ago make both topics come up for a cold check; one today shows on Today and the Calendar.
    await post('/companion/sessions', { id: uuid(), subject_id: seeded.subjectId, topic_id: seeded.topics['Passato prossimo'].id, title: 'Lecture: Passato prossimo', starts_at: hoursAgo(52), ends_at: hoursAgo(50) })
    await post('/companion/sessions', { id: uuid(), subject_id: seeded.subjectId, topic_id: seeded.topics['Ordering food'].id, title: 'Lecture: Ordering food', starts_at: hoursAgo(51), ends_at: hoursAgo(49) })
    const classToday = await post('/companion/sessions', { id: uuid(), subject_id: seeded.subjectId, title: 'Grammar lab', starts_at: `${todayKey()}T09:00:00`, ends_at: `${todayKey()}T10:00:00` })
    seeded.classToday = classToday.id
    seeded.cards.push(await post('/companion/cards', { id: uuid(), subject_id: seeded.subjectId, topic_id: seeded.topics['Vocabulary'].id, front: 'andare', back: 'to go (essere)', due_at: hoursAgo(2) }))
    seeded.cards.push(await post('/companion/cards', { id: uuid(), subject_id: seeded.subjectId, topic_id: seeded.topics['Vocabulary'].id, front: 'partire', back: 'to leave (essere)', due_at: hoursAgo(1) }))
    check('seeded deadlines, classes and two due cards', Boolean(seeded.quizId && seeded.finalId && seeded.classToday && seeded.cards.length === 2))
    // AC-PLN-01: after removing the starter samples, Today still builds the day from real data (the buried starter
    // plan rows do not count as today already planned).
    const autoToday = data(await api('GET', `/companion/today?date=${todayKey()}`))
    check('AC-PLN-01 after removing the samples, Today builds the new day plan from real data', autoToday.plan.tasks.length > 0, `tasks=${autoToday.plan.tasks.length}`)
    const seededPlan = data(await api('POST', `/companion/plan/rebuild?date=${todayKey()}`))
    check('AC-PLN-01 an explicit plan rebuild builds today from the real course, cards and deadlines', seededPlan.tasks.length > 0, seededPlan.tasks.map((t) => `${t.kind}:${t.title}`).join(' | '))

    /* ---------- A. AC-PRC-01 / PRC-04 / PRC-05 / AI-08: every assessment kind in a lesson ---------- */
    await section('lesson-assessments', async () => {
      await pageA.goto(`${base}/app/courses/${seeded.subjectId}?open=lesson:${seeded.nodes['Assessment lab'].nodeId}`)
      await waitText(pageA, 'This lab covers every assessment kind.', 25_000)
      const body = await pageA.locator('body').innerText()
      const labels = ['Multiple choice', 'Select all that apply', 'Fill the blanks', 'Numeric answer', 'Put in order', 'Short answer', 'Essay', 'Marked by AI', 'You mark it', 'Project', 'Code']
      const missing = labels.filter((l) => !body.includes(l))
      check('AC-PRC-01 the lesson renders every official assessment kind and grader label', missing.length === 0, `missing=${missing.join('|')}`)
      await shot(pageA, '01-lesson-all-kinds')

      const card = (text) => pageA.locator('article').filter({ hasText: text }).first()
      const submit = async (item, label = 'Submit') => {
        const res = pageA.waitForResponse((r) => /\/api\/assessments\/\d+\/attempt$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST', { timeout: 25_000 }).catch(() => null)
        await item.getByRole('button', { name: label, exact: true }).click()
        const response = await res
        return response ? response.status() : 0
      }

      // mcq: wrong then right; history counts both attempts.
      const mcq = card('Which helper does andare take?')
      await mcq.getByRole('radio', { name: /avere/ }).click()
      const mcqWrong = await submit(mcq)
      check('AC-PRC-01 mcq submits to the grading endpoint (wrong answer stored)', mcqWrong === 201, `status=${mcqWrong}`)
      // D-1: a graded assessment shows its result at once, with a way to answer again.
      const wrongShown = await mcq.getByText('Not yet', { exact: true }).waitFor({ timeout: 3000 }).then(() => true).catch(() => false)
      check('AC-PRC-04 a wrong answer shows Not yet in the same session, without a reload', wrongShown, wrongShown ? '' : 'no Not yet in the block within 3s')
      const tryAgain = mcq.getByRole('button', { name: 'Try again', exact: true })
      check('AC-PRC-04 a wrong answer offers Try again in the same session', (await tryAgain.count()) > 0)
      await shot(pageA, '02-lesson-after-submit-reverted')
      await tryAgain.click()
      await mcq.getByRole('radio', { name: /essere/ }).click()
      const mcqRight = await submit(mcq, 'Submit again')
      check('AC-PRC-01 mcq right answer submits', mcqRight === 201, `status=${mcqRight}`)
      const rightShown = await mcq.getByText('Passed', { exact: true }).waitFor({ timeout: 3000 }).then(() => true).catch(() => false)
      check('AC-PRC-04 a passed answer shows Passed and Try a different answer at once, without a reload', rightShown && (await mcq.getByRole('button', { name: 'Try a different answer', exact: true }).count()) > 0, rightShown ? '' : 'no Passed in the block within 3s')

      const multi = card('Which verbs are motion verbs?')
      await multi.getByRole('checkbox', { name: /andare/ }).click()
      await multi.getByRole('checkbox', { name: /partire/ }).click()
      check('AC-PRC-01 multi_select submits', (await submit(multi)) === 201)

      const cloze = card('andato a Roma.')
      await cloze.getByRole('textbox', { name: 'Blank 1' }).fill('sono')
      check('AC-PRC-01 cloze submits', (await submit(cloze)) === 201)

      const numeric = card('How many auxiliaries are there?')
      await numeric.getByRole('textbox', { name: /How many auxiliaries are there/ }).fill('2')
      check('AC-PRC-01 numeric submits', (await submit(numeric)) === 201)

      const ordering = card('Put the steps in order.')
      const orderBtn = ordering.getByRole('button', { name: 'Check the order', exact: true })
      await orderBtn.waitFor({ timeout: 15_000 })
      check('AC-PRC-01 ordering starts with its options in an answerable order', await orderBtn.isEnabled(), `buttons=${(await ordering.getByRole('button').allInnerTexts()).map((t) => t || '·').join('|')}`)
      check('AC-PRC-01 ordering submits', (await submit(ordering, 'Check the order')) === 201)

      // rubric short answer: model grades with score, feedback quoting the words and the criteria.
      const short = card('When do you use essere?')
      await short.getByRole('textbox', { name: 'When do you use essere?' }).fill('Essere is used for motion verbs like andare, and the participle agrees with the subject.')
      const rubricBefore = state.rubricCalls
      check('AC-PRC-05/AI-08 rubric short answer calls the model grader', (await submit(short)) === 201 && state.rubricCalls === rubricBefore + 1, `rubricCalls=${state.rubricCalls - rubricBefore}`)

      const essay = card('Explain the difference between essere and avere.')
      await essay.getByRole('textbox', { name: 'Explain the difference between essere and avere.' }).fill('Essere takes motion verbs; avere takes most others, so the participle agrees only with essere.')
      check('AC-PRC-01/AI-08 essay submits to the rubric grader', (await submit(essay)) === 201)

      const self = card('Self-check: write two sentences with essere.')
      await self.getByRole('checkbox', { name: /I've done this/ }).click()
      check('AC-PRC-01 self-assessed kind submits', (await submit(self, 'Mark done')) === 201)

      const project = card('My day: Write six sentences about your day.')
      await project.getByRole('button', { name: /Six sentences/ }).first().click()
      await project.getByRole('textbox', { name: 'What you built' }).fill('I wrote six sentences about my day: sono andato al parco, ho mangiato, etc.')
      check('AC-PRC-01 project submits to the rubric grader', (await submit(project)) === 201)

      // code: run in the browser sandbox, then submit the reported results.
      await pageA.getByText('Return the sum.').first().waitFor({ timeout: 15_000 })
      const codeSection = pageA.locator('.lesson-section').filter({ hasText: 'Return the sum.' }).first()
      await codeSection.scrollIntoViewIfNeeded()
      const codeRun = codeSection.getByRole('button', { name: /Run 1 check/ }).first()
      await codeRun.click()
      await codeSection.getByText(/passing/).first().waitFor({ timeout: 30_000 })
      const codeRunText = await codeSection.innerText()
      // D-12: the JavaScript sandbox runs the check instead of failing with QuickJSUseAfterFree.
      check('AC-PRC-09 a JavaScript code exercise runs its check in the browser sandbox (1/1 passing)', codeRunText.includes('1/1 passing'), (codeRunText.match(/QuickJSUseAfterFree[^\n·|]*|\d+\/\d+ passing/) ?? ['no result'])[0])
      await shot(pageA, '03-code-exercise-run')
      const codeCard = card('Return the sum.')
      check('AC-PRC-01 code exercise submits the browser-reported results to the grader', (await submit(codeCard, 'Submit results')) === 201)

      // Reload: every result, history and feedback the server stored shows on the card.
      await pageA.reload()
      await waitText(pageA, 'This lab covers every assessment kind.', 25_000)
      const mcqAfter = card('Which helper does andare take?')
      await mcqAfter.getByText('2 attempts', { exact: true }).waitFor({ timeout: 15_000 })
      const mcqText = await mcqAfter.innerText()
      check('AC-PRC-04 after a reload the mcq shows both attempts, the latest mark and the explanation', mcqText.includes('2 attempts') && /Passed|Not yet/.test(mcqText), mcqText.replace(/\s+/g, ' ').slice(0, 100))
      for (const [name, prompt] of [['multi_select', 'Which verbs are motion verbs?'], ['cloze', 'andato a Roma.'], ['numeric', 'How many auxiliaries are there?'], ['ordering', 'Put the steps in order.']]) {
        const text = await card(prompt).innerText()
        check(`AC-PRC-01 ${name} result is stored and shown after a reload`, text.includes('Passed'), text.replace(/\s+/g, ' ').slice(0, 80))
      }
      const shortAfter = await card('When do you use essere?').innerText()
      check('AC-PRC-05/AI-08 rubric short answer shows score, feedback quoting the words and per-criterion breakdown', shortAfter.includes('80 / 100') && shortAfter.includes('Essere is used for') && shortAfter.includes('Rubric') && shortAfter.includes('Motion verbs') && shortAfter.includes('Agreement'), shortAfter.replace(/\s+/g, ' ').slice(0, 120))
      await shot(pageA, '03b-lesson-rubric-feedback')
      const essayAfter = await card('Explain the difference between essere and avere.').innerText()
      check('AC-PRC-01/AI-08 essay is rubric-marked with score and feedback', essayAfter.includes('80 / 100') && essayAfter.includes('Essere takes motion verbs'))
      const selfAfter = await card('Self-check: write two sentences with essere.').innerText()
      check('AC-PRC-01/AI-08 self-assessed kind records completion with no invented score', /Marked complete by you/.test(selfAfter) && !/\d+ \/ 100/.test(selfAfter), selfAfter.replace(/\s+/g, ' ').slice(0, 110))
      const projectAfter = await card('My day: Write six sentences about your day.').innerText()
      check('AC-PRC-01/AI-08 project is rubric-marked', projectAfter.includes('80 / 100') && projectAfter.includes('I wrote six sentences'))
      const codeAfter = await card('Return the sum.').innerText()
      check('AC-PRC-01/PRC-04 the code attempt is stored and shown after a reload (marked Passed, score kept)', /Passed/.test(codeAfter), codeAfter.replace(/\s+/g, ' ').slice(0, 100))
      const finalBody = await pageA.locator('body').innerText()
      check('AC-PRC-01 all eight quiz checks pass and show 8/8 passed', finalBody.includes('8/8 passed'), finalBody.replace(/\s+/g, ' ').match(/\d+\/\d+ passed/)?.[0] ?? '')
      check('AC-PRC-09 with the code check passing, all ten checks pass and the lesson completes itself', finalBody.includes('10/10 passed') || (finalBody.includes('You finished this lesson') && finalBody.includes('Completed')), finalBody.replace(/\s+/g, ' ').match(/\d+\/\d+ passed|\d+ of \d+ checks? passed/)?.[0] ?? '')
      await shot(pageA, '04-lesson-results-after-reload')
    })

    /* ---------- B. Course practice tab: what is due to check and to review ---------- */
    await section('practice-tab', async () => {
      await pageA.goto(`${base}/app/courses/${seeded.subjectId}?tab=practice`)
      await waitText(pageA, 'Check yourself', 20_000)
      await waitText(pageA, '2 topics ready to check', 15_000)
      const text = await pageA.locator('body').innerText()
      check('AC-PRC-02/PRC-07 the course Practice tab shows the checks due and the cards due from real data', text.includes('2 topics ready to check') && text.includes('2 cards to review') && text.includes('4 questions'), text.replace(/\s+/g, ' ').slice(0, 160))
      const todayApi = data(await api('GET', `/companion/today?date=${todayKey()}`))
      check('AC-PRC-07 Due count and the practice queue agree (cards due = today reviews_due = 2)', todayApi.reviews_due === 2 && text.includes('2 cards to review'), `reviews_due=${todayApi.reviews_due}`)
      const checkNowHref = await pageA.getByRole('link', { name: 'Check now' }).first().getAttribute('href')
      check('AC-PRC-02 the course Practice entry links to a check scoped to the course', Boolean(checkNowHref && checkNowHref.startsWith('/app/check?subject=') && checkNowHref.includes('from=')), String(checkNowHref))
      await shot(pageA, '05-course-practice-tab')
      await pageA.goto(`${base}/app/courses/${seeded.subjectId}?tab=deadlines`)
      await waitText(pageA, 'Next up', 20_000)
      const deadlineCheck = await pageA.locator('a[href^="/app/check?deadline="]').first().getAttribute('href').catch(() => null)
      check('AC-PRC-02 the course Deadlines entry links to a check scoped to the deadline', Boolean(deadlineCheck && deadlineCheck.includes(seeded.quizId)), String(deadlineCheck))
      await pageA.goto(`${base}/app/courses/${seeded.subjectId}?tab=practice`)
      await waitText(pageA, 'Check yourself', 20_000)
    })

    /* ---------- C. AC-PRC-07: flashcards review with FSRS ---------- */
    await section('flashcards', async () => {
      await pageA.getByRole('link', { name: 'Review now' }).click()
      await pageA.waitForURL((url) => url.pathname === '/app/practice', { timeout: 15_000 })
      await waitText(pageA, '1 of 2', 20_000)
      await waitText(pageA, 'andare', 10_000)
      await shot(pageA, '06-practice-card')
      await pageA.getByRole('button', { name: 'Show the answer' }).click()
      await waitText(pageA, 'to go (essere)', 10_000)
      const ratingButtons = pageA.getByRole('group', { name: 'How well did you remember it?' }).getByRole('button')
      const previews = (await ratingButtons.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim())
      check('AC-PRC-07 rating buttons show the FSRS interval each answer would schedule', previews.length === 4 && previews.every((t) => /in \d+/.test(t)) && /Good in 10 min/.test(previews.join(' | ')) && /Easy in \d+ d/.test(previews.join(' | ')), previews.join(' | '))
      await shot(pageA, '07-practice-rate-preview')
      await pageA.getByRole('button', { name: /^Easy/ }).click()
      await waitText(pageA, '2 of 2', 15_000)
      await waitText(pageA, 'partire', 10_000)
      await pageA.getByRole('button', { name: 'Show the answer' }).click()
      await waitText(pageA, 'to leave (essere)', 10_000)
      await pageA.getByRole('group', { name: 'How well did you remember it?' }).getByRole('button', { name: /^Easy/ }).click()
      await waitText(pageA, 'Done for now', 20_000)
      const doneText = await pageA.locator('body').innerText()
      check('AC-PRC-07 finishing a review shows the session summary', /2 answers in about \d+ min, 2 remembered/.test(doneText), doneText.replace(/\s+/g, ' ').slice(0, 120))
      await shot(pageA, '08-practice-done')

      const cards = data(await api('GET', `/companion/cards?subject_id=${seeded.subjectId}`))
      const DAY = 86_400_000
      check('AC-PRC-07 the server stored each review result (fsrs state, due date, last review)', cards.every((c) => c.last_review_at && c.fsrs && Date.parse(c.due_at) > Date.now() + DAY), cards.map((c) => `${c.front}:${c.due_at}`).join(' '))
      const todayAfter = data(await api('GET', `/companion/today?date=${todayKey()}`))
      check('AC-PRC-07 after rating both cards Easy, nothing is due today (Due and Practice agree)', todayAfter.reviews_due === 0, `reviews_due=${todayAfter.reviews_due}`)
      await pageA.goto(`${base}/app/courses/${seeded.subjectId}?tab=practice`)
      await waitText(pageA, 'Check yourself', 20_000)
      await waitText(pageA, 'Nothing to review right now', 15_000)
      check('AC-PRC-07 the course Practice tab says nothing is due after the session', true)
    })

    /* ---------- D. AC-PRC-02 / PRC-03 / PRC-06 / PRC-10 / PRC-11 / AI-08: check flow ---------- */
    await section('checks', async () => {
      let checkStarts = 0
      const countStart = (request) => {
        try { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/companion/checks') checkStarts++ } catch { /* ignore */ }
      }
      pageA.on('request', countStart)
      const writesBefore = requests.filter((r) => r.kind === 'check_write').length
      // A full page load opens the sitting once; client-side entry (the teach-back click below) is guarded too.
      await pageA.goto(`${base}/app/check?subject=${seeded.subjectId}`)
      await waitText(pageA, 'Check yourself', 20_000)
      await waitText(pageA, '4 questions', 15_000)
      await pageA.waitForTimeout(1200)
      const writesAfter = requests.filter((r) => r.kind === 'check_write').length
      check('AC-PRC-02/PRC-03 opening a check scoped to the course asks the model to write the sitting (4 questions for 2 topics)', checkStarts === 1 && writesAfter - writesBefore === 1 && (await pageA.locator('body').innerText()).includes('4 questions'), `POST /checks=${checkStarts} check_write=${writesAfter - writesBefore}`)
      await shot(pageA, '09-check-intro')

      // AC-PRC-10: no notes, no assistant while checking.
      const hidden = await pageA.evaluate(() => ({
        dock: Boolean(document.querySelector('aside[aria-label="Bili, your study assistant"]')),
        askBox: Boolean(document.querySelector('textarea[aria-label="Ask Bili"]')),
        askLink: [...document.querySelectorAll('a,button')].some((el) => /^Ask Bili$/i.test((el.getAttribute('aria-label') || el.textContent || '').trim())),
      }))
      check('AC-PRC-10 while checking, the assistant dock, Ask box and Ask Bili toggle are hidden', !hidden.dock && !hidden.askBox && !hidden.askLink, JSON.stringify(hidden))

      await pageA.getByRole('button', { name: 'Start', exact: true }).click()
      await waitText(pageA, 'Which helper does andare take?', 25_000)
      await shot(pageA, '10-check-question')
      const field = () => pageA.locator('textarea[placeholder="Your answer"]').filter({ visible: true }).first()
      const sure = () => pageA.getByRole('group', { name: 'How sure are you?' }).filter({ visible: true }).getByRole('button').first()
      await field().fill('Essere, because andare is a motion verb.')
      await sure().click()

      // AC-PRC-11: refresh mid-sitting resumes at the first unanswered question.
      await waitText(pageA, '2 of 4', 15_000)
      await pageA.reload()
      await pageA.getByText('2 of 4', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 25_000 })
      const resumedPrompt = await pageA.locator('main h1').filter({ visible: true }).first().innerText()
      check('AC-PRC-11 reloading mid-check resumes the same sitting at the next question (no intro, no new sitting)', resumedPrompt.length > 5 && !(await pageA.locator('body').innerText()).includes('Start'), resumedPrompt.slice(0, 60))

      // Answer the three remaining questions (topic 2 misses, topic 1 is right).
      for (let i = 0; i < 3; i++) {
        const before = await pageA.locator('main h1').filter({ visible: true }).first().innerText()
        await field().waitFor({ timeout: 20_000 })
        await field().fill(`My answer for: ${before.slice(0, 40)}`)
        await sure().click()
        if (i < 2) await pageA.waitForFunction((prev) => document.querySelector('main h1')?.textContent !== prev, before, { timeout: 20_000 }).catch(() => undefined)
      }
      await waitText(pageA, '2 of 4 right', 30_000)
      await pageA.waitForFunction(() => !document.body.innerText.includes('Marking your answers'), null, { timeout: 30_000 }).catch(() => undefined)
      const paper = await pageA.locator('body').innerText()
      check('AC-PRC-05 the marked paper shows right and missed verdicts from the model marks', paper.includes('2 of 4 right') && paper.includes('Right') && paper.includes('Not quite'), paper.replace(/\s+/g, ' ').slice(-160))
      // AC-PRC-06: the question shows the answer, what was written, feedback and a cited source with its quote.
      const sourceChip = pageA.getByRole('button', { name: 'Lesson · Passato prossimo' }).first()
      const hasSource = await sourceChip.isVisible().catch(() => false)
      const chipTitle = hasSource ? await sourceChip.getAttribute('title') : ''
      check('AC-PRC-06 the marked paper shows the answer, what the learner wrote, feedback and a cited source with its quote', paper.includes('The answer:') && paper.includes('You wrote:') && hasSource && /Essere pairs with verbs of motion/.test(chipTitle ?? ''), `chip=${hasSource} title=${String(chipTitle).slice(0, 70)}`)
      await shot(pageA, '11-check-results-paper', true)
      await pageA.off('request', countStart)

      const rows = data(await api('GET', '/companion/checks')) ?? []
      const coldRows = rows.filter((c) => c.purpose === 'cold')
      check('AC-PRC-04/PRC-11 the sitting is one batch of four checks, each answered and marked once', coldRows.length === 4 && new Set(coldRows.map((c) => c.batch_id)).size === 1 && coldRows.filter((c) => c.answered_at && c.result).length === 4, `rows=${coldRows.length} batches=${new Set(coldRows.map((c) => c.batch_id)).size} answered=${coldRows.filter((c) => c.answered_at).length}`)
      const readiness = data(await api('GET', `/companion/deadlines/${seeded.quizId}/readiness`))
      check('AC-PRC-08 readiness is computed from the cold checks (one topic right, one missed → 50%)', readiness.percent === 50 && readiness.checked === 2 && readiness.total === 2, JSON.stringify({ percent: readiness.percent, checked: readiness.checked }))

      const askMissed = pageA.getByRole('link', { name: 'Ask about what I missed' }).or(pageA.getByRole('button', { name: 'Ask about what I missed' }))
      check('AC-AI-08 after a check with misses, "Ask about what I missed" is offered', (await askMissed.count()) > 0)
      await askMissed.first().click()
      await pageA.waitForURL((url) => url.pathname.startsWith('/app/chat'), { timeout: 15_000 })
      await waitText(pageA, 'Ordering food', 15_000)
      const askBody = await pageA.locator('body').innerText()
      check('AC-AI-08 the follow-up chat carries the missed questions and answers', askBody.includes('I just checked myself'), askBody.replace(/\s+/g, ' ').slice(0, 120))
      await shot(pageA, '12-check-ask-missed-chat')
    })

    /* ---------- E. Teach-back from the lesson + offline retry (AC-PRC-11, AI-08) ---------- */
    await section('teach-back', async () => {
      let entryStarts = 0
      const countStart = (request) => {
        try { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/companion/checks') entryStarts++ } catch { /* ignore */ }
      }
      pageA.on('request', countStart)
      const writesBefore = requests.filter((r) => r.kind === 'check_write').length
      await pageA.goto(`${base}/app/courses/${seeded.subjectId}?open=lesson:${seeded.nodes['Passato prossimo'].nodeId}`)
      await waitText(pageA, 'Essere pairs with verbs of motion.', 25_000)
      const explain = pageA.getByRole('link', { name: /Explain it back/ }).first()
      await explain.waitFor({ timeout: 15_000 })
      const explainHref = await explain.getAttribute('href')
      check('AC-PRC-02 the lesson offers a teach-back check scoped to its topic', Boolean(explainHref && explainHref.startsWith('/app/check?purpose=teach') && explainHref.includes(seeded.topics['Passato prossimo'].id)), String(explainHref))
      await explain.click()
      await pageA.waitForURL((url) => url.pathname === '/app/check' && url.searchParams.get('purpose') === 'teach', { timeout: 15_000 })
      await waitText(pageA, 'Explain Passato prossimo', 20_000)
      await pageA.waitForTimeout(1500)
      const entryWrites = requests.filter((r) => r.kind === 'check_write').length - writesBefore
      check('AC-PRC-03/PRC-11 opening a check from a lesson starts one sitting with one model call', entryStarts === 1 && entryWrites === 1, `POST /checks=${entryStarts} check_write=${entryWrites}`)
      pageA.off('request', countStart)

      // Continue from a full page load (one resumed sitting) so the offline-retry steps are deterministic.
      await pageA.goto(`${base}/app/check?purpose=teach&topics=${seeded.topics['Passato prossimo'].id}`)
      await waitText(pageA, 'Explain Passato prossimo', 20_000)
      const startBtn = pageA.getByRole('button', { name: 'Start', exact: true }).filter({ visible: true }).first()
      if (await startBtn.count()) await startBtn.click()
      await waitText(pageA, 'Explain Passato prossimo to a classmate who missed the class.', 25_000)
      await pageA.locator('textarea[placeholder="Your answer"]').filter({ visible: true }).first().fill('Essere is for motion verbs like andare; the participle agrees with the subject.')
      await pageA.getByRole('group', { name: 'How sure are you?' }).filter({ visible: true }).getByRole('button').first().click()
      await waitText(pageA, 'Why does mangiare take avere instead?', 25_000)
      check('AC-AI-08 teach-back asks one follow-up question back before marking', true)
      await shot(pageA, '13-teachback-followup')
      await pageA.getByRole('textbox', { name: 'Your answer to the question back' }).fill('Because mangiare is not a verb of motion.')
      // Offline when the reply is sent: the answer must be kept and the mark retried, never lost.
      await contextA.setOffline(true)
      await pageA.getByRole('button', { name: 'Send', exact: true }).click()
      await waitText(pageA, "Couldn't mark this one", 30_000)
      const offlineText = await pageA.locator('body').innerText()
      check('AC-PRC-11 offline submission keeps the answer and says it could not be marked, with a retry', offlineText.includes("Couldn't mark this one") && offlineText.includes('Try again'), offlineText.replace(/\s+/g, ' ').slice(-120))
      await shot(pageA, '14-check-mark-failed-offline')
      await contextA.setOffline(false)
      await pageA.getByRole('button', { name: 'Try again', exact: true }).first().click()
      await waitText(pageA, 'Right', 30_000)
      const rows = (data(await api('GET', '/companion/checks')) ?? []).filter((c) => c.kind === 'explain')
      const doneRows = rows.filter((c) => c.answered_at)
      const explainRow = doneRows.at(-1)
      check('AC-PRC-11 retrying after the connection is back marks the same check once', doneRows.length === 1 && explainRow?.result === 'right' && explainRow?.follow_up_answer === 'Because mangiare is not a verb of motion.', `answered=${doneRows.length} result=${explainRow?.result}`)
      check('AC-PRC-11 a teach-back sitting is one check, not a duplicate batch', rows.length === 1, `explain rows=${rows.length}`)
      await shot(pageA, '15-check-mark-retried')
      // AC-PRC-06: the cited source opens the lesson it came from.
      const chip = pageA.getByRole('button', { name: 'Lesson · Passato prossimo' }).first()
      if (await chip.isVisible().catch(() => false)) {
        await chip.click()
        await pageA.waitForURL((url) => url.pathname.includes(`/app/courses/${seeded.subjectId}`) && url.searchParams.get('open') === `lesson:${seeded.nodes['Passato prossimo'].nodeId}`, { timeout: 15_000 })
        check('AC-PRC-06 clicking the cited source opens the lesson it came from', true)
      } else {
        check('AC-PRC-06 clicking the cited source opens the lesson it came from', false, 'no source chip on the teach-back result')
      }
    })

    /* ---------- F. AC-PRC-12 / PRC-08: Grades view ---------- */
    await section('grades', async () => {
      await pageA.goto(`${base}/app/courses/${seeded.subjectId}?tab=grades`)
      await waitText(pageA, 'Your grade', 20_000)
      const worth = pageA.getByRole('spinbutton', { name: 'What Quiz 1 is worth, % of the grade' })
      await worth.fill('30')
      await worth.press('Enter')
      await worth.blur()
      const mark = pageA.getByRole('spinbutton', { name: 'Your mark for Quiz 1, %' })
      await mark.fill('74')
      await mark.press('Enter')
      await mark.blur()
      await waitText(pageA, '74% so far', 20_000)
      const text = await pageA.locator('body').innerText()
      check('AC-PRC-12 grades entry: weight 30% and mark 74% give "74% so far" with what is left', text.includes('74% so far') && text.includes('From 1 mark, 30% of the grade.') && text.includes('70% still to come: Final.'), text.replace(/\s+/g, ' ').match(/Your grade.{0,200}/)?.[0] ?? '')
      check('AC-PRC-12 target score: the rest of the course needs about 69% to finish on 70% overall', text.includes("So far you have 74% on the 30% that's been marked.") && text.includes("To finish on 70% overall, you need about 69% on what's left."), text.replace(/\s+/g, ' ').match(/So far you have.{0,140}/)?.[0] ?? '')
      await shot(pageA, '16-grades-view')

      // ExamTools: the score the final needs for the grade picked.
      await pageA.getByRole('radiogroup', { name: "The grade you're after" }).getByRole('radio', { name: /B\+/ }).click()
      await waitText(pageA, '76% on the final gets you a B+', 15_000)
      await pageA.getByRole('radiogroup', { name: "The grade you're after" }).getByRole('radio', { name: /^A 85%/ }).click()
      await waitText(pageA, '90% on the final gets you a A', 15_000)
      check('AC-PRC-12 "The score you need" is calculated from weights and marks and follows the grade picked', true)
      await shot(pageA, '17-grades-exam-need')

      // Aim (grade_target): the view writes subjects.grade_target; the web host must keep it.
      const aim = pageA.getByRole('spinbutton', { name: "The overall mark you're aiming for, %" })
      await aim.fill('85')
      await aim.press('Enter')
      await aim.blur()
      await pageA.waitForTimeout(600)
      await pageA.reload()
      await waitText(pageA, '74% so far', 20_000)
      const aimAfter = await pageA.getByRole('spinbutton', { name: "The overall mark you're aiming for, %" }).inputValue()
      const aimText = await pageA.locator('body').innerText()
      check('AC-PRC-12 the aim (target score) the learner sets persists after a reload', aimAfter === '85', `value="${aimAfter}" after setting 85`)
      check('AC-PRC-12 what the rest needs follows the saved aim (85% overall needs about 90% on what is left)', aimText.includes('To finish on 85% overall, you need about 90% on what\'s left.'), aimText.replace(/\s+/g, ' ').match(/So far you have.{0,120}/)?.[0] ?? '')
      await shot(pageA, '18-grades-aim-after-reload')
      check('AC-PRC-12 the grade and weight persist after a reload', (await pageA.locator('body').innerText()).includes('74% so far'))

      // Today's grades card reads the same numbers, the course's saved aim included.
      await pageA.goto(`${base}/app`)
      await waitText(pageA, 'Grades', 25_000)
      await pageA.waitForFunction(() => (document.querySelector('main')?.innerText ?? '').includes('74%'), null, { timeout: 20_000 })
      const todayText = await pageA.locator('main').innerText()
      check('AC-HOME-03/AC-PRC-12 Today shows the real grade and what the rest needs', todayText.includes('74%') && /So far you have 74% on the 30% that's been marked/.test(todayText), todayText.replace(/\s+/g, ' ').match(/Grades.{0,160}/)?.[0] ?? '')
      check('AC-PRC-12 Today\'s grades card follows the saved aim of 85%', todayText.includes('To finish on 85% overall, you need about 90% on what\'s left.'), todayText.replace(/\s+/g, ' ').match(/To finish on.{0,80}/)?.[0] ?? '')
      await shot(pageA, '19-today-grades-card')
    })

    /* ---------- G. AC-PRC-08 / AC-PRC-12: deadline page compares readiness with the real grade ---------- */
    await section('deadline-readiness-vs-grade', async () => {
      await pageA.goto(`${base}/app/d/${seeded.quizId}`)
      await waitText(pageA, 'Readiness said 50%. You got 74%.', 25_000)
      // The "What it covers" rows come from a second async load (onMounted → c.load().then(loadReadiness));
      // wait for the rows themselves instead of reading the page the moment the header appears.
      await waitText(pageA, 'Checked ·', 15_000)
      await waitText(pageA, 'Missed in', 15_000)
      const text = await pageA.locator('body').innerText()
      check('AC-PRC-08 the deadline page compares what readiness said with the real grade', text.includes('Readiness said 50%. You got 74%.') && text.includes('You did better than your checks showed.'), text.replace(/\s+/g, ' ').match(/Readiness said.{0,80}/)?.[0] ?? '')
      check('AC-PRC-08 the deadline page lists its topics with their check state (checked vs missed)', text.includes('Passato prossimo') && text.includes('Ordering food') && /Checked · \d+ of \d+ right/.test(text) && /Missed in/.test(text))
      // D-2 (DEV-58): a hand-added source's confidence is translated, not the raw i18n key.
      check('D-2 the source standing on a deadline page is translated, not a raw i18n key', !/today\.confidence\./.test(text), text.includes('today.confidence.own') ? 'shows "today.confidence.own"' : '')
      await shot(pageA, '20-deadline-readiness-vs-grade', true)
    })

    /* ---------- H. AC-HOME-03 / HOME-04: Today after study, and every entry opens its object ---------- */
    await section('today', async () => {
      // Finish a lesson so course progress changes, then return to Today.
      await pageA.goto(`${base}/app/courses/${seeded.subjectId}?open=lesson:${seeded.nodes['Passato prossimo'].nodeId}`)
      await waitText(pageA, 'Essere pairs with verbs of motion.', 25_000)
      await pageA.getByRole('button', { name: 'Mark complete' }).first().click()
      await pageA.getByRole('button', { name: 'Completed' }).first().waitFor({ timeout: 20_000 })

      await pageA.goto(`${base}/app`)
      await waitText(pageA, 'Today', 25_000)
      await pageA.waitForFunction(() => !document.body.innerText.includes('Loading today'), null, { timeout: 25_000 }).catch(() => undefined)
      await pageA.waitForTimeout(800)
      const mainText = await pageA.locator('main').innerText()
      check('AC-HOME-03 Today reflects the course, the completed lesson, the review state and the grade from real data', mainText.includes('Italian to B1') && mainText.includes('74%') && /Lecture: Passato prossimo|Grammar lab/.test(mainText), mainText.replace(/\s+/g, ' ').slice(0, 220))
      await shot(pageA, '21-today-after-study', true)

      // Coming up → the deadline page (below the fold, scroll into view).
      const dueSection = pageA.locator('section[aria-labelledby="today-due"]')
      const dueVisible = await dueSection.count()
      check('AC-HOME-04 Today lists the deadlines due soon ("Coming up") from real data', dueVisible > 0 && (await dueSection.innerText()).includes('Final'), `sections=${dueVisible}`)
      if (dueVisible > 0) {
        await dueSection.scrollIntoViewIfNeeded()
        await dueSection.getByRole('link', { name: /Final/ }).first().click()
        await pageA.waitForURL((url) => url.pathname === `/app/d/${seeded.finalId}`, { timeout: 15_000 })
        check('AC-HOME-04 a Today "Coming up" deadline opens its deadline page', true)
      }

      // The pick opens the thing it stands for (course/lesson).
      await pageA.goto(`${base}/app`)
      await waitText(pageA, 'Today', 25_000)
      await pageA.waitForTimeout(800)
      const heroLink = pageA.locator('main a[href*="/app/courses/"]').first()
      if (await heroLink.count()) {
        await heroLink.click()
        await pageA.waitForURL((url) => url.pathname.startsWith('/app/courses/'), { timeout: 15_000 })
        check('AC-HOME-04 the Today pick opens its object (course/lesson)', pageA.url().includes(`/app/courses/${seeded.subjectId}`), pageA.url().replace(base, ''))
      } else {
        check('AC-HOME-04 the Today pick opens its object (course/lesson)', false, 'no hero link')
      }

      // Week block → class opens the course at that class; week header opens the calendar.
      await pageA.goto(`${base}/app`)
      await waitText(pageA, 'Today', 25_000)
      await pageA.waitForTimeout(800)
      await pageA.getByRole('link', { name: 'plan' }).first().click()
      await pageA.waitForURL((url) => url.pathname === '/app/calendar', { timeout: 15_000 })
      check('AC-HOME-04 the Today week header opens the calendar', true)
      await pageA.goBack()
      await waitText(pageA, 'Today', 25_000)
      await pageA.waitForTimeout(800)
      // Inside <main>, and only the class link: the assistant dock beside it can also name the class.
      const classBlock = pageA.locator('main a[href*="open=class"]').filter({ hasText: 'Grammar lab' }).first()
      if (await classBlock.count()) {
        await classBlock.scrollIntoViewIfNeeded()
        await classBlock.click()
        await pageA.waitForURL((url) => url.pathname.startsWith('/app/courses/'), { timeout: 15_000 })
        // openClass() opens or creates the class's lecture note and the address settles on ?open=note:<id>
        // (a transient ?open=class:<id> comes first), so wait for the opened object and the class's name.
        await pageA.waitForURL((url) => url.pathname.startsWith('/app/courses/') && /[?&]open=(class|note)(%3A|:)/.test(url.search), { timeout: 15_000 }).catch(() => undefined)
        const classNoteShown = await pageA.getByText('Grammar lab').first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
        const opened = pageA.url().replace(base, '')
        check('AC-HOME-04 a Today week class block opens the course at that class', opened.startsWith(`/app/courses/${seeded.subjectId}`) && classNoteShown, opened)
      } else {
        check('AC-HOME-04 a Today week class block opens the course at that class', false, 'no class block on Today')
      }

      // Add a task on Today, tick it, move it to tomorrow: Today stays consistent across reloads.
      await pageA.goto(`${base}/app`)
      const addTask = pageA.getByRole('button', { name: 'Add a task', exact: true }).first()
      await addTask.waitFor({ timeout: 20_000 })
      await addTask.click()
      const input = pageA.getByRole('textbox', { name: 'Add a task for today' })
      await input.fill('Revise joins 20 min')
      await input.press('Enter')
      const tick = pageA.getByRole('checkbox', { name: /Revise joins/ })
      await tick.waitFor({ timeout: 15_000 })
      check('AC-PLN-01 a task added on Today appears in the day\'s plan', (await pageA.locator('main').innerText()).includes('Revise joins'))
      // Postpone a second task: the add form stays open after Enter.
      await pageA.getByRole('textbox', { name: 'Add a task for today' }).fill('Draft essay 20 min')
      await pageA.getByRole('textbox', { name: 'Add a task for today' }).press('Enter')
      await pageA.getByRole('checkbox', { name: /Draft essay/ }).waitFor({ timeout: 15_000 })
      await pageA.getByRole('button', { name: 'More for Draft essay', exact: true }).click()
      await pageA.getByRole('menuitem', { name: 'Move to tomorrow', exact: true }).click()
      await pageA.getByRole('checkbox', { name: /Draft essay/ }).waitFor({ state: 'detached', timeout: 20_000 })
      await pageA.reload()
      await pageA.getByRole('checkbox', { name: /Revise joins/ }).waitFor({ timeout: 20_000 })
      check('AC-PLN-01 "Move to tomorrow" moves a task off today\'s plan and stays moved after a reload', (await pageA.getByRole('checkbox', { name: /Draft essay/ }).count()) === 0, `still on today's plan=${await pageA.getByRole('checkbox', { name: /Draft essay/ }).count()}`)
      // Tick a task done: it stays done after a reload.
      await pageA.getByRole('checkbox', { name: /Revise joins/ }).click()
      await pageA.waitForFunction(() => document.querySelector('button[role="checkbox"][aria-label="Done: Revise joins"]')?.getAttribute('aria-checked') === 'true', { timeout: 10_000 })
      await shot(pageA, '22-today-plan-updated')
      await pageA.reload()
      await pageA.getByRole('checkbox', { name: 'Done: Revise joins' }).waitFor({ timeout: 20_000 })
      check('AC-PLN-01 a completed plan task stays done after a reload', true)

      // AC-PLN-08: overdue work is shown as overdue and has its fix (move to today).
      const lateTask = await post('/companion/plan-tasks', { id: uuid(), date: todayKey(-1), kind: 'own', title: 'Late reading', minutes: 15, position: 0 })
      check('AC-PLN-08 seeded an overdue task for yesterday', Boolean(lateTask?.id))
      await pageA.reload()
      await waitText(pageA, 'task is behind', 20_000)
      const nudge = await pageA.locator('main').innerText()
      check('AC-PLN-08 an unfinished task from an earlier day is called out with its fix', /1 task is behind/.test(nudge) && nudge.includes('Move one') && nudge.includes('Late reading'), nudge.replace(/\s+/g, ' ').match(/1 task is behind.{0,60}/)?.[0] ?? '')
      await shot(pageA, '22b-today-overdue-nudge')
      await pageA.getByRole('button', { name: 'Move one', exact: true }).first().click()
      await pageA.getByRole('checkbox', { name: /Late reading/ }).waitFor({ timeout: 15_000 })
      const lateAfter = (data(await api('GET', '/companion/plan-tasks')) ?? []).find((t) => t.id === lateTask.id)
      check('AC-PLN-08 "Move one" fixes the overdue task: its date is today and it joins the plan', lateAfter?.date === todayKey() && (await pageA.getByRole('checkbox', { name: /Late reading/ }).count()) === 1, `date=${lateAfter?.date}`)
      // an unfinished deadline from yesterday is overdue too
      await post('/companion/deadlines', { subject_id: seeded.subjectId, kind: 'assignment', title: 'Late essay', due_at: new Date(Date.now() - 86_400_000).toISOString().replace(/\.\d+Z$/, '+00:00'), weight_pct: 10 })
    })

    /* ---------- H2. AC-PLN-02: the pace card adjusts the plan's time and goal ---------- */
    await section('pace-card', async () => {
      const goals = (await api('GET', '/companion/goals')).json.data
      const goal = goals.find((g) => g.status === 'active')
      await patch(`/companion/goals/${goal.id}`, { starts_on: todayKey(-21), ends_on: todayKey(30) })
      await pageA.goto(`${base}/app`)
      await waitText(pageA, 'Today', 25_000)
      await pageA.waitForFunction(() => !document.body.innerText.includes('Loading today'), null, { timeout: 25_000 }).catch(() => undefined)
      await pageA.getByRole('link', { name: 'Courses', exact: true }).first().click()
      await pageA.waitForURL((url) => url.pathname === '/app/courses', { timeout: 15_000 })
      await pageA.getByRole('link', { name: /Italian to B1/ }).first().click()
      await pageA.waitForURL((url) => url.pathname.startsWith(`/app/courses/${seeded.subjectId}`), { timeout: 15_000 })
      await pageA.getByRole('button', { name: /^Path/ }).first().click()
      // The path list (not the map) carries the pace note.
      const listTab = pageA.getByRole('button', { name: 'List', exact: true }).filter({ visible: true }).first()
      if (await listTab.count()) await listTab.click()
      const paceCard = pageA.locator('section').filter({ hasText: 'Pick one:' }).first()
      const moveBtn = paceCard.getByRole('button', { name: /^Move to / }).first()
      const addBtn = paceCard.getByRole('button', { name: /^Add / }).first()
      const paceShown = await moveBtn.count()
      check('AC-PLN-02 the course path shows the pace note with its two fixes when the plan slips', paceShown > 0 && (await addBtn.count()) > 0, `move=${paceShown} add=${await addBtn.count()}`)
      await shot(pageA, '22c-course-pace-card')
      if (paceShown > 0) {
        const beforeGoal = (await api('GET', '/companion/goals')).json.data.find((g) => g.id === goal.id)
        await moveBtn.click()
        await until(async () => {
          const now = (await api('GET', '/companion/goals')).json.data.find((g) => g.id === goal.id)
          return now?.ends_on && now.ends_on !== beforeGoal.ends_on ? now : null
        }, 10_000, 300).catch(() => null)
        const afterGoal = (await api('GET', '/companion/goals')).json.data.find((g) => g.id === goal.id)
        check('AC-PLN-02 moving the finish line saves the goal\'s new end date', afterGoal?.ends_on !== beforeGoal.ends_on && afterGoal?.ends_on > beforeGoal?.ends_on, `ends_on ${beforeGoal?.ends_on} -> ${afterGoal?.ends_on}`)
        const slotsBefore = (data(await api('GET', '/companion/slots')) ?? []).length
        await addBtn.click()
        const slotsAfter = await until(async () => {
          const slots = data(await api('GET', '/companion/slots')) ?? []
          return slots.length > slotsBefore ? slots : null
        }, 10_000, 300).catch(() => null)
        check('AC-PLN-02 adding a study day saves a new weekly study slot the planner uses', Boolean(slotsAfter), `slots ${slotsBefore} -> ${slotsAfter?.length ?? slotsBefore}`)
        const plan = data(await api('GET', `/companion/today?date=${todayKey()}`))
        check('AC-PLN-02 the plan is redrawn around the changed goal and slot', plan.plan.tasks.length > 0, `plan tasks=${plan.plan.tasks.length}`)
      }
    })

    /* ---------- I. AC-PLN-04: tasks board, task page fields, list view ---------- */
    await section('tasks', async () => {
      await pageA.goto(`${base}/app/tasks`)
      await pageA.locator('[data-col="todo"]').waitFor({ timeout: 25_000 })
      await pageA.locator('[data-col="doing"]').waitFor({ state: 'attached', timeout: 10_000 })
      await pageA.locator('[data-col="done"]').waitFor({ state: 'attached', timeout: 10_000 })
      const boardText = await pageA.locator('body').innerText()
      check('AC-PLN-04 the board shows To do / Doing / Done columns with the deadlines and tasks', boardText.includes('Quiz 1') && boardText.includes('Final') && boardText.includes('To do') && boardText.includes('Doing') && boardText.includes('Done'), boardText.replace(/\s+/g, ' ').slice(0, 120))
      const lateCard = pageA.getByRole('link', { name: 'Late essay', exact: true }).first()
      const lateVisible = await lateCard.count()
      const lateRose = lateVisible ? (await lateCard.locator('.bg-rose-soft').count()) > 0 : false
      check('AC-PLN-08 an overdue deadline shows on the board with the overdue (rose) marker', lateVisible > 0 && lateRose, `card=${lateVisible} rose=${lateRose}`)
      await shot(pageA, '23-tasks-board')

      // New task dialog: title, priority High, day today.
      await pageA.getByRole('button', { name: 'New task', exact: true }).first().click()
      const dialog = pageA.getByRole('dialog')
      await dialog.waitFor({ timeout: 10_000 })
      await dialog.locator('#new-task-title').fill('Write outline')
      await dialog.getByRole('button', { name: /Priority/ }).click()
      await pageA.getByRole('menuitemradio', { name: /^High/ }).click()
      await dialog.getByRole('button', { name: /^Day$/ }).click()
      await pageA.getByRole('menuitem', { name: /^Today/ }).click()
      await dialog.getByRole('button', { name: 'Add task', exact: true }).last().click()
      await dialog.waitFor({ state: 'detached', timeout: 15_000 })
      await waitText(pageA, 'Write outline', 20_000)
      await shot(pageA, '24-tasks-new-card')

      // Task page: note, step, priority.
      await pageA.getByRole('link', { name: 'Write outline', exact: true }).first().click()
      await pageA.waitForURL((url) => /\/app\/tasks\/[0-9a-f-]{36}$/.test(url.pathname), { timeout: 15_000 })
      await waitText(pageA, 'Steps', 20_000)
      await pageA.getByRole('textbox', { name: /Add a step/ }).fill('Draft the intro')
      await pageA.getByRole('textbox', { name: /Add a step/ }).press('Enter')
      await pageA.waitForTimeout(700)
      // A checklist step is an input whose value is the step text; body.innerText does not carry input values.
      const stepKept = await until(async () => (await pageA.getByRole('textbox', { name: 'Step: Draft the intro' }).count()) === 1, 5000, 150).catch(() => false)
      check('AC-PLN-04 a checklist step added on a task page is kept', stepKept)
      // Note (detail) is a field the host does keep.
      await pageA.getByRole('button', { name: /Add a note: what it/ }).click()
      await pageA.getByRole('textbox', { name: 'Note' }).fill('Draft the intro, then the body.')
      await pageA.getByRole('button', { name: 'Save', exact: true }).click()
      await pageA.waitForTimeout(600)
      await shot(pageA, '25-task-page')

      // Reload: the note, the priority and the steps the tracker wrote must persist (AC-PLN-04).
      await pageA.reload()
      await waitText(pageA, 'Write outline', 20_000)
      const reloaded = await pageA.locator('body').innerText()
      check('AC-PLN-04 a task note persists after a reload', reloaded.includes('Draft the intro, then the body.'))
      const stepBack = await pageA.getByRole('textbox', { name: 'Step: Draft the intro' }).waitFor({ timeout: 5000 }).then(() => true).catch(() => false)
      check('AC-PLN-04 a task\'s priority and checklist steps persist after a reload', stepBack && reloaded.includes('High'), `step=${stepBack} priority=${reloaded.includes('High')}`)
      await shot(pageA, '26-task-page-after-reload')

      // Move the card to Doing from the board; reload and see whether the column stuck.
      await pageA.goto(`${base}/app/tasks`)
      await waitText(pageA, 'Write outline', 20_000)
      await pageA.getByRole('button', { name: 'More for Write outline', exact: true }).click()
      await pageA.getByRole('menuitem', { name: 'Move to Doing' }).click()
      await pageA.waitForTimeout(800)
      check('AC-PLN-04 moving a card to Doing puts it in the Doing column', (await pageA.locator('[data-col="doing"]').innerText()).includes('Write outline'))
      await pageA.reload()
      await waitText(pageA, 'Write outline', 20_000)
      const doingAfter = await pageA.locator('[data-col="doing"]').innerText()
      const todoAfter = await pageA.locator('[data-col="todo"]').innerText()
      check('AC-PLN-04 a card moved to Doing stays in Doing after a reload', doingAfter.includes('Write outline') && !todoAfter.includes('Write outline'), `doing=${doingAfter.includes('Write outline')} todo=${todoAfter.includes('Write outline')}`)
      await shot(pageA, '27-task-doing-after-reload')

      // List view and search.
      await pageA.getByRole('tab', { name: 'List' }).click()
      await waitText(pageA, 'Write outline', 15_000)
      check('AC-PLN-04 the task list view renders the same tasks', (await pageA.locator('body').innerText()).includes('Write outline'))
      await pageA.getByRole('searchbox', { name: 'Find a task' }).fill('zzzz')
      await pageA.waitForFunction(() => !document.querySelector('main')?.innerText.includes('Write outline'), null, { timeout: 10_000 }).catch(() => undefined)
      check('AC-PLN-04 the task search filters and shows an empty state', !(await pageA.locator('body').innerText()).includes('Write outline'))
      await pageA.getByRole('searchbox', { name: 'Find a task' }).fill('')

      // Delete the task from its menu: it leaves the board and the server.
      await pageA.goto(`${base}/app/tasks`)
      await waitText(pageA, 'Write outline', 20_000)
      await pageA.getByRole('button', { name: 'More for Write outline', exact: true }).click()
      await pageA.getByRole('menuitem', { name: /Delete/ }).click()
      await pageA.waitForFunction(() => !document.querySelector('main')?.innerText.includes('Write outline'), null, { timeout: 15_000 })
      // The delete waits under its Undo toast (6 s) before it is sent.
      const own = await until(async () => {
        const rows = (data(await api('GET', '/companion/plan-tasks')) ?? []).filter((t) => t.title === 'Write outline')
        return rows.length === 0 ? [] : null
      }, 12_000, 500).catch(() => null)
      check('AC-PLN-04 deleting a task removes it from the board and the server', Array.isArray(own), own === null ? 'still there after 12s' : '')
    })

    /* ---------- J. AC-PLN-02 / PLN-03 / PLN-06 / PLN-08: calendar views, navigation, peek, plan my week ---------- */
    await section('calendar', async () => {
      await pageA.goto(`${base}/app/calendar`)
      await waitText(pageA, 'Calendar', 25_000)
      await pageA.waitForFunction(() => !document.body.innerText.includes('Loading the calendar'), null, { timeout: 25_000 }).catch(() => undefined)
      await pageA.waitForTimeout(700)
      const weekText = await pageA.locator('body').innerText()
      check('AC-PLN-03 the week view shows classes and deadlines from real data', weekText.includes('Grammar lab') && weekText.includes('Quiz 1'), weekText.replace(/\s+/g, ' ').slice(0, 200))
      const hasStudyBlock = (data(await api('GET', `/companion/today?date=${todayKey()}`)).plan?.tasks ?? []).length > 0
      check('AC-PLN-02/PLN-03 the week view places the day\'s plan blocks on their days', !hasStudyBlock || weekText.includes('To do'), `planned=${hasStudyBlock}`)
      await shot(pageA, '28-calendar-week')

      // Week navigation.
      const heading = () => pageA.locator('header h1').first().innerText()
      const before = await heading()
      await pageA.getByRole('button', { name: 'Next week' }).click()
      await pageA.waitForFunction((prev) => document.querySelector('header h1')?.innerText !== prev, before, { timeout: 10_000 })
      const after = await heading()
      check('AC-PLN-03 the calendar steps to another week and back', after !== before)
      await pageA.getByRole('button', { name: 'Today', exact: true }).click()
      await pageA.waitForFunction((prev) => document.querySelector('header h1')?.innerText === prev, before, { timeout: 10_000 })

      // Month view and day pick.
      await pageA.getByRole('tab', { name: 'Month' }).click()
      await waitText(pageA, 'Quiz 1', 15_000)
      await pageA.waitForTimeout(400)
      const monthText = await pageA.locator('body').innerText()
      check('AC-PLN-03 the month view shows the deadlines of the month with classes and study counts', monthText.includes('Quiz 1') && /class|study/i.test(monthText), monthText.replace(/\s+/g, ' ').slice(0, 160))
      await shot(pageA, '29-calendar-month')
      const day = new Date(Date.now() + 4 * 86_400_000)
      const dayButton = pageA.getByRole('button', { name: new RegExp(`Open the week of .*${day.getDate()}`) }).first()
      if (await dayButton.count()) {
        await dayButton.click()
        await pageA.waitForFunction(() => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.includes('Week'), null, { timeout: 10_000 })
        check('AC-PLN-03 picking a day in the month opens its week', true)
      } else {
        await pageA.getByRole('tab', { name: 'Week' }).click()
        check('AC-PLN-03 picking a day in the month opens its week', false, 'day cell not found')
      }

      // All deadlines (list) view.
      await pageA.getByRole('tab', { name: 'All deadlines' }).click()
      await waitText(pageA, 'Final', 15_000)
      const agendaText = await pageA.locator('body').innerText()
      check('AC-PLN-03 the list (All deadlines) view lists the upcoming deadlines by week', agendaText.includes('Final') && /week|Later/i.test(agendaText), agendaText.replace(/\s+/g, ' ').slice(0, 160))
      await shot(pageA, '30-calendar-agenda')

      // Back to the week that holds the seeded final (10 days out): its entry opens the deadline from the peek.
      // The date query makes the week independent of which weekday the suite runs on, and the grid is searched
      // inside <main>: the assistant dock beside it also has a "…Final…" button (a suggested question).
      await pageA.goto(`${base}/app/calendar?date=${todayKey(10)}`)
      const grid = pageA.locator('main')
      const finalChip = grid.getByRole('button', { name: /Final/ }).first()
      await finalChip.waitFor({ timeout: 15_000 })
      await finalChip.click()
      const peek = pageA.getByRole('dialog')
      await peek.waitFor({ timeout: 10_000 })
      await shot(pageA, '31-calendar-peek')
      await peek.getByRole('link', { name: 'Open', exact: true }).click()
      await pageA.waitForURL((url) => url.pathname === `/app/d/${seeded.finalId}`, { timeout: 15_000 })
      check('AC-PLN-03 clicking a calendar entry opens the deadline it stands for', true)

      // "Plan my week": a block moved by hand stays where it was put (AC-PLN-06).
      const todayPlan = data(await api('GET', `/companion/today?date=${todayKey()}`)).plan.tasks
      const planned = todayPlan.find((t) => t.kind !== 'own' && t.kind !== 'check' && !t.done_at)
      if (planned) {
        await patch(`/companion/plan-tasks/${planned.id}`, { date: todayKey(1) })
        await pageA.goto(`${base}/app/calendar`)
        await waitText(pageA, 'Plan my week', 25_000)
        await pageA.getByRole('button', { name: 'Plan my week' }).first().click()
        await waitText(pageA, 'Your week is planned', 20_000).catch(() => undefined)
        await pageA.waitForTimeout(600)
        const afterPlan = data(await api('GET', `/companion/today?date=${todayKey()}`)).plan.tasks
        const again = afterPlan.filter((t) => t.title === planned.title && t.id !== planned.id)
        const onTomorrow = data(await api('GET', `/companion/today?date=${todayKey(1)}`)).plan.tasks.filter((t) => t.title === planned.title)
        check('AC-PLN-06 "Plan my week" leaves a block moved by hand where it was put (no second copy on the old day)', again.length === 0 && onTomorrow.length >= 1, `title="${planned.title}" re-planned=${again.length} tomorrow=${onTomorrow.length}`)
        await shot(pageA, '32-calendar-plan-my-week')
      } else {
        check('AC-PLN-06 "Plan my week" leaves a block moved by hand where it was put (no second copy on the old day)', false, 'no planned task to move')
      }
    })

    /* ---------- K. AC-PLN-05 / PLN-07 / PLN-09: deadline editing, timezone/format and reminders in the UI ---------- */
    await section('deadline-and-settings', async () => {
      await pageA.goto(`${base}/app/d/${seeded.finalId}`)
      await waitText(pageA, 'Final', 25_000)
      const actions = await pageA.locator('main button, main a').evaluateAll((els) => els.map((el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean))
      const editDelete = actions.filter((label) => /^(edit|delete|remove|rename)\b/i.test(label) || /\b(delete|remove) (deadline|final)\b/i.test(label))
      check('AC-PLN-05 the deadline page offers edit and delete for date, time, course and kind', editDelete.length >= 2, `controls=${editDelete.join('|') || 'none'}`)
      await shot(pageA, '33-deadline-page')

      await pageA.goto(`${base}/app/courses/${seeded.subjectId}?tab=deadlines`)
      await waitText(pageA, 'Next up', 25_000)
      const deadlinesText = await pageA.locator('body').innerText()
      check('AC-PLN-05 the course Deadlines view shows the deadlines with weight, date and standing', deadlinesText.includes('Quiz 1') && deadlinesText.includes('Final') && deadlinesText.includes('30% of the grade'), deadlinesText.replace(/\s+/g, ' ').slice(0, 160))
      await shot(pageA, '34-course-deadlines')

      await pageA.goto(`${base}/app/settings?section=preferences`)
      await waitText(pageA, 'Times are shown in', 20_000)
      const prefsText = await pageA.locator('body').innerText()
      const tzControls = await pageA.locator('select, input[type="time"], input[type="number"], input[type="search"]').evaluateAll((els) => els.filter((el) => /zone|time|date|format|remind|notif/i.test(`${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('name') ?? ''} ${el.id}`)).length)
      check('AC-PLN-07 the time zone can be changed from Settings', tzControls > 0, `controls=${tzControls}`)
      const dateFormat = await pageA.locator('select, button, input').evaluateAll((els) => els.filter((el) => /date format|date-format|dateformat/i.test(`${el.getAttribute('aria-label') ?? ''} ${el.textContent ?? ''}`)).length)
      check('AC-PLN-07 a date format setting exists and can be changed', dateFormat > 0, `controls=${dateFormat}`)
      const switches = await pageA.locator('button[role="switch"]').evaluateAll((els) => els.map((el) => {
        const id = el.getAttribute('aria-labelledby')
        return (id ? document.getElementById(id)?.textContent : el.getAttribute('aria-label'))?.replace(/\s+/g, ' ').trim() ?? ''
      }))
      const reminderSwitches = switches.filter((label) => /Today's plan|Deadlines and exams|Flashcards due|Browser notifications/i.test(label))
      check('AC-R-01 reminder / notification switches exist in Settings (the D-8 XFAIL guard is now a plain check)', /remind/i.test(prefsText) && reminderSwitches.length === 4, `switches=${switches.join(', ')}`)
      await shot(pageA, '35-settings-preferences')
    })

    /* ---------- L. AC-PLN-09 / D-8: reminders, browser channel, Activity states, seven locales (AC-R-01..03, 08..14) ---------- */
    await section('reminders-notifications', async () => {
      await remPrefs()
      await readAllNotifications()

      /* --- AC-R-01: the Reminders group, its order and its defaults --- */
      await pageA.goto(`${base}/app/settings?section=preferences`)
      await waitText(pageA, 'Times are shown in', 20_000)
      const switchLabels = await pageA.locator('button[role="switch"]').evaluateAll((els) => els.map((el) => {
        const id = el.getAttribute('aria-labelledby')
        return (id ? document.getElementById(id)?.textContent : el.getAttribute('aria-label'))?.replace(/\s+/g, ' ').trim() ?? ''
      }))
      const reminderLabels = ["Today's plan", 'Deadlines and exams', 'Flashcards due', 'Browser notifications']
      // Since DEV-93 the Share row is a single-user fact, not a switch; the two older switches are Quiet AI and try-first.
      const olderSwitches = ['Quiet AI', 'Make me try first']
      const reminderSwitches = reminderLabels.map((name) => pageA.getByRole('switch', { name }))
      const checked = []
      for (const sw of reminderSwitches) checked.push((await sw.count()) ? await sw.getAttribute('aria-checked') : null)
      const prefsText = await pageA.locator('body').innerText()
      const lowerPrefs = prefsText.toLowerCase()
      const order = [lowerPrefs.indexOf('share my results'), lowerPrefs.indexOf('reminders'), lowerPrefs.indexOf('language')]
      check(
        'AC-R-01 the Reminders group sits after the older switches and before Language, with the four defaults',
        /remind/i.test(prefsText) &&
          switchLabels.length === olderSwitches.length + reminderLabels.length &&
          switchLabels.slice(0, olderSwitches.length).join('|') === olderSwitches.join('|') &&
          switchLabels.slice(-4).join('|') === reminderLabels.join('|') &&
          checked.join(',') === 'true,true,true,false' &&
          order[0] >= 0 && order[1] > order[0] && order[2] > order[1],
        `labels=${switchLabels.join(', ')} checked=${checked.join(',')} order=${order.join('/')}`,
      )

      /* --- AC-R-02: click saves all four keys, refresh and another session read it back --- */
      const [saveResp] = await Promise.all([
        pageA.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/profile' && r.request().method() === 'PATCH', { timeout: 15_000 }),
        reminderSwitches[0].click(),
      ])
      const savedBody = await saveResp.json().catch(() => null)
      const savedReminders = savedBody?.user?.preferences?.companion?.reminders ?? savedBody?.data?.user?.preferences?.companion?.reminders
      check(
        "AC-R-02 turning Today's plan off sends the complete four-key reminders object",
        saveResp.status() === 200 && savedReminders?.plan === false && savedReminders?.deadlines === true && savedReminders?.reviews === true && savedReminders?.browser === false,
        `status=${saveResp.status()} reminders=${JSON.stringify(savedReminders)}`,
      )
      await pageA.reload()
      await waitText(pageA, 'Times are shown in', 20_000)
      const afterReload = await pageA.getByRole('switch', { name: "Today's plan" }).getAttribute('aria-checked')
      check('AC-R-02 the switch stays off after a reload', afterReload === 'false', `aria-checked=${afterReload}`)

      const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
      const pageB = await contextB.newPage()
      track(pageB)
      watchPage(pageB, 'B-rem')
      await pageB.goto(`${base}/app/settings?section=preferences`)
      await pageB.waitForURL((url) => url.pathname === '/login', { timeout: 15_000 })
      await login(pageB)
      await pageB.waitForURL((url) => url.pathname !== '/login', { timeout: 15_000 })
      await pageB.goto(`${base}/app/settings?section=preferences`)
      await waitText(pageB, 'Times are shown in', 20_000)
      const otherDevice = await pageB.getByRole('switch', { name: "Today's plan" }).getAttribute('aria-checked')
      await contextB.close()
      check('AC-R-02 a second browser session reads the saved switch as off', otherDevice === 'false', `aria-checked=${otherDevice}`)

      const [restoreResp] = await Promise.all([
        pageA.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/profile' && r.request().method() === 'PATCH', { timeout: 15_000 }),
        pageA.getByRole('switch', { name: "Today's plan" }).click(),
      ])
      check('AC-R-02 turning the switch back on saves again', restoreResp.status() === 200 && (await pageA.getByRole('switch', { name: "Today's plan" }).getAttribute('aria-checked')) === 'true')

      /* --- AC-R-03: a failed PATCH rolls back and toasts --- */
      await pageA.route('**/api/auth/profile', (route) =>
        route.request().method() === 'PATCH'
          ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Server error' }) })
          : route.continue())
      const deadlinesSwitch = pageA.getByRole('switch', { name: 'Deadlines and exams' })
      await deadlinesSwitch.click()
      await waitText(pageA, "That setting didn't save. Try again.", 10_000)
      const rolledBack = await deadlinesSwitch.getAttribute('aria-checked')
      await pageA.unroute('**/api/auth/profile')
      check('AC-R-03 a failed save rolls the switch back to its saved state beside the error toast', rolledBack === 'true', `aria-checked=${rolledBack}`)

      /* --- AC-R-08: Activity row, read, persist, Mark all read --- */
      await readAllNotifications()
      await soonDeadline('Badge check', 12)
      await pageA.reload()
      await waitText(pageA, 'Times are shown in', 20_000)
      const bell = bellButton(pageA)
      await bell.waitFor({ timeout: 10_000 })
      // The unread dot appears once the notifications poll answers after the reload.
      await bell.locator('span.bg-rose').first().waitFor({ timeout: 10_000 }).catch(() => undefined)
      check('AC-R-08 the bell shows an unread dot after a new reminder arrives', (await bell.locator('span.bg-rose').count()) > 0)
      await bell.click()
      let dialog = pageA.getByRole('dialog')
      await dialog.waitFor({ timeout: 10_000 })
      const rowButton = dialog.getByRole('button', { name: /Badge check is due/ })
      await rowButton.waitFor({ timeout: 10_000 })
      const rowText = (await rowButton.innerText()).replace(/\s+/g, ' ')
      const relText = (await rowButton.locator('span.num').innerText()).trim()
      check(
        'AC-R-08 the Activity panel shows the reminder title, body and relative time',
        /Badge check is due (today|tomorrow) \d{2}:\d{2}/.test(rowText) && rowText.includes('Italian to B1 · quiz') && relText.length > 0,
        `row="${rowText}" relative="${relText}"`,
      )
      const [readResp] = await Promise.all([
        pageA.waitForResponse((r) => /\/api\/notifications\/\d+\/read$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST', { timeout: 10_000 }),
        rowButton.click(),
      ])
      await pageA.waitForTimeout(200)
      const rowReadNow = await rowButton.locator('span.bg-border-dashed').count()
      const bellDotAfterRead = await bell.locator('span.bg-rose').count()
      check('AC-R-08 clicking a row marks it read on the server and clears both unread dots', readResp.status() === 200 && rowReadNow === 1 && bellDotAfterRead === 0, `status=${readResp.status()} rowRead=${rowReadNow} bellDot=${bellDotAfterRead}`)
      await pageA.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden', timeout: 10_000 })

      await pageA.reload()
      await waitText(pageA, 'Times are shown in', 20_000)
      await pageA.waitForTimeout(500)
      const bellDotPersisted = await bellButton(pageA).locator('span.bg-rose').count()
      await bellButton(pageA).click()
      dialog = pageA.getByRole('dialog')
      await dialog.waitFor({ timeout: 10_000 })
      const persistedRow = dialog.getByRole('button', { name: /Badge check is due/ })
      await persistedRow.waitFor({ timeout: 10_000 })
      const persistedRead = await persistedRow.locator('span.bg-border-dashed').count()
      check('AC-R-08 the read state survives a reload', bellDotPersisted === 0 && persistedRead === 1, `bellDot=${bellDotPersisted} rowRead=${persistedRead}`)
      await pageA.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden', timeout: 10_000 })

      await soonDeadline('Lab quiz', 13)
      await soonDeadline('Essay draft', 14)
      await pageA.reload()
      await waitText(pageA, 'Times are shown in', 20_000)
      await pageA.waitForTimeout(500)
      await bellButton(pageA).click()
      dialog = pageA.getByRole('dialog')
      await dialog.waitFor({ timeout: 10_000 })
      await dialog.getByRole('button', { name: /Lab quiz is due/ }).waitFor({ timeout: 10_000 })
      const markAll = dialog.getByRole('button', { name: 'Mark all read' })
      await markAll.waitFor({ timeout: 10_000 })
      const readStatuses = []
      const onReadResponse = (response) => {
        if (/\/api\/notifications\/\d+\/read$/.test(new URL(response.url()).pathname) && response.request().method() === 'POST') readStatuses.push(response.status())
      }
      pageA.on('response', onReadResponse)
      await markAll.click()
      await until(() => readStatuses.length >= 2, 10_000, 100)
      pageA.off('response', onReadResponse)
      await pageA.waitForTimeout(200)
      const unreadLeft = await dialog.locator('ul span.bg-brand').count()
      const bellDotAfterAll = await bellButton(pageA).locator('span.bg-rose').count()
      check('AC-R-08 Mark all read marks every unread row and clears the bell dot', readStatuses.length === 2 && readStatuses.every((s) => s === 200) && unreadLeft === 0 && bellDotAfterAll === 0, `reads=${readStatuses.join(',')} unread=${unreadLeft} bellDot=${bellDotAfterAll}`)
      await pageA.reload()
      await waitText(pageA, 'Times are shown in', 20_000)
      await pageA.waitForTimeout(500)
      check('AC-R-08 all-read state persists after a reload', (await bellButton(pageA).locator('span.bg-rose').count()) === 0)
      const missingRead = await api('POST', '/notifications/999999/read')
      check('AC-R-08 POST /notifications/999999/read answers 404', missingRead.status === 404 && missingRead.json?.message === 'Notification not found.', `status=${missingRead.status}`)

      /* --- AC-R-09: empty states N1 and N2 (a mocked empty list) --- */
      let mockMode = 'empty'
      const notifyRoute = async (route) => {
        if (route.request().method() !== 'GET') return route.continue()
        if (mockMode === 'empty') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) })
        if (mockMode === 'fail') return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Server error' }) })
        return route.continue()
      }
      await remPrefs()
      await pageA.route('**/api/notifications', notifyRoute)
      await pageA.goto(`${base}/app/settings?section=preferences`)
      await waitText(pageA, 'Times are shown in', 20_000)
      await pageA.waitForTimeout(400)
      await bellButton(pageA).click()
      dialog = pageA.getByRole('dialog')
      await dialog.waitFor({ timeout: 10_000 })
      const n1Text = await dialog.innerText()
      check(
        'AC-R-09 N1: a reminder type is on and the list is empty, so Activity shows the official Nothing yet copy',
        n1Text.includes('Nothing yet') && n1Text.includes('Your daily plan lands here every morning once a course is scheduled.') && !n1Text.includes('Reminders are off'),
        n1Text.replace(/\s+/g, ' ').slice(0, 180),
      )
      await pageA.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden', timeout: 10_000 })

      await remPrefs({ plan: false, deadlines: false, reviews: false })
      await pageA.goto(`${base}/app`)
      await waitText(pageA, 'Today', 25_000)
      await pageA.waitForFunction(() => !document.body.innerText.includes('Loading today'), null, { timeout: 25_000 }).catch(() => undefined)
      await pageA.waitForTimeout(400)
      await bellButton(pageA).click()
      dialog = pageA.getByRole('dialog')
      await dialog.waitFor({ timeout: 10_000 })
      const n2Text = await dialog.innerText()
      const openSettings = dialog.getByRole('button', { name: 'Open reminder settings' })
      const n2Ok = n2Text.includes('Nothing yet') && n2Text.includes('Reminders are off. Turn them on in Settings → Preferences.') && (await openSettings.count()) === 1
      check('AC-R-09 N2: all three types off shows the off copy and Open reminder settings', n2Ok, n2Text.replace(/\s+/g, ' ').slice(0, 200))
      if (n2Ok) {
        await openSettings.click()
        await pageA.waitForURL((u) => u.pathname === '/app/settings' && u.searchParams.get('section') === 'preferences', { timeout: 15_000 })
        await pageA.getByRole('dialog').waitFor({ state: 'hidden', timeout: 10_000 })
        await waitText(pageA, 'Times are shown in', 20_000)
        check('AC-R-09 Open reminder settings closes the panel and opens Settings → Preferences', true)
      } else {
        check('AC-R-09 Open reminder settings closes the panel and opens Settings → Preferences', false, 'button missing')
      }
      await remPrefs()

      /* --- AC-R-10: U3 first-load failure, then a failed poll keeps the list --- */
      mockMode = 'fail'
      await pageA.goto(`${base}/app/settings?section=preferences`)
      await waitText(pageA, 'Times are shown in', 20_000)
      await pageA.waitForTimeout(500)
      await bellButton(pageA).click()
      dialog = pageA.getByRole('dialog')
      await dialog.waitFor({ timeout: 10_000 })
      const u3Text = await dialog.innerText()
      const u3Skeletons = await dialog.locator('.animate-shimmer').count()
      check(
        'AC-R-10 a failed first load shows the U3 error state with Try again, not the empty state or a stuck skeleton',
        u3Text.includes("Couldn't load your notifications.") && u3Text.includes('Check that BiliMind is running, then try again.') && u3Text.includes('Try again') && !u3Text.includes('Nothing yet') && u3Skeletons === 0,
        `skeletons=${u3Skeletons} text=${u3Text.replace(/\s+/g, ' ').slice(0, 180)}`,
      )
      mockMode = 'past'
      await dialog.getByRole('button', { name: 'Try again' }).click()
      await dialog.getByRole('button', { name: /Badge check is due/ }).waitFor({ timeout: 10_000 })
      const recoveredText = await dialog.innerText()
      check('AC-R-10 Try again loads the list once the channel answers', !recoveredText.includes("Couldn't load your notifications.") && /Badge check is due/.test(recoveredText))
      await dialog.getByRole('button', { name: 'Close' }).first().click()
      await dialog.waitFor({ state: 'hidden', timeout: 10_000 })
      await pageA.unroute('**/api/notifications', notifyRoute)

      const pollPage = await contextA.newPage()
      track(pollPage)
      watchPage(pollPage, 'rem-poll')
      await pollPage.addInitScript(accelerateActivityPoll)
      let pollMode = 'past'
      await pollPage.route('**/api/notifications', (route) => {
        if (route.request().method() !== 'GET') return route.continue()
        if (pollMode === 'fail') return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Server error' }) })
        return route.continue()
      })
      await pollPage.goto(`${base}/app/settings?section=preferences`)
      await waitText(pollPage, 'Times are shown in', 20_000)
      await pollPage.waitForTimeout(1_400)
      pollMode = 'fail'
      await pollPage.waitForTimeout(2_200)
      await bellButton(pollPage).click()
      const pollDialog = pollPage.getByRole('dialog')
      await pollDialog.waitFor({ timeout: 10_000 })
      const pollText = await pollDialog.innerText()
      const keptRows = await pollDialog.locator('ul li').count()
      const inlineAlert = await pollDialog.locator('[role="alert"]').count()
      check(
        'AC-R-10 a failed poll keeps the loaded list and adds the inline error bar with Try again',
        keptRows > 0 && inlineAlert === 1 && pollText.includes("Couldn't load your notifications.") && (await pollDialog.getByRole('button', { name: 'Try again' }).count()) === 1,
        `rows=${keptRows} alerts=${inlineAlert} text=${pollText.replace(/\s+/g, ' ').slice(0, 160)}`,
      )
      await pollPage.evaluate(() => { window.__bmPaused = true })
      pollMode = 'past'
      await pollDialog.getByRole('button', { name: 'Try again' }).click()
      await pollDialog.locator('[role="alert"]').waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => undefined)
      check('AC-R-10 Try again after a failed poll clears the inline error bar', (await pollDialog.locator('[role="alert"]').count()) === 0)
      await pollPage.close()

      /* --- AC-R-11: the channel cannot be used here (U1 no API, U2 insecure context) --- */
      const u1Page = await contextA.newPage()
      track(u1Page)
      watchPage(u1Page, 'rem-U1')
      await u1Page.addInitScript(() => {
        try {
          Object.defineProperty(window, 'Notification', { value: undefined, configurable: true, writable: true })
        } catch { /* the check below reports it */ }
      })
      let u1Patches = 0
      u1Page.on('request', (request) => { if (new URL(request.url()).pathname === '/api/auth/profile' && request.method() === 'PATCH') u1Patches += 1 })
      await u1Page.goto(`${base}/app/settings?section=preferences`)
      await waitText(u1Page, 'Times are shown in', 20_000)
      const u1Text = await u1Page.locator('body').innerText()
      const u1Switch = u1Page.getByRole('switch', { name: 'Browser notifications' })
      const u1Disabled = await u1Switch.isDisabled()
      await u1Switch.click({ force: true, timeout: 800 }).catch(() => undefined)
      await u1Page.waitForTimeout(300)
      check(
        "AC-R-11 U1: without the Notification API the browser switch is disabled, explains that Activity still works, and sends no PATCH",
        u1Text.includes("This browser can't show notifications. Reminders still show in Activity.") && (await u1Switch.getAttribute('aria-checked')) === 'false' && u1Disabled && u1Patches === 0,
        `disabled=${u1Disabled} patches=${u1Patches}`,
      )
      await u1Page.close()

      const u2Page = await contextA.newPage()
      track(u2Page)
      watchPage(u2Page, 'rem-U2')
      await u2Page.addInitScript(() => {
        try { Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true }) } catch { /* reported below */ }
        window.__bmAsked = 0
        window.Notification = class {
          static get permission() { return 'default' }
          static requestPermission() { window.__bmAsked += 1; return Promise.resolve('default') }
        }
      })
      let u2Patches = 0
      u2Page.on('request', (request) => { if (new URL(request.url()).pathname === '/api/auth/profile' && request.method() === 'PATCH') u2Patches += 1 })
      await u2Page.goto(`${base}/app/settings?section=preferences`)
      await waitText(u2Page, 'Times are shown in', 20_000)
      const u2Text = await u2Page.locator('body').innerText()
      const u2Switch = u2Page.getByRole('switch', { name: 'Browser notifications' })
      const u2Disabled = await u2Switch.isDisabled()
      await u2Switch.click({ force: true, timeout: 800 }).catch(() => undefined)
      await u2Page.waitForTimeout(300)
      const u2Asked = await u2Page.evaluate(() => window.__bmAsked)
      check(
        'AC-R-11 U2: an insecure context disables the browser switch, explains HTTPS/localhost, sends no PATCH and asks no permission',
        u2Text.includes('Browser notifications need an HTTPS address or localhost. Reminders still show in Activity.') && (await u2Switch.getAttribute('aria-checked')) === 'false' && u2Disabled && u2Patches === 0 && u2Asked === 0,
        `disabled=${u2Disabled} patches=${u2Patches} asked=${u2Asked}`,
      )
      await u2Page.close()

      /* --- AC-R-12: D2, D1, Check again, granted, D3 and D1′ --- */
      await remPrefs()
      const channelPage = await contextA.newPage()
      track(channelPage)
      watchPage(channelPage, 'rem-channel')
      await channelPage.addInitScript(installNotificationStub, { permission: 'default', askResult: 'default' })
      let channelPatches = 0
      channelPage.on('request', (request) => { if (new URL(request.url()).pathname === '/api/auth/profile' && request.method() === 'PATCH') channelPatches += 1 })
      await channelPage.goto(`${base}/app/settings?section=preferences`)
      await waitText(channelPage, 'Times are shown in', 20_000)
      const chSwitch = channelPage.getByRole('switch', { name: 'Browser notifications' })

      await chSwitch.click()
      await waitText(channelPage, "Notifications weren't allowed. Turn the switch on again to ask once more.", 8_000)
      const afterDismiss = { checked: await chSwitch.getAttribute('aria-checked'), asked: await channelPage.evaluate(() => window.__bmNotify.asked), patches: channelPatches }
      check('AC-R-12 D2: a dismissed permission prompt keeps the switch off, asks once and sends no PATCH', afterDismiss.checked === 'false' && afterDismiss.asked === 1 && afterDismiss.patches === 0, JSON.stringify(afterDismiss))

      await channelPage.evaluate(() => { window.__bmNotify.askResult = 'denied' })
      await chSwitch.click()
      await waitText(channelPage, "This browser is blocking notifications for BiliMind. Allow them in your browser's site settings, then check again.", 8_000)
      const recheckButton = channelPage.getByRole('button', { name: 'Check again' })
      const afterDenied = { checked: await chSwitch.getAttribute('aria-checked'), asked: await channelPage.evaluate(() => window.__bmNotify.asked), patches: channelPatches, recheck: await recheckButton.count() }
      check('AC-R-12 D1: a denied permission prompt leaves the switch off, shows the blocking copy and Check again, with no PATCH', afterDenied.checked === 'false' && afterDenied.asked === 2 && afterDenied.patches === 0 && afterDenied.recheck === 1, JSON.stringify(afterDenied))

      await recheckButton.click()
      await channelPage.waitForTimeout(300)
      const afterRecheck = { text: (await channelPage.locator('body').innerText()).includes("This browser is blocking notifications for BiliMind."), asked: await channelPage.evaluate(() => window.__bmNotify.asked) }
      check('AC-R-12 Check again re-reads a denied permission without asking again, changing the status or throwing', afterRecheck.text && afterRecheck.asked === 2, JSON.stringify(afterRecheck))

      await chSwitch.click()
      await channelPage.waitForTimeout(300)
      const staticDeniedAsked = await channelPage.evaluate(() => window.__bmNotify.asked)
      check('AC-R-12 with permission already denied, clicking the switch does not call requestPermission again or send a PATCH', staticDeniedAsked === 2 && channelPatches === 0 && (await chSwitch.getAttribute('aria-checked')) === 'false', `asked=${staticDeniedAsked} patches=${channelPatches}`)

      await channelPage.evaluate(() => { window.__bmNotify.permission = 'default'; window.__bmNotify.askResult = 'granted' })
      await recheckButton.click()
      await channelPage.waitForTimeout(300)
      const [grantResp] = await Promise.all([
        channelPage.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/profile' && r.request().method() === 'PATCH', { timeout: 10_000 }),
        chSwitch.click(),
      ])
      const grantBody = await grantResp.json().catch(() => null)
      const grantReminders = grantBody?.user?.preferences?.companion?.reminders ?? grantBody?.data?.user?.preferences?.companion?.reminders
      await waitText(channelPage, 'On for this browser. Notifications show while BiliMind is open in a tab.', 8_000)
      check(
        'AC-R-12 OK: a granted prompt saves browser:true with all four keys, turns the switch on and shows the honest copy',
        grantResp.status() === 200 && grantReminders?.browser === true && grantReminders?.plan === true && grantReminders?.deadlines === true && grantReminders?.reviews === true &&
          (await chSwitch.getAttribute('aria-checked')) === 'true' && (await channelPage.evaluate(() => window.__bmNotify.asked)) === 3,
        `status=${grantResp.status()} reminders=${JSON.stringify(grantReminders)}`,
      )
      await channelPage.close()

      await remPrefs({ browser: true })
      const d3Page = await contextA.newPage()
      track(d3Page)
      watchPage(d3Page, 'rem-D3')
      await d3Page.addInitScript(installNotificationStub, { permission: 'default', askResult: 'granted' })
      let d3Patches = 0
      d3Page.on('request', (request) => { if (new URL(request.url()).pathname === '/api/auth/profile' && request.method() === 'PATCH') d3Patches += 1 })
      await d3Page.goto(`${base}/app/settings?section=preferences`)
      await waitText(d3Page, 'Times are shown in', 20_000)
      const d3Switch = d3Page.getByRole('switch', { name: 'Browser notifications' })
      const d3Text = await d3Page.locator('body').innerText()
      const allowButton = d3Page.getByRole('button', { name: 'Allow notifications' })
      const d3Ok = d3Text.includes('Allow notifications when your browser asks, or allow them in site settings.') && (await allowButton.count()) === 1 && (await d3Switch.getAttribute('aria-checked')) === 'true'
      check('AC-R-12 D3: a saved ON preference without local permission keeps the switch on, shows the copy and Allow notifications', d3Ok)
      if (d3Ok) {
        await allowButton.click()
        await waitText(d3Page, 'On for this browser. Notifications show while BiliMind is open in a tab.', 8_000)
        check('AC-R-12 Allow notifications asks once and moves D3 to OK without a PATCH', (await d3Page.evaluate(() => window.__bmNotify.asked)) === 1 && d3Patches === 0)
      } else {
        check('AC-R-12 Allow notifications asks once and moves D3 to OK without a PATCH', false, 'D3 state missing')
      }
      await d3Page.close()

      const d1pPage = await contextA.newPage()
      track(d1pPage)
      watchPage(d1pPage, 'rem-D1p')
      await d1pPage.addInitScript(installNotificationStub, { permission: 'denied', askResult: 'denied' })
      await d1pPage.goto(`${base}/app/settings?section=preferences`)
      await waitText(d1pPage, 'Times are shown in', 20_000)
      const d1pText = await d1pPage.locator('body').innerText()
      const d1pSwitch = d1pPage.getByRole('switch', { name: 'Browser notifications' })
      check(
        'AC-R-12 D1′: a saved ON preference whose permission was revoked keeps the switch on, explains the block and offers Check again',
        d1pText.includes("This browser is blocking notifications for BiliMind. Allow them in your browser's site settings, then check again.") &&
          (await d1pSwitch.getAttribute('aria-checked')) === 'true' &&
          (await d1pPage.getByRole('button', { name: 'Check again' }).count()) === 1 &&
          (await d1pPage.evaluate(() => window.__bmNotify.asked)) === 0,
      )
      await d1pPage.close()
      await remPrefs()

      /* --- AC-R-13: browser delivery only for new unread rows, when on and granted --- */
      await remPrefs({ browser: true })
      await readAllNotifications()
      await soonDeadline('Delivery seed', 12.5)
      await notifications()
      const deliveryPage = await contextA.newPage()
      track(deliveryPage)
      watchPage(deliveryPage, 'rem-delivery')
      await deliveryPage.addInitScript(installNotificationStub, { permission: 'granted', askResult: 'granted' })
      await deliveryPage.addInitScript(accelerateActivityPoll)
      const firstLoad = deliveryPage.waitForResponse((r) => new URL(r.url()).pathname === '/api/notifications' && r.request().method() === 'GET', { timeout: 20_000 })
      await deliveryPage.goto(`${base}/app`)
      await waitText(deliveryPage, 'Today', 25_000)
      await firstLoad
      await deliveryPage.waitForTimeout(500)
      const initialCalls = await deliveryPage.evaluate(() => window.__bmNotify.calls.length)
      check('AC-R-13 rows already there on the first load are never popped', initialCalls === 0, `calls=${initialCalls}`)

      await soonDeadline('Delivery live', 13)
      await deliveryPage.waitForFunction(() => window.__bmNotify.calls.length >= 1, null, { timeout: 8_000 })
      const liveCalls = await deliveryPage.evaluate(() => window.__bmNotify.calls)
      const liveRow = (await notifications()).find((n) => n.title.startsWith('Delivery live is due'))
      const liveCall = liveCalls.find((c) => c.title.startsWith('Delivery live is due'))
      check(
        'AC-R-13 a new unread row found by a poll pops exactly once with its title, body and tag bilimind:<id>',
        Boolean(liveRow) &&
          liveCalls.filter((c) => c.title.startsWith('Delivery live is due')).length === 1 &&
          liveCall?.options?.tag === `bilimind:${liveRow.id}` &&
          liveCall?.options?.body === 'Italian to B1 · quiz',
        `calls=${JSON.stringify(liveCalls.map((c) => ({ title: c.title.slice(0, 32), tag: c.options?.tag, body: c.options?.body })))}`,
      )

      await deliveryPage.evaluate(() => { window.__bmPaused = true })
      const readRow = (await soonDeadline('Delivery read', 14), await notifications()).find((n) => n.title.startsWith('Delivery read is due'))
      await api('POST', `/notifications/${readRow.id}/read`)
      const beforeReadCalls = await deliveryPage.evaluate(() => window.__bmNotify.calls.length)
      await deliveryPage.evaluate(() => { window.__bmPaused = false })
      await deliveryPage.waitForTimeout(2_000)
      const afterReadCalls = await deliveryPage.evaluate(() => window.__bmNotify.calls.length)
      check('AC-R-13 a new row that is already read is not popped', afterReadCalls === beforeReadCalls, `before=${beforeReadCalls} after=${afterReadCalls}`)

      await spaGo(deliveryPage, '/app/settings?section=preferences')
      await waitText(deliveryPage, 'Times are shown in', 20_000)
      const deliverySwitch = deliveryPage.getByRole('switch', { name: 'Browser notifications' })
      const [offResp] = await Promise.all([
        deliveryPage.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/profile' && r.request().method() === 'PATCH', { timeout: 10_000 }),
        deliverySwitch.click(),
      ])
      await deliveryPage.waitForTimeout(200)
      const beforeOffCalls = await deliveryPage.evaluate(() => window.__bmNotify.calls.length)
      await soonDeadline('Delivery off', 15)
      await deliveryPage.waitForTimeout(2_000)
      const afterOffCalls = await deliveryPage.evaluate(() => window.__bmNotify.calls.length)
      const offSaved = (await api('GET', '/auth/me')).json?.user?.preferences?.companion?.reminders?.browser
      check('AC-R-13 with the browser preference off a new row is not popped', offResp.status() === 200 && offSaved === false && afterOffCalls === beforeOffCalls, `saved=${offSaved} before=${beforeOffCalls} after=${afterOffCalls}`)
      await bellButton(deliveryPage).click()
      let deliveryDialog = deliveryPage.getByRole('dialog')
      await deliveryDialog.waitFor({ timeout: 10_000 })
      const listText = await deliveryDialog.innerText()
      check('AC-R-13 the new reminder still lands in the in-app Activity list while browser notifications are off', listText.includes('Delivery off is due') && listText.includes('Delivery live is due'), listText.replace(/\s+/g, ' ').slice(0, 160))
      await deliveryPage.keyboard.press('Escape')
      await deliveryDialog.waitFor({ state: 'hidden', timeout: 10_000 })

      const [onResp] = await Promise.all([
        deliveryPage.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/profile' && r.request().method() === 'PATCH', { timeout: 10_000 }),
        deliverySwitch.click(),
      ])
      await deliveryPage.waitForTimeout(200)
      await deliveryPage.evaluate(() => { window.__bmNotify.permission = 'denied' })
      const beforeDeniedCalls = await deliveryPage.evaluate(() => window.__bmNotify.calls.length)
      await soonDeadline('Delivery denied', 16)
      await deliveryPage.waitForTimeout(2_000)
      const afterDeniedCalls = await deliveryPage.evaluate(() => window.__bmNotify.calls.length)
      check('AC-R-13 with the permission denied a new row is not popped and nothing throws', onResp.status() === 200 && afterDeniedCalls === beforeDeniedCalls, `before=${beforeDeniedCalls} after=${afterDeniedCalls}`)
      await bellButton(deliveryPage).click()
      deliveryDialog = deliveryPage.getByRole('dialog')
      await deliveryDialog.waitFor({ timeout: 10_000 })
      check('AC-R-13 a denied browser permission keeps the reminder visible in Activity', (await deliveryDialog.innerText()).includes('Delivery denied is due'))
      await deliveryPage.keyboard.press('Escape')
      await deliveryDialog.waitFor({ state: 'hidden', timeout: 10_000 })
      await deliveryPage.close()

      /* --- AC-R-14: seven locales show words, never raw keys; zero outbound (cross-cutting) --- */
      const locales = ['en', 'es', 'fr', 'pt', 'ru', 'tr', 'uz']
      const rawKey = /selfhosted\.(reminders|activity)|settings\.reminders|shell\.(remindersOff|openReminderSettings|activityError)/
      await remPrefs({ plan: false, deadlines: false, reviews: false })
      await pageA.route('**/api/notifications', notifyRoute)
      const localeProblems = []
      for (const code of locales) {
        await api('PATCH', '/auth/profile', { body: { locale: code } })
        mockMode = 'empty'
        await pageA.goto(`${base}/app/settings?section=preferences`)
        await pageA.getByRole('heading', { level: 1, name: 'Settings' }).waitFor({ timeout: 20_000 })
        const localePrefsText = await pageA.locator('body').innerText()
        if (rawKey.test(localePrefsText) || !localePrefsText.includes("Today's plan") || !localePrefsText.includes('Browser notifications')) localeProblems.push(`${code}:prefs`)
        await bellButton(pageA).click()
        const localeDialog = pageA.getByRole('dialog')
        await localeDialog.waitFor({ timeout: 10_000 })
        await localeDialog.getByRole('button', { name: 'Open reminder settings' }).waitFor({ timeout: 10_000 })
        const emptyText = await localeDialog.innerText()
        if (rawKey.test(emptyText) || !emptyText.includes('Reminders are off. Turn them on in Settings → Preferences.')) localeProblems.push(`${code}:empty`)
        await pageA.keyboard.press('Escape')
        await localeDialog.waitFor({ state: 'hidden', timeout: 10_000 })

        mockMode = 'fail'
        await pageA.reload()
        await pageA.getByRole('heading', { level: 1, name: 'Settings' }).waitFor({ timeout: 20_000 })
        await bellButton(pageA).click()
        const errorDialog = pageA.getByRole('dialog')
        await errorDialog.waitFor({ timeout: 10_000 })
        await errorDialog.getByText("Couldn't load your notifications.").waitFor({ timeout: 10_000 })
        const errorText = await errorDialog.innerText()
        if (rawKey.test(errorText) || !errorText.includes("Couldn't load your notifications.") || !errorText.includes('Check that BiliMind is running, then try again.')) localeProblems.push(`${code}:error`)
        await pageA.keyboard.press('Escape')
        await errorDialog.waitFor({ state: 'hidden', timeout: 10_000 })
      }
      await pageA.unroute('**/api/notifications', notifyRoute)
      await api('PATCH', '/auth/profile', { body: { locale: 'en' } })
      await remPrefs()
      check('AC-R-14 all seven locales render Preferences and Activity with real copy, never a raw i18n key', localeProblems.length === 0, localeProblems.join(', ') || `checked=${locales.join(',')}`)
    })

    /* ---------- M. viewports: phone and tablet ---------- */
    await section('viewports', async () => {
      const storageState = await contextA.storageState()
      const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', storageState })
      const pp = await phone.newPage()
      track(pp, [])
      await pp.goto(`${base}/app`)
      await waitText(pp, 'Today', 25_000)
      await pp.waitForFunction(() => !document.body.innerText.includes('Loading today'), null, { timeout: 25_000 }).catch(() => undefined)
      await pp.waitForTimeout(600)
      const todayPhone = await pp.evaluate(() => ({ overflow: document.documentElement.scrollWidth > window.innerWidth + 1, nav: [...document.querySelectorAll('nav a')].some((a) => { const r = a.getBoundingClientRect(); return r.top > window.innerHeight / 2 && r.width >= 40 && r.height >= 40 }) }))
      check('AC-UI-03 Today on a 390px phone: no horizontal scroll and the bottom navigation is there', todayPhone.overflow === false && todayPhone.nav === true, JSON.stringify(todayPhone))
      await shot(pp, '36-today-phone-390')
      await pp.goto(`${base}/app/calendar`)
      await waitText(pp, 'Calendar', 25_000)
      await pp.waitForTimeout(900)
      const calPhone = await pp.evaluate(() => ({ overflow: document.documentElement.scrollWidth > window.innerWidth + 1, days: document.querySelectorAll('ol[aria-label="Days"] button').length }))
      check('AC-UI-03 Calendar on a 390px phone: one-day grid with the week strip and no horizontal scroll', calPhone.overflow === false && calPhone.days === 7, JSON.stringify(calPhone))
      await shot(pp, '37-calendar-phone-390')
      await pp.goto(`${base}/app/tasks`)
      await waitText(pp, 'To do', 25_000)
      await pp.waitForTimeout(600)
      const tasksPhone = await pp.evaluate(() => ({ overflow: document.documentElement.scrollWidth > window.innerWidth + 1, column: Boolean(document.querySelector('[aria-label="Column"], [role="group"][aria-label="Column"]')) || document.body.innerText.includes('Column') }))
      check('AC-UI-03 Tasks on a 390px phone: one column at a time, no horizontal scroll', tasksPhone.overflow === false && tasksPhone.column, JSON.stringify(tasksPhone))
      await shot(pp, '38-tasks-phone-390')
      await pp.goto(`${base}/app/courses/${seeded.subjectId}?tab=grades`)
      await waitText(pp, 'Your grade', 25_000)
      await pp.waitForTimeout(600)
      const gradesPhone = await pp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      check('AC-UI-03 Grades on a 390px phone: no horizontal scroll', gradesPhone === false)
      await shot(pp, '39-grades-phone-390')
      await pp.goto(`${base}/app/settings?section=preferences`)
      await waitText(pp, 'Times are shown in', 20_000)
      const remindersPhone = await pp.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        reminders: /remind/i.test(document.body.innerText),
        switches: [...document.querySelectorAll('button[role="switch"]')].filter((el) => /Today's plan|Deadlines and exams|Flashcards due|Browser notifications/i.test(el.getAttribute('aria-labelledby') ? document.getElementById(el.getAttribute('aria-labelledby'))?.textContent ?? '' : '')).length,
      }))
      check('AC-R-01 / AC-UI-03 Reminders in Preferences on a 390px phone: four switches, no horizontal scroll', remindersPhone.overflow === false && remindersPhone.reminders && remindersPhone.switches === 4, JSON.stringify(remindersPhone))
      await shot(pp, '42-reminders-phone-390')
      await phone.close()

      const tablet = await browser.newContext({ viewport: { width: 768, height: 1024 }, locale: 'en-US', storageState })
      const tp = await tablet.newPage()
      track(tp, [])
      await tp.goto(`${base}/app`)
      await waitText(tp, 'Today', 25_000)
      await tp.waitForFunction(() => !document.body.innerText.includes('Loading today'), null, { timeout: 25_000 }).catch(() => undefined)
      await tp.waitForTimeout(600)
      const todayTablet = await tp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      check('AC-UI-03 Today on a 768px tablet: no horizontal scroll', todayTablet === false)
      await shot(tp, '40-today-tablet-768')
      await tp.goto(`${base}/app/calendar`)
      await waitText(tp, 'Calendar', 25_000)
      await tp.waitForTimeout(900)
      const calTablet = await tp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      check('AC-UI-03 Calendar on a 768px tablet: no horizontal scroll', calTablet === false)
      await shot(tp, '41-calendar-tablet-768')
      await tablet.close()
    })

    /* ---------- cross-cutting ---------- */
    await section('cross-cutting', async () => {
      const hosts = existsSync(hostsLog) ? [...new Set(readFileSync(hostsLog, 'utf8').split('\n').filter(Boolean))] : []
      check('the host process never reached bilimind.com or an unexpected host', !hosts.some((h) => /bilimind\.com$/i.test(h)) && hosts.every((h) => h === 'api.deepseek.com' || h === 'openrouter.ai' || h === '127.0.0.1'), hosts.join(','))
      check('the browser made zero requests other than to the instance (no CDN, no bilimind.com, no third party)', external.length === 0, external.slice(0, 5).join(' '))
      check('no page errors across the M3 pass', errorsOnPage.length === 0, errorsOnPage.slice(0, 3).join(' | '))
      if (consoleErrors.length) console.log(`INFO console errors seen: ${consoleErrors.length} (${[...new Set(consoleErrors)].slice(0, 4).join(' | ')})`)
      const kinds = requests.reduce((m, r) => { m[r.kind] = (m[r.kind] ?? 0) + 1; return m }, {})
      console.log(`INFO provider calls by kind: ${Object.entries(kinds).map(([k, n]) => `${k}=${n}`).join(' ')}`)
      if (failedResponses.length) console.log(`INFO http errors seen: ${[...new Set(failedResponses)].slice(0, 6).join(' | ')}`)
    })
  }
} catch (error) {
  failed++
  console.log(`FAIL e2e-m3b run threw: ${error instanceof Error ? error.stack : String(error)}`)
} finally {
  if (browser) await Promise.race([browser.close().catch(() => undefined), new Promise((r) => setTimeout(r, 5000))])
  await Promise.race([stopHost(), new Promise((r) => setTimeout(r, 6000))])
  await Promise.race([closeProvider(), new Promise((r) => setTimeout(r, 3000))])
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* temp dir */ }
}

if (skipped) {
  if (strict) {
    console.log('e2e-m3b: FAIL browser run was skipped in strict mode (CI / BILIMIND_E2E_STRICT=1)')
    process.exit(1)
  }
  console.log('e2e-m3b: skipped (no browser run; set BILIMIND_E2E_STRICT=1 to make a skip fail)')
  process.exit(0)
}
console.log(`e2e-m3b: ${failed === 0 ? 'all checks passed' : `${failed} check(s) failed`} · ${xfailed} known-defect guard(s) XFAIL`)
process.exit(failed === 0 ? 0 : 1)
