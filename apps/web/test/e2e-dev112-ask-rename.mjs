// Regression probe for DEV-112: tapping Rename in the phone's Past chats → row ⋯ menu sheet.
//
// Root cause it guards: `Head.vue`'s document-capture `pointerdown` outside-click handler exempted only
// `[role="menu"]`. The phone row menu is a `UiSheet` teleported to <body> as `[role="dialog"]`, so pressing
// Rename closed the Past chats popover and unmounted `ThreadList`/`UiMenu`/`UiSheet` before pointerup — the
// click never fired, even on a 40ms tap. The fix (PR #89, overlay `Head.vue`) exempts any `[role="menu"]`
// or `[role="dialog"]` that does not contain the head root, so the Ask sheet and the 1100px drawer (a
// `role="dialog"` that does contain it) still count as inside and close the popover on a click away.
//
// Verification tree: this probe needs BOTH PR #89 (overlay `Head.vue`) and PR #82 / DEV-110 (the `UiMenu`
// guard that stops the phone sheet's own pointerdown from closing it). With PR #89 alone the 40ms tap passes
// and the 350ms hold still fails (`sheet:false`); run it on `#89 head + #82 overlay`.
//
// Runs the built web host (apps/web/dist/main.cjs) with the built SPA, a local fake provider (no spend, no
// network) and a real Chromium browser. Phone = 390x844, desktop = 1440x900, drawer = 1100x800.
// Covers:
//   - phone: Ask sheet → Past chats → row ⋯ → UiMenu sheet → Rename held 40ms and 350ms; while held the Ask
//     sheet, Past chats popover, row and UiMenu sheet all stay mounted (the 350ms check lands past the 150ms
//     leave-animation window); on release a focused `Chat name` field appears and the rename saves
//   - phone: pressing the Ask sheet outside the popover still closes Past chats and keeps the sheet
//   - desktop 1440x900: Past chats popover outside-click closes; Enter opens and Esc closes it keeping
//     focus; row ⋯ popover outside-click closes; row ⋯ → Rename edits inline and saves
//   - 1100x800 drawer (`role="dialog"` containing the head): pressing the drawer body outside the popover
//     closes Past chats and leaves the drawer open
//
// Prerequisites (same as e2e-m3a):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-dev112-ask-rename.mjs
// Screenshots land in docs/qa/dev-112-evidence/ (override with DEV112_EVIDENCE_DIR).
// Set BILIMIND_E2E_STRICT=1 (or CI=true) to make a skipped browser run exit 1.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
const evidenceDir = process.env.DEV112_EVIDENCE_DIR || join(repo, 'docs', 'qa', 'dev-112-evidence')
const STRICT = process.env.CI === 'true' || process.env.BILIMIND_E2E_STRICT === '1'
const PASSWORD = 'dev112 ask rename 2026!'
const dir = mkdtempSync(join(tmpdir(), 'bm-dev112-'))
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
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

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
      await page.locator('input[type="password"]').fill(PASSWORD)
      await page.getByRole('button', { name: /^sign in$/i }).click()
      await page.waitForURL((url) => url.pathname === '/app', { timeout: 20_000 })
    }
    const newContext = async (viewport) => {
      const context = await browser.newContext({ viewport })
      const page = await context.newPage()
      page.setDefaultTimeout(25_000)
      return { context, page }
    }
    const shot = async (page, name) => {
      await page.screenshot({ path: join(evidenceDir, name), animations: 'disabled' }).catch(() => undefined)
    }
    /** Waits for every CSS animation/transition under an element to finish, so its box is stable. */
    const settle = (locator) => locator.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))))

    /* -- Seed: a key and three chat threads, one per case -------------------------------- */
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

    const cred = await api('POST', '/credentials', { provider: 'deepseek', key: `sk-${'c'.repeat(24)}` })
    check('setup: signed in and stored a local fake provider key', token.length === 64 && cred.status === 201, `token=${token.length} cred=${cred.status}`)

    const seedThread = async (message, title) => {
      const before = new Set(((await api('GET', '/companion/ask/threads')).json?.data ?? []).map((t) => t.id))
      const res = await fetch(`${base}/api/companion/ask`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'text/event-stream' },
        body: JSON.stringify({ message, scope: 'everything', context: { kind: 'everything' } }),
      })
      await res.text()
      const created = await until(async () => ((await api('GET', '/companion/ask/threads')).json?.data ?? []).find((t) => !before.has(t.id)) ?? null, 15_000)
      if (created) await api('PATCH', `/companion/ask/threads/${created.id}`, { title })
      return created?.id ?? ''
    }

    const FAST_TITLE = 'DEV-112 fast probe'
    const SLOW_TITLE = 'DEV-112 slow probe'
    const DESKTOP_TITLE = 'DEV-112 desktop probe'
    const fastId = await seedThread('DEV-112 fast tap probe thread', FAST_TITLE)
    const slowId = await seedThread('DEV-112 slow tap probe thread', SLOW_TITLE)
    const desktopId = await seedThread('DEV-112 desktop probe thread', DESKTOP_TITLE)
    check('setup: three chat threads seeded for the probes', Boolean(fastId && slowId && desktopId), `fast=${String(fastId).slice(0, 8)} slow=${String(slowId).slice(0, 8)} desktop=${String(desktopId).slice(0, 8)}`)

    /* -- Phone 390x844: Ask sheet → Past chats → row ⋯ → UiMenu sheet → Rename ------------- */
    const phone = await newContext({ width: 390, height: 844 })
    try {
      await login(phone.page)
      await phone.page.goto(`${base}/app`)
      await phone.page.getByRole('button', { name: 'Ask Bili about this screen' }).click()
      const askDialog = phone.page.getByRole('dialog', { name: 'Ask Bili' })
      await askDialog.waitFor({ state: 'visible', timeout: 8000 })
      check('phone: the Ask sheet opens as a role=dialog', await askDialog.isVisible())

      const pastChatsHeading = askDialog.getByText('Past chats', { exact: true })
      const pastChatsButton = askDialog.getByRole('button', { name: 'Past chats', exact: true })
      const openPastChats = async () => {
        if (!(await pastChatsHeading.isVisible().catch(() => false))) await pastChatsButton.click()
        await pastChatsHeading.waitFor({ state: 'visible', timeout: 8000 })
      }
      const menuSheet = phone.page.getByRole('dialog').filter({ has: phone.page.getByRole('button', { name: 'Rename', exact: true }) })

      /** What is mounted at this instant, read in the page's own DOM (one round-trip). */
      const mountedDuringHold = (title) => phone.page.evaluate((t) => {
        const box = (el) => Boolean(el) && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0
        const dialogs = [...document.querySelectorAll('[role="dialog"]')]
        const ask = dialogs.find((d) => d.getAttribute('aria-label') === 'Ask Bili')
        const sheet = dialogs.find((d) => d !== ask && [...d.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Rename'))
        const heading = ask ? [...ask.querySelectorAll('span')].find((s) => s.textContent?.trim() === 'Past chats') : null
        const row = ask ? [...ask.querySelectorAll('li')].find((li) => (li.textContent ?? '').includes(t)) : null
        const rename = sheet ? [...sheet.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Rename') : null
        return { askSheet: box(ask), pastChats: box(heading), row: box(row), menuSheet: box(sheet), renameButton: box(rename) }
      }, title)

      const renameInput = askDialog.getByRole('textbox', { name: 'Chat name' })

      async function runRenamePress({ key, title, holdMs, renamed }) {
        await openPastChats()
        const row = askDialog.locator('li', { hasText: title }).first()
        await row.waitFor({ state: 'visible', timeout: 8000 })
        const more = row.getByRole('button', { name: new RegExp(`^More for .${escapeRegExp(title)}.$`) })
        await more.click()
        await menuSheet.waitFor({ state: 'visible', timeout: 8000 })
        await settle(menuSheet)
        const rename = menuSheet.getByRole('button', { name: 'Rename', exact: true })
        const bbox = await rename.boundingBox()
        if (!bbox) throw new Error('Rename button has no bounding box')
        await shot(phone.page, `dev112-phone-${key}-menu-sheet.png`)

        await phone.page.mouse.move(bbox.x + bbox.width / 2, bbox.y + bbox.height / 2)
        const downAt = Date.now()
        await phone.page.mouse.down()
        let heldMs = 0
        let mid
        try {
          await phone.page.waitForTimeout(holdMs)
          mid = await mountedDuringHold(title)
        } finally {
          heldMs = Date.now() - downAt
          await phone.page.mouse.up()
        }
        check(
          `DEV-112 phone: during the ${holdMs}ms hold on Rename the Ask sheet, Past chats popover, row and UiMenu sheet all stay mounted`,
          Boolean(mid && mid.askSheet && mid.pastChats && mid.row && mid.menuSheet && mid.renameButton),
          `held=${heldMs}ms ${JSON.stringify(mid)}`,
        )
        if (holdMs < 150) {
          check(`DEV-112 phone: the ${holdMs}ms tap stays a fast tap (released before the 150ms leave animation)`, heldMs < 150, `held=${heldMs}ms`)
        } else {
          check(`DEV-112 phone: the ${holdMs}ms hold stays down past the 150ms leave-animation window`, heldMs >= 150, `held=${heldMs}ms`)
        }

        const appeared = await renameInput.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false)
        const focused = appeared ? await renameInput.evaluate((el) => el === document.activeElement) : false
        check(`DEV-112 phone: after the ${holdMs}ms hold on Rename, rename mode opens with Chat name focused`, appeared && focused, `appeared=${appeared} focused=${focused}`)
        const sheetClosed = await menuSheet.waitFor({ state: 'detached', timeout: 4000 }).then(() => true).catch(() => false)
        check(`DEV-112 phone: the UiMenu sheet closes after the ${holdMs}ms Rename choice`, sheetClosed)
        await shot(phone.page, `dev112-phone-${key}-rename-input.png`)

        if (appeared) {
          await renameInput.fill(renamed)
          await renameInput.press('Enter')
          const saved = await until(async () => ((await api('GET', '/companion/ask/threads')).json?.data ?? []).some((t) => t.title === renamed), 10_000)
          check(`DEV-112 phone: the ${holdMs}ms-tap rename is saved`, Boolean(saved), renamed)
          const rowUpdated = await until(async () => (await askDialog.locator('li', { hasText: renamed }).count()) > 0, 5000)
          check(`DEV-112 phone: the renamed row shows its new title in Past chats (${holdMs}ms tap)`, Boolean(rowUpdated), renamed)
        }
      }

      await runRenamePress({ key: 'fast', title: FAST_TITLE, holdMs: 40, renamed: 'DEV-112 fast renamed' })
      await runRenamePress({ key: 'slow', title: SLOW_TITLE, holdMs: 350, renamed: 'DEV-112 slow renamed' })

      // Pressing the Ask sheet outside the popover (its top handle, clear of the head) is still a click away.
      await openPastChats()
      await phone.page.mouse.click(195, 18)
      const popoverClosed = await pastChatsHeading.waitFor({ state: 'hidden', timeout: 4000 }).then(() => true).catch(() => false)
      const sheetStayed = await askDialog.isVisible()
      check('phone: pressing the Ask sheet outside the popover closes Past chats and keeps the sheet open', popoverClosed && sheetStayed, `closed=${popoverClosed} sheet=${sheetStayed}`)
    } catch (error) {
      sectionFail('phone Ask sheet Rename', error)
    }

    /* -- Desktop 1440x900: Past chats popover outside-click, Enter/Esc, inline rename ------ */
    try {
      const dock = desktop.page.locator('aside[aria-label="Bili, your study assistant"]')
      await desktop.page.goto(`${base}/app/calendar`)
      await dock.waitFor({ state: 'visible', timeout: 15_000 })
      check('desktop: the companion docks at 1440x900', await dock.isVisible())

      const pastBtn = dock.getByRole('button', { name: 'Past chats', exact: true })
      const heading = dock.getByText('Past chats', { exact: true })

      await pastBtn.click()
      await heading.waitFor({ state: 'visible', timeout: 8000 })
      check('desktop: Past chats opens the history popover', await heading.isVisible())
      await desktop.page.mouse.click(360, 400)
      const closedOutside = await heading.waitFor({ state: 'hidden', timeout: 4000 }).then(() => true).catch(() => false)
      check('desktop: clicking outside closes the Past chats popover', closedOutside)

      await pastBtn.focus()
      await desktop.page.keyboard.press('Enter')
      const openedByEnter = await heading.waitFor({ state: 'visible', timeout: 4000 }).then(() => true).catch(() => false)
      check('desktop: Enter on Past chats opens the history popover', openedByEnter)
      await desktop.page.keyboard.press('Escape')
      const closedByEsc = await heading.waitFor({ state: 'hidden', timeout: 4000 }).then(() => true).catch(() => false)
      const focusKept = await pastBtn.evaluate((el) => el === document.activeElement)
      check('desktop: Esc closes the Past chats popover and keeps focus on its trigger', closedByEsc && focusKept, `closed=${closedByEsc} focus=${focusKept}`)

      const row = dock.locator('li', { hasText: DESKTOP_TITLE }).first()
      const more = row.getByRole('button', { name: new RegExp(`^More for .${escapeRegExp(DESKTOP_TITLE)}.$`) })
      const menu = desktop.page.getByRole('menu')

      await pastBtn.click()
      await heading.waitFor({ state: 'visible', timeout: 8000 })
      await row.waitFor({ state: 'visible', timeout: 8000 })
      await row.hover()
      await more.click()
      await menu.waitFor({ state: 'visible', timeout: 8000 })
      const labels = (await menu.getByRole('menuitem').allInnerTexts()).map((t) => t.trim())
      check('desktop: row ⋯ opens the UiMenu popover with Rename', labels.includes('Rename'), labels.join(','))
      await desktop.page.mouse.click(360, 400)
      const menuClosed = await menu.waitFor({ state: 'detached', timeout: 4000 }).then(() => true).catch(() => false)
      check('desktop: clicking outside closes the row ⋯ popover', menuClosed)

      await pastBtn.click()
      await heading.waitFor({ state: 'visible', timeout: 8000 })
      await row.waitFor({ state: 'visible', timeout: 8000 })
      await row.hover()
      await more.click()
      await menu.waitFor({ state: 'visible', timeout: 8000 })
      await menu.getByRole('menuitem', { name: 'Rename', exact: true }).click()
      const inlineInput = dock.getByRole('textbox', { name: 'Chat name' })
      const inlineAppeared = await inlineInput.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false)
      const inlineFocused = inlineAppeared ? await inlineInput.evaluate((el) => el === document.activeElement) : false
      check('desktop: row ⋯ → Rename turns the row into a focused inline field', inlineAppeared && inlineFocused, `appeared=${inlineAppeared} focused=${inlineFocused}`)
      if (inlineAppeared) {
        await inlineInput.fill('DEV-112 desktop renamed')
        await inlineInput.press('Enter')
        const saved = await until(async () => ((await api('GET', '/companion/ask/threads')).json?.data ?? []).some((t) => t.title === 'DEV-112 desktop renamed'), 10_000)
        check('desktop: the inline rename is saved', Boolean(saved))
      }
    } catch (error) {
      sectionFail('desktop Past chats popover', error)
    }

    /* -- 1100x800 drawer: a role=dialog that contains the head still closes the popover on a click away */
    let drawerCtx
    try {
      drawerCtx = await newContext({ width: 1100, height: 800 })
      await login(drawerCtx.page)
      await drawerCtx.page.goto(`${base}/app/calendar`)
      const trigger = drawerCtx.page.getByRole('button', { name: 'Ask Bili' }).last()
      await trigger.waitFor({ state: 'visible', timeout: 10_000 })
      await trigger.click()
      const drawer = drawerCtx.page.getByRole('dialog', { name: 'Ask Bili' })
      await drawer.waitFor({ state: 'visible', timeout: 8000 })
      const headInDrawer = await drawer.getByRole('button', { name: 'Past chats', exact: true }).count()
      check('1100x800: the companion opens as a role=dialog drawer with the head inside', (await drawer.getAttribute('role')) === 'dialog' && headInDrawer === 1, `role=dialog head=${headInDrawer}`)

      const drawerPast = drawer.getByRole('button', { name: 'Past chats', exact: true })
      const drawerHeading = drawer.getByText('Past chats', { exact: true })
      await drawerPast.click()
      await drawerHeading.waitFor({ state: 'visible', timeout: 8000 })
      check('1100x800: Past chats opens the popover inside the drawer', await drawerHeading.isVisible())
      // Left side of the drawer body, below the popover: inside the role=dialog, outside the head.
      await drawerCtx.page.mouse.click(700, 640)
      const drawerPopoverClosed = await drawerHeading.waitFor({ state: 'hidden', timeout: 4000 }).then(() => true).catch(() => false)
      const drawerStayed = await drawer.isVisible()
      check('1100x800: pressing the drawer body outside the popover closes Past chats and keeps the drawer open', drawerPopoverClosed && drawerStayed, `closed=${drawerPopoverClosed} drawer=${drawerStayed}`)
    } catch (error) {
      sectionFail('1100x800 drawer', error)
    }

    await desktop.context.close().catch(() => undefined)
    await phone.context.close().catch(() => undefined)
    await drawerCtx?.context.close().catch(() => undefined)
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
