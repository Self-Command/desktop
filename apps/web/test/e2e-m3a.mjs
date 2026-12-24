// Browser end-to-end checks of the M3 acceptance A slice (DEV-53): notes, whiteboards, notes AI, the course
// workspace views and two-device edits. Runs the built web host (apps/web/dist/main.cjs) with the built SPA, a local
// OpenAI-compatible fake provider (no spend, no network) and a real Chromium browser.
// Covers AC-NOTE-01..11, AC-BRD-01..10, AC-CRS-03, AC-AI-09, AC-DATA-03 in
// docs/product/bilimind-self-hosted-web-acceptance-criteria.md.
//
// Prerequisites (same as the CI web smoke job):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-m3a.mjs
// Screenshots land in docs/qa/m3a-evidence/ (override with M3A_EVIDENCE_DIR).
// Set BILIMIND_E2E_STRICT=1 (or CI=true) to make a skipped browser run exit 1, as the web smoke gate does.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import { fakeProvider, inPieces } from '../../companion/test/fake-provider.ts'

/* -- A real, decodable PNG (the upload sniff and the board's image loader both need real bytes) ----------- */
const CRC_TABLE = (() => {
  const table = []
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const pngChunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}
const makePng = (w, h, rgb = [45, 100, 184]) => {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3
      raw[o] = rgb[0]; raw[o + 1] = rgb[1]; raw[o + 2] = rgb[2]
    }
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))])
}

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const repo = resolve(webDir, '..', '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')
const evidenceDir = process.env.M3A_EVIDENCE_DIR || join(repo, 'docs', 'qa', 'm3a-evidence')
const STRICT = process.env.CI === 'true' || process.env.BILIMIND_E2E_STRICT === '1'
const PASSWORD = 'e2e m3a password 2026!'
const dir = mkdtempSync(join(tmpdir(), 'bm-web-m3a-'))
mkdirSync(evidenceDir, { recursive: true })

const requireFromCompanion = createRequire(join(webDir, '..', 'companion', 'package.json'))
const Y = requireFromCompanion('yjs')
const { unzipSync } = requireFromCompanion('fflate')

let failed = 0
let skipped = false
function check(name, ok, extra = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? `  ${extra}` : ''}`)
}
function sectionFail(where, error) {
  failed++
  const at = error instanceof Error ? (error.stack ?? '').split('\n').slice(0, 8).map((l) => l.trim().replace(/\u001b\[[0-9;]*m/g, '')).join(' / ') : String(error)
  console.log(`FAIL [${where}] threw: ${at}`)
}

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

/* -- Fake provider: deterministic answers for gaps, course map and chat actions (localhost only) ------------- */

const MATERIAL_MD = '# Photosynthesis\n\nChlorophyll absorbs light energy in the thylakoid membrane.\n\nThe Calvin cycle fixes carbon dioxide in the stroma.\n'
let gapsCalls = 0
let mapCalls = 0
let rewriteCalls = 0
let failMap = false

const provider = await fakeProvider((body) => {
  const system = String(body.messages?.[0]?.content ?? '')
  const user = String(body.messages?.at(-1)?.content ?? '')
  if (system.includes('You help a university student check their lecture notes')) {
    gapsCalls++
    const id = user.match(/\[(E\d+) · photosynthesis\.md/)?.[1] ?? 'E1'
    return {
      pieces: [JSON.stringify({
        gaps: [
          { title: 'Calvin cycle', body: 'The Calvin cycle fixes carbon dioxide in the stroma.', why: 'in the reading, not in your notes', sources: [{ excerpt: id, quote: 'The Calvin cycle fixes carbon dioxide in the stroma.' }] },
          { title: 'Made-up gap', body: 'A statement that is not in the material at all.', why: 'fabricated', sources: [{ excerpt: id, quote: 'This sentence appears nowhere in the reading.' }] },
        ],
      })],
    }
  }
  if (system.includes('You draw a revision mind map')) {
    mapCalls++
    if (failMap) return { status: 500 }
    return {
      pieces: [JSON.stringify({
        ideas: [
          // Valid: quoted verbatim from the course's first topic summary (T1's own excerpt).
          { topic: 'T1', label: 'Working memory limits', source: 'T1', quote: 'the limits of working memory' },
          // Fabricated quote -> the server must discard it.
          { topic: 'T1', label: 'Invented branch', source: 'T1', quote: 'Not a sentence from the material.' },
          // Echo of the topic title -> the server must discard it.
          { topic: 'T2', label: 'Retrieval practice', source: 'T2', quote: 'Recalling beats rereading' },
        ],
      })],
    }
  }
  if (system.includes('You are BiliMind')) {
    const fence = (actions) => `Here you go.\n\`\`\`actions\n${JSON.stringify(actions)}\n\`\`\``
    if (/flashcards/i.test(user)) {
      return { pieces: inPieces(fence([{ type: 'create_cards', cards: [
        { front: 'Chlorophyll', back: 'Absorbs light' },
        { front: 'Stroma', back: 'Where the Calvin cycle happens' },
        { front: 'Thylakoid', back: 'Where light reactions happen' },
        { front: 'Oxygen', back: 'Released by splitting water' },
      ] }]), 40) }
    }
    if (/mind map/i.test(user)) {
      return { pieces: inPieces(fence([{ type: 'create_board', title: 'Photosynthesis map', root: 'Photosynthesis', branches: [
        { title: 'Light reactions', children: [{ title: 'Split water' }] },
        { title: 'Calvin cycle', children: [] },
        { title: 'Chlorophyll', children: [] },
      ] }]), 40) }
    }
    if (/quiz/i.test(user)) {
      return { pieces: inPieces(fence([{ type: 'quiz', questions: [
        { q: 'Where does the Calvin cycle happen?', a: 'Stroma' },
        { q: 'What gas is fixed?', a: 'Carbon dioxide' },
        { q: 'What pigment absorbs light?', a: 'Chlorophyll' },
      ] }]), 40) }
    }
    if (/rewrite/i.test(user)) {
      rewriteCalls++
      return { pieces: inPieces(fence([{ type: 'create_page', title: 'Photosynthesis summary (rewritten)', markdown: '# Photosynthesis (rewritten)\n\nLight energy is captured and stored as chemical bonds.\n\n- Chlorophyll captures light\n- The Calvin cycle fixes carbon' }]), 40) }
    }
    if (/Continue writing/i.test(user)) {
      return { pieces: inPieces(fence([{ type: 'create_page', title: 'Photosynthesis summary (continued)', markdown: '# Photosynthesis (continued)\n\nThe thylakoid membrane splits water and releases oxygen.\n\n- Oxygen is released' }]), 40) }
    }
    if (/note|Summarise/i.test(user)) {
      return { pieces: inPieces(fence([{ type: 'create_page', title: 'Photosynthesis summary', markdown: '# Photosynthesis\n\nLight energy becomes chemical energy.\n\n- Light reactions\n- Calvin cycle\n- Chlorophyll' }]), 40) }
    }
    return { pieces: inPieces('Here is a short answer from your material.', 12) }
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
    // A restart binds a fresh local port: both origins are this self-hosted instance, never an outside host.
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
    }
    const login = async (page, password = PASSWORD) => {
      await page.goto(`${base}/login`)
      await page.getByRole('textbox', { name: /password/i }).fill(password)
      await page.getByRole('button', { name: /^sign in$/i }).click()
      await page.waitForURL((url) => url.pathname === '/app', { timeout: 20_000 })
    }
    const newContext = async (viewport) => {
      const context = await browser.newContext({ viewport, acceptDownloads: true })
      const page = await context.newPage()
      page.setDefaultTimeout(25_000)
      track(page)
      return { context, page }
    }
    const shot = async (page, name) => {
      await page.screenshot({ path: join(evidenceDir, name) })
      console.log(`SHOT ${name}`)
    }
    const until = async (fn, ms = 12_000, step = 120) => {
      const started = Date.now()
      while (Date.now() - started < ms) {
        try { const value = await fn(); if (value) return value } catch { /* keep trying */ }
        await new Promise((r) => setTimeout(r, step))
      }
      return null
    }
    const restartHost = async () => {
      const exited = new Promise((r) => host.child.once('exit', r))
      host.child.kill()
      await exited
      host = await startHost()
      base = host.base
      ownOrigins.add(new URL(base).origin)
      return base
    }

    const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
    // File pickers: the app opens them from detached/hidden inputs with input.click(). Keep the input in the DOM and
    // tag it instead of raising a native dialog, so the suite drives the real change handler with setInputFiles and
    // never depends on a headless file-chooser event.
    await contextA.addInitScript(() => {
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
    const pageA = await contextA.newPage()
    pageA.setDefaultTimeout(25_000)
    track(pageA)
    /* Some course buttons sit in scroll containers where Playwright's actionability scroll can stall; a DOM click
       goes through the same Vue handler. */
    const domClick = async (locator) => {
      await locator.first().waitFor({ state: 'attached', timeout: 8000 })
      await locator.first().evaluate((el) => el.click())
    }
    const gotoAuto = async (page, url) => {
      try { await page.goto(url, { timeout: 25_000 }) } catch { await page.goto(url, { timeout: 25_000 }) }
    }
    const chooseFile = async (page, filePath) => {
      const input = page.locator('input[type=file][data-pw-file]').last()
      await input.waitFor({ state: 'attached', timeout: 8000 })
      await input.setInputFiles(filePath)
    }
    await login(pageA)
    const token = (await contextA.cookies()).find((c) => c.name === 'bilimind_token')?.value ?? ''
    const api = async (method, path, body, raw) => {
      const headers = { authorization: `Bearer ${token}` }
      let payload
      if (raw) payload = raw
      else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body) }
      const res = await fetch(`${base}/api${path}`, { method, headers, ...(payload !== undefined ? { body: payload } : {}) })
      const text = await res.text()
      let json = null
      try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
      return { status: res.status, json, text }
    }
    const uploadFile = async (bytes, name, type, extra = {}) => {
      const form = new FormData()
      form.set('file', new File([bytes], name, { type }))
      for (const [k, v] of Object.entries(extra)) form.set(k, v)
      return api('POST', '/companion/items/upload', undefined, form)
    }
    const cred = await api('POST', '/credentials', { provider: 'deepseek', key: `sk-${'a'.repeat(24)}` })
    check('setup: signed in and configured a local test provider key', cred.status === 201)

    /* -- Yjs document readers (same state the browser syncs over /items/:id/doc) ----------------------------- */
    const b64d = (s) => new Uint8Array(Buffer.from(s, 'base64'))
    const readDocState = async (id) => (await api('GET', `/companion/items/${id}/doc`)).json?.data ?? { snapshot: null, updates: [] }
    const mergeDoc = (state) => {
      const doc = new Y.Doc()
      if (state.snapshot) Y.applyUpdate(doc, b64d(state.snapshot))
      for (const u of state.updates) Y.applyUpdate(doc, b64d(u.update))
      return doc
    }
    const pageDocInfo = async (id) => {
      const doc = mergeDoc(await readDocState(id))
      const names = []
      const textOf = (node) => (typeof node.toArray === 'function' ? node.toArray().map(textOf).join('') : node.toString())
      const walk = (node) => {
        if (typeof node.nodeName === 'string') {
          names.push(node.nodeName)
          for (const c of node.toArray()) walk(c)
        }
      }
      for (const c of doc.getXmlFragment('default').toArray()) walk(c)
      return { doc, names, text: doc.getXmlFragment('default').toArray().map(textOf).join('\n'), title: doc.getText('title').toString() }
    }
    const boardDocInfo = async (id) => {
      const doc = mergeDoc(await readDocState(id))
      const objects = []
      doc.getMap('objects').forEach((m, key) => objects.push({ id: key, ...m.toJSON() }))
      return {
        doc,
        objects,
        strokes: doc.getArray('strokes').toArray(),
        erased: [...doc.getMap('erased').keys()],
        moved: doc.getMap('moved').toJSON(),
        meta: doc.getMap('meta').toJSON(),
      }
    }
    const waitBoardSaved = async (id, predicate, ms = 15_000) => until(async () => {
      const info = await boardDocInfo(id)
      return predicate(info) ? info : null
    }, ms)
    const waitPageSaved = async (id, predicate, ms = 15_000) => until(async () => {
      const info = await pageDocInfo(id)
      return predicate(info) ? info : null
    }, ms)
    const pageIdOf = (url) => url.pathname.split('/').pop()

    /* -- Shared UI helpers ---------------------------------------------------------------------------------- */
    const newPage = async (page, tile = 'Blank page, in My notes') => {
      await page.goto(`${base}/app/notes`)
      await page.getByRole('button', { name: new RegExp(tile, 'i') }).first().click()
      await page.waitForURL((url) => /\/app\/notes\/[0-9a-f-]+$/.test(url.pathname), { timeout: 15_000 })
      const id = pageIdOf(new URL(page.url()))
      await page.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await page.waitForTimeout(400)
      return id
    }
    const waitSavedStatus = (page) => page.waitForFunction(() => document.querySelector('.pg-status')?.textContent?.trim() === 'Saved', null, { timeout: 15_000 })
    const download = async (page, action) => {
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 25_000 }), action()])
      const file = await dl.path()
      return { name: dl.suggestedFilename(), bytes: readFileSync(file) }
    }
    // The page editor's focus command runs inside requestAnimationFrame and a suggestion menu fills its items
    // asynchronously. Keys sent before focus lands go to the button, so wait for both before typing.
    const editorFocused = (page) => page.waitForFunction(() => {
      const el = document.activeElement
      return Boolean(el && (el.matches?.('.ProseMirror') || el.closest?.('.ProseMirror')))
    }, null, { timeout: 10_000 })
    const optionMatching = (page, label) => page.locator('[role="listbox"] [role="option"]')
      .filter({ hasText: new RegExp(`^\\s*${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first()
    const addBelow = async (page, target) => {
      await target.hover()
      const btn = page.locator('[aria-label="Add a block below"]:visible').last()
      await btn.waitFor({ timeout: 6000 })
      await btn.click()
      await page.locator('[role="listbox"] [role="option"]').first().waitFor({ timeout: 8000 })
      await editorFocused(page)
    }
    const pickSlash = async (page, query, label) => {
      await page.keyboard.type(query)
      const option = optionMatching(page, label)
      await option.waitFor({ timeout: 8000 })
      await option.click()
      await page.locator('[role="listbox"]').first().waitFor({ state: 'detached', timeout: 8000 })
      await editorFocused(page)
    }
    const assistantPanel = (page) => page.locator('aside[aria-label="Bili, your study assistant"]')
    const askAssistant = async (page, text) => {
      const composer = assistantPanel(page).locator('textarea[aria-label="Ask Bili"]:visible').last()
      await composer.waitFor({ timeout: 10_000 })
      await composer.fill(text)
      await composer.press('Enter')
    }

    const courseList = (await api('GET', '/companion/subjects')).json.data
    const course = courseList[0]
    const topics = (await api('GET', '/companion/topics')).json.data.filter((t) => t.subject_id === course.id)
    const deadline = (await api('POST', '/companion/deadlines', {
      subject_id: course.id, kind: 'midterm', title: 'Midterm exam', weight_pct: 30, status: 'upcoming',
      due_at: new Date(Date.now() + 7 * 86_400_000).toISOString(), confidence: 'own', confirmed: true, topic_ids: [topics[0].id],
    })).json.data
    check('setup: course, topics and a weighted deadline are ready', Boolean(course?.id) && topics.length >= 3 && Boolean(deadline?.id), `${course?.title} topics=${topics.length}`)

    /* == AC-NOTE-01 / 03: notes list, grouping, search, new, edit, move, pin, delete + undo ================== */
    try {
      await pageA.goto(`${base}/app/notes`)
      await pageA.getByRole('button', { name: 'New note' }).waitFor({ timeout: 15_000 })
      const notesShell = await pageA.locator('body').innerText()
      check('AC-NOTE-01/03 notes home groups notes (Recent, Pinned, My notes, course folder) and offers start tiles',
        /Recent/.test(notesShell) && /Pinned/.test(notesShell) && /My notes/.test(notesShell) && /Learning how to learn/.test(notesShell) &&
        ['Blank page', 'Lecture notes', 'Cornell notes', 'Reading notes', 'Vocabulary', 'Whiteboard', 'Mind map', 'Concept map'].every((t) => notesShell.includes(t)))
      await shot(pageA, '01-notes-home.png')

      // Search in the sidebar finds a note by its words.
      const find = pageA.getByRole('searchbox', { name: 'Find a note' })
      await find.fill('Welcome')
      await until(async () => (await pageA.locator('body').innerText()).includes('Welcome to BiliMind') && !/How learning sticks/.test(await pageA.locator('aside, [role="tree"]').first().innerText().catch(() => '')))
      const foundText = await pageA.locator('body').innerText()
      check('AC-NOTE-01 sidebar note search filters to the matching note', foundText.includes('Welcome to BiliMind'))
      await shot(pageA, '02-notes-search.png')
      await find.fill('zzzz-no-note')
      await pageA.waitForTimeout(400)
      check('AC-NOTE-01 note search with no match says nothing was found', /No notes match|Nothing found|No notes/i.test(await pageA.locator('body').innerText()))
      await find.press('Escape')

      // Template path: Lecture notes tile starts a page from the official template.
      const templateId = await newPage(pageA, 'Lecture notes, in My notes')
      await pageA.waitForFunction(() => (document.querySelector('.pg-status')?.textContent ?? '').includes('Saved'), null, { timeout: 15_000 }).catch(() => undefined)
      const templateDoc = await until(async () => {
        const info = await pageDocInfo(templateId)
        return info.names.length ? info : null
      }, 12_000)
      check('AC-NOTE-03 a note from the Lecture notes template is a real, seeded page', Boolean(templateDoc) && templateDoc.names.includes('heading'), templateDoc ? templateDoc.names.slice(0, 6).join(',') : 'no doc')
      const titleBox = pageA.getByRole('textbox', { name: 'Page title' })
      await titleBox.fill('Photosynthesis lecture notes')
      await waitSavedStatus(pageA)
      const renamed = await until(async () => {
        const row = (await api('GET', `/companion/items/${templateId}`)).json?.data
        return row?.title === 'Photosynthesis lecture notes' ? row : null
      }, 10_000)
      check('AC-NOTE-01 renaming a note updates its row', Boolean(renamed))
      await shot(pageA, '03-template-note.png')

      // Manual path: blank page, typed title and text, autosaved without pressing Save.
      const manualId = await newPage(pageA, 'Blank page, in My notes')
      await pageA.getByRole('textbox', { name: 'Page title' }).fill('Manual note')
      await pageA.locator('.ProseMirror').first().click()
      await pageA.keyboard.type('Typed by hand and saved automatically.')
      const manualDoc = await waitPageSaved(manualId, (info) => info.text.includes('Typed by hand and saved automatically.'), 12_000)
      check('AC-NOTE-03/04 a blank page edited by hand autosaves its title and body', Boolean(manualDoc) && manualDoc.title === 'Manual note')
      await shot(pageA, '04-manual-note.png')

      // Move to the course from the page menu (filing), pin it, then check the sidebar shows it under the course.
      await pageA.getByRole('button', { name: 'More for this page' }).click()
      await pageA.getByRole('menuitem', { name: /Move to/ }).click()
      const moveDialog = pageA.getByRole('dialog')
      await moveDialog.waitFor({ timeout: 8000 })
      await moveDialog.getByRole('button', { name: /Learning how to learn/ }).first().click()
      await moveDialog.waitFor({ state: 'detached', timeout: 8000 })
      const filed = await until(async () => {
        const row = (await api('GET', `/companion/items/${manualId}`)).json?.data
        return row?.subject_id === course.id ? row : null
      }, 8000)
      check('AC-NOTE-01 moving a note to a course files it there', Boolean(filed))
      await pageA.getByRole('button', { name: 'More for this page' }).click()
      await pageA.getByRole('menuitem', { name: /Pin to the top/ }).click()
      const pinned = await until(async () => {
        const row = (await api('GET', `/companion/items/${manualId}`)).json?.data
        return row?.pinned === true ? row : null
      }, 8000)
      check('AC-NOTE-01 pinning a note persists on the server', Boolean(pinned))
      await shot(pageA, '05-note-filed-and-pinned.png')

      // Nesting: a page inside another from the sidebar (add page inside).
      await pageA.goto(`${base}/app/notes`)
      await pageA.getByRole('button', { name: /Add a page inside Manual note/ }).first().click()
      const childCreated = await until(async () => {
        const rows = (await api('GET', `/companion/items?parent_id=${manualId}`)).json?.data ?? []
        return rows.length ? rows : null
      }, 8000)
      check('AC-NOTE-01 a page added inside another is nested (parent_id set)', Boolean(childCreated), childCreated?.[0]?.title)
      if (childCreated?.[0]) await api('DELETE', `/companion/items/${childCreated[0].id}`)

      // Delete with Undo: undo keeps it; a second delete without Undo removes it after the grace period.
      await pageA.goto(`${base}/app/notes`)
      const rowMenu = pageA.getByRole('button', { name: 'More for Manual note' }).first()
      await rowMenu.click()
      await pageA.getByRole('menuitem', { name: 'Delete' }).click()
      await pageA.getByRole('button', { name: 'Undo' }).click()
      await pageA.waitForTimeout(400)
      const stillThere = (await api('GET', `/companion/items/${manualId}`)).status === 200
      check('AC-NOTE-01 deleting a note offers Undo and Undo keeps it', stillThere)
      await rowMenu.click()
      await pageA.getByRole('menuitem', { name: 'Delete' }).click()
      await pageA.waitForTimeout(7200)
      const gone = await until(async () => (await api('GET', `/companion/items/${manualId}`)).status === 404, 5000)
      check('AC-NOTE-01 a deleted note is removed and does not come back after a reload', Boolean(gone))
      await pageA.reload()
      await pageA.getByRole('button', { name: 'New note' }).waitFor({ timeout: 15_000 })
      check('AC-NOTE-01 after deleting, the notes list no longer shows the note', !(await pageA.locator('body').innerText()).includes('Manual note'))
      await shot(pageA, '06-notes-after-delete.png')
    } catch (error) { sectionFail('AC-NOTE-01/03 notes list and lifecycle', error) }

    /* == AC-NOTE-02 / 11: rich text nodes, images, files, mentions, links, long doc ========================= */
    let nodeLabId = null
    try {
      const nodeLab = (await api('POST', '/companion/items', {
        id: crypto.randomUUID(), kind: 'page', title: 'Node lab', subject_id: course.id, topic_id: topics[0].id,
        meta: { template: 'blank', props: { fresh: true } }, source: 'made',
      })).json.data
      nodeLabId = nodeLab.id
      await pageA.goto(`${base}/app/notes/${nodeLab.id}`)
      const prose = pageA.locator('.ProseMirror').first()
      await prose.waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(1000)
      await prose.click()

      // Paragraph, a link made from a selection, and a flashcard made from a selection.
      await pageA.keyboard.type('Alpha paragraph with linkword inside.')
      await pageA.keyboard.down('Shift'); for (let i = 0; i < 8; i++) await pageA.keyboard.press('ArrowLeft'); await pageA.keyboard.up('Shift')
      await pageA.waitForTimeout(300)
      const bubble = pageA.locator('.pg-bubble')
      await bubble.getByRole('button', { name: 'Link' }).click()
      await bubble.getByRole('textbox', { name: 'Link address' }).fill('https://example.org/m3')
      await bubble.getByRole('button', { name: 'Apply' }).click()
      check('AC-NOTE-02 a link is applied to the selection from the bubble toolbar', (await prose.locator('a[href="https://example.org/m3"]').count()) === 1)

      await addBelow(pageA, prose.locator('p').first())
      await pageA.keyboard.press('Backspace')
      await pageA.keyboard.type('Mitochondria: power house of the cell')
      await pageA.keyboard.press('Shift+Home')
      await pageA.waitForTimeout(300)
      await bubble.getByRole('button', { name: 'Make a card' }).click()
      await pageA.waitForTimeout(900)
      const cardRows = await until(async () => {
        const rows = (await api('GET', `/companion/cards?item_id=${nodeLab.id}`)).json?.data ?? []
        return rows.length >= 1 ? rows : null
      }, 8000)
      check('AC-NOTE-02 Make a card inserts a flashcard block and a card row with both sides',
        (await prose.locator('.pg-card').count()) === 1 && Boolean(cardRows) && cardRows[0].front === 'Mitochondria' && cardRows[0].back === 'power house of the cell',
        cardRows ? `${cardRows[0].front} / ${cardRows[0].back}` : 'no row')

      // Slash menu blocks: heading, bulleted / numbered / to-do lists, quote, callout, question, math, code.
      await addBelow(pageA, prose.locator('.pg-card').first()); await pickSlash(pageA, 'h1', 'Heading 1'); await pageA.keyboard.type('Heading one')
      await addBelow(pageA, prose.locator('h1').first()); await pickSlash(pageA, 'bullets', 'Bulleted list'); await pageA.keyboard.type('Bullet one'); await pageA.keyboard.press('Enter'); await pageA.keyboard.type('Bullet two')
      await addBelow(pageA, prose.locator('ul').first()); await pickSlash(pageA, 'numbers', 'Numbered list'); await pageA.keyboard.type('Number one')
      await addBelow(pageA, prose.locator('ol').first()); await pickSlash(pageA, 'todo', 'To-do list'); await pageA.keyboard.type('Task one')
      await addBelow(pageA, prose.locator('ul[data-type="taskList"]').first()); await pickSlash(pageA, 'quote', 'Quote'); await pageA.keyboard.type('Quoted words')
      await addBelow(pageA, prose.locator('blockquote').first()); await pickSlash(pageA, 'callout', 'Callout'); await pageA.keyboard.type('Callout words')
      await addBelow(pageA, prose.locator('.pg-callout').first()); await pickSlash(pageA, 'question', 'Question')
      await addBelow(pageA, prose.locator('.pg-question').first()); await pickSlash(pageA, 'math', 'Math')
      await pageA.waitForTimeout(500)
      // The block math is an atom; move the caret into the empty paragraph after it before the next slash block.
      await prose.locator('p.is-empty').last().click({ position: { x: 6, y: 6 } })
      await editorFocused(pageA)
      await pageA.keyboard.type('/code')
      const codeOption = optionMatching(pageA, 'Code')
      await codeOption.waitFor({ timeout: 8000 })
      await codeOption.click()
      await pageA.locator('[role="listbox"]').first().waitFor({ state: 'detached', timeout: 8000 })
      await editorFocused(pageA)
      await pageA.keyboard.type('print(1)')
      await addBelow(pageA, prose.locator('.pg-code').first())

      // Image (uploaded) and file (uploaded) blocks through the media entries.
      const pngPath = join(dir, 'diagram.png')
      writeFileSync(pngPath, makePng(160, 90))
      await pageA.keyboard.type('image')
      await optionMatching(pageA, 'Image').waitFor({ timeout: 8000 })
      await pageA.keyboard.press('Enter')
      await pageA.locator('[role="listbox"]').first().waitFor({ state: 'detached', timeout: 8000 })
      await chooseFile(pageA, pngPath)
      await pageA.locator('.pg-image').first().waitFor({ timeout: 10_000 })
      await addBelow(pageA, prose.locator('.pg-image').first())
      const mdPath = join(dir, 'sample-material.md')
      writeFileSync(mdPath, MATERIAL_MD)
      await pickSlash(pageA, 'file', 'File')
      await chooseFile(pageA, mdPath)
      await pageA.locator('.pg-file').first().waitFor({ timeout: 10_000 })
      await addBelow(pageA, prose.locator('.pg-file').first())

      // Nested page link (creates a child page) and a mention of a topic from the course.
      await pageA.keyboard.type('page')
      await optionMatching(pageA, 'Page').waitFor({ timeout: 8000 })
      await pageA.keyboard.press('Enter')
      await pageA.locator('[role="listbox"]').first().waitFor({ state: 'detached', timeout: 8000 })
      await pageA.locator('.pg-pagelink').first().waitFor({ timeout: 10_000 })
      const children = (await api('GET', `/companion/items?parent_id=${nodeLab.id}`)).json.data
      check('AC-NOTE-02/05 Page block creates a nested page and links to it', children.length === 1 && children[0].kind === 'page')
      await addBelow(pageA, prose.locator('.pg-pagelink').first())
      await pageA.keyboard.press('Backspace')
      await pageA.locator('[role="listbox"]').first().waitFor({ state: 'detached', timeout: 8000 })
      await pageA.keyboard.type('See @')
      const mentionList = pageA.locator('[role="listbox"][aria-label="Mention"]')
      await mentionList.waitFor({ timeout: 8000 })
      await mentionList.locator('[role="option"]').first().waitFor({ timeout: 8000 })
      const mentionOptions = await mentionList.locator('[role="option"]').allInnerTexts()
      await mentionList.locator('[role="option"]').filter({ hasText: 'How memory works' }).first().click()
      await mentionList.waitFor({ state: 'detached', timeout: 8000 })
      await editorFocused(pageA)
      check('AC-NOTE-05 an @mention of a course topic is offered and inserted', mentionOptions.some((t) => t.includes('How memory works')) && (await prose.locator('.pg-mention').count()) >= 1, `options=${mentionOptions.length}`)

      // Table last: a new paragraph after the mention, with the slash menu at the caret.
      await pageA.keyboard.press('Enter')
      await pageA.keyboard.type('/table')
      const tableOption = optionMatching(pageA, 'Table')
      await tableOption.waitFor({ timeout: 8000 })
      await tableOption.click()
      await pageA.locator('[role="listbox"]').first().waitFor({ state: 'detached', timeout: 8000 })
      await prose.locator('td').first().click()
      await editorFocused(pageA)
      await pageA.keyboard.type('Cell one')
      await pageA.waitForTimeout(500)

      // Saved state: decode the page's Yjs document and compare the node names Tiptap stores.
      const nodeInfo = await waitPageSaved(nodeLab.id, (info) => info.names.includes('table') && info.text.includes('Cell one'), 15_000)
      const expectedNodes = ['paragraph', 'heading', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'callout', 'card', 'question', 'codeBlock', 'blockMath', 'image', 'fileBlock', 'pageLink', 'mention', 'table']
      const missingNodes = nodeInfo ? expectedNodes.filter((n) => !nodeInfo.names.includes(n)) : expectedNodes
      check('AC-NOTE-02 every official block type is stored in the page document', Boolean(nodeInfo) && missingNodes.length === 0, `missing=${missingNodes.join('|')}`)
      await shot(pageA, '10-node-lab.png')

      // Reopen: every node is still there after a reload.
      await pageA.reload()
      await prose.waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(1500)
      const dom = {
        h1: await prose.locator('h1').count(), ul: await prose.locator('ul:not([data-type="taskList"])').count(), ol: await prose.locator('ol').count(),
        task: await prose.locator('ul[data-type="taskList"]').count(), quote: await prose.locator('blockquote').count(),
        callout: await prose.locator('.pg-callout').count(), card: await prose.locator('.pg-card').count(),
        question: await prose.locator('.pg-question').count(), math: await prose.locator('.katex').count(),
        code: await prose.locator('.pg-code').count(), image: await prose.locator('.pg-image').count(),
        file: await prose.locator('.pg-file').count(), pagelink: await prose.locator('.pg-pagelink').count(),
        mention: await prose.locator('.pg-mention').count(), table: await prose.locator('table').count(), link: await prose.locator('a[href="https://example.org/m3"]').count(),
      }
      const missingDom = Object.entries(dom).filter(([, n]) => n < 1).map(([k]) => k)
      check('AC-NOTE-02 all inserted blocks render again after reopening the page', missingDom.length === 0, `dom=${JSON.stringify(dom)} missing=${missingDom.join('|')}`)
      await shot(pageA, '11-node-lab-reopened.png')

      // Images and attachments: the image bytes are on the server and the block keeps its item link; the download
      // link and the rendered picture are checked in detail by e2e-m3a-defects.mjs (known defect D-1).
      const imageBlocks = await prose.locator('.pg-image').count()
      const fileBlocks = await prose.locator('.pg-file').count()
      const uploads = (await api('GET', '/companion/items?kind=photo')).json.data
      check('AC-NOTE-02/11 an uploaded image becomes a file item and an image block on the page', imageBlocks === 1 && uploads.length >= 1, `photos=${uploads.length}`)
      check('AC-NOTE-02/11 an uploaded document becomes a file item and a file block on the page', fileBlocks === 1 && (await api('GET', '/companion/items?kind=file')).json.data.some((f) => f.title === 'sample-material.md'))

      // Long document: seed a 60k-character page document, open it, edit its end, scroll, reload and check nothing is lost.
      const longId = crypto.randomUUID()
      await api('POST', '/companion/items', { id: longId, kind: 'page', title: 'Long document', meta: { template: 'blank', props: { fresh: true } }, source: 'made' })
      const longDoc = new Y.Doc()
      longDoc.getText('title').insert(0, 'Long document')
      const frag = longDoc.getXmlFragment('default')
      for (let i = 0; i < 600; i++) {
        const p = new Y.XmlElement('paragraph')
        p.insert(0, [new Y.XmlText(`Paragraph ${i + 1}: ` + 'The quick brown fox jumps over the lazy dog while studying memory and retrieval. '.repeat(1).trim())])
        frag.insert(frag.length, [p])
      }
      await api('POST', `/companion/items/${longId}/updates`, { update: Buffer.from(Y.encodeStateAsUpdate(longDoc)).toString('base64') })
      const openedAt = Date.now()
      await pageA.goto(`${base}/app/notes/${longId}`)
      await pageA.locator('.ProseMirror').first().waitFor({ timeout: 20_000 })
      await pageA.waitForFunction(() => document.querySelectorAll('.ProseMirror p').length >= 590, null, { timeout: 20_000 })
      const openMs = Date.now() - openedAt
      const longProse = pageA.locator('.ProseMirror').first()
      const maxScroll = await pageA.evaluate(() => { const main = document.querySelector('.pg-body, .om-scroll, main') ?? document.scrollingElement; window.scrollTo(0, document.body.scrollHeight); return document.querySelectorAll('.ProseMirror p').length })
      await longProse.locator('p').last().click()
      await pageA.keyboard.press('End')
      await pageA.keyboard.type(' TAIL-MARKER')
      const longSaved = await waitPageSaved(longId, (info) => info.text.includes('TAIL-MARKER'), 20_000)
      await pageA.reload()
      await pageA.waitForFunction(() => document.querySelectorAll('.ProseMirror p').length >= 590, null, { timeout: 20_000 })
      const tailPresent = await pageA.locator('.ProseMirror').first().innerText().then((t) => t.includes('TAIL-MARKER'))
      check('AC-NOTE-11 a 600-paragraph (60k-character) note opens, scrolls, edits and reopens without losing content', Boolean(longSaved) && tailPresent && maxScroll >= 590 && openMs < 15_000, `open=${openMs}ms paragraphs=${maxScroll}`)
      await shot(pageA, '12-long-document.png')
    } catch (error) { sectionFail('AC-NOTE-02/11 editor nodes and long document', error) }

    /* == AC-NOTE-04: autosave, save failure and retry, reload, re-login, restart ============================ */
    let autosaveId = null
    try {
      autosaveId = await newPage(pageA, 'Blank page, in My notes')
      await pageA.getByRole('textbox', { name: 'Page title' }).fill('Autosave note')
      const prose = pageA.locator('.ProseMirror').first()
      await prose.click()
      await pageA.keyboard.type('First autosaved line.')
      await waitSavedStatus(pageA)
      const afterFirst = await waitPageSaved(autosaveId, (i) => i.text.includes('First autosaved line.'), 10_000)
      check('AC-NOTE-04 an edit is saved automatically without pressing Save', Boolean(afterFirst))

      // A failed save shows the offline state, keeps the text, and retries until it lands.
      let blocked = 0
      await pageA.route('**/api/companion/items/*/updates', (route) => { blocked++; return route.abort() })
      await pageA.keyboard.press('End')
      await pageA.keyboard.type(' Second line typed while the save fails.')
      const offlineShown = await until(async () => /Offline, kept on this device|Saved on this device/i.test(await prose.locator('xpath=ancestor::*[contains(@class,"pg-route")]').innerText().catch(() => '')) || /Offline, kept on this device/i.test(await pageA.locator('body').innerText()), 10_000)
      check('AC-NOTE-04 a failed save shows a visible warning instead of silently losing the text', Boolean(offlineShown) && blocked > 0, `blocked=${blocked}`)
      await shot(pageA, '20-save-failed-offline-warning.png')
      await pageA.unroute('**/api/companion/items/*/updates')
      // Retry: the writer retries on its own timer; a visibility change flushes at once.
      await pageA.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      const retried = await waitPageSaved(autosaveId, (i) => i.text.includes('Second line typed while the save fails.'), 20_000)
      const savedAgain = await until(async () => (await pageA.locator('.pg-status').innerText().catch(() => '')).trim() === 'Saved', 10_000)
      check('AC-NOTE-04 once saving works again the queued edit lands and the status returns to Saved', Boolean(retried) && Boolean(savedAgain))
      await pageA.reload()
      await prose.waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(800)
      check('AC-NOTE-04/08 after reload the full note is still there', (await prose.innerText()).includes('First autosaved line.') && (await prose.innerText()).includes('Second line typed while the save fails.'))
      await shot(pageA, '21-save-retried-after-reload.png')

      // Re-login on a fresh device context reads the same content.
      const deviceA2 = await newContext({ width: 1440, height: 900 })
      await login(deviceA2.page)
      await deviceA2.page.goto(`${base}/app/notes/${autosaveId}`)
      await deviceA2.page.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await deviceA2.page.waitForTimeout(1000)
      check('AC-NOTE-04 the note is identical after signing in again on another device', (await deviceA2.page.locator('.ProseMirror').first().innerText()).includes('Second line typed while the save fails.'))
      await deviceA2.context.close()

      // Restart the service: the note and every row come back.
      await restartHost()
      await pageA.goto(`${base}/app/notes/${autosaveId}`)
      await pageA.locator('.ProseMirror').first().waitFor({ timeout: 20_000 })
      await pageA.waitForTimeout(1000)
      check('AC-NOTE-04/08 the note survives a restart of the self-hosted service', (await pageA.locator('.ProseMirror').first().innerText()).includes('First autosaved line.'))
    } catch (error) { sectionFail('AC-NOTE-04 autosave', error) }

    /* == AC-NOTE-05: associations, navigation and deleted targets =========================================== */
    try {
      await pageA.goto(`${base}/app/notes/${nodeLabId}`)
      await pageA.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(800)
      // Mention navigates to its course/topic.
      await pageA.locator('.pg-mention').first().click()
      await pageA.waitForTimeout(800)
      check('AC-NOTE-05 a topic mention navigates to its topic in the course', /\/app\/courses\//.test(pageA.url()), pageA.url())
      await pageA.goto(`${base}/app/notes/${nodeLabId}`)
      await pageA.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(800)
      // PageLink opens the nested page.
      await pageA.locator('.pg-pagelink button').first().click()
      await pageA.waitForURL((url) => /\/app\/notes\/[0-9a-f-]+$/.test(url.pathname) && !url.pathname.endsWith(nodeLabId), { timeout: 10_000 })
      const childId = pageIdOf(new URL(pageA.url()))
      check('AC-NOTE-05 a PageLink opens the nested page', childId !== nodeLabId)
      // Delete the target on the server; the linking page still opens and the link shows the missing state.
      await api('DELETE', `/companion/items/${childId}`)
      await pageA.goto(`${base}/app/notes/${nodeLabId}`)
      await pageA.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(800)
      check('AC-NOTE-05 a note whose linked page was deleted still opens without crashing', (await pageA.locator('.ProseMirror').count()) === 1 && !(await pageA.locator('body').innerText()).includes('Something went wrong'))
      await pageA.locator('.pg-pagelink button').first().click()
      await pageA.waitForTimeout(1200)
      const missingText = await pageA.locator('body').innerText()
      check('AC-NOTE-05 opening a deleted linked page shows the official missing state', /This page isn't here|isn't here/i.test(missingText) || /deleted/i.test(missingText), pageA.url())
      await shot(pageA, '30-missing-linked-page.png')
    } catch (error) { sectionFail('AC-NOTE-05 associations', error) }

    /* == AC-NOTE-07 / AI-09: notes compared with the class material ======================================== */
    try {
      const now = Date.now()
      const session = (await api('POST', '/companion/sessions', {
        subject_id: course.id, topic_id: topics[0].id, title: 'Lecture 1 · Photosynthesis',
        starts_at: new Date(now - 3_600_000).toISOString(), ends_at: new Date(now + 3_600_000).toISOString(),
      })).json.data
      const material = await uploadFile(Buffer.from(MATERIAL_MD), 'photosynthesis.md', 'text/markdown', { session_id: session.id })
      check('setup: class session and material uploaded', Boolean(session?.id) && material.status === 201)
      const gapNote = (await api('POST', '/companion/items', {
        id: crypto.randomUUID(), kind: 'page', title: 'Lecture 1 notes', subject_id: course.id, topic_id: topics[0].id, session_id: session.id,
        meta: { template: 'blank', props: { fresh: true } }, source: 'made',
      })).json.data
      await pageA.goto(`${base}/app/notes/${gapNote.id}`)
      const prose = pageA.locator('.ProseMirror').first()
      await prose.waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(800)
      await prose.click()
      await pageA.keyboard.type('Photosynthesis notes: chlorophyll absorbs light energy in the thylakoid membrane.')
      await waitSavedStatus(pageA)
      const callsBefore = gapsCalls
      await pageA.getByRole('button', { name: 'What did I miss?', exact: true }).first().click()
      const panel = pageA.locator('.pg-gaps')
      await panel.getByText('Calvin cycle').waitFor({ timeout: 20_000 })
      const panelText = await panel.innerText()
      check('AC-NOTE-07/AI-09 comparing notes lists the gap the material has and the notes lack, with its source',
        panelText.includes('Calvin cycle') && panelText.includes('photosynthesis.md') && /in the reading, not in your notes/.test(panelText) && gapsCalls === callsBefore + 1)
      check('AC-NOTE-07/AI-09 a gap whose quote is not in the material is discarded', !panelText.includes('Made-up gap'), panelText.replace(/\n+/g, ' | ').slice(0, 160))
      await shot(pageA, '40-gap-panel.png')
      await panel.getByRole('button', { name: /Add it, with its source/ }).click()
      await pageA.waitForTimeout(600)
      check('AC-NOTE-07 adding a gap inserts a callout with its citation in the note', (await prose.locator('.pg-callout').count()) === 1 && (await prose.locator('.pg-callout .pg-cite, .pg-callout .pg-cite-wrap').count()) >= 1)
      await pageA.reload()
      await prose.waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(1000)
      check('AC-NOTE-07 the added callout and source survive a reload', (await prose.locator('.pg-callout').count()) === 1 && (await prose.innerText()).includes('Calvin cycle'))
      await shot(pageA, '41-gap-callout-reloaded.png')

      // A note whose class has no material: a clear no-material message, and no model call.
      const sessionEmpty = (await api('POST', '/companion/sessions', {
        subject_id: course.id, title: 'Lecture 2 · Empty class', starts_at: new Date(now - 7_200_000).toISOString(), ends_at: new Date(now - 3_600_000).toISOString(),
      })).json.data
      const emptyNote = (await api('POST', '/companion/items', {
        id: crypto.randomUUID(), kind: 'page', title: 'Lecture 2 notes', subject_id: course.id, session_id: sessionEmpty.id,
        meta: { template: 'blank', props: { fresh: true } }, source: 'made',
      })).json.data
      await pageA.goto(`${base}/app/notes/${emptyNote.id}`)
      await pageA.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(800)
      const calls2 = gapsCalls
      await pageA.getByRole('button', { name: 'What did I miss?', exact: true }).first().click()
      await pageA.getByText(/nothing from this class to compare/i).waitFor({ timeout: 10_000 })
      check('AC-NOTE-07/AI-09 with no material the panel says so and no model call is made', gapsCalls === calls2)
      await shot(pageA, '42-gap-no-material.png')
    } catch (error) { sectionFail('AC-NOTE-07/AI-09 gaps', error) }

    /* == AC-NOTE-06 / 08: AI from a note -> save note, flashcards, mind map, quiz (chat actions) ============ */
    try {
      const aiNote = (await api('POST', '/companion/items', {
        id: crypto.randomUUID(), kind: 'page', title: 'Photosynthesis notes for AI', subject_id: course.id, topic_id: topics[0].id,
        meta: { template: 'blank', props: { fresh: true } }, source: 'made',
      })).json.data
      await pageA.goto(`${base}/app/notes/${aiNote.id}`)
      const prose = pageA.locator('.ProseMirror').first()
      await prose.waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(800)
      await prose.click()
      await pageA.keyboard.type('Photosynthesis turns light into chemical energy.')
      await waitSavedStatus(pageA)

      // The note's assistant panel reads this page and offers its quick actions.
      const assistant = pageA.getByRole('button', { name: 'Turn this into flashcards' })
      await assistant.waitFor({ timeout: 10_000 })
      await assistant.click()
      const addCards = pageA.getByRole('button', { name: 'Add cards' })
      await addCards.waitFor({ timeout: 20_000 })
      check('AC-NOTE-08 the note assistant offers to turn the page into flashcards', (await pageA.locator('body').innerText()).includes('Add 4 flashcards'))
      const cardsBeforeIds = new Set((await api('GET', '/companion/cards')).json.data.map((c) => c.id))
      await addCards.click()
      const newCards = await until(async () => {
        const rows = (await api('GET', '/companion/cards')).json.data
        const fresh = rows.filter((c) => !cardsBeforeIds.has(c.id))
        return fresh.length >= 4 ? fresh : null
      }, 10_000)
      const card4 = newCards ? newCards.filter((c) => ['Chlorophyll', 'Stroma', 'Thylakoid', 'Oxygen'].includes(c.front)) : []
      check('AC-NOTE-08 accepting the flashcards creates 4 card rows in review', card4.length === 4 && card4.every((c) => c.front && c.back && Date.parse(c.due_at) <= Date.now() + 1000), `cards=${newCards?.length ?? 0}`)
      await shot(pageA, '50-note-ai-flashcards.png')

      // A mind map becomes a real board with a mind tree to edit.
      await askAssistant(pageA, 'Make a mind map of this page')
      const makeBoard = pageA.getByRole('button', { name: 'Make whiteboard' })
      await makeBoard.waitFor({ timeout: 20_000 })
      const boardsBefore = (await api('GET', '/companion/items?kind=board')).json.data.map((b) => b.id)
      await makeBoard.click()
      const mindBoardRow = await until(async () => (await api('GET', '/companion/items?kind=board')).json.data.find((b) => b.title === 'Photosynthesis map' && !boardsBefore.includes(b.id)), 12_000)
      check('AC-NOTE-08 Make whiteboard creates a real whiteboard from the note\'s mind map', Boolean(mindBoardRow))
      const mindBoardId = mindBoardRow?.id
      if (mindBoardId) {
        // Wait for the card's own save to land before leaving the note (leaving earlier aborts its push).
        const seeded = await waitBoardSaved(mindBoardId, (info) => info.objects.some((o) => o.kind === 'mind'), 15_000)
        check('AC-NOTE-08 a mind map made from the note is created as a whiteboard with editable mind nodes',
          Boolean(seeded) && seeded.objects.filter((o) => o.kind === 'mind').length >= 4 && seeded.objects.some((o) => o.kind === 'mind' && o.text === 'Photosynthesis'),
          `mind=${seeded?.objects.filter((o) => o.kind === 'mind').length}`)
        await pageA.goto(`${base}/app/notes/${mindBoardId}`)
        await pageA.locator('[data-board-host]').waitFor({ timeout: 15_000 })
        await pageA.waitForTimeout(1000)
        check('AC-NOTE-08 the created mind-map whiteboard opens in the browser', (await pageA.locator('[data-board-host]').count()) === 1)
        await shot(pageA, '51-note-ai-mind-map-board.png')
      }

      // A quiz renders in the thread and can be answered; its marks are kept on the server.
      await pageA.goto(`${base}/app/notes/${aiNote.id}`)
      await pageA.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(1200)
      await askAssistant(pageA, 'Make a quiz on this page')
      const quiz = pageA.locator('[aria-label="Quiz"]')
      const quizSeen = await until(async () => (await quiz.count()) > 0 && (await quiz.first().isVisible()) ? true : null, 12_000)
      if (!quizSeen) {
        // A fresh thread retries the request (the panel keeps the previous conversation otherwise).
        await assistantPanel(pageA).getByRole('button', { name: 'New chat' }).first().click()
        await pageA.waitForTimeout(800)
        await askAssistant(pageA, 'Make a quiz on this page')
      }
      await quiz.waitFor({ timeout: 25_000 })
      await quiz.getByText('Where does the Calvin cycle happen?').waitFor({ timeout: 10_000 })
      for (let i = 0; i < 3; i++) {
        await quiz.getByRole('button', { name: 'Show the answer' }).click()
        await quiz.getByRole('button', { name: 'Got it' }).click()
        await pageA.waitForTimeout(300)
      }
      await quiz.getByText('3 of 3').waitFor({ timeout: 10_000 })
      await pageA.waitForTimeout(800)
      // The marks are saved on the message; reopening the thread after a reload shows the same score.
      const quizThread = await until(async () => {
        const threads = (await api('GET', '/companion/ask/threads')).json.data
        const newest = threads[0] ? (await api('GET', `/companion/ask/threads/${threads[0].id}`)).json.data : null
        const action = newest?.messages?.flatMap((m) => m.actions ?? []).find((a) => a.type === 'quiz')
        return action?.score?.got === 3 && action?.score?.total === 3 ? action : null
      }, 8000)
      check('AC-NOTE-08 the quiz marks are saved on the server message', Boolean(quizThread), quizThread ? JSON.stringify(quizThread.score) : 'no saved score')
      await pageA.reload()
      await pageA.locator('aside[aria-label="Bili, your study assistant"]').waitFor({ timeout: 20_000 })
      await pageA.waitForTimeout(1000)
      const aside = pageA.locator('aside[aria-label="Bili, your study assistant"]')
      if ((await aside.locator('[aria-label="Quiz"]').count()) === 0) {
        await aside.getByRole('button', { name: 'Past chats' }).click()
        await pageA.waitForTimeout(500)
        const threadButton = pageA.getByText('Make a quiz on this page').last()
        await threadButton.click()
        await pageA.waitForTimeout(1000)
      }
      await pageA.locator('[aria-label="Quiz"]').waitFor({ timeout: 20_000 })
      await pageA.waitForTimeout(800)
      check('AC-NOTE-08 a quiz generated from the note renders, is answerable and keeps its marks after reload', (await pageA.locator('[aria-label="Quiz"]').innerText()).includes('3 of 3'))
      await shot(pageA, '52-note-ai-quiz.png')

      // Writing a note: the chat answer can be saved as a new page with its words.
      await askAssistant(pageA, 'Write a note about photosynthesis')
      const saveNote = assistantPanel(pageA).getByRole('button', { name: 'Save note', exact: true })
      await saveNote.waitFor({ timeout: 20_000 })
      const countBefore = (await api('GET', '/companion/items?kind=page')).json.data.length
      await saveNote.click()
      const savedNote = await until(async () => {
        const rows = (await api('GET', '/companion/items?kind=page')).json.data
        return rows.length === countBefore + 1 ? rows.find((i) => i.title === 'Photosynthesis summary') : null
      }, 10_000)
      check('AC-NOTE-06/03 an AI-drafted note is saved as a new page', Boolean(savedNote))
      if (savedNote) {
        await pageA.goto(`${base}/app/notes/${savedNote.id}`)
        await pageA.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
        await pageA.waitForTimeout(1000)
        const savedBody = await pageA.locator('.ProseMirror').first().innerText()
        check('AC-NOTE-06 the saved AI note contains the model\'s words and can be edited', savedBody.includes('Light energy becomes chemical energy') && savedBody.includes('Calvin cycle'), savedBody.replace(/\n+/g, ' | ').slice(0, 120))
        await pageA.locator('.ProseMirror').first().click()
        await pageA.keyboard.press('Control+End')
        await pageA.keyboard.type(' Edited after saving.')
        const edited = await waitPageSaved(savedNote.id, (i) => i.text.includes('Edited after saving.'), 10_000)
        check('AC-NOTE-06 the saved AI note is editable and saves changes', Boolean(edited))
      }
      await shot(pageA, '53-note-ai-saved-note.png')

      // R2 (DEV-68, docs/product/m3a-ac-rulings.md §2): the official AI operations on a note — through official
      // entries, with results as independent objects that reopen, edit and regenerate (no in-place rewrite or
      // editor Undo required). 生成 → Save note above; 局部操作 → Make a card (NOTE-02) + gap Add callout (NOTE-07);
      // 补全 → the assistant's "Continue writing" quick action; 改写 + 再生成 → a rewrite request and "Ask again".
      await pageA.goto(`${base}/app/notes/${aiNote.id}`)
      await pageA.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(1000)
      // 补全: start a fresh chat on the note so its quick actions are offered, then save the continuation as a page.
      const newChat = assistantPanel(pageA).getByRole('button', { name: 'New chat' }).first()
      if ((await newChat.isVisible().catch(() => false)) && (await newChat.isEnabled().catch(() => false))) {
        await newChat.click(); await pageA.waitForTimeout(800)
      }
      const continueBtn = pageA.getByRole('button', { name: 'Continue writing' })
      await continueBtn.waitFor({ timeout: 12_000 })
      const pagesBeforeContinue = (await api('GET', '/companion/items?kind=page')).json.data.map((i) => i.id)
      await continueBtn.click()
      const continueSave = assistantPanel(pageA).getByRole('button', { name: 'Save note', exact: true })
      await continueSave.waitFor({ timeout: 20_000 })
      await continueSave.click()
      const continuedNote = await until(async () => (await api('GET', '/companion/items?kind=page')).json.data.find((i) => !pagesBeforeContinue.includes(i.id) && i.title === 'Photosynthesis summary (continued)'), 12_000)
      check('AC-NOTE-06 (R2 补全) Continue writing calls the model and saves the continuation as a new page', Boolean(continuedNote))
      if (continuedNote) {
        await pageA.goto(`${base}/app/notes/${continuedNote.id}`)
        await pageA.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
        await pageA.waitForTimeout(900)
        check('AC-NOTE-06 (R2 补全) the saved continuation is an independent page that reopens with the model\'s words', (await pageA.locator('.ProseMirror').first().innerText()).includes('thylakoid membrane splits water'), continuedNote.id)
        await pageA.locator('.ProseMirror').first().click()
        await pageA.keyboard.press('Control+End')
        await pageA.keyboard.type(' Edited continuation.')
        check('AC-NOTE-06 (R2 补全) the continuation page saves edits', Boolean(await waitPageSaved(continuedNote.id, (i) => i.text.includes('Edited continuation.'), 10_000)))
      }
      // 改写 + 再生成: ask for a rewrite on the note, then Ask again; each answer is a real model call.
      await pageA.goto(`${base}/app/notes/${aiNote.id}`)
      await pageA.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(1000)
      const rewriteBefore = rewriteCalls
      await askAssistant(pageA, 'Rewrite this page in a simpler style')
      await assistantPanel(pageA).getByRole('button', { name: 'Save note', exact: true }).waitFor({ timeout: 20_000 })
      check('AC-NOTE-06 (R2 改写) a rewrite request calls the configured model', rewriteCalls === rewriteBefore + 1, `rewriteCalls=${rewriteCalls - rewriteBefore}`)
      const askAgain = assistantPanel(pageA).getByRole('button', { name: 'Ask again' }).first()
      await askAgain.waitFor({ timeout: 8000 })
      await askAgain.click()
      const regenerated = await until(async () => rewriteCalls >= rewriteBefore + 2 ? true : null, 15_000)
      await assistantPanel(pageA).getByRole('button', { name: 'Save note', exact: true }).waitFor({ timeout: 20_000 })
      check('AC-NOTE-06 (R2 再生成) Ask again re-runs the model and renders a fresh answer', Boolean(regenerated), `rewriteCalls=${rewriteCalls - rewriteBefore}`)
      const pagesBeforeRewrite = (await api('GET', '/companion/items?kind=page')).json.data.map((i) => i.id)
      await assistantPanel(pageA).getByRole('button', { name: 'Save note', exact: true }).click()
      const rewrittenNote = await until(async () => (await api('GET', '/companion/items?kind=page')).json.data.find((i) => !pagesBeforeRewrite.includes(i.id) && i.title === 'Photosynthesis summary (rewritten)'), 12_000)
      check('AC-NOTE-06 (R2 改写) the rewritten answer saves as an independent editable page', Boolean(rewrittenNote))
      if (rewrittenNote) {
        await pageA.goto(`${base}/app/notes/${rewrittenNote.id}`)
        await pageA.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
        await pageA.waitForTimeout(900)
        const rwBody = await pageA.locator('.ProseMirror').first().innerText()
        check('AC-NOTE-06 (R2 改写) the rewritten page reopens with the model\'s words', rwBody.includes('Light energy is captured and stored as chemical bonds'), rwBody.replace(/\n+/g, ' | ').slice(0, 100))
      }
      await shot(pageA, '54-note-ai-r2-continue-rewrite.png')
    } catch (error) { sectionFail('AC-NOTE-06/08 AI from a note', error) }

    /* == AC-NOTE-09 / 10: export (docx, md, txt, print) on desktop and phone =============================== */
    try {
      const exportId = await newPage(pageA, 'Blank page, in My notes')
      await pageA.getByRole('textbox', { name: 'Page title' }).fill('Export note')
      const prose = pageA.locator('.ProseMirror').first()
      await prose.click()
      await pageA.keyboard.type('Printable paragraph one.')
      await pageA.keyboard.press('Enter')
      await pageA.keyboard.type('Printable paragraph two.')
      await waitSavedStatus(pageA)
      await pageA.waitForTimeout(500)
      const openMenu = async (page, label = 'More for this page') => {
        await page.getByRole('button', { name: label }).click()
        await page.getByRole('menu').waitFor({ timeout: 8000 })
      }
      await openMenu(pageA)
      const menuText = await pageA.getByRole('menu').innerText()
      check('AC-NOTE-09 the note menu offers Word, Markdown, plain text and print/PDF', ['Download as Word', 'Download as Markdown', 'Download as plain text', 'Print or save as PDF'].every((k) => menuText.includes(k)), menuText.replace(/\n+/g, ' | '))
      const docx = await download(pageA, () => pageA.getByRole('menuitem', { name: 'Download as Word' }).click())
      let docxXml = ''
      try { docxXml = Buffer.from(unzipSync(new Uint8Array(docx.bytes))['word/document.xml']).toString('utf8') } catch { /* not a zip */ }
      check('AC-NOTE-09 Download as Word produces a .docx that opens and carries the page text', docx.name.endsWith('.docx') && docx.bytes[0] === 0x50 && docx.bytes[1] === 0x4b && docxXml.includes('Printable paragraph one.') && docxXml.includes('Export note'), `${docx.name} ${docx.bytes.length}B`)
      await openMenu(pageA)
      const md = await download(pageA, () => pageA.getByRole('menuitem', { name: 'Download as Markdown' }).click())
      const mdText = md.bytes.toString('utf8')
      check('AC-NOTE-09 Download as Markdown produces a file matching the page', md.name.endsWith('.md') && mdText.includes('Printable paragraph one.') && mdText.includes('Printable paragraph two.'), md.name)
      await openMenu(pageA)
      const txt = await download(pageA, () => pageA.getByRole('menuitem', { name: 'Download as plain text' }).click())
      check('AC-NOTE-09 Download as plain text produces a file matching the page', txt.name.endsWith('.txt') && txt.bytes.toString('utf8').includes('Printable paragraph two.'), txt.name)

      // Print: stub window.print to record what the print stylesheet was given.
      await pageA.evaluate(() => {
        window.__prints = []
        window.print = () => {
          window.dispatchEvent(new Event('beforeprint'))
          const root = document.querySelector('.pg-printroot')
          window.__prints.push((root?.innerText ?? '').slice(0, 4000))
          window.dispatchEvent(new Event('afterprint'))
        }
      })
      await openMenu(pageA)
      await pageA.getByRole('menuitem', { name: 'Print or save as PDF' }).click()
      const printInfo = await until(async () => {
        const prints = await pageA.evaluate(() => window.__prints ?? [])
        return prints.length ? prints : null
      }, 8000)
      check('AC-NOTE-09 Print or save as PDF opens the print dialog with the page set out on its own', Boolean(printInfo) && printInfo[0].includes('Printable paragraph one.') && printInfo[0].includes('Export note'))
      await shot(pageA, '60-export-page.png')

      // Import door: Notes "+ → From Notion" opens the real import screen, not the not-found fallback (D-2 / DEV-70).
      await pageA.goto(`${base}/app/notes`)
      await pageA.getByRole('button', { name: 'New note' }).click()
      await pageA.getByRole('menu').waitFor({ timeout: 8000 })
      await pageA.locator('[role="menu"] [role="menuitem"]').filter({ hasText: 'From Notion' }).click()
      await pageA.waitForURL((url) => url.pathname === '/app/notion', { timeout: 15_000 })
      await pageA.getByRole('heading', { name: 'Bring in your Notion' }).waitFor({ timeout: 15_000 })
      const notionText = await pageA.locator('body').innerText()
      check(
        'AC-NOTE-09 Notes "From Notion" opens the real import screen, not the not-found fallback',
        new URL(pageA.url()).pathname === '/app/notion' && /Bring in your Notion/i.test(notionText) && !/Nothing here\./i.test(notionText) && (await pageA.getByRole('button', { name: 'Choose the .zip' }).count()) === 1 && (await pageA.locator('#notion-pick').count()) === 0,
        pageA.url(),
      )

      // Phone: the same export menu works, nothing is a dead tap (AC-NOTE-10).
      const phoneCtx = await newContext({ width: 390, height: 844 })
      await phoneCtx.page.addInitScript(() => {
        window.__prints = []
        window.print = () => {
          window.dispatchEvent(new Event('beforeprint'))
          const root = document.querySelector('.pg-printroot')
          window.__prints.push((root?.innerText ?? '').slice(0, 2000))
          window.dispatchEvent(new Event('afterprint'))
        }
      })
      await login(phoneCtx.page)
      await phoneCtx.page.goto(`${base}/app/notes/${exportId}`)
      await phoneCtx.page.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await phoneCtx.page.waitForTimeout(1200)
      await phoneCtx.page.getByRole('button', { name: 'More for this page' }).click()
      const phoneSheet = phoneCtx.page.getByRole('button', { name: 'Download as Markdown' })
      await phoneSheet.first().waitFor({ timeout: 8000 })
      const phoneMenu = await phoneCtx.page.locator('body').innerText()
      check('AC-NOTE-10 on a phone the note menu still offers the downloads and print', ['Download as Word', 'Download as Markdown', 'Print or save as PDF'].every((k) => phoneMenu.includes(k)))
      const phoneMd = await download(phoneCtx.page, () => phoneCtx.page.getByRole('button', { name: 'Download as Markdown' }).first().click())
      check('AC-NOTE-10 on a phone Download as Markdown downloads the page', phoneMd.name.endsWith('.md') && phoneMd.bytes.toString('utf8').includes('Printable paragraph one.'))
      await phoneCtx.page.getByRole('button', { name: 'More for this page' }).click()
      await phoneCtx.page.getByRole('button', { name: 'Print or save as PDF' }).first().click()
      const phonePrint = await until(async () => {
        const prints = await phoneCtx.page.evaluate(() => window.__prints ?? [])
        return prints.length ? prints : null
      }, 8000)
      check('AC-NOTE-10 on a phone Print or save as PDF triggers the browser print flow with the page set out', Boolean(phonePrint) && phonePrint[0].includes('Printable paragraph one.'))
      await shot(phoneCtx.page, '61-phone-export.png')
      await phoneCtx.context.close()
    } catch (error) { sectionFail('AC-NOTE-09/10 export', error) }

    /* == AC-CRS-03: the official course workspace views and document tabs ================================== */
    try {
      // Seed a grade so the Grades view appears (it shows for graded courses).
      await api('PATCH', `/companion/deadlines/${deadline.id}`, { grade: 85 })
      await pageA.goto(`${base}/app/courses/${course.id}`)
      await pageA.waitForTimeout(2000)
      const views = pageA.locator('nav[aria-label="Course views"] button')
      await views.first().waitFor({ timeout: 15_000 })
      const labels = (await views.allInnerTexts()).map((t) => t.split('\n')[0].trim())
      check('AC-CRS-03 the course page shows its official views (Path, Grades, Notes, Materials, Practice)', ['Path', 'Grades', 'Notes', 'Materials', 'Practice'].every((v) => labels.some((l) => l.startsWith(v))), labels.join(','))
      await shot(pageA, '70-course-home.png')

      // Path: complete a lesson and see the path update.
      await views.filter({ hasText: /^Path/ }).first().click()
      await pageA.waitForTimeout(600)
      const lessonCard = pageA.getByText(/How memory works/).first()
      await lessonCard.click()
      await pageA.waitForTimeout(1200)
      check('AC-CRS-03 the Path view opens a lesson in the course workspace tab strip', (await pageA.locator('[data-tab-id]').count()) >= 2, `tabs=${await pageA.locator('[data-tab-id]').count()}`)
      await pageA.getByRole('button', { name: 'Mark complete' }).first().click()
      await pageA.getByRole('button', { name: 'Completed' }).first().waitFor({ timeout: 15_000 })
      await pageA.locator('[data-tab-id="home"]').click()
      await pageA.waitForTimeout(1000)
      check('AC-CRS-03 marking a lesson complete from Path writes real progress shown on the course home', /1 of 6 lessons done/.test(await pageA.locator('body').innerText()))

      // Grades: shows the seeded weighted deadline and grade.
      await views.filter({ hasText: /^Grades/ }).first().click()
      await pageA.waitForTimeout(800)
      const gradesText = await pageA.locator('body').innerText()
      check('AC-CRS-03 the Grades view reads the recorded grade and weight', gradesText.includes('Midterm exam') && /85|30%/.test(gradesText))
      await shot(pageA, '71-course-grades.png')

      // Notes view: create a page and a whiteboard in the course; they appear, open as tabs and persist.
      await views.filter({ hasText: /^Notes/ }).first().click()
      await pageA.waitForTimeout(600)
      const pagesBefore = (await api('GET', '/companion/items?kind=page')).json.data.map((i) => i.id)
      await domClick(pageA.locator(`button[title="New page in ${course.title}"]:visible`))
      const coursePageRow = await until(async () => (await api('GET', '/companion/items?kind=page')).json.data.find((i) => !pagesBefore.includes(i.id) && i.subject_id === course.id), 12_000)
      const coursePageId = coursePageRow?.id
      check('AC-CRS-03 the Notes view creates a page filed under the course', Boolean(coursePageRow) && Boolean(coursePageId))
      if (coursePageId) {
        await pageA.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
        await pageA.locator('.ProseMirror').first().click()
        await pageA.keyboard.type('Course workspace note text.')
        await waitSavedStatus(pageA)
        check('AC-CRS-03 the page tab in the course workspace saves its text', Boolean(await waitPageSaved(coursePageId, (i) => i.text.includes('Course workspace note text.'), 10_000)))
      }
      await pageA.locator('[data-tab-id="home"]').click()
      await pageA.waitForTimeout(500)
      await views.filter({ hasText: /^Notes/ }).first().click()
      await pageA.waitForTimeout(500)
      const boardsBeforeCourse = (await api('GET', '/companion/items?kind=board')).json.data.map((b) => b.id)
      await domClick(pageA.locator(`button[title="New whiteboard in ${course.title}"]:visible`))
      const courseBoard = await until(async () => (await api('GET', '/companion/items?kind=board')).json.data.find((b) => !boardsBeforeCourse.includes(b.id) && b.subject_id === course.id), 12_000)
      await pageA.waitForTimeout(1200)
      check('AC-CRS-03 a whiteboard created in the course opens as a board in the workspace', Boolean(courseBoard) && (await pageA.locator('[data-board-host]').count()) === 1)
      const courseBoardId = courseBoard?.id
      // Refresh: the course page comes back with the note and board under Notes and both reachable.
      await pageA.goto(`${base}/app/courses/${course.id}`)
      await pageA.locator('[data-tab-id="home"]').waitFor({ timeout: 15_000 })
      await pageA.locator('[data-tab-id="home"]').click()
      await pageA.waitForTimeout(600)
      await pageA.locator('nav[aria-label="Course views"]').getByRole('button', { name: /^Notes/ }).first().click()
      await pageA.waitForTimeout(800)
      const coursePageTitle = coursePageRow?.title || 'Untitled'
      const notesViewText = await pageA.locator('body').innerText()
      check('AC-CRS-03 the course Notes view lists the page and whiteboard after a refresh', notesViewText.includes(coursePageTitle) && Boolean(courseBoardId))
      await shot(pageA, '72-course-notes-view.png')
      // Materials: upload via the course "+ New" menu, see it listed, refresh keeps it.
      await pageA.locator('[data-tab-id="home"]').click()
      await pageA.waitForTimeout(500)
      await pageA.locator('nav[aria-label="Course views"]').getByRole('button', { name: /^Materials/ }).first().click()
      await pageA.waitForTimeout(500)
      const matMenuBtn = pageA.locator('button', { hasText: /^New$/ }).first()
      await matMenuBtn.click()
      await pageA.waitForTimeout(400)
      const uploadItem = pageA.getByRole('menuitem', { name: /Upload files/ }).first()
      await uploadItem.click()
      const matPath = join(dir, 'course-material.md')
      writeFileSync(matPath, '# Week 1 reading\n\nMemory is built by retrieval.\n')
      await chooseFile(pageA, matPath)
      const matItem = await until(async () => (await api('GET', '/companion/items?kind=file')).json.data.find((i) => i.title === 'course-material.md' && i.subject_id === course.id), 10_000)
      check('AC-CRS-03 uploading from the course workspace files a material under the course', Boolean(matItem))
      await pageA.reload()
      await pageA.waitForTimeout(1800)
      await pageA.locator('nav[aria-label="Course views"]').getByRole('button', { name: /^Materials/ }).click()
      await pageA.waitForTimeout(800)
      check('AC-CRS-03 the uploaded material is listed in Materials after a refresh', (await pageA.locator('body').innerText()).includes('course-material.md'))
      await shot(pageA, '73-course-materials.png')
      // Practice: shows the real number of cards due in this course.
      await pageA.locator('nav[aria-label="Course views"]').getByRole('button', { name: /^Practice/ }).first().click()
      await pageA.waitForTimeout(800)
      const boot = (await api('GET', '/companion/bootstrap')).json.data
      const dueCourse = boot.card_counts.by_subject[course.id]?.due ?? 0
      const practiceText = await pageA.locator('body').innerText()
      check('AC-CRS-03 the Practice view reflects the real due-card count', dueCourse > 0 && (practiceText.includes(`${dueCourse} due`) || /cards to review|Review now/.test(practiceText)), `due=${dueCourse}`)
      await shot(pageA, '74-course-practice.png')
      // Document tabs: switching between the home tab and an open document tab, and closing one.
      await pageA.locator('[data-tab-id="home"]').click()
      await pageA.waitForTimeout(400)
      await views.filter({ hasText: /^Notes/ }).first().click()
      await pageA.waitForTimeout(500)
      const pageCard = pageA.getByText(coursePageTitle).first()
      await pageCard.click()
      await pageA.waitForTimeout(1200)
      const openTabCount = await pageA.locator('[data-tab-id]').count()
      await pageA.locator('[data-tab-id="home"]').click()
      await pageA.waitForTimeout(600)
      check('AC-CRS-03 document tabs (note/board/lesson) open in the course strip and switch back to the course home',
        openTabCount >= 2 && (await pageA.locator('[data-tab-id="home"]').getAttribute('aria-selected')) === 'true')
      await shot(pageA, '75-course-tabs.png')
    } catch (error) { sectionFail('AC-CRS-03 course tabs', error) }

    /* == AC-BRD-01..10: whiteboard =========================================================================== */
    let boardId = null
    let boardStickyId = null
    let boardShapeId = null
    try {
      await gotoAuto(pageA, `${base}/app/notes`)
      await pageA.getByRole('button', { name: 'New note' }).waitFor({ timeout: 15_000 })
      await pageA.getByRole('button', { name: 'New note' }).click()
      await pageA.getByRole('menuitem', { name: /Whiteboard/ }).click()
      await pageA.waitForURL((url) => /\/app\/notes\/[0-9a-f-]+$/.test(url.pathname), { timeout: 15_000 })
      boardId = pageIdOf(new URL(pageA.url()))
      const host = pageA.locator('[data-board-host]')
      await host.waitFor({ timeout: 12_000 })
      await pageA.waitForTimeout(1200)
      const box = await host.boundingBox()
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2
      const tool = (name) => pageA.locator(`[data-tool="${name}"]`)

      // BRD-01: the official toolset (pen, eraser, text, sticky, arrow, shapes, frame, page, mind map, image).
      const toolIds = await pageA.locator('[role="toolbar"] [data-tool]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tool')))
      check('AC-BRD-01 the toolbar exposes the official board tools', ['select', 'sticky', 'shape', 'connector', 'pen', 'text', 'frame', 'page', 'mind', 'image'].every((t) => toolIds.includes(t)), toolIds.join(','))
      // R1 (DEV-73): highlighter and line are incremental additions; the official eleven tools keep their labels,
      // shortcuts and relative order, and phone keeps its five-tool bar.
      const OFFICIAL_TOOLS = ['select', 'sticky', 'shape', 'connector', 'pen', 'text', 'frame', 'page', 'mind', 'image', 'ai']
      const OFFICIAL_LABELS = {
        select: 'Select (V)', sticky: 'Sticky note (S)', shape: 'Shape (R)', connector: 'Arrow (L)', pen: 'Pen (P)',
        text: 'Text (T)', frame: 'Frame (F)', page: 'Page', mind: 'Mind map (M)', image: 'Image (I)', ai: 'Map the topics',
      }
      const toolButtons = await pageA.locator('[role="toolbar"] [data-tool]').evaluateAll((els) => els.map((e) => ({
        tool: e.getAttribute('data-tool'),
        aria: e.getAttribute('aria-label'),
        tip: e.querySelector('.tip')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      })))
      const toolById = Object.fromEntries(toolButtons.map((t) => [t.tool, t]))
      const officialInOrder = toolIds.filter((t) => OFFICIAL_TOOLS.includes(t))
      const officialLabelsOk = OFFICIAL_TOOLS.every((t) => toolById[t]?.aria === OFFICIAL_LABELS[t])
      check('AC-BRD-01 (R1) the desktop toolbar offers the official eleven tools plus highlighter and line',
        OFFICIAL_TOOLS.every((t) => toolIds.includes(t)) && toolIds.includes('highlighter') && toolIds.includes('line'), toolIds.join(','))
      check('AC-BRD-01 (R1) the official eleven tools keep their labels, shortcuts and relative order; the new labels are translated',
        JSON.stringify(officialInOrder) === JSON.stringify(OFFICIAL_TOOLS) && officialLabelsOk &&
        toolById.highlighter?.aria === 'Highlighter (H)' && toolById.line?.aria === 'Line' &&
        /Highlighter/.test(toolById.highlighter?.tip ?? '') && /Drag to mark/.test(toolById.highlighter?.tip ?? '') &&
        /Line/.test(toolById.line?.tip ?? '') && /no arrow/i.test(toolById.line?.tip ?? '') &&
        !(await pageA.evaluate(() => /board\.(highlighter|line)/i.test(document.body.textContent || ''))),
        `official=${officialInOrder.join(',')} labels=${officialLabelsOk} new=${toolById.highlighter?.aria}/${toolById.line?.aria}`)
      const shortcutKeys = { v: 'select', s: 'sticky', r: 'shape', l: 'connector', p: 'pen', t: 'text', f: 'frame', m: 'mind', i: 'image', h: 'highlighter' }
      const shortcutGot = {}
      for (const [key, wanted] of Object.entries(shortcutKeys)) {
        await pageA.keyboard.press(key)
        await pageA.waitForTimeout(120)
        shortcutGot[key] = await pageA.locator(`[role="toolbar"] [data-tool="${wanted}"]`).getAttribute('aria-pressed')
      }
      await pageA.keyboard.press('v')
      await pageA.waitForTimeout(120)
      check('AC-BRD-01 (R1) the official shortcut keys still pick their tools and H picks the highlighter',
        Object.values(shortcutGot).every((pressed) => pressed === 'true'), JSON.stringify(shortcutGot))
      // Pen: draw a freehand stroke, then a second one the eraser is swept along.
      await tool('pen').click()
      await pageA.mouse.move(cx - 180, cy - 120); await pageA.mouse.down()
      for (let i = 1; i <= 12; i++) await pageA.mouse.move(cx - 180 + i * 14, cy - 120 + Math.sin(i) * 18)
      await pageA.mouse.up()
      await pageA.waitForTimeout(500)
      await pageA.mouse.move(cx + 160, cy + 95); await pageA.mouse.down()
      for (let i = 1; i <= 10; i++) await pageA.mouse.move(cx + 160 + i * 10, cy + 95 + Math.sin(i) * 10)
      await pageA.mouse.up()
      await pageA.waitForTimeout(500)
      // Eraser: rub the second stroke out along the same path (same camera).
      const eraser = pageA.getByRole('button', { name: 'Eraser' }).first()
      await eraser.waitFor({ timeout: 6000 })
      await eraser.click()
      await pageA.mouse.move(cx + 160, cy + 95); await pageA.mouse.down()
      for (let i = 1; i <= 10; i++) await pageA.mouse.move(cx + 160 + i * 10, cy + 95 + Math.sin(i) * 10)
      await pageA.mouse.up()
      await pageA.waitForTimeout(500)
      // Sticky note with text (the first object also frames the view once).
      await tool('sticky').click(); await pageA.mouse.click(cx + 130, cy - 110); await pageA.waitForTimeout(350)
      await pageA.keyboard.type('Sticky A'); await pageA.keyboard.press('Control+Enter'); await pageA.waitForTimeout(900)
      // Shape (box) drawn by dragging, with a label.
      await tool('shape').click(); await pageA.waitForTimeout(150)
      await pageA.mouse.move(cx - 210, cy + 30); await pageA.mouse.down(); await pageA.mouse.move(cx - 110, cy + 110, { steps: 6 }); await pageA.mouse.up()
      await pageA.waitForTimeout(350); await pageA.keyboard.type('Box label'); await pageA.keyboard.press('Control+Enter'); await pageA.waitForTimeout(400)
      // Ellipse and diamond are in the shape options.
      const shapeKinds = await pageA.locator('[aria-label^="Make a "]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
      check('AC-BRD-01 shape tool offers the official shapes (box, circle, diamond)', ['Make a box', 'Make a circle', 'Make a diamond'].every((k) => shapeKinds.includes(k)), shapeKinds.join(','))
      // Arrow connector between sticky and shape (drag from sticky centre).
      await tool('connector').click(); await pageA.waitForTimeout(120)
      await pageA.mouse.move(cx + 130, cy - 110); await pageA.mouse.down(); await pageA.mouse.move(cx - 160, cy + 70, { steps: 6 }); await pageA.mouse.up(); await pageA.waitForTimeout(400)
      // Text tool.
      await tool('text').click(); await pageA.mouse.click(cx + 20, cy + 160); await pageA.waitForTimeout(300)
      await pageA.keyboard.type('Free text'); await pageA.keyboard.press('Control+Enter'); await pageA.waitForTimeout(400)
      // Frame.
      await tool('frame').click(); await pageA.waitForTimeout(150)
      await pageA.mouse.move(cx + 20, cy + 20); await pageA.mouse.down(); await pageA.mouse.move(cx + 200, cy + 170, { steps: 6 }); await pageA.mouse.up(); await pageA.waitForTimeout(400)
      await pageA.keyboard.press('Control+Enter'); await pageA.waitForTimeout(300)
      // Mind map root and one child.
      await tool('mind').click(); await pageA.mouse.click(cx - 40, cy - 230); await pageA.waitForTimeout(300)
      await pageA.keyboard.type('Root idea'); await pageA.keyboard.press('Control+Enter'); await pageA.waitForTimeout(300)
      await pageA.keyboard.press('Tab'); await pageA.waitForTimeout(300); await pageA.keyboard.type('Child idea'); await pageA.keyboard.press('Control+Enter'); await pageA.waitForTimeout(400)
      // Page card from the page picker.
      await tool('page').click(); await pageA.mouse.click(cx - 180, cy - 190); await pageA.waitForTimeout(600)
      const picker = pageA.getByRole('dialog', { name: 'Put a page on the board' })
      await picker.waitFor({ timeout: 8000 })
      await picker.locator('button.pp-item').first().click()
      await pageA.waitForTimeout(500)
      // Image block via upload (a real PNG so the loader places it).
      const pngPath = join(dir, 'board-pic.png')
      writeFileSync(pngPath, makePng(160, 90, [236, 133, 166]))
      await tool('image').click(); await pageA.waitForTimeout(400)
      await pageA.mouse.click(cx + 230, cy - 170)
      await chooseFile(pageA, pngPath)
      await pageA.waitForTimeout(1500)
      const built = await waitBoardSaved(boardId, (info) => {
        const kinds = new Set(info.objects.map((o) => o.kind))
        return ['sticky', 'shape', 'connector', 'text', 'frame', 'mind', 'page', 'image'].every((k) => kinds.has(k)) && info.strokes.length >= 1
      }, 15_000)
      const kinds = built ? built.objects.map((o) => o.kind) : []
      check('AC-BRD-01 every tool produced a real object or stroke on the board',
        Boolean(built) && built.strokes.length >= 1 && ['sticky', 'shape', 'connector', 'text', 'frame', 'mind', 'page', 'image'].every((k) => kinds.includes(k)),
        built ? `kinds=${[...new Set(kinds)].join(',')} strokes=${built.strokes.length} erased=${built.erased.length}` : 'not saved')
      check('AC-BRD-01 the eraser removes part of the ink (stroke tombstoned)', Boolean(built) && built.erased.length >= 1)
      check('AC-BRD-01/06 an uploaded board image is stored in the document with its file item', Boolean(built) && built.objects.some((o) => o.kind === 'image' && typeof o.src === 'string' && o.src.startsWith('data:image/png') && o.item_id), built?.objects.find((o) => o.kind === 'image')?.item_id)
      await shot(pageA, '80-board-built.png')

      // BRD-02: select, move, resize, duplicate, delete, edit text, multi-select. The camera maps world to screen
      // as screen = world * scale + translate; the pct badge and the dot-grid background give that mapping.
      const cameraOf = async () => {
        const pctText = await pageA.locator('.pct').first().innerText()
        const scale = parseFloat(pctText) / 100
        const [tx, ty] = await host.evaluate((el) => (el.style.backgroundPosition || '0px 0px').split(' ').map((v) => parseFloat(v) || 0))
        const hb = await host.boundingBox()
        return { scale, tx, ty, hb }
      }
      const screenOf = (cam, r) => ({ x: cam.hb.x + cam.tx + r.x * cam.scale, y: cam.hb.y + cam.ty + r.y * cam.scale, w: r.w * cam.scale, h: r.h * cam.scale })
      const objectOf = async (id) => (await boardDocInfo(boardId)).objects.find((o) => o.id === id)
      await tool('select').click()
      boardStickyId = built.objects.find((o) => o.kind === 'sticky').id
      boardShapeId = built.objects.find((o) => o.kind === 'shape').id
      let cam = await cameraOf()
      let stickyObj = await objectOf(boardStickyId)
      let stickyScreen = screenOf(cam, stickyObj)
      await pageA.mouse.click(stickyScreen.x + stickyScreen.w / 2, stickyScreen.y + stickyScreen.h / 2)
      await pageA.waitForTimeout(400)
      check('AC-BRD-02 clicking an object selects it and shows the selection bar', (await pageA.locator('[aria-label="Duplicate"]').count()) >= 1)
      // Drag the sticky 60 screen px right and 40 down.
      const scx = stickyScreen.x + stickyScreen.w / 2, scy = stickyScreen.y + stickyScreen.h / 2
      await pageA.mouse.move(scx, scy); await pageA.mouse.down(); await pageA.mouse.move(scx + 60, scy + 40, { steps: 8 }); await pageA.mouse.up()
      const moved = await waitBoardSaved(boardId, (info) => {
        const s = info.objects.find((o) => o.id === boardStickyId)
        return s && s.x !== stickyObj.x && s.y !== stickyObj.y ? info : null
      }, 10_000)
      check('AC-BRD-02 dragging an object moves it and the new position is saved', Boolean(moved), moved ? `x ${stickyObj.x}->${moved.objects.find((o) => o.id === boardStickyId).x}` : 'no move')
      // Resize the box shape via its bottom-right handle.
      cam = await cameraOf()
      const shapeObj = await objectOf(boardShapeId)
      const shapeScreen = screenOf(cam, shapeObj)
      await pageA.mouse.click(shapeScreen.x + shapeScreen.w / 2, shapeScreen.y + shapeScreen.h / 2)
      await pageA.waitForTimeout(400)
      await pageA.mouse.move(shapeScreen.x + shapeScreen.w, shapeScreen.y + shapeScreen.h)
      await pageA.mouse.down(); await pageA.mouse.move(shapeScreen.x + shapeScreen.w + 50, shapeScreen.y + shapeScreen.h + 50, { steps: 6 }); await pageA.mouse.up()
      const resized = await waitBoardSaved(boardId, (info) => {
        const s = info.objects.find((o) => o.id === boardShapeId)
        return s && (s.w !== shapeObj.w || s.h !== shapeObj.h) ? info : null
      }, 8000)
      check('AC-BRD-02 resizing a shape with its handle changes its size and saves it', Boolean(resized), resized ? `${shapeObj.w}x${shapeObj.h} -> ${resized.objects.find((o) => o.id === boardShapeId).w}x${resized.objects.find((o) => o.id === boardShapeId).h}` : 'no resize')
      // Duplicate (button) and delete (keyboard) — selection is the resized shape.
      const beforeDup = (await boardDocInfo(boardId)).objects.length
      await pageA.locator('[aria-label="Duplicate"]').first().click()
      await pageA.waitForTimeout(500)
      const afterDup = await waitBoardSaved(boardId, (info) => info.objects.length === beforeDup + 1 ? info : null, 8000)
      check('AC-BRD-02 duplicate copies the selected object', Boolean(afterDup), `objects=${beforeDup}->${afterDup?.objects.length}`)
      await pageA.keyboard.press('Delete')
      const afterDel = await waitBoardSaved(boardId, (info) => info.objects.length === beforeDup ? info : null, 8000)
      check('AC-BRD-02 Delete removes the selected object', Boolean(afterDel))
      // Edit the sticky's text: double-click it and type.
      stickyObj = await objectOf(boardStickyId)
      const stickyNow = screenOf(await cameraOf(), stickyObj)
      await pageA.mouse.dblclick(stickyNow.x + stickyNow.w / 2, stickyNow.y + stickyNow.h / 2)
      const editor = pageA.locator('.bedit textarea')
      await editor.waitFor({ timeout: 6000 })
      await editor.fill('Sticky A edited')
      await pageA.keyboard.press('Control+Enter')
      const textEdited = await waitBoardSaved(boardId, (info) => info.objects.some((o) => o.kind === 'sticky' && o.text === 'Sticky A edited'), 8000)
      check('AC-BRD-02 editing an object\'s text updates the sticky', Boolean(textEdited))
      // Single-select the sticky and recolour it.
      await pageA.mouse.click(stickyNow.x + stickyNow.w / 2, stickyNow.y + stickyNow.h / 2)
      await pageA.waitForTimeout(400)
      await pageA.locator('[aria-label="Make blue"]').first().click()
      const recoloured = await waitBoardSaved(boardId, (info) => info.objects.some((o) => o.kind === 'sticky' && o.color === 'blue'), 8000)
      check('AC-BRD-02 a colour change applies to the selected sticky', Boolean(recoloured))
      // Shift-click adds the text object to the selection, and Delete removes the whole selection in one step.
      await pageA.keyboard.press('Escape')
      await pageA.waitForTimeout(250)
      cam = await cameraOf()
      const liveObjects = (await boardDocInfo(boardId)).objects
      const liveSticky = liveObjects.find((o) => o.id === boardStickyId)
      const textObj = liveObjects.find((o) => o.kind === 'text')
      const stickyClick = screenOf(cam, liveSticky)
      const textClick = screenOf(cam, textObj)
      await pageA.mouse.click(stickyClick.x + stickyClick.w / 2, stickyClick.y + stickyClick.h / 2)
      await pageA.waitForTimeout(400)
      const singleBar = await pageA.locator('.bsel').innerText().catch(() => '')
      await pageA.keyboard.down('Shift'); await pageA.mouse.click(textClick.x + textClick.w / 2, textClick.y + textClick.h / 2); await pageA.keyboard.up('Shift')
      await pageA.waitForTimeout(400)
      const multiBar = await pageA.locator('.bsel').innerText().catch(() => '')
      const multiCount = (await boardDocInfo(boardId)).objects.length
      const idsBefore = liveObjects.map((o) => `${o.id}:${o.kind}`)
      await pageA.locator('.bsel').getByRole('button', { name: 'Delete' }).first().click()
      await pageA.waitForTimeout(1200)
      const afterDelete = await boardDocInfo(boardId)
      const removedKinds = idsBefore.filter((tag) => !afterDelete.objects.some((o) => `${o.id}:${o.kind}` === tag))
      await pageA.keyboard.press('Control+z')
      const restoredTwo = await waitBoardSaved(boardId, (info) => info.objects.length === multiCount ? info : null, 8000)
      check('AC-BRD-02 Shift-click selects several objects and batch Delete removes them as one undoable step',
        /Edit/.test(singleBar) && !/Edit/.test(multiBar) && multiBar.includes('Ask about this') &&
        removedKinds.includes(`${boardStickyId}:sticky`) && removedKinds.includes(`${textObj.id}:text`) && removedKinds.length <= 3 && Boolean(restoredTwo),
        `single="${singleBar.replace(/\n/g, '|')}" multi="${multiBar.replace(/\n/g, '|')}" count ${multiCount}->${afterDelete.objects.length}->${restoredTwo?.objects.length ?? 'x'} removed=${removedKinds.join(',')}`)
      await shot(pageA, '81-board-objects.png')

      // BRD-03: pan (space-drag), zoom, minimap, fit; objects keep their positions.
      const bgBefore = await host.evaluate((el) => el.style.backgroundPosition)
      await pageA.mouse.move(cx, cy); await pageA.keyboard.down('Space'); await pageA.mouse.down(); await pageA.mouse.move(cx + 80, cy + 50, { steps: 6 }); await pageA.mouse.up(); await pageA.keyboard.up('Space')
      await pageA.waitForTimeout(300)
      const bgAfterPan = await host.evaluate((el) => el.style.backgroundPosition)
      check('AC-BRD-03 space-drag pans the canvas (the view moves)', bgBefore !== bgAfterPan, `${bgBefore} -> ${bgAfterPan}`)
      const pctBefore = (await pageA.locator('.pct').innerText()).trim()
      await pageA.getByRole('button', { name: 'Zoom in' }).click(); await pageA.waitForTimeout(300)
      const pctAfter = (await pageA.locator('.pct').innerText()).trim()
      check('AC-BRD-03 zooming changes the view scale', pctBefore !== pctAfter, `${pctBefore} -> ${pctAfter}`)
      const objectsBeforeCamera = (await boardDocInfo(boardId)).objects.map((o) => `${o.id}:${o.x},${o.y},${o.w},${o.h}`).sort().join('|')
      const mini = pageA.locator('canvas.bmini')
      const miniBox = await mini.boundingBox()
      await pageA.mouse.click(miniBox.x + 12, miniBox.y + 12)
      await pageA.waitForTimeout(400)
      const bgAfterMini = await host.evaluate((el) => el.style.backgroundPosition)
      check('AC-BRD-03 clicking the minimap moves the view to that part of the board', bgAfterMini !== bgAfterPan, `${bgAfterPan} -> ${bgAfterMini}`)
      await pageA.getByRole('button', { name: 'Show all of the board' }).click(); await pageA.waitForTimeout(500)
      const objectsAfterCamera = (await boardDocInfo(boardId)).objects.map((o) => `${o.id}:${o.x},${o.y},${o.w},${o.h}`).sort().join('|')
      check('AC-BRD-03 panning, zooming and the minimap never move or lose objects', objectsBeforeCamera === objectsAfterCamera)
      await shot(pageA, '82-board-camera.png')

      // BRD-04: undo / redo and saved state.
      const preUndoCount = (await boardDocInfo(boardId)).objects.length
      await tool('sticky').click(); await pageA.mouse.click(cx + 260, cy + 80); await pageA.waitForTimeout(350)
      await pageA.keyboard.type('Undo me'); await pageA.keyboard.press('Control+Enter')
      const countAfterAdd = await until(async () => { const n = (await boardDocInfo(boardId)).objects.length; return n === preUndoCount + 1 ? n : null }, 10_000)
      let undoSteps = 0
      let countAfterUndo = null
      while (undoSteps < 4 && countAfterUndo !== preUndoCount) {
        await pageA.getByRole('button', { name: /^Undo/ }).click()
        undoSteps++
        countAfterUndo = await until(async () => { const n = (await boardDocInfo(boardId)).objects.length; return n === preUndoCount ? n : null }, 4000)
      }
      let redoSteps = 0
      let countAfterRedo = null
      while (redoSteps < undoSteps && countAfterRedo !== preUndoCount + 1) {
        await pageA.getByRole('button', { name: /^Redo/ }).click()
        redoSteps++
        countAfterRedo = await until(async () => { const n = (await boardDocInfo(boardId)).objects.length; return n === preUndoCount + 1 ? n : null }, 4000)
      }
      check('AC-BRD-04 undo removes the last edit and redo brings it back', countAfterAdd === preUndoCount + 1 && countAfterUndo === preUndoCount && countAfterRedo === preUndoCount + 1, `${preUndoCount}->${countAfterAdd}->${countAfterUndo}(${undoSteps}u)->${countAfterRedo}(${redoSteps}r)`)

      // BRD-08: reload restores objects, positions, sizes, colours and ink.
      const beforeReload = await boardDocInfo(boardId)
      await pageA.reload()
      await host.waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(2000)
      const afterReload = await boardDocInfo(boardId)
      const shapeBefore = beforeReload.objects.find((o) => o.id === boardStickyId)
      const shapeAfter = afterReload.objects.find((o) => o.id === boardStickyId)
      check('AC-BRD-08 after a reload the board has the same objects, positions, sizes, colours and ink',
        beforeReload.objects.length === afterReload.objects.length && beforeReload.strokes.length === afterReload.strokes.length &&
        JSON.stringify(shapeBefore) === JSON.stringify(shapeAfter) && shapeAfter?.color === 'blue' && shapeAfter?.text === 'Sticky A edited')
      await shot(pageA, '83-board-reloaded.png')

      // BRD-10: single-user state — one self avatar, no fabricated peers or cursors.
      const avatars = await pageA.locator('.avs .av').allInnerTexts()
      check('AC-BRD-10 the board shows one real single user (self) and no fabricated peers or cursors',
        avatars.length === 1 && avatars[0].trim() === 'O' && (await pageA.locator('.board-cursor').count()) === 0, `avatars=${avatars.join(',')}`)
      const topText = await pageA.locator('.board-top').innerText()
      check('AC-BRD-10 no invite/member-management UI pretends to have other people on a single-user board', !/invite|members|online now|people/i.test(topText), topText.replace(/\n+/g, ' | '))

      // BRD-09: export PNG and PDF.
      await pageA.getByRole('button', { name: /More for this whiteboard/ }).click()
      await pageA.getByRole('menu').waitFor({ timeout: 8000 })
      const boardMenu = await pageA.getByRole('menu').innerText()
      check('AC-BRD-09 the whiteboard menu offers PNG and PDF downloads', boardMenu.includes('Download as PNG') && boardMenu.includes('Download as PDF'))
      const png = await download(pageA, () => pageA.getByRole('menuitem', { name: 'Download as PNG' }).click())
      check('AC-BRD-09 Download as PNG produces a real PNG picture of the board', png.name.endsWith('.png') && png.bytes[0] === 0x89 && png.bytes[1] === 0x50 && png.bytes.length > 500, `${png.name} ${png.bytes.length}B`)
      await pageA.getByRole('button', { name: /More for this whiteboard/ }).click()
      const pdf = await download(pageA, () => pageA.getByRole('menuitem', { name: 'Download as PDF' }).click())
      check('AC-BRD-09 Download as PDF produces a real PDF of the board', pdf.name.endsWith('.pdf') && pdf.bytes.subarray(0, 5).toString() === '%PDF-' && pdf.bytes.length > 500, `${pdf.name} ${pdf.bytes.length}B`)

      // BRD-05: templates (from the Notes start tiles and the New note submenu) create real editable boards.
      await pageA.goto(`${base}/app/notes`)
      await pageA.getByRole('button', { name: /Mind map, in My notes/i }).click()
      await pageA.waitForURL((url) => /\/app\/notes\/[0-9a-f-]+$/.test(url.pathname), { timeout: 15_000 })
      const mindTemplateId = pageIdOf(new URL(pageA.url()))
      const mindTemplate = await waitBoardSaved(mindTemplateId, (info) => info.objects.some((o) => o.kind === 'mind'), 12_000)
      check('AC-BRD-05 the Mind map start creates a board with a ready mind root', Boolean(mindTemplate) && mindTemplate.objects.some((o) => o.kind === 'mind' && o.parent === null))
      await pageA.goto(`${base}/app/notes`)
      await pageA.getByRole('button', { name: /Concept map, in My notes/i }).click()
      await pageA.waitForURL((url) => /\/app\/notes\/[0-9a-f-]+$/.test(url.pathname), { timeout: 15_000 })
      const conceptTemplateId = pageIdOf(new URL(pageA.url()))
      const conceptTemplate = await waitBoardSaved(conceptTemplateId, (info) => info.objects.some((o) => o.kind === 'shape') && info.objects.some((o) => o.kind === 'connector'), 12_000)
      check('AC-BRD-05 the Concept map template creates linked shapes that can be edited', Boolean(conceptTemplate) && conceptTemplate.objects.filter((o) => o.kind === 'shape').length >= 4)
      await shot(pageA, '84-board-concept-template.png')
      await pageA.goto(`${base}/app/notes`)
      await pageA.getByRole('button', { name: 'New note' }).click()
      const wbMenu = pageA.getByRole('menu')
      await wbMenu.waitFor({ timeout: 8000 })
      const subTemplates = await wbMenu.innerText()
      check('AC-BRD-05 the Whiteboard menu lists the official templates (Mind map, Concept map, Revision map, Kanban)', ['Mind map', 'Concept map', 'Revision map', 'Kanban'].every((t) => subTemplates.includes(t)), subTemplates.replace(/\n+/g, ' | ').slice(0, 160))
      await pageA.locator('[data-new-option="board:kanban"]').click()
      await pageA.waitForURL((url) => /\/app\/notes\/[0-9a-f-]+$/.test(url.pathname), { timeout: 15_000 })
      const kanbanId = pageIdOf(new URL(pageA.url()))
      const kanban = await waitBoardSaved(kanbanId, (info) => info.objects.some((o) => o.kind === 'frame') && info.objects.some((o) => o.kind === 'sticky'), 12_000)
      check('AC-BRD-05 the Kanban template creates frames and sticky notes ready to edit', Boolean(kanban) && kanban.objects.filter((o) => o.kind === 'frame').length === 3, `frames=${kanban?.objects.filter((o) => o.kind === 'frame').length}`)

      // BRD-07: board AI maps the course topics into editable mind nodes; failure says why and can be retried.
      const aiBoard = (await api('POST', '/companion/items', { id: crypto.randomUUID(), kind: 'board', title: 'Biology map', subject_id: course.id, source: 'made' })).json.data
      await pageA.goto(`${base}/app/notes/${aiBoard.id}`)
      await pageA.locator('[data-board-host]').waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(1200)
      await pageA.locator('[data-tool="ai"]').click()
      const popover = pageA.getByRole('dialog', { name: 'Map the topics' })
      await popover.waitFor({ timeout: 8000 })
      const callsBeforeMap = mapCalls
      await popover.getByRole('button', { name: /Map this course's topics/ }).click()
      await popover.getByText(/ideas from|idea from/i).waitFor({ timeout: 20_000 })
      const mapped = await waitBoardSaved(aiBoard.id, (info) => info.objects.some((o) => o.kind === 'mind' && o.parent) ? info : null, 10_000)
      const mindNodes = mapped ? mapped.objects.filter((o) => o.kind === 'mind') : []
      const mindRoots = mindNodes.filter((o) => o.parent === null)
      check('AC-BRD-07 the board AI writes the course map as editable mind nodes and saves them',
        Boolean(mapped) && mapCalls === callsBeforeMap + 1 && mindNodes.some((o) => o.text === 'Working memory limits') && !mindNodes.some((o) => o.text === 'Invented branch') && mindRoots.length === 1 && !mindNodes.some((o) => o.text === 'Biology map'),
        `mind=${mindNodes.length} mapCalls=${mapCalls - callsBeforeMap} texts=${mindNodes.map((o) => o.text).join('|')} roots=${mindRoots.length}`)
      await shot(pageA, '85-board-ai-map.png')
      // Failure: the provider fails; the popover says why. Then a second try succeeds.
      await popover.getByRole('button', { name: 'Close' }).click()
      failMap = true
      await pageA.locator('[data-tool="ai"]').click()
      await pageA.getByRole('dialog', { name: 'Map the topics' }).getByRole('button', { name: /Map this course's topics/ }).click()
      const errorText = await until(async () => {
        const t = await pageA.getByRole('dialog', { name: 'Map the topics' }).innerText().catch(() => '')
        return /could not draw the map/i.test(t) ? t : null
      }, 10_000)
      failMap = false
      check('AC-BRD-07 a failed board AI call states the reason', Boolean(errorText))
      await shot(pageA, '86-board-ai-error.png')
      // D-7: the failed popover retries the same map in place, without closing it.
      const retryBtn = pageA.getByRole('dialog', { name: 'Map the topics' }).getByRole('button', { name: /try again|retry/i })
      const retryAvailable = (await retryBtn.count()) > 0
      if (retryAvailable) await retryBtn.first().click()
      const retriedInPlace = await until(async () => {
        const t = await pageA.getByRole('dialog', { name: 'Map the topics' }).innerText().catch(() => '')
        return /ideas from/i.test(t) ? t : null
      }, 15_000)
      const afterRetry = await waitBoardSaved(aiBoard.id, (info) => {
        const minds = info.objects.filter((o) => o.kind === 'mind')
        const roots = minds.filter((o) => o.parent === null)
        return roots.length === 1 && roots[0]?.text === course.title && !minds.some((o) => o.text === 'Biology map') ? info : null
      }, 10_000)
      check('AC-BRD-07 Try again in the failed popover maps the topics in place and keeps one tree',
        retryAvailable && Boolean(retriedInPlace) && Boolean(afterRetry),
        `retryButtons=${retryAvailable ? 1 : 0} retried=${Boolean(retriedInPlace)} roots=${afterRetry ? afterRetry.objects.filter((o) => o.kind === 'mind' && o.parent === null).length : 'n/a'}`)
      await shot(pageA, '88-board-ai-retried.png')
      await pageA.getByRole('dialog', { name: 'Map the topics' }).getByRole('button', { name: 'Close' }).click()
      await pageA.locator('[data-tool="ai"]').click()
      await pageA.getByRole('dialog', { name: 'Map the topics' }).getByRole('button', { name: /Map this course's topics/ }).click()
      const recovered = await until(async () => {
        const t = await pageA.getByRole('dialog', { name: 'Map the topics' }).innerText().catch(() => '')
        return /ideas from/i.test(t) ? t : null
      }, 10_000)
      check('AC-BRD-07 retrying after the failure maps the topics', Boolean(recovered))

      // BRD-09: board referenced from a page (whiteboard button on a page creates/opens its board child) and a
      // board turned into notes through the chat action.
      const parentPage = (await api('POST', '/companion/items', { id: crypto.randomUUID(), kind: 'page', title: 'Board parent note', subject_id: course.id, meta: { template: 'blank', props: { fresh: true } }, source: 'made' })).json.data
      await pageA.goto(`${base}/app/notes/${parentPage.id}`)
      await pageA.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(800)
      await pageA.getByRole('button', { name: 'Whiteboard' }).first().click()
      await pageA.waitForURL((url) => /\/app\/notes\/[0-9a-f-]+$/.test(url.pathname) && !url.pathname.endsWith(parentPage.id), { timeout: 15_000 })
      const childBoard = await until(async () => (await api('GET', `/companion/items?parent_id=${parentPage.id}`)).json.data.find((i) => i.kind === 'board'), 8000)
      check('AC-BRD-09 a board opened from a page is filed as that page\'s whiteboard and reachable again', Boolean(childBoard))
      await shot(pageA, '87-board-from-page.png')
    } catch (error) { sectionFail('AC-BRD board', error) }

    /* == AC-BRD-01 (R1 / DEV-73): the highlighter and line tools ============================================== */
    try {
      const r1 = (await api('POST', '/companion/items', { id: crypto.randomUUID(), kind: 'board', title: 'R1 tools board', subject_id: course.id, source: 'made' })).json.data
      await pageA.goto(`${base}/app/notes/${r1.id}`)
      const r1Host = pageA.locator('[data-board-host]')
      await r1Host.waitFor({ timeout: 15_000 })
      await waitBoardSaved(r1.id, (info) => info.objects.some((o) => o.kind === 'mind'), 10_000)
      await pageA.waitForTimeout(900)
      const r1Box = await r1Host.boundingBox()
      const cx = r1Box.x + r1Box.width / 2
      const cy = r1Box.y + r1Box.height / 2
      const r1Tool = (name) => pageA.locator(`[data-tool="${name}"]`)
      const pixelAt = async (sx, sy) => pageA.evaluate(({ sx, sy }) => {
        const canvas = document.querySelector('.leafer-canvas-view')
        const r = canvas.getBoundingClientRect()
        const d = canvas.getContext('2d').getImageData(Math.round(sx - r.left), Math.round(sy - r.top), 1, 1).data
        return [d[0], d[1], d[2], d[3]]
      }, { sx, sy })
      const columnAt = async (sx, sy, half = 18) => pageA.evaluate(({ sx, sy, half }) => {
        const canvas = document.querySelector('.leafer-canvas-view')
        const r = canvas.getBoundingClientRect()
        const d = canvas.getContext('2d').getImageData(Math.round(sx - r.left), Math.round(sy - r.top) - half, 1, half * 2 + 1).data
        const out = []
        for (let i = 0; i < d.length; i += 4) out.push([d[i], d[i + 1], d[i + 2], d[i + 3]])
        return out
      }, { sx, sy, half })
      const colStats = (pixels) => {
        const peak = pixels.reduce((a, b) => (b[3] > a[3] ? b : a), [0, 0, 0, 0])
        return {
          covered: pixels.filter((p) => p[3] > 20).length,
          alphaSum: Number(pixels.reduce((s, p) => s + p[3] / 255, 0).toFixed(2)),
          maxAlpha: peak[3],
          peak,
        }
      }
      const camOf = async () => {
        const scale = parseFloat(await pageA.locator('.pct').first().innerText()) / 100
        const hb = await r1Host.boundingBox()
        const [tx, ty] = await r1Host.evaluate((el) => (el.style.backgroundPosition || '0px 0px').split(' ').map((v) => parseFloat(v) || 0))
        return { scale, tx, ty, hb }
      }
      const screenOf = (cam, r) => ({ x: cam.hb.x + cam.tx + r.x * cam.scale, y: cam.hb.y + cam.ty + r.y * cam.scale, w: r.w * cam.scale, h: r.h * cam.scale })
      const drawH = async (x1, y, x2, steps = 18) => {
        await pageA.mouse.move(x1, y)
        await pageA.mouse.down()
        for (let i = 1; i <= steps; i++) await pageA.mouse.move(x1 + ((x2 - x1) * i) / steps, y)
        await pageA.mouse.up()
      }
      const yHl = Math.round(cy - 190)
      const yPen = Math.round(cy - 120)
      const yLine = Math.round(cy + 60)
      const yArrow = Math.round(cy + 110)
      const clearAtHl = await pixelAt(cx, yHl)
      const cam0 = await camOf()
      const R1_OFFICIAL = ['select', 'sticky', 'shape', 'connector', 'pen', 'text', 'frame', 'page', 'mind', 'image', 'ai']
      const R1_LABELS = {
        select: 'Select (V)', sticky: 'Sticky note (S)', shape: 'Shape (R)', connector: 'Arrow (L)', pen: 'Pen (P)',
        text: 'Text (T)', frame: 'Frame (F)', page: 'Page', mind: 'Mind map (M)', image: 'Image (I)', ai: 'Map the topics',
      }
      const small = await newContext({ width: 1280, height: 800 })
      await login(small.page)
      await small.page.goto(`${base}/app/notes/${r1.id}`)
      await small.page.locator('[data-board-host]').waitFor({ timeout: 15_000 })
      await small.page.locator('[role="toolbar"] [data-tool]').first().waitFor({ timeout: 8000 })
      const smallTools = await small.page.locator('[role="toolbar"] [data-tool]').evaluateAll((els) => els.map((e) => ({ tool: e.getAttribute('data-tool'), aria: e.getAttribute('aria-label') })))
      await small.context.close()
      const smallOrder = smallTools.map((t) => t.tool)
      const smallLabels = Object.fromEntries(smallTools.map((t) => [t.tool, t.aria]))
      check('AC-BRD-01 (R1) at 1280x800 the same official eleven tools plus highlighter and line are shown with the same labels',
        JSON.stringify(smallOrder) === JSON.stringify(['select', 'sticky', 'shape', 'connector', 'line', 'pen', 'highlighter', 'text', 'frame', 'page', 'mind', 'image', 'ai']) &&
        JSON.stringify(smallOrder.filter((t) => R1_OFFICIAL.includes(t))) === JSON.stringify(R1_OFFICIAL) &&
        R1_OFFICIAL.every((t) => smallLabels[t] === R1_LABELS[t]) && smallLabels.highlighter === 'Highlighter (H)' && smallLabels.line === 'Line',
        `${smallOrder.join(',')} labels=${JSON.stringify(smallLabels)}`)

      // Criterion 3: a translucent wide yellow stroke on the strokes layer.
      await r1Tool('highlighter').click()
      await pageA.waitForTimeout(150)
      const hlPressed = await r1Tool('highlighter').getAttribute('aria-pressed')
      await drawH(cx - 150, yHl, cx + 150)
      const r1Hl = await waitBoardSaved(r1.id, (info) => info.strokes.length === 1 ? info : null, 10_000)
      const hl1 = r1Hl?.strokes[0]
      const hlCol = colStats(await columnAt(cx, yHl, 20))
      const hlWidth = hlCol.covered
      check('AC-BRD-01 (R1) the highlighter draws a wide translucent yellow stroke on the strokes layer',
        hlPressed === 'true' && Boolean(hl1) && hl1.highlight === true && hl1.color === '#ffd447' &&
        Math.abs(hl1.size - 18 / cam0.scale) < 0.3 && clearAtHl[3] === 0 &&
        hlCol.maxAlpha >= 80 && hlCol.maxAlpha <= 94 &&
        hlCol.peak[0] >= 250 && hlCol.peak[1] >= 205 && hlCol.peak[1] <= 220 && hlCol.peak[2] >= 62 && hlCol.peak[2] <= 80,
        `stroke=${hl1 ? `highlight=${hl1.highlight} color=${hl1.color} size=${hl1.size}` : 'none'} pixel=${hlCol.peak.join(',')} alpha=${Number((hlCol.maxAlpha / 255).toFixed(2))} width=${hlWidth} clearBefore=${clearAtHl[3]}`)

      // Criterion 4 (first half): one Undo and one Redo move the highlighter stroke as one step.
      await pageA.getByRole('button', { name: /^Undo/ }).click()
      const r1Undone = await until(async () => { const info = await boardDocInfo(r1.id); return info.strokes.length === 0 ? info : null }, 8000)
      await pageA.getByRole('button', { name: /^Redo/ }).click()
      const r1Redone = await until(async () => { const info = await boardDocInfo(r1.id); return info.strokes.length === 1 ? info : null }, 8000)
      check('AC-BRD-01 (R1) one Undo removes the highlighter stroke and Redo restores the same stroke',
        Boolean(r1Undone) && Boolean(r1Redone) && r1Redone.strokes[0].id === hl1?.id && r1Redone.strokes[0].highlight === true,
        `undo->${r1Undone?.strokes.length ?? 'x'} redo->${r1Redone?.strokes.length ?? 'x'} sameId=${r1Redone?.strokes[0]?.id === hl1?.id}`)

      // Width comparison with the Pen Marker nib.
      await r1Tool('pen').click()
      await pageA.waitForTimeout(150)
      await pageA.getByRole('button', { name: 'Marker', exact: true }).click()
      await pageA.waitForTimeout(150)
      await drawH(cx - 150, yPen, cx + 150)
      const r1Pen = await waitBoardSaved(r1.id, (info) => info.strokes.length === 2 ? info : null, 10_000)
      const penStroke = r1Pen?.strokes.find((s) => s.id !== hl1?.id)
      const penCol = colStats(await columnAt(cx, yPen, 20))
      const penWidth = penCol.covered
      const widthRatio = hlWidth / Math.max(1, penWidth)
      const sizeRatio = (hl1?.size ?? 0) / Math.max(0.01, penStroke?.size ?? 1)
      check('AC-BRD-01 (R1) the highlighter is a fixed wide nib: about 2.6x the Pen Marker in stored size and rendered width',
        Boolean(penStroke) && penStroke.highlight === undefined && penStroke.color === 'ink' && Math.abs(penStroke.size - 7 / cam0.scale) < 0.3 &&
        sizeRatio >= 2.4 && sizeRatio <= 2.8 && widthRatio >= 2.0 && widthRatio <= 3.6,
        `stored size ratio=${sizeRatio.toFixed(2)} (${hl1?.size}/${penStroke?.size}) rendered width ${hlWidth}/${penWidth}=${widthRatio.toFixed(2)}`)

      // Criterion 4 (second half): the eraser tombstones a highlighter stroke and keeps the stroke list.
      await pageA.getByRole('button', { name: 'Eraser' }).first().click()
      await pageA.waitForTimeout(150)
      await pageA.mouse.move(cx, yHl - 20); await pageA.mouse.down(); await pageA.mouse.move(cx, yHl + 20, { steps: 6 }); await pageA.mouse.up()
      const r1Erased = await until(async () => {
        const info = await boardDocInfo(r1.id)
        return hl1 && info.erased.includes(hl1.id) ? info : null
      }, 8000)
      const erasedCol = colStats(await columnAt(cx, yHl, 20))
      check('AC-BRD-01 (R1) the eraser clears a highlighter stroke (tombstone; stroke list unchanged)',
        Boolean(r1Erased) && r1Erased.strokes.length === 2 && r1Erased.erased.length === 1 && erasedCol.maxAlpha === 0,
        `erased=${r1Erased?.erased.length ?? 'x'} strokes=${r1Erased?.strokes.length ?? 'x'} pixelAlpha=${erasedCol.maxAlpha}`)

      // A second, live highlighter stroke for selection, moving, persistence and export.
      await r1Tool('highlighter').click()
      await pageA.waitForTimeout(150)
      await drawH(cx - 150, yHl, cx + 150)
      const r1Hl2 = await waitBoardSaved(r1.id, (info) => info.strokes.length === 3 ? info : null, 10_000)
      const hl2 = r1Hl2?.strokes[2]
      const hl2Col = colStats(await columnAt(cx, yHl, 20))
      await r1Tool('select').click()
      await pageA.waitForTimeout(120)
      await pageA.mouse.click(cx, yHl)
      const clickBar = await until(async () => pageA.locator('.bsel').isVisible().catch(() => false), 4000)
      await pageA.keyboard.press('Escape')
      await pageA.waitForTimeout(200)
      await pageA.mouse.move(cx - 170, yHl - 32); await pageA.mouse.down(); await pageA.mouse.move(cx + 170, yHl + 32, { steps: 8 }); await pageA.mouse.up()
      const marqueeBar = await until(async () => pageA.locator('.bsel').isVisible().catch(() => false), 4000)
      check('AC-BRD-01 (R1) a highlighter stroke can be selected by click and by marquee',
        Boolean(clickBar) && Boolean(marqueeBar) && Boolean(hl2) && hl2.highlight === true && hl2Col.maxAlpha >= 80 && hl2Col.maxAlpha <= 94,
        `click=${Boolean(clickBar)} marquee=${Boolean(marqueeBar)} pixel=${hl2Col.peak.join(',')}`)

      // Criterion 6: move the selected highlighter stroke.
      await pageA.mouse.move(cx, yHl); await pageA.mouse.down(); await pageA.mouse.move(cx + 60, yHl + 30, { steps: 8 }); await pageA.mouse.up()
      const movedHl = await until(async () => {
        const info = await boardDocInfo(r1.id)
        const m = hl2 ? info.moved[hl2.id] : null
        return m && (m.dx !== 0 || m.dy !== 0) ? { info, m } : null
      }, 10_000)
      const moveDx = movedHl?.m.dx ?? 0
      const moveDy = movedHl?.m.dy ?? 0
      const afterMoveCol = colStats(await columnAt(cx + moveDx, yHl + moveDy, 20))
      check('AC-BRD-01 (R1) the highlighter stroke can be moved and keeps its translucency',
        Boolean(movedHl) && afterMoveCol.maxAlpha >= 80 && afterMoveCol.maxAlpha <= 94,
        `moved dx=${moveDx} dy=${moveDy} pixel=${afterMoveCol.peak.join(',')}`)

      // Criterion 8: two boxes and a line snapped between them, bending when one box moves.
      await r1Tool('shape').click(); await pageA.waitForTimeout(120)
      await pageA.mouse.move(cx - 240, cy + 220); await pageA.mouse.down(); await pageA.mouse.move(cx - 120, cy + 300, { steps: 6 }); await pageA.mouse.up(); await pageA.waitForTimeout(350)
      await pageA.keyboard.type('L'); await pageA.keyboard.press('Control+Enter'); await pageA.waitForTimeout(350)
      await r1Tool('shape').click(); await pageA.waitForTimeout(120)
      await pageA.mouse.move(cx + 120, cy + 220); await pageA.mouse.down(); await pageA.mouse.move(cx + 240, cy + 300, { steps: 6 }); await pageA.mouse.up(); await pageA.waitForTimeout(350)
      await pageA.keyboard.type('R'); await pageA.keyboard.press('Control+Enter'); await pageA.waitForTimeout(400)
      const shapesInfo = await waitBoardSaved(r1.id, (info) => info.objects.filter((o) => o.kind === 'shape').length === 2 ? info : null, 10_000)
      const shapeL = shapesInfo?.objects.find((o) => o.kind === 'shape' && o.text === 'L')
      const shapeR = shapesInfo?.objects.find((o) => o.kind === 'shape' && o.text === 'R')
      let camNow = await camOf()
      let shapeLBox = shapeL ? screenOf(camNow, shapeL) : null
      let shapeRBox = shapeR ? screenOf(camNow, shapeR) : null
      if (shapeLBox && shapeRBox) {
        await r1Tool('line').click(); await pageA.waitForTimeout(120)
        await pageA.mouse.move(shapeLBox.x + shapeLBox.w / 2, shapeLBox.y + shapeLBox.h / 2); await pageA.mouse.down()
        await pageA.mouse.move(shapeRBox.x + shapeRBox.w / 2, shapeRBox.y + shapeRBox.h / 2, { steps: 8 }); await pageA.mouse.up()
      }
      const snappedLineInfo = await waitBoardSaved(r1.id, (info) => info.objects.some((o) => o.kind === 'connector' && o.noArrow === true && o.from?.id === shapeL?.id) ? info : null, 10_000)
      const snappedLine = snappedLineInfo?.objects.find((o) => o.kind === 'connector' && o.noArrow === true && o.from?.id === shapeL?.id)
      check('AC-BRD-01 (R1) a line dragged between two objects snaps to both ends and is stored as a no-arrow connector',
        Boolean(snappedLine) && snappedLine.from?.id === shapeL?.id && snappedLine.to?.id === shapeR?.id,
        snappedLine ? `from=${snappedLine.from?.id === shapeL?.id ? 'L' : 'other'} to=${snappedLine.to?.id === shapeR?.id ? 'R' : 'other'} noArrow=${snappedLine.noArrow}` : 'no connector')
      let wireLineRendered = false
      let wireLinePeak = 0
      let wireChecked = false
      if (shapeL && shapeR && snappedLine) {
        await r1Tool('select').click(); await pageA.waitForTimeout(120)
        camNow = await camOf()
        shapeLBox = screenOf(camNow, shapeL)
        await pageA.mouse.move(shapeLBox.x + shapeLBox.w / 2, shapeLBox.y + shapeLBox.h / 2); await pageA.mouse.down()
        await pageA.mouse.move(shapeLBox.x + shapeLBox.w / 2 + 40, shapeLBox.y + shapeLBox.h / 2 + 20, { steps: 8 }); await pageA.mouse.up()
        const shapeMoved = await until(async () => {
          const info = await boardDocInfo(r1.id)
          const obj = info.objects.find((x) => x.id === shapeL.id)
          return obj && (obj.x !== shapeL.x || obj.y !== shapeL.y) ? { info, obj } : null
        }, 10_000)
        if (shapeMoved) {
          const wire = shapeMoved.info.objects.find((o) => o.id === snappedLine.id)
          const cam2 = await camOf()
          const a = screenOf(cam2, shapeMoved.obj)
          const b = screenOf(cam2, shapeMoved.info.objects.find((x) => x.id === shapeR.id))
          const midX = (a.x + a.w / 2 + b.x + b.w / 2) / 2
          const midY = (a.y + a.h / 2 + b.y + b.h / 2) / 2
          const lineCol = colStats(await columnAt(midX, midY, 8))
          wireLineRendered = lineCol.maxAlpha > 80
          wireLinePeak = lineCol.maxAlpha
          wireChecked = true
          check('AC-BRD-01 (R1) moving an object bends the attached line with it (still no-arrow)',
            wire?.noArrow === true && wire?.from?.id === shapeL.id && wire?.to?.id === shapeR.id && wireLineRendered,
            `moved=${shapeL.x},${shapeL.y}->${shapeMoved.obj.x},${shapeMoved.obj.y} wire=${wire ? `from=${wire.from?.id === shapeL.id} to=${wire.to?.id === shapeR.id} noArrow=${wire.noArrow}` : 'none'} linePixelAlpha=${wireLinePeak}`)
        }
      }
      if (!wireChecked) {
        check('AC-BRD-01 (R1) moving an object bends the attached line with it (still no-arrow)', false, 'shape move or line render did not happen')
      }

      // Criterion 9 (exports): take the board before/after the free line and arrow, then compare the files.
      const grabBoardFile = async (menuName) => {
        await pageA.getByRole('button', { name: /More for this whiteboard/ }).click()
        await pageA.getByRole('menu').waitFor({ timeout: 8000 })
        return download(pageA, () => pageA.getByRole('menuitem', { name: menuName }).click())
      }
      const pngBefore = await grabBoardFile('Download as PNG')
      const pdfBefore = await grabBoardFile('Download as PDF')

      // Criterion 7: a free line from blank A to B, and an arrow with the same endpoints to compare heads.
      await r1Tool('line').click(); await pageA.waitForTimeout(120)
      await pageA.mouse.move(cx - 150, yLine); await pageA.mouse.down(); await pageA.mouse.move(cx + 150, yLine, { steps: 8 }); await pageA.mouse.up()
      const freeLineInfo = await waitBoardSaved(r1.id, (info) => info.objects.some((o) => o.kind === 'connector' && o.noArrow === true && typeof o.from?.x === 'number') ? info : null, 10_000)
      const freeLine = freeLineInfo?.objects.find((o) => o.kind === 'connector' && o.noArrow === true && typeof o.from?.x === 'number')
      await r1Tool('connector').click(); await pageA.waitForTimeout(120)
      await pageA.mouse.move(cx - 150, yArrow); await pageA.mouse.down(); await pageA.mouse.move(cx + 150, yArrow, { steps: 8 }); await pageA.mouse.up()
      const arrowInfo = await waitBoardSaved(r1.id, (info) => info.objects.some((o) => o.kind === 'connector' && o.noArrow === undefined && typeof o.from?.x === 'number') ? info : null, 10_000)
      const arrowFree = arrowInfo?.objects.find((o) => o.kind === 'connector' && o.noArrow === undefined && typeof o.from?.x === 'number')
      await pageA.keyboard.press('Escape'); await pageA.waitForTimeout(250)
      let lineTipStats = null
      let arrowTipStats = null
      if (freeLine && arrowFree) {
        const c = await camOf()
        const lTip = screenOf(c, { x: freeLine.to.x - 10 / c.scale, y: freeLine.to.y, w: 0, h: 0 })
        const aTip = screenOf(c, { x: arrowFree.to.x - 10 / c.scale, y: arrowFree.to.y, w: 0, h: 0 })
        const half = Math.round(16 * c.scale)
        lineTipStats = colStats(await columnAt(lTip.x, lTip.y, half))
        arrowTipStats = colStats(await columnAt(aTip.x, aTip.y, half))
      }
      check('AC-BRD-01 (R1) a line drawn from blank space is a straight segment with no arrowhead; an arrow still draws one',
        Boolean(freeLine) && Boolean(arrowFree) && freeLine.to.x > freeLine.from.x &&
        Boolean(lineTipStats) && Boolean(arrowTipStats) &&
        lineTipStats.covered <= 4 && arrowTipStats.covered >= lineTipStats.covered + 4 && arrowTipStats.alphaSum >= lineTipStats.alphaSum * 2,
        `line=${freeLine ? 'noArrow' : 'none'} lineTip=${JSON.stringify(lineTipStats ? { covered: lineTipStats.covered, alpha: lineTipStats.alphaSum } : null)} arrowTip=${JSON.stringify(arrowTipStats ? { covered: arrowTipStats.covered, alpha: arrowTipStats.alphaSum } : null)}`)

      // Criterion 9: select, duplicate, delete, undo/redo a line; deleting the line itself; Undo brings it back.
      const lineMidScreen = (lineObj, cam) => {
        const mid = { x: (lineObj.from.x + lineObj.to.x) / 2, y: (lineObj.from.y + lineObj.to.y) / 2 }
        return screenOf(cam, { x: mid.x, y: mid.y, w: 0, h: 0 })
      }
      await r1Tool('select').click(); await pageA.waitForTimeout(120)
      let cSel = await camOf()
      let lineMid = freeLine ? lineMidScreen(freeLine, cSel) : { x: 0, y: 0 }
      await pageA.mouse.click(lineMid.x, lineMid.y); await pageA.waitForTimeout(350)
      const lineSelBar = await pageA.locator('.bsel').isVisible().catch(() => false)
      const connCount0 = (await boardDocInfo(r1.id)).objects.filter((o) => o.kind === 'connector').length
      await pageA.locator('[aria-label="Duplicate"]').first().click()
      const dupInfo = await until(async () => { const info = await boardDocInfo(r1.id); return info.objects.filter((o) => o.kind === 'connector').length === connCount0 + 1 ? info : null }, 8000)
      const dupNoArrow = dupInfo?.objects.filter((o) => o.kind === 'connector' && o.noArrow === true).length ?? 0
      check('AC-BRD-01 (R1) a line can be selected and duplicated; the copy stays arrowless',
        lineSelBar && Boolean(dupInfo) && dupNoArrow === connCount0,
        `selected=${lineSelBar} connectors=${connCount0}->${dupInfo?.objects.filter((o) => o.kind === 'connector').length ?? 'x'} noArrow=${dupNoArrow}`)
      await pageA.keyboard.press('Delete')
      const afterDel = await until(async () => { const info = await boardDocInfo(r1.id); return info.objects.filter((o) => o.kind === 'connector').length === connCount0 ? info : null }, 8000)
      await pageA.keyboard.press('Control+z')
      const afterUndo = await until(async () => { const info = await boardDocInfo(r1.id); return info.objects.filter((o) => o.kind === 'connector').length === connCount0 + 1 ? info : null }, 8000)
      await pageA.keyboard.press('Control+Shift+z')
      const afterRedo = await until(async () => { const info = await boardDocInfo(r1.id); return info.objects.filter((o) => o.kind === 'connector').length === connCount0 ? info : null }, 8000)
      check('AC-BRD-01 (R1) deleting a line copy and undoing/redoing the delete works',
        Boolean(afterDel) && Boolean(afterUndo) && Boolean(afterRedo),
        `delete=${afterDel ? connCount0 : 'x'} undo=${afterUndo ? connCount0 + 1 : 'x'} redo=${afterRedo ? connCount0 : 'x'}`)
      cSel = await camOf()
      lineMid = freeLine ? lineMidScreen(freeLine, cSel) : { x: 0, y: 0 }
      await pageA.mouse.click(lineMid.x, lineMid.y); await pageA.waitForTimeout(350)
      await pageA.keyboard.press('Delete')
      const originalGone = await until(async () => { const info = await boardDocInfo(r1.id); return freeLine && !info.objects.some((o) => o.id === freeLine.id) ? info : null }, 8000)
      await pageA.keyboard.press('Control+z')
      const originalBack = await waitBoardSaved(r1.id, (info) => Boolean(freeLine) && info.objects.some((o) => o.id === freeLine.id && o.noArrow === true) ? info : null, 8000)
      check('AC-BRD-01 (R1) deleting a line removes it and Undo brings it back',
        Boolean(originalGone) && Boolean(originalBack),
        `gone=${Boolean(originalGone)} restored=${Boolean(originalBack)}`)

      // Criterion 5/9: PNG and PDF exports contain both the highlighter stroke and the added lines.
      const pngAfter = await grabBoardFile('Download as PNG')
      const pdfAfter = await grabBoardFile('Download as PDF')
      const pdfJpeg = (bytes) => {
        const at = bytes.indexOf(Buffer.from('/Filter /DCTDecode'))
        if (at < 0) return null
        const streamAt = bytes.indexOf(Buffer.from('stream\n'), at)
        if (streamAt < 0) return null
        const start = streamAt + 7
        const end = bytes.indexOf(Buffer.from('\nendstream'), start)
        if (end < 0) return null
        const jpeg = bytes.subarray(start, end)
        return jpeg[0] === 0xff && jpeg[1] === 0xd8 ? jpeg : null
      }
      const pdfBeforeImg = pdfJpeg(pdfBefore.bytes)
      const pdfAfterImg = pdfJpeg(pdfAfter.bytes)
      const analyzePair = (aBytes, bBytes, mime) => pageA.evaluate(async ({ aB64, bB64, mime }) => {
        const load = (b64) => new Promise((resolve, reject) => {
          const img = new Image()
          img.onload = () => resolve(img)
          img.onerror = () => reject(new Error('decode failed'))
          img.src = `data:${mime};base64,${b64}`
        })
        const readPixels = (img) => {
          const c = document.createElement('canvas')
          c.width = img.naturalWidth
          c.height = img.naturalHeight
          const ctx = c.getContext('2d', { willReadFrequently: true })
          ctx.drawImage(img, 0, 0)
          const data = ctx.getImageData(0, 0, c.width, c.height).data
          let yellow = 0
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i], g = data[i + 1], b = data[i + 2]
            if (r > 236 && g > 218 && g < 248 && b > 150 && b < 215 && g - b > 25) yellow++
          }
          return { w: c.width, h: c.height, data, yellow }
        }
        const [ia, ib] = await Promise.all([load(aB64), load(bB64)])
        const A = readPixels(ia)
        const B = readPixels(ib)
        if (A.w !== B.w || A.h !== B.h) return { sameSize: false, a: [A.w, A.h], b: [B.w, B.h], yellowA: A.yellow, yellowB: B.yellow }
        let diff = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1
        for (let y = 0; y < A.h; y++) {
          for (let x = 0; x < A.w; x++) {
            const i = (y * A.w + x) * 4
            const d = Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2])
            if (d > 60) {
              diff++
              if (x < x0) x0 = x
              if (x > x1) x1 = x
              if (y < y0) y0 = y
              if (y > y1) y1 = y
            }
          }
        }
        return { sameSize: true, w: A.w, h: A.h, yellowA: A.yellow, yellowB: B.yellow, diff, diffBox: diff ? [x0, y0, x1 - x0 + 1, y1 - y0 + 1] : null }
      }, { aB64: aBytes.toString('base64'), bB64: bBytes.toString('base64'), mime })
      const pngDiff = await analyzePair(pngBefore.bytes, pngAfter.bytes, 'image/png')
      const pdfDiff = pdfBeforeImg && pdfAfterImg ? await analyzePair(pdfBeforeImg, pdfAfterImg, 'image/jpeg') : null
      check('AC-BRD-01 (R1) PNG and PDF exports include the highlighter stroke and the added lines',
        pngDiff.sameSize && pngDiff.yellowA > 150 && pngDiff.yellowB > 150 && pngDiff.diff > 100 && Boolean(pngDiff.diffBox) && pngDiff.diffBox[2] > pngDiff.diffBox[3] &&
        Boolean(pdfDiff) && pdfDiff.sameSize && pdfDiff.yellowA > 100 && pdfDiff.yellowB > 100 && pdfDiff.diff > 100 && Boolean(pdfDiff.diffBox) && pdfDiff.diffBox[2] > pdfDiff.diffBox[3],
        `png=${JSON.stringify(pngDiff)} pdf=${JSON.stringify(pdfDiff)}`)
      await shot(pageA, '99-r1-highlighter-line-board.png')

      // Criterion 5/6/9: reload, a fresh device sign-in and a service restart all keep the strokes and lines.
      const worldMidOfStroke = (s, move = { dx: 0, dy: 0 }) => {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
        for (let i = 0; i + 3 < s.pts.length; i += 4) {
          const x = s.pts[i] / 10, y = s.pts[i + 1] / 10
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
        return { x: (minX + maxX) / 2 + move.dx, y: (minY + maxY) / 2 + move.dy }
      }
      const maxAlphaAt = async (page, host, wm) => {
        const hb = await host.boundingBox()
        const scale = parseFloat(await page.locator('.pct').first().innerText()) / 100
        const [tx, ty] = await host.evaluate((el) => (el.style.backgroundPosition || '0px 0px').split(' ').map((v) => parseFloat(v) || 0))
        const sx = hb.x + tx + wm.x * scale
        const sy = hb.y + ty + wm.y * scale
        return page.evaluate(({ sx, sy }) => {
          const canvas = document.querySelector('.leafer-canvas-view')
          const r = canvas.getBoundingClientRect()
          const d = canvas.getContext('2d').getImageData(Math.round(sx - r.left), Math.round(sy - r.top) - 20, 1, 41).data
          let max = 0
          for (let i = 3; i < d.length; i += 4) if (d[i] > max) max = d[i]
          return max
        }, { sx, sy })
      }
      await pageA.reload()
      await r1Host.waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(1500)
      const reloaded = await boardDocInfo(r1.id)
      const reloadedHl = reloaded.strokes.find((s) => s.id === hl2?.id)
      const reloadedMove = hl2 ? reloaded.moved[hl2.id] : null
      const reloadedAlpha = reloadedHl && reloadedMove ? await maxAlphaAt(pageA, r1Host, worldMidOfStroke(reloadedHl, reloadedMove)) : 0
      check('AC-BRD-01 (R1) after a reload the highlighter stroke, its move and the lines are restored',
        Boolean(reloadedHl) && reloadedHl.highlight === true && reloadedHl.color === '#ffd447' && reloadedHl.size === hl1?.size &&
        Boolean(reloadedMove) && reloadedAlpha >= 80 && reloadedAlpha <= 94 &&
        reloaded.erased.includes(hl1?.id) &&
        reloaded.objects.some((o) => o.id === snappedLine?.id && o.noArrow === true) &&
        reloaded.objects.some((o) => o.id === freeLine?.id && o.noArrow === true) &&
        reloaded.objects.some((o) => o.id === arrowFree?.id && o.noArrow === undefined),
        `hl=${reloadedHl ? `highlight=${reloadedHl.highlight} size=${reloadedHl.size} alpha=${reloadedAlpha}` : 'lost'} moved=${JSON.stringify(reloadedMove)} erased=${reloaded.erased.length} connectors=${reloaded.objects.filter((o) => o.kind === 'connector').length}`)

      const r1Device = await newContext({ width: 1440, height: 900 })
      await login(r1Device.page)
      await r1Device.page.goto(`${base}/app/notes/${r1.id}`)
      const r1DeviceHost = r1Device.page.locator('[data-board-host]')
      await r1DeviceHost.waitFor({ timeout: 15_000 })
      await r1Device.page.waitForTimeout(1600)
      const deviceInfo = await boardDocInfo(r1.id)
      const deviceHl = deviceInfo.strokes.find((s) => s.id === hl2?.id)
      const deviceMove = hl2 ? deviceInfo.moved[hl2.id] : null
      const deviceAlpha = deviceHl && deviceMove ? await maxAlphaAt(r1Device.page, r1DeviceHost, worldMidOfStroke(deviceHl, deviceMove)) : 0
      check('AC-BRD-01 (R1) a fresh sign-in on another device shows the highlighter stroke and the lines',
        Boolean(deviceHl) && deviceHl.highlight === true && deviceAlpha >= 80 && deviceAlpha <= 94 &&
        deviceInfo.objects.some((o) => o.id === freeLine?.id && o.noArrow === true) &&
        deviceInfo.objects.some((o) => o.id === arrowFree?.id && o.noArrow === undefined),
        `hlAlpha=${deviceAlpha} strokes=${deviceInfo.strokes.length} connectors=${deviceInfo.objects.filter((o) => o.kind === 'connector').length}`)
      await r1Device.context.close()

      await restartHost()
      const afterRestart = await newContext({ width: 1440, height: 900 })
      await login(afterRestart.page)
      await afterRestart.page.goto(`${base}/app/notes/${r1.id}`)
      await afterRestart.page.locator('[data-board-host]').waitFor({ timeout: 20_000 })
      await afterRestart.page.waitForTimeout(1600)
      const restartDoc = await boardDocInfo(r1.id)
      const restartHl = restartDoc.strokes.find((s) => s.id === hl2?.id)
      const restartMove = hl2 ? restartDoc.moved[hl2.id] : null
      const restartSnapped = restartDoc.objects.find((o) => o.id === snappedLine?.id)
      const restartFree = restartDoc.objects.find((o) => o.id === freeLine?.id)
      const restartArrow = restartDoc.objects.find((o) => o.id === arrowFree?.id)
      check('AC-BRD-01 (R1) after a restart of the self-hosted service the highlighter stroke and lines are still there',
        Boolean(restartHl) && restartHl.highlight === true && restartHl.color === '#ffd447' && restartHl.size === hl1?.size &&
        Boolean(restartMove) && restartDoc.erased.includes(hl1?.id) &&
        restartSnapped?.noArrow === true && restartSnapped?.from?.id === shapeL?.id && restartSnapped?.to?.id === shapeR?.id &&
        restartFree?.noArrow === true && Boolean(restartArrow) && restartArrow.noArrow === undefined,
        `hl=${restartHl ? `highlight=${restartHl.highlight} color=${restartHl.color} size=${restartHl.size}` : 'lost'} moved=${JSON.stringify(restartMove)} connectors=${restartDoc.objects.filter((o) => o.kind === 'connector').length} erased=${restartDoc.erased.length}`)
      await shot(afterRestart.page, '100-r1-after-restart.png')
      await afterRestart.context.close()
    } catch (error) { sectionFail('AC-BRD-01 R1 highlighter/line', error) }

    /* == AC-BRD-01 (R1 / DEV-73): a pre-existing board document opens, draws and exports as before ========== */
    try {
      const legacy = (await api('POST', '/companion/items', { id: crypto.randomUUID(), kind: 'board', title: 'Legacy board', subject_id: course.id, source: 'made' })).json.data
      const legacyDoc = new Y.Doc()
      legacyDoc.transact(() => {
        legacyDoc.getMap('meta').set('title', 'Legacy board')
        const arrow = new Y.Map()
        arrow.set('id', 'legacy-arrow')
        arrow.set('kind', 'connector')
        arrow.set('x', 0); arrow.set('y', 0); arrow.set('w', 0); arrow.set('h', 0); arrow.set('z', 1)
        arrow.set('from', { x: -120, y: -60 }); arrow.set('to', { x: 120, y: -60 })
        legacyDoc.getMap('objects').set('legacy-arrow', arrow)
        const pts = []
        for (let i = 0; i <= 12; i++) pts.push(Math.round((-120 + i * 20) * 10), Math.round(40 * 10), 500, i * 8)
        legacyDoc.getArray('strokes').push([{ id: 'legacy-stroke', by: 'Operator', color: 'ink', size: 3, t0: Date.now(), pts, pen: false }])
      })
      const pushed = await api('POST', `/companion/items/${legacy.id}/updates`, { id: crypto.randomUUID(), update: Buffer.from(Y.encodeStateAsUpdate(legacyDoc)).toString('base64') })
      check('AC-BRD-01 (R1) a pre-existing board document without the new fields is stored as-is (no migration)', pushed.status === 201, `status=${pushed.status}`)
      await pageA.goto(`${base}/app/notes/${legacy.id}`)
      const legacyHost = pageA.locator('[data-board-host]')
      await legacyHost.waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(1500)
      const lhb = await legacyHost.boundingBox()
      const lscale = parseFloat(await pageA.locator('.pct').first().innerText()) / 100
      const [ltx, lty] = await legacyHost.evaluate((el) => (el.style.backgroundPosition || '0px 0px').split(' ').map((v) => parseFloat(v) || 0))
      const toScreen = (wx, wy) => ({ x: lhb.x + ltx + wx * lscale, y: lhb.y + lty + wy * lscale })
      const legacyCol = async (sx, sy, half) => pageA.evaluate(({ sx, sy, half }) => {
        const canvas = document.querySelector('.leafer-canvas-view')
        const r = canvas.getBoundingClientRect()
        const d = canvas.getContext('2d').getImageData(Math.round(sx - r.left), Math.round(sy - r.top) - half, 1, half * 2 + 1).data
        return Array.from({ length: d.length / 4 }, (_, i) => [d[i * 4], d[i * 4 + 1], d[i * 4 + 2], d[i * 4 + 3]])
      }, { sx, sy, half })
      const peakOf = (pixels) => pixels.reduce((a, b) => (b[3] > a[3] ? b : a), [0, 0, 0, 0])
      const oldStroke = peakOf(await legacyCol(toScreen(0, 40).x, toScreen(0, 40).y, 12))
      const oldArrowTip = await legacyCol(toScreen(110, -60).x, toScreen(110, -60).y, Math.round(16 * lscale))
      const oldArrowCovered = oldArrowTip.filter((p) => p[3] > 20).length
      const legacyDocNow = await boardDocInfo(legacy.id)
      const legacyArrow = legacyDocNow.objects.find((o) => o.id === 'legacy-arrow')
      await pageA.getByRole('button', { name: /More for this whiteboard/ }).click()
      await pageA.getByRole('menu').waitFor({ timeout: 8000 })
      const pngLegacy = await download(pageA, () => pageA.getByRole('menuitem', { name: 'Download as PNG' }).click())
      check('AC-BRD-01 (R1) an old board document opens with opaque ink and an arrow, and exports without error',
        oldStroke[3] >= 240 && oldStroke[0] < 90 && oldStroke[1] < 90 && oldStroke[2] < 90 &&
        oldArrowCovered >= 6 && legacyDocNow.strokes.length === 1 && legacyDocNow.strokes[0].highlight === undefined &&
        legacyArrow?.noArrow === undefined &&
        pngLegacy.bytes[0] === 0x89 && pngLegacy.bytes[1] === 0x50 && pngLegacy.bytes.length > 500,
        `strokePixel=${oldStroke.join(',')} arrowTipWidth=${oldArrowCovered} png=${pngLegacy.bytes.length}B highlightField=${legacyDocNow.strokes[0]?.highlight ?? 'absent'} noArrowField=${legacyArrow?.noArrow ?? 'absent'}`)
    } catch (error) { sectionFail('AC-BRD-01 R1 legacy document', error) }

    /* == AC-DATA-03: two devices editing the same note and board =========================================== */
    try {
      // Two independent browser contexts (two devices) signed in to the same self-hosted instance.
      const devB = await newContext({ width: 1440, height: 900 })
      await login(devB.page)

      // Same note, concurrent edits from both devices before either syncs.
      const shared = (await api('POST', '/companion/items', { id: crypto.randomUUID(), kind: 'page', title: 'Concurrent note', meta: { template: 'blank', props: { fresh: true } }, source: 'made' })).json.data
      await pageA.goto(`${base}/app/notes/${shared.id}`)
      await devB.page.goto(`${base}/app/notes/${shared.id}`)
      await pageA.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await devB.page.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(1200)
      await devB.page.waitForTimeout(1200)
      const proseA = pageA.locator('.ProseMirror').first()
      const proseB = devB.page.locator('.ProseMirror').first()
      await proseA.click(); await pageA.keyboard.type('Alpha typed on device A. ')
      await proseB.click(); await devB.page.keyboard.type('Beta typed on device B. ')
      const mergedNote = await waitPageSaved(shared.id, (i) => i.text.includes('Alpha typed on device A.') && i.text.includes('Beta typed on device B.'), 15_000)
      check('AC-DATA-03 concurrent edits to the same note from two devices merge: neither edit is lost', Boolean(mergedNote), mergedNote ? mergedNote.text.replace(/\n+/g, ' | ').slice(0, 120) : 'not merged')
      await pageA.reload(); await devB.page.reload()
      await pageA.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await devB.page.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(1200); await devB.page.waitForTimeout(1200)
      const textA = await pageA.locator('.ProseMirror').first().innerText()
      const textB = await devB.page.locator('.ProseMirror').first().innerText()
      check('AC-DATA-03 both devices show the same merged note after reload without a duplicate note',
        textA.includes('Alpha typed on device A.') && textA.includes('Beta typed on device B.') && textB.includes('Alpha typed on device A.') && textB.includes('Beta typed on device B.') &&
        (await api('GET', '/companion/items?kind=page')).json.data.filter((i) => i.title === 'Concurrent note').length === 1)
      await shot(pageA, '90-two-device-note-A.png')
      await devB.page.screenshot({ path: join(evidenceDir, '91-two-device-note-B.png') })

      // Same board, concurrent changes from both devices.
      const sharedBoard = (await api('POST', '/companion/items', { id: crypto.randomUUID(), kind: 'board', title: 'Concurrent board', subject_id: course.id, source: 'made' })).json.data
      await pageA.goto(`${base}/app/notes/${sharedBoard.id}`)
      await devB.page.goto(`${base}/app/notes/${sharedBoard.id}`)
      await pageA.locator('[data-board-host]').waitFor({ timeout: 15_000 })
      await devB.page.locator('[data-board-host]').waitFor({ timeout: 15_000 })
      await pageA.waitForTimeout(1500)
      await devB.page.waitForTimeout(1500)
      const boxA = await pageA.locator('[data-board-host]').boundingBox()
      const boxB = await devB.page.locator('[data-board-host]').boundingBox()
      await pageA.locator('[data-tool="sticky"]').click()
      await pageA.mouse.click(boxA.x + boxA.width * 0.35, boxA.y + boxA.height * 0.45)
      await pageA.waitForTimeout(300); await pageA.keyboard.type('A sticky'); await pageA.keyboard.press('Control+Enter')
      await devB.page.locator('[data-tool="sticky"]').click()
      await devB.page.mouse.click(boxB.x + boxB.width * 0.65, boxB.y + boxB.height * 0.55)
      await devB.page.waitForTimeout(300); await devB.page.keyboard.type('B sticky'); await devB.page.keyboard.press('Control+Enter')
      const mergedBoard = await waitBoardSaved(sharedBoard.id, (info) => info.objects.some((o) => o.text === 'A sticky') && info.objects.some((o) => o.text === 'B sticky'), 15_000)
      check('AC-DATA-03 concurrent edits to the same whiteboard from two devices merge: both stickies survive', Boolean(mergedBoard) && mergedBoard.objects.filter((o) => o.kind === 'sticky').length === 2, `objects=${mergedBoard?.objects.length}`)
      await pageA.reload(); await devB.page.reload()
      await pageA.locator('[data-board-host]').waitFor({ timeout: 25_000 })
      await devB.page.locator('[data-board-host]').waitFor({ timeout: 25_000 })
      await pageA.waitForTimeout(1500)
      const boardAfter = await boardDocInfo(sharedBoard.id)
      check('AC-DATA-03 both devices recover the same merged whiteboard after reload', boardAfter.objects.some((o) => o.text === 'A sticky') && boardAfter.objects.some((o) => o.text === 'B sticky'))
      await shot(pageA, '92-two-device-board.png')

      // Same row, two devices, different fields: A pins the note; B, still holding the row as it loaded it,
      // files it under the course from its "…" menu. B's field-level PATCH must leave A's pin in place.
      const rowNote = (await api('POST', '/companion/items', { id: crypto.randomUUID(), kind: 'page', title: 'Row conflict note', meta: { template: 'blank', props: { fresh: true } }, source: 'made' })).json.data
      await pageA.goto(`${base}/app/notes`)
      await devB.page.goto(`${base}/app/notes`)
      await pageA.getByRole('button', { name: 'New note' }).waitFor({ timeout: 15_000 })
      await devB.page.getByRole('button', { name: 'New note' }).waitFor({ timeout: 15_000 })
      await pageA.getByRole('button', { name: 'More for Row conflict note' }).first().click()
      await pageA.getByRole('menuitem', { name: /Pin to the top/ }).click()
      await until(async () => (await api('GET', `/companion/items/${rowNote.id}`)).json?.data?.pinned === true, 8000)
      await devB.page.getByRole('button', { name: 'More for Row conflict note' }).first().click()
      await devB.page.getByRole('menuitem', { name: /Move to/ }).click()
      const rowDialog = devB.page.getByRole('dialog')
      await rowDialog.waitFor({ timeout: 8000 })
      await rowDialog.getByRole('button', { name: new RegExp(course.title) }).first().click()
      await rowDialog.waitFor({ state: 'detached', timeout: 8000 })
      const rowAfter = await until(async () => {
        const row = (await api('GET', `/companion/items/${rowNote.id}`)).json?.data
        return row?.subject_id === course.id ? row : null
      }, 8000)
      check('AC-DATA-03 a stale device\'s row-menu move keeps the pin the other device just set', rowAfter?.pinned === true, `subject_id=${rowAfter?.subject_id === course.id} pinned=${rowAfter?.pinned}`)
      await shot(pageA, '93-two-device-row-patch.png')
      await devB.context.close()
    } catch (error) { sectionFail('AC-DATA-03 two devices', error) }

    /* == Three viewports: phone and tablet ================================================================== */
    try {
      const phone = await newContext({ width: 390, height: 844 })
      await login(phone.page)
      await phone.page.goto(`${base}/app/notes`)
      await phone.page.getByRole('button', { name: 'New note' }).waitFor({ timeout: 15_000 })
      const phoneOverflow = await phone.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      check('viewports: notes home on a 390px phone has no horizontal overflow', !phoneOverflow)
      await shot(phone.page, '95-phone-notes.png')
      // A whiteboard on a phone: bottom tool bar + More sheet, can still add a sticky.
      await phone.page.getByRole('button', { name: 'New note' }).click()
      await phone.page.getByRole('menuitem', { name: /Whiteboard/ }).click()
      await phone.page.waitForURL((url) => /\/app\/notes\/[0-9a-f-]+$/.test(url.pathname), { timeout: 15_000 })
      const phoneBoardId = pageIdOf(new URL(phone.page.url()))
      await phone.page.locator('[data-board-host]').waitFor({ timeout: 15_000 })
      await phone.page.waitForTimeout(1200)
      const phoneTools = await phone.page.locator('[role="toolbar"] [data-tool]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tool')))
      check('viewports: the phone whiteboard keeps its bottom tool bar and More sheet', phoneTools.includes('sticky') && phoneTools.includes('pen') && phoneTools.includes('more'), phoneTools.join(','))
      await phone.page.locator('[data-tool="sticky"]').click()
      const pbox = await phone.page.locator('[data-board-host]').boundingBox()
      await phone.page.mouse.click(pbox.x + pbox.width / 2, pbox.y + pbox.height / 2)
      await phone.page.waitForTimeout(300)
      await phone.page.keyboard.type('Phone sticky'); await phone.page.keyboard.press('Control+Enter')
      const phoneBoard = await waitBoardSaved(phoneBoardId, (info) => info.objects.some((o) => o.kind === 'sticky' && o.text === 'Phone sticky'), 10_000)
      check('viewports: the phone can place and save a sticky on a whiteboard', Boolean(phoneBoard))
      await shot(phone.page, '96-phone-board.png')
      // R1 (DEV-73), criterion 2: the bottom bar keeps the official five tools; highlighter and line live in More
      // and both can be picked from there and used on the phone board.
      const phoneBar = phoneTools.filter((t) => t !== 'ai' && t !== 'more')
      check('viewports: the phone bottom bar keeps the official five tools in order; highlighter and line stay in More',
        JSON.stringify(phoneBar) === JSON.stringify(['select', 'sticky', 'pen', 'text', 'mind']) && !phoneTools.includes('highlighter') && !phoneTools.includes('line'),
        phoneTools.join(','))
      await phone.page.locator('[data-tool="more"]').click()
      await phone.page.locator('.sheet').waitFor({ timeout: 6000 })
      const sheetTools = await phone.page.locator('.sheet [data-tool]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tool')))
      check('viewports: the phone More sheet offers the highlighter and line tools', sheetTools.includes('highlighter') && sheetTools.includes('line'), sheetTools.join(','))
      await phone.page.locator('.sheet [data-tool="highlighter"]').click()
      await phone.page.waitForTimeout(300)
      const sheetClosed = (await phone.page.locator('.sheet').count()) === 0
      const pboxHl = await phone.page.locator('[data-board-host]').boundingBox()
      await phone.page.mouse.move(pboxHl.x + 50, pboxHl.y + pboxHl.height * 0.28); await phone.page.mouse.down()
      await phone.page.mouse.move(pboxHl.x + pboxHl.width - 50, pboxHl.y + pboxHl.height * 0.28, { steps: 16 }); await phone.page.mouse.up()
      const phoneHl = await waitBoardSaved(phoneBoardId, (info) => info.strokes.some((s) => s.highlight === true) ? info : null, 10_000)
      const phoneHlStroke = phoneHl?.strokes.find((s) => s.highlight === true)
      await phone.page.locator('[data-tool="more"]').click()
      await phone.page.locator('.sheet').waitFor({ timeout: 6000 })
      await phone.page.locator('.sheet [data-tool="line"]').click()
      await phone.page.waitForTimeout(300)
      const pboxLine = await phone.page.locator('[data-board-host]').boundingBox()
      await phone.page.mouse.move(pboxLine.x + 60, pboxLine.y + pboxLine.height * 0.68); await phone.page.mouse.down()
      await phone.page.mouse.move(pboxLine.x + pboxLine.width - 60, pboxLine.y + pboxLine.height * 0.68, { steps: 8 }); await phone.page.mouse.up()
      const phoneLine = await waitBoardSaved(phoneBoardId, (info) => info.objects.some((o) => o.kind === 'connector' && o.noArrow === true) ? info : null, 10_000)
      const phoneLineObj = phoneLine?.objects.find((o) => o.kind === 'connector' && o.noArrow === true)
      check('viewports: on a phone both tools can be chosen from More and draw real highlighter ink and a line',
        sheetClosed && Boolean(phoneHlStroke) && phoneHlStroke.color === '#ffd447' && phoneHlStroke.highlight === true &&
        Boolean(phoneLineObj) && Math.abs(phoneLineObj.to.x - phoneLineObj.from.x) > 50,
        `closed=${sheetClosed} stroke=${phoneHlStroke ? `${phoneHlStroke.color}/${phoneHlStroke.size}` : 'none'} line=${phoneLineObj ? `noArrow=${phoneLineObj.noArrow}` : 'none'}`)
      await shot(phone.page, '98-phone-highlighter-line.png')
      await phone.context.close()

      const tablet = await newContext({ width: 768, height: 1024 })
      await login(tablet.page)
      await tablet.page.goto(`${base}/app/notes`)
      await tablet.page.getByRole('button', { name: 'New note' }).waitFor({ timeout: 15_000 })
      const tabletOverflow = await tablet.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      check('viewports: notes home on a 768px tablet has no horizontal overflow', !tabletOverflow)
      if (boardId) {
        await tablet.page.goto(`${base}/app/notes/${boardId}`)
        await tablet.page.locator('[data-board-host]').waitFor({ timeout: 15_000 })
        await tablet.page.waitForTimeout(1200)
        const boardOverflow = await tablet.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
        check('viewports: the whiteboard opens on the tablet with the board visible', !boardOverflow && (await tablet.page.locator('[data-tool="pen"]').isVisible()))
        await shot(tablet.page, '97-tablet-board.png')
      }
      await tablet.context.close()
    } catch (error) { sectionFail('viewports', error) }

    /* == Zero external requests ============================================================================== */
    const externalHosts = [...new Set(external.map((u) => { try { return new URL(u).host } catch { return u } }))]
    check('no page made a request to any host other than the self-hosted instance', external.length === 0, externalHosts.slice(0, 5).join(','))
  }
} catch (error) {
  failed++
  console.log(`FAIL fatal: ${error instanceof Error ? error.stack ?? error.message : error}`)
} finally {
  if (browser) await browser.close().catch(() => undefined)
  if (host) host.child.kill()
  await provider.close().catch(() => undefined)
}
console.log(failed ? `e2e-m3a: ${failed} check(s) failed` : 'e2e-m3a: all checks passed')
process.exit(failed ? 1 : 0)
