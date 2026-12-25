// Independent QA probe for DEV-106 (export menu UI) on the built PR #98 host: the per-menu entries
// (course page, shelf, phone, deadlines footer, tasks view), the Bearer + Blob download path with
// filename* authority, failure toasts for real and contract-shaped refusals, the 401 redirect,
// content consistency (course data and RFC 5545), and the offline page from file:// with the host down.
//
// Prerequisites: pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/m4b-export-ui-probe.mjs
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const repoDir = resolve(webDir, '..', '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')
const evidenceDir = process.env.M4B_EVIDENCE_DIR || join(repoDir, 'docs', 'qa', 'm4-b-evidence')
const assetsDir = join(repoDir, 'skills', 'bilimind', 'assets')
const screenshots = process.env.M4B_SCREENSHOTS !== '0'
const PASSWORD = 'dev106 probe pass 2026!'
const dir = mkdtempSync(join(tmpdir(), 'bm-dev106-probe-'))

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
async function section(name, fn) {
  try { await fn() } catch (error) {
    failed++
    console.log(`FAIL [${name}] threw: ${error instanceof Error ? (error.stack || error.message).split('\n').slice(0, 3).join(' | ') : String(error)}`)
  }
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
  for (const options of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) {
    try { return await chromium.launch({ headless: true, ...options }) } catch { /* next */ }
  }
  return null
}

async function startHost(name, extraEnv = {}) {
  const dataDir = join(dir, `data-${name}`)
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
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stderr = ''
  child.stderr.on('data', (chunk) => { stderr += chunk })
  const base = await new Promise((resolveUrl, reject) => {
    const timer = setTimeout(() => reject(new Error(`${name}: host did not start in 30s\n${stderr}`)), 30_000)
    let out = ''
    child.stdout.on('data', (chunk) => {
      out += chunk
      for (const line of out.split('\n')) {
        if (!line.trim()) continue
        try {
          const event = JSON.parse(line)
          if (event.msg === 'listening' && typeof event.url === 'string') { clearTimeout(timer); resolveUrl(event.url) }
        } catch { /* not JSON */ }
      }
    })
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`${name}: host exited (${code}) before listening\n${stderr}`)) })
  })
  return { child, base, dataDir }
}

async function stopHost(host) {
  if (!host?.child || host.child.exitCode !== null) return
  await new Promise((done) => {
    host.child.once('exit', done)
    host.child.kill('SIGTERM')
    setTimeout(() => { if (host.child.exitCode === null) host.child.kill('SIGKILL') }, 3000).unref()
    setTimeout(done, 5000).unref()
  })
}

function apiClient(base) {
  const state = { token: '' }
  async function call(method, path, { body, tok = state.token, headers = {} } = {}) {
    const h = { ...headers }
    if (tok) h.authorization = `Bearer ${tok}`
    if (body !== undefined) h['content-type'] = 'application/json'
    const res = await fetch(`${base}/api${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) })
    const text = await res.text()
    let json = null
    try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, json, text }
  }
  return { call, setToken: (value) => { state.token = value }, token: () => state.token }
}

async function signInApi(base) {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })
  if (res.status !== 200) throw new Error(`API sign-in failed: ${res.status} ${await res.text()}`)
  return (await res.json()).token
}

const uuid = () => crypto.randomUUID()
const wire = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, '+00:00')
function localDayKey(offset = 0) {
  const d = new Date()
  const local = new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset)
  return `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`
}
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

async function loginUi(page) {
  await page.getByRole('textbox', { name: /Password/i }).fill(PASSWORD)
  await page.getByRole('button', { name: /^sign in$/i }).click()
}
const waitPath = (page, pathname) => page.waitForURL((url) => url.pathname === pathname, { timeout: 20_000 })

async function clickMenuItem(page, menuButton, pattern) {
  await menuButton.click()
  const item = page.getByRole('menuitem', { name: pattern }).first()
  await item.waitFor({ timeout: 10_000 })
  await item.click()
}

async function downloadVia(page, predicate, action, timeout = 40_000) {
  const downloadPending = page.waitForEvent('download', { timeout }).catch(() => null)
  const responsePending = page.waitForResponse((response) => predicate(response.url(), response.request().method()), { timeout }).catch(() => null)
  await action()
  const [download, response] = await Promise.all([downloadPending, responsePending])
  if (!download) return { download: null, response }
  const name = download.suggestedFilename()
  const url = download.url()
  const path = await download.path().catch(() => null)
  return { download, response, name, url, bytes: path ? readFileSync(path) : null }
}

function unfoldIcs(text) {
  const out = []
  for (const line of text.replace(/\r\n$/, '').split('\r\n')) {
    if (line.startsWith(' ') || line.startsWith('\t')) out[out.length - 1] += line.slice(1)
    else out.push(line)
  }
  return out
}
function icsUnescape(value) {
  return value.replace(/\\([\\,;nN])/g, (_m, c) => (c === 'n' || c === 'N' ? '\n' : c))
}
/** A strict-enough RFC 5545 reader for the export: CRLF only, 75-octet folding, VCALENDAR/VEVENT props. */
function parseIcs(text) {
  const lines = unfoldIcs(text)
  const crlfOnly = !/(^|[^\r])\n/.test(text) && text.endsWith('\r\n')
  const maxLineOctets = Math.max(...text.replace(/\r\n$/, '').split('\r\n').map((line) => Buffer.byteLength(line, 'utf8')))
  let calendar = null
  let event = null
  for (const line of lines) {
    if (line === 'BEGIN:VCALENDAR') calendar = { props: {}, events: [] }
    else if (line === 'END:VCALENDAR') { /* closed */ }
    else if (line === 'BEGIN:VEVENT') event = {}
    else if (line === 'END:VEVENT') { calendar.events.push(event); event = null }
    else if (line) {
      const colon = line.indexOf(':')
      const left = line.slice(0, colon)
      const value = icsUnescape(line.slice(colon + 1))
      const [name, ...params] = left.split(';')
      const target = event ?? calendar.props
      target[name] = { value, params }
    }
  }
  return { calendar, crlfOnly, maxLineOctets }
}

/** Which rows the feed contract puts in a scope, keyed by UID, from the live API data. */
function expectedFeedUids(bootstrap, subjectId) {
  const subjects = new Map(bootstrap.subjects.map((s) => [s.id, s]))
  const headOf = (id) => { const s = typeof id === 'string' ? subjects.get(id) : null; return s ? String(s.code || s.title || '').trim() : '' }
  const from = localDayKey(-7)
  const to = localDayKey(42)
  const inScope = (id) => subjectId == null || id === subjectId
  const out = new Map()
  for (const s of bootstrap.sessions ?? []) {
    if (s.cancelled || !inScope(s.subject_id)) continue
    const start = Date.parse(String(s.starts_at ?? ''))
    const end = Date.parse(String(s.ends_at ?? ''))
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue
    out.set(`session-${s.id}@bilimind`, { summary: [headOf(s.subject_id), String(s.title ?? 'Class')].filter(Boolean).join(' · '), category: 'Class' })
  }
  for (const d of bootstrap.deadlines ?? []) {
    if (d.status === 'cancelled' || !inScope(d.subject_id)) continue
    if (!Number.isFinite(Date.parse(String(d.due_at ?? '')))) continue
    out.set(`deadline-${d.id}@bilimind`, { summary: [headOf(d.subject_id), String(d.title ?? 'Deadline')].filter(Boolean).join(' · '), category: 'Deadline' })
  }
  for (const t of bootstrap.plan_tasks ?? []) {
    if (t.done_at || !inScope(t.subject_id)) continue
    const date = typeof t.date === 'string' ? t.date.slice(0, 10) : ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < from || date > to) continue
    out.set(`task-${t.id}@bilimind`, { summary: [headOf(t.subject_id), String(t.title ?? 'Study')].filter(Boolean).join(' · '), category: 'Plan' })
  }
  return out
}

function compareIcsToFeed(label, ics, bootstrap, subjectId) {
  const parsed = parseIcs(ics)
  const cal = parsed.calendar
  check(`${label}: VALID CRLF and ≤75-octet folding`, parsed.crlfOnly && parsed.maxLineOctets <= 75, `crlf=${parsed.crlfOnly} maxLine=${parsed.maxLineOctets}`)
  check(`${label}: VCALENDAR header matches the DEV-105 contract`,
    cal?.props.VERSION?.value === '2.0' && cal?.props.PRODID?.value === '-//BiliMind//Self-hosted Calendar//EN'
    && cal?.props.CALSCALE?.value === 'GREGORIAN' && cal?.props.METHOD?.value === 'PUBLISH'
    && cal?.props['X-WR-CALNAME']?.value === (subjectId == null ? 'BiliMind' : 'Learning how to learn')
    && !('REFRESH-INTERVAL' in cal.props) && !('X-PUBLISHED-TTL' in cal.props),
    `calname=${cal?.props['X-WR-CALNAME']?.value} version=${cal?.props.VERSION?.value}`)
  const events = cal?.events ?? []
  const uids = events.map((e) => e.UID?.value)
  const wellFormed = events.every((e) => e.UID?.value && /^(session|deadline|task)-[0-9a-f-]+@bilimind$/.test(e.UID.value) && /^\d{8}T\d{6}Z$/.test(e.DTSTAMP?.value ?? '') && e.DTSTART?.value && e.SUMMARY?.value)
  check(`${label}: every VEVENT carries UID/DTSTAMP/DTSTART/SUMMARY in the @bilimind form`, Boolean(events.length) && wellFormed, `${events.length} events`)
  check(`${label}: UIDs are unique`, new Set(uids).size === uids.length)
  const expected = expectedFeedUids(bootstrap, subjectId)
  const missing = [...expected.keys()].filter((uid) => !uids.includes(uid))
  const extra = uids.filter((uid) => !expected.has(uid))
  check(`${label}: events equal the live data in scope (Class/Deadline/Plan)`, missing.length === 0 && extra.length === 0, `expected=${expected.size} got=${uids.length} missing=${missing.length} extra=${extra.length}`)
  const mismatched = events.filter((e) => {
    const want = expected.get(e.UID?.value)
    if (!want) return true
    const cat = (e.CATEGORIES?.value ?? '').split(',')[0]
    return e.SUMMARY?.value !== want.summary || cat !== want.category
  })
  check(`${label}: every event's SUMMARY and CATEGORIES match the live row`, mismatched.length === 0, mismatched.slice(0, 2).map((e) => e.SUMMARY?.value).join(' | '))
  return { parsed, events, uids }
}

const cleanRouteHeaders = (headers, disposition) => {
  const next = { ...headers, 'content-disposition': disposition }
  for (const name of ['transfer-encoding', 'connection', 'keep-alive', 'content-encoding']) delete next[name]
  return next
}

let browser, hostA, hostB
try {
  if (!skipped) {
    if (!existsSync(mainCjs) || !existsSync(join(spaDir, '200.html'))) {
      console.log('SKIP the built host or SPA is missing; run pnpm --filter @bilimind/web spa && build')
      skipped = true
    } else {
      browser = await launchBrowser()
      if (!browser) { console.log('SKIP no browser could be launched'); skipped = true }
    }
  }
  if (!skipped) {
    hostA = await startHost('a')
    const base = hostA.base
    const apiA = apiClient(base)
    const tokenA = await signInApi(base)
    apiA.setToken(tokenA)
    const boot0 = (await apiA.call('GET', '/companion/bootstrap')).json.data
    const subject = boot0.subjects.find((s) => s.title === 'Learning how to learn')
    if (!subject) throw new Error('the seeded sample course is missing')

    // Seed: a deadline, a filed task, an unfiled task, a second course with its own deadline, and an empty course.
    const deadline = (await apiA.call('POST', '/companion/deadlines', { body: { subject_id: subject.id, kind: 'quiz', title: 'M4 Quiz', due_at: wire(Date.now() + 86_400_000) } })).json.data
    const task = (await apiA.call('POST', '/companion/plan-tasks', { body: { id: uuid(), date: localDayKey(0), kind: 'own', title: 'M4 task', minutes: 15, subject_id: subject.id, position: 50 } })).json.data
    const orphan = (await apiA.call('POST', '/companion/plan-tasks', { body: { id: uuid(), date: localDayKey(0), kind: 'own', title: 'Unassigned task', minutes: 10, position: 51 } })).json.data
    const second = (await apiA.call('POST', '/companion/subjects', { body: { title: 'Second Course' } })).json.data
    const secondDeadline = (await apiA.call('POST', '/companion/deadlines', { body: { subject_id: second.id, kind: 'quiz', title: 'Second deadline', due_at: wire(Date.now() + 2 * 86_400_000) } })).json.data
    const empty = (await apiA.call('POST', '/companion/subjects', { body: { title: 'Empty Course' } })).json.data
    const boot = (await apiA.call('GET', '/companion/bootstrap')).json.data
    check('setup: seeded deadline, tasks, second course and empty course through the real API',
      Boolean(deadline?.id && task?.id && orphan?.id && second?.id && secondDeadline?.id && empty?.id))

    const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', acceptDownloads: true })
    const pageA = await contextA.newPage()
    // Records every Blob the SPA minted and every <a download> click, so a "download" is provably fetch -> Blob -> save.
    await pageA.addInitScript(() => {
      window.__bmBlobs = []
      const create = URL.createObjectURL.bind(URL)
      URL.createObjectURL = (blob) => {
        const url = create(blob)
        window.__bmBlobs.push({ url, size: blob.size, type: blob.type })
        return url
      }
      const anchorClick = HTMLAnchorElement.prototype.click
      HTMLAnchorElement.prototype.click = function () {
        if (this.download) window.__bmBlobs.push({ anchor: this.download, href: String(this.href).slice(0, 5) })
        return anchorClick.call(this)
      }
    })
    const external = []
    const pageErrors = []
    pageA.on('request', (request) => {
      const raw = request.url()
      if (raw.startsWith('data:') || raw.startsWith('blob:')) return
      try { if (new URL(raw).origin !== new URL(base).origin) external.push(raw) } catch { external.push(raw) }
    })
    pageA.on('pageerror', (error) => pageErrors.push(String(error)))

    await pageA.goto(`${base}/app`)
    await waitPath(pageA, '/login')
    await loginUi(pageA)
    await waitPath(pageA, '/app')
    await pageA.getByRole('heading', { name: /Good (morning|afternoon|evening)/ }).waitFor({ timeout: 20_000 })
    const uiToken = (await contextA.cookies()).find((c) => c.name === 'bilimind_token')?.value ?? ''
    check('setup: browser signed in and holds the bearer cookie', uiToken.length > 20, `cookie=${uiToken ? 'present' : 'missing'}`)

    const lastBlobs = (page) => page.evaluate(() => window.__bmBlobs.slice(-2))
    const toastText = (page) => page.locator('div[role="status"].fixed').allInnerTexts().then((parts) => parts.join('\n')).catch(() => '')
    const clearToasts = async (page) => {
      for (let i = 0; i < 6; i++) {
        const buttons = page.locator('div[role="status"].fixed button')
        if ((await buttons.count()) === 0) break
        await buttons.first().click({ timeout: 1000 }).catch(() => undefined)
        await page.waitForTimeout(250)
      }
    }
    const isBlobSave = async (page, name, bytes) => {
      const entries = await lastBlobs(page)
      return entries.some((e) => e.anchor === name && e.href === 'blob:')
        && entries.some((e) => typeof e.url === 'string' && e.url.startsWith('blob:') && e.size === bytes?.length)
    }
    const courseUrl = `${base}/app/courses/${subject.id}`
    let off = null

    await section('course-menu-and-offline', async () => {
      await pageA.goto(courseUrl)
      const actions = pageA.getByRole('button', { name: 'Course actions' }).first()
      await actions.waitFor({ timeout: 20_000 })
      await actions.click()
      await pageA.locator('[role=menuitem]').first().waitFor({ timeout: 10_000 })
      const courseMenu = (await pageA.locator('[role=menuitem]').allInnerTexts()).map((t) => t.split('\n')[0].trim())
      check('course page menu offers offline page and calendar (.ics) beside the course zip',
        courseMenu.includes('Download offline course page') && courseMenu.includes('Download calendar (.ics)') && courseMenu.includes('Download this course'),
        courseMenu.join(' | '))
      check('course menu order follows the official course export section (zip → offline → calendar → Archive)',
        courseMenu.indexOf('Download this course') >= 0
        && courseMenu.indexOf('Download offline course page') === courseMenu.indexOf('Download this course') + 1
        && courseMenu.indexOf('Download calendar (.ics)') === courseMenu.indexOf('Download this course') + 2
        && (courseMenu.indexOf('Archive') < 0 || courseMenu.indexOf('Archive') > courseMenu.indexOf('Download calendar (.ics)')))
      await pageA.keyboard.press('Escape')

      off = await downloadVia(pageA, (url, method) => url.includes('/api/companion/export/course-offline.html') && method === 'GET', () => clickMenuItem(pageA, actions, /Download offline course page/))
      const offReq = off.response?.request()
      const offHeaders = off.response?.headers() ?? {}
      const offBody = off.response ? await off.response.body().catch(() => null) : null
      check('AC-EXP-03 offline course page downloads from the course menu as a real file',
        Boolean(off.download && off.bytes) && off.name === 'Learning how to learn – offline.html' && off.bytes.length > 1_000_000,
        `${off.name ?? 'no download'} ${off.bytes?.length ?? 0}B`)
      check('offline download is fetch -> Blob -> save (blob: URL, <a download>, size matches)',
        Boolean(off.url?.startsWith('blob:')) && await isBlobSave(pageA, 'Learning how to learn – offline.html', off.bytes),
        `url=${String(off.url).slice(0, 32)} blobs=${JSON.stringify((await lastBlobs(pageA)).map((e) => e.anchor ?? e.size))}`)
      check('offline request uses the Bearer header (not the cookie) to the DEV-104 route',
        offReq?.headers().authorization === `Bearer ${uiToken}` && new URL(off.response?.url() ?? 'http://x').searchParams.get('subject_id') === subject.id,
        `auth=${offReq?.headers().authorization?.slice(0, 14)}…`)
      check('offline response headers match the contract and its body is complete (Content-Length == bytes == download)',
        off.response?.status() === 200
        && offHeaders['content-type'] === 'text/html; charset=utf-8'
        && offHeaders['content-disposition'] === `attachment; filename="Learning how to learn - offline.html"; filename*=UTF-8''Learning%20how%20to%20learn%20%E2%80%93%20offline.html`
        && offHeaders['cache-control'] === 'no-store' && offHeaders['x-content-type-options'] === 'nosniff'
        && offHeaders['content-length'] === String(off.bytes?.length)
        && Boolean(offBody) && offBody.length === off.bytes.length && sha256(offBody) === sha256(off.bytes),
        `ct=${offHeaders['content-type']} len=${offHeaders['content-length']} bytes=${off.bytes?.length}`)
      writeFileSync(join(dir, 'ui-downloaded-offline.html'), off.bytes ?? Buffer.alloc(0))

      const html = off.bytes ? off.bytes.toString('utf8') : ''
      const scriptJson = (text, id) => {
        const match = new RegExp(`<script[^>]*id="${id}"[^>]*>([\\s\\S]*?)<\\/script>`).exec(text)
        return match ? JSON.parse(match[1]) : null
      }
      const offlineCourse = html ? scriptJson(html, 'bm-course') : null
      const offlineAssets = html ? scriptJson(html, 'bm-assets') : null
      const detail = (await apiA.call('GET', `/courses/${subject.generated_course_id}`)).json.data
      const written = (detail?.nodes ?? []).filter((n) => n.status === 'ready')
      check('offline page embeds the live course title, lessons and blocks (no template placeholder left)',
        offlineCourse?.schema === 'bilimind.course/1' && offlineCourse?.title === subject.title
        && offlineCourse?.lessons?.length === written.length
        && offlineCourse.lessons.map((l) => l.title).join('|') === written.map((n) => n.title).join('|')
        && !html.includes('__BM_COURSE__') && /^<!doctype html>/i.test(html.trimStart()),
        `lessons=${offlineCourse?.lessons?.length}/${written.length} bytes=${html.length}`)
      let blocksMatch = Boolean(written.length)
      let questionsMatch = true
      for (const [i, node] of written.entries()) {
        const live = (await apiA.call('GET', `/nodes/${node.id}`)).json.data
        const lesson = offlineCourse?.lessons?.[i]
        if (!lesson || lesson.blocks.length !== live.blocks.length || lesson.blocks.map((b) => b.type).join('|') !== live.blocks.map((b) => b.type).join('|')) { blocksMatch = false; continue }
        for (const [j, block] of live.blocks.entries()) {
          if (block.type === 'explainer' && lesson.blocks[j].payload.markdown !== block.payload.markdown) blocksMatch = false
          if (block.type === 'key_points' && JSON.stringify(lesson.blocks[j].payload.points) !== JSON.stringify(block.payload.points)) blocksMatch = false
        }
        const quizIndex = live.blocks.findIndex((b) => live.assessments.some((a) => a.block_id === b.id))
        if (quizIndex >= 0) {
          const exported = lesson.blocks[quizIndex].assessments ?? []
          const liveQ = live.assessments.filter((a) => a.block_id === live.blocks[quizIndex].id)
          if (exported.length !== liveQ.length || exported.map((a) => a.prompt).join('|') !== liveQ.map((a) => a.prompt).join('|')) questionsMatch = false
        }
      }
      check('offline page lesson blocks and quiz prompts match /api/nodes row for row', blocksMatch && questionsMatch)
      const cards = (await apiA.call('GET', `/companion/cards?subject_id=${subject.id}`)).json.data ?? []
      const liveCards = cards.filter((c) => !c.suspended && !c.deleted_at).length
      check('offline page card receipt matches the live cards for the course', offlineCourse?.receipts?.cards === liveCards, `${offlineCourse?.receipts?.cards}/${liveCards}`)
      const assetFiles = existsSync(assetsDir) ? readdirSync(assetsDir).filter((n) => /^obj-[a-z0-9-]+\.webp$/i.test(n)).sort() : []
      const assetOk = assetFiles.length > 0 && assetFiles.every((name) => {
        const entry = offlineAssets?.[`img/${name}`]
        if (typeof entry !== 'string' || !entry.startsWith('data:image/webp;base64,')) return false
        const bytes = Buffer.from(entry.slice('data:image/webp;base64,'.length), 'base64')
        return sha256(bytes) === sha256(readFileSync(join(assetsDir, name)))
      })
      check('offline page inlines every obj-*.webp as a data URI with identical bytes', assetOk, `${assetFiles.length} assets`)
      check('offline page has no external script/link/img reference',
        !/<script[^>]+\bsrc=/i.test(html) && !/<link[^>]+\bhref=["'](?:https?:)?\/\//i.test(html) && !/<img[^>]+\bsrc=["'](?:https?:)?\/\//i.test(html))
    })

    let parsedCourse = { uids: [] }
    await section('course-calendar', async () => {
      await pageA.goto(courseUrl)
      const actions = pageA.getByRole('button', { name: 'Course actions' }).first()
      await actions.waitFor({ timeout: 20_000 })
      const calCourse = await downloadVia(pageA, (url, method) => url.includes('/api/companion/export/calendar.ics') && method === 'GET', () => clickMenuItem(pageA, actions, /Download calendar \(\.ics\)/))
      const calCourseReq = calCourse.response?.request()
      const calCourseHeaders = calCourse.response?.headers() ?? {}
      const calCourseBody = calCourse.response ? await calCourse.response.body().catch(() => null) : null
      check('AC-EXP-01/02 course menu downloads one course\'s calendar as a real .ics file',
        Boolean(calCourse.download && calCourse.bytes) && calCourse.name === 'Learning how to learn – calendar.ics'
        && calCourseHeaders['content-type'] === 'text/calendar; charset=utf-8',
        `${calCourse.name ?? 'no download'} ${calCourse.bytes?.length ?? 0}B`)
      check('calendar download is fetch -> Blob -> save and sends the Bearer header with subject_id',
        Boolean(calCourse.url?.startsWith('blob:')) && calCourseReq?.headers().authorization === `Bearer ${uiToken}`
        && new URL(calCourse.response?.url() ?? 'http://x').searchParams.get('subject_id') === subject.id
        && await isBlobSave(pageA, 'Learning how to learn – calendar.ics', calCourse.bytes))
      check('calendar response headers match the contract and its body is complete',
        calCourse.response?.status() === 200
        && calCourseHeaders['content-disposition'] === `attachment; filename="Learning how to learn - calendar.ics"; filename*=UTF-8''Learning%20how%20to%20learn%20%E2%80%93%20calendar.ics`
        && calCourseHeaders['cache-control'] === 'no-store' && calCourseHeaders['x-content-type-options'] === 'nosniff'
        && calCourseHeaders['content-length'] === String(calCourse.bytes?.length)
        && Boolean(calCourseBody) && calCourseBody.length === calCourse.bytes.length && sha256(calCourseBody) === sha256(calCourse.bytes),
        `disp=${calCourseHeaders['content-disposition']}`)
      parsedCourse = compareIcsToFeed('course .ics', calCourse.bytes?.toString('utf8') ?? '', boot, subject.id)
    })

    await section('deadlines-footer', async () => {
      await pageA.goto(courseUrl)
      const datesTab = pageA.getByRole('button', { name: /^Dates/ }).first()
      await datesTab.waitFor({ timeout: 20_000 })
      await datesTab.click()
      await pageA.getByText(/All dates, and grades so far/).first().click()
      await pageA.getByText(/Download these dates and grades/).waitFor({ timeout: 15_000 })
      const deadlinesMainText = await pageA.locator('main').innerText()
      check('the deadlines view shows the deadline that the exported .ics carries', deadlinesMainText.includes('M4 Quiz'))
      const footer = pageA.locator('p', { hasText: 'Download these dates and grades' }).first()
      const footerText = (await footer.innerText()).replace(/\s+/g, ' ').trim()
      const footerButtons = (await footer.getByRole('button').allInnerTexts()).map((t) => t.trim())
      check('deadlines footer keeps Spreadsheet and CSV and adds Calendar (.ics) after them',
        footerButtons.includes('Spreadsheet') && footerButtons.includes('CSV') && footerButtons.includes('Calendar (.ics)')
        && footerButtons.indexOf('Spreadsheet') < footerButtons.indexOf('CSV') && footerButtons.indexOf('CSV') < footerButtons.indexOf('Calendar (.ics)'),
        footerText)
      await shot(pageA, '30-dev106-deadlines-export-row')
      const deadlineIcs = await downloadVia(pageA, (url, method) => url.includes('/api/companion/export/calendar.ics') && method === 'GET', () => pageA.getByRole('button', { name: /^Calendar \(\.ics\)$/ }).first().click())
      const deadlineReq = deadlineIcs.response?.request()
      check('deadlines footer Calendar (.ics) requests the same course scope with Bearer and downloads the course calendar',
        Boolean(deadlineIcs.download && deadlineIcs.bytes) && deadlineIcs.name === 'Learning how to learn – calendar.ics'
        && new URL(deadlineIcs.response?.url() ?? 'http://x').searchParams.get('subject_id') === subject.id
        && deadlineReq?.headers().authorization === `Bearer ${uiToken}` && Boolean(deadlineIcs.url?.startsWith('blob:'))
        && await isBlobSave(pageA, 'Learning how to learn – calendar.ics', deadlineIcs.bytes))
      const deadlineParsed = parseIcs(deadlineIcs.bytes?.toString('utf8') ?? '')
      check('deadlines footer .ics carries the same events as the course menu .ics',
        JSON.stringify(deadlineParsed.calendar?.events?.map((e) => e.UID?.value).sort()) === JSON.stringify(parsedCourse.uids.slice().sort()),
        `${deadlineParsed.calendar?.events?.length} events`)
    })

    await section('tasks-view', async () => {
      await pageA.goto(`${base}/app/tasks`)
      const taskCalBtn = pageA.getByRole('button', { name: /^Calendar \(\.ics\)$/ }).first()
      await taskCalBtn.waitFor({ timeout: 20_000 })
      const tasksMainText = await pageA.locator('main').innerText()
      const taskFooter = pageA.locator('p', { hasText: 'Spreadsheet' }).filter({ hasText: 'CSV' }).last()
      const taskFooterButtons = (await taskFooter.getByRole('button').allInnerTexts()).map((t) => t.trim())
      check('tasks view shows the seeded task and keeps Spreadsheet and CSV beside Calendar (.ics)',
        /M4 task/.test(tasksMainText) && taskFooterButtons.includes('Spreadsheet') && taskFooterButtons.includes('CSV') && taskFooterButtons.includes('Calendar (.ics)')
        && taskFooterButtons.indexOf('Spreadsheet') < taskFooterButtons.indexOf('CSV') && taskFooterButtons.indexOf('CSV') < taskFooterButtons.indexOf('Calendar (.ics)'),
        taskFooterButtons.join(' | '))
      await shot(pageA, '31-dev106-tasks-export-row')
      const tasksIcs = await downloadVia(pageA, (url, method) => url.includes('/api/companion/export/calendar.ics') && method === 'GET', () => taskCalBtn.click())
      const tasksReq = tasksIcs.response?.request()
      const tasksIcsHeaders = tasksIcs.response?.headers() ?? {}
      check('tasks view Calendar (.ics) downloads the all-courses file with no subject scope and Bearer',
        Boolean(tasksIcs.download && tasksIcs.bytes) && tasksIcs.name === 'BiliMind – calendar.ics'
        && !new URL(tasksIcs.response?.url() ?? 'http://x').searchParams.has('subject_id')
        && !new URL(tasksIcs.response?.url() ?? 'http://x').searchParams.has('course_id')
        && tasksReq?.headers().authorization === `Bearer ${uiToken}` && Boolean(tasksIcs.url?.startsWith('blob:'))
        && tasksIcsHeaders['content-disposition'] === `attachment; filename="BiliMind - calendar.ics"; filename*=UTF-8''BiliMind%20%E2%80%93%20calendar.ics`
        && await isBlobSave(pageA, 'BiliMind – calendar.ics', tasksIcs.bytes),
        `${tasksIcs.name ?? 'no download'} ${tasksIcs.bytes?.length ?? 0}B`)
      const tasksParsed = compareIcsToFeed('all-courses .ics', tasksIcs.bytes?.toString('utf8') ?? '', boot, null)
      check('all-courses .ics includes the unfiled task and the second course, which the course scope leaves out',
        tasksParsed.uids.includes(`task-${orphan.id}@bilimind`) && tasksParsed.uids.includes(`deadline-${secondDeadline.id}@bilimind`)
        && !parsedCourse.uids.includes(`task-${orphan.id}@bilimind`) && !parsedCourse.uids.includes(`deadline-${secondDeadline.id}@bilimind`))
    })

    await section('shelf-menus', async () => {
      await pageA.goto(`${base}/app/courses`)
      const cardMore = pageA.getByRole('button', { name: 'More for Learning how to learn' }).first()
      await cardMore.waitFor({ timeout: 20_000 })
      await cardMore.click()
      await pageA.locator('[role=menuitem]').first().waitFor({ timeout: 10_000 })
      const shelfMenu = (await pageA.locator('[role=menuitem]').allInnerTexts()).map((t) => t.split('\n')[0].trim())
      check('shelf card menu offers the offline page and calendar (.ics)',
        shelfMenu.includes('Download offline course page') && shelfMenu.includes('Download calendar (.ics)'), shelfMenu.join(' | '))
      await shot(pageA, '29-dev106-shelf-course-menu')
      await pageA.keyboard.press('Escape')
      const shelfCal = await downloadVia(pageA, (url, method) => url.includes('/api/companion/export/calendar.ics') && method === 'GET', () => clickMenuItem(pageA, cardMore, /Download calendar \(\.ics\)/))
      check('shelf card menu downloads the course calendar',
        Boolean(shelfCal.download) && shelfCal.name === 'Learning how to learn – calendar.ics'
        && new URL(shelfCal.response?.url() ?? 'http://x').searchParams.get('subject_id') === subject.id
        && Boolean(shelfCal.url?.startsWith('blob:')))
      await pageA.getByRole('tab', { name: 'List' }).click()
      await pageA.waitForTimeout(400)
      const rowMore = pageA.getByRole('button', { name: 'More for Learning how to learn' }).first()
      await rowMore.waitFor({ timeout: 10_000 })
      await rowMore.click()
      await pageA.locator('[role=menuitem]').first().waitFor({ timeout: 10_000 })
      const rowMenu = (await pageA.locator('[role=menuitem]').allInnerTexts()).map((t) => t.split('\n')[0].trim())
      check('shelf list row menu offers the offline page and calendar (.ics)',
        rowMenu.includes('Download offline course page') && rowMenu.includes('Download calendar (.ics)'), rowMenu.join(' | '))
      await pageA.keyboard.press('Escape')
    })

    await section('filename-authority', async () => {
      await pageA.goto(courseUrl)
      const actions = pageA.getByRole('button', { name: 'Course actions' }).first()
      await actions.waitFor({ timeout: 20_000 })
      await pageA.route('**/api/companion/export/calendar.ics*', async (route) => {
        const response = await route.fetch()
        const body = await response.body()
        await route.fulfill({ status: 200, headers: cleanRouteHeaders(response.headers(), `attachment; filename="ASCII-FALLBACK.ics"; filename*=UTF-8''Custom%20%E2%80%93%20calendar.ics`), body })
      })
      const customName = await downloadVia(pageA, (url, method) => url.includes('/api/companion/export/calendar.ics') && method === 'GET', () => clickMenuItem(pageA, actions, /Download calendar \(\.ics\)/))
      await pageA.unroute('**/api/companion/export/calendar.ics*')
      check('filename* wins over the ASCII filename and the SPA fallback name', customName.name === 'Custom – calendar.ics', customName.name ?? 'no download')
      await pageA.route('**/api/companion/export/calendar.ics*', async (route) => {
        const response = await route.fetch()
        const body = await response.body()
        await route.fulfill({ status: 200, headers: cleanRouteHeaders(response.headers(), `attachment; filename="Fallback Name.ics"; filename*=UTF-8''%E0%A4%A`), body })
      })
      const malformedName = await downloadVia(pageA, (url, method) => url.includes('/api/companion/export/calendar.ics') && method === 'GET', () => clickMenuItem(pageA, actions, /Download calendar \(\.ics\)/))
      await pageA.unroute('**/api/companion/export/calendar.ics*')
      check('a malformed filename* falls back to the ASCII filename', malformedName.name === 'Fallback Name.ics', malformedName.name ?? 'no download')
      await pageA.route('**/api/companion/export/course-offline.html*', async (route) => {
        const response = await route.fetch()
        const body = await response.body()
        await route.fulfill({ status: 200, headers: cleanRouteHeaders(response.headers(), `attachment; filename="x.html"; filename*=UTF-8''..%2F..%2Fevil.html`), body })
      })
      const evilName = await downloadVia(pageA, (url, method) => url.includes('/api/companion/export/course-offline.html') && method === 'GET', () => clickMenuItem(pageA, actions, /Download offline course page/))
      await pageA.unroute('**/api/companion/export/course-offline.html*')
      const evilAnchor = (await lastBlobs(pageA)).find((e) => e.anchor)?.anchor ?? ''
      check('path separators in filename* are cleaned out of the saved name',
        Boolean(evilName.name) && !/[\\/]/.test(evilName.name) && !evilName.name.startsWith('..') && evilName.name.endsWith('evil.html')
        && (evilAnchor === '..-..-evil.html' || evilName.name === '..-..-evil.html'),
        `anchor=${evilAnchor} saved=${evilName.name ?? 'no download'}`)
    })

    await section('bearer-and-progress', async () => {
      const noAuth = await apiA.call('GET', '/companion/export/calendar.ics', { tok: '' })
      const badAuth = await apiA.call('GET', '/companion/export/calendar.ics', { tok: 'bogus-token' })
      check('export endpoints answer 401 without a valid Bearer',
        noAuth.status === 401 && badAuth.status === 401 && noAuth.json?.message === 'Sign in to continue.' && noAuth.headers.get('www-authenticate') === 'Bearer')
      const cookieOnly = await pageA.evaluate(async () => {
        const res = await fetch('/api/companion/export/calendar.ics', { credentials: 'include' })
        return { status: res.status, body: await res.json().catch(() => null), www: res.headers.get('www-authenticate') }
      })
      check('the session cookie alone is refused on the export route (Bearer required)', cookieOnly.status === 401 && cookieOnly.www === 'Bearer')

      await pageA.goto(courseUrl)
      const actions = pageA.getByRole('button', { name: 'Course actions' }).first()
      await actions.waitFor({ timeout: 20_000 })
      await pageA.route('**/api/companion/export/course-offline.html*', async (route) => { await new Promise((r) => setTimeout(r, 1200)); await route.continue() })
      const slowPending = downloadVia(pageA, (url, method) => url.includes('/api/companion/export/course-offline.html') && method === 'GET', () => clickMenuItem(pageA, actions, /Download offline course page/), 60_000)
      const progressSeen = await pageA.getByText(/Getting .* ready/).first().waitFor({ timeout: 6000 }).then(() => true).catch(() => false)
      const progressText = await toastText(pageA)
      const slowOff = await slowPending
      await pageA.unroute('**/api/companion/export/course-offline.html*')
      const progressGone = await pageA.getByText(/Getting .* ready/).first().waitFor({ timeout: 4000 }).then(() => false).catch(() => true)
      check('a slow host export shows the "Getting … ready" progress toast and dismisses it on success',
        progressSeen && /Getting Learning how to learn – offline\.html ready/.test(progressText) && progressGone && Boolean(slowOff.download) && slowOff.name === 'Learning how to learn – offline.html',
        `seen=${progressSeen} gone=${progressGone} toast=${progressText.replace(/\s+/g, ' ').slice(0, 80)}`)
    })

    await section('refusals', async () => {
      const noDownload = async (action, waitMs = 1800) => {
        const pending = pageA.waitForEvent('download', { timeout: waitMs }).catch(() => null)
        await action()
        return pending
      }

      // (1) real 422 course_empty on an empty course
      await pageA.goto(`${base}/app/courses/${empty.id}`)
      const emptyActions = pageA.getByRole('button', { name: 'Course actions' }).first()
      await emptyActions.waitFor({ timeout: 20_000 })
      const emptyDl = await noDownload(() => clickMenuItem(pageA, emptyActions, /Download offline course page/))
      await pageA.getByText('This course has no written lessons to export yet.').first().waitFor({ timeout: 10_000 }).catch(() => undefined)
      const emptyToast = await toastText(pageA)
      check('AC-EXP-08 a real 422 course_empty shows the host message and hint, and leaves no file',
        emptyToast.includes('This course has no written lessons to export yet.') && emptyToast.includes('Write or generate at least one lesson in this course, then export again.')
        && emptyToast.includes("Couldn't make Empty Course – offline.html") && (await emptyDl) === null,
        emptyToast.replace(/\s+/g, ' ').slice(0, 140))
      await shot(pageA, '32-dev106-offline-course-empty-toast')
      await clearToasts(pageA)

      // (2) real 404: delete the course under the open page, then export
      await apiA.call('DELETE', `/companion/subjects/${empty.id}`)
      await pageA.keyboard.press('Escape').catch(() => undefined)
      const goneDl = await noDownload(() => clickMenuItem(pageA, emptyActions, /Download offline course page/))
      await pageA.getByText('Course not found.').first().waitFor({ timeout: 10_000 }).catch(() => undefined)
      const goneToast = await toastText(pageA)
      check('AC-EXP-08 a real 404 course_not_found shows the host message, and leaves no file',
        goneToast.includes('Course not found.') && (await goneDl) === null, goneToast.replace(/\s+/g, ' ').slice(0, 120))
      await shot(pageA, '33-dev106-offline-404-toast')
      await clearToasts(pageA)

      // (3) 422 invalid_request: the UI renders the host's own refusal; retry succeeds once it clears
      const invalidMissing = await apiA.call('GET', '/companion/export/course-offline.html')
      const invalidMismatch = await apiA.call('GET', `/companion/export/course-offline.html?subject_id=${subject.id}&course_id=${uuid()}`)
      check('the DEV-104 endpoint refuses missing / mismatched subject ids with 422 invalid_request',
        invalidMissing.status === 422 && invalidMissing.json?.code === 'invalid_request' && invalidMissing.json?.message === 'subject_id is required.' && invalidMissing.json?.retryable === false && Boolean(invalidMissing.json?.errors?.subject_id)
        && invalidMismatch.status === 422 && invalidMismatch.json?.message === 'course_id and subject_id must match.' && invalidMismatch.json?.retryable === false)
      await pageA.goto(courseUrl)
      const actions = pageA.getByRole('button', { name: 'Course actions' }).first()
      await actions.waitFor({ timeout: 20_000 })
      await pageA.route('**/api/companion/export/course-offline.html*', (route) => route.fulfill({ status: 422, contentType: 'application/json; charset=utf-8', body: JSON.stringify(invalidMissing.json) }))
      const invalidDl = await noDownload(() => clickMenuItem(pageA, actions, /Download offline course page/))
      await pageA.getByText('subject_id is required.').first().waitFor({ timeout: 10_000 }).catch(() => undefined)
      const invalidToast = await toastText(pageA)
      const invalidBlocked = invalidToast.includes('subject_id is required.') && invalidToast.includes("Couldn't make Learning how to learn – offline.html") && (await invalidDl) === null
      await pageA.unroute('**/api/companion/export/course-offline.html*')
      await shot(pageA, '34-dev106-offline-invalid-request-toast')
      await clearToasts(pageA)
      const retried = await downloadVia(pageA, (url, method) => url.includes('/api/companion/export/course-offline.html') && method === 'GET', () => clickMenuItem(pageA, actions, /Download offline course page/))
      check('AC-EXP-08 a 422 invalid_request shows the host message and the export can be retried to success',
        invalidBlocked && Boolean(retried.download) && retried.name === 'Learning how to learn – offline.html' && retried.bytes?.length === off?.bytes?.length,
        `toast=${invalidToast.replace(/\s+/g, ' ').slice(0, 100)} retried=${retried.name ?? 'no download'}`)

      // (4) real 503 export_unavailable on a host with no player template
      hostB = await startHost('b', { BILIMIND_TEMPLATE: join(dir, 'missing-player.html') })
      const apiB = apiClient(hostB.base)
      apiB.setToken(await signInApi(hostB.base))
      const bootB = (await apiB.call('GET', '/companion/bootstrap')).json.data
      const subjectB = bootB.subjects.find((s) => s.title === 'Learning how to learn')
      const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', acceptDownloads: true })
      const pageB = await contextB.newPage()
      await pageB.goto(`${hostB.base}/app`)
      await waitPath(pageB, '/login')
      await loginUi(pageB)
      await waitPath(pageB, '/app')
      await pageB.goto(`${hostB.base}/app/courses/${subjectB.id}`)
      const actionsB = pageB.getByRole('button', { name: 'Course actions' }).first()
      await actionsB.waitFor({ timeout: 20_000 })
      const dlB = pageB.waitForEvent('download', { timeout: 1800 }).catch(() => null)
      await clickMenuItem(pageB, actionsB, /Download offline course page/)
      await pageB.getByText('The offline course player is not installed on this server.').first().waitFor({ timeout: 10_000 }).catch(() => undefined)
      const toastB = await toastText(pageB)
      check('AC-EXP-08 a real 503 export_unavailable shows the host message and hint, and leaves no file',
        toastB.includes('The offline course player is not installed on this server.') && toastB.includes('Set BILIMIND_TEMPLATE and BILIMIND_ASSETS to a built player, or reinstall the image.') && (await dlB) === null,
        toastB.replace(/\s+/g, ' ').slice(0, 160))
      await shot(pageB, '35-dev106-offline-503-toast')
      const calB = await downloadVia(pageB, (url, method) => url.includes('/api/companion/export/calendar.ics') && method === 'GET', () => clickMenuItem(pageB, actionsB, /Download calendar \(\.ics\)/))
      check('on the same 503 host the calendar export still downloads (template failure is offline-only)',
        Boolean(calB.download) && calB.name === 'Learning how to learn – calendar.ics')
      await contextB.close()
      await stopHost(hostB)
      hostB = null
    })

    await section('viewports', async () => {
      const viewportChecks = async (page, label, { phone = false, sheet = false } = {}) => {
        await page.goto(courseUrl)
        const menuBtn = page.getByRole('button', { name: 'Course actions' }).first()
        await menuBtn.waitFor({ timeout: 20_000 })
        const overflowCourse = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
        await menuBtn.click()
        let entries
        if (sheet || phone) {
          const offlineBtn = page.getByRole('button', { name: 'Download offline course page', exact: true }).first()
          const calBtn = page.getByRole('button', { name: 'Download calendar (.ics)', exact: true }).first()
          await offlineBtn.waitFor({ timeout: 10_000 })
          await calBtn.waitFor({ timeout: 10_000 })
          entries = [await offlineBtn.isVisible(), await calBtn.isVisible()]
          if (phone) {
            await shot(page, '38-dev106-phone-course-menu')
            const phoneOff = await downloadVia(page, (url, method) => url.includes('/api/companion/export/course-offline.html') && method === 'GET', () => offlineBtn.click())
            check('AC-EXP-09 phone browser downloads the offline course page from the course sheet',
              Boolean(phoneOff.download && phoneOff.bytes) && phoneOff.name === 'Learning how to learn – offline.html' && phoneOff.bytes.length === off?.bytes?.length,
              `${phoneOff.name ?? 'no download'} ${phoneOff.bytes?.length ?? 0}B`)
          }
          await page.goto(courseUrl)
        } else {
          await page.locator('[role=menuitem]').first().waitFor({ timeout: 10_000 })
          const items = (await page.getByRole('menuitem').allInnerTexts()).map((t) => t.split('\n')[0].trim())
          entries = [items.includes('Download offline course page'), items.includes('Download calendar (.ics)')]
          await page.keyboard.press('Escape')
        }
        check(`${label}: course menu exposes offline page and calendar (.ics)`, entries[0] && entries[1], JSON.stringify(entries))
        const dates = page.getByRole('button', { name: /^Dates/ }).first()
        await dates.waitFor({ timeout: 20_000 })
        await dates.click()
        await page.getByText(/All dates, and grades so far/).first().click()
        await page.getByText(/Download these dates and grades/).waitFor({ timeout: 15_000 })
        const dlFooter = page.locator('p', { hasText: 'Download these dates and grades' }).first()
        const dlButtons = (await dlFooter.getByRole('button').allInnerTexts()).map((t) => t.trim())
        const overflowDeadlines = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
        const footerOverflow = await dlFooter.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
        check(`${label}: deadlines footer shows Spreadsheet, CSV and Calendar (.ics) without overflowing`,
          dlButtons.includes('Spreadsheet') && dlButtons.includes('CSV') && dlButtons.includes('Calendar (.ics)') && !footerOverflow && !overflowDeadlines,
          `buttons=${dlButtons.join('|')} footerOverflow=${footerOverflow} pageOverflow=${overflowDeadlines}`)
        await page.goto(`${base}/app/tasks`)
        const tBtn = page.getByRole('button', { name: /^Calendar \(\.ics\)$/ }).first()
        await tBtn.waitFor({ timeout: 20_000 })
        const tFooter = page.locator('p', { hasText: 'Spreadsheet' }).filter({ hasText: 'CSV' }).last()
        const tButtons = (await tFooter.getByRole('button').allInnerTexts()).map((t) => t.trim())
        const overflowTasks = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
        const tFooterOverflow = await tFooter.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
        check(`${label}: tasks footer shows Spreadsheet, CSV and Calendar (.ics) without overflowing`,
          tButtons.includes('Spreadsheet') && tButtons.includes('CSV') && tButtons.includes('Calendar (.ics)') && !tFooterOverflow && !overflowTasks,
          `buttons=${tButtons.join('|')} footerOverflow=${tFooterOverflow} pageOverflow=${overflowTasks}`)
        check(`${label}: course page has no horizontal overflow`, !overflowCourse)
      }
      await viewportChecks(pageA, 'desktop')

      const storageState = await contextA.storageState()
      const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', storageState, acceptDownloads: true })
      const phonePage = await phoneContext.newPage()
      const phoneErrors = []
      phonePage.on('pageerror', (error) => phoneErrors.push(String(error)))
      await viewportChecks(phonePage, 'phone', { phone: true })
      check('phone: no uncaught page errors', phoneErrors.length === 0, phoneErrors.slice(0, 2).join(' | '))
      await phoneContext.close()

      const tabletContext = await browser.newContext({ viewport: { width: 768, height: 1024 }, locale: 'en-US', storageState, acceptDownloads: true })
      const tabletPage = await tabletContext.newPage()
      await viewportChecks(tabletPage, 'tablet', { sheet: true })
      await tabletContext.close()
    })

    await section('401-redirect', async () => {
      const contextAuth = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', acceptDownloads: true })
      const pageAuth = await contextAuth.newPage()
      const export401 = []
      pageAuth.on('response', (response) => {
        if (response.status() === 401 && response.url().includes('/api/companion/export/')) export401.push(response.url())
      })
      await pageAuth.goto(`${base}/app`)
      await waitPath(pageAuth, '/login')
      await loginUi(pageAuth)
      await waitPath(pageAuth, '/app')
      const authToken = (await contextAuth.cookies()).find((c) => c.name === 'bilimind_token')?.value ?? ''
      await pageAuth.goto(courseUrl)
      const authActions = pageAuth.getByRole('button', { name: 'Course actions' }).first()
      await authActions.waitFor({ timeout: 20_000 })
      const logout = await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { authorization: `Bearer ${authToken}` } })
      check('setup: the test session was revoked server-side', logout.status === 204)
      const authDl = pageAuth.waitForEvent('download', { timeout: 1800 }).catch(() => null)
      const redirectPromise = pageAuth.waitForURL((url) => url.pathname === '/login', { timeout: 15_000 }).then(() => true).catch(() => false)
      await clickMenuItem(pageAuth, authActions, /Download offline course page/).catch(() => undefined)
      const redirected = await redirectPromise
      const authUrl = new URL(pageAuth.url())
      await shot(pageAuth, '36-dev106-401-login-redirect')
      check('AC-EXP-08 a 401 on the export clears the session, redirects to /login with next, and leaves no file',
        redirected && export401.length > 0 && authUrl.pathname === '/login' && authUrl.searchParams.get('next') === `/app/courses/${subject.id}` && (await authDl) === null,
        `${authUrl.pathname}${authUrl.search} export401=${export401.length} download=${Boolean(await authDl)}`)
      await contextAuth.close()
    })

    check('no external requests were made during the UI probe', external.length === 0, external.slice(0, 3).join(' '))
    check('no uncaught page errors during the UI probe', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '))
    await contextA.close()

    await section('offline-file', async () => {
      await stopHost(hostA)
      hostA = null
      let down = false
      try { await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1500) }) } catch { down = true }
      check('the self-hosted server is stopped before opening the offline file', down)
      const offlineFile = join(dir, 'ui-downloaded-offline.html')
      const fileContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US' })
      const filePage = await fileContext.newPage()
      const fileRequests = []
      const fileErrors = []
      filePage.on('request', (request) => {
        const raw = request.url()
        if (!raw.startsWith('file:') && !raw.startsWith('data:') && !raw.startsWith('blob:')) fileRequests.push(raw)
      })
      filePage.on('pageerror', (error) => fileErrors.push(String(error)))
      filePage.on('console', (message) => { if (message.type() === 'error') fileErrors.push(`console: ${message.text()}`) })
      await filePage.goto(`${pathToFileURL(offlineFile).href}#/`, { waitUntil: 'load' })
      await filePage.waitForSelector('#bm-title', { timeout: 10_000 })
      const fileTitle = (await filePage.locator('#bm-title').innerText()).replace(/\s+/g, ' ').trim()
      check('AC-EXP-03 the offline page downloaded through the UI opens from file:// with the host stopped and shows the course title',
        fileTitle.toLowerCase() === subject.title.toLowerCase(), fileTitle)
      check('AC-EXP-03 the path renders and navigates, and the inlined hero image loads',
        (await filePage.locator('.p-topic').count()) > 0
        && await filePage.locator('img.obj').first().evaluate((img) => img.complete && img.naturalWidth > 0),
        `${await filePage.locator('.p-topic').count()} topics`)
      await filePage.locator('[data-cta]').first().click()
      await filePage.waitForSelector('[data-view="lesson"]', { timeout: 10_000 })
      await filePage.waitForTimeout(800)
      const lessonTitle = (await filePage.locator('#l-title').innerText()).replace(/\s+/g, ' ').trim()
      const blockCount = await filePage.locator('[data-frame]').count()
      check('AC-EXP-03 the lesson opens inside the file and its blocks render',
        lessonTitle.length > 0 && blockCount > 0, `${lessonTitle} blocks=${blockCount}`)
      const diagramTag = await filePage.locator('.blk-dgm .tag').first().innerText().catch(() => '')
      check('AC-EXP-03 a diagram without a pre-rendered SVG shows the offline text version', diagramTag === 'Text version', diagramTag)
      const question = filePage.locator('.q').first()
      await question.scrollIntoViewIfNeeded()
      await question.locator('.opt').nth(2).click()
      await question.locator('button.btn.ink', { hasText: 'Check' }).click()
      await question.locator('.verdict').waitFor({ timeout: 5000 })
      const verdict = (await question.locator('.verdict').innerText()).trim()
      check('AC-EXP-03 a quiz item grades Correct offline, and progress is kept in localStorage',
        verdict === 'Correct' && await filePage.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('bm:c-'))), verdict)
      await filePage.reload({ waitUntil: 'load' })
      await filePage.waitForTimeout(500)
      await filePage.locator('[data-view="lesson"]').first().waitFor({ timeout: 10_000 }).catch(() => undefined)
      check('AC-EXP-03 progress survives a reload of the offline file',
        await filePage.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('bm:c-'))))
      check('AC-EXP-03 zero network requests from the offline file', fileRequests.length === 0, fileRequests.slice(0, 5).join(', '))
      check('AC-EXP-03 no console or page errors from the offline file', fileErrors.length === 0, fileErrors.slice(0, 3).join(' | '))
      await shot(filePage, '37-dev106-offline-file-open')
      await fileContext.close()
    })
  }
} catch (error) {
  failed++
  console.log(`FAIL probe run threw: ${error instanceof Error ? (error.stack || error.message) : String(error)}`)
} finally {
  if (browser) await Promise.race([browser.close().catch(() => undefined), new Promise((r) => setTimeout(r, 5000))])
  await stopHost(hostA).catch(() => undefined)
  await stopHost(hostB).catch(() => undefined)
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* temp dir */ }
}

if (skipped) {
  if (strict) { console.log('m4b-export-ui-probe: FAIL browser run was skipped in strict mode'); process.exit(1) }
  console.log('m4b-export-ui-probe: skipped (no browser run)')
  process.exit(0)
}
console.log(failed ? `m4b-export-ui-probe: ${failed} check(s) failed` : 'm4b-export-ui-probe: all checks passed')
process.exit(failed ? 1 : 0)
