// Browser end-to-end checks of the M4 acceptance A slice (DEV-86): global search, material uploads, links, folder
// course building, settings/integrations and the Notion export door. Runs the built web host
// (apps/web/dist/main.cjs) with the built SPA and a real Chromium browser; no external network, no spend.
// Covers AC-SRC-01..13, AC-HOST-02/05, AC-CRT-04, AC-SET-05 in
// docs/product/bilimind-self-hosted-web-acceptance-criteria.md.
//
// Prerequisites (same as the CI web smoke job):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-m4a.mjs
// Screenshots land in docs/qa/m4a-evidence/ (override with M4A_EVIDENCE_DIR).
// Set BILIMIND_E2E_STRICT=1 (or CI=true) to make a skipped browser run exit 1.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const repo = resolve(webDir, '..', '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')
const evidenceDir = process.env.M4A_EVIDENCE_DIR || join(repo, 'docs', 'qa', 'm4a-evidence')
const STRICT = process.env.CI === 'true' || process.env.BILIMIND_E2E_STRICT === '1'
const PASSWORD = 'e2e m4a password 2026!'
const dir = mkdtempSync(join(tmpdir(), 'bm-web-m3a-m4a-'))
mkdirSync(evidenceDir, { recursive: true })

const requireFromCompanion = createRequire(join(webDir, '..', 'companion', 'package.json'))
const { strToU8, zipSync } = requireFromCompanion('fflate')

let failed = 0
let xfailed = 0
let skipped = false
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

let chromium
try {
  ;({ chromium } = requireFromCompanion('playwright-core'))
} catch (error) {
  console.log(`SKIP playwright-core is not installed: ${error instanceof Error ? error.message : error}`)
  skipped = true
}

async function launchBrowser() {
  for (const options of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) {
    try {
      return await chromium.launch({ headless: true, ...options })
    } catch { /* try the next installed browser */ }
  }
  return null
}

/**
 * A local OpenAI-compatible provider that answers the folder pipeline's outline, draft and check calls with fixed
 * JSON. It keeps the browser e2e offline and spend-free while the real pipeline and worker still run.
 */
async function startFakeProvider() {
  const outline = {
    course_title: 'Biology Basics from the Folder',
    allows_code: false,
    nodes: [
      { key: 'concept_a', title: 'Concept A', summary: 'Understand why concept A behaves as it does and apply it to the source notes.', concept_key: 'concept_a', track: 'core', archetype: 'conceptual', estimated_minutes: 20 },
      { key: 'fact_a', title: 'Fact A', summary: 'Know the terms and values of fact A cold before moving on to the next topic.', concept_key: 'fact_a', track: 'core', archetype: 'factual', estimated_minutes: 20 },
      { key: 'concept_b', title: 'Concept B', summary: 'Understand why concept B behaves as it does and apply it to the source notes.', concept_key: 'concept_b', track: 'core', archetype: 'conceptual', estimated_minutes: 20 },
      { key: 'proc_a', title: 'Procedure A', summary: 'Do the steps of procedure A in order because doing them out of order fails.', concept_key: 'proc_a', track: 'core', archetype: 'procedural', estimated_minutes: 20 },
      { key: 'diag_a', title: 'Diagnosis A', summary: 'Work backwards from symptoms shown in the notes to the cause behind them.', concept_key: 'diag_a', track: 'core', archetype: 'diagnostic', estimated_minutes: 20 },
      { key: 'fact_b', title: 'Fact B', summary: 'Know the terms and values of fact B cold before moving on to the next topic.', concept_key: 'fact_b', track: 'core', archetype: 'factual', estimated_minutes: 20 },
      { key: 'capstone', title: 'Capstone Project', summary: 'Build the real thing end to end from the source notes and get it judged.', concept_key: 'capstone', track: 'core', archetype: 'performance', estimated_minutes: 30 },
    ],
    further: [],
  }
  const draft = {
    blocks: [
      { type: 'explainer', payload: { markdown: '## Overview\n\nThe source material explains this topic in a few clear paragraphs.\n' }, source_material_ids: [1] },
      { type: 'key_points', payload: { points: ['First key point from the notes', 'Second key point from the notes'] }, source_material_ids: [1] },
      { type: 'project', payload: { title: 'Practice task', brief_markdown: 'Summarise the material in your own words.' }, source_material_ids: [1] },
    ],
  }
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => { raw += chunk })
    req.on('end', () => {
      if (!raw) { res.writeHead(404); res.end(); return }
      let body
      try { body = JSON.parse(raw) } catch { res.writeHead(400); res.end(); return }
      const system = String(body.messages?.[0]?.content ?? '')
      let reply = { items: [] }
      if (system.includes('"relabels"')) reply = { relabels: [] }
      else if (system.includes('"course_title"')) reply = outline
      else if (system.includes('"blocks"') && system.includes('"payload"')) reply = draft
      else if (system.includes('"errors"')) reply = { errors: [] }
      else if (system.includes('"assessments"')) reply = { assessments: [{ kind: 'essay', prompt: 'Explain the mechanism in your own words.', bloom: 'create', grader: 'self', max_score: 5 }] }
      const content = JSON.stringify(reply)
      if (!body.stream) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 50, completion_tokens: 50 } }))
        return
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`)
      res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 50, completion_tokens: 50 } })}\n\n`)
      res.end('data: [DONE]\n\n')
    })
  })
  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolveClose) => { server.closeAllConnections?.(); server.close(() => resolveClose()) }),
  }
}

async function startHost() {
  const child = spawn(process.execPath, [mainCjs], {
    env: {
      ...process.env,
      BILIMIND_DATA_DIR: join(dir, 'data'),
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
  child.stderr.on('data', (chunk) => (stderr += chunk))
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

let host
let base
let browser
let token
let fakeProvider
try {
  if (!skipped) {
    host = await startHost()
    base = host.base
    browser = await launchBrowser()
    if (!browser) skipped = true
  }
  if (skipped && STRICT) {
    console.log('FAIL strict mode: browser e2e was skipped')
    failed++
  }
  if (!skipped) {
    const external = []
    const pageErrors = []
    const failedResponses = []
    const ownOrigins = new Set([new URL(base).origin])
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
      page.on('response', (response) => {
        if (response.status() >= 400) failedResponses.push(`${response.status()} ${new URL(response.url()).pathname}`)
      })
    }
    const api = async (method, path, body, auth = token) => {
      const headers = {}
      if (auth) headers.authorization = `Bearer ${auth}`
      let payload
      if (body instanceof FormData) payload = body
      else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body) }
      const res = await fetch(`${base}/api${path}`, { method, headers, body: payload })
      const text = await res.text()
      let json = null
      try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
      return { status: res.status, json, text, headers: res.headers }
    }
    const until = async (fn, ms = 12_000, step = 120) => {
      const started = Date.now()
      while (Date.now() - started < ms) {
        try { const value = await fn(); if (value) return value } catch { /* keep trying */ }
        await new Promise((r) => setTimeout(r, step))
      }
      return null
    }
    const shot = async (page, name) => {
      await page.screenshot({ path: join(evidenceDir, name) })
      console.log(`SHOT ${name}`)
    }
    const login = async (page) => {
      await page.goto(`${base}/login`)
      await page.getByRole('textbox', { name: /password/i }).fill(PASSWORD)
      await page.getByRole('button', { name: /^sign in$/i }).click()
      await page.waitForURL((url) => url.pathname === '/app', { timeout: 20_000 })
    }
    const section = async (name, fn) => {
      try {
        await fn()
      } catch (error) {
        const message = String(error?.message ?? error).replace(/\s+/g, ' ').slice(0, 600)
        check(`${name} section completed`, false, message)
      }
    }

    // Seed the API token and a course + note the search and upload checks can find.
    const signIn = await api('POST', '/auth/login', { password: PASSWORD })
    token = signIn.json.token
    const course = (await api('POST', '/companion/subjects', { title: 'Biology', format: 'path' })).json.data
    const seededNoteId = crypto.randomUUID()
    await api('POST', '/companion/items', {
      id: seededNoteId, kind: 'page', subject_id: course.id, title: 'Photosynthesis notes',
      preview: 'Chlorophyll absorbs light energy in the thylakoid membrane.',
      meta: { template: 'blank', props: { fresh: true } }, source: 'made',
    })

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
    // File pickers: the app opens them from hidden inputs with input.click(). Tag the input instead of raising a
    // native dialog, so setInputFiles drives the real change handler.
    await context.addInitScript(() => {
      window.__fileSeq = 0
      const orig = HTMLInputElement.prototype.click
      HTMLInputElement.prototype.click = function () {
        if (this.type === 'file') {
          if (!this.isConnected) document.body.appendChild(this)
          this.setAttribute('data-pw-file', String(++window.__fileSeq))
          return
        }
        return orig.call(this)
      }
    })
    const page = await context.newPage()
    page.setDefaultTimeout(25_000)
    track(page)
    await login(page)

    /**
     * A local OpenAI-compatible provider for the one lesson the search guards need: it answers the writer's
     * classification and expansion calls with fixed JSON, so the real writer runs offline and spend-free.
     */
    async function startLessonProvider() {
      const { createServer } = await import('node:http')
      const lesson = {
        blocks: [
          { type: 'explainer', payload: { markdown: 'Photosynthesis converts light energy into chemical energy inside the chloroplast.' } },
          { type: 'key_points', payload: { points: ['Light strikes the leaf', 'Water splits', 'Sugar forms'] } },
          { type: 'diagram', payload: { format: 'mermaid', source: 'flowchart TD\n  A[Light] --> B[Sugar]', caption: 'Light to sugar', alt_text: 'Light energy becomes sugar' } },
          { type: 'analogy', payload: { markdown: 'A chloroplast is a solar panel.', breaks_down_when: 'Panels do not split water.' } },
          { type: 'example', payload: { title: 'The stroma', markdown: 'The stroma holds the granumstack enzyme Rubisco for carbon fixation.' } },
          { type: 'misconception', payload: { belief: 'Plants get food from soil.', why_it_seems_right: 'They grow in soil.', what_is_true: 'They make sugar from light.', tell: 'Check for sunlight.' } },
          { type: 'reflection', payload: { prompt: 'Where does the stroma sit?' } },
        ],
      }
      const server = createServer((req, res) => {
        let raw = ''
        req.on('data', (chunk) => { raw += chunk })
        req.on('end', () => {
          if (!raw) { res.writeHead(404); res.end(); return }
          let body
          try { body = JSON.parse(raw) } catch { res.writeHead(400); res.end(); return }
          const system = String(body.messages?.[0]?.content ?? '')
          const user = String(body.messages?.at(-1)?.content ?? '')
          let reply = { assessments: [] }
          if (system.includes('You classify one lesson')) reply = { archetype: 'conceptual' }
          else if (user.includes('ARCHETYPE:')) reply = lesson
          const content = JSON.stringify(reply)
          if (!body.stream) {
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 50, completion_tokens: 50 } }))
            return
          }
          res.writeHead(200, { 'content-type': 'text/event-stream' })
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`)
          res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 50, completion_tokens: 50 } })}\n\n`)
          res.end('data: [DONE]\n\n')
        })
      })
      await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
      return {
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((resolveClose) => { server.closeAllConnections?.(); server.close(() => resolveClose()) }),
      }
    }

    /** A text can also sit in mobile-only chrome that is hidden at this viewport; wait for a visible carrier. */
    const waitVisibleText = (page, text, timeout = 15_000) => page.waitForFunction((needle) => {
      return [...document.querySelectorAll('body *')].some((el) => {
        if (el.children.length > 0) return false
        if (!(el.textContent || '').includes(needle)) return false
        const rect = el.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      })
    }, text, { timeout })

    /** Wait for `#block-<id>` to be in the active pane, flashing the anchor ring, then for its smooth scroll to settle. */
    async function waitBlockFlashInView(page, id, timeout = 12_000) {
      await page.waitForFunction((blockId) => {
        const el = document.getElementById(`block-${blockId}`)
        if (!el || el.closest('[inert]')) return false
        if (!(el.style.boxShadow || '').includes('0 0 0 8px')) return false
        const rect = el.getBoundingClientRect()
        return rect.top >= 0 && rect.top < window.innerHeight - 40 && rect.bottom > 0
      }, id, { timeout })
      return page.evaluate(async (blockId) => {
        const el = document.getElementById(`block-${blockId}`)
        if (!el) return { settled: false, flashed: false }
        let last = el.getBoundingClientRect().top
        let stable = 0
        let flashed = false
        const started = Date.now()
        while (Date.now() - started < 3000) {
          if ((el.style.boxShadow || '').includes('0 0 0 8px')) flashed = true
          await new Promise((r) => setTimeout(r, 60))
          const top = el.getBoundingClientRect().top
          if (Math.abs(top - last) < 0.5) stable += 1
          else stable = 0
          last = top
          if (stable >= 3) break
        }
        if ((el.style.boxShadow || '').includes('0 0 0 8px')) flashed = true
        return { settled: stable >= 3, flashed, top: Math.round(last) }
      }, id)
    }
    const blockFlashState = (page, id) => page.evaluate((blockId) => {
      const el = document.getElementById(`block-${blockId}`)
      if (!el) return { exists: false }
      const rect = el.getBoundingClientRect()
      return {
        exists: true,
        inert: Boolean(el.closest('[inert]')),
        boxShadow: el.style.boxShadow || '',
        inView: rect.top >= 0 && rect.top < window.innerHeight - 40 && rect.bottom > 0,
        top: Math.round(rect.top),
      }
    }, id)
    const waitBlockFlashGone = (page, id, timeout = 6000) => page.waitForFunction((blockId) => {
      const el = document.getElementById(`block-${blockId}`)
      return !el || !el.style.boxShadow
    }, id, { timeout })

    /* ---------- AC-SRC-01/02/03, AC-HOST-02: global search ---------- */
    await section('search', async () => {
      // The official palette (ShellSearchPalette + useSearch + GET /api/search, DEV-97 R7) searches four hit kinds:
      // a course, a written lesson, a block inside that lesson, and materials. The lesson is written by the real
      // writer against a local provider so its block carries a phrase that exists only in the lesson body.
      const lessonProvider = await startLessonProvider()
      try {
        const credential = await api('POST', '/credentials', {
          provider: 'custom', base_url: `${lessonProvider.url}/v1`, models: { fast: 'fake-fast', smart: 'fake-smart' },
          key: `sk-${'a'.repeat(24)}`, label: 'E2E search lesson provider',
        })
        if (credential.status !== 201) throw new Error(`could not configure the lesson provider: ${credential.status} ${credential.text.slice(0, 200)}`)
        const topicId = crypto.randomUUID()
        const topic = await api('POST', '/companion/topics', { id: topicId, subject_id: course.id, title: 'Photosynthesis', summary: 'Overview of leaflight reactions.' })
        if (topic.status !== 201) throw new Error(`could not seed the topic: ${topic.status} ${topic.text.slice(0, 200)}`)
        const bridge = await api('POST', `/companion/topics/${topicId}/lesson`)
        if (bridge.status !== 200) throw new Error(`could not bridge the topic: ${bridge.status} ${bridge.text.slice(0, 200)}`)
        const nodeId = bridge.json.data.node_id
        const expand = await api('POST', `/courses/${bridge.json.data.course_id}/expand`, { node_ids: [nodeId] })
        if (expand.status !== 202) throw new Error(`lesson write was not accepted: ${expand.status} ${expand.text.slice(0, 200)}`)
        const node = await until(async () => {
          const ready = (await api('GET', `/nodes/${nodeId}`)).json?.data
          return ready?.status === 'ready' ? ready : null
        }, 30_000)
        if (!node) throw new Error(`lesson ${nodeId} was not written in time`)
        const blockId = node.blocks?.find((block) => JSON.stringify(block.payload ?? {}).includes('granumstack'))?.id
        if (!blockId) throw new Error('the written lesson has no block carrying the unique phrase')

        const otherCourse = (await api('POST', '/companion/subjects', { title: 'Chemistry', format: 'path' })).json.data
        await api('POST', '/companion/items', {
          id: crypto.randomUUID(), kind: 'page', subject_id: course.id, title: 'Gradient notes',
          preview: 'Stochastic gradient descent converges on convex functions.', meta: { template: 'blank', props: { fresh: true } }, source: 'made',
        })
        await api('POST', '/companion/items', {
          id: crypto.randomUUID(), kind: 'page', subject_id: otherCourse.id, title: 'Gradient curves',
          preview: 'Gradient curves and rate laws in chemistry.', meta: { template: 'blank', props: { fresh: true } }, source: 'made',
        })
        // A topic whose course was never mirrored stays unbridged: its hit locator is ?open=topic:<topicId>.
        const otherTopicId = crypto.randomUUID()
        await api('POST', '/companion/topics', { id: otherTopicId, subject_id: otherCourse.id, title: 'Cell respiration', summary: 'Mitochondria and the Krebs cycle.' })
        const looseNoteId = crypto.randomUUID()
        await api('POST', '/companion/items', {
          id: looseNoteId, kind: 'page', title: 'Notebook entry', preview: 'An eigenvalue trick for the determinant.',
          meta: { template: 'blank', props: { fresh: true } }, source: 'made',
        })

        const globalSearch = page.getByRole('dialog', { name: 'Search', exact: true })
        const openSearch = async () => {
          await page.keyboard.press('Control+k')
          await globalSearch.waitFor({ state: 'visible', timeout: 10_000 })
          return globalSearch
        }
        const openAtNotes = async () => {
          await page.goto(`${base}/app/notes`)
          await page.getByRole('button', { name: 'New note' }).waitFor({ timeout: 15_000 })
        }

        await openAtNotes()

        // --- entry and states (R7.2) ---
        const dialog = await openSearch()
        const combo = dialog.getByRole('combobox')
        const focused = await combo.evaluate((el) => el === document.activeElement)
        check('AC-SRC-01 Ctrl+K opens the official global search palette with the field focused', focused)
        const idleText = await dialog.innerText()
        check('AC-SRC-01 idle state shows the search hint before anything is typed', /Search across every course, every lesson and every file you have added\./.test(idleText), idleText.replace(/\s+/g, ' ').slice(0, 100))

        await combo.fill('a')
        await dialog.getByText('Keep typing — two letters is enough.').waitFor({ state: 'visible', timeout: 5000 })
        check('AC-SRC-01 a one-letter query shows the short-state hint instead of searching', true)

        await combo.fill('photosynthesis')
        await dialog.getByRole('option', { name: /Photosynthesis notes/ }).first().waitFor({ timeout: 8000 })
        const readyText = await dialog.innerText()
        check('AC-SRC-01 keyword search finds the seeded note and groups results (Lessons, Content, Materials)',
          /Lessons/.test(readyText) && /Content/.test(readyText) && /Materials/.test(readyText) && /Photosynthesis notes/.test(readyText),
          readyText.replace(/\s+/g, ' ').slice(0, 120))
        await shot(page, '10-search-results.png')

        await combo.fill('granumstack')
        const blockRow = dialog.getByRole('option').filter({ hasText: 'granumstack' }).first()
        await blockRow.waitFor({ state: 'visible', timeout: 8000 })
        const marks = await dialog.locator('mark').allInnerTexts()
        check('AC-SRC-01 content search finds a phrase that exists only in a lesson block, rendered as <mark>',
          /granumstack/i.test(marks.join(' ')) && /Content/.test(await dialog.innerText()), `marks=${marks.join(',')}`)

        // The first acceptance round's XFAIL: the local CompanionPalette matched titles only; the official search
        // reaches the note's preview body too.
        await combo.fill('chlorophyll')
        const bodyHit = await until(async () => {
          const rows = dialog.getByRole('option', { name: /Photosynthesis notes/ })
          if ((await rows.count()) === 0) return null
          return /chlorophyll/i.test((await dialog.locator('mark').allInnerTexts()).join(' ')) ? true : null
        }, 5000)
        check('AC-SRC-01 content search: a phrase that exists only in the note body finds the note, highlighted', Boolean(bodyHit))

        await combo.fill('zzzznothingmatches')
        await dialog.getByText('Nothing matches').waitFor({ state: 'visible', timeout: 8000 })
        const emptyText = await dialog.innerText()
        check('AC-SRC-01 a query that matches nothing shows the empty state with nothing-to-search guidance',
          /zzzznothingmatches/.test(emptyText) && /Lessons nobody has written yet have nothing to search\./.test(emptyText), emptyText.replace(/\s+/g, ' ').slice(0, 120))

        // --- failed state and retry (R7.2): a failed request shows the reason and Try again, and retry re-runs it ---
        await page.route('**/api/search**', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Search is down for this check.' }) }))
        await combo.fill('photo')
        await dialog.getByRole('button', { name: 'Try again' }).waitFor({ state: 'visible', timeout: 8000 })
        const failedText = await dialog.innerText()
        check('AC-SRC-01 a failed search shows the failure reason and a Try again control',
          /Search is down for this check\./.test(failedText) && /Try again/.test(failedText), failedText.replace(/\s+/g, ' ').slice(0, 120))
        await page.unroute('**/api/search**')
        await dialog.getByRole('button', { name: 'Try again' }).click()
        await dialog.getByRole('option', { name: /Photosynthesis notes/ }).first().waitFor({ state: 'visible', timeout: 8000 })
        check('AC-SRC-01 Try again re-runs the failed search and shows its results', (await dialog.getByRole('option').count()) > 0)
        // The Try again button unmounts once results arrive, so focus goes back to the field before Escape closes the palette.
        await combo.focus()

        // The API locator the palette navigates by: highlights use private-use marks and a block carries its anchor.
        const shellSearch = await fetch(`${base}/api/search?q=granumstack`, { headers: { authorization: `Bearer ${token}` } })
        const shellData = shellSearch.status === 200 ? (await shellSearch.json()).data : null
        const blockHit = shellData?.groups?.flatMap((group) => group.results ?? []).find((hit) => hit.kind === 'block')
        check('AC-SRC-01/AC-HOST-02 GET /api/search answers the palette contract with highlight marks and the block locator',
          shellSearch.status === 200 && blockHit?.url === `/app/courses/${course.id}?open=lesson:${nodeId}#block-${blockId}` && String(blockHit?.snippet).includes('\uE000granumstack\uE001'),
          `status=${shellSearch.status} url=${blockHit?.url ?? 'none'}`)
        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'hidden', timeout: 5000 })

        // --- four hit kinds navigate by hit.url (AC-SRC-02) ---
        {
          const d = await openSearch()
          await d.getByRole('combobox').fill('biology')
          const row = d.getByRole('option').filter({ hasText: 'Biology' }).first()
          await row.waitFor({ state: 'visible', timeout: 8000 })
          await row.click()
          await page.waitForURL((url) => url.pathname === `/app/courses/${course.id}`, { timeout: 10_000 })
          await waitVisibleText(page, 'Biology')
          check('AC-SRC-02 a course hit opens /app/courses/<subjectId>', page.url().replace(base, '') === `/app/courses/${course.id}`, page.url().replace(base, ''))
        }

        await openAtNotes()
        {
          const d = await openSearch()
          await d.getByRole('combobox').fill('leaflight')
          const row = d.getByRole('option').filter({ hasText: 'Photosynthesis' }).first()
          await row.waitFor({ state: 'visible', timeout: 8000 })
          await row.click()
          await page.waitForURL((url) => url.pathname === `/app/courses/${course.id}` && url.searchParams.get('open') === `lesson:${nodeId}`, { timeout: 10_000 })
          await page.getByText('Photosynthesis converts light energy into chemical energy inside the chloroplast.').waitFor({ state: 'visible', timeout: 15_000 })
          check('AC-SRC-02 a lesson hit opens ?open=lesson:<nodeId> and reads the lesson', page.url().includes(`?open=lesson:${nodeId}`), page.url().replace(base, ''))
        }

        await openAtNotes()
        {
          const d = await openSearch()
          await d.getByRole('combobox').fill('granumstack')
          const row = d.getByRole('option').filter({ hasText: 'granumstack' }).first()
          await row.waitFor({ state: 'visible', timeout: 8000 })
          await row.click()
          await page.waitForURL((url) => url.pathname === `/app/courses/${course.id}` && url.hash === `#block-${blockId}`, { timeout: 10_000 })
          const settle = await waitBlockFlashInView(page, blockId)
          const state = await blockFlashState(page, blockId)
          await shot(page, '11-search-block-anchor.png')
          check('AC-SRC-02 a block hit opens ?open=lesson:<nodeId>#block-<blockId> and lands on the block', page.url().includes(`?open=lesson:${nodeId}#block-${blockId}`), page.url().replace(base, ''))
          check('AC-SRC-02 the target block scrolls into the active pane and flashes the anchor ring',
            Boolean(state.exists) && !state.inert && state.inView && settle.settled && settle.flashed, JSON.stringify({ ...state, settle }))

          // Cold arrival at the same deep link (fresh document, no palette involved).
          const cold = await context.newPage()
          track(cold)
          try {
            await cold.goto(`${base}/app/courses/${course.id}?open=lesson:${nodeId}#block-${blockId}`)
            const coldSettle = await waitBlockFlashInView(cold, blockId)
            const coldState = await blockFlashState(cold, blockId)
            check('AC-SRC-02 a cold open of the block deep link lands on the block and flashes it',
              Boolean(coldState.exists) && !coldState.inert && coldState.inView && coldSettle.settled && coldSettle.flashed, JSON.stringify({ ...coldState, settle: coldSettle }))
          } finally {
            await cold.close()
          }

          // Choosing the same hit again changes no route, so the highlight must be requested imperatively.
          await waitBlockFlashGone(page, blockId)
          const beforeUrl = page.url()
          const again = await openSearch()
          await again.getByRole('combobox').fill('granumstack')
          const rowAgain = again.getByRole('option').filter({ hasText: 'granumstack' }).first()
          await rowAgain.waitFor({ state: 'visible', timeout: 8000 })
          await rowAgain.click()
          const repeatSettle = await waitBlockFlashInView(page, blockId)
          const repeatState = await blockFlashState(page, blockId)
          check('AC-SRC-02 choosing the same block hit again on the same route flashes it again',
            page.url() === beforeUrl && Boolean(repeatState.exists) && repeatState.inView && repeatSettle.settled && repeatSettle.flashed, JSON.stringify({ ...repeatState, settle: repeatSettle }))

          const recent = await openSearch()
          const recentText = await recent.innerText()
          check('AC-SRC-01 a search that led somewhere is kept under Recent', /Recent/.test(recentText) && /granumstack/.test(recentText), recentText.replace(/\s+/g, ' ').slice(0, 100))
          await recent.getByRole('button', { name: 'granumstack' }).click()
          await recent.getByRole('option').filter({ hasText: 'granumstack' }).first().waitFor({ state: 'visible', timeout: 8000 })
          const recentValue = await recent.getByRole('combobox').inputValue()
          check('AC-SRC-01 a recent search re-runs in place', recentValue === 'granumstack', `value=${recentValue}`)
          // The clicked recent row unmounts, so focus is no longer inside the dialog; Ctrl+K toggles it closed.
          await page.keyboard.press('Control+k')
          await recent.waitFor({ state: 'hidden', timeout: 5000 })
        }

        await openAtNotes()
        {
          const d = await openSearch()
          await d.getByRole('combobox').fill('thylakoid')
          const row = d.getByRole('option').filter({ hasText: 'Photosynthesis notes' }).first()
          await row.waitFor({ state: 'visible', timeout: 8000 })
          await row.click()
          await page.waitForURL((url) => url.pathname === `/app/courses/${course.id}` && url.searchParams.get('open') === `note:${seededNoteId}`, { timeout: 10_000 })
          await waitVisibleText(page, 'Photosynthesis notes')
          check('AC-SRC-02 an in-course material hit opens ?open=note:<itemId> and never lands on /materials',
            page.url().includes(`?open=note:${seededNoteId}`) && !page.url().includes('/materials'), page.url().replace(base, ''))
        }

        await openAtNotes()
        {
          const d = await openSearch()
          await d.getByRole('combobox').fill('eigenvalue')
          const row = d.getByRole('option').filter({ hasText: 'Notebook entry' }).first()
          await row.waitFor({ state: 'visible', timeout: 8000 })
          await row.click()
          await page.waitForURL((url) => url.pathname === `/app/notes/${looseNoteId}`, { timeout: 10_000 })
          await waitVisibleText(page, 'Notebook entry')
          check('AC-SRC-02 a loose material hit opens /app/notes/<itemId>', page.url().endsWith(`/app/notes/${looseNoteId}`), page.url().replace(base, ''))
        }

        await openAtNotes()
        {
          const d = await openSearch()
          await d.getByRole('combobox').fill('krebs')
          const row = d.getByRole('option').filter({ hasText: 'Cell respiration' }).first()
          await row.waitFor({ state: 'visible', timeout: 8000 })
          await row.click()
          await page.waitForURL((url) => url.pathname === `/app/courses/${otherCourse.id}`, { timeout: 10_000 })
          await waitVisibleText(page, 'Cell respiration')
          await waitVisibleText(page, 'Mitochondria and the Krebs cycle.')
          check('AC-SRC-02 an unbridged topic hit opens the course with the topic brief in view', page.url().replace(base, '') === `/app/courses/${otherCourse.id}`, page.url().replace(base, ''))
        }

        // --- course scope chip (AC-SRC-03) ---
        await page.evaluate(() => localStorage.clear())
        await page.goto(`${base}/app/courses/${course.id}`)
        await waitVisibleText(page, 'Biology', 20_000)
        {
          const d = await openSearch()
          const aria = await d.getByRole('combobox').getAttribute('aria-label')
          const scopeText = await d.innerText()
          check('AC-SRC-03 the course page opens search narrowed to the course with an In <course> chip',
            aria === 'Search in Biology' && /In\s+Biology/.test(scopeText), `aria=${aria}`)
          await shot(page, '12-search-scope.png')

          const scopedResponse = page.waitForResponse((response) => {
            const url = new URL(response.url())
            return url.pathname === '/api/search' && url.searchParams.get('course_id') === course.id
          }, { timeout: 10_000 }).catch(() => null)
          await d.getByRole('combobox').fill('gradient')
          await d.getByRole('option').filter({ hasText: 'Gradient notes' }).first().waitFor({ state: 'visible', timeout: 8000 })
          const answered = await scopedResponse
          const otherHits = await d.getByRole('option').filter({ hasText: 'Gradient curves' }).count()
          check('AC-SRC-03 a course-scoped search sends course_id and excludes the other course', Boolean(answered) && otherHits === 0, `scoped=${Boolean(answered)} other=${otherHits}`)

          // The first acceptance round's XFAIL: the official palette narrows to the course on screen and offers the chip.
          check('AC-SRC-03 the global search can be narrowed to the course on screen (scope/filter)',
            (await d.getByRole('button', { name: 'Search everywhere', exact: true }).count()) > 0 && (await d.getByRole('combobox').getAttribute('aria-label')) === 'Search in Biology')

          await d.getByRole('button', { name: 'Search everywhere', exact: true }).first().click()
          await d.getByRole('option').filter({ hasText: 'Gradient curves' }).first().waitFor({ state: 'visible', timeout: 8000 })
          check('AC-SRC-03 the chip x widens the search and offers Only Biology',
            (await d.getByRole('combobox').getAttribute('aria-label')) === 'Search everything' && (await d.getByRole('button', { name: 'Only Biology' }).count()) === 1)

          await d.getByRole('button', { name: 'Only Biology' }).click()
          await page.waitForFunction(() => !(document.querySelector('[role="dialog"]')?.innerText ?? '').includes('Gradient curves'), null, { timeout: 8000 })
          check('AC-SRC-03 Only Biology restores the scoped search', (await d.getByRole('combobox').getAttribute('aria-label')) === 'Search in Biology')

          await d.getByRole('combobox').fill('')
          await d.getByRole('combobox').press('Backspace')
          await d.getByRole('button', { name: 'Only Biology' }).waitFor({ state: 'visible', timeout: 5000 })
          check('AC-SRC-03 Backspace in an empty box widens the scope', (await d.getByRole('combobox').getAttribute('aria-label')) === 'Search everything')

          await d.getByRole('button', { name: 'Only Biology' }).click()
          await d.getByRole('combobox').fill('rate laws')
          await d.getByText('Nothing matches').waitFor({ state: 'visible', timeout: 8000 })
          const scopedEmpty = await d.innerText()
          // The chip x carries aria-label "Search everywhere"; the empty-state action is the button whose text says so.
          const everywhere = d.getByRole('button', { name: 'Search everywhere', exact: true }).filter({ hasText: 'Search everywhere' })
          check('AC-SRC-03 a scoped search with no match shows the official empty state and Search everywhere',
            /This search is limited to Biology\./.test(scopedEmpty) && (await everywhere.count()) === 1, scopedEmpty.replace(/\s+/g, ' ').slice(0, 120))
          await everywhere.click()
          await d.getByRole('option').filter({ hasText: 'Gradient curves' }).first().waitFor({ state: 'visible', timeout: 8000 })
          check('AC-SRC-03 Search everywhere from the empty state widens and finds the other course', (await d.getByRole('combobox').getAttribute('aria-label')) === 'Search everything')

          await page.keyboard.press('Escape')
          await d.waitFor({ state: 'hidden', timeout: 5000 })
        }

        // In-app navigation away from the course (no reload): the page's published scope must be cleared.
        await page.keyboard.press('g')
        await page.keyboard.press('n')
        await page.waitForURL((url) => url.pathname === '/app/notes', { timeout: 10_000 })
        await page.getByRole('button', { name: 'New note' }).waitFor({ state: 'visible', timeout: 15_000 })
        {
          const d = await openSearch()
          check('AC-SRC-03 leaving the course in-app clears the published scope (the next search is global)', (await d.getByRole('combobox').getAttribute('aria-label')) === 'Search everything')
          await page.keyboard.press('Escape')
          await d.waitFor({ state: 'hidden', timeout: 5000 })
        }

        // --- / still opens CompanionPalette; Ctrl+K is the global search (R7.1) ---
        await page.goto(`${base}/app`)
        await page.locator('button[title^="Search"]').first().waitFor({ state: 'visible', timeout: 20_000 })
        await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur() })
        await page.keyboard.press('/')
        await page.getByRole('dialog', { name: 'Search and ask' }).waitFor({ state: 'visible', timeout: 8000 })
        check('AC-HOST-02 bare / still opens CompanionPalette (Search and ask)', true)
        await page.keyboard.press('Control+k')
        await globalSearch.waitFor({ state: 'visible', timeout: 8000 })
        const stacked = await page.getByRole('dialog', { name: 'Search and ask' }).waitFor({ state: 'hidden', timeout: 3000 }).then(() => false).catch(() => true)
        check('AC-SRC-01 Ctrl+K swaps an open CompanionPalette for the global search without stacking', !stacked)
        await page.keyboard.press('Escape')
        await globalSearch.waitFor({ state: 'hidden', timeout: 5000 })
      } finally {
        await lessonProvider.close()
      }
    })

    /* ---------- AC-SRC-07, AC-SET-05: settings tabs and Integrations ---------- */
    await section('settings-integrations', async () => {
      await page.goto(`${base}/app/settings`)
      await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor({ timeout: 15_000 })
      const nav = page.getByRole('navigation', { name: 'Settings' })
      const tabs = (await nav.getByRole('button').allInnerTexts()).map((s) => s.trim()).filter(Boolean)
      const expectedTabs = ['Usage', 'Spending', 'Preferences', 'Integrations', 'Account', 'Plan & billing', 'API keys', 'Team', 'Local logs']
      check('AC-SET-05 web Settings offers the seven official tabs plus Spending and Local logs, in the official order', JSON.stringify(tabs) === JSON.stringify(expectedTabs), tabs.join(' | '))
      check('AC-SET-05 Settings opens on Usage by default on the web host', (await nav.getByRole('button', { name: 'Usage', exact: true }).getAttribute('aria-current')) === 'page')
      await shot(page, '20-settings-tabs.png')

      await page.goto(`${base}/app/settings?section=integrations`)
      await page.getByRole('heading', { level: 2, name: 'Integrations' }).waitFor({ timeout: 15_000 })
      await page.locator('[data-integration]').first().waitFor({ timeout: 15_000 })
      const rows = await page.locator('[data-integration]').count()
      const groupTabs = (await page.getByRole('tablist', { name: 'Kind of app' }).getByRole('tab').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim())
      check('AC-SRC-07 + AC-SET-05 /app/settings?section=integrations lists all 20 integrations in 7 groups', rows === 20 && groupTabs.length === 8 && groupTabs[0] === 'All 20', `rows=${rows} tabs=${groupTabs.join(' | ')}`)
      await page.locator('[data-integration="timetable"]').getByText('Not connected').waitFor({ timeout: 15_000 })
      await page.locator('[data-integration="classroom"]').getByText('Not available on this self-hosted instance').waitFor({ timeout: 15_000 })
      const timetableRow = (await page.locator('[data-integration="timetable"]').innerText()).replace(/\s+/g, ' ')
      const classroomRow = (await page.locator('[data-integration="classroom"]').innerText()).replace(/\s+/g, ' ')
      check('AC-SET-05 the Integrations directory shows real connection states and actions for connectable apps', /Not connected/.test(timetableRow) && /Add a link/.test(timetableRow) && /Connect/.test(classroomRow), `timetable=${timetableRow.slice(0, 120)} classroom=${classroomRow.slice(0, 120)}`)

      // DEV-94: an unconfigured Classroom connect answers with a clear error and keeps a retry action instead of 404.
      await page.locator('[data-integration="classroom"]').getByRole('button', { name: 'Connect', exact: true }).click()
      const classroomAlert = page.locator('[data-integration="classroom"]').getByRole('alert')
      await classroomAlert.waitFor({ timeout: 15_000 })
      const alertText = (await classroomAlert.innerText()).replace(/\s+/g, ' ')
      check('AC-SRC-09 a failed Classroom connect keeps the entry and offers Try again with the reason', /Google Classroom sign-in is not set up on this instance/.test(alertText) && (await classroomAlert.getByRole('button', { name: 'Try again' }).isVisible()), alertText.slice(0, 160))
      await shot(page, '21-settings-integrations.png')

      await page.goto(`${base}/app/connect`)
      await page.waitForURL((url) => url.pathname === '/app/settings' && url.searchParams.get('section') === 'integrations', { timeout: 15_000 })
      await page.getByRole('heading', { level: 2, name: 'Integrations' }).waitFor({ timeout: 15_000 })
      await page.locator('[data-integration]').first().waitFor({ timeout: 15_000 })
      const landed = page.url()
      const connectRows = await page.locator('[data-integration]').count()
      const connectText = await page.locator('main').innerText()
      check('AC-SRC-07 /app/connect redirects to Settings → Integrations', landed.includes('/app/settings') && landed.includes('section=integrations'), landed.replace(base, ''))
      check('AC-SRC-07 the Settings → Integrations destination lists the connected apps', connectRows === 20 && ['Timetable link', 'Google Classroom', 'Google Calendar', 'Notion'].every((name) => connectText.includes(name)), `rows=${connectRows}`)
    })

    /* ---------- AC-CRT-04: build from a folder ---------- */
    await section('folder', async () => {
      await page.goto(`${base}/app`)
      const plus = page.locator('button[aria-label="Add files, notes, links and more"]:visible').first()
      await plus.waitFor({ timeout: 15_000 })
      await plus.click()
      const menu = page.getByRole('menu', { name: /Add to the message/i })
      await menu.waitFor({ timeout: 8000 })
      await menu.getByRole('menuitem', { name: /Build from a folder/i }).click()
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('heading', { name: 'Build from a folder' }).waitFor({ timeout: 8000 })
      await dialog.getByText(/Server folders aren't available on this instance/).waitFor({ timeout: 8000 })
      const bodyText = (await dialog.innerText()).replace(/\s+/g, ' ')
      const zipInput = await page.locator('input[type=file][accept*="zip"]').count()
      check('AC-CRT-04 the folder row opens the folder dialog with a zip upload and its limits', zipInput > 0 && /Up to 50 MB/.test(bodyText) && !/isn't available yet/.test(bodyText), bodyText.slice(0, 140))
      check('AC-CRT-04 without BILIMIND_IMPORT_ROOT only the zip path is offered, with an honest note', /Upload a \.zip instead\./.test(bodyText) && (await dialog.locator('[role="tab"]').count()) === 0)
      await shot(page, '30-folder-dialog.png')
      await page.getByRole('button', { name: 'Close', exact: true }).last().click()
      await dialog.waitFor({ state: 'detached', timeout: 5000 })

      // DEV-116: Today has no dock, so Ask Bili opens as the drawer (z-[86]); the attach popover is
      // teleported to <body> and must paint above it, not behind it.
      await page.locator('button[aria-label="Ask Bili"]:visible').first().click()
      const askDrawer = page.locator('aside[aria-label="Ask Bili"]').first()
      await askDrawer.waitFor({ timeout: 8000 })
      const drawerPlus = askDrawer.locator('button[aria-label="Add files, notes, links and more"]').first()
      await drawerPlus.waitFor({ timeout: 8000 })
      await drawerPlus.click()
      const drawerMenu = page.getByRole('menu', { name: /Add to the message/i })
      await drawerMenu.waitFor({ timeout: 8000 })
      const drawerFolder = drawerMenu.getByRole('menuitem', { name: /Build from a folder/i })
      const drawerFolderHit = await drawerFolder.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
        return Boolean(hit && el.contains(hit))
      })
      check('DEV-116 the Today drawer attach menu paints above the drawer (hit test lands on the row)', drawerFolderHit)
      await drawerFolder.click({ timeout: 5000 })
      const drawerDialog = page.getByRole('dialog', { name: 'Build from a folder' })
      await drawerDialog.waitFor({ timeout: 8000 })
      check('DEV-116 Build from a folder opens from inside the Today drawer', await drawerDialog.getByRole('heading', { name: 'Build from a folder' }).isVisible())
      await page.keyboard.press('Escape')
      await drawerDialog.waitFor({ state: 'detached', timeout: 5000 })
      check('DEV-116 Esc closes the folder dialog and leaves the Ask Bili drawer open', await askDrawer.isVisible())
      await page.keyboard.press('Escape')
      await askDrawer.waitFor({ state: 'hidden', timeout: 5000 })
    })

    /* ---------- AC-CRT-04: folder upload → build → Materials source row ---------- */
    await section('folder-build', async () => {
      fakeProvider = await startFakeProvider()
      const credential = await api('POST', '/credentials', {
        provider: 'custom', base_url: `${fakeProvider.url}/v1`, models: { fast: 'fake-fast', smart: 'fake-smart' },
        key: `sk-${'a'.repeat(24)}`, label: 'E2E fake provider',
      })
      if (credential.status !== 201) throw new Error(`could not configure the fake provider: ${credential.status} ${credential.text.slice(0, 200)}`)

      await page.goto(`${base}/app`)
      const plus = page.locator('button[aria-label="Add files, notes, links and more"]:visible').first()
      await plus.waitFor({ timeout: 15_000 })
      await plus.click()
      const menu = page.getByRole('menu', { name: /Add to the message/i })
      await menu.waitFor({ timeout: 8000 })
      await menu.getByRole('menuitem', { name: /Build from a folder/i }).click()
      const dialog = page.getByRole('dialog', { name: 'Build from a folder' })
      await dialog.getByRole('heading', { name: 'Build from a folder' }).waitFor({ timeout: 8000 })
      await dialog.getByRole('button', { name: 'Choose a .zip' }).click()
      const input = page.locator('[data-pw-file]').last()
      await input.waitFor({ state: 'attached', timeout: 8000 })
      const folderZip = new Uint8Array(zipSync({
        'week1/folder-notes-1.md': strToU8('# Lecture 1\n\nChlorophyll absorbs light energy in the thylakoid membrane.\n'),
        'week1/folder-notes-2.md': strToU8('# Lecture 2\n\nPhotosynthesis happens in the chloroplast.\n'),
      }))
      await input.setInputFiles({ name: 'week-1.zip', mimeType: 'application/zip', buffer: Buffer.from(folderZip) })
      await dialog.getByRole('button', { name: 'Upload .zip' }).click()
      await dialog.getByText('week-1', { exact: true }).waitFor({ timeout: 15_000 })
      await dialog.getByText(/2 readable files ready/).waitFor({ timeout: 15_000 })
      check('AC-CRT-04 the folder dialog uploads a zip and shows its readable files before building', await dialog.getByText('Uploaded .zip').isVisible(), 'files=2')
      await shot(page, '31-folder-ready.png')
      await dialog.getByRole('button', { name: 'Build the course' }).click()
      await dialog.waitFor({ state: 'detached', timeout: 10_000 })
      await page.getByText(/is ready: \d+ lessons? from 2 files/).waitFor({ timeout: 60_000 })
      const sourceLink = page.getByRole('link', { name: 'See the source files' })
      await sourceLink.waitFor({ timeout: 15_000 })
      check('AC-CRT-04 the chat builds the course from the uploaded folder and offers its source files', true)
      const href = await sourceLink.getAttribute('href')
      check('AC-CRT-04 the built course offers a source-files link to its Materials tab', Boolean(href && /^\/app\/courses\/[0-9a-f-]+\?tab=materials$/.test(href)), href ?? 'no href')
      await shot(page, '32-folder-built.png')
      await sourceLink.click()
      await page.waitForURL((url) => url.pathname.startsWith('/app/courses/') && url.searchParams.get('tab') === 'materials', { timeout: 15_000 })
      // DEV-118: the folder build syncs the SPA store before its answer settles, so the Materials tab opens with
      // both source rows at once — no focus or 60 s timer needed.
      const materialsShown = await until(async () => {
        if (!(await page.getByRole('heading', { name: 'Materials' }).isVisible().catch(() => false))) return null
        const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ')
        return /From uploaded \.zip · week1\/folder-notes-1\.md/.test(text) && /From uploaded \.zip · week1\/folder-notes-2\.md/.test(text) ? text : null
      }, 4000)
      check('AC-CRT-04 after the build, the source-files link opens the Materials tab with both uploaded .zip source rows', Boolean(materialsShown), materialsShown ? materialsShown.slice(0, 160) : (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 140))
      await shot(page, '33-folder-materials.png')
    })

    /* ---------- AC-SRC-04 + AC-SRC-06: material uploads through the composer ---------- */
    await section('uploads', async () => {
      await page.goto(`${base}/app`)
      const plus = page.locator('button[aria-label="Add files, notes, links and more"]:visible').first()
      await plus.waitFor({ timeout: 15_000 })
      await plus.click()
      const menu = page.getByRole('menu', { name: /Add to the message/i })
      await menu.waitFor({ timeout: 8000 })
      await menu.getByRole('menuitem', { name: /Upload files/i }).click()
      const input = page.locator('[data-pw-file]').last()
      await input.waitFor({ state: 'attached', timeout: 8000 })
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
      await input.setInputFiles([
        { name: 'lecture-1.md', mimeType: 'text/markdown', buffer: Buffer.from('# Lecture 1\n\nChlorophyll absorbs light energy in the thylakoid membrane.\n') },
        { name: 'diagram.png', mimeType: 'image/png', buffer: png },
        { name: 'page.html', mimeType: 'text/html', buffer: Buffer.from('<!doctype html><html><head><title>Lecture page</title></head><body><script>alert(1)</script><p>hi</p></body></html>') },
      ])
      await page.getByText('lecture-1.md').first().waitFor({ timeout: 15_000 })
      await page.getByText('diagram.png').first().waitFor({ timeout: 15_000 })
      await page.getByText('page.html').first().waitFor({ timeout: 15_000 })
      check('AC-SRC-04 HTML lands in the tray as an extracted plain-text material, with no refusal', (await page.getByText(/cannot attach that kind of file/i).count()) === 0)

      const stored = await until(async () => {
        const items = (await api('GET', '/companion/items')).json?.data ?? []
        const mine = items.filter((i) => i.title === 'lecture-1.md' || i.title === 'diagram.png' || i.title === 'page.html')
        return mine.length === 3 ? mine : null
      }, 15_000)
      check('AC-SRC-06 several files chosen together upload in one gesture and all land in My notes', Boolean(stored), stored ? stored.map((i) => i.title).join(',') : 'not found')
      const htmlItem = ((await api('GET', '/companion/items')).json?.data ?? []).find((i) => i.title === 'page.html')
      check('AC-SRC-04 the HTML upload created a text/plain item with no raw markup on disk', Boolean(htmlItem && htmlItem.meta?.mime === 'text/plain' && htmlItem.meta?.source_mime === 'text/html' && htmlItem.meta?.extracted === true && /\.txt$/.test(htmlItem.meta?.path ?? '')), htmlItem ? `${htmlItem.meta?.mime} ${htmlItem.meta?.path}` : 'no item')
      const htmlFile = htmlItem ? await api('GET', `/companion-files/${htmlItem.id}`) : null
      check('AC-SRC-04 the HTML material downloads as text/plain with only the extracted text', Boolean(htmlFile && htmlFile.status === 200 && htmlFile.headers?.get('content-type') === 'text/plain' && /^attachment;/.test(htmlFile.headers?.get('content-disposition') ?? '') && htmlFile.text === 'Lecture page\nhi'), htmlFile ? `${htmlFile.status} ${htmlFile.headers?.get('content-type')} ${JSON.stringify(htmlFile.text)}` : 'no download')
      await shot(page, '40-composer-tray.png')

      await page.goto(`${base}/app/notes`)
      await page.getByRole('button', { name: 'New note' }).waitFor({ timeout: 15_000 })
      await page.getByText('lecture-1.md').first().waitFor({ timeout: 15_000 })
      await page.getByText('diagram.png').first().waitFor({ timeout: 15_000 })
      await page.getByText('page.html').first().waitFor({ timeout: 15_000 })
      check('AC-SRC-06 uploaded materials are listed in Notes with their original file names', true)
      await shot(page, '41-notes-uploads.png')
    })

    /* ---------- AC-SRC-05: add a link to a page ---------- */
    await section('links', async () => {
      const note = await api('POST', '/companion/items', {
        id: crypto.randomUUID(), kind: 'page', title: 'Reading log', meta: { template: 'blank', props: { fresh: true } }, source: 'made',
      })
      await page.goto(`${base}/app/notes/${note.json.data.id}`)
      await page.getByRole('button', { name: 'More for this page' }).first().waitFor({ timeout: 20_000 })
      await page.getByRole('button', { name: 'More for this page' }).first().click()
      await page.getByRole('menu').waitFor({ timeout: 8000 })
      await page.getByRole('menuitem', { name: 'Add a link' }).click()
      await page.getByLabel('The link').waitFor({ timeout: 8000 })
      const unfurl = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/companion/links/unfurl', { timeout: 15_000 }).catch(() => null)
      await page.getByLabel('The link').fill('https://example.com/photosynthesis-article')
      await page.getByRole('button', { name: 'Add link', exact: true }).click()
      await page.getByText(/example\.com/).first().waitFor({ timeout: 10_000 })
      const answer = await unfurl
      const titleVisible = await page.getByText(/example\.com\s*·\s*photosynthesis article/i).count()
      check('AC-SRC-05 the page saves an added link with a readable title', titleVisible > 0, `titleRows=${titleVisible}`)
      check('AC-SRC-05 the UI asks POST /companion/links/unfurl for the preview', Boolean(answer) && answer.status() !== 404, answer ? `status=${answer.status()}` : 'no request')
      // The store shows the row optimistically before its POST finishes (store.ts upsert), so poll for the server row.
      // A successful public preview is covered deterministically with a stubbed fetcher in m4-gaps.test.ts.
      const saved = await until(async () => {
        const links = ((await api('GET', '/companion/items')).json?.data ?? []).filter((i) => i.kind === 'link')
        return links.find((i) => i.meta?.url === 'https://example.com/photosynthesis-article' && i.parent_id === note.json.data.id) ?? null
      }, 10_000)
      check('AC-SRC-05 the link is stored on the page with its URL', Boolean(saved), saved ? `id=${saved.id}` : 'not stored')
      await shot(page, '50-link-added-to-page.png')

      // A private address is saved as a link; the server refuses to unfurl it (SSRF rule) and stores no preview data.
      await page.getByRole('button', { name: 'More for this page' }).first().click()
      await page.getByRole('menu').waitFor({ timeout: 8000 })
      await page.getByRole('menuitem', { name: 'Add a link' }).click()
      await page.getByLabel('The link').fill('http://127.0.0.1:9/secret')
      const refusedUnfurl = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/companion/links/unfurl' && (response.request().postData() ?? '').includes('127.0.0.1'), { timeout: 15_000 }).catch(() => null)
      await page.getByRole('button', { name: 'Add link', exact: true }).click()
      await page.getByText(/127\.0\.0\.1/).first().waitFor({ timeout: 10_000 })
      const refusedAnswer = await refusedUnfurl
      const localLink = await until(async () => {
        const items = (await api('GET', '/companion/items')).json?.data ?? []
        return items.find((i) => i.kind === 'link' && i.meta?.url === 'http://127.0.0.1:9/secret') ?? null
      }, 10_000)
      check('AC-SRC-05 the server refuses to unfurl a private/local address (422)', refusedAnswer?.status() === 422, refusedAnswer ? `status=${refusedAnswer.status()}` : 'no request')
      const preview = localLink?.meta?.link
      const hasPreview = Boolean(preview && (preview.title || preview.thumbnail || preview.provider || preview.embed_url || preview.description || preview.excerpt))
      check('AC-SRC-05 a local address is stored on the page without preview data', Boolean(localLink && localLink.parent_id === note.json.data.id) && !hasPreview, localLink ? `preview=${JSON.stringify(preview ?? null)}` : 'not stored')
    })

    /* ---------- AC-SRC-09 + AC-SRC-11: Notion export door and repeat import ---------- */
    await section('notion', async () => {
      await page.goto(`${base}/app/notion`)
      await page.getByRole('heading', { level: 1, name: 'Bring in your Notion' }).waitFor({ timeout: 15_000 })
      const zipInput = page.locator('input[type=file][accept*="zip"]').first()
      await zipInput.waitFor({ state: 'attached', timeout: 8000 })
      check('AC-SRC-09 the Notion page keeps its export-zip entry when the Notion picker is not configured', await page.getByRole('button', { name: 'Choose the .zip' }).isVisible())
      const connectButton = await page.getByRole('button', { name: 'Connect Notion' }).count()
      // By design: the page hides the Notion sign-in door when the instance has no Notion app configured, and keeps the zip door.
      console.log(`INFO Notion picker entry hidden when the instance has no Notion app (connect buttons: ${connectButton})`)
      await shot(page, '60-notion-page.png')

      const zip = new Uint8Array(zipSync({
        'Lecture 12345678901234567890123456789012.md': strToU8('# Lecture\n\nPhotosynthesis happens in the chloroplast.\n'),
      }))
      await zipInput.setInputFiles({ name: 'notion-export.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) })
      await page.getByText(/1 page is in My notes/i).waitFor({ timeout: 15_000 })
      check('AC-SRC-11 a Notion export zip imports its page into My notes', true)
      const imported = ((await api('GET', '/companion/items?source=import')).json?.data ?? []).filter((i) => i.title === 'Lecture')
      check('AC-SRC-11 the imported page carries its source marker and stable reference', imported.length === 1 && imported[0].source === 'import' && imported[0].source_ref === 'notion:12345678901234567890123456789012', `count=${imported.length} ref=${imported[0]?.source_ref}`)
      await shot(page, '61-notion-imported.png')

      await zipInput.setInputFiles({ name: 'notion-export.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) })
      await page.getByText(/already here/i).waitFor({ timeout: 15_000 })
      const after = ((await api('GET', '/companion/items?source=import')).json?.data ?? []).filter((i) => i.title === 'Lecture')
      check('AC-SRC-11 importing the same export again adds no duplicate page', after.length === 1, `count=${after.length}`)
      await shot(page, '62-notion-repeat-import.png')
    })

    /* ---------- cross-cutting ---------- */
    await section('cross-cutting', async () => {
      check('the browser made zero requests to outside origins (no bilimind.com, no CDN)', external.length === 0, external.slice(0, 5).join(' '))
      check('no uncaught page errors across the M4-A pass', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '))
      if (failedResponses.length) console.log(`INFO http errors seen: ${[...new Set(failedResponses)].slice(0, 8).join(' | ')}`)
    })
  }
} catch (error) {
  failed++
  console.log(`FAIL e2e-m4a run threw: ${error instanceof Error ? error.stack : String(error)}`)
} finally {
  if (browser) await Promise.race([browser.close().catch(() => undefined), new Promise((r) => setTimeout(r, 5000))])
  if (fakeProvider) await Promise.race([fakeProvider.close().catch(() => undefined), new Promise((r) => setTimeout(r, 5000))])
  if (host) {
    host.child.kill()
    await Promise.race([new Promise((r) => host.child.once('exit', r)), new Promise((r) => setTimeout(r, 5000))])
  }
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* temp dir */ }
}

if (skipped) {
  if (STRICT) {
    console.log('e2e-m4a: FAIL browser run was skipped in strict mode (CI / BILIMIND_E2E_STRICT=1)')
    process.exit(1)
  }
  console.log('e2e-m4a: skipped (no browser run; set BILIMIND_E2E_STRICT=1 to make a skip fail)')
  process.exit(0)
}
console.log(`e2e-m4a: ${failed === 0 ? 'all checks passed' : `${failed} check(s) failed`} · ${xfailed} known-defect guard(s) XFAIL`)
process.exit(failed === 0 ? 0 : 1)
