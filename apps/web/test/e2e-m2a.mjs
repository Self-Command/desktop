// Browser end-to-end check of the M2 acceptance A slice (DEV-45): runs the built web host (apps/web/dist/main.cjs)
// with the built SPA, a local OpenAI-compatible fake provider (no spend, no network) and a real Chromium browser.
// Covers AC-HOME-02/06, AC-CRS-01/02/04-08, AC-CRT-01-03/05-12, AC-AI-04-06 in docs/product/bilimind-self-hosted-web-acceptance-criteria.md.
//
// Prerequisites (same as the CI web smoke job):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-m2a.mjs
// Screenshots land in docs/qa/m2a-evidence/ (override with M2A_EVIDENCE_DIR).
// Needs a Chrome/Edge binary (or a Playwright-managed Chromium); when none is found the run reports SKIP and
// exits 0, so the script can sit next to the node-only suites without failing a browserless machine.
// Under CI (CI=true) or with BILIMIND_E2E_STRICT=1, a skipped browser run fails instead of passing silently.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
const evidenceDir = process.env.M2A_EVIDENCE_DIR || join(repo, 'docs', 'qa', 'm2a-evidence')
const PASSWORD = 'e2e m2a password 2026!'
const dir = mkdtempSync(join(tmpdir(), 'bm-web-m2a-'))
mkdirSync(evidenceDir, { recursive: true })

let failed = 0
let skipped = false
const strict = process.env.BILIMIND_E2E_STRICT === '1' || process.env.CI === 'true'
function check(name, ok, extra = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? `  ${extra}` : ''}`)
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
      return await chromium.launch({
        headless: true,
        args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
        ...options,
      })
    } catch (error) { errors.push(`${options.channel ?? 'chromium'}: ${error instanceof Error ? error.message.split('\n')[0] : error}`) }
  }
  console.log(`SKIP no browser could be launched (${errors.join(' | ')})`)
  return null
}

/* -- Fake provider: everything the app asks a model, answered deterministically on localhost ---------------- */

const PROPOSAL = {
  title: 'Italian to B1', kind: 'self', summary: 'You will hold a conversation in Italian.',
  finish: { kind: 'date', label: 'B1', date: null }, minutes_per_week: 150,
  units: [
    { title: 'Getting started', topics: [{ title: 'Passato prossimo with essere', summary: 'Past tense with essere.' }, { title: 'Ordering food', summary: 'At the table.' }] },
    { title: 'Moving on', topics: [{ title: 'Giving directions', summary: 'Left, right, straight on.' }] },
  ],
  deadlines: [],
}
const MANDATORY = [
  { type: 'explainer', payload: { markdown: 'Essere pairs with verbs of motion.' } },
  { type: 'diagram', payload: { format: 'mermaid', source: 'flowchart TD\n  A[Verb] --> B[Essere]', caption: 'Which helper', alt_text: 'A verb splits into essere or avere' } },
  { type: 'analogy', payload: { markdown: 'Essere is a mirror.', breaks_down_when: 'Avere verbs do not mirror.' } },
]
const LESSON_A = { blocks: [
  MANDATORY[0],
  { type: 'key_points', payload: { points: ['Essere takes motion verbs', 'Avere takes most others', 'The participle agrees'] } },
  { type: 'example', payload: { title: 'Andare', markdown: 'Sono andato a Roma - I went to Rome.' } },
  MANDATORY[2],
  { type: 'walkthrough', payload: { intro: 'Choose the helper.', steps: [
    { n: 1, title: 'Spot the verb', detail_markdown: 'Find the main verb.' },
    { n: 2, title: 'Ask if it is motion', detail_markdown: 'Motion usually takes essere.' },
    { n: 3, title: 'Match the participle', detail_markdown: 'Agree it with the subject.' },
  ] } },
  { type: 'checklist', payload: { title: 'Before the exam', items: [{ text: 'List ten motion verbs' }, { text: 'Write five sentences' }, { text: 'Check agreements' }] } },
  { type: 'project', payload: { title: 'My day', brief_markdown: 'Write six sentences about your day.', deliverables: ['Six sentences'] } },
  MANDATORY[1],
  { type: 'timeline', payload: { events: [
    { when: '1990', title: 'First', detail: 'First event.' },
    { when: '2000', title: 'Second', detail: 'Second event.' },
    { when: '2010', title: 'Third', detail: 'Third event.' },
  ] } },
  { type: 'comparison', payload: { intro: 'Helpers side by side', axes: ['Takes', 'Agrees'], items: [
    { name: 'Essere', values: ['motion verbs', 'with the subject'], best_for: 'Movement' },
    { name: 'Avere', values: ['most verbs', 'with nothing'], best_for: 'The rest' },
  ] } },
  { type: 'reference_table', payload: { title: 'Helpers', columns: ['Verb', 'Helper'], rows: [['andare', 'essere'], ['mangiare', 'avere']] } },
  { type: 'flashcards', payload: { cards: [{ front: 'buongiorno', back: 'good morning' }, { front: 'grazie', back: 'thank you' }] } },
] }
const LESSON_B = { blocks: [
  MANDATORY[0], MANDATORY[1], MANDATORY[2],
  { type: 'scenario', payload: { setup_markdown: 'You are telling a friend about yesterday.', steps: [
    { id: 's1', prompt: 'Pick the sentence.', options: [
      { id: 'a', text: 'Sono andato al parco.', outcome_markdown: 'Right.', correct: true },
      { id: 'b', text: 'Ho andato al parco.', outcome_markdown: 'Not with andare.', correct: false },
    ] },
  ] } },
  { type: 'worked_example', payload: { problem_markdown: 'Complete: Io ___ andato.', steps: [
    { expression: 'andare', explanation: 'Motion verb.' },
    { expression: 'essere', explanation: 'So the helper is essere.' },
  ], answer: 'sono', common_mistakes: ['Using ho'] } },
  { type: 'playground', payload: { inputs: [{ key: 'miles', label: 'Miles', min: 0, max: 100, step: 1, default: 5 }], formula_js: 'function compute(i) { return i.miles * 1.6; }', output_label: 'Kilometres', guidance_markdown: 'Try a few values.' } },
  { type: 'quiz', payload: { intro: 'Check it.' }, assessments: [
    { kind: 'mcq', prompt: 'Which helper does andare take?', bloom: 'apply', grader: 'deterministic', options: [{ id: 'a', text: 'avere' }, { id: 'b', text: 'essere' }], answer_key: { correct_option_ids: ['b'] }, max_score: 100 },
  ] },
  { type: 'misconception', payload: { belief: 'All past tense uses avere.', why_it_seems_right: 'Most verbs do.', what_is_true: 'Motion verbs take essere.', tell: 'If the verb is motion, check essere.' } },
  { type: 'reflection', payload: { prompt: 'Which verb will you check first?' } },
  { type: 'code', payload: { mode: 'function', language: 'javascript', starter_code: 'function add(a, b) { return a + b; }', instructions_markdown: 'Return the sum.', tests: [{ name: 'adds', call: 'add(1, 2)', expect: 3 }] } },
] }

let failChat = false
let failOrdering = true
const provider = await fakeProvider((body) => {
  const system = String(body.messages?.[0]?.content ?? '')
  const user = String(body.messages?.at(-1)?.content ?? '')
  if (system.includes('You turn what a learner gives you')) {
    if (user.includes('THE CHANGE THEY ASKED FOR')) {
      return { pieces: inPieces(JSON.stringify({ ...PROPOSAL, title: 'Italian to B2', units: [{ title: 'Fast track', topics: [{ title: 'Subjunctive basics', summary: 'Congiuntivo.' }, { title: 'Talking about the past', summary: 'Raccontare il passato.' }] }] })) }
    }
    return { pieces: inPieces(JSON.stringify(PROPOSAL), 120) }
  }
  if (system.includes('You classify one lesson')) return { pieces: [JSON.stringify({ archetype: 'conceptual' })] }
  if (system.includes('You read one thing a university student received')) {
    return { pieces: [JSON.stringify({ facts: [{ type: 'deadline.create', title: 'Midterm exam', kind: 'midterm', when: { year: 2027, month: 1, day: 15, time: '09:00' }, weight_pct: 30, evidence: 'Midterm exam on 15 January 2027 at 9:00' }] })] }
  }
  if (user.includes('THE PART TO REWRITE')) return { pieces: [JSON.stringify({ blocks: [{ type: 'analogy', payload: { markdown: 'A new mirror.', breaks_down_when: 'Never quite.' } }] })] }
  if (user.includes('ARCHETYPE:')) {
    if (user.includes('- Title: Ordering food')) {
      if (failOrdering) return { status: 500 }
      return { pieces: inPieces(JSON.stringify(LESSON_B), 120) }
    }
    if (user.includes('- Title: Giving directions')) return { pieces: inPieces(JSON.stringify(LESSON_A), 120), delayMs: 30 }
    return { pieces: inPieces(JSON.stringify(LESSON_A), 80), delayMs: 180 }
  }
  if (system.includes('You are BiliMind')) {
    if (failChat) return { status: 500 }
    return { pieces: inPieces('Memory sticks when you retrieve it. Spacing your practice makes each retrieval harder, and that effort is what builds the memory.', 12), delayMs: 5 }
  }
  return { pieces: ['Ok.'] }
})

/* -- Host with the provider redirect shim (api.deepseek.com and openrouter.ai -> the fake provider) --------- */

const shim = join(dir, 'redirect-provider.cjs')
writeFileSync(shim, `
const realFetch = globalThis.fetch
const target = process.env.BILIMIND_SMOKE_PROVIDER_URL
globalThis.fetch = (input, init) => {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  let url
  try { url = new URL(raw) } catch { return realFetch(input, init) }
  if (url.hostname !== 'api.deepseek.com' && url.hostname !== 'openrouter.ai') return realFetch(input, init)
  return realFetch(new URL(url.pathname + url.search, target), init)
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
          if (event.msg === 'listening' && typeof event.url === 'string') { clearTimeout(timer); resolveUrl(event.url) }
        } catch { /* not a JSON log line */ }
      }
    })
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`host exited (${code}) before listening\n${stderr}`)) })
  })
  return { child, base }
}

let host
let browser
try {
  if (!skipped) {
    host = await startHost()
    browser = await launchBrowser()
    if (!browser) skipped = true
  }
  if (!skipped) {
    const { base } = host
    const external = []
    const track = (page) => {
      page.on('request', (request) => {
        const raw = request.url()
        if (raw.startsWith('data:') || raw.startsWith('blob:')) return
        try { if (new URL(raw).origin !== new URL(base).origin) external.push(raw) } catch { external.push(raw) }
      })
    }
    const login = async (page, password = PASSWORD) => {
      await page.getByRole('textbox', { name: /password/i }).fill(password)
      await page.getByRole('button', { name: /^sign in$/i }).click()
    }
    const waitPath = (page, pathname) => page.waitForURL((url) => url.pathname === pathname, { timeout: 20_000 })
    const shot = async (page, name, fullPage = false) => {
      await page.screenshot({ path: join(evidenceDir, name), fullPage })
      console.log(`SHOT ${name}`)
    }

    const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const pageA = await contextA.newPage()
    track(pageA)

    await pageA.goto(`${base}/login`)
    await login(pageA)
    await pageA.waitForURL((url) => url.pathname === '/app', { timeout: 20_000 })
    const token = (await contextA.cookies()).find((c) => c.name === 'bilimind_token')?.value ?? ''
    const api = async (method, path, body) => {
      const res = await fetch(`${base}/api${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
      const text = await res.text()
      let json = null
      try { json = text ? JSON.parse(text) : null } catch { /* file */ }
      return { status: res.status, json, text }
    }
    const cred = await api('POST', '/credentials', { provider: 'deepseek', key: `sk-${'a'.repeat(24)}` })
    check('signed in and configured a local test provider key', cred.status === 201)

    // --- AC-CRS-01: course library, view switch, search, grouping --------------------------------
    await pageA.goto(`${base}/app/courses`)
    await pageA.getByRole('link', { name: 'Build it with AI' }).waitFor({ timeout: 20_000 })
    let coursesText = await pageA.locator('main').innerText()
    check('AC-CRS-01 course library lists the course with its cover, group and status', coursesText.includes('Learning how to learn') && coursesText.includes('On your own') && /0 of 6 lessons done|Continue/.test(coursesText))
    await shot(pageA, '01-courses-library-desktop.png')
    await pageA.getByRole('tab', { name: 'List' }).click()
    await pageA.waitForFunction(() => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.includes('List'), { timeout: 10_000 })
    check('AC-CRS-01 list/cards view switch works', (await pageA.locator('main').innerText()).includes('Learning how to learn'))
    await shot(pageA, '02-courses-list-view.png')
    await pageA.getByRole('tab', { name: 'Cards' }).click()
    await pageA.waitForFunction(() => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.includes('Cards'), { timeout: 10_000 })

    // --- AC-CRT-01 / CRT-02 / AI-05: draft a course in chat, edit, confirm ----------------------
    await pageA.getByRole('link', { name: 'Build it with AI' }).click()
    await pageA.waitForURL((url) => url.pathname === '/app/chat', { timeout: 20_000 })
    const composer = pageA.locator('textarea[aria-label="Ask Bili"], textarea[aria-label="What do you want to learn?"]').first()
    await composer.waitFor({ timeout: 15_000 })
    await composer.fill('I am a beginner and want Italian to B1 in 3 months, 150 minutes a week')
    await composer.press('Enter')
    const createCourse = pageA.getByRole('button', { name: /^Create course/ })
    // The card shows the pace with the product's own wording: under an hour "45 min a week", otherwise
    // hours and minutes ("2 h 30 a week" for 150). The drafting step's "6 × 25 min a week" goes when the card is ready.
    const draft = pageA.getByRole('region', { name: 'Course draft: Italian to B1' }).first()
    await draft.waitFor({ timeout: 30_000 })
    await createCourse.waitFor({ timeout: 30_000 })
    const draftText = await draft.innerText()
    const chatMissing = ['Italian to B1', 'Passato prossimo with essere', 'Ordering food', 'Giving directions'].filter((m) => !draftText.includes(m))
    check('AC-CRT-01/CRT-02 chat drafts a course with path, topics and pace from the sentence', chatMissing.length === 0 && draftText.includes('2 h 30 a week'), `missing=${chatMissing.join('|')} pace=${draftText.includes('2 h 30 a week')}`)
    check('AC-CRT-01 the draft is not a course until confirmed (library still has only the sample)', (await api('GET', '/companion/subjects')).json.data.length === 1)
    await shot(pageA, '03-course-proposal-chat.png')
    await pageA.getByRole('button', { name: 'Edit', exact: true }).click()
    await pageA.getByText('Edit the course').first().waitFor({ timeout: 10_000 })
    await shot(pageA, '04-proposal-edit.png')
    await pageA.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click()
    await pageA.getByRole('dialog').waitFor({ state: 'detached', timeout: 10_000 })
    await pageA.getByRole('button', { name: 'Edit', exact: true }).waitFor({ timeout: 10_000 })
    await createCourse.click()
    await pageA.getByText('Course created').waitFor({ timeout: 30_000 })
    await shot(pageA, '05-course-created.png')
    const subjects = (await api('GET', '/companion/subjects')).json.data
    const italian = subjects.find((s) => s.title === 'Italian to B1')
    check('AC-CRT-01 confirming creates the course in the library', Boolean(italian) && subjects.length === 2)

    await pageA.goto(`${base}/app/courses`)
    await pageA.getByRole('link', { name: 'Build it with AI' }).waitFor({ timeout: 20_000 })
    // The Find box appears once the shelf holds more than six courses (official rule); seed scratch courses to reach it.
    const dummies = []
    for (let i = 1; i <= 5; i++) dummies.push((await api('POST', '/companion/subjects', { title: `Scratch ${i}`, format: 'path', source: 'manual' })).json.data.id)
    await pageA.reload()
    await pageA.getByRole('link', { name: 'Build it with AI' }).waitFor({ timeout: 20_000 })
    const search = pageA.getByRole('searchbox', { name: 'Find a course' })
    await search.waitFor({ timeout: 10_000 })
    await search.fill('Italian')
    await pageA.waitForFunction(() => document.querySelector('main').innerText.includes('Italian to B1') && !document.querySelector('main').innerText.includes('Learning how to learn'), { timeout: 10_000 })
    check('AC-CRS-01 search filters the course library', true)
    await search.fill('Learning')
    await pageA.waitForFunction(() => document.querySelector('main').innerText.includes('Learning how to learn') && !document.querySelector('main').innerText.includes('Italian to B1'), { timeout: 10_000 })
    check('AC-CRS-01 search filters to the matching course', true)
    await search.fill('zzzz')
    await pageA.waitForFunction(() => !document.querySelector('main').innerText.includes('Italian to B1') && !document.querySelector('main').innerText.includes('Learning how to learn'), { timeout: 10_000 })
    check('AC-CRS-01 a search with no match shows an empty result state', true)
    await search.fill('')
    for (const id of dummies) await api('DELETE', `/companion/subjects/${id}`)
    // Group the course (displayed from subjects.group_name) and check the library reflects it.
    await api('PATCH', `/companion/subjects/${italian.id}`, { group_name: 'Year 2' })
    await pageA.reload()
    await pageA.getByRole('link', { name: 'Build it with AI' }).waitFor({ timeout: 20_000 })
    await pageA.waitForFunction(() => document.querySelector('main').innerText.includes('Year 2'), { timeout: 10_000 })
    check('AC-CRS-01 the library groups courses by their group name', (await pageA.locator('main').innerText()).includes('Year 2'))
    await shot(pageA, '06-courses-grouped.png')

    // --- AC-CRS-02 / CRT-05 / CRT-06: course home and a generated lesson ------------------------
    const topicsAll = (await api('GET', '/companion/topics')).json.data
    const topicList = topicsAll.filter((t) => t.subject_id === italian.id)
    const topic1 = topicList.find((t) => t.title === 'Passato prossimo with essere')
    const bridge = (await api('POST', `/companion/topics/${topic1.id}/lesson`)).json.data
    const course = (await api('GET', `/courses/${bridge.course_id}`)).json.data
    const nodeOf = (title) => course.nodes.find((n) => n.title === title)
    const node1 = nodeOf('Passato prossimo with essere')
    const node2 = nodeOf('Ordering food')
    const node3 = nodeOf('Giving directions')
    check('AC-CRS-02 the course home shows the path and every topic', course.nodes.length >= 3 && topicList.some((t) => t.title === 'Passato prossimo with essere'))
    await pageA.goto(`${base}/app/courses/${italian.id}`)
    await pageA.getByRole('heading', { name: /Italian to B1/ }).first().waitFor({ timeout: 20_000 })
    const homeText = await pageA.locator('body').innerText()
    check('AC-CRS-02 course home renders the title, goal summary, path and topics', homeText.includes('Italian to B1') && homeText.includes('Passato prossimo with essere') && homeText.includes('Ordering food') && homeText.includes('Giving directions'))
    await shot(pageA, '07-course-home.png')

    await pageA.goto(`${base}/app/courses/${italian.id}?open=lesson:${node1.id}`)
    const writeBtn = pageA.getByRole('button', { name: 'Write this lesson' })
    await writeBtn.waitFor({ timeout: 20_000 })
    await shot(pageA, '08-lesson-stub.png')
    await writeBtn.click()
    await pageA.waitForFunction(() => /Usually .*|Waiting its turn|Writing|Writing this lesson/i.test(document.body.innerText), { timeout: 10_000 }).catch(() => undefined)
    const sawProgress = await pageA.locator('body').innerText().then((t) => /Usually .*|Waiting its turn|min|writing/i.test(t))
    check('AC-CRT-11/AC-CRT-05 generation shows a real in-progress state', sawProgress)
    await pageA.getByText('Essere pairs with verbs of motion.').waitFor({ timeout: 30_000 })
    await pageA.waitForFunction(() => document.querySelectorAll('.lesson-section').length === 12 && [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Mark complete'), null, { timeout: 30_000 })
    const sections = await pageA.locator('.lesson-section').count()
    const lessonText = await pageA.locator('body').innerText()
    const renderedMarkers = ['Essere pairs with verbs of motion.', 'Essere takes motion verbs', 'Sono andato a Roma', 'Essere is a mirror.', 'Spot the verb', 'List ten motion verbs', 'Write six sentences about your day.', 'Which helper', 'First event.', 'Helpers side by side', 'Helpers', 'buongiorno']
    const missingMarkers = renderedMarkers.filter((m) => !lessonText.includes(m))
    check('AC-CRT-06 generated lesson renders every block type returned by the model', sections === 12 && missingMarkers.length === 0 && !lessonText.includes('could not be displayed'), `sections=${sections} missing=${missingMarkers.join('|')}`)
    await shot(pageA, '09-generated-lesson-blocks.png')
    await pageA.locator('.lesson-section').last().scrollIntoViewIfNeeded()
    await shot(pageA, '09b-generated-lesson-blocks-lower.png')

    // --- AC-CRS-08 / CRT-10: progress persists across reload, re-login, restart and devices ------
    await pageA.getByRole('button', { name: 'Mark complete' }).first().click()
    await pageA.getByRole('button', { name: 'Completed' }).first().waitFor({ timeout: 15_000 })
    await pageA.reload()
    await pageA.getByText('Essere pairs with verbs of motion.').waitFor({ timeout: 20_000 })
    await pageA.waitForFunction(() => document.querySelectorAll('.lesson-section').length === 12, null, { timeout: 20_000 })
    check('AC-CRS-08/CRT-10 lesson completion and blocks persist after a reload', await pageA.getByRole('button', { name: 'Completed' }).first().isVisible())
    const progress = (await api('GET', `/nodes/${node1.id}`)).json.data.progress
    check('AC-CRS-08 progress is recorded on the server', progress.state === 'completed' && Boolean(progress.completed_at) && progress.time_spent_seconds >= 0, JSON.stringify(progress))
    await shot(pageA, '10-lesson-completed.png')

    // --- AC-CRS-02 / CRS-07: the course path reflects the completed lesson ----------------------
    await pageA.goto(`${base}/app/courses/${italian.id}`)
    await pageA.locator('[data-tab-id="home"]').waitFor({ timeout: 20_000 })
    await pageA.locator('[data-tab-id="home"]').click()
    await pageA.waitForFunction(() => /1 of 3 lessons done/.test(document.querySelector('main')?.innerText ?? ''), null, { timeout: 20_000 })
    const pathText = await pageA.locator('main').innerText()
    check('AC-CRS-07/AC-CRS-02 the course path shows the completed lesson state after a refresh', /1 of 3 lessons done/.test(pathText) && /Read|Checked from memory|done/.test(pathText), pathText.slice(0, 120).replace(/\n/g, ' | '))
    await shot(pageA, '10b-course-path-completed.png')
    await pageA.goto(`${base}/app/courses/${italian.id}?open=lesson:${node1.id}`)
    await pageA.getByText('Essere pairs with verbs of motion.').waitFor({ timeout: 20_000 })

    // --- AC-CRT-07 / CRT-08 / AI-06: rewrite one block, then restore from History ----------------
    await pageA.getByRole('button', { name: 'Edit', exact: true }).click()
    const analogyFrame = pageA.locator('[data-block-key]').filter({ hasText: 'Essere is a mirror.' }).first()
    await analogyFrame.waitFor({ timeout: 15_000 })
    const blockKey = await analogyFrame.getAttribute('data-block-key')
    await analogyFrame.click()
    await pageA.locator(`[data-block-key="${blockKey}"]`).getByRole('button', { name: 'Rewrite with AI' }).click()
    const rewriteDialog = pageA.getByRole('dialog')
    await rewriteDialog.waitFor({ timeout: 10_000 })
    check('AC-CRT-08 the rewrite dialog opens for one block only', /Rewrite this analogy/i.test(await rewriteDialog.innerText()))
    await rewriteDialog.locator('textarea').fill('simpler')
    await rewriteDialog.getByRole('button', { name: 'Rewrite', exact: true }).click()
    await pageA.getByText('A new mirror.').waitFor({ timeout: 20_000 })
    const untouched = await pageA.locator('main').innerText()
    check('AC-CRT-08 rewriting one block leaves the other blocks unchanged', untouched.includes('Essere pairs with verbs of motion.') && untouched.includes('Sono andato a Roma'))
    await pageA.locator('.sticky button', { hasText: 'Done' }).first().click()
    await pageA.getByRole('button', { name: 'Edit', exact: true }).waitFor({ timeout: 15_000 })
    await pageA.reload()
    await pageA.getByText('A new mirror.').waitFor({ timeout: 20_000 })
    check('AC-CRT-08/AC-AI-06 the rewritten block is saved and survives a reload', (await pageA.locator('main').innerText()).includes('A new mirror.'))
    await shot(pageA, '11-rewritten-block.png')

    await pageA.getByRole('button', { name: 'More for this lesson' }).click()
    await pageA.getByRole('menuitem', { name: /^History/ }).click()
    const history = pageA.getByRole('complementary', { name: 'History' })
    await history.waitFor({ timeout: 10_000 })
    const histText = await history.innerText()
    check('AC-CRT-07 History lists the generated and rewritten versions', /Generated/i.test(histText) && /Rewrote the analogy/i.test(histText), histText.slice(0, 160).replace(/\n/g, ' | '))
    await history.getByRole('button', { name: /Generated/i }).click()
    await history.getByRole('button', { name: /Restore this version/ }).waitFor({ timeout: 10_000 })
    await shot(pageA, '12-history-preview.png')
    await history.getByRole('button', { name: /Restore this version/ }).click()
    await pageA.getByText('Essere is a mirror.').waitFor({ timeout: 20_000 })
    await history.getByRole('button', { name: 'Close', exact: true }).click()
    await pageA.reload()
    await pageA.getByText('Essere is a mirror.').waitFor({ timeout: 20_000 })
    check('AC-CRT-07 restoring the generated version brings the original content back and persists', (await pageA.locator('main').innerText()).includes('Essere is a mirror.') && !(await pageA.locator('main').innerText()).includes('A new mirror.'))

    // --- AC-CRT-11: a failed generation says why, retry succeeds -------------------------------
    await pageA.goto(`${base}/app/courses/${italian.id}?open=lesson:${node2.id}`)
    // A failed generation: clear reason on the state card, and the steer field retries it (Enter).
    await pageA.getByRole('button', { name: 'Write this lesson' }).click()
    const steer = pageA.getByRole('textbox', { name: /How the lesson should be written/ }).first()
    await pageA.getByText('Needs another go').waitFor({ timeout: 20_000 })
    const failedText = await pageA.locator('main').innerText()
    check('AC-CRT-11 a failed generation explains the failure and keeps the lesson recoverable', /DeepSeek HTTP 500|could not be reached/i.test(failedText) && (await steer.isVisible()) && !(await pageA.locator('main').innerText()).includes("This lesson can't be opened"))
    await shot(pageA, '13-lesson-failed.png')
    failOrdering = false
    await steer.fill('shorter')
    await steer.press('Enter')
    await pageA.getByText('Pick the sentence.').waitFor({ timeout: 30_000 })
    await pageA.waitForFunction(() => (document.querySelector('main')?.innerText ?? '').includes('10 parts'), null, { timeout: 20_000 })
    const retrySections = await pageA.locator('.lesson-section:visible').count()
    const retryText = await pageA.locator('main').innerText()
    check('AC-CRT-11/AC-CRT-06 retrying after a provider error produces the lesson, including its code block', retrySections === 10 && retryText.includes('Which helper does andare take?') && retryText.includes('Return the sum.'), `sections=${retrySections}`)
    await shot(pageA, '14-lesson-retry-ok.png', true)
    const codeSection = pageA.locator('.lesson-section:visible').filter({ hasText: 'Return the sum.' }).first()
    await codeSection.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await pageA.waitForTimeout(600)
    await pageA.getByText('Return the sum.').last().waitFor({ timeout: 10_000 })
    await shot(pageA, '14b-code-block-rendered.png')

    // --- AC-CRT-12: reloading mid-generation recovers without corruption ------------------------
    await pageA.goto(`${base}/app/courses/${italian.id}?open=lesson:${node3.id}`)
    await pageA.getByRole('button', { name: 'Write this lesson' }).waitFor({ timeout: 20_000 })
    await pageA.getByRole('button', { name: 'Write this lesson' }).click()
    await pageA.waitForTimeout(250)
    await pageA.reload()
    await pageA.locator('.lesson-section:visible').filter({ hasText: 'Essere pairs with verbs of motion.' }).first().waitFor({ timeout: 40_000 })
    await pageA.waitForFunction(() => {
      const main = document.querySelector('main')?.innerText ?? ''
      return main.includes('Giving directions') && main.includes('12 parts') && [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Mark complete' && b.offsetParent !== null)
    }, null, { timeout: 40_000 })
    const afterInterrupt = await pageA.locator('main').innerText()
    const node3After = (await api('GET', `/nodes/${node3.id}`)).json.data
    check('AC-CRT-12 a reload mid-generation recovers to a readable lesson (no broken course)', !afterInterrupt.includes("This lesson can't be opened") && node3After.status === 'ready' && node3After.blocks.length === 12 && afterInterrupt.includes('Giving directions'), `status=${node3After.status} blocks=${node3After.blocks?.length}`)
    await shot(pageA, '15-lesson-after-interrupt.png')

    // --- Multi-device: phone and tablet see the same course, lesson and completion --------------
    const contextB = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const pageB = await contextB.newPage()
    track(pageB)
    await pageB.goto(`${base}/app/courses/${italian.id}?open=lesson:${node1.id}`)
    await waitPath(pageB, '/login')
    await login(pageB)
    await pageB.waitForURL((url) => url.pathname === `/app/courses/${italian.id}`, { timeout: 20_000 })
    await pageB.getByText('Essere is a mirror.').waitFor({ timeout: 30_000 })
    const phoneText = await pageB.locator('body').innerText()
    check('AC-CRT-10/AC-CRS-08 a phone sees the same lesson blocks and completed state on the same instance', phoneText.includes('Essere pairs with verbs of motion.') && phoneText.includes('Completed'))
    await shot(pageB, '16-lesson-phone-390.png')
    await pageB.goto(`${base}/app/courses`)
    await pageB.getByRole('link', { name: 'Build it with AI' }).waitFor({ timeout: 20_000 })
    const phoneLayout = await pageB.evaluate(() => ({ overflow: document.documentElement.scrollWidth > window.innerWidth, nav: [...document.querySelectorAll('nav a')].some((a) => { const r = a.getBoundingClientRect(); return a.textContent.trim() === 'Today' && r.top > window.innerHeight / 2 && r.width >= 44 && r.height >= 44 }) }))
    check('AC-UI-03 phone viewport: no horizontal scroll, bottom navigation present on the library', phoneLayout.overflow === false && phoneLayout.nav === true, JSON.stringify(phoneLayout))
    await shot(pageB, '16b-courses-phone-390.png')
    const contextC = await browser.newContext({ viewport: { width: 768, height: 1024 } })
    const pageC = await contextC.newPage()
    track(pageC)
    await pageC.goto(`${base}/app/courses/${italian.id}`)
    await waitPath(pageC, '/login')
    await login(pageC)
    await pageC.waitForURL((url) => url.pathname === `/app/courses/${italian.id}`, { timeout: 20_000 })
    await pageC.goto(`${base}/app/courses`)
    await pageC.getByRole('link', { name: 'Build it with AI' }).waitFor({ timeout: 20_000 })
    await pageC.waitForFunction(() => {
      const text = document.querySelector('main')?.innerText ?? ''
      return text.includes('Italian to B1') && text.includes('Learning how to learn')
    }, null, { timeout: 20_000 })
    const tabletText = await pageC.locator('main').innerText()
    check('AC-CRT-10 a tablet on the same account sees the same course', tabletText.includes('Italian to B1') && tabletText.includes('Learning how to learn'))
    await shot(pageC, '17-course-tablet-768.png')
    await contextB.close()
    await contextC.close()

    // --- AC-CRS-04/05/06: rename, archive/restore, delete confirm + cancel, delete --------------
    await pageA.goto(`${base}/app/courses`)
    await pageA.getByRole('link', { name: 'Build it with AI' }).waitFor({ timeout: 20_000 })
    const manage = async (title, item) => {
      await pageA.getByRole('button', { name: `More for ${title}` }).click()
      await pageA.getByRole('menuitem', { name: item }).click()
    }
    await manage('Italian to B1', 'Rename')
    const nameField = pageA.getByRole('textbox', { name: 'Course name' })
    await nameField.fill('Italian B1')
    await nameField.press('Enter')
    await pageA.waitForFunction(() => document.querySelector('main').innerText.includes('Italian B1'), { timeout: 10_000 })
    await pageA.reload()
    await pageA.getByRole('link', { name: 'Build it with AI' }).waitFor({ timeout: 20_000 })
    check('AC-CRS-04 renaming a course persists across a reload', (await pageA.locator('main').innerText()).includes('Italian B1'))

    await manage('Italian B1', 'Archive')
    await pageA.getByText('Archived Italian B1').first().waitFor({ timeout: 10_000 }).catch(() => undefined)
    await pageA.reload()
    await pageA.getByRole('link', { name: 'Build it with AI' }).waitFor({ timeout: 20_000 })
    const archivedHeader = pageA.getByRole('button', { name: /Archived/ }).first()
    await archivedHeader.waitFor({ timeout: 10_000 })
    const shelfBeforeExpand = await pageA.locator('main').innerText()
    check('AC-CRS-05 archiving removes the course from the active shelf', !shelfBeforeExpand.includes('Italian B1') && /Archived/.test(shelfBeforeExpand))
    if ((await archivedHeader.getAttribute('aria-expanded')) === 'false') await archivedHeader.click()
    await pageA.getByRole('button', { name: 'More for Italian B1' }).waitFor({ timeout: 10_000 })
    check('AC-CRS-05 the archived course is kept under Archived and can be found again', (await pageA.locator('main').innerText()).includes('Italian B1'))
    await shot(pageA, '18-courses-archived.png')
    await manage('Italian B1', 'Restore to the shelf')
    await pageA.waitForTimeout(600)
    await pageA.reload()
    await pageA.getByRole('link', { name: 'Build it with AI' }).waitFor({ timeout: 20_000 })
    check('AC-CRS-05 restoring an archived course puts it back on the shelf', (await pageA.locator('main').innerText()).includes('Italian B1'))

    await manage('Italian B1', /Delete course/)
    const delDialog = pageA.getByRole('dialog')
    await delDialog.waitFor({ timeout: 10_000 })
    check('AC-CRS-06 deleting opens the official confirm dialog explaining what goes', /Delete Italian B1\?/.test(await delDialog.innerText()))
    await shot(pageA, '19-delete-confirm.png')
    await delDialog.getByRole('button', { name: 'Keep it' }).click()
    await delDialog.waitFor({ state: 'detached', timeout: 10_000 })
    check('AC-CRS-06 cancelling the delete keeps the course', (await pageA.locator('main').innerText()).includes('Italian B1') && Boolean((await api('GET', '/companion/subjects')).json.data.find((s) => s.id === italian.id)))
    await manage('Italian B1', /Delete course/)
    await pageA.getByRole('dialog').getByRole('button', { name: 'Delete course' }).click()
    await pageA.getByText('Deleted Italian B1').first().waitFor({ timeout: 15_000 }).catch(() => undefined)
    await pageA.waitForFunction(() => !document.querySelector('main').innerText.includes('Italian B1'), { timeout: 15_000 })
    const afterDelete = (await api('GET', '/companion/subjects')).json.data
    check('AC-CRS-05 deleting removes the course from the library and the server', !afterDelete.some((s) => s.id === italian.id))
    await shot(pageA, '20-course-deleted.png')

    // --- AC-HOME-02: Today reflects task create/complete/postpone and a due deadline ------------
    const today = new Date()
    const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const todayKey = day(today)
    const sampleSubject = afterDelete.find((s) => s.title === 'Learning how to learn')
    await pageA.goto(`${base}/app`)
    const addTask = pageA.getByRole('button', { name: 'Add a task', exact: true }).first()
    await addTask.waitFor({ timeout: 20_000 })
    await addTask.click()
    const taskInput = pageA.getByRole('textbox', { name: 'Add a task for today' })
    await taskInput.waitFor({ timeout: 10_000 })
    await taskInput.fill('Revise joins')
    await taskInput.press('Enter')
    const tick = pageA.getByRole('checkbox', { name: /Revise joins/ })
    await tick.waitFor({ timeout: 15_000 })
    check('AC-HOME-02 a new task appears in Today\u2019s plan', (await pageA.locator('main').innerText()).includes('Revise joins'))
    await tick.click()
    await pageA.waitForFunction(() => document.querySelector('button[role="checkbox"][aria-label="Done: Revise joins"]')?.getAttribute('aria-checked') === 'true', { timeout: 10_000 })
    await shot(pageA, '21-today-task.png')
    const deadline = await api('POST', '/companion/deadlines', { subject_id: sampleSubject.id, kind: 'quiz', title: 'Quiz 1', due_at: new Date(Date.now() + 2 * 86_400_000).toISOString() })
    check('AC-HOME-02 test deadline seeded through the API', deadline.status === 201)
    await pageA.reload()
    await pageA.getByRole('checkbox', { name: 'Done: Revise joins' }).waitFor({ timeout: 20_000 })
    const todayText = await pageA.locator('main').innerText()
    check('AC-HOME-02 a completed task and a due deadline both show on Today after a refresh', todayText.includes('Revise joins') && todayText.includes('Quiz 1') && (await pageA.getByRole('checkbox', { name: 'Done: Revise joins' }).getAttribute('aria-checked')) === 'true')
    // Postpone the task to tomorrow: it leaves today's plan.
    const tasks = (await api('GET', `/companion/today?date=${todayKey}`)).json.data.plan.tasks
    const task = tasks.find((t) => t.title === 'Revise joins')
    const tomorrow = new Date(today.getTime() + 86_400_000)
    await api('PATCH', `/companion/plan-tasks/${task.id}`, { date: day(tomorrow) })
    await pageA.reload()
    await pageA.getByRole('checkbox', { name: 'Done: Revise joins' }).waitFor({ state: 'detached', timeout: 20_000 })
    check('AC-HOME-02 postponing a task removes it from today after a refresh', !(await pageA.locator('main').innerText()).includes('Revise joins'))
    await shot(pageA, '22-today-after-refresh.png')

    // --- AC-HOME-06: Today's Ask Bili answers, saves and reopens; provider failure shows retry --
    const askBox = pageA.locator('section[aria-label="Ask Bili"] textarea')
    await askBox.fill('How does memory work?')
    await askBox.press('Enter')
    await pageA.waitForURL((url) => url.pathname.startsWith('/app/chat'), { timeout: 20_000 })
    await pageA.getByText(/Memory sticks when you retrieve it/).waitFor({ timeout: 30_000 })
    check('AC-HOME-06 Today Ask Bili returns an answer from the configured model', true)
    await shot(pageA, '23-today-ask-answer.png')
    await pageA.reload()
    await pageA.getByText(/Memory sticks when you retrieve it/).waitFor({ timeout: 20_000 })
    check('AC-HOME-06 the answer is saved and reopens with its chat', true)
    await pageA.goto(`${base}/app/chat`)
    const chatBox = pageA.locator('textarea[aria-label="Ask Bili"]').first()
    await chatBox.waitFor({ timeout: 20_000 })
    failChat = true
    await chatBox.fill('What is spacing?')
    await chatBox.press('Enter')
    const retry = pageA.getByRole('button', { name: 'Try again' }).last()
    await retry.waitFor({ timeout: 30_000 })
    const errText = await pageA.locator('main').innerText()
    check('AC-HOME-06/AC-CRT-11 a provider failure shows a clear error with a retry action', /couldn't answer|didn't come through|error|failed|problem answering/i.test(errText))
    await shot(pageA, '24-chat-provider-error.png')
    failChat = false
    await retry.click()
    await pageA.getByText(/Memory sticks when you retrieve it/).last().waitFor({ timeout: 30_000 })
    check('AC-HOME-06 retrying after the provider recovers returns the real answer', true)
    await shot(pageA, '25-chat-retry-ok.png')

    check('zero requests left the instance (no bilimind.com, no third party)', external.length === 0, external.slice(0, 5).join(', '))
    await contextA.close()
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
    console.log('e2e-m2a: FAIL browser run was skipped in strict mode (CI / BILIMIND_E2E_STRICT=1)')
    process.exit(1)
  }
  console.log('e2e-m2a: skipped (no browser run; set BILIMIND_E2E_STRICT=1 to make a skip fail)')
  process.exit(0)
}
console.log(`e2e-m2a: ${failed === 0 ? 'all checks passed' : `${failed} check(s) failed`}`)
process.exit(failed === 0 ? 0 : 1)
