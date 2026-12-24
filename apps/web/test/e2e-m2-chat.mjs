// Browser end-to-end check of the M2 acceptance B slice (DEV-46): AI chat and the AI capability matrix
// (AC-CHAT-01..12, AC-AI-01/02/03/07/10/11/13/18/20) on the built self-hosted web host.
//
// Runs the real apps/web/dist/main.cjs with the built SPA, a local OpenAI-compatible fake provider (no money, no
// network), and a real Chromium-based browser driven through the flows in docs/qa/m2-acceptance-report-b.md.
// A preload shim redirects api.deepseek.com / openrouter.ai to the fake provider and logs every host the host
// process tries to reach; the browser records every request whose origin is not the instance.
//
// Prerequisites (same as e2e-m1 / CI web smoke):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-m2-chat.mjs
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
const dir = mkdtempSync(join(tmpdir(), 'bm-web-m2b-'))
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

const SVG = '<svg viewBox="0 0 800 500" xmlns="http://www.w3.org/2000/svg"><rect x="40" y="40" width="280" height="120" rx="16" fill="#2740E0"/><text x="66" y="112" font-family="system-ui, sans-serif" font-size="22" fill="#ffffff">Inner join</text><circle cx="560" cy="260" r="70" fill="#C8F04B"/></svg>'
const SCENE = JSON.stringify({ caption: 'A cobalt cube on the floor', parts: [{ shape: 'box', at: [0, 1, 0], size: [2, 2, 2], color: 'cobalt', label: 'Cube' }, { shape: 'sphere', at: [3, 1, 0], size: [1.4], color: 'lime', label: 'Match' }] })
const PROPOSAL = {
  title: 'Italian basics', kind: 'self', summary: 'You will order food in Italian.', finish: { kind: 'none', label: '' }, minutes_per_week: 120,
  units: [{ title: 'First words', topics: [{ title: 'Ordering food', summary: 'Asking for what you want.' }, { title: 'Numbers and prices', summary: 'Paying the bill.' }] }],
  deadlines: [],
}
const REVISED_PROPOSAL = {
  title: 'Italian basics in 6 weeks', kind: 'self', summary: 'You will order food in Italian and finish with a project.', finish: { kind: 'project', label: 'Order a full meal', date: '' }, minutes_per_week: 180,
  units: [{ title: 'First words', topics: [{ title: 'Ordering food', summary: 'Asking for what you want.' }, { title: 'Numbers and prices', summary: 'Paying the bill.' }] }, { title: 'Final project', topics: [{ title: 'Ordering a full meal', summary: 'Put it together.' }] }],
  deadlines: [],
}
const LESSON = { blocks: [
  { type: 'explainer', payload: { markdown: 'Vorrei is the polite way to ask: it means I would like.' } },
  { type: 'diagram', payload: { format: 'mermaid', source: 'flowchart TD\n  A[Vorrei] --> B[un caffe]', caption: 'Asking' } },
  { type: 'analogy', payload: { markdown: 'Vorrei is the please of Italian.', breaks_down_when: 'It is a verb, not a courtesy word.' } },
  { type: 'quiz', payload: { intro: 'Check it.' }, assessments: [
    { kind: 'mcq', prompt: 'How do you politely ask for a coffee?', bloom: 'apply', grader: 'deterministic', options: [{ id: 'a', text: 'Voglio un caffe' }, { id: 'b', text: 'Vorrei un caffe' }], answer_key: { correct_option_ids: ['b'] }, max_score: 100 },
  ] },
] }

const requests = []
const flakySeen = new Map()
const consoleErrors = []
/** The text of a message's content: a string, or the text part(s) of a media content array. */
function textOf(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.filter((p) => p?.type === 'text' && typeof p.text === 'string').map((p) => p.text).join('\n')
}
/** The image/audio/video parts of a media content array (empty for plain string content). */
function mediaOf(content) {
  return Array.isArray(content) ? content.filter((p) => p?.type !== 'text') : []
}
function wholeOf(reqOrBody) {
  const msgs = reqOrBody?.body?.messages ?? reqOrBody?.messages ?? []
  return msgs.map((m) => textOf(m.content)).join('\n')
}

function todayIso(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const inPieces = (text, size = 16) => text.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? []

function replyFor(body) {
  const msgs = body.messages ?? []
  const system = String(msgs[0]?.content ?? '')
  const lastMsg = msgs[msgs.length - 1]
  const last = textOf(lastMsg?.content)

  if (system.includes('You classify one lesson')) return { pieces: [JSON.stringify({ archetype: 'conceptual' })] }
  if (system.startsWith('You turn what a learner gives you')) {
    const revise = last.includes('THE CHANGE THEY ASKED FOR')
    return { pieces: inPieces(JSON.stringify(revise ? REVISED_PROPOSAL : PROPOSAL), 24) }
  }
  if (system.includes('You are the lesson writer')) return { pieces: inPieces(JSON.stringify(LESSON), 48), thinking: ['Plan'], delayMs: 2 }
  if (system.startsWith('You draw one teaching graphic')) {
    if (last.includes('bad drawing')) return { pieces: ['<svg onload="alert(1)"></svg>'] }
    return { pieces: inPieces(SVG, 24), delayMs: 5 }
  }
  if (system.startsWith('You build one 3D teaching scene')) return { pieces: inPieces(SCENE, 20), delayMs: 5 }

  const marker = last.match(/THE QUESTION\n([\s\S]*)$/)
  const q = (marker ? marker[1] : last).trim()
  const whole = wholeOf(body)
  const aliasOf = (title) => {
    const m = whole.match(new RegExp(`${title}\\s*\\{?(S\\d+)\\}?`))
    return m ? m[1] : null
  }
  const action = (text, actions) => ({ pieces: inPieces(`${text}\n\`\`\`actions\n${JSON.stringify(actions)}\n\`\`\``, 12) })
  const cards = (items, delayMs = 0) => ({ pieces: inPieces(`${items}\n\`\`\`actions\n${JSON.stringify(items)}\n\`\`\``, 12), delayMs })

  if (q.includes('FLAKY-401')) {
    const n = (flakySeen.get('FLAKY-401') ?? 0) + 1
    flakySeen.set('FLAKY-401', n)
    return n === 1 ? { status: 401 } : { pieces: inPieces('Recovered after retry.') }
  }
  if (q.includes('FAIL-401')) return { status: 401 }
  if (q.includes('FAIL-402')) return { status: 402 }
  if (q.includes('FAIL-429')) return { status: 429 }
  if (q.includes('FAIL-500')) return { status: 500 }
  if (q.includes('REFUSE-400')) return { status: 400 }
  if (q.includes('EMPTY-ANSWER')) return { pieces: [] }
  if (q.includes('SLOW-TIMEOUT')) return { hang: true }
  if (q.includes('UNSUPPORTED-CAPABILITY')) {
    const n = (flakySeen.get(q) ?? 0) + 1
    flakySeen.set(q, n)
    return n === 1
      ? { status: 400, error: 'messages[1].content[1].type: unsupported content type image_url' }
      : { pieces: inPieces('Now I can see the diagram.') }
  }

  if (q.includes('CONTEXT alpha')) return { pieces: inPieces('Alpha answer.') }
  if (q.includes('CONTEXT beta')) return { pieces: inPieces('Beta answer, building on alpha.') }
  if (q.includes('SCOPE HERE')) return { pieces: inPieces('An inner join keeps only matching rows [E1].') }
  if (q.includes('SCOPE COURSE')) return { pieces: inPieces('Course answer [E1].') }
  if (q.includes('SCOPE-ALL')) return { pieces: inPieces('All courses answer [E1].') }
  if (q.includes('ATTACH QUESTION')) return { pieces: inPieces('The file says normalisation removes partial dependencies [E1].') }
  if (q.includes('ATTACH FOLLOW-UP')) return { pieces: inPieces('Still about normal forms [E1].') }
  if (q.includes('IMAGE QUESTION')) return { pieces: inPieces('I can see the diagram.') }
  if (q.includes('AUDIO QUESTION')) return { pieces: inPieces('The recording says hello.') }
  if (q.includes('QUOTE QUESTION')) return { pieces: inPieces('It keeps only matching rows [E1].') }
  if (q.includes('DRAW BAD')) return action('Drawing it.', [{ type: 'draw', title: 'Bad', mode: '2d', caption: 'bad', brief: 'bad drawing' }])

  if (q.includes('SAVE NOTE')) return action('Here is a note to keep.', [{ type: 'create_page', title: 'Joins cheat sheet', markdown: '# Joins\n\nAn inner join keeps only the matching rows.', subject_id: null }])
  if (q.includes('MAKE CARDS')) {
    const s = aliasOf('Databases')
    return action('Here are flashcards.', [{ type: 'create_cards', subject_id: s, topic_id: null, cards: [{ front: 'What does an inner join keep?', back: 'Only matching rows.' }, { front: 'What does a left join keep?', back: 'All rows of the left table.' }, { front: 'What is a primary key?', back: 'A unique row identifier.' }] }])
  }
  if (q.includes('MAKE BOARD')) return action('Here is a mind map.', [{ type: 'create_board', title: 'Joins mind map', root: 'Joins', branches: [{ title: 'Inner join', children: [{ title: 'Keeps matches' }] }, { title: 'Left join' }, { title: 'Outer join' }], subject_id: null }])
  if (q.includes('MAKE TASKS')) return action('Added to your plan.', [{ type: 'add_tasks', date: todayIso(0), tasks: [{ title: 'Review joins', minutes: 30 }, { title: 'Practice SQL joins', minutes: 20 }] }])
  if (q.includes('MAKE DEADLINE')) {
    const s = aliasOf('Databases')
    return action('Here is a deadline.', [{ type: 'add_deadline', subject_id: s, title: 'Joins quiz', kind: 'quiz', due_at: `${todayIso(2)}T09:00` }])
  }
  if (q.includes('QUIZ ME')) {
    const s = aliasOf('Databases')
    return action('Your quiz is ready.', [{ type: 'quiz', subject_id: s, questions: [{ q: 'What does an inner join keep?', a: 'Only matching rows.' }, { q: 'What does a left join keep?', a: 'All rows of the left table.' }] }])
  }
  if (q.includes('DRAW 3D')) return action('Here it is.', [{ type: 'draw', title: 'A cube', mode: '3d', caption: 'A cube on a floor', brief: 'a cube and a sphere' }])
  if (q.includes('DRAW JOIN')) return action('Here it is.', [{ type: 'draw', title: 'A join', mode: '2d', caption: 'Two tables meeting on a key', brief: 'two tables meeting on a key' }])
  if (q.includes('WRITE LESSON')) {
    const m = whole.match(/Joins and keys\s*\{?(T\d+)\}?/)
    return action('Writing the lesson.', [{ type: 'write_lesson', topic_id: m ? m[1] : null, title: 'Joins and keys', instruction: 'Explain joins simply' }])
  }
  if (q.includes('REVISE-COURSE')) return action('Here is the change.', [{ type: 'propose_course', revise: true, change: 'add a project and make it 6 weeks' }])
  if (q.includes('DRAFTS-CHECK')) return { pieces: inPieces('Nothing drafted.') }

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
    requests.push({ body, authorization: req.headers.authorization })
    const out = replyFor(body)
    if (out.hang) return
    if (out.status) {
      res.writeHead(out.status, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: out.error ?? 'fake failure' } }))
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
      for (const thought of out.thinking ?? []) {
        if (gone) return
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: thought } }] })}\n\n`)
        await new Promise((r) => setTimeout(r, out.delayMs ?? 0))
      }
      for (const piece of out.pieces ?? []) {
        if (gone) return
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`)
        await new Promise((r) => setTimeout(r, out.delayMs ?? 0))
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
const lastRequest = () => requests[requests.length - 1]
const lastUserContent = () => lastRequest()?.body?.messages?.at(-1)?.content
const lastUser = () => textOf(lastUserContent())
const lastUserMedia = () => mediaOf(lastUserContent())
const lastSystem = () => String(lastRequest()?.body?.messages?.[0]?.content ?? '')
const lastPrompt = () => wholeOf(lastRequest())
async function until(fn, timeout = 15_000, every = 120) {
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
/** The composer turns Send into Stop while an answer is in flight and drops Enter; wait for the turn to settle. */
const waitIdle = (page) => page.getByRole('button', { name: 'Stop answering' }).first().waitFor({ state: 'detached', timeout: 30_000 }).catch(() => undefined)
const ask = async (page, text) => {
  await waitIdle(page)
  const box = page.locator('textarea[aria-label="Ask Bili"]').first()
  await box.waitFor({ timeout: 20_000 })
  await box.fill(text)
  await box.press('Enter')
}
const waitChat = (page, id) => page.waitForURL((url) => url.pathname === `/app/chat/${id}`, { timeout: 20_000 })
const waitText = (page, text, timeout = 20_000) => page.getByText(text, { exact: false }).first().waitFor({ timeout })
const tokenFromContext = async (context) => (await context.cookies()).find((c) => c.name === 'bilimind_token')?.value ?? ''
async function askViaApi(body) {
  const res = await fetch(`${base}/api/companion/ask`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  const events = text.split('\n\n').filter((b) => b.trim()).map((b) => ({
    event: b.match(/^event: (.*)$/m)?.[1] ?? '',
    data: JSON.parse(b.match(/^data: (.*)$/m)?.[1] ?? 'null'),
  }))
  return { status: res.status, events }
}

/* ---------- state shared across sections ---------- */

const seeded = { db: '', cook: '', joins: '', pasta: '', topic: '', quizThread: '', quizMessage: '' }

/** The quiz action on a stored thread, as the server sends it (marks, score, answered_at). */
async function quizActionOf(threadId, messageId = '') {
  if (!threadId) return { message: null, action: null }
  const thread = data(await api('GET', `/companion/ask/threads/${threadId}`))
  const messages = thread?.messages ?? []
  const message = messages.find((m) => m.id === messageId) ?? messages.find((m) => (m.actions ?? []).some((a) => a.type === 'quiz')) ?? null
  return { message, action: (message?.actions ?? []).find((a) => a.type === 'quiz') ?? null }
}

async function seedData() {
  const db = data(await api('POST', '/companion/subjects', { body: { id: uuid(), title: 'Databases' } }))
  const cook = data(await api('POST', '/companion/subjects', { body: { id: uuid(), title: 'Cooking' } }))
  const joins = data(await api('POST', '/companion/items', { body: { id: uuid(), kind: 'page', title: 'Joins', preview: 'An inner join keeps only the matching rows of both tables.', subject_id: db.id } }))
  const pasta = data(await api('POST', '/companion/items', { body: { id: uuid(), kind: 'page', title: 'Pasta', preview: 'Salt the water before boiling.', subject_id: cook.id } }))
  const topic = data(await api('POST', '/companion/topics', { body: { id: uuid(), subject_id: db.id, title: 'Joins and keys' } }))
  Object.assign(seeded, { db: db.id, cook: cook.id, joins: joins.id, pasta: pasta.id, topic: topic.id })
}

let browser
let contextA
let pageA
let contextB
let pageB
let contextC
let pageC
const external = []
function track(page) {
  page.on('request', (request) => {
    const raw = request.url()
    if (raw.startsWith('data:') || raw.startsWith('blob:')) return
    try { if (new URL(raw).origin !== new URL(base).origin) external.push(raw) } catch { external.push(raw) }
  })
}
const errorsOnPage = []
function watchErrors(page, label) {
  page.on('pageerror', (e) => errorsOnPage.push(`${label}: ${String(e).slice(0, 200)}`))
}

async function runSection(name, fn) {
  try {
    await fn()
  } catch (error) {
    const message = String(error?.message ?? error).replace(/\s+/g, ' ').slice(0, 500)
    check(`${name} section completed`, false, message)
    try { if (pageA) console.log(`INFO ${name} page text: ${(await pageA.locator('body').innerText()).replace(/\s+/g, ' ').slice(-300)}`) } catch { /* best effort */ }
  }
}
function watchPage(page, label) {
  watchErrors(page, label)
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`${label}: ${m.text().slice(0, 200)}`) })
}

/* ---------- the run ---------- */

try {
  if (!skipped) {
    host = await startHost()
    base = host.base
    browser = await launchBrowser()
    if (!browser) skipped = true
  }
  if (!skipped) {
    // -------- login + key gate (no key first) --------
    contextA = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
    pageA = await contextA.newPage()
    track(pageA)
    watchPage(pageA, 'A')
    await pageA.goto(`${base}/app/chat`)
    await pageA.waitForURL((url) => url.pathname === '/login', { timeout: 15_000 })
    await login(pageA)
    await pageA.waitForURL((url) => url.pathname === '/app/chat', { timeout: 15_000 })
    token = await tokenFromContext(contextA)
    check('signed in on the web host and reached /app/chat', token.length === 64, `token ${token.length}`)

    // AC-CHAT-11 / AC-AI-20: no key
    await ask(pageA, 'NO-KEY QUESTION: explain joins')
    await waitText(pageA, 'Add a DeepSeek or OpenRouter key in Settings')
    const keyLink = pageA.getByRole('link', { name: 'Add your AI key' }).first()
    await keyLink.waitFor({ timeout: 10_000 })
    const noKeyText = await pageA.locator('main').innerText()
    check('AC-CHAT-11 no key: explains how to add one and calls no provider', noKeyText.includes('Add a DeepSeek or OpenRouter key in Settings') && requests.length === 0, `requests=${requests.length}`)
    check('AC-CHAT-11 no key: offers the settings link', (await keyLink.isVisible()) && (await keyLink.getAttribute('href')) === '/app/settings?section=keys')
    await shot(pageA, '01-chat-no-key')

    // Add the fake key through the API (UI key screen is covered by M1).
    const added = await api('POST', '/credentials', { body: { provider: 'deepseek', key: FAKE_KEY } })
    check('fake provider credential stored', added.status === 201 && added.json?.data?.last_four === 'wxyz')
    await seedData()
    check('seeded two courses and their pages', Boolean(seeded.db && seeded.cook && seeded.joins && seeded.pasta && seeded.topic))

    // -------- AC-CHAT-01 / AC-AI-02: chat basics, streaming, multi-turn, rename, history --------
    await runSection('chat-basics', async () => {
      await pageA.goto(`${base}/app/chat`)
      await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
      await ask(pageA, 'CONTEXT alpha: explain joins')
      await waitText(pageA, 'Alpha answer.')
      await pageA.waitForURL(/\/app\/chat\/[0-9a-f-]{36}$/, { timeout: 15_000 })
      const threadId = pageA.url().match(/chat\/([0-9a-f-]{36})$/)?.[1] ?? ''
      const firstReq = requests.at(-1)
      check('AC-AI-02 first answer streams and is stored on a new thread', threadId.length === 36 && requests.some((r) => r.body.messages?.at(-1)?.content?.includes('CONTEXT alpha')), `thread ${threadId.slice(0, 8)}`)
      check('AC-AI-02 provider called with stored key and stream', firstReq?.authorization === `Bearer ${FAKE_KEY}` && firstReq?.body?.stream === true)

      await ask(pageA, 'CONTEXT beta: and what about left joins?')
      await waitText(pageA, 'Beta answer, building on alpha.')
      const roles = requests.at(-1)?.body?.messages?.map((m) => m.role) ?? []
      const historyTexts = requests.at(-1)?.body?.messages?.map((m) => String(m.content)).join(' | ') ?? ''
      check('AC-CHAT-03 follow-up keeps the thread context (system,user,assistant,user)', JSON.stringify(roles) === JSON.stringify(['system', 'user', 'assistant', 'user']) && historyTexts.includes('Alpha answer.') && historyTexts.includes('CONTEXT alpha'), roles.join(','))
      await shot(pageA, '02-chat-multi-turn')

      // rename from the chat header
      await pageA.locator('button[title="Rename"]').first().click()
      const nameInput = pageA.getByLabel('Chat name').first()
      await nameInput.fill('Joins chat renamed')
      await nameInput.press('Enter')
      await pageA.getByRole('button', { name: 'Joins chat renamed', exact: true }).first().waitFor({ timeout: 10_000 })
      await pageA.reload()
      await waitText(pageA, 'Joins chat renamed')
      const threadApi = data(await api('GET', `/companion/ask/threads/${threadId}`))
      check('AC-CHAT-01 rename persists after reload', threadApi?.title === 'Joins chat renamed' && Array.isArray(threadApi?.messages) && threadApi.messages.length === 4, `messages=${threadApi?.messages?.length}`)

      // sidebar history groups (Today at least) and opening a history row
      await pageA.goto(`${base}/app/chat`)
      const todayGroup = pageA.locator('aside, nav, div').locator('section[aria-label="Today"]').first()
      await todayGroup.waitFor({ timeout: 15_000 })
      const todayTexts = await todayGroup.innerText()
      check('AC-CHAT-01 history is grouped and lists the thread under Today', todayTexts.includes('Joins chat renamed'))

      // open the thread from the sidebar
      await pageA.getByRole('link', { name: 'Joins chat renamed' }).first().click()
      await waitChat(pageA, threadId)
      await waitText(pageA, 'Beta answer, building on alpha.')
      check('AC-CHAT-12 clicking a history row opens that chat', pageA.url().includes(threadId))
    })

    // -------- AC-CHAT-02 / AC-CHAT-05 / AC-CHAT-03: scope, citations, source jump --------
    await runSection('scope', async () => {
      // Chat page: "Answers from" narrows to one course, then all courses.
      await pageA.goto(`${base}/app/chat`)
      await pageA.getByRole('button', { name: /What the answers come from|Answers from/i }).first().click()
      const list = pageA.getByRole('listbox', { name: 'What the answers come from' })
      await list.waitFor({ timeout: 10_000 })
      await list.getByRole('option', { name: /Databases/ }).click()
      await ask(pageA, 'SCOPE COURSE: what does an inner join keep?')
      await waitText(pageA, 'Course answer')
      const coursePrompt = lastPrompt()
      check('AC-CHAT-02 scope=current course: grounding reads that course, not another', lastSystem().includes('THE COURSE IN FRONT OF THEM: Databases') && lastSystem().includes('Joins') && !coursePrompt.includes('Salt the water before boiling.'), lastSystem().includes('THE COURSE IN FRONT OF THEM: Databases') ? 'course block ok' : 'missing course block')
      // citation chip from the answer
      const cite = pageA.getByRole('button', { name: /^1\s*Joins/ }).first()
      const hasCite = await cite.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
      check('AC-CHAT-03 answer shows a source chip and quote', hasCite)

      // switch to all courses and ask a question grounded in another course's page
      await pageA.getByRole('button', { name: /What the answers come from|Answers from/i }).first().click()
      await pageA.getByRole('listbox', { name: 'What the answers come from' }).getByRole('option', { name: /All your courses/ }).click()
      await ask(pageA, 'SCOPE-ALL: where should the salt go?')
      await waitText(pageA, 'All courses answer')
      const allPrompt = lastUser()
      check('AC-CHAT-02 scope=all material: finds the matching page across courses', allPrompt.includes('Salt the water before boiling.') && allPrompt.includes('MATERIAL FOR THIS QUESTION'), `hasPasta=${allPrompt.includes('Salt the water before boiling.')}`)
      const allCite = pageA.getByRole('button', { name: /Pasta/ }).first()
      await allCite.waitFor({ timeout: 10_000 })
      await shot(pageA, '03-chat-scope-citation')
      await allCite.click()
      await pageA.waitForURL(/\/app\/courses\/[0-9a-f-]+\?open=note:|\/app\/notes\//, { timeout: 15_000 })
      await waitText(pageA, 'Pasta')
      check('AC-CHAT-03 clicking a citation jumps to the source page', pageA.url().includes('Pasta') || pageA.url().includes(seeded.cook) || pageA.url().includes(seeded.pasta), pageA.url().replace(base, ''))

      // Page tab dock: "Reads / This page" (scope=here), then Everything
      await pageA.goto(`${base}/app/courses/${seeded.db}?open=note:${seeded.joins}`)
      await pageA.getByRole('button', { name: /^Reads/i }).first().waitFor({ timeout: 20_000 })
      const readsLabel = await pageA.getByRole('button', { name: /^Reads/i }).first().innerText()
      check('AC-CHAT-02 page context offers the "This page" scope chip', /This page/i.test(readsLabel), readsLabel.replace(/\s+/g, ' '))
      await ask(pageA, 'SCOPE HERE: what does my note say about inner joins?')
      await waitText(pageA, 'An inner join keeps only matching rows')
      const herePrompt = lastPrompt()
      check('AC-CHAT-02 scope=current material (page): sends what is open on screen', lastSystem().includes('WHAT IS OPEN ON THEIR SCREEN: Joins (page)') && herePrompt.includes('An inner join keeps only the matching rows of both tables.'), lastSystem().includes('WHAT IS OPEN ON THEIR SCREEN') ? 'here context' : 'missing here context')
      const hereCite = pageA.getByRole('button', { name: /^1\s*Joins/ }).first()
      await hereCite.waitFor({ timeout: 10_000 }).catch(() => undefined)
      const hereCiteTitle = (await hereCite.getAttribute('title').catch(() => '')) ?? ''
      check('AC-CHAT-02/03 source chip carries the cited quote', hereCiteTitle.includes('An inner join keeps only the matching rows'), hereCiteTitle.slice(0, 100))
      await shot(pageA, '04-dock-scope-here')
      // switch scope to Everything
      await pageA.getByRole('button', { name: /^Reads/i }).first().click()
      await pageA.getByRole('listbox', { name: 'What it answers from' }).getByRole('option', { name: /Everything/ }).click()
      await pageA.getByRole('button', { name: /^Reads/i }).first().waitFor({ timeout: 10_000 })
      await ask(pageA, 'SCOPE-ALL: where should the salt go?')
      await waitText(pageA, 'All courses answer')
      const dockAllPrompt = lastPrompt()
      check('AC-CHAT-02 scope switched to everything in the same dock', !lastSystem().includes('WHAT IS OPEN ON THEIR SCREEN:') && dockAllPrompt.includes('Salt the water before boiling.'), lastSystem().includes('WHAT IS OPEN') ? 'still here' : 'scope=everything')

      // attachments: specified material (file) + note/page + image
      await pageA.goto(`${base}/app/chat`)
      await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
      const fileInput = pageA.locator('input[type="file"]').first()
      await fileInput.setInputFiles({ name: 'normalisation.txt', mimeType: 'text/plain', buffer: Buffer.from('Week 3 covers normal forms and how to reach third normal form.') })
      await pageA.getByText('normalisation.txt').first().waitFor({ timeout: 15_000 })
      await ask(pageA, 'ATTACH QUESTION: what is in this file?')
      await waitText(pageA, 'normalisation removes partial dependencies')
      const attachPrompt = lastUser()
      check('AC-CHAT-02/04 specified material: uploaded file is read and sent to the model', attachPrompt.includes('WHAT THEY ATTACHED TO THIS CHAT') && attachPrompt.includes('third normal form'))
      const fileCite = pageA.getByRole('button', { name: /normalisation\.txt/ }).first()
      const hasFileCite = await fileCite.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
      check('AC-CHAT-03 attachment answer cites the file', hasFileCite)
      await shot(pageA, '05-chat-attachment')

      // attachment stays with the thread on the following turn
      await ask(pageA, 'ATTACH FOLLOW-UP: and what about second normal form?')
      await waitText(pageA, 'Still about normal forms')
      check('AC-CHAT-04 attachment stays with the thread for later turns', lastUser().includes('third normal form') && lastUser().includes('WHAT THEY ATTACHED TO THIS CHAT'))

      // attach a note/page via the picker
      await pageA.goto(`${base}/app/chat`)
      await pageA.getByRole('button', { name: 'Add files, notes, links and more' }).click()
      await pageA.getByRole('menuitem', { name: /Attach notes/ }).click()
      const picker = pageA.getByRole('dialog').filter({ hasText: 'Attach notes' }).first()
      await picker.waitFor({ timeout: 10_000 })
      await picker.getByRole('checkbox', { name: /Joins/i }).first().click()
      await picker.getByRole('button', { name: 'Attach', exact: true }).click()
      await pageA.getByText('Joins', { exact: true }).first().waitFor({ timeout: 10_000 })
      await ask(pageA, 'ATTACH QUESTION: what does this page say?')
      await waitText(pageA, 'normalisation removes partial dependencies')
      check('AC-CHAT-04 note/page can be attached and ground the answer', lastUser().includes('Joins') && lastUser().includes('An inner join keeps only the matching rows of both tables.'))

      // image attachment: read from the stored file and sent to the model as image_url base64
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
      await pageA.goto(`${base}/app/chat`)
      await pageA.locator('input[type="file"]').first().setInputFiles({ name: 'diagram.png', mimeType: 'image/png', buffer: png })
      await pageA.getByText('diagram.png').first().waitFor({ timeout: 15_000 })
      await ask(pageA, 'IMAGE QUESTION: what does the picture show?')
      await waitText(pageA, 'I can see the diagram.')
      const imagePrompt = lastUser()
      const imageContent = lastUserContent()
      const imageMedia = lastUserMedia()
      const imageUrl = imageMedia.find((p) => p?.type === 'image_url')?.image_url?.url ?? ''
      check('AC-CHAT-04 image is accepted as an attachment and sent as MEDIA ATTACHED (not COULD NOT BE READ)', imagePrompt.includes('MEDIA ATTACHED TO THIS MESSAGE') && imagePrompt.includes('diagram.png (image)') && !imagePrompt.includes('COULD NOT BE READ'), imagePrompt.includes('diagram.png (image)') ? 'named as media' : 'not named as media')
      check('AC-CHAT-04 image is sent to the model as an image_url base64 content part', Array.isArray(imageContent) && imageContent[0]?.type === 'text' && JSON.stringify(imageMedia) === JSON.stringify([{ type: 'image_url', image_url: { url: `data:image/png;base64,${png.toString('base64')}` } }]), `${imageMedia[0]?.type ?? 'missing'} ${String(imageUrl).slice(0, 34)}`)
      const imageBody = await pageA.locator('main').innerText()
      check('AC-CHAT-04 image flow shows no COULD NOT BE READ in the provider prompt or the chat UI', !imagePrompt.includes('COULD NOT BE READ') && !imageBody.includes('COULD NOT BE READ'), imageBody.includes('COULD NOT BE READ') ? 'unread shown in UI' : 'no unread wording')

      // audio attachment: read from the stored file and sent as input_audio base64
      const wav = Buffer.alloc(44)
      wav.write('RIFF', 0, 'ascii'); wav.writeUInt32LE(36, 4); wav.write('WAVE', 8, 'ascii'); wav.write('fmt ', 12, 'ascii')
      const form = new FormData()
      form.append('file', new File([wav], 'lecture.wav', { type: 'audio/wav' }))
      const uploaded = await fetch(`${base}/api/companion/items/upload`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form })
      const audioItem = (await uploaded.json())?.data
      const audioAsk = await askViaApi({ message: 'AUDIO QUESTION: what does the recording say?', scope: 'everything', context: { kind: 'everything' }, attachments: [{ kind: 'file', item_id: audioItem?.id, label: 'lecture.wav' }] })
      const audioPrompt = lastUser()
      const audioMedia = lastUserMedia()
      const audioDone = audioAsk.events.find((e) => e.event === 'done')?.data?.message
      check('AC-CHAT-04 audio is accepted as an attachment and sent as input_audio base64 (not COULD NOT BE READ)', uploaded.status === 201 && audioAsk.status === 200 && audioDone?.text === 'The recording says hello.' && audioPrompt.includes('MEDIA ATTACHED TO THIS MESSAGE') && audioPrompt.includes('lecture.wav (audio)') && !audioPrompt.includes('COULD NOT BE READ') && JSON.stringify(audioMedia) === JSON.stringify([{ type: 'input_audio', input_audio: { data: wav.toString('base64'), format: 'wav' } }]), `${audioMedia[0]?.type ?? 'missing'} ${String(audioMedia[0]?.input_audio?.data ?? '').slice(0, 12)}…`)

      // AC-CHAT-05: quoting a passage sends it to the model and answers with a locatable citation
      const quoted = await askViaApi({ message: 'QUOTE QUESTION: what does this mean?', quote: 'An inner join keeps only the matching rows of both tables.', scope: 'here', context: { kind: 'page', label: 'Joins', item_id: seeded.joins, subject_id: seeded.db, excerpt: 'Joins\n\nAn inner join keeps only the matching rows of both tables.' } })
      const quoteDone = quoted.events.find((e) => e.event === 'done')?.data
      const quoteMsg = quoteDone?.message
      check('AC-CHAT-05 quoted passage reaches the model', lastUser().includes('About this passage') && lastUser().includes('An inner join keeps only the matching rows of both tables.'))
      check('AC-CHAT-05 quoted answer cites the exact source with a quote', quoteMsg?.citations?.[0]?.kind === 'item' && quoteMsg.citations[0]?.id === seeded.joins && String(quoteMsg.citations[0]?.quote ?? '').includes('An inner join keeps only the matching rows'), JSON.stringify(quoteMsg?.citations?.[0] ?? null).slice(0, 120))
    })

    // -------- AC-CHAT-06 / AC-AI-07 / AC-AI-13: action cards create real rows --------
    await runSection('actions', async () => {
      const objects = async (collection) => data(await api('GET', `/companion/${collection}`)) ?? []
      const askNew = async (text) => {
        await pageA.goto(`${base}/app/chat`)
        await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
        await ask(pageA, text)
      }
      await askNew('SAVE NOTE: keep a note about joins')
      await pageA.getByRole('button', { name: 'Save note', exact: true }).first().click({ timeout: 20_000 })
      const noteItem = await until(async () => (await objects('items')).find((i) => i.title === 'Joins cheat sheet'), 15_000).catch(() => null)
      check('AC-CHAT-06/AC-AI-13 create_page: Save note makes a real, reopenable page', Boolean(noteItem), noteItem?.id?.slice(0, 8) ?? 'missing')
      check('AC-AI-01 actions JSON never reaches the prose', !(await pageA.locator('body').innerText()).includes('create_page'))
      if (noteItem) {
        await pageA.getByRole('link', { name: 'Open', exact: true }).first().click()
        await pageA.waitForURL(new RegExp(`/app/notes/${noteItem.id}`), { timeout: 15_000 })
        await pageA.locator('.ProseMirror').first().waitFor({ timeout: 20_000 })
        check('AC-AI-18 saved note opens from the action card', (await pageA.locator('.ProseMirror').first().innerText()).includes('An inner join keeps only the matching rows.'))
      }

      await askNew('MAKE CARDS: flashcards on joins')
      await pageA.getByRole('button', { name: 'Add cards', exact: true }).first().click({ timeout: 20_000 })
      const madeCards = await until(async () => {
        const found = (await objects('cards')).filter((c) => c.front === 'What does an inner join keep?' || c.front === 'What does a left join keep?' || c.front === 'What is a primary key?')
        return found.length === 3 ? found : null
      }, 15_000).catch(() => [])
      check('AC-CHAT-06/AC-AI-07 create_cards: flashcards are stored and due for practice', madeCards.length === 3 && madeCards.every((c) => c.due_at) && madeCards.every((c) => c.subject_id === seeded.db), `cards=${madeCards.length} subjects=${[...new Set(madeCards.map((c) => c.subject_id))].join(',')}`)

      await askNew('MAKE BOARD: mind map of joins')
      await pageA.getByRole('button', { name: 'Make whiteboard', exact: true }).first().click({ timeout: 20_000 })
      const board = await until(async () => {
        const found = (await objects('items')).find((i) => i.title === 'Joins mind map')
        if (!found) return null
        const doc = data(await api('GET', `/companion/items/${found.id}/doc`))
        return (doc?.updates?.length ?? 0) > 0 || doc?.snapshot ? { board: found, doc } : null
      }, 15_000).catch(() => null)
      check('AC-CHAT-09/AC-AI-10 create_board: mind map becomes a whiteboard with stored objects', Boolean(board), `updates=${board?.doc?.updates?.length ?? 0}`)

      await askNew('MAKE TASKS: plan joins practice')
      await pageA.getByRole('button', { name: 'Add to plan', exact: true }).first().click({ timeout: 20_000 })
      const tasks = await until(async () => {
        const found = (await objects('plan-tasks')).filter((t) => t.title === 'Review joins' || t.title === 'Practice SQL joins')
        return found.length === 2 ? found : null
      }, 15_000).catch(() => [])
      check('AC-CHAT-06 create plan tasks: real plan-tasks rows', tasks.length === 2 && tasks.every((t) => t.kind === 'own'), `tasks=${tasks.length}`)

      await askNew('MAKE DEADLINE: joins quiz')
      await pageA.getByRole('button', { name: 'Add deadline', exact: true }).first().click({ timeout: 20_000 })
      const deadline = await until(async () => (await objects('deadlines')).find((d) => d.title === 'Joins quiz'), 15_000).catch(() => null)
      check('AC-CHAT-06 add_deadline: deadline stored on the right course', Boolean(deadline) && deadline.subject_id === seeded.db && deadline.confirmed === true, `due ${deadline?.due_at}`)
      await shot(pageA, '06-chat-action-deadline')

      // write a lesson from the chat (topic alias) and verify it renders
      await pageA.goto(`${base}/app/chat`)
      await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
      await pageA.getByRole('button', { name: /What the answers come from|Answers from/i }).first().click()
      await pageA.getByRole('listbox', { name: 'What the answers come from' }).getByRole('option', { name: /Databases/ }).click()
      await ask(pageA, 'WRITE LESSON: write the joins and keys lesson')
      await waitText(pageA, 'Writing the lesson.')
      await pageA.getByRole('button', { name: 'Write lesson', exact: true }).first().click({ timeout: 20_000 })
      const bridge = data(await api('POST', `/companion/topics/${seeded.topic}/lesson`))
      const readNode = async () => {
        const course = bridge?.course_id ? data(await api('GET', `/courses/${bridge.course_id}`)) : null
        return (course?.nodes ?? []).find((n) => n.id === bridge?.node_id) ?? null
      }
      const node = await until(async () => {
        const n = await readNode()
        return n?.status === 'ready' ? n : null
      }, 45_000, 400).catch(readNode).catch(() => null)
      check('AC-CHAT-06/AC-AI-07 write_lesson: lesson generated from a chat action', node?.status === 'ready', `node=${node?.id} status=${node?.status}`)
      if (node?.status === 'ready') {
        await pageA.goto(`${base}/app/courses/${seeded.db}?open=lesson:${node.id}`)
        await waitText(pageA, 'Vorrei is the polite way', 30_000)
        const lessonText = await pageA.locator('body').innerText()
        check('AC-AI-18 generated lesson opens and renders its blocks', lessonText.includes('How do you politely ask for a coffee?'))
        await shot(pageA, '07-lesson-opened')
        const reads = pageA.getByRole('button', { name: /^Reads/i }).first()
        await reads.waitFor({ timeout: 15_000 })
        const readsText = await reads.innerText()
        check('AC-CHAT-02 lesson context offers "This lesson" scope', /This lesson/i.test(readsText), readsText.replace(/\s+/g, ' '))
        await ask(pageA, 'SCOPE HERE: what does this lesson teach?')
        await waitText(pageA, 'An inner join keeps only matching rows')
        check('AC-CHAT-02 scope=current lesson: sends the open lesson text', lastSystem().includes('WHAT IS OPEN ON THEIR SCREEN: Joins and keys (lesson)') && lastPrompt().includes('Vorrei'), lastSystem().includes('(lesson)') ? 'lesson context' : 'missing')
      }
      seeded.nodeId = node?.id ?? null
    })

    // -------- AC-CHAT-07: course draft in chat, revise, confirm --------
    await runSection('proposal', async () => {
      const before = (data(await api('GET', '/companion/subjects')) ?? []).map((s) => s.title)
      await pageA.goto(`${base}/app/chat`)
      await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
      await pageA.getByRole('button', { name: 'Add files, notes, links and more' }).click()
      await pageA.getByRole('menuitem', { name: /Make a course/ }).click()
      const box = pageA.getByLabel('What do you want to learn?', { exact: true }).first()
      await box.fill('Italian for my trip')
      await box.press('Enter')
      const draft1 = pageA.getByRole('region', { name: 'Course draft: Italian basics' }).first()
      await draft1.waitFor({ timeout: 25_000 })
      check('AC-CHAT-07 course draft arrives as a card before anything is created', !before.includes('Italian basics') && !(await pageA.locator('body').innerText()).includes('propose_course'))
      await shot(pageA, '08-course-draft')

      // revise with feedback in words. The draft card is ready before the answer finishes typing: ask waits for the turn.
      const beforeRevise = requests.length
      await ask(pageA, 'REVISE-COURSE: make it 6 weeks and add a project')
      const draft2 = pageA.getByRole('region', { name: 'Course draft: Italian basics in 6 weeks' }).first()
      await draft2.waitFor({ timeout: 25_000 })
      const reviseReq = requests.slice(beforeRevise).find((r) => String(r.body.messages?.[0]?.content ?? '').startsWith('You turn what a learner gives you'))
      check('AC-CHAT-07 feedback sends the current draft and the requested change to the model', Boolean(reviseReq) && String(reviseReq.body.messages.at(-1).content).includes('THE CURRENT DRAFT') && String(reviseReq.body.messages.at(-1).content).includes('add a project'))
      const revisedText = await draft2.innerText()
      check('AC-CHAT-07 revised draft replaces the old one with the new topics', revisedText.includes('Final project') && revisedText.includes('Italian basics in 6 weeks'))

      // create the course (once the turn has settled: Create carries the message it marks created)
      await waitIdle(pageA)
      await draft2.getByRole('button', { name: 'Create course', exact: true }).click()
      const subjects = await until(async () => {
        const list = data(await api('GET', '/companion/subjects')) ?? []
        return list.some((s) => s.title === 'Italian basics in 6 weeks') ? list : null
      }, 20_000).catch(async () => data(await api('GET', '/companion/subjects')) ?? [])
      const italian = subjects.find((s) => s.title === 'Italian basics in 6 weeks')
      const topics = (data(await api('GET', '/companion/topics')) ?? []).filter((t) => t.subject_id === italian?.id)
      const topicTitles = topics.map((t) => t.title)
      check('AC-CHAT-07 confirmed draft creates the real course with its topics', Boolean(italian) && ['Ordering food', 'Numbers and prices', 'Final project', 'Ordering a full meal'].every((t) => topicTitles.includes(t)), `topics=${topicTitles.join(',')}`)
      seeded.italian = italian?.id ?? null
      seeded.italianTopic = topics.find((t) => t.title === 'Ordering food')?.id ?? null
      check('AC-CHAT-07 unconfirmed draft never polluted the course library', !before.includes('Italian basics'), subjects.filter((s) => s.title.startsWith('Italian basics')).length === 1)
    })

    // -------- AC-CHAT-08: quiz in the thread --------
    await runSection('quiz', async () => {
      await pageA.goto(`${base}/app/chat`)
      await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
      await ask(pageA, 'QUIZ ME on joins')
      const quiz = pageA.getByRole('region', { name: 'Quiz' }).first()
      await quiz.waitFor({ timeout: 20_000 })
      const quizText1 = await quiz.innerText()
      check('AC-CHAT-08 quiz card appears in the thread with its first question', quizText1.includes('1 of 2') && quizText1.includes('What does an inner join keep?'))
      await quiz.getByRole('button', { name: 'Show the answer', exact: true }).click()
      await quiz.getByText('Only matching rows.', { exact: true }).waitFor({ timeout: 10_000 })
      await quiz.getByRole('button', { name: 'Got it', exact: true }).click()
      await quiz.getByText('What does a left join keep?', { exact: true }).waitFor({ timeout: 10_000 })
      await quiz.getByRole('button', { name: 'Show the answer', exact: true }).click()
      await quiz.getByRole('button', { name: 'Missed it', exact: true }).click()
      const urlBefore = pageA.url()
      const quizId = urlBefore.match(/chat\/([0-9a-f-]{36})$/)?.[1] ?? ''
      // Marks are saved to the server asynchronously: wait for the save before reloading.
      const savedQuiz = await until(async () => {
        const { action } = await quizActionOf(quizId)
        return action?.marks?.length === 2 ? action : null
      }, 10_000, 150).catch(() => null)
      check('AC-CHAT-08 marks and score are saved on the server', JSON.stringify(savedQuiz?.marks) === JSON.stringify(['got', 'missed']) && savedQuiz?.score?.got === 1 && savedQuiz?.score?.total === 2 && typeof savedQuiz?.answered_at === 'string' && !Number.isNaN(Date.parse(savedQuiz.answered_at)), `marks=${JSON.stringify(savedQuiz?.marks)} score=${JSON.stringify(savedQuiz?.score)} answered_at=${savedQuiz?.answered_at ?? null}`)
      const quizTextEnd = await quiz.innerText()
      const quizButtons = await quiz.locator('button').allInnerTexts()
      check('AC-CHAT-08 quiz can be answered, marked and shows a score/feedback', quizTextEnd.includes('1 of 2') && quizButtons.some((b) => b.includes('Make cards of the one I missed')) && quizButtons.some((b) => b.trim() === 'Again'), `score=${quizTextEnd.includes('1 of 2')} buttons=${quizButtons.join('|')}`)
      await shot(pageA, '09-chat-quiz')
      await pageA.reload()
      const quizAfterEl = pageA.getByRole('region', { name: 'Quiz' }).first()
      await quizAfterEl.getByRole('button', { name: 'Again', exact: true }).waitFor({ timeout: 20_000 })
      const quizAfter = await quizAfterEl.innerText()
      const quizAfterButtons = await quizAfterEl.locator('button').allInnerTexts()
      const stored = quizId ? data(await api('GET', `/companion/ask/threads/${quizId}`)) : null
      const storedMsg = (stored?.messages ?? []).find((m) => (m.actions ?? []).some((a) => a.type === 'quiz'))
      check('AC-CHAT-08 the thread keeps the quiz action after reload', Boolean(storedMsg))
      check('AC-CHAT-08 the learner\'s answers and score survive a reload', quizAfterButtons.some((b) => /Show the answer/.test(b)) === false && quizAfterButtons.some((b) => /Again|Make cards/.test(b)), `after reload: ${quizAfter.replace(/\s+/g, ' ').slice(0, 70)} · buttons=${quizAfterButtons.join('|')}`)
      seeded.quizThread = quizId
      seeded.quizMessage = storedMsg?.id ?? ''
    })

    // -------- AC-CHAT-08 / AC-CHAT-10: quiz marks on the server and across devices --------
    await runSection('quiz-server', async () => {
      const threadId = seeded.quizThread
      const messageId = seeded.quizMessage
      const quizPath = `/app/chat/${threadId}`
      const serverAction = async () => (await quizActionOf(threadId, messageId)).action
      const quizState = async (expected) => until(async () => {
        const action = await serverAction()
        return expected(action) ? action : null
      }, 10_000, 150).catch(() => null)

      // A fresh browser context starts with empty localStorage: the saved score can only come from the server.
      const contextD = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
      const pageD = await contextD.newPage()
      track(pageD)
      watchPage(pageD, 'D')
      await pageD.goto(`${base}${quizPath}`)
      await pageD.waitForURL((url) => url.pathname === '/login', { timeout: 15_000 })
      await login(pageD)
      await pageD.waitForURL((url) => url.pathname === quizPath, { timeout: 15_000 })
      const quizD = pageD.getByRole('region', { name: 'Quiz' }).first()
      await quizD.getByRole('button', { name: 'Again', exact: true }).waitFor({ timeout: 20_000 })
      const quizDText = await quizD.innerText()
      const quizDButtons = await quizD.locator('button').allInnerTexts()
      const localQuiz = await pageD.evaluate(() => localStorage.getItem('bm:ai-quiz'))
      check('AC-CHAT-08 / AC-CHAT-10 a new device with no local data opens the quiz on the saved score', quizDText.includes('1 of 2') && quizDText.includes('Half held') && quizDButtons.some((b) => b.includes('Make cards of the one I missed')) && !quizDButtons.some((b) => /Show the answer/.test(b)) && localQuiz === null, `new device: ${quizDText.replace(/\s+/g, ' ').slice(0, 80)} · buttons=${quizDButtons.join('|')} · localStorage=${localQuiz ?? 'empty'}`)
      await shot(pageD, '09b-chat-quiz-new-device')

      // Again clears the sheet on the server and restarts the quiz at question 1.
      await quizD.getByRole('button', { name: 'Again', exact: true }).click()
      const cleared = await quizState((a) => Array.isArray(a?.marks) && a.marks.length === 0)
      check('AC-CHAT-08 Again clears the saved marks on the server', Boolean(cleared) && cleared.score?.got === 0 && cleared.score?.total === 2 && cleared.answered_at === null, `marks=${JSON.stringify(cleared?.marks)} score=${JSON.stringify(cleared?.score)} answered_at=${cleared?.answered_at ?? null}`)
      await quizD.getByRole('button', { name: 'Show the answer', exact: true }).waitFor({ timeout: 10_000 })
      const quizDRestartButtons = await quizD.locator('button').allInnerTexts()
      check('AC-CHAT-08 after Again the quiz restarts at its first question', (await quizD.innerText()).includes('1 of 2') && quizDRestartButtons.some((b) => /Show the answer/.test(b)) && !quizDRestartButtons.some((b) => /Again|Make cards/.test(b)), `buttons=${quizDRestartButtons.join('|')}`)

      // The original device picks up the cleared sheet from the server.
      await pageA.goto(`${base}${quizPath}`)
      const quizA = pageA.getByRole('region', { name: 'Quiz' }).first()
      await quizA.getByRole('button', { name: 'Show the answer', exact: true }).waitFor({ timeout: 20_000 })
      const quizAButtons = await quizA.locator('button').allInnerTexts()
      check('AC-CHAT-08 / AC-CHAT-10 the original device opens the cleared quiz from the server', (await quizA.innerText()).includes('1 of 2') && quizAButtons.some((b) => /Show the answer/.test(b)) && !quizAButtons.some((b) => /Again|Make cards/.test(b)), `buttons=${quizAButtons.join('|')}`)

      // Answer question 1 on the new device: the server keeps the prefix; the original device resumes at question 2.
      await quizD.getByRole('button', { name: 'Show the answer', exact: true }).click()
      await quizD.getByRole('button', { name: 'Got it', exact: true }).click()
      const prefix = await quizState((a) => Array.isArray(a?.marks) && a.marks.length === 1)
      check('AC-CHAT-10 a mark on the new device is saved on the server as a prefix', JSON.stringify(prefix?.marks) === JSON.stringify(['got']) && prefix?.score?.got === 1 && prefix?.score?.total === 2 && typeof prefix?.answered_at === 'string', `marks=${JSON.stringify(prefix?.marks)} score=${JSON.stringify(prefix?.score)}`)
      await pageA.reload()
      const quizA2 = pageA.getByRole('region', { name: 'Quiz' }).first()
      await quizA2.getByRole('button', { name: 'Show the answer', exact: true }).waitFor({ timeout: 20_000 })
      const quizA2Text = await quizA2.innerText()
      const quizA2Buttons = await quizA2.locator('button').allInnerTexts()
      check('AC-CHAT-10 the original device resumes at the next question after a reload', quizA2Text.includes('2 of 2') && quizA2Text.includes('What does a left join keep?') && quizA2Buttons.some((b) => /Show the answer/.test(b)), `original device: ${quizA2Text.replace(/\s+/g, ' ').slice(0, 60)} · buttons=${quizA2Buttons.join('|')}`)

      // Finish on the original device: the new device reloads into the finished score.
      await quizA2.getByRole('button', { name: 'Show the answer', exact: true }).click()
      await quizA2.getByRole('button', { name: 'Missed it', exact: true }).click()
      const finished = await quizState((a) => Array.isArray(a?.marks) && a.marks.length === 2)
      check('AC-CHAT-10 finishing on the original device saves the full marks on the server', JSON.stringify(finished?.marks) === JSON.stringify(['got', 'missed']) && finished?.score?.got === 1 && finished?.score?.total === 2, `marks=${JSON.stringify(finished?.marks)} score=${JSON.stringify(finished?.score)}`)
      await pageD.reload()
      const quizD2 = pageD.getByRole('region', { name: 'Quiz' }).first()
      await quizD2.getByRole('button', { name: 'Again', exact: true }).waitFor({ timeout: 20_000 })
      const quizD2Text = await quizD2.innerText()
      const quizD2Buttons = await quizD2.locator('button').allInnerTexts()
      check('AC-CHAT-10 the new device reloads into the finished score saved from the other device', quizD2Text.includes('1 of 2') && quizD2Buttons.some((b) => b.includes('Make cards of the one I missed')) && !quizD2Buttons.some((b) => /Show the answer/.test(b)), `new device: ${quizD2Text.replace(/\s+/g, ' ').slice(0, 60)} · buttons=${quizD2Buttons.join('|')}`)
      await shot(pageD, '09c-chat-quiz-cross-device')
      await contextD.close()
    })

    // -------- AC-CHAT-08: a failed save rolls back and tells the learner --------
    await runSection('quiz-save-failure', async () => {
      const threadId = seeded.quizThread
      const messageId = seeded.quizMessage
      const quizPath = `/app/chat/${threadId}`
      const before = (await quizActionOf(threadId, messageId)).action
      const contextE = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
      const pageE = await contextE.newPage()
      track(pageE)
      watchErrors(pageE, 'E')
      await pageE.goto(`${base}${quizPath}`)
      await pageE.waitForURL((url) => url.pathname === '/login', { timeout: 15_000 })
      await login(pageE)
      await pageE.waitForURL((url) => url.pathname === quizPath, { timeout: 15_000 })
      const quizE = pageE.getByRole('region', { name: 'Quiz' }).first()
      await quizE.getByRole('button', { name: 'Again', exact: true }).waitFor({ timeout: 20_000 })
      // Fail the next save from this page only.
      await pageE.route('**/api/companion/ask/messages/*/quiz', (route) => route.abort())
      await quizE.getByRole('button', { name: 'Again', exact: true }).click()
      const toast = pageE.getByRole('status').getByText("Your answer wasn't saved")
      const toastVisible = await toast.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
      const quizEText = await quizE.innerText()
      const quizEButtons = await quizE.locator('button').allInnerTexts()
      const after = (await quizActionOf(threadId, messageId)).action
      check('AC-CHAT-08 a failed save tells the learner and rolls back to the saved score', toastVisible && quizEText.includes('1 of 2') && quizEButtons.some((b) => b.includes('Make cards of the one I missed')) && !quizEButtons.some((b) => /Show the answer/.test(b)) && JSON.stringify(after?.marks) === JSON.stringify(before?.marks), `toast=${toastVisible} buttons=${quizEButtons.join('|')} server marks=${JSON.stringify(after?.marks)}`)
      await pageE.unroute('**/api/companion/ask/messages/*/quiz')
      await shot(pageE, '09d-chat-quiz-save-failed')
      await contextE.close()
    })

    // -------- AC-CHAT-09 / AC-AI-10 / AC-AI-11: visuals, 2D + 3D, save & reopen --------
    await runSection('visuals', async () => {
      await pageA.goto(`${base}/app/chat`)
      await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
      await ask(pageA, 'DRAW JOIN: show me how an inner join works')
      const img = pageA.locator('img[src^="data:image/svg"], img[src^="blob:"]').first()
      await img.waitFor({ timeout: 25_000 })
      check('AC-CHAT-09/AC-AI-11 2D SVG drawing renders under the answer', await img.isVisible())
      check('AC-CHAT-09 the drawing call disables provider thinking', requests.some((r) => r.body.thinking?.type === 'disabled'))
      await shot(pageA, '10-chat-drawing-2d')
      // keep the drawing as a note and reopen it
      await pageA.getByRole('button', { name: 'Keep as a note', exact: true }).first().click({ timeout: 20_000 })
      const openLink = pageA.getByRole('link', { name: 'Open', exact: true }).first()
      await openLink.waitFor({ timeout: 15_000 })
      const openHref = await openLink.getAttribute('href')
      check('AC-CHAT-09/AC-AI-18 drawing saves as a note and exposes Open', Boolean(openHref?.startsWith('/app/notes/') || openHref?.includes('open=note')), openHref ?? '')
      if (openHref) {
        await pageA.goto(`${base}${openHref}`)
        await pageA.locator('img[src^="data:image/svg"], img[src^="blob:"]').first().waitFor({ timeout: 20_000 })
        check('AC-CHAT-09 saved drawing reopens in the note', true)
      }

      // 3D scene
      await pageA.goto(`${base}/app/chat`)
      await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
      await ask(pageA, 'DRAW 3D: show me a cube in 3D')
      await pageA.getByText('Cube', { exact: true }).first().waitFor({ timeout: 25_000 })
      const canvas = pageA.locator('canvas').first()
      check('AC-CHAT-09/AC-AI-11 3D scene renders a canvas with labelled parts', await canvas.isVisible())
      await shot(pageA, '11-chat-drawing-3d')
      await pageA.reload()
      await pageA.getByText('Cube', { exact: true }).first().waitFor({ timeout: 20_000 })
      check('AC-CHAT-09 3D drawing survives a reload', true)

      // a drawing that fails gives a clear reason and never keeps a broken action
      await pageA.goto(`${base}/app/chat`)
      await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
      await ask(pageA, 'DRAW BAD: show me something')
      await waitText(pageA, "That drawing didn't come out. Ask me again and I'll have another go.", 25_000)
      const badBody = await pageA.locator('main').innerText()
      check('AC-CHAT-09 failed drawing explains itself and leaves no broken picture', badBody.includes("That drawing didn't come out.") && (await pageA.getByRole('button', { name: 'Keep as a note', exact: true }).count()) === 0)

      // mind map whiteboard created earlier opens and persists
      const boards = data(await api('GET', '/companion/items?kind=board')) ?? []
      const mind = boards.find((i) => i.title === 'Joins mind map')
      if (mind) {
        const doc = data(await api('GET', `/companion/items/${mind.id}/doc`))
        check('AC-AI-10 mind map whiteboard document is stored on the server', (doc?.updates?.length ?? 0) > 0 || Boolean(doc?.snapshot), `updates=${doc?.updates?.length ?? 0}`)
        await pageA.goto(`${base}/app/notes/${mind.id}`)
        await pageA.locator('canvas').first().waitFor({ timeout: 20_000 })
        const boardText = await pageA.locator('body').innerText()
        check('AC-CHAT-09/AC-AI-10 mind map whiteboard reopens', (await pageA.locator('canvas').first().isVisible()) && (boardText.includes('Joins mind map') || boardText.includes('Joins')), boardText.replace(/\s+/g, ' ').slice(0, 80))
        await shot(pageA, '17-mindmap-board')
      } else {
        check('AC-AI-10 mind map whiteboard exists', false, 'board not found')
      }
    })

    // -------- AC-CHAT-11 / AC-AI-20: provider failures, categories and retry --------
    await runSection('errors', async () => {
      // Non-retryable categories still offer Try again; the SSE payload says retryable:false.
      for (const [question, category, retryable] of [['FAIL-401: api check', 'auth', false], ['FAIL-402: api check', 'balance', false]]) {
        const res = await askViaApi({ message: question, scope: 'everything', context: { kind: 'everything' } })
        const error = res.events.find((e) => e.event === 'error')?.data
        check(`AC-AI-20 ${category} (retryable:false): SSE error carries the category and retryable flag`,
          res.status === 200 && error?.category === category && error?.retryable === retryable && res.events.some((e) => e.event === 'done') === false,
          `category=${error?.category} retryable=${error?.retryable}`)
      }

      const cases = [
        ['FAIL-401: hello', /did not accept your key/i, '401 wrong key (retryable:false)', 'Authentication'],
        ['FAIL-402: hello', /balance is empty/i, '402 balance (retryable:false)', 'Balance'],
        ['FAIL-429: hello', /busy right now/i, '429 rate limit', 'Rate limit'],
        ['FAIL-500: hello', /had a problem answering/i, '5xx server error', 'Provider error'],
        ['REFUSE-400: hello', /refused the question/i, '400 content refusal', 'Content refused'],
        ['SLOW-TIMEOUT: hello', /Could not reach/i, 'timeout / unreachable', 'Timeout'],
        ['EMPTY-ANSWER: hello', /empty answer/i, 'empty answer', 'Empty answer'],
      ]
      for (const [question, pattern, label, categoryLabel] of cases) {
        await pageA.goto(`${base}/app/chat`)
        await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
        await ask(pageA, question)
        const alert = pageA.getByRole('alert').first()
        await alert.waitFor({ timeout: 25_000 })
        const alertText = await alert.innerText()
        const categoryShown = await alert.getByText(categoryLabel, { exact: true }).first().isVisible()
        const retry = alert.getByRole('button', { name: 'Try again' })
        const questionStill = await pageA.locator('main').innerText()
        check(`AC-CHAT-11/AC-AI-20 ${label}: category label, clear error, Try again and kept question`, categoryShown && pattern.test(alertText) && (await retry.isVisible()) && questionStill.includes(question.split(':')[0]), alertText.replace(/\s+/g, ' ').slice(0, 120))
        const threadUrl = pageA.url()
        const tid = threadUrl.match(/chat\/([0-9a-f-]{36})$/)?.[1]
        if (tid) {
          const thread = data(await api('GET', `/companion/ask/threads/${tid}`))
          const answered = (thread?.messages ?? []).some((m) => m.role === 'assistant')
          check(`AC-CHAT-11/AC-AI-20 ${label}: no fake assistant answer is stored`, !answered)
        }
      }
      await shot(pageA, '12-chat-error')

      // retry recovers when the provider answers the second time
      await pageA.goto(`${base}/app/chat`)
      await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
      await ask(pageA, 'FLAKY-401: try me')
      const alert = pageA.getByRole('alert').first()
      await alert.waitFor({ timeout: 15_000 })
      await alert.getByRole('button', { name: 'Try again' }).click()
      await waitText(pageA, 'Recovered after retry.', 20_000)
      const retryRole = await pageA.getByRole('alert').count()
      check('AC-CHAT-11 Try again re-asks the same question and stores the answer', retryRole === 0, `alerts=${retryRole}`)

      // a failed turn in a thread that already has an answer keeps the earlier result
      await pageA.goto(`${base}/app/chat`)
      await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
      await ask(pageA, 'CONTEXT alpha: hello')
      await waitText(pageA, 'Alpha answer.')
      const errorThread = pageA.url().match(/chat\/([0-9a-f-]{36})$/)?.[1] ?? ''
      await ask(pageA, 'FAIL-401: second turn')
      await pageA.getByRole('alert').first().waitFor({ timeout: 15_000 })
      const keptBody = await pageA.locator('main').innerText()
      const keptThread = errorThread ? data(await api('GET', `/companion/ask/threads/${errorThread}`)) : null
      check('AC-CHAT-11 a failed turn keeps the earlier answer and the sent question', keptBody.includes('Alpha answer.') && (keptThread?.messages ?? []).some((m) => m.role === 'assistant' && m.text === 'Alpha answer.'), `messages=${keptThread?.messages?.length}`)
    })

    // -------- AC-CHAT-04 / AC-AI-20: provider refuses media → unsupported_capability error, same question retried --------
    await runSection('capability', async () => {
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
      const expectedImage = [{ type: 'image_url', image_url: { url: `data:image/png;base64,${png.toString('base64')}` } }]
      const form = new FormData()
      form.append('file', new File([png], 'diagram.png', { type: 'image/png' }))
      const uploaded = await fetch(`${base}/api/companion/items/upload`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form })
      const imageItem = (await uploaded.json())?.data
      const attachment = { kind: 'file', item_id: imageItem?.id, label: 'diagram.png' }
      const question = 'UNSUPPORTED-CAPABILITY: what does the picture show?'

      const first = await askViaApi({ message: question, scope: 'everything', context: { kind: 'everything' }, attachments: [attachment] })
      const errorEvent = first.events.find((e) => e.event === 'error')?.data
      const threadId = first.events.find((e) => e.event === 'start')?.data?.thread_id ?? ''
      const picked = errorEvent
        ? { category: errorEvent.category, capability: errorEvent.capability, capabilities: errorEvent.capabilities, retryable: errorEvent.retryable, provider: errorEvent.provider, model: errorEvent.model, switch: errorEvent.switch }
        : null
      const expectedError = { category: 'unsupported_capability', capability: 'image', capabilities: ['image'], retryable: true, provider: 'deepseek', model: 'deepseek-flash', switch: { route: '/app/settings?section=keys', label: 'Switch AI model' } }
      check('AC-AI-20 unsupported capability: SSE error carries category, capability, retryable, provider/model and the switch target',
        uploaded.status === 201 && first.status === 200 && first.events.some((e) => e.event === 'done') === false && JSON.stringify(picked) === JSON.stringify(expectedError) && /can't read images/.test(String(errorEvent?.message ?? '')),
        JSON.stringify(picked ?? null).slice(0, 170))
      const refusedContent = lastUserContent()
      check('AC-CHAT-04 unsupported capability: the refused request still carried the image as image_url base64 and MEDIA ATTACHED prompt',
        textOf(refusedContent).includes('MEDIA ATTACHED TO THIS MESSAGE') && textOf(refusedContent).includes('diagram.png (image)') && !textOf(refusedContent).includes('COULD NOT BE READ') && JSON.stringify(lastUserMedia()) === JSON.stringify(expectedImage),
        `${lastUserMedia()[0]?.type ?? 'missing'} thread=${threadId.slice(0, 8)}`)
      const afterError = threadId ? data(await api('GET', `/companion/ask/threads/${threadId}`)) : null
      check('AC-AI-20 unsupported capability: the question stays stored and no fake assistant answer is written',
        (afterError?.messages ?? []).length === 1 && afterError.messages[0].role === 'user' && afterError.messages[0].text === question,
        `messages=${afterError?.messages?.length ?? 0}`)

      // retry the same question in the same thread: the provider now accepts it, answers, and the question is not duplicated
      const retried = await askViaApi({ message: question, thread_id: threadId, scope: 'everything', context: { kind: 'everything' }, attachments: [attachment] })
      const retryDone = retried.events.find((e) => e.event === 'done')?.data?.message
      const afterRetry = threadId ? data(await api('GET', `/companion/ask/threads/${threadId}`)) : null
      const retryRoles = (afterRetry?.messages ?? []).map((m) => m.role).join(',')
      check('AC-AI-20 unsupported capability: retrying the same question with its image answers in the same thread as one user turn + answer',
        retried.status === 200 && retryDone?.text === 'Now I can see the diagram.' && JSON.stringify(lastUserMedia()) === JSON.stringify(expectedImage) && retryRoles === 'user,assistant' && afterRetry.messages[0].text === question,
        `roles=${retryRoles}`)

      // the same path through the UI: category label, switch link, Try again, no unread wording, then retry with the same image
      await pageA.goto(`${base}/app/chat`)
      await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
      await pageA.locator('input[type="file"]').first().setInputFiles({ name: 'diagram.png', mimeType: 'image/png', buffer: png })
      await pageA.getByText('diagram.png').first().waitFor({ timeout: 15_000 })
      const uiQuestion = 'UNSUPPORTED-CAPABILITY UI: what does the picture show?'
      await ask(pageA, uiQuestion)
      const alert = pageA.getByRole('alert').first()
      await alert.waitFor({ timeout: 25_000 })
      const alertText = await alert.innerText()
      const categoryLabel = await alert.getByText('Unsupported capability', { exact: true }).first().isVisible()
      const switchLink = alert.getByRole('link', { name: 'Switch AI model' })
      const retryButton = alert.getByRole('button', { name: 'Try again' })
      const keptBody = await pageA.locator('main').innerText()
      check('AC-AI-20 unsupported capability (UI): shows the Unsupported capability label and the model message, keeps the question',
        categoryLabel && /can't read images/i.test(alertText) && keptBody.includes('UNSUPPORTED-CAPABILITY UI'),
        alertText.replace(/\s+/g, ' ').slice(0, 120))
      check('AC-AI-20 unsupported capability (UI): Switch AI model links to the AI key settings and Try again stays available',
        (await switchLink.isVisible()) && (await switchLink.getAttribute('href')) === '/app/settings?section=keys' && (await retryButton.isVisible()),
        `href=${await switchLink.getAttribute('href')} retry=${await retryButton.isVisible()}`)
      check('AC-CHAT-04 unsupported capability (UI): the chat shows no COULD NOT BE READ wording', !keptBody.includes('COULD NOT BE READ') && !alertText.includes('COULD NOT BE READ'), alertText.replace(/\s+/g, ' ').slice(0, 80))
      await shot(pageA, '12b-chat-unsupported-capability')
      await retryButton.click()
      await waitText(pageA, 'Now I can see the diagram.', 20_000)
      const uiThreadId = pageA.url().match(/chat\/([0-9a-f-]{36})$/)?.[1] ?? ''
      const uiThread = uiThreadId ? data(await api('GET', `/companion/ask/threads/${uiThreadId}`)) : null
      const uiRoles = (uiThread?.messages ?? []).map((m) => m.role).join(',')
      const uiAlerts = await pageA.getByRole('alert').count()
      check('AC-AI-20 unsupported capability (UI): Try again re-asks the same question with its image and stores one user turn + answer',
        uiAlerts === 0 && uiRoles === 'user,assistant' && uiThread.messages[0].text === uiQuestion && JSON.stringify(lastUserMedia()) === JSON.stringify(expectedImage),
        `alerts=${uiAlerts} roles=${uiRoles} media=${lastUserMedia()[0]?.type ?? 'missing'}`)
      await shot(pageA, '12c-chat-capability-recovered')

      // following the switch link opens Settings on the AI key section; the failed question stays stored
      await pageA.goto(`${base}/app/chat`)
      await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
      await pageA.locator('input[type="file"]').first().setInputFiles({ name: 'diagram.png', mimeType: 'image/png', buffer: png })
      await pageA.getByText('diagram.png').first().waitFor({ timeout: 15_000 })
      const switchQuestion = 'UNSUPPORTED-CAPABILITY SWITCH: what does the picture show?'
      await ask(pageA, switchQuestion)
      const switchAlert = pageA.getByRole('alert').first()
      await switchAlert.waitFor({ timeout: 25_000 })
      // The address takes the thread's id when the answer starts: wait for it rather than assume it is already there.
      await pageA.waitForURL(/\/app\/chat\/[0-9a-f-]{36}$/, { timeout: 15_000 })
      const switchThreadId = pageA.url().match(/chat\/([0-9a-f-]{36})$/)?.[1] ?? ''
      await switchAlert.getByRole('link', { name: 'Switch AI model' }).click()
      await pageA.waitForURL((url) => url.pathname === '/app/settings' && url.searchParams.get('section') === 'keys', { timeout: 15_000 })
      const aiKeyTab = pageA.getByRole('button', { name: 'API keys', exact: true })
      check('AC-AI-20 unsupported capability (UI): clicking Switch AI model opens Settings at the AI key section',
        (await aiKeyTab.getAttribute('aria-current')) === 'page',
        pageA.url().replace(base, ''))
      const switchThread = switchThreadId
        ? await until(async () => {
            const thread = data(await api('GET', `/companion/ask/threads/${switchThreadId}`))
            return (thread?.messages ?? []).length ? thread : null
          }, 10_000, 100).catch(() => null)
        : null
      check('AC-AI-20 unsupported capability (UI): the failed question stays stored after following the switch link',
        (switchThread?.messages ?? []).length === 1 && switchThread.messages[0].text === switchQuestion,
        `messages=${switchThread?.messages?.length ?? 0}`)
    })

    // -------- AC-AI-18: generated results reopen, edit, regenerate, join the flow --------
    await runSection('reuse', async () => {
      // flashcards are due in practice
      const due = data(await api('GET', '/companion/cards')) ?? []
      const card = due.find((c) => c.front === 'What does an inner join keep?')
      await pageA.goto(`${base}/app/practice?subject=${seeded.db}`)
      const practiceShown = await until(async () => {
        const text = await pageA.locator('body').innerText().catch(() => '')
        return text.includes('What does an inner join keep?') || text.includes('What does a left join keep?') || text.includes('What is a primary key?') ? text : null
      }, 15_000, 400).catch(() => '')
      check('AC-AI-18 generated flashcards join practice', Boolean(card) && practiceShown.length > 0, practiceShown ? 'card shown in practice queue' : `cards subject=${card?.subject_id} seeded=${seeded.db}`)
      // saved note opens and is editable
      const notes = data(await api('GET', '/companion/items?kind=page')) ?? []
      const cheat = notes.find((i) => i.title === 'Joins cheat sheet')
      if (cheat) {
        await pageA.goto(`${base}/app/notes/${cheat.id}`)
        await pageA.locator('.ProseMirror').first().waitFor({ timeout: 20_000 })
        const editorText = await pageA.locator('.ProseMirror').first().innerText()
        check('AC-AI-18 generated note reopens with its content and editor', editorText.includes('An inner join keeps only the matching rows.'))
        const docCount = async () => {
          const doc = data(await api('GET', `/companion/items/${cheat.id}/doc`))
          return (doc?.updates?.length ?? 0) + (doc?.snapshot ? 1 : 0)
        }
        const beforeEdit = await docCount()
        await pageA.locator('.ProseMirror').first().click()
        await pageA.keyboard.press('Control+End')
        await pageA.keyboard.type(' Edited in the note.')
        const savedAfterEdit = await until(async () => (await docCount()) > beforeEdit, 15_000, 300).catch(() => false)
        check('AC-AI-18 generated note can be edited and the edit is saved to the server', Boolean(savedAfterEdit), `doc units ${beforeEdit} -> ${await docCount()}`)
        await shot(pageA, '13-note-reopened')
        await pageA.goto(`${base}/app/notes/${cheat.id}`)
        await pageA.locator('.ProseMirror').first().waitFor({ timeout: 20_000 })
        await waitText(pageA, 'Edited in the note.', 15_000)
        check('AC-AI-18 the note edit survives reopening', true)
      } else {
        check('AC-AI-18 generated note exists for reopen', false, 'cheat sheet not found')
      }
      // Today reflects the AI-made plan tasks
      await pageA.goto(`${base}/app`)
      await pageA.locator('main').waitFor({ timeout: 20_000 })
      const todayText = await until(async () => {
        const text = await pageA.locator('main').innerText().catch(() => '')
        return text.includes('Review joins') || text.includes('Practice SQL joins') ? text : null
      }, 12_000, 400).catch(async () => pageA.locator('main').innerText())
      check('AC-AI-18 AI-added plan tasks show on Today', todayText.includes('Review joins') || todayText.includes('Practice SQL joins'), todayText.replace(/\s+/g, ' ').slice(-140))
    })

    // -------- AC-CHAT-10: reopen on another device, delete semantics --------
    await runSection('devices', async () => {
      // Use the multi-turn thread id: create one with an attachment and citation.
      await pageA.goto(`${base}/app/chat`)
      await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
      await ask(pageA, 'CONTEXT alpha: explain joins')
      await waitText(pageA, 'Alpha answer.')
      const threadId = pageA.url().match(/chat\/([0-9a-f-]{36})$/)?.[1] ?? ''
      await pageA.waitForTimeout(200)

      contextB = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
      pageB = await contextB.newPage()
      track(pageB)
      watchPage(pageB, 'B')
      await pageB.goto(`${base}/app/chat/${threadId}`)
      await pageB.waitForURL((url) => url.pathname === '/login', { timeout: 15_000 })
      await login(pageB)
      await pageB.waitForURL((url) => url.pathname === `/app/chat/${threadId}`, { timeout: 15_000 })
      await waitText(pageB, 'Alpha answer.', 20_000)
      check('AC-CHAT-10 a second device opens the same thread with its messages', true)
      const phoneWidth = await pageB.evaluate(() => ({ overflow: document.documentElement.scrollWidth > window.innerWidth, w: window.innerWidth }))
      check('AC-CHAT-10 chat thread has no horizontal overflow on a 390px phone', phoneWidth.overflow === false, JSON.stringify(phoneWidth))
      await shot(pageB, '14-chat-phone')

      // continue the conversation from the phone
      await ask(pageB, 'CONTEXT beta: left joins?')
      await waitText(pageB, 'Beta answer, building on alpha.', 20_000)
      check('AC-CHAT-10 the thread continues from the second device', true)

      // delete from the desktop: Undo toast (official behaviour), then gone after the window
      await pageA.goto(`${base}/app/chat/${threadId}`)
      await waitText(pageA, 'Beta answer, building on alpha.', 20_000)
      await pageA.getByRole('button', { name: 'Chat options' }).click()
      await pageA.getByRole('menuitem', { name: 'Delete chat' }).click()
      await pageA.getByText(/Deleted “/).first().waitFor({ timeout: 10_000 })
      const undo = pageA.getByRole('button', { name: 'Undo' }).first()
      check('AC-CHAT-10 deleting a chat offers the official Undo toast', await undo.isVisible())
      await shot(pageA, '15-chat-delete-undo')
      await pageA.waitForTimeout(5600)
      const gone = await api('GET', `/companion/ask/threads/${threadId}`)
      check('AC-CHAT-10 after the Undo window the thread is deleted and not recoverable from the UI', gone.status === 404 && new URL(pageA.url()).pathname === '/app/chat', `status=${gone.status}`)
    })

    // -------- AC-CHAT-12 / AC-CHAT-01: sort history, restart, grouped history --------
    await runSection('history', async () => {
      // Create three threads with deterministic titles, then backdate two in SQLite during the restart.
      for (const title of ['Beta topic', 'Alpha topic', 'Gamma topic']) {
        await pageA.goto(`${base}/app/chat`)
        await pageA.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 15_000 })
        await ask(pageA, `${title} question`)
        await waitText(pageA, `Answer to: ${title} question`, 20_000)
        const t = await until(async () => (data(await api('GET', '/companion/ask/threads')) ?? []).find((x) => x.title === `${title} question`), 10_000, 200).catch(() => null)
        if (t) await api('PATCH', `/companion/ask/threads/${t.id}`, { body: { title } })
      }
      const threadsNow = data(await api('GET', '/companion/ask/threads')) ?? []
      check('AC-CHAT-12 threads can be created and renamed', ['Beta topic', 'Alpha topic', 'Gamma topic'].every((t) => threadsNow.some((x) => x.title === t)), threadsNow.map((x) => x.title).join(','))

      // Stop the host, backdate two threads in SQLite, restart: proves history grouping + restart persistence.
      // Take every page off the old port first: a page left open polls its own origin, which reads as an external
      // request as soon as `base` moves to the restarted host's port.
      await contextB?.close().catch(() => undefined)
      contextB = null
      pageB = null
      await pageA.goto('about:blank')
      await stopHost()
      const { DatabaseSync } = await import('node:sqlite')
      const db = new DatabaseSync(join(dir, 'data', 'companion.db'))
      const rows = db.prepare('SELECT id, body FROM threads WHERE deleted = 0').all()
      const setAge = (title, days) => {
        const row = rows.find((r) => { try { return JSON.parse(r.body).title === title } catch { return false } })
        if (!row) return false
        const body = JSON.parse(row.body)
        const at = new Date(Date.now() - days * 86_400_000).toISOString()
        body.updated_at = at
        db.prepare('UPDATE threads SET body = ?, updated_ms = ? WHERE id = ?').run(JSON.stringify(body), Date.parse(at), row.id)
        return true
      }
      const agedWeek = setAge('Beta topic', 3)
      const agedOld = setAge('Alpha topic', 20)
      db.close()
      host = await startHost()
      base = host.base
      check('AC-CHAT-01 restart host for history groups and persistence', agedWeek && agedOld)

      // Re-login in context A against the new port and inspect the chats sidebar.
      await pageA.goto(`${base}/app/chat`)
      await pageA.waitForURL((url) => url.pathname === '/login', { timeout: 3_000 }).catch(() => undefined)
      if (new URL(pageA.url()).pathname === '/login') await login(pageA)
      await pageA.waitForURL((url) => url.pathname === '/app/chat', { timeout: 15_000 })
      token = await tokenFromContext(contextA)
      const side = pageA.locator('nav section[aria-label="Today"]').first()
      await side.waitFor({ timeout: 20_000 })
      const sections = await pageA.locator('nav section[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
      check('AC-CHAT-01 sidebar groups history into Today / This week / Earlier after restart', ['Today', 'This week', 'Earlier'].every((g) => sections.includes(g)), sections.filter((s) => ['Today', 'This week', 'Earlier'].includes(s)).join(','))
      const todayText = await pageA.locator('nav section[aria-label="Today"]').first().innerText()
      const weekText = await pageA.locator('nav section[aria-label="This week"]').first().innerText()
      const earlierText = await pageA.locator('nav section[aria-label="Earlier"]').first().innerText()
      check('AC-CHAT-01 backdated threads land in the right groups', todayText.includes('Gamma topic') && weekText.includes('Beta topic') && earlierText.includes('Alpha topic'), `today=${todayText.includes('Gamma topic')} week=${weekText.includes('Beta topic')} earlier=${earlierText.includes('Alpha topic')}`)

      const sidebarOrder = async () => (await pageA.locator('nav a[title]').evaluateAll((els) => els.map((e) => e.getAttribute('title')))).filter((t) => ['Alpha topic', 'Beta topic', 'Gamma topic'].includes(t))
      // sort: A to Z, persisted across reload
      await pageA.getByRole('button', { name: 'Sort chats', exact: true }).click()
      await pageA.getByRole('menuitem', { name: /Name, A to Z/ }).click()
      await pageA.waitForTimeout(300)
      const az = await sidebarOrder()
      check('AC-CHAT-12 name sort orders chats A to Z', JSON.stringify(az.slice(0, 3)) === JSON.stringify(['Alpha topic', 'Beta topic', 'Gamma topic']), az.join(' > '))
      await pageA.reload()
      await pageA.locator('nav section[aria-label]').first().waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(500)
      const az2 = await sidebarOrder()
      check('AC-CHAT-12 sort choice survives a reload', JSON.stringify(az2.slice(0, 3)) === JSON.stringify(['Alpha topic', 'Beta topic', 'Gamma topic']), az2.join(' > '))
      // oldest first flips the sections
      await pageA.getByRole('button', { name: 'Sort chats', exact: true }).click()
      await pageA.getByRole('menuitem', { name: /Oldest first/ }).click()
      await pageA.waitForTimeout(400)
      const oldestSections = await pageA.locator('nav section[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
      const oldestOrder = await sidebarOrder()
      check('AC-CHAT-12 oldest sort puts the oldest thread first', oldestSections.includes('Earlier') && oldestSections.indexOf('Earlier') < oldestSections.indexOf('Today') && oldestOrder[0] === 'Alpha topic', `${oldestSections.filter(Boolean).join('>')} · ${oldestOrder.join('>')}`)
      // newest first restores
      await pageA.getByRole('button', { name: 'Sort chats', exact: true }).click()
      await pageA.getByRole('menuitem', { name: /Newest first/ }).click()
      await pageA.waitForTimeout(300)
      const newestSections = await pageA.locator('nav section[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
      check('AC-CHAT-12 newest sort restores Today first', newestSections.indexOf('Today') < newestSections.indexOf('Earlier'), newestSections.filter(Boolean).join('>'))

      // restart persistence: the earlier "Joins chat renamed" thread and its messages survived
      const allThreads = data(await api('GET', '/companion/ask/threads')) ?? []
      const kept = allThreads.find((t) => t.title === 'Joins chat renamed')
      check('AC-CHAT-01 history and renames survive a host restart', Boolean(kept), `threads=${allThreads.length}`)
      if (kept) {
        await pageA.goto(`${base}/app/chat/${kept.id}`)
        await waitText(pageA, 'Beta answer, building on alpha.', 20_000)
        await ask(pageA, 'CONTEXT after restart: continue')
        await waitText(pageA, 'Answer to: CONTEXT after restart', 20_000)
        const afterRestart = data(await api('GET', `/companion/ask/threads/${kept.id}`))
        check('AC-CHAT-01 a thread continues after relogin/restart', (afterRestart?.messages?.length ?? 0) >= 6 && lastPrompt().includes('Beta answer, building on alpha.'), `messages=${afterRestart?.messages?.length}`)
      }
      // edit the thread title in the sidebar via inline rename
      await pageA.goto(`${base}/app/chat`)
      const row = pageA.locator('nav a[title="Joins chat renamed"]').first()
      await row.waitFor({ timeout: 15_000 })
      await row.hover()
      await pageA.getByRole('button', { name: /More for “Joins chat renamed”/ }).click()
      await pageA.getByRole('menuitem', { name: 'Rename' }).click()
      const field = pageA.locator('nav input[aria-label="Chat name"]').first()
      await field.fill('Renamed from sidebar')
      await field.press('Enter')
      await pageA.locator('nav a[title="Renamed from sidebar"]').first().waitFor({ timeout: 10_000 })
      check('AC-CHAT-01 rename in place from the sidebar list works', true)
    })

    // -------- cross-cutting: phone viewport chat flow, 0 external requests, no page errors --------
    await runSection('cross-cutting', async () => {
      // A fresh phone context on the restarted host (the one from `devices` was closed before the restart).
      contextB = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
      pageB = await contextB.newPage()
      track(pageB)
      watchPage(pageB, 'B')
      await pageB.goto(`${base}/app/chat`)
      await pageB.waitForURL((url) => url.pathname === '/login', { timeout: 15_000 })
      await login(pageB)
      await pageB.waitForURL((url) => url.pathname === '/app/chat', { timeout: 15_000 })
      await pageB.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 20_000 })
      await ask(pageB, 'Phone question about joins')
      await waitText(pageB, 'Answer to: Phone question', 20_000)
      const layout = await pageB.evaluate(() => ({ overflow: document.documentElement.scrollWidth > window.innerWidth, w: window.innerWidth }))
      check('AC-CHAT-01 chat works in the phone viewport with no horizontal overflow', layout.overflow === false, JSON.stringify(layout))
      await shot(pageB, '16-chat-phone-answer')

      // tablet viewport (768×1024): same account, same chat flow
      contextC = await browser.newContext({ viewport: { width: 768, height: 1024 }, locale: 'en-US' })
      pageC = await contextC.newPage()
      track(pageC)
      watchPage(pageC, 'C')
      await pageC.goto(`${base}/app/chat`)
      await pageC.waitForURL((url) => url.pathname === '/login', { timeout: 15_000 })
      await login(pageC)
      await pageC.waitForURL((url) => url.pathname === '/app/chat', { timeout: 15_000 })
      await pageC.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 20_000 })
      await ask(pageC, 'Tablet question about joins')
      await waitText(pageC, 'Answer to: Tablet question', 20_000)
      const tabletLayout = await pageC.evaluate(() => ({ overflow: document.documentElement.scrollWidth > window.innerWidth, w: window.innerWidth }))
      check('AC-CHAT-01 chat works in the tablet viewport with no horizontal overflow', tabletLayout.overflow === false, JSON.stringify(tabletLayout))

      // host-side hosts log: only allowed provider hosts, never bilimind.com
      const hosts = existsSync(hostsLog) ? [...new Set(readFileSync(hostsLog, 'utf8').split('\n').filter(Boolean))] : []
      check('host made zero requests to bilimind.com or any unexpected host', !hosts.some((h) => /bilimind\.com$/i.test(h)) && hosts.every((h) => h === 'api.deepseek.com' || h === 'openrouter.ai' || h === '127.0.0.1'), hosts.join(','))
      check('browser made zero requests to any host other than the instance', external.length === 0, external.slice(0, 5).join(' '))
      check('no page errors across the chat flows', errorsOnPage.length === 0, errorsOnPage.slice(0, 3).join(' | '))
      if (consoleErrors.length) console.log(`INFO console errors seen: ${[...new Set(consoleErrors)].slice(0, 5).join(' | ')}`)
    })
  }
} catch (error) {
  failed++
  console.log(`FAIL e2e-m2-chat run threw: ${error instanceof Error ? error.stack : String(error)}`)
} finally {
  if (browser) await Promise.race([browser.close().catch(() => undefined), new Promise((r) => setTimeout(r, 5000))])
  await Promise.race([stopHost(), new Promise((r) => setTimeout(r, 6000))])
  await Promise.race([closeProvider(), new Promise((r) => setTimeout(r, 3000))])
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* temp dir */ }
}

if (skipped) {
  if (strict) {
    console.log('e2e-m2-chat: FAIL browser run was skipped in strict mode (CI / BILIMIND_E2E_STRICT=1)')
    process.exit(1)
  }
  console.log('e2e-m2-chat: skipped (no browser run; set BILIMIND_E2E_STRICT=1 to make a skip fail)')
  process.exit(0)
}
console.log(`e2e-m2-chat: ${failed === 0 ? 'all checks passed' : `${failed} check(s) failed`}`)
process.exit(failed === 0 ? 0 : 1)
