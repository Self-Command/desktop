// Browser end-to-end check of the secondary write paths under DEV-90 storage failures (DEV-108 / AC-DATA-08):
// page autosave, whiteboard autosave, API keys and the Account display name. Runs the built web host with the
// built SPA and intercepts write endpoints with the contract's `{ code, message, hint, retryable }` bodies, so
// the storage failures are deterministic without filling a disk.
//
// Prerequisites (same as the other M4 web e2e scripts):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-m4b-storage-paths.mjs
// Env: M4B_STORAGE_EVIDENCE_DIR (optional) for screenshots. Under CI=true or BILIMIND_E2E_STRICT=1 a skipped
// browser run fails instead of passing.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const repoDir = resolve(webDir, '..', '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')
const evidenceDir = process.env.M4B_STORAGE_EVIDENCE_DIR || ''
const PASSWORD = 'Storage paths 2026!'
const dir = mkdtempSync(join(tmpdir(), 'bm-web-storage-'))
const dataDir = join(dir, 'data')

const requireFromCompanion = createRequire(join(webDir, '..', 'companion', 'package.json'))
let chromium
try {
  ;({ chromium } = requireFromCompanion('playwright-core'))
} catch (error) {
  console.log(`SKIP playwright-core is not installed: ${error instanceof Error ? error.message : error}`)
  process.exit(process.env.BILIMIND_E2E_STRICT === '1' || process.env.CI === 'true' ? 1 : 0)
}

const STORAGE_FULL = {
  code: 'storage_full',
  message: 'There is no space left on the server to write this. Nothing was saved.',
  hint: 'Free disk space on the server, then try again.',
  retryable: true,
}
const STORAGE_CORRUPT = {
  code: 'storage_corrupt',
  message: 'The database file is damaged and cannot be read.',
  hint: 'Restore a backup (Settings → Restore, or the restore runbook). Do not keep writing to this data folder.',
  retryable: false,
}
const PLAIN_500 = { message: 'Something went wrong on this computer.' }
// A valid 1x1 PNG, so the chat composer accepts the file.
const PNG_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

let failed = 0
function check(name, ok, extra = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? `  ${extra}` : ''}`)
}
function shot(page, name) {
  if (!evidenceDir) return Promise.resolve()
  try { mkdirSync(evidenceDir, { recursive: true }) } catch { /* best effort */ }
  return page.screenshot({ path: join(evidenceDir, `${name}.png`), animations: 'disabled' }).catch(() => undefined)
}

let host = null
let browser = null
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

async function launchBrowser() {
  const errors = []
  for (const options of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) {
    try { return await chromium.launch({ headless: true, ...options }) } catch (error) { errors.push(`${options.channel ?? 'chromium'}: ${error instanceof Error ? error.message.split('\n')[0] : error}`) }
  }
  console.log(`SKIP no browser could be launched (${errors.join(' | ')})`)
  return null
}

try {
  host = await startHost()
  browser = await launchBrowser()
  if (!browser) {
    if (process.env.BILIMIND_E2E_STRICT === '1' || process.env.CI === 'true') process.exit(1)
    process.exit(0)
  }
  const base = host.base
  const signIn = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: PASSWORD }),
  })
  const token = (await signIn.json()).token
  const api = async (method, path, body) => {
    const res = await fetch(`${base}/api${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    let json = null
    try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
    return { status: res.status, json, text }
  }
  const post = async (path, body) => {
    const res = await api('POST', path, body)
    if (res.status >= 300) throw new Error(`POST ${path} -> ${res.status} ${res.text.slice(0, 200)}`)
    return res.json.data
  }

  for (const provider of ['deepseek', 'openrouter']) {
    await post('/credentials', { provider, key: `sk-${'a'.repeat(24)}` })
  }
  const boot = (await api('GET', '/companion/bootstrap')).json.data
  const welcome = boot.items.find((i) => i.kind === 'page' && i.title === 'Welcome to BiliMind')
  const board = boot.items.find((i) => i.kind === 'board' && i.title === 'How learning sticks')
  const subject = boot.subjects[0]
  if (!welcome || !board || !subject) throw new Error('the host did not seed the sample course, page and board')
  const corruptPageId = crypto.randomUUID()
  await post('/companion/items', { id: corruptPageId, kind: 'page', title: 'Storage probe page', subject_id: subject.id, source: 'made', preview: '' })
  const activeBefore = ((await api('GET', '/credentials')).json.data.find((c) => c.active) ?? {}).id

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
  await context.addCookies([{ name: 'bilimind_token', value: token, url: base }])
  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(String(error)))

  const textShown = (text, timeout = 8000) => page.getByText(text, { exact: false }).first().waitFor({ timeout }).then(() => true).catch(() => false)
  const bodyText = () => page.locator('body').innerText()
  const section = async (name, fn) => {
    try { await fn() } catch (error) {
      failed++
      console.log(`FAIL [${name}] threw: ${error instanceof Error ? (error.stack || error.message).split('\n').slice(0, 3).join(' | ') : String(error)}`)
    }
  }
  const routeWrite = (pattern, method, status, body) => page.route(pattern, (route) => route.request().method() === method
    ? route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    : route.continue())

  await section('api-keys', async () => {
    await page.goto(`${base}/app/settings?section=keys`)
    await page.getByRole('heading', { level: 2, name: 'API keys' }).waitFor({ timeout: 20_000 })

    // Save a key: the form alert shows the storage message and hint.
    await routeWrite('**/api/credentials', 'POST', 507, STORAGE_FULL)
    await page.getByRole('button', { name: /Paste your own key/ }).click()
    await page.locator('#cred-key').fill(`sk-${'b'.repeat(24)}`)
    await page.getByRole('button', { name: 'Save key' }).click()
    await textShown(STORAGE_FULL.hint)
    const alertText = await page.locator('[role=alert]').first().innerText().catch(() => '')
    check('API key save shows the storage message and hint', alertText.includes(STORAGE_FULL.message) && alertText.includes(STORAGE_FULL.hint), alertText.trim().slice(0, 120))
    check('API key save leaves the list unchanged', (await api('GET', '/credentials')).json.data.length === 2)
    await shot(page, 'storage-paths-api-key-save')
    await page.unroute('**/api/credentials')
    await page.getByRole('button', { name: 'Cancel' }).click()

    // Activate a key: the toast shows the storage message and hint, and the active key does not change.
    await routeWrite('**/api/credentials/*/activate', 'POST', 507, STORAGE_FULL)
    await page.getByRole('button', { name: 'Use this key' }).first().click()
    const activateShown = await textShown(STORAGE_FULL.hint)
    const activateBody = await bodyText()
    check('API key activate shows the storage message and hint', activateShown && activateBody.includes(STORAGE_FULL.message) && activateBody.includes(STORAGE_FULL.hint))
    check('API key activate does not switch the active key', ((await api('GET', '/credentials')).json.data.find((c) => c.active) ?? {}).id === activeBefore)
    await shot(page, 'storage-paths-api-key-activate')
    await page.unroute('**/api/credentials/*/activate')
    await page.getByRole('button', { name: 'Dismiss' }).click()
    await page.getByText(STORAGE_FULL.hint).waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)

    // Activate under a plain 500: the existing fallback copy is kept.
    await routeWrite('**/api/credentials/*/activate', 'POST', 500, PLAIN_500)
    await page.getByRole('button', { name: 'Use this key' }).first().click()
    const fallbackShown = await textShown('Could not switch to that key. Try again.')
    const fallbackBody = await bodyText()
    check('API key activate keeps the fallback copy for a plain 500', fallbackShown && !fallbackBody.includes(STORAGE_FULL.hint), `shown=${fallbackShown} hintStill=${fallbackBody.includes(STORAGE_FULL.hint)}`)
    await page.unroute('**/api/credentials/*/activate')
    await page.getByRole('button', { name: 'Dismiss' }).click({ timeout: 2000 }).catch(() => undefined)
    await page.getByText('Could not switch to that key. Try again.').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)

    // Remove a key: the toast shows the storage message and hint, and the key stays in the list.
    await routeWrite('**/api/credentials/*', 'DELETE', 507, STORAGE_FULL)
    await page.locator('li').filter({ hasText: 'ends in' }).last().getByRole('button', { name: /More actions/i }).click()
    await page.getByRole('menuitem', { name: 'Remove key' }).click()
    const removeShown = await textShown(STORAGE_FULL.hint)
    const removeBody = await bodyText()
    check('API key remove shows the storage message and hint', removeShown && removeBody.includes(STORAGE_FULL.message) && removeBody.includes(STORAGE_FULL.hint), `shown=${removeShown}`)
    check('API key remove keeps both keys', (await api('GET', '/credentials')).json.data.length === 2)
    await page.unroute('**/api/credentials/*')
  })

  await section('page-autosave', async () => {
    let attempts = 0
    await page.route('**/api/companion/items/*/updates', (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      attempts++
      return route.fulfill({ status: 507, contentType: 'application/json', body: JSON.stringify(STORAGE_FULL) })
    })
    await page.goto(`${base}/app/notes/${welcome.id}`)
    await page.getByText('BiliMind is where you learn anything').first().waitFor({ timeout: 20_000 })
    const editor = page.locator('.ProseMirror').first()
    await editor.click()
    await page.keyboard.type(' storage fault probe')

    const notSaved = await page.locator('.pg-status').filter({ hasText: 'Not saved' }).waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
    const hintShown = await textShown(STORAGE_FULL.hint)
    const body = await bodyText()
    const status = (await page.locator('.pg-status').first().innerText().catch(() => '')).trim()
    check('page autosave storage failure shows Not saved with the server message and hint', notSaved && hintShown && body.includes(STORAGE_FULL.message) && body.includes(STORAGE_FULL.hint), `attempts=${attempts} status=${status}`)
    check('page autosave storage failure never claims offline or saved', status !== 'Saved' && !body.includes('Offline, kept on this device'))
    await shot(page, 'storage-paths-page-autosave')

    // Recovery: the retryable failure retries on its own and clears the warning once the write lands.
    await page.unroute('**/api/companion/items/*/updates')
    const recovered = await page.waitForFunction(() => document.querySelector('.pg-status')?.textContent?.trim() === 'Saved', { timeout: 10_000 }).then(() => true).catch(() => false)
    await page.waitForTimeout(400)
    const afterRecovery = await bodyText()
    check('page autosave retries a retryable storage failure and recovers', recovered && !afterRecovery.includes(STORAGE_FULL.hint), `attempts=${attempts}`)

    // A plain 500 keeps the existing offline copy and is not treated as a storage failure.
    await routeWrite('**/api/companion/items/*/updates', 'POST', 500, PLAIN_500)
    await editor.click()
    await page.keyboard.type(' plain fallback probe')
    const offlineShown = await page.locator('.pg-status').filter({ hasText: 'Offline, kept on this device' }).waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
    const offlineBody = await bodyText()
    check('page autosave keeps the offline copy for a plain 500', offlineShown && !offlineBody.includes(STORAGE_FULL.hint))
    await page.unroute('**/api/companion/items/*/updates')
    await page.waitForFunction(() => document.querySelector('.pg-status')?.textContent?.trim() === 'Saved', { timeout: 10_000 }).catch(() => undefined)
  })

  await section('page-autosave-corrupt', async () => {
    let attempts = 0
    await page.route('**/api/companion/items/*/updates', (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      attempts++
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify(STORAGE_CORRUPT) })
    })
    await page.goto(`${base}/app/notes/${corruptPageId}`)
    await page.locator('.ProseMirror').first().waitFor({ timeout: 20_000 })
    await page.locator('.ProseMirror').first().click()
    await page.keyboard.type(' corrupt probe')
    const notSaved = await page.locator('.pg-status').filter({ hasText: 'Not saved' }).waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
    const hintShown = await textShown(STORAGE_CORRUPT.hint)
    check('corrupt storage failure shows Not saved with the recovery hint', notSaved && hintShown)
    await page.waitForTimeout(3500)
    const attemptsAfterWait = attempts
    await page.keyboard.type(' more')
    await page.waitForTimeout(1500)
    const status = (await page.locator('.pg-status').first().innerText().catch(() => '')).trim()
    check('storage_corrupt stops retrying writes (no loop, no further pushes)', attempts === 1 && attemptsAfterWait === 1 && status === 'Not saved', `attempts=${attempts}`)
    await shot(page, 'storage-paths-page-corrupt')
    await page.unroute('**/api/companion/items/*/updates')
  })

  await section('board-autosave', async () => {
    let attempts = 0
    await page.route('**/api/companion/items/*/updates', (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      attempts++
      return route.fulfill({ status: 507, contentType: 'application/json', body: JSON.stringify(STORAGE_FULL) })
    })
    await page.goto(`${base}/app/b/${board.id}`)
    const renameButton = page.locator('header button[title="Rename"]:visible').first()
    await renameButton.waitFor({ timeout: 20_000 })
    await renameButton.click()
    const input = page.locator('header input[type="text"]:visible').first()
    await input.waitFor({ timeout: 8000 })
    await input.fill('Storage board probe')
    await input.press('Enter')

    const toastShown = await textShown("This whiteboard wasn't saved", 10_000)
    const hintShown = await textShown(STORAGE_FULL.hint)
    const body = await bodyText()
    const status = (await page.locator('header [role=status]').first().innerText().catch(() => '')).trim()
    check('whiteboard autosave storage failure shows Not saved with the server message and hint', toastShown && hintShown && body.includes(STORAGE_FULL.message) && body.includes(STORAGE_FULL.hint), `attempts=${attempts} status=${status}`)
    check('whiteboard autosave storage failure never claims saved on this device', status === 'Not saved' && !body.includes('Saved on this device'))
    await shot(page, 'storage-paths-board-autosave')

    // Back online: the retryable failure pushes again and clears the warning.
    await page.unroute('**/api/companion/items/*/updates')
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    const recovered = await page.waitForFunction(() => document.querySelector('header [role=status]')?.textContent?.trim() === 'Saved', { timeout: 10_000 }).then(() => true).catch(() => false)
    await page.waitForTimeout(400)
    const afterRecovery = await bodyText()
    check('whiteboard autosave recovers when the storage works again', recovered && !afterRecovery.includes(STORAGE_FULL.hint), `attempts=${attempts}`)
  })

  await section('chat-attachment', async () => {
    const name = 'chat-storage-fault.png'
    await routeWrite('**/api/companion/items/upload', 'POST', 507, STORAGE_FULL)
    await page.goto(`${base}/app/chat`)
    await page.getByRole('heading', { name: 'What should we learn?' }).waitFor({ timeout: 20_000 })
    await page.locator('input[type="file"]').first().setInputFiles({ name, mimeType: 'image/png', buffer: PNG_BYTES })
    const hintShown = await textShown(STORAGE_FULL.hint, 10_000)
    const body = await bodyText()
    const chip = page.locator('.ac-pop').filter({ hasText: name }).first()
    const chipTitle = (await chip.getAttribute('title').catch(() => '')) ?? ''
    check('chat attachment upload shows the storage message and hint', hintShown && body.includes(STORAGE_FULL.message) && body.includes(STORAGE_FULL.hint), `chip=${chipTitle.slice(0, 120)}`)
    check('chat attachment chip title carries the message and hint', chipTitle.includes(STORAGE_FULL.message) && chipTitle.includes(STORAGE_FULL.hint))
    const items = (await api('GET', '/companion/bootstrap')).json.data.items
    check('chat attachment upload creates no item row', !items.some((i) => i.title === name))
    await shot(page, 'storage-paths-chat-attachment')
    await page.unroute('**/api/companion/items/upload')
  })

  await section('language-switch', async () => {
    await page.goto(`${base}/app/settings?section=preferences`)
    const language = page.locator('select').filter({ has: page.locator('option[value="en"]') }).first()
    await language.waitFor({ timeout: 20_000 })
    await routeWrite('**/api/auth/profile', 'PATCH', 507, STORAGE_FULL)
    await language.selectOption('ru')
    const hintShown = await textShown(STORAGE_FULL.hint, 10_000)
    const body = await bodyText()
    check('language switch shows the storage message and hint', hintShown && body.includes(STORAGE_FULL.message) && body.includes(STORAGE_FULL.hint))
    check('language switch keeps the account locale unchanged on failure', ((await api('GET', '/auth/me')).json.user.locale ?? 'en') === 'en')
    await shot(page, 'storage-paths-language-switch')
    await page.unroute('**/api/auth/profile')
    await language.selectOption('en')
    const restored = await page.getByLabel('Language').waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
    check('language switch restores the English interface after the failure', restored)
  })

  await section('i18n-status-copy', async () => {
    await page.goto(`${base}/app/settings?section=preferences`)
    const language = page.locator('select').filter({ has: page.locator('option[value="en"]') }).first()
    await language.waitFor({ timeout: 20_000 })
    await language.selectOption('ru')
    const russian = await page.getByLabel('Язык').waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
    await page.route('**/api/companion/items/*/updates', (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      return route.fulfill({ status: 507, contentType: 'application/json', body: JSON.stringify(STORAGE_FULL) })
    })
    await page.goto(`${base}/app/notes/${welcome.id}`)
    await page.locator('.ProseMirror').first().waitFor({ timeout: 20_000 })
    await page.locator('.ProseMirror').first().click()
    await page.keyboard.type(' storage i18n probe')
    const statusShown = await page.locator('.pg-status').filter({ hasText: 'Не сохранено' }).waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
    const toastShown = await textShown('Эта страница не сохранилась', 10_000)
    const body = await bodyText()
    check('non-English locale shows the translated page status and failure toast', russian && statusShown && toastShown && body.includes(STORAGE_FULL.hint), `status=${statusShown} toast=${toastShown}`)
    await shot(page, 'storage-paths-i18n-status')
    await page.unroute('**/api/companion/items/*/updates')
    await page.goto(`${base}/app/settings?section=preferences`)
    const back = page.locator('select').filter({ has: page.locator('option[value="en"]') }).first()
    await back.waitFor({ timeout: 20_000 })
    await back.selectOption('en')
    await page.getByLabel('Language').waitFor({ timeout: 10_000 }).catch(() => undefined)
  })

  await section('account-name', async () => {
    await page.goto(`${base}/app/settings?section=account`)
    const nameInput = page.locator('input[autocomplete="name"]')
    await nameInput.waitFor({ timeout: 20_000 })
    await nameInput.fill('Operator Storage')
    await routeWrite('**/api/auth/profile', 'PATCH', 507, STORAGE_FULL)
    await page.getByRole('button', { name: /^Save$/ }).click()
    const hintShown = await textShown(STORAGE_FULL.hint)
    const body = await bodyText()
    check('Account name save shows the storage message and hint', hintShown && body.includes(STORAGE_FULL.message) && body.includes(STORAGE_FULL.hint))
    const me = (await api('GET', '/auth/me')).json.user
    check('Account name stays unchanged after the refused save', me.name === 'Operator', me.name)
    await page.unroute('**/api/auth/profile')
  })

  await section('page-errors', async () => {
    check('no uncaught page errors during the run', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '))
  })
  await context.close()
} catch (error) {
  failed++
  console.log(`FAIL run threw: ${error instanceof Error ? error.stack : String(error)}`)
} finally {
  if (browser) await Promise.race([browser.close().catch(() => undefined), new Promise((r) => setTimeout(r, 5000))])
  if (host?.child && host.child.exitCode === null) {
    await new Promise((done) => {
      host.child.once('exit', done)
      host.child.kill('SIGTERM')
      setTimeout(() => { if (host.child.exitCode === null) host.child.kill('SIGKILL') }, 3000).unref()
      setTimeout(done, 5000).unref()
    })
  }
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* temp dir */ }
}
console.log(`e2e-m4b-storage-paths: ${failed === 0 ? 'all checks passed' : `${failed} check(s) failed`}`)
process.exit(failed === 0 ? 0 : 1)
