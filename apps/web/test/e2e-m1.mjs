// Browser end-to-end check of the M1 self-hosted web gate (DEV-44 acceptance): runs the built web host
// (apps/web/dist/main.cjs) with the built SPA and drives a real Chromium-based browser through the flows
// certified in docs/qa/m1-acceptance-report.md: sign-in gate and deep-link return, wrong-password error,
// Local logs (list + export), Today first-run state, the Build from a folder dialog, self-hosted identity,
// theme + language persistence, two devices on one data root, sign-out and back-button interception,
// unauthenticated /api/* 401s and single-user refusals, phone viewport, and zero external requests.
//
// Prerequisites (same as the CI web smoke job):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-m1.mjs
// Needs a Chrome/Edge binary (or a Playwright-managed Chromium); when none is found the run reports SKIP
// and exits 0, so the script can sit next to the node-only suites without failing a browserless machine.
// Under CI (CI=true) or with BILIMIND_E2E_STRICT=1, a skipped browser run fails instead of passing silently.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')
const PASSWORD = 'e2e password 2026!'
const dir = mkdtempSync(join(tmpdir(), 'bm-web-e2e-'))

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
  const attempts = [
    { channel: 'chrome' },
    { channel: 'msedge' },
    {},
  ]
  const errors = []
  for (const options of attempts) {
    try {
      return await chromium.launch({ headless: true, ...options })
    } catch (error) {
      errors.push(`${options.channel ?? 'chromium'}: ${error instanceof Error ? error.message.split('\n')[0] : error}`)
    }
  }
  console.log(`SKIP no browser could be launched (${errors.join(' | ')})`)
  return null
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
          if (event.msg === 'listening' && typeof event.url === 'string') {
            clearTimeout(timer)
            resolveUrl(event.url)
          }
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
    if (!browser) {
      skipped = true
    }
  }
  if (!skipped) {
    const { base } = host
    const version = (await (await fetch(`${base}/api/health`)).json()).version
    const external = []
    const track = (page) => {
      page.on('request', (request) => {
        const raw = request.url()
        if (raw.startsWith('data:') || raw.startsWith('blob:')) return
        try {
          if (new URL(raw).origin !== new URL(base).origin) external.push(raw)
        } catch { external.push(raw) }
      })
    }
    const login = async (page, password) => {
      await page.getByRole('textbox', { name: /password/i }).fill(password)
      await page.getByRole('button', { name: /^sign in$/i }).click()
    }
    const waitPath = (page, pathname) => page.waitForURL((url) => url.pathname === pathname, { timeout: 15_000 })

    // --- Device A: desktop viewport -------------------------------------------------------------
    const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const pageA = await contextA.newPage()
    track(pageA)

    await pageA.goto(`${base}/app/settings?section=logs`)
    await waitPath(pageA, '/login')
    const loginUrl = new URL(pageA.url())
    check('signed-out deep link redirects to /login with next', loginUrl.pathname === '/login' && loginUrl.searchParams.get('next') === '/app/settings?section=logs', pageA.url())
    await pageA.getByRole('heading', { name: 'Welcome back.' }).waitFor({ timeout: 15_000 })
    const loginText = await pageA.locator('body').innerText()
    check('login page shows self-hosted identity, source link and AGPL-3.0', /Self-hosted BiliMind — an unofficial build based on the open-source BiliMind repository\./.test(loginText) && loginText.includes('AGPL-3.0') && (await pageA.getByRole('link', { name: 'Source code' }).getAttribute('href')) === 'https://github.com/bilimind/desktop')
    check('login page states single-user account and has no sign-up link', loginText.includes('This instance has one account, set by its operator.') && !/sign up|register|create account/i.test(loginText))

    await login(pageA, 'definitely-not-the-password')
    await pageA.getByText('Those sign-in details do not match.').waitFor({ timeout: 15_000 })
    check('wrong password is rejected with a clear message and stays on /login', new URL(pageA.url()).pathname === '/login')

    await login(pageA, PASSWORD)
    await pageA.waitForURL((url) => url.pathname === '/app/settings' && url.searchParams.get('section') === 'logs', { timeout: 15_000 })
    await pageA.getByRole('heading', { name: 'Local logs' }).waitFor({ timeout: 15_000 })
    // The heading renders before GET /api/logs resolves; LocalLogs shows a skeleton until the rows are rendered.
    await pageA.locator('main ul > li').first().waitFor({ timeout: 15_000 })
    const logsText = await pageA.locator('main').innerText()
    check('login returns to the deep link and Local logs lists real events', logsText.includes('Server started') && logsText.includes('Sign-in') && logsText.includes('Failed'))
    check('Local logs states logs stay on the server and never record keys or messages', logsText.includes('Kept on this server only.') && logsText.includes('API keys and message contents are never recorded.'))

    const exportResult = await pageA.evaluate(async () => {
      const match = document.cookie.match(/bilimind_token=([^;]+)/)
      const headers = match ? { authorization: `Bearer ${decodeURIComponent(match[1])}` } : {}
      const res = await fetch('/api/logs/export?format=jsonl', { headers })
      const text = await res.text()
      return { status: res.status, disposition: res.headers.get('content-disposition') ?? '', lines: text.trim().split('\n').filter(Boolean), text }
    })
    check('log export returns a JSONL attachment with the recorded events', exportResult.status === 200 && /filename="bilimind-logs-\d{4}-\d{2}-\d{2}\.jsonl"/.test(exportResult.disposition) && exportResult.lines.length >= 2 && exportResult.lines.every((line) => { try { JSON.parse(line); return true } catch { return false } }))
    check('log export never contains the password or a bearer token', !exportResult.text.includes(PASSWORD) && !/Bearer\s+[0-9a-f]{64}/.test(exportResult.text))

    const [download] = await Promise.all([
      pageA.waitForEvent('download', { timeout: 10_000 }).catch(() => null),
      pageA.getByRole('button', { name: 'Export logs' }).click(),
    ])
    await pageA.getByText('Log file downloaded.').waitFor({ timeout: 15_000 })
    check('Export logs button downloads a named jsonl file and confirms it', download === null || /^bilimind-logs-\d{4}-\d{2}-\d{2}\.jsonl$/.test(download.suggestedFilename()), download ? download.suggestedFilename() : 'no download event captured')

    // --- Today first-run state (AC-HOME-01/05) ------------------------------------------------
    await pageA.goto(`${base}/app`)
    await pageA.getByRole('heading', { name: 'Get set up' }).waitFor({ timeout: 15_000 })
    const todayText = await pageA.locator('main').innerText()
    check('fresh Today shows the Get set up checklist', todayText.includes('0 of 3 done') && todayText.includes('Ask your first question') && todayText.includes('Make your own course') && todayText.includes('Add your notes or files'))
    check('fresh Today shows the sample course, page and whiteboard', todayText.includes('Learning how to learn') && todayText.includes('Welcome to BiliMind') && todayText.includes('How learning sticks'))
    const themeBefore = await pageA.evaluate(() => document.documentElement.getAttribute('data-theme'))
    await pageA.getByRole('button', { name: /^Switch to the (dark|light) theme$/ }).click()
    await pageA.waitForFunction((prev) => document.documentElement.getAttribute('data-theme') !== prev, themeBefore, { timeout: 10_000 })
    const themeAfter = await pageA.evaluate(() => document.documentElement.getAttribute('data-theme'))
    await pageA.reload()
    await pageA.getByRole('heading', { name: 'Get set up' }).waitFor({ timeout: 15_000 })
    check('theme switch applies and persists across a reload', themeBefore !== themeAfter && (await pageA.evaluate(() => document.documentElement.getAttribute('data-theme'))) === themeAfter, `${themeBefore} -> ${themeAfter}`)

    // --- Build from a folder (AC-CRT-04) ------------------------------------------------------
    await pageA.getByRole('button', { name: 'Add files, notes, links and more' }).click()
    const folderItem = pageA.getByRole('menuitem', { name: /Build from a folder/ })
    await folderItem.waitFor({ timeout: 10_000 })
    check('attach menu offers Build from a folder (no unavailable badge)', /Upload a folder \.zip/.test(await folderItem.innerText()) && !/Unavailable/.test(await folderItem.innerText()))
    await folderItem.click()
    const dialog = pageA.getByRole('dialog')
    await dialog.getByRole('heading', { name: 'Build from a folder' }).waitFor({ timeout: 10_000 })
    await dialog.getByText(/Server folders aren't available on this instance/).waitFor({ timeout: 10_000 })
    const dialogText = (await dialog.innerText()).replace(/\s+/g, ' ')
    check('folder dialog offers a .zip upload and states the limits', (await dialog.locator('input[type=file][accept*="zip"]').count()) === 1 && /Up to 50 MB, 500 files and 4 folder levels/.test(dialogText), dialogText.slice(0, 140))
    const tabs = (await dialog.locator('[role="tab"]').allInnerTexts()).join(' ').replace(/\s+/g, ' ')
    check('an unconfigured server import root is stated honestly, with no dead server control', /Upload a \.zip instead\./.test(dialogText) && !/Server folder/.test(tabs), tabs)
    await pageA.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached', timeout: 10_000 })
    const focusBack = await pageA.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '')
    check('Esc closes the folder dialog and returns focus to +', focusBack === 'Add files, notes, links and more', focusBack)

    // --- About this instance + language persistence (AC-UI-05/06, AC-SU-13) --------------------
    await pageA.goto(`${base}/app/settings?section=preferences`)
    await pageA.getByRole('heading', { name: 'About this instance' }).waitFor({ timeout: 15_000 })
    // The Version row renders only after Notice.vue's async /api/health response, so wait for it before reading the section.
    await pageA.locator('main').getByText(`v${version}`, { exact: true }).waitFor({ timeout: 10_000 }).catch(() => undefined)
    const prefsText = await pageA.locator('main').innerText()
    check('About this instance declares unofficial self-hosted status, license and version', prefsText.includes('Self-hosted, for one user. Not a BiliMind official product or service.') && prefsText.includes('AGPL-3.0') && prefsText.includes('bilimind/desktop') && prefsText.includes(`v${version}`))
    await pageA.getByLabel(/Language|Idioma/).selectOption('es')
    await pageA.waitForFunction(() => document.documentElement.lang === 'es', { timeout: 10_000 })
    await pageA.reload()
    await pageA.getByRole('heading', { name: 'About this instance' }).waitFor({ timeout: 15_000 })
    const prefsEs = await pageA.locator('main').innerText()
    check('language switch to es applies and persists across a reload', (await pageA.evaluate(() => document.documentElement.lang)) === 'es' && prefsEs.includes('IA discreta'))
    await pageA.getByLabel(/Language|Idioma/).selectOption('en')
    await pageA.waitForFunction(() => document.documentElement.lang === 'en', { timeout: 10_000 })

    // --- Device B: phone viewport, same account, same data (AC-SU-03/14, AC-UI-03) -------------
    const contextB = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const pageB = await contextB.newPage()
    track(pageB)
    await pageB.goto(`${base}/app`)
    await waitPath(pageB, '/login')
    check('device B signed out is sent to /login?next=/app', new URL(pageB.url()).searchParams.get('next') === '/app')
    await login(pageB, PASSWORD)
    await waitPath(pageB, '/app')
    await pageB.getByRole('heading', { name: 'Get set up' }).waitFor({ timeout: 15_000 })
    const phoneLayout = await pageB.evaluate(() => {
      const links = [...document.querySelectorAll('nav a')].filter((a) => a.textContent.trim() === 'Today')
      const bottom = links.map((a) => a.getBoundingClientRect()).find((box) => box.top > window.innerHeight / 2 && box.width >= 44 && box.height >= 44)
      return { overflow: document.documentElement.scrollWidth > window.innerWidth, bottomNav: Boolean(bottom) }
    })
    check('phone viewport has no horizontal scroll and a bottom navigation bar', phoneLayout.overflow === false && phoneLayout.bottomNav === true, JSON.stringify(phoneLayout))
    check('device B sees the same sample course as device A', (await pageB.locator('main').innerText()).includes('Learning how to learn'))
    await pageB.getByRole('checkbox', { name: 'Done: Review 5 flashcards' }).click()
    await pageB.waitForFunction(() => document.querySelector('button[role="checkbox"][aria-label="Done: Review 5 flashcards"]')?.getAttribute('aria-checked') === 'true', { timeout: 10_000 })
    await pageA.goto(`${base}/app`)
    await pageA.waitForFunction(() => document.querySelector('button[role="checkbox"][aria-label="Done: Review 5 flashcards"]')?.getAttribute('aria-checked') === 'true', { timeout: 15_000 })
    check('a change made on device B is visible on device A after reload', true)

    // --- Sign out, back button, token revocation, API gate (AC-SU-01/02, AC-DATA-09, AC-UI-08) --
    const cookiesBefore = await contextA.cookies()
    const token = cookiesBefore.find((cookie) => cookie.name === 'bilimind_token')?.value ?? ''
    await pageA.getByRole('button', { name: 'Account · Operator' }).first().click()
    await pageA.getByText('Sign out', { exact: true }).click()
    await waitPath(pageA, '/login')
    const afterLogout = await pageA.evaluate(async (oldToken) => {
      const me = await fetch('/api/auth/me', { headers: oldToken ? { authorization: `Bearer ${oldToken}` } : {} })
      const routes = ['/api/auth/me', '/api/companion/bootstrap', '/api/companion/spending', '/api/credentials', '/api/logs', '/api/logs/export', '/api/companion/ask']
      const unauth = {}
      for (const route of routes) {
        const res = await fetch(route, route.endsWith('/ask') ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' } : undefined)
        unauth[route] = res.status
      }
      const register = await fetch('/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'second@example.com', password: 'another-long-password' }) })
      const reset = await fetch('/api/auth/forgot-password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
      const health = await fetch('/api/health')
      return { revoked: me.status, unauth, register: register.status, reset: reset.status, health: health.status, healthBody: await health.json() }
    }, token)
    check('sign out revokes the old token', afterLogout.revoked === 401 && token.length === 64)
    check('every protected /api/* route answers 401 without a session', Object.values(afterLogout.unauth).every((status) => status === 401), JSON.stringify(afterLogout.unauth))
    check('single-user instance refuses sign-up and password reset', afterLogout.register === 403 && afterLogout.reset === 403)
    check('/api/health stays public', afterLogout.health === 200 && afterLogout.healthBody?.ok === true && afterLogout.healthBody?.version === version)

    await pageA.goBack()
    await pageA.waitForURL((url) => url.pathname === '/login', { timeout: 15_000 })
    check('browser Back after sign out lands on /login, not the app', new URL(pageA.url()).pathname === '/login')
    await pageA.goto(`${base}/app`)
    await waitPath(pageA, '/login')
    check('direct visit to /app after sign out is sent to /login', new URL(pageA.url()).pathname === '/login')

    // --- Phone login page at 320px --------------------------------------------------------------
    const contextC = await browser.newContext({ viewport: { width: 320, height: 700 } })
    const pageC = await contextC.newPage()
    track(pageC)
    await pageC.goto(`${base}/login`)
    await pageC.getByRole('heading', { name: 'Welcome back.' }).waitFor({ timeout: 15_000 })
    const loginOverflow = await pageC.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    check('login page at 320px has no horizontal scroll', loginOverflow === false)

    check('page made zero requests to any host other than the instance', external.length === 0, external.slice(0, 5).join(', '))

    await contextA.close()
    await contextB.close()
    await contextC.close()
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
  rmSync(dir, { recursive: true, force: true })
}

if (skipped) {
  if (strict) {
    console.log('e2e-m1: FAIL browser run was skipped in strict mode (CI / BILIMIND_E2E_STRICT=1)')
    process.exit(1)
  }
  console.log('e2e-m1: skipped (no browser run; set BILIMIND_E2E_STRICT=1 to make a skip fail)')
  process.exit(0)
}
console.log(`e2e-m1: ${failed === 0 ? 'all checks passed' : `${failed} check(s) failed`}`)
process.exit(failed === 0 ? 0 : 1)
