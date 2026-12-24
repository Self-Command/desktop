// Regression probe for DEV-110 (AC-NOTE-10): slow taps inside the phone's bottom sheets.
//
// Root cause it guards: the notes menu (`components/companion/notes/Menu.vue`) and `UiMenu`
// (`components/ui/Menu.vue`) teleport their phone sheets to <body> but kept a document-level
// `pointerdown` outside-click handler keyed on the desktop popover refs. Pressing a sheet button
// fired `close()` first; the 150ms leave animation unmounted the button before a slow tap's
// pointerup, so the click never arrived. The fix gates those handlers (and the scroll/resize
// close) to the desktop popover; the sheet keeps its own scrim and Escape.
//
// Runs the built web host (apps/web/dist/main.cjs) with the built SPA, a local fake provider (no
// spend, no network) and a real Chromium browser. Phone = 390x844, desktop = 1440x900.
// Covers:
//   - phone: notes sheet `Download as Markdown` held 40ms / 300ms / 600ms; mid-hold at 300ms the
//     sheet is still mounted; `Download as plain text` held 350ms; sheet closes after choosing and
//     on scrim tap
//   - phone: `UiMenu` sheet on a course card, `Rename` held 350ms enters rename mode and saves
//   - desktop: notes popover outside-click closes, keyboard (↓ moves, Enter activates, Esc closes
//     and returns focus); `UiMenu` popover outside-click and Esc close
//
// Prerequisites (same as e2e-m3a):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-dev110-sheet-slow-tap.mjs
// Screenshots land in docs/qa/dev-110-evidence/ (override with DEV110_EVIDENCE_DIR).
// Set BILIMIND_E2E_STRICT=1 (or CI=true) to make a skipped browser run exit 1.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fakeProvider } from '../../companion/test/fake-provider.ts'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const repo = resolve(webDir, '..', '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')
const evidenceDir = process.env.DEV110_EVIDENCE_DIR || join(repo, 'docs', 'qa', 'dev-110-evidence')
const STRICT = process.env.CI === 'true' || process.env.BILIMIND_E2E_STRICT === '1'
const PASSWORD = 'dev110 slow tap 2026!'
const dir = mkdtempSync(join(tmpdir(), 'bm-dev110-'))
mkdirSync(evidenceDir, { recursive: true })

const requireFromCompanion = createRequire(join(webDir, '..', 'companion', 'package.json'))

let failed = 0
let skipped = false
function check(name, ok, extra = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? `  ${extra}` : ''}`)
}
function sectionFail(where, error) {
  failed++
  const at = error instanceof Error ? (error.stack ?? '').split('\n').slice(0, 6).map((l) => l.trim().replace(/\u001b\[[0-9;]*m/g, '')).join(' / ') : String(error)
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
  for (const options of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) {
    try {
      return await chromium.launch({ headless: true, ...options })
    } catch { /* try the next installed browser */ }
  }
  return null
}

const provider = await fakeProvider((body) => {
  const system = String(body.messages?.[0]?.content ?? '')
  if (system.includes('You are BiliMind')) return { pieces: ['Here is a short answer from your material.'] }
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

const until = async (fn, ms = 12_000, step = 120) => {
  const started = Date.now()
  while (Date.now() - started < ms) {
    try { const value = await fn(); if (value) return value } catch { /* keep trying */ }
    await new Promise((r) => setTimeout(r, step))
  }
  return null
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
    const login = async (page) => {
      await page.goto(`${base}/login`)
      await page.getByRole('textbox', { name: /password/i }).fill(PASSWORD)
      await page.getByRole('button', { name: /^sign in$/i }).click()
      await page.waitForURL((url) => url.pathname === '/app', { timeout: 20_000 })
    }
    const newContext = async (viewport) => {
      const context = await browser.newContext({ viewport, acceptDownloads: true })
      const page = await context.newPage()
      page.setDefaultTimeout(25_000)
      return { context, page }
    }
    const shot = async (page, name) => {
      await page.screenshot({ path: join(evidenceDir, name), animations: 'disabled' }).catch(() => undefined)
    }
    /** Waits for every CSS animation/transition under an element to finish, so its box is stable. */
    const settle = (locator) => locator.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))))
    const focusedText = (page) => page.evaluate(() => (document.activeElement?.textContent ?? '').trim())

    /**
     * A deliberately slow press: pointerdown, hold, optional check during the hold, pointerup.
     * The hold is the input under test, not a wait for the app to settle.
     */
    async function slowTap(page, locator, ms, during) {
      const box = await locator.boundingBox()
      if (!box) return { mid: undefined, box: null }
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.waitForTimeout(ms)
      let mid
      try {
        if (during) mid = await during()
      } finally {
        await page.mouse.up()
      }
      return { mid, box }
    }

    async function slowTapForDownload(page, locator, ms, during) {
      const box = await locator.boundingBox()
      if (!box) return { mid: undefined, download: null }
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.waitForTimeout(ms)
      const mid = during ? await during() : undefined
      let download = null
      try {
        const pending = page.waitForEvent('download', { timeout: 10_000 })
        await page.mouse.up()
        const dl = await pending
        download = { name: dl.suggestedFilename(), bytes: readFileSync(await dl.path()) }
      } catch {
        await page.mouse.up().catch(() => undefined)
      }
      return { mid, download }
    }

    /* -- Seed: key, note page with text, and a chat thread ------------------------------- */
    const desktop = await newContext({ width: 1440, height: 900 })
    await login(desktop.page)
    const token = (await desktop.context.cookies()).find((c) => c.name === 'bilimind_token')?.value ?? ''
    const api = async (method, path, body) => {
      const headers = { authorization: `Bearer ${token}` }
      let payload
      if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body) }
      const res = await fetch(`${base}/api${path}`, { method, headers, ...(payload !== undefined ? { body: payload } : {}) })
      const text = await res.text()
      let json = null
      try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
      return { status: res.status, json, text }
    }

    const cred = await api('POST', '/credentials', { provider: 'deepseek', key: `sk-${'b'.repeat(24)}` })
    check('setup: signed in and stored a local fake provider key', token.length === 64 && cred.status === 201, `token=${token.length} cred=${cred.status}`)

    await desktop.page.goto(`${base}/app/notes`)
    await desktop.page.getByRole('button', { name: /Blank page, in My notes/i }).first().click()
    await desktop.page.waitForURL((url) => /\/app\/notes\/[0-9a-f-]+$/.test(url.pathname), { timeout: 15_000 })
    const noteId = new URL(desktop.page.url()).pathname.split('/').pop()
    await desktop.page.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
    await desktop.page.getByRole('textbox', { name: 'Page title' }).fill('Slow tap note')
    await desktop.page.locator('.ProseMirror').first().click()
    await desktop.page.keyboard.type('Slow tap paragraph one.')
    await desktop.page.keyboard.press('Enter')
    await desktop.page.keyboard.type('Slow tap paragraph two.')
    const saved = await desktop.page.waitForFunction(() => document.querySelector('.pg-status')?.textContent?.trim() === 'Saved', null, { timeout: 15_000 }).then(() => true).catch(() => false)
    check('setup: note page created and its text saved', Boolean(noteId) && saved, `note=${String(noteId).slice(0, 8)} saved=${saved}`)

    const before = new Set(((await api('GET', '/companion/ask/threads')).json?.data ?? []).map((t) => t.id))
    const askRes = await fetch(`${base}/api/companion/ask`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify({ message: 'DEV-110 slow tap probe thread', scope: 'everything', context: { kind: 'everything' } }),
    })
    await askRes.text()
    const createdThread = await until(async () => ((await api('GET', '/companion/ask/threads')).json?.data ?? []).find((t) => !before.has(t.id)) ?? null, 15_000)
    if (createdThread) await api('PATCH', `/companion/ask/threads/${createdThread.id}`, { title: 'Slow tap chat' })
    const threadId = createdThread?.id ?? ''
    check('setup: chat thread seeded for the UiMenu probe', Boolean(threadId))

    const noteUrl = `${base}/app/notes/${noteId}`
    const chatUrl = `${base}/app/chat/${threadId}`

    /* -- Phone: notes sheet slow taps (the original DEV-110 scenario) -------------------- */
    const phone = await newContext({ width: 390, height: 844 })
    await login(phone.page)
    await phone.page.goto(noteUrl)
    await phone.page.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
    await phone.page.waitForFunction(() => document.querySelector('.ProseMirror')?.innerText.includes('Slow tap paragraph one.'), null, { timeout: 15_000 })

    const openPhoneNoteSheet = async () => {
      await phone.page.getByRole('button', { name: 'More for this page' }).click()
      const dialog = phone.page.getByRole('dialog')
      await dialog.waitFor({ timeout: 8000 })
      await settle(dialog)
      return dialog
    }
    const sheetClosed = () =>
      phone.page.waitForFunction(() => document.querySelectorAll('[role="dialog"]').length === 0, null, { timeout: 3000 }).then(() => true).catch(() => false)

    try {
      let dialog = await openPhoneNoteSheet()
      let button = dialog.getByRole('button', { name: 'Download as Markdown', exact: true })
      let result = await slowTapForDownload(phone.page, button, 40)
      check(
        'phone: 40ms press on Download as Markdown downloads the page as .md',
        Boolean(result.download) && result.download.name.endsWith('.md') && result.download.bytes.toString('utf8').includes('Slow tap paragraph one.'),
        result.download?.name ?? 'no download',
      )
      check('phone: choosing a sheet item closes the sheet', await sheetClosed())

      dialog = await openPhoneNoteSheet()
      button = dialog.getByRole('button', { name: 'Download as Markdown', exact: true })
      result = await slowTapForDownload(phone.page, button, 300, async () => button.isVisible())
      const mid300 = result.mid === true
      check('DEV-110 phone: during a 300ms hold on Download as Markdown the sheet stays mounted', mid300, `midHold=${mid300}`)
      check(
        'DEV-110 phone: 300ms hold on Download as Markdown still downloads the page as .md',
        Boolean(result.download) && result.download.name.endsWith('.md') && result.download.bytes.toString('utf8').includes('Slow tap paragraph one.'),
        result.download?.name ?? 'no download',
      )
      check('phone: sheet closes after the 300ms download', await sheetClosed())

      dialog = await openPhoneNoteSheet()
      button = dialog.getByRole('button', { name: 'Download as Markdown', exact: true })
      result = await slowTapForDownload(phone.page, button, 600)
      check(
        'DEV-110 phone: 600ms hold on Download as Markdown still downloads the page as .md',
        Boolean(result.download) && result.download.name.endsWith('.md') && result.download.bytes.toString('utf8').includes('Slow tap paragraph two.'),
        result.download?.name ?? 'no download',
      )
      check('phone: sheet closes after the 600ms download', await sheetClosed())

      dialog = await openPhoneNoteSheet()
      button = dialog.getByRole('button', { name: 'Download as plain text', exact: true })
      result = await slowTapForDownload(phone.page, button, 350)
      check(
        'DEV-110 phone: 350ms hold on Download as plain text downloads the page as .txt',
        Boolean(result.download) && result.download.name.endsWith('.txt') && result.download.bytes.toString('utf8').includes('Slow tap paragraph two.'),
        result.download?.name ?? 'no download',
      )
      check('phone: sheet closes after the plain-text download', await sheetClosed())

      dialog = await openPhoneNoteSheet()
      await shot(phone.page, 'dev110-phone-notes-sheet.png')
      await phone.page.mouse.click(195, 80)
      await dialog.waitFor({ state: 'detached', timeout: 8000 }).catch(() => undefined)
      check('phone: tapping the sheet scrim still closes the notes sheet', await sheetClosed())
    } catch (error) {
      sectionFail('phone notes sheet slow taps', error)
    }

    /* -- Phone: UiMenu sheet slow tap on Rename (course card on Courses) ------------------ */
    try {
      const course = ((await api('GET', '/companion/subjects')).json?.data ?? []).find((s) => !s.archived_at)
      check('setup: a course is on the shelf for the UiMenu probe', Boolean(course?.id), course?.title ?? 'none')
      if (course) {
        await phone.page.goto(`${base}/app/courses`)
        const options = phone.page.getByRole('button', { name: `More for ${course.title}` }).first()
        await options.waitFor({ timeout: 15_000 })
        await options.click()
        const dialog = phone.page.getByRole('dialog')
        await dialog.waitFor({ timeout: 8000 })
        await settle(dialog)
        const rename = dialog.getByRole('button', { name: 'Rename', exact: true })
        const tapped = await slowTap(phone.page, rename, 350, async () => rename.isVisible())
        const mid350 = tapped.mid === true
        check('DEV-110 phone: during a 350ms hold on UiMenu Rename the sheet stays mounted', mid350, `midHold=${mid350}`)

        const nameInput = phone.page.getByRole('textbox', { name: 'Course name' })
        const appeared = await nameInput.waitFor({ timeout: 5000 }).then(() => true).catch(() => false)
        const focused = appeared ? await nameInput.evaluate((el) => el === document.activeElement) : false
        check('DEV-110 phone: 350ms hold on UiMenu Rename enters rename mode with the field focused', appeared && focused, `appeared=${appeared} focused=${focused}`)
        check('phone: sheet closes after choosing Rename', await sheetClosed())
        if (appeared) {
          await nameInput.fill('Slow tap course renamed')
          await nameInput.press('Enter')
          const renamed = await until(async () => {
            const s = ((await api('GET', '/companion/subjects')).json?.data ?? []).find((x) => x.id === course.id)
            return s?.title === 'Slow tap course renamed' ? s : null
          }, 10_000)
          check('DEV-110 phone: the slow-tap rename is saved', Boolean(renamed))
        }
      }
    } catch (error) {
      sectionFail('phone UiMenu slow tap', error)
    }

    /* -- Desktop: notes popover outside-click and keyboard ------------------------------- */
    try {
      await desktop.page.goto(noteUrl)
      await desktop.page.locator('.ProseMirror').first().waitFor({ timeout: 15_000 })
      const trigger = desktop.page.getByRole('button', { name: 'More for this page' })
      const menu = desktop.page.getByRole('menu')

      await trigger.click()
      await menu.waitFor({ timeout: 8000 })
      check('desktop: More for this page opens the notes popover', await menu.isVisible())
      await desktop.page.mouse.click(700, 500)
      const outsideClosed = await menu.waitFor({ state: 'detached', timeout: 5000 }).then(() => true).catch(() => false)
      check('desktop: clicking outside closes the notes popover', outsideClosed)

      await trigger.click()
      await menu.waitFor({ timeout: 8000 })
      const focusedFirst = await desktop.page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'menuitem', null, { timeout: 5000 }).then(() => true).catch(() => false)
      const first = await focusedText(desktop.page)
      await desktop.page.keyboard.press('ArrowDown')
      const second = await focusedText(desktop.page)
      check('desktop: notes popover opens with the first item focused and ↓ moves to the next', focusedFirst && first.startsWith('Rename') && second.length > 0 && second !== first, `${first} -> ${second}`)

      await desktop.page.keyboard.press('Escape')
      const escClosed = await menu.waitFor({ state: 'detached', timeout: 5000 }).then(() => true).catch(() => false)
      const refocused = await desktop.page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '')
      check('desktop: Esc closes the notes popover and returns focus to its trigger', escClosed && refocused === 'More for this page', `closed=${escClosed} focus=${refocused}`)

      await trigger.click()
      await menu.waitFor({ timeout: 8000 })
      await desktop.page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'menuitem', null, { timeout: 5000 })
      let label = await focusedText(desktop.page)
      for (let i = 0; i < 14 && !label.includes('Download as Markdown'); i++) {
        await desktop.page.keyboard.press('ArrowDown')
        label = await focusedText(desktop.page)
      }
      const pending = desktop.page.waitForEvent('download', { timeout: 10_000 })
      await desktop.page.keyboard.press('Enter')
      const dl = await pending.catch(() => null)
      const md = dl ? readFileSync(await dl.path(), 'utf8') : ''
      check('desktop: ↓ to Download as Markdown then Enter activates it and downloads the page', label.includes('Download as Markdown') && Boolean(dl) && dl.suggestedFilename().endsWith('.md') && md.includes('Slow tap paragraph one.'), `${label} ${dl?.suggestedFilename() ?? 'no download'}`)
    } catch (error) {
      sectionFail('desktop notes popover', error)
    }

    /* -- Desktop: UiMenu popover outside-click and Esc ----------------------------------- */
    try {
      await desktop.page.goto(chatUrl)
      const options = desktop.page.getByRole('button', { name: 'Chat options' })
      await options.waitFor({ timeout: 15_000 })
      const menu = desktop.page.getByRole('menu')

      await options.click()
      await menu.waitFor({ timeout: 8000 })
      const labels = (await menu.getByRole('menuitem').allInnerTexts()).map((t) => t.trim())
      check('desktop: Chat options opens a popover with Rename and Delete chat', labels.some((l) => l === 'Rename') && labels.some((l) => l.startsWith('Delete chat')), labels.join(','))
      await desktop.page.mouse.click(700, 500)
      const outsideClosed = await menu.waitFor({ state: 'detached', timeout: 5000 }).then(() => true).catch(() => false)
      check('desktop: clicking outside closes the UiMenu popover', outsideClosed)

      await options.click()
      await menu.waitFor({ timeout: 8000 })
      await desktop.page.keyboard.press('Escape')
      const escClosed = await menu.waitFor({ state: 'detached', timeout: 5000 }).then(() => true).catch(() => false)
      check('desktop: Esc closes the UiMenu popover', escClosed)
    } catch (error) {
      sectionFail('desktop UiMenu popover', error)
    }

    await desktop.context.close().catch(() => undefined)
    await phone.context.close().catch(() => undefined)
  }
} finally {
  await browser?.close().catch(() => undefined)
  if (host) {
    const exited = new Promise((r) => host.child.once('exit', r))
    host.child.kill()
    await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))])
  }
  await provider.close().catch(() => undefined)
  rmSync(dir, { recursive: true, force: true })
}

console.log(failed ? `FAILED ${failed}` : 'ALL PASS')
process.exitCode = failed ? 1 : 0
