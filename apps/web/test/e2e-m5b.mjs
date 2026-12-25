// Browser end-to-end check of M5 acceptance B (DEV-121): the hosted-only surfaces (8 block types, voice/speech/
// illustration/vision unconfigured states), the data lifecycle (refresh, browser reopen, logout/login, host restart)
// and cross-device consistency (desktop 1440x900, tablet 768x1024, phone 390x844) on the built self-hosted web host.
//
// Runs the real apps/web/dist/main.cjs with the built SPA and a real Chromium-based browser, against the sample
// content seeded by the host (no AI provider needed, no spend, no network). Missing hosted capabilities are guarded
// as XFAIL (a known gap on this main), never as PASS; when DEV-123 / DEV-125 land, those guards turn PASS.
//
// Prerequisites (same as the CI web smoke job):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-m5b.mjs
// Env: M5B_EVIDENCE_DIR (default docs/qa/m5-b-evidence) for screenshots; M5B_SCREENSHOTS=0 to skip them.
// Under CI (CI=true) or BILIMIND_E2E_STRICT=1, a skipped browser run fails instead of passing.
import { spawn } from 'node:child_process'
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
let xfailed = 0
let skipped = false
function check(name, ok, extra = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? `  ${extra}` : ''}`)
}
function gap(name, ok, extra = '') {
  if (ok) console.log(`PASS ${name}  (known gap closed)`)
  else { xfailed++; console.log(`XFAIL ${name}${extra ? `  ${extra}` : ''}`) }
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
    const track = (page) => {
      page.on('request', (request) => {
        const raw = request.url()
        if (raw.startsWith('data:') || raw.startsWith('blob:')) return
        let url
        try { url = new URL(raw) } catch { return }
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return
        if (!ownOrigins.has(url.origin)) external.push(raw)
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
    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', permissions: ['microphone'] })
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

    // ---------- AC-CRT-13 / AC-AI-12 / AC-AI-14 / AC-AI-15: the hosted blocks on a real lesson page ----------
    await section('hosted-blocks', async () => {
      const errorsBefore = pageErrors.length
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
      await shotIf(desktop, '05-hosted-blocks-lesson', true)

      // Audio: TTS is off on this instance -> Listen must name the missing capability (DEV-123 structured 503), not a bare 404.
      const audioBlock = desktop.locator(`#block-${blockIds.audio}`)
      await audioBlock.getByRole('button', { name: 'Listen' }).first().click()
      await desktop.waitForTimeout(1200)
      const audioText = (await audioBlock.innerText()).replace(/\s+/g, ' ').trim()
      check('AC-AI-14 audio: unconfigured TTS explains itself ("…(tts) cannot run… Settings"), no bare 404', /synthesis \(tts\) cannot run/i.test(audioText) && /Settings/i.test(audioText) && !/Not found\./.test(audioText), JSON.stringify(audioText.slice(-140)))
      gap('AC-AI-14 audio: unconfigured TTS offers an inline retry/settings action (DEV-125 UI state)', (await audioBlock.getByRole('button', { name: /try again|retry|open settings|settings/i }).count()) > 0 || (await audioBlock.getByRole('link', { name: /settings/i }).count()) > 0, JSON.stringify(audioText.slice(-140)))

      // Speaking: record (fake microphone) -> stop -> the server's STT 503 reason is shown in the block.
      const speakBlock = desktop.locator(`#block-${blockIds.speaking}`)
      await speakBlock.getByRole('button', { name: 'Speak', exact: true }).first().click()
      await desktop.waitForTimeout(1200)
      const stopRecord = speakBlock.getByRole('button', { name: 'Stop', exact: true }).first()
      if (await stopRecord.count()) await stopRecord.click()
      await desktop.waitForTimeout(1800)
      const speakText = (await speakBlock.innerText()).replace(/\s+/g, ' ').trim()
      check('AC-AI-15 speaking: an STT-less recording is refused with the server reason ("…(stt) cannot run… Settings"), no fake transcript', /transcription \(stt\) cannot run/i.test(speakText) && /Settings/i.test(speakText), JSON.stringify(speakText.slice(-180)))

      // Dialogue: no AI key in this e2e host -> the block shows the server's explicit reason (not "Not found.").
      const dialogueBlock = desktop.locator(`#block-${blockIds.dialogue}`)
      await dialogueBlock.getByRole('button', { name: 'Start the conversation' }).click()
      await dialogueBlock.locator('input[type="text"]').fill('A coffee, please.')
      await dialogueBlock.getByRole('button', { name: 'Send' }).click()
      await desktop.waitForTimeout(1200)
      const dialogueText = (await dialogueBlock.innerText()).replace(/\s+/g, ' ').trim()
      check('AC-AI-14 role-play: an unconfigured text model explains itself instead of "Not found."', /needs your AI key/i.test(dialogueText) && /Settings/i.test(dialogueText) && !/Not found\./.test(dialogueText), JSON.stringify(dialogueText.slice(-160)))
      gap('AC-AI-14 role-play: unconfigured state offers an inline retry/settings action (DEV-125 UI state)', (await dialogueBlock.getByRole('button', { name: /try again|retry|open settings|settings/i }).count()) > 0 || (await dialogueBlock.getByRole('link', { name: /settings/i }).count()) > 0, JSON.stringify(dialogueText.slice(-160)))

      // Illustration: alt text renders as the teaching fallback, no fake image, and the owner sees why no picture was drawn.
      const illustrationBlock = desktop.locator(`#block-${blockIds.illustration}`)
      const illustrationText = (await illustrationBlock.innerText()).replace(/\s+/g, ' ').trim()
      const illustrationImgs = await illustrationBlock.locator('img').count()
      check('AC-CRT-13 illustration shows its alt-text teaching fallback and invents no placeholder image', illustrationText.includes('A verb splits into essere and avere.') && illustrationImgs === 0, `imgs=${illustrationImgs} text=${JSON.stringify(illustrationText.slice(0, 100))}`)
      check('AC-AI-12 illustration explains the unconfigured image service ("cannot run… Settings") instead of a silent alt text', /image generation cannot run/i.test(illustrationText) && /Settings/i.test(illustrationText), JSON.stringify(illustrationText.slice(-160)))
      gap('AC-AI-12 illustration: unconfigured state offers an inline retry/settings action (DEV-125 UI state)', (await illustrationBlock.getByRole('button', { name: /try again|retry|open settings|settings/i }).count()) > 0 || (await illustrationBlock.getByRole('link', { name: /settings/i }).count()) > 0, JSON.stringify(illustrationText.slice(-160)))

      // Exam: renders the real assessment list from the lesson, not a dead empty block.
      const examBlock = desktop.locator(`#block-${blockIds.exam}`)
      await examBlock.getByRole('button', { name: /^Start the exam$/ }).first().click()
      await desktop.waitForTimeout(300)
      const examText = (await examBlock.innerText()).replace(/\s+/g, ' ').trim()
      check('AC-CRT-13 the exam block renders its intro and its assessment (not an empty dead block)', /Midterm check of helper verbs\./.test(examText) && /A student closes the book/.test(examText), JSON.stringify(examText.slice(0, 160)))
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
  try { if (browser) await browser.close() } catch { /* already gone */ }
  await stopHost()
}

console.log(`\nM5-B browser e2e: ${failed === 0 ? 'OK' : 'FAILED'} — ${xfailed} known-gap XFAIL, ${failed} FAIL`)
process.exit(failed === 0 ? 0 : 1)
