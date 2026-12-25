// Browser end-to-end check of M5 acceptance B (DEV-121, round 3 / final): the hosted-only surfaces (8 block types,
// voice/speech/illustration/vision unconfigured states with reasons + Try again + settings links), the capability
// settings page, class/share/join pages, Plan & billing, the data lifecycle (refresh, browser reopen, logout/login,
// host restart) and cross-device consistency (desktop 1440x900, tablet 768x1024, phone 390x844) on the built host.
//
// Runs the real apps/web/dist/main.cjs with the built SPA and a real Chromium-based browser against the sample
// content seeded by the host, then a local OpenAI-compatible fake provider (chat, TTS, STT, images — 127.0.0.1,
// no external traffic, no spend) for the configured capability paths. No XFAIL guards remain after DEV-125.
//
// Prerequisites (same as the CI web smoke job):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-m5b.mjs
// Env: M5B_EVIDENCE_DIR (default docs/qa/m5-b-evidence) for screenshots; M5B_SCREENSHOTS=0 to skip them.
// Under CI (CI=true) or BILIMIND_E2E_STRICT=1, a skipped browser run fails instead of passing.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const repoDir = resolve(webDir, '..', '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')
const evidenceDir = process.env.M5B_EVIDENCE_DIR || join(repoDir, 'docs', 'qa', 'm5-b-evidence')
const screenshots = process.env.M5B_SCREENSHOTS !== '0'
const PASSWORD = 'm5b-browser-pass-2026!'
const dir = mkdtempSync(join(tmpdir(), 'bm-web-m5b-'))
const dataDir = join(dir, 'data')
const strict = process.env.BILIMIND_E2E_STRICT === '1' || process.env.CI === 'true'

// A 1x1 PNG, so the annotated-media image loads from a data URI with no network request.
const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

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

async function launchBrowser() {
  const attempts = [{ channel: 'chrome' }, { channel: 'msedge' }, {}]
  const errors = []
  for (const options of attempts) {
    try {
      // A fake microphone lets the real MediaRecorder -> /api/speech/transcribe path run in headless Chrome.
      return await chromium.launch({ headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], ...options })
    } catch (error) { errors.push(`${options.channel ?? 'chromium'}: ${error instanceof Error ? error.message.split('\n')[0] : error}`) }
  }
  console.log(`SKIP no browser could be launched (${errors.join(' | ')})`)
  return null
}

/**
 * A local OpenAI-compatible provider for the configured-capability checks: chat (role-play / coach / vision),
 * /audio/speech, /audio/transcriptions and /images/generations. Nothing leaves 127.0.0.1 and nothing is paid for.
 */
async function startFakeProvider() {
  const calls = []
  // A real, decodable 384 ms MPEG silence clip (the same frame format as the narration service), so the browser
  // media element plays it without a decode error.
  const mp3 = Buffer.from('//NkxAAAAANIAAAAAExBTUVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NkxHwAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV', 'base64')
  const server = createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const raw = Buffer.concat(chunks)
      const path = (req.url ?? '/').split('?')[0]
      const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
      let body = null
      if (raw.length && String(req.headers['content-type'] ?? '').includes('json')) { try { body = JSON.parse(raw.toString('utf8')) } catch { body = null } }
      calls.push({ path, body })
      if (path.endsWith('/audio/speech')) {
        res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': String(mp3.length) })
        res.end(mp3)
        return
      }
      if (path.endsWith('/audio/transcriptions')) {
        send(200, { text: `heard ${raw.length} bytes of lecture audio` })
        return
      }
      if (path.endsWith('/images/generations')) {
        send(200, { data: [{ b64_json: PNG_1X1 }] })
        return
      }
      if (path.endsWith('/chat/completions')) {
        const system = String(body?.messages?.[0]?.content ?? '')
        let content = 'Ok.'
        if (system.includes('You are a role-play partner')) content = JSON.stringify({ reply: 'Ciao! What would you like?', correction: null, goal_met: false })
        else if (system.includes('You read one thing a university student received')) content = JSON.stringify({ facts: [] })
        else if (system.includes('You are a pronunciation coach')) content = JSON.stringify({ tip: 'Stress the first syllable.' })
        else if (system.includes('You are BiliMind')) content = 'A short answer.'
        if (body?.stream) {
          res.writeHead(200, { 'content-type': 'text/event-stream' })
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`)
          res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 8, completion_tokens: 8 } })}\n\n`)
          res.end('data: [DONE]\n\n')
          return
        }
        send(200, { choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 8, completion_tokens: 8 } })
        return
      }
      send(404, { error: { message: 'not found' } })
    })
  })
  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    calls,
    close: () => new Promise((resolveClose) => server.close(() => resolveClose())),
  }
}

let base = ''
let host = null
async function startHost() {
  const child = spawn(process.execPath, [mainCjs], {
    env: {
      ...process.env,
      BILIMIND_DATA_DIR: dataDir,
      BILIMIND_SPA_DIR: spaDir,
      BILIMIND_HOST: '127.0.0.1',
      BILIMIND_PORT: '0',
      BILIMIND_PASSWORD: PASSWORD,
      BILIMIND_USER_NAME: 'Operator',
      BILIMIND_ACCESS_LOG: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stderr = ''
  child.stderr.on('data', (chunk) => { stderr += chunk })
  const url = await new Promise((resolveUrl, reject) => {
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
  return { child, base: url }
}

async function stopHost() {
  if (!host) return
  const child = host.child
  host = null
  await new Promise((resolveExit) => {
    const timer = setTimeout(() => { try { child.kill() } catch { /* gone */ } resolveExit() }, 4000)
    child.once('exit', () => { clearTimeout(timer); resolveExit() })
    child.kill()
  })
}

const uuid = () => crypto.randomUUID()
const wire = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, '+00:00')
const today = (() => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})()

let token = ''
async function api(method, path, body, auth = token) {
  const headers = {}
  if (auth) headers.authorization = `Bearer ${auth}`
  let payload
  if (body instanceof FormData) payload = body
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body) }
  const res = await fetch(`${base}/api${path}`, { method, headers, body: payload })
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
  return { status: res.status, json, text }
}

const HOSTED_BLOCKS = [
  { type: 'audio', payload: { script_markdown: 'Listen to this passage about essere.', duration_estimate_s: 20, language: 'en' } },
  { type: 'speaking', payload: { intro_markdown: 'Say each phrase aloud.', language: 'en', items: [{ text: 'Good morning' }, { text: 'Thank you' }] } },
  { type: 'dialogue', payload: { scenario_markdown: 'Order a coffee at a bar.', language: 'en', ai_role: 'barista', learner_role: 'customer', goal: 'Order a coffee', opening_line: 'What can I get you?' } },
  { type: 'illustration', payload: { subject: 'a verb splitting in two', alt_text: 'A verb splits into essere and avere.', intent: 'depiction' } },
  { type: 'annotated_media', payload: { media: { resource_id: 1, title: 'Helper verbs', url: `data:image/png;base64,${PNG_1X1}`, kind: 'image', provider: 'local', provider_id: null, embeddable: false, domain: null, duration_s: null, duration_label: null, language: 'en', license: 'CC BY-SA 4.0', attribution: 'Local fixture', thumbnail: null }, alt_text: 'A labelled diagram of helper verbs.', hotspots: [{ x_pct: 20, y_pct: 30, label: 'Essere', detail: 'Motion verbs take essere.' }] } },
  { type: 'video', payload: { items: [{ resource_id: 2, title: 'Passato prossimo video', url: 'https://example.org/watch?v=1', kind: 'video', provider: 'youtube', provider_id: null, embeddable: false, domain: 'example.org', duration_s: 180, duration_label: '3:00', language: 'en', license: null, attribution: null, thumbnail: null }] } },
  { type: 'resource', payload: { items: [{ resource_id: 3, title: 'Italian grammar reference', url: 'https://example.org/grammar', kind: 'article', provider: 'web', provider_id: null, embeddable: false, domain: 'example.org', duration_s: null, duration_label: null, language: 'en', license: null, attribution: null, thumbnail: null }], note: 'Read this after the lesson.' } },
  { type: 'exam', payload: { intro: 'Midterm check of helper verbs.', time_limit_minutes: 10, assessment_ids: [] } },
]

let browser
let provider = null
let noteId = ''
let taskId = ''
let courseId = 0
let subjectId = ''
let lessonNodeId = 0
let blockIds = {}

try {
  if (!skipped) {
    host = await startHost()
    base = host.base
    browser = await launchBrowser()
    if (!browser) skipped = true
  }
  if (skipped) {
    if (strict) { console.log('FAIL strict mode: browser e2e was skipped'); failed++ }
  } else {
    const ownOrigins = new Set([new URL(base).origin])
    const external = []
    const pageErrors = []
    const gateCalls = []
    const track = (page) => {
      page.on('request', (request) => {
        const raw = request.url()
        if (raw.startsWith('data:') || raw.startsWith('blob:')) return
        let url
        try { url = new URL(raw) } catch { return }
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return
        if (!ownOrigins.has(url.origin)) external.push(raw)
        if (/\/api\/(audio\/tts|speech\/transcribe|blocks\/\d+\/illustration)/.test(url.pathname)) gateCalls.push(url.pathname)
      })
      page.on('pageerror', (error) => pageErrors.push(String(error?.message ?? error)))
    }
    const shotIf = shot
    const waitToday = (page) => page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ }).waitFor({ timeout: 25_000 })
    const bodyText = (page) => page.locator('body').innerText()
    const login = async (page) => {
      await page.goto(`${base}/login`)
      await page.getByRole('textbox', { name: /password/i }).fill(PASSWORD)
      await page.getByRole('button', { name: /^sign in$/i }).click()
      await page.waitForURL((url) => url.pathname === '/app', { timeout: 25_000 })
      await waitToday(page)
    }
    const ensureSignedIn = async (page) => {
      await page.goto(`${base}/app`)
      await page.waitForURL((url) => url.pathname === '/app' || url.pathname === '/login', { timeout: 25_000 })
      if (new URL(page.url()).pathname === '/login') {
        await page.getByRole('textbox', { name: /password/i }).fill(PASSWORD)
        await page.getByRole('button', { name: /^sign in$/i }).click()
        await page.waitForURL((url) => url.pathname === '/app', { timeout: 25_000 })
      }
      await waitToday(page)
    }
    const noteTitle = async (page) => {
      const box = page.getByRole('textbox', { name: 'Page title' })
      await box.waitFor({ timeout: 25_000 })
      return box.inputValue()
    }
    const section = async (name, fn) => {
      try { await fn() } catch (error) {
        failed++
        console.log(`FAIL [${name}] threw: ${error instanceof Error ? (error.stack || error.message).split('\n').slice(0, 3).join(' | ') : String(error)}`)
      }
    }

    // ---- Seed (through the real API): starter course + a note + a task + one lesson carrying all 8 hosted blocks ----
    const signIn = await api('POST', '/auth/login', { password: PASSWORD })
    token = signIn.json.token
    const boot = (await api('GET', '/companion/bootstrap')).json.data
    const courseSummary = boot.subjects.find((s) => s.title === 'Learning how to learn')
    if (!courseSummary) throw new Error('the host did not seed the sample course')
    subjectId = courseSummary.id
    const course = (await api('GET', '/courses')).json.data[0]
    courseId = course.id
    const nodes = (await api('GET', `/courses/${courseId}`)).json.data.nodes
    const readyNode = nodes.find((n) => n.status === 'ready')
    if (!readyNode) throw new Error('the starter course has no ready lesson')
    lessonNodeId = readyNode.id
    const fullNode = (await api('GET', `/nodes/${lessonNodeId}`)).json.data
    const mcqId = fullNode.assessments?.[0]?.id ?? null
    const hosted = HOSTED_BLOCKS.map((b) => (b.type === 'exam' ? { ...b, payload: { ...b.payload, assessment_ids: mcqId ? [mcqId] : [] } } : b))
    const existing = fullNode.blocks.map((b) => ({ id: b.id, type: b.type, payload: b.payload, source_material_ids: b.source_material_ids ?? null }))
    const patched = await api('PATCH', `/nodes/${lessonNodeId}`, { blocks: [...existing, ...hosted] })
    if (patched.status !== 200) throw new Error(`could not seed the hosted blocks: ${patched.status} ${patched.text.slice(0, 200)}`)
    for (const block of patched.json.data.blocks) blockIds[block.type] = block.id
    noteId = uuid()
    taskId = uuid()
    const seededNote = await api('POST', '/companion/items', { id: noteId, kind: 'page', title: 'M5B Lifecycle Note', subject_id: subjectId, source: 'made' })
    if (seededNote.status !== 201) throw new Error(`could not seed the note: ${seededNote.status} ${seededNote.text.slice(0, 200)}`)
    const seededTask = await api('POST', '/companion/plan-tasks', { id: taskId, date: today, kind: 'own', title: 'M5B Lifecycle Task', minutes: 15, subject_id: subjectId, position: 100 })
    if (seededTask.status !== 201) throw new Error(`could not seed the task: ${seededTask.status} ${seededTask.text.slice(0, 200)}`)

    const waitForText = (page, text, timeout = 20_000) => page.waitForFunction((needle) => document.body.innerText.includes(needle), text, { timeout }).catch(() => undefined)
    const seesData = async (page, label) => {
      await ensureSignedIn(page)
      await waitForText(page, 'M5B Lifecycle Task')
      const todayText = await bodyText(page)
      const hasTask = todayText.includes('M5B Lifecycle Task')
      const hasCourse = todayText.includes('Learning how to learn')
      await page.goto(`${base}/app/notes/${noteId}`)
      const title = await noteTitle(page)
      check(`${label}: Today shows the seeded task and course, and the note page shows its title`, hasTask && hasCourse && title === 'M5B Lifecycle Note', `task=${hasTask} course=${hasCourse} note=${JSON.stringify(title)}`)
    }

    // ---------- AC-DATA-02 / AC-DATA-01 in the browser: sign-in, refresh, close+reopen, logout/login ----------
    const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', permissions: ['microphone'] })
    const pageA = await contextA.newPage()
    pageA.setDefaultTimeout(25_000)
    track(pageA)
    await pageA.goto(`${base}/app`)
    await pageA.waitForURL((url) => url.pathname === '/login', { timeout: 25_000 })
    check('signed-out /app redirects to /login', new URL(pageA.url()).pathname === '/login')
    await login(pageA)
    await waitForText(pageA, 'M5B Lifecycle Task')
    check('sign-in lands on Today', (await bodyText(pageA)).includes('Learning how to learn') && (await bodyText(pageA)).includes('M5B Lifecycle Task'))

    await section('lifecycle', async () => {
      await seesData(pageA, 'AC-DATA-02 after sign-in')
      await pageA.goto(`${base}/app/notes/${noteId}`)
      await pageA.reload()
      check('AC-DATA-02 page refresh keeps the note', (await noteTitle(pageA)) === 'M5B Lifecycle Note')
      await shotIf(pageA, '01-lifecycle-note-desktop')
      await contextA.close()

      // Browser closed and reopened: a brand-new context (no cookies, no local storage).
      const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
      const pageB = await contextB.newPage()
      pageB.setDefaultTimeout(25_000)
      track(pageB)
      await pageB.goto(`${base}/app`)
      await pageB.waitForURL((url) => url.pathname === '/login', { timeout: 25_000 })
      await login(pageB)
      await seesData(pageB, 'AC-DATA-02 after closing and reopening the browser')

      // Logout through the UI, sign in again.
      await pageB.getByRole('button', { name: /^Account · / }).first().click()
      await pageB.getByText('Sign out', { exact: true }).click()
      await pageB.waitForURL((url) => url.pathname === '/login', { timeout: 25_000 })
      await login(pageB)
      await seesData(pageB, 'AC-DATA-02 after sign out and signing in again')

      // Service restart: kill the host process, start a new one on the same data root.
      await stopHost()
      host = await startHost()
      base = host.base
      ownOrigins.add(new URL(base).origin)
      await pageB.goto(`${base}/app`)
      await pageB.waitForURL((url) => url.pathname === '/app' || url.pathname === '/login', { timeout: 25_000 })
      if (new URL(pageB.url()).pathname === '/login') {
        await pageB.getByRole('textbox', { name: /password/i }).fill(PASSWORD)
        await pageB.getByRole('button', { name: /^sign in$/i }).click()
        await pageB.waitForURL((url) => url.pathname === '/app', { timeout: 25_000 })
      }
      await seesData(pageB, 'AC-DATA-02 after restarting the server')
      await contextB.close()
    })

    // ---------- AC-HOST-01: three viewports see the same instance; writes from either device appear on the other ----------
    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', permissions: ['microphone', 'clipboard-write'] })
    const desktop = await desktopCtx.newPage()
    desktop.setDefaultTimeout(25_000)
    track(desktop)
    await desktop.goto(`${base}/app`)
    await desktop.waitForURL((url) => url.pathname === '/login', { timeout: 25_000 })
    await login(desktop)
    const tabletCtx = await browser.newContext({ viewport: { width: 768, height: 1024 }, locale: 'en-US' })
    const tablet = await tabletCtx.newPage()
    tablet.setDefaultTimeout(25_000)
    track(tablet)
    await tablet.goto(`${base}/app`)
    await tablet.waitForURL((url) => url.pathname === '/login', { timeout: 25_000 })
    await login(tablet)
    const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
    const phone = await phoneCtx.newPage()
    phone.setDefaultTimeout(25_000)
    track(phone)
    await phone.goto(`${base}/app`)
    await phone.waitForURL((url) => url.pathname === '/login', { timeout: 25_000 })
    await login(phone)

    const tokenOf = async (ctx) => (await ctx.cookies()).find((cookie) => cookie.name === 'bilimind_token')?.value ?? ''
    const deviceWrite = async (page, deviceToken, body) => page.evaluate(async ({ token: tok, task }) => {
      const res = await fetch('/api/companion/plan-tasks', { method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: JSON.stringify(task) })
      return res.status
    }, { token: deviceToken, task: body })

    await section('cross-device', async () => {
      for (const [name, page] of [['desktop', desktop], ['tablet', tablet], ['phone', phone]]) {
        await waitForText(page, 'M5B Lifecycle Task')
        const text = await bodyText(page)
        check(`AC-HOST-01 ${name} (${page.viewportSize().width}px) sees the course and the seeded task`, text.includes('Learning how to learn') && text.includes('M5B Lifecycle Task'))
      }
      await shotIf(desktop, '02-host01-desktop-today')
      await shotIf(tablet, '03-host01-tablet-today')
      await shotIf(phone, '04-host01-phone-today')

      const phoneToken = await tokenOf(phoneCtx)
      const desktopToken = await tokenOf(desktopCtx)
      const fromPhone = uuid()
      const writePhone = await deviceWrite(phone, phoneToken, { id: fromPhone, date: today, kind: 'own', title: 'M5B Phone Task', minutes: 10, subject_id: subjectId, position: 101 })
      check('AC-HOST-01 the phone session writes a task to the instance', writePhone === 201, `status=${writePhone}`)
      await desktop.reload()
      await waitToday(desktop)
      await desktop.waitForFunction(() => document.body.innerText.includes('M5B Phone Task'), { timeout: 20_000 }).catch(() => undefined)
      check('AC-HOST-01 a task written from the phone appears on the desktop after reload', (await bodyText(desktop)).includes('M5B Phone Task'))

      const fromDesktop = uuid()
      const writeDesktop = await deviceWrite(desktop, desktopToken, { id: fromDesktop, date: today, kind: 'own', title: 'M5B Desktop Task', minutes: 10, subject_id: subjectId, position: 102 })
      check('AC-HOST-01 the desktop session writes a task to the instance', writeDesktop === 201, `status=${writeDesktop}`)
      await phone.reload()
      await waitToday(phone)
      await phone.waitForFunction(() => document.body.innerText.includes('M5B Desktop Task'), { timeout: 20_000 }).catch(() => undefined)
      check('AC-HOST-01 a task written from the desktop appears on the phone after reload', (await bodyText(phone)).includes('M5B Desktop Task'))

      const overflow = await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      check('AC-HOST-01 the phone Today page has no horizontal overflow', overflow === false)
    })

    // ---------- AC-CRT-13 / AC-AI-12 / AC-AI-14 / AC-AI-15: unconfigured hosted blocks (no provider yet) ----------
    await section('hosted-blocks-unconfigured', async () => {
      const errorsBefore = pageErrors.length
      gateCalls.length = 0
      await desktop.goto(`${base}/app/courses/${subjectId}?open=lesson:${lessonNodeId}`)
      await desktop.getByText('Midterm check of helper verbs.').first().waitFor({ timeout: 25_000 })
      const blockText = {}
      for (const [type, id] of Object.entries(blockIds)) {
        const el = desktop.locator(`#block-${id}`)
        const exists = (await el.count()) > 0
        blockText[type] = exists ? (await el.innerText()).replace(/\s+/g, ' ').trim() : ''
        check(`AC-CRT-13 the ${type} block renders on the lesson page (not blank / not "Unknown")`, exists && blockText[type].length > 0 && !/unknown block/i.test(blockText[type]), JSON.stringify(blockText[type].slice(0, 80)))
      }
      check('AC-CRT-13 all 8 hosted blocks rendered without a page error', pageErrors.length === errorsBefore, pageErrors.slice(errorsBefore).join(' | ').slice(0, 200))

      // No provider on this host (Q3): every hosted ability shows a notice with the reason, a settings link and Try again;
      // the official Listen/Speak controls are not rendered — no dead buttons and no gated API requests.
      const audioBlock = desktop.locator(`#block-${blockIds.audio}`)
      const audioText = (await audioBlock.innerText()).replace(/\s+/g, ' ').trim()
      check('AC-AI-14 audio unconfigured notice: reason + "Voice and speech settings" link + Try again, no dead Listen',
        /Read-aloud isn't set up here/.test(audioText) && /no text-to-speech service/.test(audioText) && /Voice and speech settings/.test(audioText) &&
        (await audioBlock.getByRole('button', { name: 'Try again', exact: true }).count()) > 0 &&
        (await audioBlock.getByRole('button', { name: 'Listen' }).count()) === 0, JSON.stringify(audioText.slice(-150)))
      const audioLink = audioBlock.getByRole('link', { name: 'Voice and speech settings' })
      check('AC-AI-14 audio notice links to the capability settings', (await audioLink.count()) > 0 && (await audioLink.first().getAttribute('href')) === '/app/settings?section=keys')
      await audioBlock.getByRole('button', { name: 'Try again', exact: true }).click()
      await waitForText(desktop, 'Still not set up here. Change it in Settings, then try again.', 8_000)
      check('DEV-125 Try again re-reads the capability and reports it is still not set up', (await audioBlock.innerText()).includes('Still not set up here'))

      const speakBlock = desktop.locator(`#block-${blockIds.speaking}`)
      const speakText0 = (await speakBlock.innerText()).replace(/\s+/g, ' ').trim()
      check('AC-AI-14 speaking unconfigured notice: reason + settings link + Try again; no Speak control',
        /Listening and speaking aren't set up here/.test(speakText0) && /Voice and speech settings/.test(speakText0) &&
        (await speakBlock.getByRole('button', { name: 'Try again', exact: true }).count()) > 0 &&
        (await speakBlock.getByRole('button', { name: 'Speak', exact: true }).count()) === 0, JSON.stringify(speakText0.slice(-170)))

      const dialogueBlock = desktop.locator(`#block-${blockIds.dialogue}`)
      await dialogueBlock.getByRole('button', { name: 'Start the conversation' }).click()
      await desktop.waitForTimeout(400)
      const dialogueText0 = (await dialogueBlock.innerText()).replace(/\s+/g, ' ').trim()
      check('AC-AI-14 role-play notice: "Voice turns are off" + reason + settings link + Try again; typing stays available',
        /Voice turns are off/.test(dialogueText0) && /no speech-to-text or text-to-speech service/.test(dialogueText0) && /Voice and speech settings/.test(dialogueText0) &&
        (await dialogueBlock.getByRole('button', { name: 'Try again', exact: true }).count()) > 0 &&
        (await dialogueBlock.locator('input[type="text"]').count()) === 1 &&
        (await dialogueBlock.getByRole('button', { name: 'Speak your reply' }).count()) === 0, JSON.stringify(dialogueText0.slice(-170)))

      const illustrationBlock = desktop.locator(`#block-${blockIds.illustration}`)
      const illustrationText0 = (await illustrationBlock.innerText()).replace(/\s+/g, ' ').trim()
      const illustrationImgs0 = await illustrationBlock.locator('img').count()
      check('AC-CRT-13 illustration shows its alt-text teaching fallback and invents no placeholder image', illustrationText0.includes('A verb splits into essere and avere.') && illustrationImgs0 === 0, `imgs=${illustrationImgs0}`)
      check('AC-AI-12 illustration unconfigured notice: "No picture drawn" + reason + "Image settings" + Try again',
        /No picture drawn/.test(illustrationText0) && /no image-generation service/.test(illustrationText0) && /Image settings/.test(illustrationText0) &&
        (await illustrationBlock.getByRole('button', { name: 'Try again', exact: true }).count()) > 0, JSON.stringify(illustrationText0.slice(-150)))

      const examBlock = desktop.locator(`#block-${blockIds.exam}`)
      await examBlock.getByRole('button', { name: /^Start the exam$/ }).first().click()
      await desktop.waitForTimeout(300)
      const examText = (await examBlock.innerText()).replace(/\s+/g, ' ').trim()
      check('AC-CRT-13 the exam block renders its intro and its assessment (not an empty dead block)', /Midterm check of helper verbs\./.test(examText) && /A student closes the book/.test(examText), JSON.stringify(examText.slice(0, 150)))
      check('unconfigured hosted blocks make no audio / speech / illustration requests while gated', gateCalls.length === 0, gateCalls.slice(0, 3).join(' | '))
      await shotIf(desktop, '05-hosted-blocks-lesson', true)
    })

    // ---------- DEV-125: capabilities settings, Plan & billing, class page, share/join pages ----------
    await section('dev125-ui', async () => {
      // Settings → API keys: the "AI capabilities" block with four honest rows (no provider: each says why).
      await desktop.goto(`${base}/app/settings?section=keys`)
      await desktop.getByRole('heading', { name: 'AI capabilities' }).waitFor({ timeout: 25_000 })
      const capRow = (id) => desktop.locator(`[data-capability="${id}"]`)
      const capText = async (id) => (await capRow(id).innerText()).replace(/\s+/g, ' ').trim()
      check('DEV-125 capabilities page lists the four abilities with honest not-configured statuses',
        (await capRow('vision').count()) === 1 && (await capRow('tts').count()) === 1 && (await capRow('stt').count()) === 1 && (await capRow('image_generation').count()) === 1 &&
        /Read images/.test(await capText('vision')) && /Not configured/.test(await capText('vision')) &&
        /Read aloud/.test(await capText('tts')) && /Not configured — no text-to-speech service/.test(await capText('tts')) &&
        /Speech to text/.test(await capText('stt')) && /Not configured — no speech-to-text service/.test(await capText('stt')) &&
        /Draw illustrations/.test(await capText('image_generation')) && /Not configured — no image-generation service/.test(await capText('image_generation')),
        `${await capText('tts')} | ${await capText('image_generation')}`)
      check('DEV-125 each capability row has a switch (4 total)', (await desktop.locator('[data-capability] button[role="switch"]').count()) === 4)
      await shotIf(desktop, '10-settings-capabilities-unconfigured')

      // Plan & billing: hosted upgrades explained in prose; no purchase control or price.
      await desktop.goto(`${base}/app/settings?section=plan`)
      await desktop.getByRole('heading', { level: 2, name: 'Plan & billing' }).waitFor({ timeout: 25_000 })
      await waitForText(desktop, 'Upgrades and credit packs')
      const planText = (await bodyText(desktop)).replace(/\s+/g, ' ')
      const planControls = (await desktop.locator('main button, main a').allInnerTexts()).map((t) => t.trim()).filter(Boolean)
      check('DEV-125 Plan & billing explains upgrades/credit packs belong to hosted, with no purchase control',
        /Upgrades and credit packs/.test(planText) && /They don't apply to this self-hosted instance/.test(planText) && /None — this instance makes no charges\./.test(planText) &&
        !planControls.some((t) => /upgrade|buy|purchase|checkout|subscribe|add credits|top up|pay\b/i.test(t)), planControls.join('|'))
      check('DEV-125 Plan & billing links to AI keys and models', (await desktop.getByRole('link', { name: /AI keys and models/i }).count()) > 0)
      await shotIf(desktop, '11-settings-plan')

      // /app/class/:id — honest single-user landing, not a 404/blank.
      await desktop.goto(`${base}/app/class/abc123`)
      await waitForText(desktop, 'Classes are hosted')
      const classText = (await bodyText(desktop)).replace(/\s+/g, ' ')
      check('DEV-125 /app/class/:id renders the single-user class landing with back links',
        /Your class/.test(classText) && /Classes and classmates are part of BiliMind's hosted services/.test(classText) && /Back to Today/.test(classText) && /Open courses/.test(classText))
      await shotIf(desktop, '12-class-page')

      // The course menu's share entry ("Invite coursemates") creates the single-user read-only link and says what to copy.
      await desktop.goto(`${base}/app/courses`)
      await waitForText(desktop, 'Learning how to learn')
      await desktop.getByRole('button', { name: 'More for Learning how to learn' }).first().click()
      const courseMenu = desktop.locator('[role="menu"]').first()
      await courseMenu.waitFor({ state: 'visible', timeout: 10_000 })
      const inviteResp = desktop.waitForResponse((r) => r.url().includes('/share') && r.request().method() === 'POST', { timeout: 10_000 }).catch(() => null)
      await courseMenu.getByRole('menuitem', { name: /Invite coursemates/i }).click()
      const inviteStatus = (await inviteResp)?.status() ?? 0
      const toastSeen = await desktop.getByText(/Link copied:|Copying isn't allowed here/).first().waitFor({ state: 'visible', timeout: 8_000 }).then(() => true).catch(() => false)
      const shareToastText = (await bodyText(desktop)).replace(/\s+/g, ' ')
      check('DEV-125 course menu "Invite coursemates" creates the read-only link and shows what to copy',
        inviteStatus === 200 && toastSeen && /\/shared\//.test(shareToastText), `status=${inviteStatus} toast=${toastSeen} text=${shareToastText.slice(-130)}`)

      // Share lifecycle: public read-only page (/shared/<code>), /join/<code>, refusal, rotate, revoke.
      token = (await api('POST', '/auth/login', { password: PASSWORD })).json.token
      const made = await api('POST', `/companion/subjects/${subjectId}/share`, {})
      if (made.status !== 200) throw new Error(`share create failed: ${made.status} ${made.text.slice(0, 160)}`)
      const firstCode = made.json.data.code
      const shareId = made.json.data.id
      const anonCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
      const anon = await anonCtx.newPage()
      anon.setDefaultTimeout(25_000)
      track(anon)
      await anon.goto(`${base}/shared/${firstCode}`)
      await waitForText(anon, 'Read-only page. Nothing here can be edited.')
      await waitForText(anon, 'Learning how to learn', 15_000)
      const sharedText = (await bodyText(anon)).replace(/\s+/g, ' ')
      const anonControls = (await anon.locator('button, a').allInnerTexts()).map((t) => t.trim()).join(' ')
      check('DEV-125 /shared/<code>: signed-out read-only page shows the course, badge, sharer and no edit controls',
        /Learning how to learn/.test(sharedText) && /Read-only/.test(sharedText) && /Shared by Operator/.test(sharedText) && /Nothing here can be edited/.test(sharedText) && !/\bEdit\b|\bDelete\b|\bSave\b/.test(anonControls), anonControls.slice(0, 100))
      await shotIf(anon, '13-shared-page-anon')
      await anon.goto(`${base}/join/${firstCode}`)
      await waitForText(anon, "This instance has one account, so you can't join a class.")
      check('DEV-125 /join/<code>: single-user notice with the same read-only course', (await bodyText(anon)).includes('Learning how to learn') && (await bodyText(anon)).includes("so you can't join a class"))
      await shotIf(anon, '14-join-page-anon')
      await anon.goto(`${base}/shared/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`)
      await waitForText(anon, "This link isn't available")
      check('DEV-125 an unknown share code shows the explicit refusal', (await bodyText(anon)).includes("This link isn't available"))
      const rotated = await api('POST', `/companion/shares/${shareId}/code`, {})
      check('DEV-125 rotating the share link issues a new code', rotated.status === 200 && rotated.json.data.code !== firstCode)
      await anon.goto(`${base}/shared/${firstCode}`)
      await waitForText(anon, "This link isn't available")
      check('DEV-125 the rotated-out code is refused at once', (await bodyText(anon)).includes("This link isn't available"))
      await anon.goto(`${base}/shared/${rotated.json.data.code}`)
      await waitForText(anon, 'Read-only page. Nothing here can be edited.')
      await waitForText(anon, 'Learning how to learn', 15_000)
      check('DEV-125 the new share code opens the read-only page', (await bodyText(anon)).includes('Learning how to learn'))
      check('DEV-125 revoking the share link answers 204', (await api('DELETE', `/companion/shares/${shareId}`, undefined)).status === 204)
      await anon.goto(`${base}/shared/${rotated.json.data.code}`)
      await waitForText(anon, "This link isn't available")
      check('DEV-125 a revoked share link is refused at once', (await bodyText(anon)).includes("This link isn't available"))
      await anonCtx.close()
    })

    // ---------- DEV-123 + DEV-125 configured paths: fake provider, capability switches, blocks, transcript, photo import ----------
    await section('configured-ui', async () => {
      provider = await startFakeProvider()
      token = (await api('POST', '/auth/login', { password: PASSWORD })).json.token
      const cred = await api('POST', '/credentials', { provider: 'custom', base_url: `${provider.url}/v1`, models: { fast: 'fake-fast', smart: 'fake-smart' }, key: 'sk-' + 'a'.repeat(24), label: 'E2E fake M5 provider' })
      check('configured: a custom OpenAI-compatible provider is saved (capability switches reuse it)', cred.status === 201, `status=${cred.status}`)
      const caps0 = (await api('GET', '/capabilities')).json.data.capabilities
      check('configured: custom service → vision ready; TTS/STT/image generation off (Q3 default)',
        caps0.vision.status === 'ready' && caps0.tts.status === 'disabled' && caps0.stt.status === 'disabled' && caps0.image_generation.status === 'disabled',
        JSON.stringify({ vision: caps0.vision.status, tts: caps0.tts.status, stt: caps0.stt.status, image: caps0.image_generation.status }))

      // DEV-138: the service is configured and its voice switches are off (status "disabled", not "not_configured").
      // Speaking and Dialogue say the ability is off — not that the instance has no service — and keep the settings link.
      await desktop.goto(`${base}/app/courses/${subjectId}?open=lesson:${lessonNodeId}`)
      await desktop.getByText('Midterm check of helper verbs.').first().waitFor({ timeout: 25_000 })
      const speakOffBlock = desktop.locator(`#block-${blockIds.speaking}`)
      await waitForText(desktop, 'Listening and speaking are off', 15_000)
      const speakOffText = (await speakOffBlock.innerText()).replace(/\s+/g, ' ').trim()
      check('DEV-138 speaking off notice: configured-but-off copy, not "not set up", with settings link and no dead Speak control',
        /Listening and speaking are off/.test(speakOffText) && /Turn read-aloud and speech-to-text on in Settings/.test(speakOffText) &&
        /Voice and speech settings/.test(speakOffText) && !/not set up here/i.test(speakOffText) && !/doesn't have them set up yet/i.test(speakOffText) &&
        (await speakOffBlock.getByRole('link', { name: 'Voice and speech settings' }).count()) > 0 &&
        (await speakOffBlock.getByRole('button', { name: 'Speak', exact: true }).count()) === 0, JSON.stringify(speakOffText.slice(-190)))

      const dialogueOffBlock = desktop.locator(`#block-${blockIds.dialogue}`)
      await dialogueOffBlock.getByRole('button', { name: 'Start the conversation' }).click()
      await desktop.waitForTimeout(400)
      const dialogueOffText = (await dialogueOffBlock.innerText()).replace(/\s+/g, ' ').trim()
      check('DEV-138 role-play off notice: "Voice turns are off" + configured-but-off body + settings link; typing stays available',
        /Voice turns are off/.test(dialogueOffText) && /Turn speech-to-text and text-to-speech on in Settings/.test(dialogueOffText) &&
        /Voice and speech settings/.test(dialogueOffText) && !/no speech-to-text or text-to-speech service/.test(dialogueOffText) &&
        (await dialogueOffBlock.getByRole('link', { name: 'Voice and speech settings' }).count()) > 0 &&
        (await dialogueOffBlock.locator('input[type="text"]').count()) === 1 &&
        (await dialogueOffBlock.getByRole('button', { name: 'Speak your reply' }).count()) === 0, JSON.stringify(dialogueOffText.slice(-190)))

      // Settings → API keys: real statuses, and toggling each switch writes PUT /api/capabilities.
      await desktop.goto(`${base}/app/settings?section=keys`)
      await desktop.getByRole('heading', { name: 'AI capabilities' }).waitFor({ timeout: 25_000 })
      await waitForText(desktop, 'On — your model service reads images.')
      const rowText = async (id) => (await desktop.locator(`[data-capability="${id}"]`).innerText()).replace(/\s+/g, ' ').trim()
      check('DEV-125 capabilities: vision On, TTS/STT/image Off for a custom service',
        /On — your model service reads images\./.test(await rowText('vision')) &&
        /Off — nothing is read aloud\./.test(await rowText('tts')) &&
        /Off — recordings aren't written down\./.test(await rowText('stt')) &&
        /Off — illustrations stay as text\./.test(await rowText('image_generation')))
      for (const [id, onText] of [['tts', 'On — lessons and phrases can be read aloud.'], ['stt', 'On — recordings and spoken answers are written down.'], ['image_generation', 'On — lessons can draw their pictures.']]) {
        await desktop.locator(`[data-capability="${id}"] button[role="switch"]`).click()
        await waitForText(desktop, onText, 10_000)
        check(`DEV-125 capability switch "${id}" writes PUT and shows its On state`, (await rowText(id)).includes(onText))
      }
      const caps1 = (await api('GET', '/capabilities')).json.data.capabilities
      check('DEV-125 capability switches persisted on the server', caps1.tts.enabled === true && caps1.stt.enabled === true && caps1.image_generation.enabled === true)
      await shotIf(desktop, '15-settings-capabilities-on')

      // Back on the lesson the gates are open: Listen plays a clip from the configured TTS service.
      await desktop.goto(`${base}/app/courses/${subjectId}?open=lesson:${lessonNodeId}`)
      await desktop.getByText('Midterm check of helper verbs.').first().waitFor({ timeout: 25_000 })
      const audioBlock = desktop.locator(`#block-${blockIds.audio}`)
      await audioBlock.getByRole('button', { name: 'Listen' }).first().waitFor({ timeout: 15_000 })
      const speechBefore = provider.calls.filter((c) => c.path.endsWith('/audio/speech')).length
      await audioBlock.getByRole('button', { name: 'Listen' }).first().click()
      await desktop.waitForTimeout(1800)
      const audioAfter = (await audioBlock.innerText()).replace(/\s+/g, ' ').trim()
      check('AC-AI-14 configured TTS: Listen plays a clip from the configured service (no error, no notice)',
        provider.calls.filter((c) => c.path.endsWith('/audio/speech')).length > speechBefore && !/Try again|not set up|is off|couldn't be played/i.test(audioAfter) && !/Not found\./.test(audioAfter), JSON.stringify(audioAfter.slice(0, 120)))

      const speakBlock = desktop.locator(`#block-${blockIds.speaking}`)
      check('AC-AI-14 configured speaking shows its Speak controls (no notice)',
        (await speakBlock.getByRole('button', { name: 'Speak', exact: true }).count()) > 0 && !(await speakBlock.innerText()).includes("aren't set up here"))
      // Speaking: record with the fake microphone, stop, and the configured STT writes the attempt.
      await speakBlock.getByRole('button', { name: 'Speak', exact: true }).first().click()
      await desktop.waitForTimeout(1200)
      const stopBtn = speakBlock.getByRole('button', { name: 'Stop', exact: true }).first()
      if (await stopBtn.count()) await stopBtn.click()
      await waitForText(desktop, 'heard:', 15_000)
      const speakAfter = (await speakBlock.innerText()).replace(/\s+/g, ' ').trim()
      check('AC-AI-14/15 configured STT: a recorded phrase is transcribed and scored in the speaking block',
        /heard:/.test(speakAfter) && /%/.test(speakAfter) && provider.calls.some((c) => c.path.endsWith('/audio/transcriptions')), JSON.stringify(speakAfter.slice(-140)))

      // Illustration: with image generation on the block draws and serves the picture (scroll it into view: it only
      // draws once it is near the viewport, the cost control).
      const illustrationBlock = desktop.locator(`#block-${blockIds.illustration}`)
      await illustrationBlock.scrollIntoViewIfNeeded()
      await illustrationBlock.locator('img').first().waitFor({ timeout: 25_000 })
      const imgSrc = await illustrationBlock.locator('img').first().getAttribute('src')
      check('AC-AI-12 configured image generation: the illustration draws from /api/illustration-files/ (no fake image before)',
        /\/api\/illustration-files\/\d+\.png$/.test(imgSrc ?? '') && provider.calls.some((c) => c.path.endsWith('/images/generations')) && !(await illustrationBlock.innerText()).includes('No picture drawn'), `src=${imgSrc}`)
      await shotIf(desktop, '16-lesson-configured', true)

      // Dialogue: no voice notice; a typed reply is answered in character by the configured text model.
      const dialogueBlock = desktop.locator(`#block-${blockIds.dialogue}`)
      await dialogueBlock.getByRole('button', { name: 'Start the conversation' }).click()
      await dialogueBlock.locator('input[type="text"]').fill('A coffee, please.')
      await dialogueBlock.getByRole('button', { name: 'Send' }).click()
      await waitForText(desktop, 'Ciao! What would you like?', 15_000)
      const dialogueText = (await dialogueBlock.innerText()).replace(/\s+/g, ' ').trim()
      check('AC-AI-14 configured role-play: typed reply answered in character (no voice notice)',
        /Ciao! What would you like\?/.test(dialogueText) && !/Voice turns are off/.test(dialogueText) && (await dialogueBlock.locator('button[aria-label="Speak your reply"]').count()) === 1, JSON.stringify(dialogueText.slice(-120)))

      // AC-AI-15 on the web: the saved transcript reopens, and "Transcribe again" replaces it (edit entry -> DEV-134).
      const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.from('e2e lecture audio body')])
      const upForm = new FormData()
      upForm.append('file', new File([wav], 'e2e-lecture.wav', { type: 'audio/wav' }))
      const upRes = await fetch(`${base}/api/companion/items/upload`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: upForm })
      const uploaded = await upRes.json()
      if (upRes.status !== 201) throw new Error(`recording upload failed: ${upRes.status}`)
      const recId = uploaded.data.id
      const oldLine = 'Old transcript line from the first pass.'
      const recPatch = await api('PATCH', `/companion/items/${recId}`, {
        kind: 'recording', title: 'E2E Lecture recording',
        meta: { ...uploaded.data.meta, duration_s: 30, transcribed_s: 30, transcript: [{ start: 0, end: 30, text: oldLine }] },
        preview: oldLine,
      })
      if (recPatch.status !== 200) throw new Error(`recording patch failed: ${recPatch.status}`)
      await desktop.goto(`${base}/app/notes/${recId}`)
      await desktop.getByRole('heading', { name: 'Transcript', exact: true }).waitFor({ timeout: 25_000 })
      await waitForText(desktop, oldLine, 15_000)
      const againBtn = desktop.getByRole('button', { name: 'Transcribe again', exact: true })
      check('AC-AI-15 web transcript: reopening the recording shows the saved transcript and "Transcribe again"', (await desktop.getByText(oldLine).count()) > 0 && (await againBtn.count()) > 0)
      await shotIf(desktop, '17-transcript-reopened')
      const transcribeBefore = provider.calls.filter((c) => c.path.endsWith('/audio/transcriptions')).length
      await againBtn.click()
      await waitForText(desktop, 'heard', 15_000)
      await desktop.waitForTimeout(800)
      const afterRec = (await api('GET', `/companion/items/${recId}`)).json.data
      const newText = afterRec?.meta?.transcript?.[0]?.text ?? ''
      check('AC-AI-15 "Transcribe again" calls the STT service and replaces meta.transcript + preview',
        /^heard \d+ bytes of lecture audio/.test(newText) && afterRec.preview === newText && provider.calls.filter((c) => c.path.endsWith('/audio/transcriptions')).length > transcribeBefore, JSON.stringify(newText))
      await desktop.reload()
      await waitForText(desktop, newText, 15_000)
      check('AC-AI-15 the replaced transcript persists after reopening (reload)', (await bodyText(desktop)).includes(newText) && !(await bodyText(desktop)).includes(oldLine))
      await shotIf(desktop, '18-transcript-again')

      // Photo import (AC-AI-16 / DEV-125): reachable from the chat composer ("Connect your school…"), accepts photos;
      // the configured vision model reads the upload.
      await desktop.goto(`${base}/app/chat`)
      const addBtn = desktop.getByRole('button', { name: 'Add files, notes, links and more' }).first()
      await addBtn.waitFor({ timeout: 25_000 })
      await addBtn.click()
      const attachMenu = desktop.getByRole('menu', { name: 'Add to the message' })
      await attachMenu.getByRole('menuitem', { name: /Connect your school/i }).click()
      await desktop.getByRole('menuitem', { name: /Exam timetable photo or PDF/i }).click()
      const photoDialog = desktop.getByRole('dialog', { name: 'Exam timetable photo or PDF' })
      await photoDialog.waitFor({ state: 'visible', timeout: 15_000 })
      const photoInput = photoDialog.locator('input[type="file"]')
      const accept = (await photoInput.getAttribute('accept')) ?? ''
      check('DEV-125 photo import accepts a photo or PDF (input accept includes image types)', /image\/png/.test(accept) && /pdf/.test(accept), accept)
      await photoInput.setInputFiles({ name: 'timetable.png', mimeType: 'image/png', buffer: Buffer.from(PNG_1X1, 'base64') })
      await waitForText(desktop, 'Nothing new in that file.', 20_000)
      const visionCall = provider.calls.find((c) => c.body && String(c.body.messages?.[0]?.content ?? '').includes('You read one thing a university student received'))
      check('AC-AI-16 / DEV-125 the photo is read by the configured vision model (image sent, honest result)', Boolean(visionCall) && (await bodyText(desktop)).includes('Nothing new in that file.'))
      await shotIf(desktop, '19-photo-import')
    })

    // ---------- AC-HOST-11 search item + phone flow (AC-DEL-07 support) ----------
    await section('search-and-phone', async () => {
      await desktop.goto(`${base}/app`)
      await waitToday(desktop)
      await desktop.keyboard.press('Control+k')
      const search = desktop.getByRole('dialog', { name: 'Search', exact: true })
      await search.waitFor({ state: 'visible', timeout: 10_000 })
      await search.getByRole('combobox').fill('memory')
      await search.getByRole('option').first().waitFor({ state: 'visible', timeout: 10_000 })
      const hits = await search.getByRole('option').allInnerTexts()
      check('AC-HOST-11 search across everything opens from Ctrl+K and returns hits for a seeded lesson word', hits.length > 0, `hits=${hits.length}`)
      await shotIf(desktop, '06-search-desktop')
      await desktop.keyboard.press('Escape')

      // Phone: real navigation through the main surfaces with the phone viewport.
      await phone.goto(`${base}/app/courses/${subjectId}`)
      await phone.getByText('Learning how to learn').first().waitFor({ timeout: 25_000 })
      await phone.goto(`${base}/app/courses/${subjectId}?open=lesson:${lessonNodeId}`)
      await phone.getByText('Midterm check of helper verbs.').first().waitFor({ timeout: 25_000 })
      await shotIf(phone, '07-phone-lesson')
      await phone.goto(`${base}/app/notes/${noteId}`)
      const phoneNote = await noteTitle(phone)
      await shotIf(phone, '08-phone-note')
      await phone.goto(`${base}/app/settings`)
      await phone.getByRole('button', { name: 'Usage', exact: true }).waitFor({ timeout: 25_000 })
      await shotIf(phone, '09-phone-settings')
      const phoneOverflow = await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      const phoneText = await bodyText(phone)
      check('AC-HOST-11 phone flow: Today -> course -> lesson -> note -> settings all open', phoneNote === 'M5B Lifecycle Note' && phoneText.includes('Usage'))
      check('AC-HOST-11 phone flow: no horizontal overflow on the settings surface', phoneOverflow === false)
    })

    // ---------- Cross-cutting: zero external requests, no uncaught page errors ----------
    check('AC-HOST-11 zero requests leave the self-hosted instance (no bilimind.com or other third party)', external.length === 0, external.slice(0, 3).join(' | '))
    check('no uncaught page errors across the M5-B flows', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '))
  }
} catch (error) {
  failed++
  console.log(`FAIL top-level: ${error instanceof Error ? (error.stack || error.message) : error}`)
} finally {
  try { if (provider) await provider.close() } catch { /* already closed */ }
  try { if (browser) await browser.close() } catch { /* already gone */ }
  await stopHost()
}

console.log(`\nM5-B browser e2e: ${failed === 0 ? 'OK' : 'FAILED'} — ${failed} FAIL`)
process.exit(failed === 0 ? 0 : 1)
