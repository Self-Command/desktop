// Final delivery acceptance end-to-end flow (AC-DEL-07 and the delivery-side cross-cut of AC-DEL-08):
// on a desktop (1440x900) and a phone (390x844) browser, a user completes one whole flow on the built
// web host with a local OpenAI-compatible fake provider (no spend, no external network):
//   login -> create a course -> study a lesson -> check -> review -> write a note -> draw on a board
//   -> add a task -> see the calendar -> search -> export the note + download a full backup.
// Runs the real apps/web/dist/main.cjs with the built SPA and a real Chromium browser.
//
// Prerequisites (same as the CI web smoke job):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-final-del.mjs
// Screenshots land in docs/qa/final-evidence/del07/ (override with FINAL_DEL_EVIDENCE_DIR).
// Under CI (CI=true) or with BILIMIND_E2E_STRICT=1, a skipped browser run fails instead of passing silently.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fakeProvider, inPieces } from '../../companion/test/fake-provider.ts'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const repo = resolve(webDir, '..', '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')
const evidenceDir = process.env.FINAL_DEL_EVIDENCE_DIR || join(repo, 'docs', 'qa', 'final-evidence', 'del07')
const PASSWORD = 'final flow e2e password 2026!'
const FAKE_KEY = `sk-${'f'.repeat(24)}`
const dir = mkdtempSync(join(tmpdir(), 'bm-web-final-del-'))
const hostsLog = join(dir, 'hosts.log')
mkdirSync(evidenceDir, { recursive: true })

const strict = process.env.BILIMIND_E2E_STRICT === '1' || process.env.CI === 'true'
let failed = 0
let passed = 0
function check(name, ok, extra = '') {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? `  ${extra}` : ''}`)
}

const requireFromCompanion = createRequire(join(webDir, '..', 'companion', 'package.json'))
const Y = requireFromCompanion('yjs')
let chromium
try {
  ;({ chromium } = requireFromCompanion('playwright-core'))
} catch (error) {
  console.log(`SKIP playwright-core is not installed: ${error instanceof Error ? error.message : error}`)
}

async function launchBrowser() {
  const attempts = [{ channel: 'chrome' }, { channel: 'msedge' }, {}]
  const errors = []
  for (const options of attempts) {
    try {
      return await chromium.launch({ headless: true, args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'], ...options })
    } catch (error) { errors.push(`${options.channel ?? 'chromium'}: ${error instanceof Error ? error.message.split('\n')[0] : error}`) }
  }
  console.log(`SKIP no browser could be launched (${errors.join(' | ')})`)
  return null
}

/* ---------- fake provider (the same deterministic shapes the slice suites use) ---------- */

const LESSON = { blocks: [
  { type: 'explainer', payload: { markdown: 'Essere pairs with verbs of motion.' } },
  { type: 'key_points', payload: { points: ['Essere takes motion verbs', 'Avere takes most others'] } },
  { type: 'example', payload: { title: 'Andare', markdown: 'Sono andato a Roma - I went to Rome.' } },
  { type: 'analogy', payload: { markdown: 'Essere is a mirror.', breaks_down_when: 'Avere verbs do not mirror.' } },
] }
const CHECK_POOL = [
  { kind: 'recall', prompt: 'Which helper does andare take?', expected: 'Essere, because andare is a motion verb.', rubric: ['says essere', 'mentions motion verbs'] },
  { kind: 'apply', prompt: 'Fill in: Io ____ andato a Roma.', expected: 'sono, agreed with the subject.', rubric: ['says sono'] },
]

const provider = await fakeProvider((body) => {
  const system = String(body.messages?.[0]?.content ?? '')
  const user = String(body.messages?.at(-1)?.content ?? '')
  if (system.includes('You turn what a learner gives you')) {
    const who = user.match(/want (\w+) Italian/) ?.[1] ?? 'Flow'
    const proposal = {
      title: `${who} Italian`, kind: 'self', summary: 'You will order food in Italian.',
      finish: { kind: 'date', label: 'A2', date: null }, minutes_per_week: 150,
      units: [{ title: 'Basics', topics: [
        { title: `${who} past tense`, summary: 'Past tense with essere.' },
        { title: `${who} ordering food`, summary: 'At the table.' },
      ] }],
      deadlines: [],
    }
    return { pieces: inPieces(JSON.stringify(proposal), 120) }
  }
  if (system.includes('You classify one lesson')) return { pieces: [JSON.stringify({ archetype: 'conceptual' })] }
  if (user.includes('ARCHETYPE:')) return { pieces: inPieces(JSON.stringify(LESSON), 120) }
  if (system.startsWith('You write a check for one learner')) {
    const topics = [...user.matchAll(/^(T\d+) · (.+?) · .+? · ask (\d+)\s*$/gm)].map((m) => ({ alias: m[1], title: m[2].trim(), count: Number(m[3]) }))
    const questions = []
    for (const t of topics) {
      for (let i = 0; i < t.count; i++) {
        const q = CHECK_POOL[i % CHECK_POOL.length]
        questions.push({ topic: t.alias, kind: q.kind, prompt: q.prompt, expected: q.expected, rubric: q.rubric, source: null })
      }
    }
    return { pieces: inPieces(JSON.stringify({ questions }), 60) }
  }
  if (system.startsWith('You mark one answer a learner gave from memory')) {
    const points = [...user.matchAll(/^\d+\.\s+.+$/gm)].length || 1
    return { pieces: inPieces(JSON.stringify({ points: Array.from({ length: points }, (_, i) => ({ point: i + 1, verdict: 'met' })), feedback: 'You said it clearly.', tempting: '' }), 48) }
  }
  if (system.includes('You are BiliMind')) return { pieces: inPieces('Memory sticks when you retrieve it.', 12), delayMs: 5 }
  return { pieces: ['Ok.'] }
})

/* ---------- host with a provider redirect shim that also logs every host it tries to reach ---------- */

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
      BILIMIND_LLM_TIMEOUT_MS: '15000',
      BILIMIND_QA_PROVIDER_URL: provider.url,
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

const uuid = () => crypto.randomUUID()
const hoursAgo = (h) => new Date(Date.now() - h * 3_600_000).toISOString().replace(/\.\d+Z$/, '+00:00')
const wireTime = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, '+00:00')
const b64d = (s) => new Uint8Array(Buffer.from(s, 'base64'))

async function until(fn, timeout = 15_000, every = 150) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    const value = await fn()
    if (value) return value
    await new Promise((r) => setTimeout(r, every))
  }
  throw new Error('condition timed out')
}

let browser
let base = ''
let host
let skipped = !chromium

try {
  if (!skipped) {
    host = await startHost()
    base = host.base
    browser = await launchBrowser()
    if (!browser) skipped = true
  }
  if (!skipped) {
    const probe = await fetch(`${base}/api/health`)
    check('host is healthy', probe.status === 200)

    /* ---------- one full flow, run once on desktop and once on a phone ---------- */

    const runFlow = async ({ label, who, viewport }) => {
      const external = []
      const pageErrors = []
      const consoleErrors = []
      const failedResponses = []
      const context = await browser.newContext({ viewport, locale: 'en-US', acceptDownloads: true })
      const page = await context.newPage()
      page.setDefaultTimeout(25_000)
      page.on('request', (request) => {
        const raw = request.url()
        if (raw.startsWith('data:') || raw.startsWith('blob:')) return
        try { if (new URL(raw).origin !== new URL(base).origin) external.push(raw) } catch { external.push(raw) }
      })
      page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 200)))
      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)) })
      page.on('response', (response) => { if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.request().method()} ${response.url().replace(base, '')}`) })
      const shot = async (name, fullPage = false) => {
        await page.screenshot({ path: join(evidenceDir, `${label}-${name}.png`), fullPage, animations: 'disabled' }).catch(() => undefined)
      }
      const waitText = async (text, timeout = 25_000) => {
        try {
          await page.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor({ timeout })
        } catch (error) {
          const body = await page.locator('body').innerText().catch(() => '')
          console.log(`INFO [${label}] waiting for "${text}" timed out at ${page.url().replace(base, '')}; body=${body.replace(/\s+/g, ' ').slice(-500)}`)
          throw error
        }
      }
      const waitPath = (pathname, timeout = 20_000) => page.waitForURL((url) => url.pathname === pathname, { timeout })
      const settle = async () => { await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => undefined) }

      await page.goto(`${base}/login`)
      await page.getByRole('textbox', { name: /password/i }).fill(PASSWORD)
      await page.getByRole('button', { name: /^sign in$/i }).click()
      await waitPath('/app')
      await page.waitForFunction(() => !document.body.innerText.includes('Loading today'), null, { timeout: 25_000 }).catch(() => undefined)
      const token = (await context.cookies()).find((c) => c.name === 'bilimind_token')?.value ?? ''
      check(`[${label}] login lands on Today`, new URL(page.url()).pathname === '/app' && token.length > 0)
      await shot('01-today')
      const api = async (method, path, body) => {
        const res = await fetch(`${base}/api${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
        const text = await res.text()
        let json = null
        try { json = text ? JSON.parse(text) : null } catch { /* not json */ }
        return { status: res.status, json, text }
      }
      const cred = await api('POST', '/credentials', { provider: 'deepseek', key: FAKE_KEY })
      check(`[${label}] configured the local test provider key`, cred.status === 201)
      await api('DELETE', '/companion/samples')
      await page.reload()
      await page.waitForFunction(() => !document.body.innerText.includes('Loading today'), null, { timeout: 25_000 }).catch(() => undefined)

      // 1. Create a course through the chat draft and confirm it.
      await page.goto(`${base}/app/chat?intent=course`)
      const composer = page.locator('textarea[aria-label="Ask Bili"], textarea[aria-label="What do you want to learn?"]').first()
      await composer.waitFor({ timeout: 20_000 })
      await composer.fill(`I am a beginner and want ${who} Italian in 3 months, 150 minutes a week`)
      await composer.press('Enter')
      const draft = page.getByRole('region', { name: `Course draft: ${who} Italian` }).first()
      await draft.waitFor({ timeout: 30_000 })
      const createCourse = page.getByRole('button', { name: /^Create course/ })
      await createCourse.waitFor({ timeout: 30_000 })
      await shot('02-course-draft')
      await createCourse.click()
      await waitText('Course created', 30_000)
      const subjects = (await api('GET', '/companion/subjects')).json.data
      const subject = subjects.find((s) => s.title === `${who} Italian`)
      check(`[${label}] created a course from the chat draft`, Boolean(subject))
      if (!subject) throw new Error(`course ${who} Italian was not created`)

      // Seed the supporting rows (bridge + past classes + deadline + one due card) as API setup,
      // then drive every learning step through the UI.
      const topics = (await api('GET', '/companion/topics')).json.data.filter((t) => t.subject_id === subject.id)
      const topic1 = topics.find((t) => t.title === `${who} past tense`)
      const topic2 = topics.find((t) => t.title === `${who} ordering food`)
      if (!topic1 || !topic2) throw new Error(`topics missing: ${topics.map((t) => t.title).join(',')}`)
      const bridge1 = (await api('POST', `/companion/topics/${topic1.id}/lesson`)).json.data
      await api('POST', `/companion/topics/${topic2.id}/lesson`)
      const node1 = bridge1.node_id
      await api('POST', '/companion/deadlines', { subject_id: subject.id, kind: 'quiz', title: `${who} Quiz`, due_at: wireTime(Date.now() + 2 * 86_400_000), weight_pct: 30, topic_ids: [topic1.id, topic2.id] })
      await api('POST', '/companion/sessions', { id: uuid(), subject_id: subject.id, topic_id: topic1.id, title: `${who} lecture past tense`, starts_at: hoursAgo(52), ends_at: hoursAgo(50) })
      await api('POST', '/companion/sessions', { id: uuid(), subject_id: subject.id, topic_id: topic2.id, title: `${who} lecture ordering food`, starts_at: hoursAgo(51), ends_at: hoursAgo(49) })
      await api('POST', '/companion/cards', { id: uuid(), subject_id: subject.id, topic_id: topic2.id, front: `${who} card front`, back: `${who} card back`, due_at: hoursAgo(2) })

      // 2. Study a lesson: generate it and read it. (Marking it complete comes after the check: a completed
      // lesson counts as study today, which would make the cold check open tomorrow.)
      await page.goto(`${base}/app/courses/${subject.id}?open=lesson:${node1}`)
      const writeBtn = page.getByRole('button', { name: 'Write this lesson' })
      await writeBtn.waitFor({ timeout: 20_000 })
      await writeBtn.click()
      await waitText('Essere pairs with verbs of motion.', 40_000)
      await shot('03-lesson')

      // 3. Take a check: 4 questions for the two studied topics, answered and marked.
      await page.goto(`${base}/app/check?subject=${subject.id}`)
      await waitText('4 questions', 25_000)
      await page.getByRole('button', { name: 'Start', exact: true }).click()
      const heading = () => page.locator('main h1').filter({ visible: true }).first()
      await heading().waitFor({ timeout: 25_000 })
      const field = () => page.locator('textarea[placeholder="Your answer"]').filter({ visible: true }).first()
      const sure = () => page.getByRole('group', { name: 'How sure are you?' }).filter({ visible: true }).getByRole('button').first()
      for (let i = 0; i < 4; i++) {
        await field().waitFor({ timeout: 20_000 })
        await field().fill('Essere, because andare is a motion verb.')
        await sure().click()
        if (i < 3) await page.getByText(`${i + 2} of 4`, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 25_000 })
      }
      await page.getByText('4 of 4 right').filter({ visible: true }).first().waitFor({ timeout: 30_000 })
      const paper = await page.locator('body').innerText()
      check(`[${label}] took a check: 4 questions answered, marked 4 of 4 right`, paper.includes('4 of 4 right') && paper.includes('The answer:'))
      await shot('04-check')

      // 4. Review a due flashcard (show answer -> rate Easy).
      await page.goto(`${base}/app/practice`)
      await waitText(`${who} card front`, 25_000)
      await page.getByRole('button', { name: 'Show the answer' }).click()
      await waitText(`${who} card back`, 10_000)
      await page.getByRole('group', { name: 'How well did you remember it?' }).getByRole('button', { name: /^Easy/ }).click()
      await waitText('Done for now', 25_000)
      const card = (await api('GET', `/companion/cards?subject_id=${subject.id}`)).json.data[0]
      check(`[${label}] reviewed a flashcard and the review was saved`, Boolean(card?.last_review_at) && Boolean(card?.fsrs))
      await shot('05-practice')

      // 5. Finish the lesson: mark it complete, reload and confirm it stuck.
      await page.goto(`${base}/app/courses/${subject.id}?open=lesson:${node1}`)
      await waitText('Essere pairs with verbs of motion.', 25_000)
      await page.getByRole('button', { name: 'Mark complete' }).first().click()
      await page.getByRole('button', { name: 'Completed' }).first().waitFor({ timeout: 15_000 })
      await page.reload()
      await waitText('Essere pairs with verbs of motion.', 25_000)
      const completedVisible = await page.getByRole('button', { name: 'Completed' }).first().isVisible().catch(() => false)
      check(`[${label}] studied a lesson: generated, marked complete and kept after reload`, completedVisible)
      await shot('06-lesson-completed')

      // 6. Write a note (blank page, title + body autosaved).
      await page.goto(`${base}/app/notes`)
      await page.getByRole('button', { name: /Blank page, in My notes/i }).first().click()
      await page.waitForURL((url) => /\/app\/notes\/[0-9a-f-]+$/.test(url.pathname), { timeout: 20_000 })
      const noteId = new URL(page.url()).pathname.split('/').pop()
      await page.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await page.getByRole('textbox', { name: 'Page title' }).fill(`${who} Zephyr note`)
      await page.locator('.ProseMirror').first().click()
      await page.keyboard.type(`${who} note typed in the final flow.`)
      await page.waitForFunction(() => document.querySelector('.pg-status')?.textContent?.trim() === 'Saved', null, { timeout: 20_000 })
      const savedNote = (await api('GET', `/companion/items/${noteId}`)).json?.data
      check(`[${label}] wrote a note: title and body autosaved`, savedNote?.title === `${who} Zephyr note`)
      await shot('07-note')

      // 6. Draw on a board (new whiteboard, place a sticky, document saved).
      await page.goto(`${base}/app/notes`)
      await page.getByRole('button', { name: 'New note' }).first().click()
      const boardItem = page.getByRole('menuitem', { name: /Whiteboard/i }).filter({ visible: true }).first()
      await boardItem.waitFor({ timeout: 10_000 })
      await boardItem.click()
      await page.waitForURL((url) => /\/app\/notes\/[0-9a-f-]+$/.test(url.pathname), { timeout: 20_000 })
      const boardId = new URL(page.url()).pathname.split('/').pop()
      const boardHost = page.locator('[data-board-host]')
      await boardHost.waitFor({ timeout: 15_000 })
      await page.waitForTimeout(1200)
      const box = await boardHost.boundingBox()
      await page.locator('[data-tool="sticky"]').click()
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      const boardSaved = await until(async () => {
        const state = (await api('GET', `/companion/items/${boardId}/doc`)).json?.data
        if (!state) return null
        const doc = new Y.Doc()
        if (state.snapshot) Y.applyUpdate(doc, b64d(state.snapshot))
        for (const u of state.updates) Y.applyUpdate(doc, b64d(u.update))
        const objects = []
        doc.getMap('objects').forEach((m, key) => objects.push({ id: key, ...m.toJSON() }))
        return objects.some((o) => o.kind === 'sticky') ? objects : null
      }, 15_000).catch(() => null)
      check(`[${label}] drew on a board: a sticky note was placed and saved`, Boolean(boardSaved))
      await shot('08-board')

      // 7. Add a task and see it after a reload.
      await page.goto(`${base}/app/tasks`)
      await page.locator('[data-col="todo"]').waitFor({ timeout: 25_000 })
      await page.getByRole('button', { name: 'New task', exact: true }).first().click()
      const taskDialog = page.getByRole('dialog')
      await taskDialog.waitFor({ timeout: 10_000 })
      await taskDialog.locator('#new-task-title').fill(`${who} final task`)
      await taskDialog.getByRole('button', { name: /Priority/ }).click()
      await page.getByRole('menuitemradio', { name: /^High/ }).click()
      await taskDialog.getByRole('button', { name: /^Day$/ }).click()
      await page.getByRole('menuitem', { name: /^Today/ }).click()
      await taskDialog.getByRole('button', { name: 'Add task', exact: true }).last().click()
      try {
        await taskDialog.waitFor({ state: 'detached', timeout: 15_000 })
      } catch (error) {
        console.log(`INFO [${label}] task dialog did not close: ${(await taskDialog.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400)}`)
        throw error
      }
      await waitText(`${who} final task`, 20_000)
      await page.reload()
      await waitText(`${who} final task`, 20_000)
      check(`[${label}] added a task and it survived a reload`, true)
      await shot('09-tasks')

      // 8. Open the calendar: this week shows the seeded quiz, week navigation and the month view work.
      await page.goto(`${base}/app/calendar`)
      await waitText('Calendar', 25_000)
      await page.waitForFunction(() => !document.body.innerText.includes('Loading the calendar'), null, { timeout: 25_000 }).catch(() => undefined)
      await page.waitForTimeout(700)
      const weekText = await page.locator('body').innerText()
      const before = await page.locator('header h1').first().innerText()
      await page.getByRole('button', { name: 'Next week' }).click()
      await page.waitForFunction((prev) => document.querySelector('header h1')?.innerText !== prev, before, { timeout: 10_000 })
      await page.getByRole('button', { name: 'Today', exact: true }).click()
      await page.waitForFunction((prev) => document.querySelector('header h1')?.innerText === prev, before, { timeout: 10_000 })
      await page.getByRole('tab', { name: 'Month' }).click()
      await waitText(`${who} Quiz`, 15_000)
      const monthText = await page.locator('body').innerText()
      check(`[${label}] calendar shows the seeded quiz and navigates weeks and month view`, weekText.includes(`${who} Quiz`) && monthText.includes(`${who} Quiz`))
      await shot('10-calendar')

      // 9. Global search (Ctrl+K) finds the note and opens it.
      await page.goto(`${base}/app`)
      await settle()
      await page.keyboard.press('Control+k')
      const palette = page.getByRole('dialog', { name: 'Search', exact: true })
      await palette.waitFor({ state: 'visible', timeout: 10_000 })
      await palette.getByRole('combobox').fill(`${who} Zephyr`)
      const hit = palette.getByRole('option', { name: new RegExp(`${who} Zephyr note`) }).first()
      await hit.waitFor({ timeout: 10_000 })
      await shot('11-search')
      await hit.click()
      await page.waitForURL((url) => url.pathname === `/app/notes/${noteId}`, { timeout: 15_000 })
      await page.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      check(`[${label}] global search found the note and opened it`, new URL(page.url()).pathname === `/app/notes/${noteId}`)

      // 10. Export the note as Markdown, then download a full backup from Settings -> Account.
      await page.waitForTimeout(800)
      await page.getByRole('button', { name: 'More for this page' }).click()
      const mdPending = page.waitForEvent('download', { timeout: 25_000 })
      await page.getByText('Download as Markdown', { exact: true }).filter({ visible: true }).first().click()
      const md = await mdPending
      const mdPath = await md.path()
      const mdBytes = readFileSync(mdPath)
      check(`[${label}] exported the note as Markdown (download, content matches)`, md.suggestedFilename().endsWith('.md') && mdBytes.toString('utf8').includes(`${who} note typed in the final flow.`), md.suggestedFilename())
      await page.goto(`${base}/app/settings?section=account`)
      const backupBtn = page.getByRole('button', { name: 'Download full backup' })
      await backupBtn.waitFor({ timeout: 25_000 })
      const zipPending = page.waitForEvent('download', { timeout: 45_000 })
      await backupBtn.click()
      const zip = await zipPending
      const zipPath = await zip.path()
      const zipBytes = readFileSync(zipPath)
      check(`[${label}] downloaded a full backup zip`, /^bilimind-backup-.*\.zip$/.test(zip.suggestedFilename()) && zipBytes.length > 1000, `${zip.suggestedFilename()} ${zipBytes.length}B`)
      await shot('12-backup')

      // The whole flow stayed on the instance: no BiliMind/official/third-party request, no page error.
      check(`[${label}] 0 external requests across the whole flow`, external.length === 0, external.slice(0, 5).join(' '))
      check(`[${label}] 0 page errors across the whole flow`, pageErrors.length === 0, pageErrors.slice(0, 3).join(' ; '))
      const unexpectedConsole = consoleErrors.filter((t) => !/Failed to load resource|net::ERR_ABORTED/.test(t))
      check(`[${label}] 0 unexpected console errors across the whole flow`, unexpectedConsole.length === 0, unexpectedConsole.slice(0, 3).join(' ; '))
      const unexpectedFailed = failedResponses.filter((r) => !/\/api\/auth\/me 401/.test(r))
      check(`[${label}] no failed API responses on the happy path`, unexpectedFailed.length === 0, unexpectedFailed.slice(0, 5).join(' '))
      await context.close()
    }

    await runFlow({ label: 'desktop', who: 'Ada', viewport: { width: 1440, height: 900 } })
    await runFlow({ label: 'phone', who: 'Milo', viewport: { width: 390, height: 844 } })

    // Delivery-side network audit: only configured provider hosts were contacted by the host; never bilimind.com.
    const hostLines = readFileSync(hostsLog, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean)
    const hostCounts = hostLines.reduce((acc, h) => { acc[h] = (acc[h] ?? 0) + 1; return acc }, {})
    const allowedHosts = new Set(['api.deepseek.com', 'openrouter.ai'])
    const strayHosts = Object.keys(hostCounts).filter((h) => !allowedHosts.has(h))
    check('host outbound requests went only to the configured provider hosts (0 bilimind.com / official hosts)', strayHosts.length === 0, JSON.stringify(hostCounts))
    check('provider calls actually happened (AI paths ran on the fake provider, not canned UI)', (hostCounts['api.deepseek.com'] ?? 0) > 0, JSON.stringify(hostCounts))
  }
} catch (error) {
  failed++
  console.log(`FAIL e2e run threw: ${error instanceof Error ? error.stack : String(error)}`)
} finally {
  if (browser) await browser.close().catch(() => undefined)
  if (host?.child && host.child.exitCode === null) {
    await new Promise((done) => {
      host.child.once('exit', done)
      host.child.kill('SIGTERM')
      setTimeout(() => { if (host.child.exitCode === null) host.child.kill('SIGKILL') }, 3000).unref()
    })
  }
  await provider.close().catch(() => undefined)
  rmSync(dir, { recursive: true, force: true })
}

if (skipped) {
  if (strict) {
    console.log('e2e-final-del: FAIL browser run was skipped in strict mode (CI / BILIMIND_E2E_STRICT=1)')
    process.exit(1)
  }
  console.log('e2e-final-del: skipped (no browser run; set BILIMIND_E2E_STRICT=1 to make a skip fail)')
  process.exit(0)
}
console.log(`\nSUMMARY: PASS=${passed} FAIL=${failed}`)
console.log(`e2e-final-del: ${failed === 0 ? 'all checks passed' : `${failed} check(s) failed`}`)
process.exit(failed === 0 ? 0 : 1)
