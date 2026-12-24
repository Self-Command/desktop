// Deterministic repros for the defects found during the M3 acceptance A pass (DEV-53). Every check below fails while
// its defect is open and turns PASS the moment the defect is fixed; this file is deliberately not wired into CI.
// Run: node apps/web/test/e2e-m3a-defects.mjs
// Requires the same build as e2e-m3a.mjs: pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import { fakeProvider, inPieces } from '../../companion/test/fake-provider.ts'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const repo = resolve(webDir, '..', '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')
const evidenceDir = process.env.M3A_DEFECTS_DIR || join(repo, 'docs', 'qa', 'm3a-evidence', 'defects')
const PASSWORD = 'e2e m3a defects password 2026!'
const dir = mkdtempSync(join(tmpdir(), 'bm-web-m3a-defects-'))
mkdirSync(evidenceDir, { recursive: true })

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
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = rgb[0]; raw[o + 1] = rgb[1]; raw[o + 2] = rgb[2] }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))])
}

let defects = 0
let fixed = 0
function probe(id, name, isFixed, evidence = '') {
  if (isFixed) fixed++
  else defects++
  console.log(`${isFixed ? 'FIXED' : 'DEFECT'} ${id} ${name}${evidence ? `  ${evidence}` : ''}`)
}

const requireFromCompanion = createRequire(join(webDir, '..', 'companion', 'package.json'))
let chromium
try { ;({ chromium } = requireFromCompanion('playwright-core')) } catch { console.log('SKIP playwright-core missing'); process.exit(0) }

let failMap = false
const provider = await fakeProvider((body) => {
  const system = String(body.messages?.[0]?.content ?? '')
  const user = String(body.messages?.at(-1)?.content ?? '')
  if (system.includes('You draw a revision mind map')) {
    if (failMap) return { status: 500 }
    return { pieces: [JSON.stringify({ ideas: [] })] }
  }
  if (system.includes('You help a university student check their lecture notes')) {
    return { pieces: [JSON.stringify({ gaps: [] })] }
  }
  if (system.includes('You are BiliMind')) return { pieces: inPieces('Done.') }
  return { pieces: ['Ok.'] }
})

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
const host = spawn(process.execPath, ['--require', shim, mainCjs], {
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
host.stderr.on('data', (c) => { stderr += c })
const base = await new Promise((resolveUrl, reject) => {
  const timer = setTimeout(() => reject(new Error(`host did not start\n${stderr}`)), 30_000)
  let out = ''
  host.stdout.on('data', (chunk) => {
    out += chunk
    for (const line of out.split('\n')) {
      if (!line.trim()) continue
      try {
        const event = JSON.parse(line)
        if (event.msg === 'listening' && typeof event.url === 'string') { clearTimeout(timer); resolveUrl(event.url) }
      } catch { /* not JSON */ }
    }
  })
  host.once('exit', (code) => { clearTimeout(timer); reject(new Error(`host exited (${code})\n${stderr}`)) })
})

const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }).catch(() =>
  chromium.launch({ headless: true, args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }))
const until = async (fn, ms = 10_000, step = 120) => {
  const started = Date.now()
  while (Date.now() - started < ms) {
    try { const value = await fn(); if (value) return value } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, step))
  }
  return null
}
const login = async (page) => {
  await page.goto(`${base}/login`)
  await page.getByRole('textbox', { name: /password/i }).fill(PASSWORD)
  await page.getByRole('button', { name: /^sign in$/i }).click()
  await page.waitForURL((url) => url.pathname === '/app', { timeout: 20_000 })
}
const newPage = async (page) => {
  await page.goto(`${base}/app/notes`)
  await page.getByRole('button', { name: /Blank page, in My notes/i }).first().click()
  await page.waitForURL((url) => /\/app\/notes\/[0-9a-f-]+$/.test(url.pathname), { timeout: 15_000 })
  await page.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(500)
  return new URL(page.url()).pathname.split('/').pop()
}

try {
  const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } })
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
  pageA.setDefaultTimeout(20_000)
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
  await api('POST', '/credentials', { provider: 'deepseek', key: `sk-${'a'.repeat(24)}` })
  const course = (await api('GET', '/companion/subjects')).json.data[0]
  const topics = (await api('GET', '/companion/topics')).json.data.filter((t) => t.subject_id === course.id)

  /* D-1: uploaded files and images are unreachable from the web UI -------------------------------------------------- */
  const mdBytes = Buffer.from('# Lecture\n\nMemory is built by retrieval.\n')
  const form = new FormData()
  form.set('file', new File([mdBytes], 'lecture.md', { type: 'text/markdown' }))
  const uploaded = (await api('POST', '/companion/items/upload', undefined, form)).json.data
  const urlOrigin = (() => { try { return new URL(uploaded.file_url).origin } catch { return 'unparseable' } })()
  probe('D-1a', 'uploaded item file_url is reachable from the browser (same origin, not app://bilimind)', urlOrigin === new URL(base).origin, `file_url=${uploaded.file_url}`)
  await pageA.goto(`${base}/app/notes/${uploaded.id}`)
  await pageA.getByText('lecture.md').first().waitFor({ timeout: 15_000 })
  await pageA.waitForTimeout(500)
  const openHref = await pageA.locator('a').filter({ hasText: 'Open' }).first().getAttribute('href').catch(() => null)
  const dlHref = await pageA.locator('a[download]').first().getAttribute('href').catch(() => null)
  let openOk = false
  if (openHref) { try { openOk = new URL(openHref, base).origin === new URL(base).origin } catch { openOk = false } }
  probe('D-1b', 'the uploaded file note offers working Open/Download links on the web host', Boolean(openHref && dlHref && openOk), `open=${openHref} download=${dlHref}`)
  await pageA.screenshot({ path: join(evidenceDir, 'D-1-uploaded-file-dead-links.png') })

  const pngBytes = makePng(120, 80)
  const pngPath = join(dir, 'diagram.png')
  writeFileSync(pngPath, pngBytes)
  const mdPath = join(dir, 'lecture.md')
  writeFileSync(mdPath, mdBytes)
  const pngForm = new FormData()
  pngForm.set('file', new File([pngBytes], 'diagram.png', { type: 'image/png' }))
  const photo = (await api('POST', '/companion/items/upload', undefined, pngForm)).json.data
  const noteId = await newPage(pageA)
  const prose = pageA.locator('.ProseMirror').first()
  await prose.click()
  await pageA.keyboard.type('/image')
  await pageA.waitForTimeout(400)
  await pageA.keyboard.press('Enter')
  const imgInput = pageA.locator('input[type=file][data-pw-file]').last()
  await imgInput.waitFor({ state: 'attached', timeout: 5000 })
  await imgInput.setInputFiles(pngPath)
  await pageA.locator('.pg-image').first().waitFor({ timeout: 8000 })
  await pageA.waitForTimeout(1500)
  const imgCount = await pageA.locator('.pg-image img').count()
  const imgBox = imgCount
    ? await pageA.locator('.pg-image img').first().evaluate((el) => ({ complete: el.complete, naturalWidth: el.naturalWidth, src: el.getAttribute('src') }))
    : { naturalWidth: 0, missing: await pageA.locator('.pg-image-missing').allInnerTexts().catch(() => []) }
  probe('D-1c', 'an image inserted in a note renders on the web host', Boolean(imgBox && imgBox.naturalWidth > 0), `state=${JSON.stringify(imgBox)}`)
  // A file block next, in a fresh paragraph after the image.
  await prose.locator('p.is-empty').last().click({ position: { x: 5, y: 5 } })
  await pageA.keyboard.type('/file')
  await pageA.waitForTimeout(400)
  await pageA.locator('[role="listbox"] [role="option"]').first().click()
  const fileInput = pageA.locator('input[type=file][data-pw-file]').last()
  await fileInput.waitFor({ state: 'attached', timeout: 5000 })
  await fileInput.setInputFiles(mdPath)
  await pageA.locator('.pg-file').first().waitFor({ timeout: 8000 })
  await pageA.waitForTimeout(800)
  const fileHref = await pageA.locator('.pg-file a[aria-label="Download"]').first().getAttribute('href').catch(() => null)
  probe('D-1d', 'a file block\'s download link points at the web host, not app://bilimind', Boolean(fileHref) && (() => { try { return new URL(fileHref, base).origin === new URL(base).origin } catch { return false } })(), `href=${fileHref}`)
  await pageA.screenshot({ path: join(evidenceDir, 'D-1-note-image-file-broken.png') })
  const fileBlockId = (await api('GET', '/companion/items?kind=file')).json.data.find((i) => i.title === 'lecture.md')?.id
  probe('D-1e', 'the photo item is still retrievable with the API bearer token (bytes are safe on the server)', Boolean(photo?.id) && (await api('GET', `/companion-files/${photo.id}`)).status === 200 && Boolean(fileBlockId))

  /* D-2: From Notion leads to the not-found page --------------------------------------------------------------- */
  await pageA.goto(`${base}/app/notes`)
  await pageA.getByRole('button', { name: 'New note' }).click()
  await pageA.getByRole('menu').waitFor({ timeout: 8000 })
  await pageA.locator('[role="menu"] [role="menuitem"]').filter({ hasText: 'From Notion' }).click()
  await pageA.waitForTimeout(1500)
  const notionUrl = pageA.url()
  const notionText = await pageA.locator('body').innerText()
  probe('D-2', 'the Notes "From Notion" entry opens a real import screen, not the "Nothing here" fallback', !/Nothing here\./i.test(notionText), `url=${notionUrl} text="${notionText.replace(/\s+/g, ' ').slice(0, 80)}"`)
  await pageA.screenshot({ path: join(evidenceDir, 'D-2-from-notion-404.png') })

  /* D-3: the whiteboard lacks the highlighter and straight-line tools the M3 wording lists -------------------- */
  await pageA.goto(`${base}/app/notes`)
  await pageA.getByRole('button', { name: 'New note' }).click()
  await pageA.getByRole('menuitem', { name: /Whiteboard/ }).click()
  await pageA.waitForURL((url) => /\/app\/notes\/[0-9a-f-]+$/.test(url.pathname), { timeout: 15_000 })
  await pageA.locator('[data-board-host]').waitFor({ timeout: 15_000 })
  await pageA.waitForTimeout(1000)
  const tools = await pageA.locator('[role="toolbar"] [data-tool]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tool')))
  await pageA.locator('[data-tool="pen"]').click()
  await pageA.waitForTimeout(300)
  const penOptions = (await pageA.locator('.bopts, .btool-opts, [class*="bopt"]').allInnerTexts().catch(() => [])).join(' ')
  const hasHighlighter = tools.some((t) => /highlight|marker/i.test(t ?? '')) || /highlighter/i.test(penOptions)
  const hasLine = tools.some((t) => /line/i.test(t ?? ''))
  probe('D-3', 'the board toolbar offers a highlighter tool and a straight line tool (AC-BRD-01 wording)', hasHighlighter && hasLine, `tools=${tools.join(',')} penOptions="${penOptions.replace(/\s+/g, ' ').slice(0, 60)}"`)
  await pageA.screenshot({ path: join(evidenceDir, 'D-3-board-tools.png') })

  /* D-4: "What did I miss?" is hidden for a course note that is not tied to a class session ------------------- */
  // Material attached to the topic (a link with a preview paragraph, as the app files links under a topic) is readable
  // by the gaps route, but the note page only shows the button when `page.session_id` is set.
  await api('POST', '/companion/items', {
    id: crypto.randomUUID(), kind: 'link', title: 'Reading: memory', subject_id: course.id, topic_id: topics[0].id,
    preview: 'Memory is built by retrieval and spacing. Encoding opens the door, retrieval builds the path.',
    meta: { url: 'https://example.org/reading' }, source: 'made',
  })
  const topicNote = (await api('POST', '/companion/items', {
    id: crypto.randomUUID(), kind: 'page', title: 'Topic reading note', subject_id: course.id, topic_id: topics[0].id,
    meta: { template: 'blank', props: { fresh: true } }, source: 'made',
  })).json.data
  await pageA.goto(`${base}/app/notes/${topicNote.id}`)
  await pageA.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
  await pageA.waitForTimeout(1000)
  const gapButton = await pageA.getByRole('button', { name: 'What did I miss?', exact: true }).count()
  const gapApi = await api('POST', `/companion/items/${topicNote.id}/gaps`, { text: 'Memory is built by retrieval.' })
  probe('D-4', 'a note filed under a course topic with material can open "What did I miss?" without a class session',
    gapButton > 0, `buttons=${gapButton} apiStatus=${gapApi.status} reason=${gapApi.json?.data?.reason} compared="${gapApi.json?.data?.compared ?? ''}"`)
  await pageA.screenshot({ path: join(evidenceDir, 'D-4-gap-entry-hidden.png') })

  /* D-5: two devices 鈥?a stale whole-row PATCH silently reverts a field changed on the other device ------------ */
  const shared = (await api('POST', '/companion/items', { id: crypto.randomUUID(), kind: 'page', title: 'Shared row note', meta: { template: 'blank', props: { fresh: true } }, source: 'made' })).json.data
  const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const pageB = await contextB.newPage()
  pageB.setDefaultTimeout(20_000)
  await login(pageB)
  await pageA.goto(`${base}/app/notes`)
  await pageB.goto(`${base}/app/notes`)
  await pageA.getByRole('button', { name: 'New note' }).waitFor({ timeout: 15_000 })
  await pageB.getByRole('button', { name: 'New note' }).waitFor({ timeout: 15_000 })
  // Both devices hold the same starting row; device A pins it.
  await pageA.getByRole('button', { name: 'More for Shared row note' }).first().click()
  await pageA.getByRole('menuitem', { name: /Pin to the top/ }).click()
  await until(async () => (await api('GET', `/companion/items/${shared.id}`)).json.data.pinned === true, 8000)
  // Device B, which loaded before that pin, files the same note into the course.
  await pageB.getByRole('button', { name: 'More for Shared row note' }).first().click()
  await pageB.getByRole('menuitem', { name: /Move to/ }).click()
  const dialog = pageB.getByRole('dialog')
  await dialog.waitFor({ timeout: 8000 })
  await dialog.getByRole('button', { name: new RegExp(course.title) }).first().click()
  await dialog.waitFor({ state: 'detached', timeout: 8000 })
  const finalRow = await until(async () => {
    const row = (await api('GET', `/companion/items/${shared.id}`)).json.data
    return row.subject_id === course.id ? row : null
  }, 8000)
  probe('D-5', 'device A\'s pin survives device B\'s concurrent move of the same note (AC-DATA-03, no silent overwrite)', finalRow?.pinned === true, `subject_id=${finalRow?.subject_id === course.id} pinned=${finalRow?.pinned}`)
  await pageB.screenshot({ path: join(evidenceDir, 'D-5-stale-row-clobber.png') })
  await contextB.close()

  /* D-7: the board AI error state explains the failure but offers no retry control ----------------------------- */
  const aiBoard = (await api('POST', '/companion/items', { id: crypto.randomUUID(), kind: 'board', title: 'AI retry board', subject_id: course.id, source: 'made' })).json.data
  await pageA.goto(`${base}/app/notes/${aiBoard.id}`)
  await pageA.locator('[data-board-host]').waitFor({ timeout: 15_000 })
  await pageA.waitForTimeout(1000)
  failMap = true
  await pageA.locator('[data-tool="ai"]').click()
  const popover = pageA.getByRole('dialog', { name: 'Map the topics' })
  await popover.waitFor({ timeout: 8000 })
  await popover.getByRole('button', { name: /Map this course's topics/ }).click()
  const errorSeen = await until(async () => /could not draw the map/i.test(await popover.innerText()), 10_000)
  failMap = false
  const retryButton = await popover.getByRole('button', { name: /try again|retry/i }).count()
  probe('D-7', 'a failed board AI call offers a retry control in the same popover', Boolean(errorSeen) && retryButton > 0, `errorSeen=${Boolean(errorSeen)} retryButtons=${retryButton}`)
  await pageA.screenshot({ path: join(evidenceDir, 'D-7-board-ai-no-retry.png') })
} catch (error) {
  console.log(`ERROR defects harness threw: ${error instanceof Error ? error.stack ?? error.message : error}`)
  defects++
} finally {
  await browser.close().catch(() => undefined)
  host.kill()
  await provider.close().catch(() => undefined)
}
console.log(defects ? `e2e-m3a-defects: ${defects} defect probe(s) still failing, ${fixed} fixed` : `e2e-m3a-defects: all ${fixed} probes pass (defects fixed)`)
process.exit(defects ? 1 : 0)


