// Browser end-to-end check of the M4 acceptance B slice (DEV-87): exports, backup/restore entry points, settings
// and data reliability (AC-EXP-01..09, AC-SET-01/02/05..12, AC-HOST-03/04, AC-DATA-04/06/07/08/10) on the built
// self-hosted web host.
//
// Runs the real apps/web/dist/main.cjs with the built SPA and a real Chromium-based browser, against the sample
// content seeded by the host (no AI calls, no spend, no network). The two export-entry guards (calendar .ics and
// offline course page) were promoted to PASS in DEV-106; no XFAIL guards remain.
//
// Prerequisites (same as the CI web smoke job):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-m4b.mjs
// Env: M4B_EVIDENCE_DIR (default docs/qa/m4-b-evidence) for screenshots and downloaded exports; M4B_SCREENSHOTS=0
// to skip them. Under CI (CI=true) or BILIMIND_E2E_STRICT=1, a skipped browser run fails instead of passing.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const repoDir = resolve(webDir, '..', '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')
const evidenceDir = process.env.M4B_EVIDENCE_DIR || join(repoDir, 'docs', 'qa', 'm4-b-evidence')
const exportsDir = join(evidenceDir, 'exports')
const screenshots = process.env.M4B_SCREENSHOTS !== '0'
const PASSWORD = 'e2e password 2026!'
const dir = mkdtempSync(join(tmpdir(), 'bm-web-m4b-'))
// A valid 1x1 PNG, so the browser can preview an upload.
const PNG_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

let failed = 0
let skipped = false
const strict = process.env.BILIMIND_E2E_STRICT === '1' || process.env.CI === 'true'
function check(name, ok, extra = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? `  ${extra}` : ''}`)
}
function shot(page, name, fullPage = false) {
  if (!screenshots) return Promise.resolve()
  try { mkdirSync(evidenceDir, { recursive: true }) } catch { /* evidence is best effort */ }
  return page.screenshot({ path: join(evidenceDir, `${name}.png`), animations: 'disabled', fullPage }).catch(() => undefined)
}

const requireFromCompanion = createRequire(join(webDir, '..', 'companion', 'package.json'))
let chromium
let unzipSync
let strFromU8
try {
  ;({ chromium } = requireFromCompanion('playwright-core'))
  ;({ unzipSync, strFromU8 } = requireFromCompanion('fflate'))
} catch (error) {
  console.log(`SKIP playwright-core / fflate is not installed: ${error instanceof Error ? error.message : error}`)
  skipped = true
}

async function launchBrowser() {
  const attempts = [{ channel: 'chrome' }, { channel: 'msedge' }, {}]
  const errors = []
  for (const options of attempts) {
    try { return await chromium.launch({ headless: true, ...options }) } catch (error) { errors.push(`${options.channel ?? 'chromium'}: ${error instanceof Error ? error.message.split('\n')[0] : error}`) }
  }
  console.log(`SKIP no browser could be launched (${errors.join(' | ')})`)
  return null
}

const dataDir = join(dir, 'data')
let host = null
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

const uuid = () => crypto.randomUUID()
const wire = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, '+00:00')
function localDayKey(offset = 0) {
  const d = new Date()
  const local = new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset)
  return `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`
}

let base = ''
let token = ''
async function api(method, path, { body, tok = token } = {}) {
  const headers = {}
  if (tok) headers.authorization = `Bearer ${tok}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(`${base}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
  return { status: res.status, json, text }
}
const data = (res) => res.json?.data
async function post(path, body) {
  const res = await api('POST', path, { body })
  if (res.status >= 300) throw new Error(`POST ${path} -> ${res.status} ${res.text.slice(0, 200)}`)
  return data(res)
}

let browser
try {
  if (!skipped) {
    host = await startHost()
    browser = await launchBrowser()
    if (!browser) skipped = true
  }
  if (!skipped) {
    base = host.base
    const external = []
    const track = (page) => {
      page.on('request', (request) => {
        const raw = request.url()
        if (raw.startsWith('data:') || raw.startsWith('blob:')) return
        try { if (new URL(raw).origin !== new URL(base).origin) external.push(raw) } catch { external.push(raw) }
      })
    }
    const errorsOnPage = []
    const trackErrors = (page) => { page.on('pageerror', (error) => errorsOnPage.push(String(error))) }
    const login = async (page, pw = PASSWORD) => {
      await page.getByRole('textbox', { name: /password/i }).fill(pw)
      await page.getByRole('button', { name: /^sign in$/i }).click()
    }
    const waitPath = (page, pathname) => page.waitForURL((url) => url.pathname === pathname, { timeout: 20_000 })

    // API session for seeding and assertions.
    const signIn = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })
    token = (await signIn.json()).token
    const boot = await api('GET', '/companion/bootstrap')
    const subject = boot.json.data.subjects.find((s) => s.title === 'Learning how to learn')
    const welcome = boot.json.data.items.find((i) => i.kind === 'page' && i.title === 'Welcome to BiliMind')
    const board = boot.json.data.items.find((i) => i.kind === 'board' && i.title === 'How learning sticks')
    if (!subject || !welcome || !board) throw new Error('the host did not seed the sample course/page/board')
    const PHRASE = 'BiliMind is where you learn anything'
    const courseTitle = subject.title
    const KEY = `sk-${'a'.repeat(24)}`
    const CUSTOM_KEY = 'custom-key-e2e-9f8e7d6c5b4a'

    // Seed the data the exports and the settings have to reflect.
    const seededCred = await api('POST', '/credentials', { body: { provider: 'deepseek', key: KEY } })
    if (seededCred.status !== 201) throw new Error(`seeding the preset key failed: ${seededCred.status} ${seededCred.text.slice(0, 120)}`)
    // Same defaults as the host, written to config/config.json so a full backup carries settings too.
    const seededCaps = await api('PUT', '/companion/spending/caps', { body: { run_usd: 1, day_usd: 2 } })
    if (seededCaps.status !== 200) throw new Error(`seeding the spending caps failed: ${seededCaps.status} ${seededCaps.text.slice(0, 120)}`)
    await post('/companion/deadlines', { subject_id: subject.id, kind: 'quiz', title: 'M4 Quiz', due_at: wire(Date.now() + 86_400_000) })
    await post('/companion/plan-tasks', { id: uuid(), date: localDayKey(0), kind: 'own', title: 'M4 task', minutes: 15, subject_id: subject.id, position: 50 })
    await post('/companion/cards', { id: uuid(), subject_id: subject.id, front: 'M4 card front', back: 'M4 card back', due_at: wire(Date.now() - 3_600_000) })
    await post('/companion/items', { id: uuid(), kind: 'page', title: 'M4 Lecture notes', subject_id: subject.id, source: 'made', preview: 'M4 lecture summary line.' })

    const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', acceptDownloads: true })
    const pageA = await contextA.newPage()
    track(pageA)
    trackErrors(pageA)

    const downloadFrom = async (action, timeout = 25_000) => {
      const pending = pageA.waitForEvent('download', { timeout }).catch(() => null)
      await action()
      const dl = await pending
      if (!dl) return null
      try { mkdirSync(exportsDir, { recursive: true }) } catch { /* best effort */ }
      const name = dl.suggestedFilename()
      const path = join(exportsDir, name)
      await dl.saveAs(path)
      return { name, path, bytes: readFileSync(path) }
    }
    // Reads a download without copying it into the evidence folder (the offline page is over 1 MB).
    const captureDownload = async (action, timeout = 60_000) => {
      const pending = pageA.waitForEvent('download', { timeout }).catch(() => null)
      await action()
      const dl = await pending
      if (!dl) return null
      const name = dl.suggestedFilename()
      const path = await dl.path().catch(() => null)
      return path ? { name, bytes: readFileSync(path) } : null
    }
    const openMenuAndClick = async (menuButton, itemPattern) => {
      await menuButton.click()
      const item = pageA.getByRole('menuitem', { name: itemPattern }).first()
      await item.waitFor({ timeout: 10_000 })
      return item.click()
    }
    const runSection = async (name, fn) => {
      try { await fn() } catch (error) {
        failed++
        console.log(`FAIL [${name}] threw: ${error instanceof Error ? (error.stack || error.message).split('\n').slice(0, 3).join(' | ') : String(error)}`)
      }
    }

    await pageA.goto(`${base}/app`)
    await waitPath(pageA, '/login')
    await login(pageA)
    await waitPath(pageA, '/app')
    await pageA.getByRole('heading', { name: /Good (morning|afternoon|evening)/ }).waitFor({ timeout: 20_000 })

    let pageMenu = []
    let courseMenu = []
    let boardMenu = []

    // -------- Settings: 9 tabs, real Usage page, deep links (AC-SET-08/12) --------
    await runSection('settings', async () => {
      await pageA.goto(`${base}/app/settings`)
      await pageA.getByRole('heading', { level: 2, name: 'Usage' }).waitFor({ timeout: 20_000 })
      const tabs = (await pageA.locator('nav[aria-label="Settings"] button').allInnerTexts()).map((t) => t.trim())
      check('AC-SET-08 web settings shows the seven official tabs plus Spending and Local logs',
        JSON.stringify(tabs) === JSON.stringify(['Usage', 'Spending', 'Preferences', 'Integrations', 'Account', 'Plan & billing', 'API keys', 'Team', 'Local logs']), tabs.join(' | '))
      check('AC-SET-08 /app/settings defaults to Usage on the web host', (await pageA.getByRole('button', { name: 'Usage', exact: true }).getAttribute('aria-current')) === 'page')
      await pageA.getByText('$0.00').first().waitFor({ timeout: 15_000 })
      const usageEmptyText = await pageA.locator('main').innerText()
      check('AC-SET-12 Usage shows the empty-ledger state honestly ($0.00, no fake plan or credits)',
        usageEmptyText.includes('$0.00') && usageEmptyText.includes('Costs appear here after your first request to your model provider.') && usageEmptyText.includes('No cost recorded this week yet.')
        && !/Upgrade to Pro|Credits|Top up|per month/i.test(usageEmptyText), usageEmptyText.replace(/\s+/g, ' ').slice(0, 90))
      await shot(pageA, '01-settings-usage-empty')

      const ledger = join(dataDir, 'config', 'ledger.jsonl')
      const hadLedger = existsSync(ledger)
      const ledgerBefore = hadLedger ? readFileSync(ledger, 'utf8') : ''
      writeFileSync(ledger, `${ledgerBefore}${JSON.stringify({ ts: new Date().toISOString(), course: '', cmd: 'companion_ask', provider: 'deepseek', model: 'e2e-model', prompt_tokens: 10, completion_tokens: 5, cost_usd: 0.5, cached: false })}\n`)
      try {
        await pageA.reload()
        await pageA.getByText('$0.50').first().waitFor({ timeout: 15_000 })
        const usageText = await pageA.locator('main').innerText()
        const barValue = await pageA.getByRole('progressbar', { name: 'Today' }).getAttribute('aria-valuenow')
        check('AC-SET-12 settings → Usage shows the real ledger: today, daily cap and percent of limit',
          usageText.includes('$0.50') && usageText.includes('of $2.00') && usageText.includes('25% of daily limit') && usageText.includes('Resets at') && barValue === '25', `bar=${barValue}`)
        check('AC-SET-12 Usage shows this week and the by-stage split with no fake plan or credits',
          usageText.includes('This week') && usageText.includes('$0.50') && usageText.includes('This week by kind of work') && usageText.includes('Chat 100%') && !/Upgrade to Pro|Credits|Top up|per month/i.test(usageText))
        await shot(pageA, '02-settings-usage-ledger')
        const usageData = (await api('GET', '/companion/usage')).json?.data
        const spendData = (await api('GET', '/companion/spending')).json?.data
        check('AC-SET-12 /companion/usage reports real ledger usage (not the zero placeholder)',
          Boolean(usageData && spendData)
            && usageData.plan === 'local' && usageData.self_hosted === true && usageData.credits === 0 && usageData.packs.length === 0
            && usageData.today_usd === 0.5 && usageData.today_usd === spendData.today_usd
            && usageData.week_usd >= usageData.today_usd
            && usageData.on.some((row) => row.stage === 'companion_ask' && row.usd === 0.5 && row.percent === 100)
            && usageData.caps?.day_usd === spendData.caps?.day_usd,
          JSON.stringify({ today: usageData?.today_usd, week: usageData?.week_usd, on: usageData?.on, plan: usageData?.plan }))
        await pageA.getByRole('link', { name: 'Limits, by course and recent calls' }).click()
        await pageA.waitForURL((url) => url.searchParams.get('section') === 'spending', { timeout: 10_000 })
        await pageA.getByText(/daily limit/i).first().waitFor({ timeout: 15_000 })
        const spendText = await pageA.locator('main').innerText()
        check('AC-SET-12 Usage and Spending show the same ledger cost',
          spendText.includes('$0.50 of your $2.00 daily limit') && (await pageA.getByRole('button', { name: 'Spending', exact: true }).getAttribute('aria-current')) === 'page', spendText.replace(/\s+/g, ' ').slice(0, 100))
      } finally {
        if (hadLedger) writeFileSync(ledger, ledgerBefore)
        else rmSync(ledger, { force: true })
      }

      // Deep links and the unknown-section fallback.
      await pageA.goto(`${base}/app/settings?section=not-a-section`)
      await pageA.getByRole('heading', { level: 2, name: 'Usage' }).waitFor({ timeout: 20_000 })
      check('AC-SET-08 an unknown ?section falls back to Usage (no blank page)', (await pageA.getByRole('button', { name: 'Usage', exact: true }).getAttribute('aria-current')) === 'page')
      for (const [section, tab] of [['plan', 'Plan & billing'], ['team', 'Team'], ['logs', 'Local logs'], ['integrations', 'Integrations'], ['account', 'Account'], ['keys', 'API keys'], ['preferences', 'Preferences'], ['spending', 'Spending']]) {
        await pageA.goto(`${base}/app/settings?section=${section}`)
        await pageA.getByRole('button', { name: tab, exact: true }).waitFor({ timeout: 20_000 })
        await pageA.waitForTimeout(500)
        check(`AC-SET-08 ?section=${section} deep link opens ${tab}`, (await pageA.getByRole('button', { name: tab, exact: true }).getAttribute('aria-current')) === 'page')
      }
      await pageA.goto(`${base}/app/settings?section=plan`)
      await pageA.getByText('This instance is self-hosted for one user.').waitFor({ timeout: 20_000 })
      const planText = await pageA.locator('main').innerText()
      const planControls = await pageA.locator('main a, main button').allInnerTexts().catch(() => [])
      // The self-hosted page names the hosted "Upgrades and credit packs" section in prose; what must be absent is a
      // purchase/checkout control or a price. Check the controls themselves, not the explanatory copy.
      check('AC-SET-08 Plan & billing states the honest single-user state with no fake plan or price',
        planText.includes('There is no plan, subscription, billing or credits here.') && planText.includes('Local (single user)') && planText.includes('None — nothing is billed here.')
        && planText.includes('Upgrades and credit packs')
        && !planControls.some((t) => /upgrade|buy|purchase|checkout|subscribe|add credits|top up|pay\b/i.test(t))
        && !/\$\d+(\.\d+)?\s*\/\s*(month|mo|year)/i.test(planText))
      await pageA.goto(`${base}/app/settings?section=team`)
      await pageA.getByText('This instance has one account.').waitFor({ timeout: 20_000 })
      const teamText = await pageA.locator('main').innerText()
      check('AC-SET-08 Team shows the single account and no fake invite controls', teamText.includes('Owner · the only account on this instance') && !/Invite|Add member|Send invitation/i.test(teamText))
      await pageA.goto(`${base}/app/settings?section=logs`)
      await pageA.getByRole('heading', { level: 2, name: 'Local logs' }).waitFor({ timeout: 20_000 })
      const logsText = await pageA.locator('main').innerText()
      check('AC-SET-08 Local logs keeps the server-only log view', logsText.includes('Kept on this server only.') && logsText.includes('Export logs'))
    })

    // -------- API keys: custom OpenAI-compatible provider through the real host (AC-SET-11) --------
    await runSection('api-keys', async () => {
      const credentialPosts = []
      const onRequest = (request) => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/credentials') credentialPosts.push(request) }
      pageA.on('request', onRequest)
      try {
        await pageA.goto(`${base}/app/settings?section=keys`)
        await pageA.getByRole('heading', { level: 2, name: 'API keys' }).waitFor({ timeout: 20_000 })
        await pageA.getByText(/In use: DeepSeek/).waitFor({ timeout: 15_000 })
        const keyListText = await pageA.locator('main').innerText()
        check('AC-SET-11 API keys shows the active preset summary and masked key', keyListText.includes('In use: DeepSeek') && keyListText.includes('ends in') && keyListText.includes(KEY.slice(-4)))
        await shot(pageA, '03-settings-api-keys')

        await pageA.getByRole('button', { name: /Paste your own key/ }).click()
        await pageA.locator('#cred-provider').waitFor({ timeout: 10_000 })
        const providerOptions = await pageA.locator('#cred-provider').evaluateAll((els) => els.flatMap((e) => [...e.options].map((o) => `${o.value}:${o.textContent.trim()}`)))
        check('AC-SET-11 provider choices offer Custom (OpenAI-compatible) and never bilimind',
          providerOptions.includes('custom:Custom (OpenAI-compatible)') && providerOptions.includes('deepseek:DeepSeek') && providerOptions.includes('openrouter:OpenRouter') && !providerOptions.some((o) => /bilimind/i.test(o)), providerOptions.join(','))
        await pageA.locator('#cred-provider').selectOption('custom')
        await pageA.getByLabel('Base URL').waitFor({ timeout: 10_000 })
        check('AC-SET-11 choosing Custom shows Base URL, Fast model and Smart model fields',
          (await pageA.getByLabel('Base URL').isVisible()) && (await pageA.getByLabel('Fast model').isVisible()) && (await pageA.getByLabel('Smart model').isVisible()) && (await pageA.getByLabel('Secret key').isVisible()))

        const postsBefore = credentialPosts.length
        await pageA.getByRole('button', { name: 'Save key' }).click()
        await pageA.getByText('Enter the base URL of your OpenAI-compatible endpoint.').waitFor({ timeout: 8_000 })
        const validationText = await pageA.locator('form').innerText()
        check('AC-SET-11 custom provider validation names the missing fields without a request',
          validationText.includes('Enter the model name for fast work.') && validationText.includes('Enter the API key for this endpoint.') && credentialPosts.length === postsBefore)
        await shot(pageA, '04-settings-api-keys-custom-form')

        await pageA.getByLabel('Base URL').fill('https://desktop-api.bilimind.com/v1')
        await pageA.getByLabel('Fast model').fill('e2e-fast')
        await pageA.getByLabel('Secret key').fill(CUSTOM_KEY)
        await pageA.getByRole('button', { name: 'Save key' }).click()
        await pageA.getByText("The official BiliMind service can't be used here. Enter your own OpenAI-compatible endpoint.").waitFor({ timeout: 8_000 })
        check('AC-SET-11 a bilimind.com base URL is refused client-side before any request', credentialPosts.length === postsBefore)

        await pageA.getByLabel('Base URL').fill('http://127.0.0.1:9/v1/')
        await pageA.getByLabel('Fast model').fill('e2e-fast')
        await pageA.getByLabel('Smart model').fill('e2e-smart')
        await pageA.getByLabel('Secret key').fill(CUSTOM_KEY)
        await pageA.getByLabel('Label').fill('E2E custom')
        const saveResp = pageA.waitForResponse((r) => r.url().endsWith('/api/credentials') && r.request().method() === 'POST', { timeout: 15_000 }).catch(() => null)
        await pageA.getByRole('button', { name: 'Save key' }).click()
        const saved = await saveResp
        await pageA.getByText('Custom provider saved and in use.').waitFor({ timeout: 10_000 })
        check('AC-SET-11 saving a custom provider succeeds through the real host', saved?.status() === 201, `status=${saved?.status()}`)
        await pageA.waitForTimeout(500)
        const afterSaveText = await pageA.locator('main').innerText()
        check('AC-SET-11 saved custom provider shows host, fast/smart models and last four, never the full key',
          afterSaveText.includes('In use: Custom (127.0.0.1:9)') && afterSaveText.includes('fast e2e-fast') && afterSaveText.includes('smart e2e-smart') && afterSaveText.includes(CUSTOM_KEY.slice(-4)) && !afterSaveText.includes(CUSTOM_KEY),
          afterSaveText.replace(/\s+/g, ' ').slice(0, 120))
        const creds = (await api('GET', '/credentials')).json.data
        const custom = creds.find((c) => c.provider === 'custom')
        check('AC-SET-11 the stored custom credential is active with base_url and models, key only as last four',
          Boolean(custom) && custom.active === true && custom.base_url === 'http://127.0.0.1:9/v1' && custom.models?.fast === 'e2e-fast' && custom.models?.smart === 'e2e-smart' && custom.last_four === CUSTOM_KEY.slice(-4) && !JSON.stringify(creds).includes(CUSTOM_KEY),
          JSON.stringify(custom))
        const logs = (await api('GET', '/logs?limit=500')).json
        check('AC-SET-11 the acceptance log never contains the custom key', !JSON.stringify(logs).includes(CUSTOM_KEY))
        await shot(pageA, '05-settings-api-keys-saved')
      } finally {
        pageA.off('request', onRequest)
      }
    })

    // -------- Integrations directory and real calendar subscription link (AC-SET-05, AC-HOST-04) --------
    await runSection('integrations', async () => {
      await pageA.goto(`${base}/app/settings?section=integrations`)
      await pageA.getByRole('heading', { level: 2, name: 'Integrations' }).waitFor({ timeout: 20_000 })
      await pageA.locator('[data-integration]').first().waitFor({ timeout: 20_000 })
      const rows = await pageA.locator('[data-integration]').count()
      const directoryText = await pageA.locator('main').innerText()
      const groups = ['School', 'Calendar', 'Files & notes', 'Videos & courses', 'Cards', 'AI assistants', 'Chat & email'].filter((g) => directoryText.includes(g))
      check('AC-SET-05 Integrations lists the 20 official entries in 7 groups', rows === 20 && groups.length === 7, `rows=${rows} groups=${groups.length}`)
      const moodleText = await pageA.locator('[data-integration="moodle"]').innerText()
      check('AC-SET-05 hosted integrations show the honest self-hosted state', moodleText.includes('Not available on this self-hosted instance') && !/Connect/.test(moodleText), moodleText.replace(/\s+/g, ' ').slice(0, 100))
      await shot(pageA, '06-settings-integrations')
      await pageA.getByRole('searchbox', { name: 'Find an app' }).fill('moodle')
      await pageA.waitForFunction(() => document.querySelectorAll('[data-integration]').length === 1, { timeout: 5_000 })
      check('AC-SET-05 Integrations search filters the directory', (await pageA.locator('[data-integration]').first().getAttribute('data-integration')) === 'moodle')
      await pageA.getByRole('button', { name: 'Clear the search' }).click()
      await pageA.waitForFunction(() => document.querySelectorAll('[data-integration]').length === 20, { timeout: 5_000 })

      await pageA.goto(`${base}/app/settings?section=integrations&open=chatgpt`)
      const chatgpt = pageA.getByRole('dialog')
      await chatgpt.getByRole('heading', { name: 'ChatGPT' }).waitFor({ timeout: 15_000 })
      const sheetText = await chatgpt.innerText()
      check('AC-SET-05 ?open=chatgpt opens the hosted-limit sheet without fake Connect controls',
        sheetText.includes("This connection runs through BiliMind's hosted services. This self-hosted instance does not use them, so the connection can't be made here.") && !/Connect|Reconnect|Sync now/.test(sheetText))
      await chatgpt.getByRole('button', { name: 'Close' }).last().click()
      await chatgpt.waitFor({ state: 'detached', timeout: 10_000 })

      // Google Calendar: generate the real feed link, fetch it, rotate it and check the old link dies.
      await pageA.goto(`${base}/app/settings?section=integrations`)
      const calRow = pageA.locator('[data-integration="googlecalendar"]')
      await calRow.waitFor({ timeout: 20_000 })
      await calRow.getByRole('button', { name: /Set up|Manage/ }).click()
      const calDialog = pageA.getByRole('dialog')
      await calDialog.getByRole('heading', { name: 'Google Calendar' }).waitFor({ timeout: 15_000 })
      const dialogText = await calDialog.innerText()
      check('AC-HOST-04 calendar sheet keeps the official explanation',
        dialogText.includes('Add this link in Google Calendar, Apple Calendar or Outlook as a calendar "from URL".') && dialogText.includes("What you change there doesn't come back."))
      await calDialog.getByRole('button', { name: 'Make my calendar link' }).click()
      await pageA.getByText('Your calendar link is ready').waitFor({ timeout: 10_000 })
      const linkInput = calDialog.locator('input[readonly]')
      const feedUrl = await linkInput.inputValue()
      check('AC-HOST-04 the settings page generates a personal .ics link', /^https?:\/\/.+\/api\/companion\/feed\/[A-Za-z0-9_-]{32,128}\.ics$/.test(feedUrl), feedUrl.replace(/feed\/[^/]+/, 'feed/<token>'))
      const ics = await fetch(feedUrl)
      const icsBody = await ics.text()
      check('AC-HOST-04 the generated link serves a calendar with the seeded deadline without a session', ics.status === 200 && (ics.headers.get('content-type') ?? '').includes('text/calendar') && icsBody.includes('BEGIN:VCALENDAR') && icsBody.includes('M4 Quiz'))
      await calDialog.getByRole('button', { name: 'Shared it by mistake? Make a new link' }).click()
      await calDialog.getByText('Calendars using the old link stop updating.').waitFor({ timeout: 5_000 })
      await calDialog.getByRole('button', { name: 'Make a new link' }).click()
      await pageA.getByText('New link made. The old one no longer works.').waitFor({ timeout: 10_000 })
      const feedUrl2 = await linkInput.inputValue()
      const oldStatus = (await fetch(feedUrl)).status
      const newStatus = (await fetch(feedUrl2)).status
      check('AC-HOST-04 "Make a new link" rotates the link and the old one stops working at once', feedUrl2 !== feedUrl && oldStatus === 404 && newStatus === 200, `old=${oldStatus} new=${newStatus}`)
      await shot(pageA, '07-settings-integrations-calendar')
      await calDialog.getByRole('button', { name: 'Close' }).click()
      await calDialog.waitFor({ state: 'detached', timeout: 10_000 })
      await calRow.getByText('Link made').waitFor({ timeout: 10_000 })
      check('AC-HOST-04 the calendar row shows Link made / Manage after the link exists', await calRow.getByRole('button', { name: 'Manage' }).isVisible())
    })

    // -------- Account: profile, archive export, restore/delete entries (AC-SET-01/06/09, EXP-04..08) --------
    await runSection('account', async () => {
      await pageA.goto(`${base}/app/settings?section=account`)
      await pageA.getByRole('heading', { level: 2, name: 'Profile' }).waitFor({ timeout: 20_000 })
      const accountText = await pageA.locator('main').innerText()
      check('AC-SET-01 Account profile shows initials and the honest avatar note',
        accountText.includes("Avatar pictures aren't supported on this self-hosted instance; your initials are shown.") && accountText.includes('Display name'))
      const initials = await pageA.locator('main span.rounded-full[aria-hidden="true"]').first().innerText().catch(() => '')
      check('AC-SET-01 the profile shows the account initials', initials.trim() === 'O', `initials=${JSON.stringify(initials)}`)

      const nameInput = pageA.getByLabel('Display name')
      await nameInput.fill('Ada Lovelace')
      const nameResp = pageA.waitForResponse((r) => r.url().includes('/api/auth/profile') && r.request().method() === 'PATCH', { timeout: 10_000 }).catch(() => null)
      await pageA.getByRole('button', { name: 'Save', exact: true }).click()
      await nameResp
      await pageA.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 })
      await pageA.reload()
      await pageA.getByRole('heading', { level: 2, name: 'Profile' }).waitFor({ timeout: 20_000 })
      const me = (await api('GET', '/auth/me')).json.user
      const initials2 = await pageA.locator('main span.rounded-full[aria-hidden="true"]').first().innerText().catch(() => '')
      check('AC-SET-01 display name saves through the real profile, persists across reload, and initials follow',
        (await pageA.getByLabel('Display name').inputValue()) === 'Ada Lovelace' && me.name === 'Ada Lovelace' && initials2.trim() === 'AL', `initials=${JSON.stringify(initials2)}`)
      await shot(pageA, '08-settings-account-profile')
      // Restore the display name so the account menu selector below stays "Operator".
      await pageA.getByLabel('Display name').fill('Operator')
      await pageA.getByRole('button', { name: 'Save', exact: true }).click()
      await pageA.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 }).catch(() => undefined)
      await pageA.waitForTimeout(400)

      check('AC-SET-06 Account offers export, backup, restore and delete entries',
        accountText.includes('Back up everything') && accountText.includes('Download everything') && accountText.includes('Full backup') && accountText.includes('Download full backup') && accountText.includes('Restore from a backup') && accountText.includes('Delete my account'))
      check('AC-EXP-04 the official archive is distinguished from the restorable full backup',
        accountText.includes('For reading and other apps. Uploaded files, chats and settings are not in this archive — use Full backup for those.') && accountText.includes('AI keys are not included.'))

      // Official "Download everything" archive: real client-side zip.
      const archive = await downloadFrom(() => pageA.getByRole('button', { name: 'Download everything' }).click(), 30_000)
      let archiveNames = []
      if (archive) { try { archiveNames = Object.keys(unzipSync(new Uint8Array(archive.bytes))) } catch { archiveNames = [] } }
      check('AC-EXP-04 settings downloads the official archive zip with pages, spreadsheet and flashcards',
        Boolean(archive) && /^BiliMind backup \d{4}-\d{2}-\d{2}\.zip$/.test(archive.name)
        && archiveNames.some((n) => /Pages\/M4 Lecture notes\.md$/.test(n)) && archiveNames.some((n) => /Pages\/M4 Lecture notes\.docx$/.test(n))
        && archiveNames.some((n) => /\.xlsx$/.test(n)) && archiveNames.some((n) => /Cards\.csv$/.test(n)) && archiveNames.some((n) => /Cards for flashcard apps\.txt$/.test(n)),
        archive ? `${archive.name} entries=${archiveNames.length}` : 'no download')

      // Restore modal: warning, file validation, restore enabled; closes without touching data (DEV-90 pending).
      await pageA.getByRole('button', { name: 'Restore from a backup…' }).click()
      const restoreDialog = pageA.getByRole('dialog')
      await restoreDialog.getByRole('heading', { name: 'Restore from a backup' }).waitFor({ timeout: 10_000 })
      const restoreText = await restoreDialog.innerText()
      await restoreDialog.locator('input[type="file"]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a zip') })
      await restoreDialog.getByText('Choose a BiliMind backup .zip file.').waitFor({ timeout: 5_000 })
      const invalidRestoreDisabled = await restoreDialog.getByRole('button', { name: 'Restore everything' }).isDisabled()
      await restoreDialog.locator('input[type="file"]').setInputFiles({ name: 'bilimind-backup-20261225T000000Z.zip', mimeType: 'application/zip', buffer: Buffer.from('PK\x03\x04restore') })
      await restoreDialog.getByText(/bilimind-backup-20261225T000000Z\.zip/).waitFor({ timeout: 5_000 })
      check('AC-EXP-06/AC-SET-06 the restore dialog warns, validates the file and enables restore only for a zip',
        restoreText.includes('This replaces all current data and settings with the backup. Download a backup first if you want to keep what is here now.') && invalidRestoreDisabled && (await restoreDialog.getByRole('button', { name: 'Restore everything' }).isEnabled()))
      await restoreDialog.getByRole('button', { name: 'Keep everything' }).click()
      await restoreDialog.waitFor({ state: 'detached', timeout: 10_000 })

      // Delete-all dialog: consequences + typed confirmation; closed with Keep my account (DEV-90 pending).
      await pageA.getByRole('button', { name: 'Delete my account' }).click()
      const deleteDialog = pageA.getByRole('dialog')
      await deleteDialog.getByRole('heading', { name: 'Delete all data on this instance' }).waitFor({ timeout: 10_000 })
      const deleteText = await deleteDialog.innerText()
      const consequences = ['Courses, lessons and lesson content', 'Notes and whiteboards', 'AI chats', 'Flashcards, plans, tasks, deadlines and grades', 'Uploaded files, attachments and recordings', 'Settings and preferences', 'Local logs', "AI keys (you'll need to add them again)"]
      await deleteDialog.getByLabel('Type DELETE to confirm').fill('delete')
      const wrongPhraseDisabled = await deleteDialog.getByRole('button', { name: 'Delete everything' }).isDisabled()
      await deleteDialog.getByLabel('Type DELETE to confirm').fill('DELETE')
      const rightPhraseEnabled = await deleteDialog.getByRole('button', { name: 'Delete everything' }).isEnabled()
      check('AC-EXP-07/AC-SET-09/AC-DATA-10 the delete dialog lists the consequences, warns and requires typing DELETE',
        consequences.every((line) => deleteText.includes(line)) && deleteText.includes("This can't be undone. Download a full backup first if you want to keep anything.") && deleteText.includes('Nothing is kept except this instance itself and its sign-in') && wrongPhraseDisabled && rightPhraseEnabled)
      await shot(pageA, '09-settings-account-delete-dialog')
      await deleteDialog.getByRole('button', { name: 'Keep my account' }).click()
      await deleteDialog.waitFor({ state: 'detached', timeout: 10_000 })
      const subjectsAfter = (await api('GET', '/companion/subjects')).json.data.length
      check('AC-EXP-07 keeping the account leaves all data in place', subjectsAfter > 0)
    })

    // -------- Page exports: Word, Markdown, plain text, print-to-PDF (AC-EXP-01/02) --------
    await runSection('page-exports', async () => {
      await pageA.goto(`${base}/app/notes/${welcome.id}`)
      await pageA.getByText(PHRASE).first().waitFor({ timeout: 20_000 })
      const more = pageA.getByRole('button', { name: 'More for this page' })
      await more.click()
      await pageA.locator('[role=menuitem]').first().waitFor({ timeout: 10_000 })
      pageMenu = (await pageA.locator('[role=menuitem]').allInnerTexts()).map((t) => t.split('\n')[0].trim())
      await shot(pageA, '11-page-export-menu')
      check('page menu offers the official exports', ['Download as Word', 'Download as Markdown', 'Download as plain text', 'Print or save as PDF'].every((x) => pageMenu.includes(x)), pageMenu.join(' | '))
      await pageA.keyboard.press('Escape')

      const md = await downloadFrom(() => openMenuAndClick(more, /Download as Markdown/))
      const mdText = md ? md.bytes.toString('utf8') : ''
      check('AC-EXP-01/02 page Markdown downloads and matches the page', Boolean(md) && md.name === 'Welcome to BiliMind.md' && mdText.startsWith('# Welcome to BiliMind') && mdText.includes(PHRASE), md?.name ?? 'no download')

      const docx = await downloadFrom(() => openMenuAndClick(more, /Download as Word/))
      let docxXml = ''
      if (docx) {
        try { docxXml = strFromU8(unzipSync(new Uint8Array(docx.bytes))['word/document.xml'] ?? new Uint8Array()) } catch { docxXml = '' }
      }
      check('AC-EXP-01/02 page Word (.docx) downloads and contains the page content', Boolean(docx) && docx.name === 'Welcome to BiliMind.docx' && docxXml.includes(PHRASE), docx?.name ?? 'no download')

      const txt = await downloadFrom(() => openMenuAndClick(more, /Download as plain text/))
      check('AC-EXP-01/02 page plain text downloads and matches the page', Boolean(txt) && txt.name === 'Welcome to BiliMind.txt' && txt.bytes.toString('utf8').includes(PHRASE), txt?.name ?? 'no download')

      await pageA.evaluate(() => { window.__bmPrint = 0; window.__realPrint = window.print; window.print = () => { window.__bmPrint++ } })
      await openMenuAndClick(more, /Print or save as PDF/)
      const printed = await pageA.waitForFunction(() => window.__bmPrint === 1, { timeout: 8000 }).then(() => true).catch(() => false)
      await pageA.evaluate(() => { window.print = window.__realPrint }).catch(() => undefined)
      check('AC-EXP-01 page PDF path opens the browser print dialog (web build makes no PDF file itself)', printed)
    })

    // -------- Board exports: PNG and PDF (AC-EXP-01/02) --------
    await runSection('board-exports', async () => {
      await pageA.goto(`${base}/app/b/${board.id}`)
      const more = pageA.getByRole('button', { name: 'More for this whiteboard' })
      await more.waitFor({ timeout: 20_000 })
      await pageA.waitForTimeout(1200)
      await more.click()
      await pageA.locator('[role=menuitem]').first().waitFor({ timeout: 10_000 })
      boardMenu = (await pageA.locator('[role=menuitem]').allInnerTexts()).map((t) => t.split('\n')[0].trim())
      await shot(pageA, '12-board-export-menu')
      await pageA.keyboard.press('Escape')
      check('board menu offers PNG and PDF', boardMenu.includes('Download as PNG') && boardMenu.includes('Download as PDF'), boardMenu.join(' | '))

      const png = await downloadFrom(() => openMenuAndClick(more, /Download as PNG/), 30_000)
      check('AC-EXP-01/02 board PNG downloads as a real image', Boolean(png) && png.name === 'How learning sticks.png' && png.bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' && png.bytes.length > 10_000, `${png?.name ?? 'no download'} ${png?.bytes.length ?? 0}B`)

      const pdf = await downloadFrom(() => openMenuAndClick(more, /Download as PDF/), 30_000)
      check('AC-EXP-01/02 board PDF downloads as a real PDF', Boolean(pdf) && pdf.name === 'How learning sticks.pdf' && pdf.bytes.subarray(0, 5).toString('latin1') === '%PDF-' && pdf.bytes.length > 5_000, `${pdf?.name ?? 'no download'} ${pdf?.bytes.length ?? 0}B`)
    })

    // -------- Course zip, deadlines and tasks exports (AC-EXP-01/02) --------
    await runSection('course-exports', async () => {
      await pageA.goto(`${base}/app/courses/${subject.id}`)
      const actions = pageA.getByRole('button', { name: 'Course actions' }).first()
      await actions.waitFor({ timeout: 20_000 })
      await actions.click()
      await pageA.locator('[role=menuitem]').first().waitFor({ timeout: 10_000 })
      courseMenu = (await pageA.locator('[role=menuitem]').allInnerTexts()).map((t) => t.split('\n')[0].trim())
      await shot(pageA, '13-course-export-menu')
      check('course menu offers "Download this course"', courseMenu.includes('Download this course'), courseMenu.join(' | '))
      check('AC-EXP-01 course menu offers the calendar (.ics) export', courseMenu.includes('Download calendar (.ics)'), courseMenu.join(' | '))
      check('AC-EXP-03 course menu offers the offline single-file course page', courseMenu.includes('Download offline course page'), courseMenu.join(' | '))

      const pending = pageA.waitForEvent('download', { timeout: 30_000 }).catch(() => null)
      await pageA.getByRole('menuitem', { name: /Download this course/ }).click()
      const dl = await pending
      let zip = null
      let zipName = ''
      if (dl) {
        try { mkdirSync(exportsDir, { recursive: true }) } catch { /* best effort */ }
        zipName = dl.suggestedFilename()
        const p = join(exportsDir, zipName)
        await dl.saveAs(p)
        zip = unzipSync(new Uint8Array(readFileSync(p)))
      }
      const names = zip ? Object.keys(zip) : []
      const mdEntry = names.find((n) => /Pages\/M4 Lecture notes\.md$/.test(n))
      const docxEntry = names.find((n) => /Pages\/M4 Lecture notes\.docx$/.test(n))
      const xlsxEntry = names.find((n) => /\.xlsx$/.test(n))
      const cardsCsvEntry = names.find((n) => /Cards\.csv$/.test(n))
      const cardsTxtEntry = names.find((n) => /Cards for flashcard apps\.txt$/.test(n))
      check('AC-EXP-01/04 course zip carries pages (docx+md), spreadsheet, flashcards CSV and Anki text',
        Boolean(zip) && Boolean(mdEntry) && Boolean(docxEntry) && Boolean(xlsxEntry) && Boolean(cardsCsvEntry) && Boolean(cardsTxtEntry),
        names.join(' | ').slice(0, 220))
      if (mdEntry) check('AC-EXP-02 course zip page Markdown matches the page data', strFromU8(zip[mdEntry]).includes('M4 lecture summary line.'))
      if (cardsCsvEntry) {
        const csvText = strFromU8(zip[cardsCsvEntry])
        check('AC-EXP-02 course zip Cards.csv holds the card front and back', csvText.includes('M4 card front') && csvText.includes('M4 card back'))
      }
      if (cardsTxtEntry) {
        const ankiText = strFromU8(zip[cardsTxtEntry])
        check('AC-EXP-01 course zip flashcard text is Anki import format', ankiText.includes('#separator:tab') && ankiText.includes('#notetype:Basic') && ankiText.includes('M4 card front'))
      }
      if (xlsxEntry) {
        const inner = unzipSync(zip[xlsxEntry])
        const sheetXml = Object.entries(inner).filter(([n]) => /xl\/worksheets\/sheet\d+\.xml$/.test(n)).map(([, b]) => strFromU8(b)).join('')
        check('AC-EXP-02 course zip spreadsheet holds the deadline title', sheetXml.includes('M4 Quiz'), `${zipName} ${xlsxEntry}`)
      }

      // The host's own exports from the same course menu (DEV-104/105/106): one course's calendar file and its offline page.
      const ics = await downloadFrom(() => openMenuAndClick(actions, /Download calendar \(\.ics\)/))
      const icsText = ics ? ics.bytes.toString('utf8') : ''
      check('AC-EXP-01/02 course menu downloads a calendar (.ics) with the course deadlines and plan',
        Boolean(ics) && ics.name === 'Learning how to learn – calendar.ics'
        && icsText.includes('BEGIN:VCALENDAR') && icsText.includes('END:VCALENDAR')
        && icsText.includes('VERSION:2.0') && icsText.includes('PRODID:-//BiliMind//Self-hosted Calendar//EN')
        && icsText.includes('X-WR-CALNAME:Learning how to learn')
        && icsText.includes('SUMMARY:Learning how to learn · M4 Quiz')
        && icsText.includes('SUMMARY:Learning how to learn · M4 task'),
        `${ics?.name ?? 'no download'} ${ics?.bytes.length ?? 0}B`)

      const offline = await captureDownload(() => openMenuAndClick(actions, /Download offline course page/))
      const html = offline ? offline.bytes.toString('utf8') : ''
      const externalTag = /<(?:script|link|img)[^>]+(?:src|href)=["']?(?:https?:)?\/\//i.test(html)
      check('AC-EXP-03 course menu downloads the offline course page as one self-contained HTML file',
        Boolean(offline) && offline.name === 'Learning how to learn – offline.html'
        && /^<!doctype html>/i.test(html.trimStart()) && html.includes('id="bm-assets"')
        && html.includes('Learning how to learn') && html.includes('data:image/webp;base64,')
        && !externalTag && !html.includes('__BM_COURSE__'),
        `${offline?.name ?? 'no download'} ${offline?.bytes.length ?? 0}B`)

      // A refused host export shows the reason, leaves no half file, and the menu retries once the host recovers.
      await pageA.route('**/api/companion/export/course-offline.html*', (route) => route.fulfill({
        status: 422,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify({
          code: 'course_empty',
          message: 'This course has no written lessons to export yet.',
          hint: 'Write or generate at least one lesson in this course, then export again.',
          retryable: false,
        }),
      }))
      const refusedDownload = pageA.waitForEvent('download', { timeout: 2000 }).catch(() => null)
      await openMenuAndClick(actions, /Download offline course page/)
      const refusalShown = await pageA.getByText('This course has no written lessons to export yet.').first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
      const refusalHint = (await pageA.locator('body').innerText()).includes('Write or generate at least one lesson in this course, then export again.')
      const refused = await refusedDownload
      await pageA.unroute('**/api/companion/export/course-offline.html*')
      check('AC-EXP-08 a refused host export shows the host reason and leaves no half file', refusalShown && refusalHint && refused === null, refused ? `partial download ${refused.suggestedFilename()}` : '')
      const retried = await captureDownload(() => openMenuAndClick(actions, /Download offline course page/))
      check('AC-EXP-08 the refused host export can be retried and then succeeds', Boolean(retried) && retried.name === 'Learning how to learn – offline.html', retried?.name ?? 'no download')

      // Deadlines view: CSV + spreadsheet (the Dates popover links to "All dates, and grades so far")
      await pageA.goto(`${base}/app/courses/${subject.id}`)
      const datesTab = pageA.getByRole('button', { name: /^Dates/ }).first()
      await datesTab.waitFor({ timeout: 20_000 })
      await datesTab.click()
      await pageA.getByText(/All dates, and grades so far/).first().click()
      await pageA.getByText(/Download these dates and grades/).waitFor({ timeout: 15_000 })
      const csv = await downloadFrom(() => pageA.getByRole('button', { name: /^CSV$/ }).first().click())
      check('AC-EXP-01/02 deadline CSV downloads with the deadline row', Boolean(csv) && csv.name.endsWith('.csv') && csv.bytes.toString('utf8').includes('M4 Quiz'), csv?.name ?? 'no download')
      const sheet = await downloadFrom(() => pageA.getByRole('button', { name: /^Spreadsheet$/ }).first().click())
      let sheetXmlOk = false
      if (sheet) {
        try {
          const z = unzipSync(new Uint8Array(sheet.bytes))
          sheetXmlOk = Object.entries(z).filter(([n]) => /xl\/worksheets\/sheet\d+\.xml$/.test(n)).map(([, b]) => strFromU8(b)).join('').includes('M4 Quiz')
        } catch { sheetXmlOk = false }
      }
      check('AC-EXP-01/02 deadline spreadsheet downloads with the deadline row', Boolean(sheet) && sheet.name.endsWith('.xlsx') && sheetXmlOk, sheet?.name ?? 'no download')
      const deadlineIcs = await downloadFrom(() => pageA.getByRole('button', { name: /^Calendar \(\.ics\)$/ }).first().click())
      check('AC-EXP-01/02 deadlines view downloads the course calendar (.ics)', Boolean(deadlineIcs) && deadlineIcs.name === 'Learning how to learn – calendar.ics' && deadlineIcs.bytes.toString('utf8').includes('M4 Quiz'), deadlineIcs?.name ?? 'no download')

      // Tasks view: CSV + spreadsheet
      await pageA.goto(`${base}/app/tasks`)
      await pageA.waitForTimeout(1800)
      const tasksText = await pageA.locator('main').innerText()
      const taskCsvBtn = pageA.getByRole('button', { name: /^CSV$/ }).first()
      const hasTaskExport = (await taskCsvBtn.count()) > 0 && /M4 task/.test(tasksText)
      check('Tasks board lists the seeded task and offers the official exports', hasTaskExport, tasksText.replace(/\s+/g, ' ').slice(0, 100))
      if (hasTaskExport) {
        const tCsv = await downloadFrom(() => taskCsvBtn.click())
        check('AC-EXP-01/02 task CSV downloads with the task row', Boolean(tCsv) && tCsv.name.endsWith('.csv') && tCsv.bytes.toString('utf8').includes('M4 task'), tCsv?.name ?? 'no download')
        const tSheet = await downloadFrom(() => pageA.getByRole('button', { name: /^Spreadsheet$/ }).first().click())
        check('AC-EXP-01/02 tasks spreadsheet downloads', Boolean(tSheet) && tSheet.name.endsWith('.xlsx') && tSheet.bytes.length > 500, tSheet?.name ?? 'no download')
        const tIcs = await downloadFrom(() => pageA.getByRole('button', { name: /^Calendar \(\.ics\)$/ }).first().click())
        const tIcsText = tIcs ? tIcs.bytes.toString('utf8') : ''
        check('AC-EXP-01/02 tasks view downloads the all-courses calendar (.ics)', Boolean(tIcs) && tIcs.name === 'BiliMind – calendar.ics' && tIcsText.includes('X-WR-CALNAME:BiliMind') && tIcsText.includes('M4 Quiz') && tIcsText.includes('M4 task'), tIcs?.name ?? 'no download')
      }
    })

    // -------- Export failure handling and progress (AC-EXP-08) --------
    await runSection('export-failure-progress', async () => {
      // Long export: delaying the page-doc fetches keeps the zip export busy long enough to observe the progress toast.
      await pageA.route('**/api/companion/items/*/doc', async (route) => {
        await new Promise((r) => setTimeout(r, 900))
        await route.continue()
      })
      await pageA.goto(`${base}/app/courses/${subject.id}`)
      const actions = pageA.getByRole('button', { name: 'Course actions' }).first()
      await actions.waitFor({ timeout: 20_000 })
      const pending = pageA.waitForEvent('download', { timeout: 30_000 }).catch(() => null)
      await actions.click()
      await pageA.getByRole('menuitem', { name: /Download this course/ }).click()
      const progress = await pageA.getByText(/Getting .* ready/).first().waitFor({ timeout: 6000 }).then(() => true).catch(() => false)
      await shot(pageA, '14-export-progress-toast')
      await pending
      await pageA.unroute('**/api/companion/items/*/doc')
      check('AC-EXP-08 a long export shows a progress toast while it works', progress)

      // Failure: the browser refuses to mint the download URL (stands in for a disk/save failure).
      await pageA.goto(`${base}/app/notes/${welcome.id}`)
      await pageA.getByText(PHRASE).first().waitFor({ timeout: 20_000 })
      const more = pageA.getByRole('button', { name: 'More for this page' })
      await pageA.evaluate(() => { window.__realCreate = URL.createObjectURL; URL.createObjectURL = () => { throw new Error('no space left') } })
      const noDownload = pageA.waitForEvent('download', { timeout: 2000 }).catch(() => null)
      await openMenuAndClick(more, /Download as Markdown/)
      const errorShown = await pageA.getByText(/Couldn't make Welcome to BiliMind\.md/).first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false)
      const halfFile = await noDownload
      await shot(pageA, '15-export-failure-toast')
      check('AC-EXP-08 a failed export shows a clear error instead of a half file', errorShown && halfFile === null, halfFile ? `partial download ${halfFile.suggestedFilename()}` : '')
      await pageA.evaluate(() => { URL.createObjectURL = window.__realCreate }).catch(() => undefined)
      await pageA.waitForTimeout(400)
      const retry = await downloadFrom(() => openMenuAndClick(more, /Download as Markdown/))
      check('AC-EXP-08 the export can be retried and then succeeds', Boolean(retry) && retry.name === 'Welcome to BiliMind.md')
    })

    // -------- Preferences: language, theme, timezone, date format, reminders, Quiet AI, try first, share (SET-01/02/07/10) --------
    await runSection('preferences', async () => {
      await pageA.goto(`${base}/app/settings?section=preferences`)
      await pageA.locator('[role=switch][aria-labelledby="cp-quiet-label"]').waitFor({ timeout: 20_000 })
      await shot(pageA, '16-settings-preferences')

      // Language: applies at once and survives a reload.
      const lang = pageA.locator('main select').first()
      await lang.selectOption('es')
      await pageA.waitForFunction(() => document.documentElement.lang === 'es', { timeout: 10_000 })
      await pageA.reload()
      await pageA.locator('main [role=switch]').first().waitFor({ timeout: 20_000 })
      const langPersisted = (await pageA.evaluate(() => document.documentElement.lang)) === 'es'
      const esText = await pageA.locator('main').innerText()
      check('AC-SET-01 language switch applies at once and persists across reload', langPersisted && /IA discreta/.test(esText), esText.replace(/\s+/g, ' ').slice(0, 60))
      await pageA.locator('main select').first().selectOption('en')
      await pageA.waitForFunction(() => document.documentElement.lang === 'en', { timeout: 10_000 })

      // Theme: light/dark/system in Settings, persisted.
      await pageA.getByRole('tab', { name: 'Dark' }).click()
      await pageA.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark', { timeout: 8000 })
      await pageA.reload()
      await pageA.locator('main [role=switch]').first().waitFor({ timeout: 20_000 })
      const darkPersisted = (await pageA.evaluate(() => document.documentElement.getAttribute('data-theme'))) === 'dark'
      await shot(pageA, '17-settings-preferences-dark')
      check('AC-SET-02 theme switch applies and persists across reload', darkPersisted)

      // Time zone: saved on the active goal and applied after a reload.
      const tz = pageA.locator('#cp-timezone')
      const tzResp = pageA.waitForResponse((r) => /\/api\/companion\/goals\//.test(r.url()) && r.request().method() === 'PATCH', { timeout: 10_000 }).catch(() => null)
      await tz.selectOption('Europe/Rome')
      await tzResp
      await pageA.reload()
      await pageA.locator('#cp-timezone').waitFor({ timeout: 20_000 })
      const tzValue = await pageA.locator('#cp-timezone').inputValue()
      check('AC-SET-01 time zone can be changed and persists across reload', tzValue === 'Europe/Rome', tzValue)

      // Date format: saved on the account and applied after a reload.
      const fmtResp = pageA.waitForResponse((r) => /\/api\/auth\/profile/.test(r.url()) && r.request().method() === 'PATCH', { timeout: 10_000 }).catch(() => null)
      await pageA.locator('#cp-date-format').selectOption('mdy')
      await fmtResp
      await pageA.reload()
      await pageA.locator('#cp-date-format').waitFor({ timeout: 20_000 })
      const fmtValue = await pageA.locator('#cp-date-format').inputValue()
      const me1 = (await api('GET', '/auth/me')).json.user
      check('AC-SET-01 date format can be changed and persists in the profile', fmtValue === 'mdy' && me1.preferences?.companion?.date_format === 'mdy', `${fmtValue} ${JSON.stringify(me1.preferences?.companion)}`)

      // Reminders: switches exist, save immediately and persist (the server effect is covered by reminders-notifications.test.ts).
      const remText = await pageA.locator('main').innerText()
      check('AC-SET-07 reminder settings and channel explanations exist', /REMINDERS/i.test(remText) && /Today's plan/i.test(remText) && /Deadlines and exams/i.test(remText) && /Flashcards due/i.test(remText) && /Browser notifications/i.test(remText))
      const remPlan = pageA.locator('[role=switch][aria-labelledby="cp-rem-plan-label"]')
      const beforeRem = await remPlan.getAttribute('aria-checked')
      const remResp = pageA.waitForResponse((r) => /\/api\/auth\/profile/.test(r.url()) && r.request().method() === 'PATCH', { timeout: 10_000 }).catch(() => null)
      await remPlan.click()
      await remResp
      await pageA.reload()
      await pageA.locator('[role=switch][aria-labelledby="cp-rem-plan-label"]').waitFor({ timeout: 20_000 })
      const afterRem = await pageA.locator('[role=switch][aria-labelledby="cp-rem-plan-label"]').getAttribute('aria-checked')
      const me2 = (await api('GET', '/auth/me')).json.user
      check('AC-SET-07 reminder switch saves and persists across reload', beforeRem !== afterRem && me2.preferences?.companion?.reminders?.plan === (afterRem === 'true'), `${beforeRem} -> ${afterRem}`)
      await pageA.locator('[role=switch][aria-labelledby="cp-rem-plan-label"]').click()
      await pageA.waitForTimeout(400)
      const browserSwitch = pageA.locator('[role=switch][aria-labelledby="cp-rem-browser-label"]')
      check('AC-SET-07 browser notification channel shows a real state (enabled on this secure origin)', (await browserSwitch.count()) === 1 && (await browserSwitch.isEnabled()), await browserSwitch.getAttribute('aria-checked').catch(() => 'missing'))

      // Make me try first: saves to the account (the AI grounding change is asserted in m4b-acceptance.test.ts).
      const tryFirst = pageA.locator('[role=switch][aria-labelledby="cp-try-first-label"]')
      const tfResp = pageA.waitForResponse((r) => /\/api\/auth\/profile/.test(r.url()) && r.request().method() === 'PATCH', { timeout: 10_000 }).catch(() => null)
      await tryFirst.click()
      await tfResp
      await pageA.reload()
      await pageA.locator('[role=switch][aria-labelledby="cp-try-first-label"]').waitFor({ timeout: 20_000 })
      const tfAfter = await pageA.locator('[role=switch][aria-labelledby="cp-try-first-label"]').getAttribute('aria-checked')
      const me3 = (await api('GET', '/auth/me')).json.user
      check('AC-SET-10 "Make me try first" saves and persists', tfAfter === 'true' && me3.preferences?.companion?.try_first === true, `${tfAfter}`)

      // Share my results: shown as a single-user fact (no switch), never as a fake class-sharing control.
      const shareSwitch = await pageA.locator('[role=switch][aria-labelledby="cp-share-label"]').count()
      const prefsText = await pageA.locator('main').innerText()
      const deadline = (await api('GET', '/companion/deadlines')).json.data[0]
      const klass = deadline ? (await api('GET', `/companion/deadlines/${deadline.id}/class`)).json.data : null
      check('AC-SET-10 "Share my results with my class" shows the honest single-user fact (no switch, no class, nothing sent)',
        shareSwitch === 0 && prefsText.includes('No classes on this self-hosted instance. Nothing is shared with anyone.') && (!klass || (klass.possible === false && klass.sharing === false)), `switches=${shareSwitch}`)

      // Quiet AI: hides the AI entry points on notes and boards, kept per device, survives reload.
      await pageA.goto(`${base}/app/notes/${welcome.id}`)
      await pageA.getByText(PHRASE).first().waitFor({ timeout: 20_000 })
      const askBefore = await pageA.locator('[aria-label="Ask Bili"]').count()
      await pageA.goto(`${base}/app/settings?section=preferences`)
      const quiet = pageA.locator('[role=switch][aria-labelledby="cp-quiet-label"]')
      await quiet.waitFor({ timeout: 20_000 })
      await quiet.click()
      await pageA.waitForFunction(() => localStorage.getItem('bm:quiet-ai') === '1', { timeout: 5000 })
      await pageA.goto(`${base}/app/notes/${welcome.id}`)
      await pageA.getByText(PHRASE).first().waitFor({ timeout: 20_000 })
      const askQuiet = await pageA.locator('[aria-label="Ask Bili"]').count()
      await shot(pageA, '18-quiet-ai-note')
      await pageA.reload()
      await pageA.getByText(PHRASE).first().waitFor({ timeout: 20_000 })
      const askQuietReload = await pageA.locator('[aria-label="Ask Bili"]').count()
      check('AC-SET-10 Quiet AI hides the AI entry points on notes and stays on across reload', askBefore > 0 && askQuiet === 0 && askQuietReload === 0, `askBefore=${askBefore} quiet=${askQuiet} reload=${askQuietReload}`)
      await pageA.goto(`${base}/app/settings?section=preferences`)
      await pageA.locator('[role=switch][aria-labelledby="cp-quiet-label"]').waitFor({ timeout: 20_000 })
      await pageA.locator('[role=switch][aria-labelledby="cp-quiet-label"]').click()
      await pageA.waitForFunction(() => localStorage.getItem('bm:quiet-ai') === null, { timeout: 5000 })
      await pageA.goto(`${base}/app/notes/${welcome.id}`)
      await pageA.getByText(PHRASE).first().waitFor({ timeout: 20_000 })
      check('AC-SET-10 turning Quiet AI off brings the AI entry points back', (await pageA.locator('[aria-label="Ask Bili"]').count()) > 0)

      // Reading settings: the official Aa control saves font/width/theme/scale to the account.
      await pageA.goto(`${base}/app/courses/${subject.id}`)
      await pageA.getByRole('button', { name: /Continue/ }).first().click()
      await pageA.getByRole('button', { name: 'Reading settings' }).waitFor({ timeout: 20_000 })
      await pageA.getByRole('button', { name: 'Reading settings' }).click()
      const dialog = pageA.getByRole('dialog', { name: 'Reading settings' })
      await dialog.waitFor({ timeout: 8000 })
      const dialogText = await dialog.innerText()
      check('AC-SET-02 reading settings expose text size, typeface, width and background', /Text size/.test(dialogText) && /Typeface/.test(dialogText) && /Width/.test(dialogText) && /Background/.test(dialogText))
      await dialog.getByRole('button', { name: 'Larger' }).click()
      const saveResp = pageA.waitForResponse((r) => /\/api\/auth\/profile/.test(r.url()) && r.request().method() === 'PATCH', { timeout: 10_000 }).catch(() => null)
      await dialog.getByRole('button', { name: 'Set as default' }).click()
      await saveResp
      await pageA.reload()
      await pageA.getByRole('button', { name: 'Reading settings' }).waitFor({ timeout: 20_000 })
      await pageA.getByRole('button', { name: 'Reading settings' }).click()
      const dialogAfter = pageA.getByRole('dialog', { name: 'Reading settings' })
      await dialogAfter.waitFor({ timeout: 8000 })
      const pctAfter = await dialogAfter.innerText()
      const meReading = (await api('GET', '/auth/me')).json.user.preferences?.reading
      check('AC-SET-02 reading settings save to the account and persist across reload', /105%/.test(pctAfter) && Number(meReading?.scale) > 1, `scale=${meReading?.scale} dialog=${pctAfter.replace(/\s+/g, ' ').slice(0, 50)}`)
      await pageA.keyboard.press('Escape')

      // Sidebar collapse preference is remembered per device.
      await pageA.goto(`${base}/app/courses/${subject.id}`)
      const outlineBtn = pageA.getByRole('button', { name: /(Hide|Show) the course outline/ }).first()
      await outlineBtn.waitFor({ timeout: 20_000 })
      const outlineBefore = await pageA.evaluate(() => localStorage.getItem('bm:course-sidebar'))
      await outlineBtn.click()
      await pageA.waitForTimeout(400)
      const outlineAfter = await pageA.evaluate(() => localStorage.getItem('bm:course-sidebar'))
      await pageA.reload()
      await pageA.waitForTimeout(1500)
      const outlineReload = await pageA.evaluate(() => localStorage.getItem('bm:course-sidebar'))
      check('AC-SET-02 sidebar collapse is remembered across reload', outlineBefore !== outlineAfter && outlineReload === outlineAfter, `${outlineBefore} -> ${outlineAfter} -> ${outlineReload}`)
      // Restore the open outline so the later sections can use the course menu.
      await pageA.getByRole('button', { name: /(Hide|Show) the course outline/ }).first().click()
      await pageA.waitForTimeout(400)

      // Profile: avatar and display name are in Account (verified there); the Preferences tab carries preferences only.
      await pageA.goto(`${base}/app/settings?section=preferences`)
      await pageA.waitForTimeout(1200)
      check('AC-SET-01 Preferences carries language, theme, time zone, date format and reading preferences', (await pageA.locator('#cp-timezone').count()) === 1 && (await pageA.locator('#cp-date-format').count()) === 1)
    })

    // -------- Upload through the course UI, persistence, fault injection (AC-DATA-04/08) --------
    await runSection('uploads', async () => {
      await pageA.goto(`${base}/app/courses/${subject.id}`)
      const addMat = pageA.getByRole('button', { name: /^Add materials to/ }).first()
      await addMat.waitFor({ timeout: 20_000 })
      await addMat.click()
      const [chooser] = await Promise.all([
        pageA.waitForEvent('filechooser', { timeout: 10_000 }),
        pageA.getByRole('menuitem', { name: /Upload files/ }).click(),
      ])
      await chooser.setFiles({ name: 'm4-upload.png', mimeType: 'image/png', buffer: PNG_BYTES })
      const filed = await pageA.getByText('Filed under').first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
      await pageA.getByRole('button', { name: 'Show' }).first().click({ timeout: 5000 }).catch(() => undefined)
      await pageA.waitForTimeout(1200)
      await shot(pageA, '19-course-materials-upload')
      const items = (await api('GET', '/companion/items')).json.data
      const uploaded = items.find((i) => i.title === 'm4-upload.png')
      check('AC-DATA-04 an upload from the course lands on disk and is listed in the course materials', filed && Boolean(uploaded) && uploaded.subject_id === subject.id, uploaded ? `id=${uploaded.id} subject=${uploaded.subject_id}` : 'missing')
      const fetched = uploaded ? await pageA.evaluate(async (url) => { const r = await fetch(url); return { status: r.status, bytes: (await r.arrayBuffer()).byteLength } }, uploaded.file_url) : null
      check('AC-DATA-04 the uploaded file is previewable/downloadable at its file URL from the browser', Boolean(fetched) && fetched.status === 200 && fetched.bytes === PNG_BYTES.length, JSON.stringify(fetched))

      // Reload, then sign out and back in: the file and its row are still there.
      await pageA.reload()
      await pageA.getByRole('button', { name: /^Materials/ }).first().click()
      await pageA.getByText('m4-upload.png').first().waitFor({ timeout: 15_000 })
      check('AC-DATA-04 upload is still listed after a reload', true)

      // Sign out (AC-SET-09 part): session revoked, sign-in again shows the same data.
      const cookies = await contextA.cookies()
      const oldToken = cookies.find((c) => c.name === 'bilimind_token')?.value ?? ''
      await pageA.getByRole('button', { name: 'Account · Operator' }).first().click()
      const accountMenu = await pageA.locator('body').innerText()
      check('AC-SET-09 the account menu offers Settings and Sign out (Delete account lives in Settings → Account)', /Settings/.test(accountMenu) && /Sign out/.test(accountMenu))
      await pageA.getByText('Sign out', { exact: true }).click()
      await waitPath(pageA, '/login')
      const revoked = await pageA.evaluate(async (t) => (await fetch('/api/auth/me', { headers: t ? { authorization: `Bearer ${t}` } : {} })).status, oldToken)
      check('AC-SET-09 sign out clears the session and revokes the old token', revoked === 401)
      await login(pageA)
      await waitPath(pageA, '/app')
      await pageA.goto(`${base}/app/courses/${subject.id}`)
      await pageA.getByRole('button', { name: /^Materials/ }).first().click()
      await pageA.getByText('m4-upload.png').first().waitFor({ timeout: 15_000 })
      check('AC-DATA-04 upload is still listed after sign-out and sign-in', true)

      // Fault injection: the files directory refuses writes -> visible error, no row, then retry succeeds.
      const filesDir = join(dataDir, 'files')
      renameSync(filesDir, `${filesDir}.bak`)
      writeFileSync(filesDir, 'blocked')
      let faultShown = false
      try {
        await pageA.goto(`${base}/app/courses/${subject.id}`)
        const matMenu = pageA.getByRole('button', { name: /^Add materials to/ }).first()
        await matMenu.waitFor({ timeout: 20_000 })
        await matMenu.click()
        const [faultChooser] = await Promise.all([
          pageA.waitForEvent('filechooser', { timeout: 10_000 }),
          pageA.getByRole('menuitem', { name: /Upload files/ }).click(),
        ])
        const faultResponse = pageA.waitForResponse((r) => /\/api\/companion\/items\/upload$/.test(r.url()) && r.request().method() === 'POST', { timeout: 10_000 }).catch(() => null)
        await faultChooser.setFiles({ name: 'm4-fault.png', mimeType: 'image/png', buffer: PNG_BYTES })
        const failed = await faultResponse
        const faultBody = failed ? await failed.json().catch(() => null) : null
        // DEV-90: a refused write answers { code, message, hint, retryable }, and the toast shows that message and hint.
        faultShown = await pageA.getByText("m4-fault.png didn't upload").first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false)
        const faultToast = faultBody?.hint ? await pageA.getByText(faultBody.hint).first().innerText({ timeout: 5000 }).catch(() => '') : ''
        const storageAnswer = Boolean(failed && failed.status() >= 500 && /^storage_/.test(faultBody?.code ?? '') && typeof faultBody?.message === 'string' && typeof faultBody?.hint === 'string' && typeof faultBody?.retryable === 'boolean')
        const faultDetail = storageAnswer && faultToast.includes(faultBody.message) && faultToast.includes(faultBody.hint)
        await shot(pageA, '20-upload-failure-toast')
        const itemsAfterFault = (await api('GET', '/companion/items')).json.data
        check('AC-DATA-08 a failed upload shows the real storage message and hint, creates no item row and never reports success', faultShown && faultDetail && !itemsAfterFault.some((i) => i.title === 'm4-fault.png'), faultBody ? `${failed.status()} ${faultBody.code}: ${faultBody.hint}` : 'no storage response')
      } finally {
        rmSync(filesDir, { force: true })
        renameSync(`${filesDir}.bak`, filesDir)
      }
      await pageA.goto(`${base}/app/courses/${subject.id}`)
      const retryMenu = pageA.getByRole('button', { name: /^Add materials to/ }).first()
      await retryMenu.waitFor({ timeout: 20_000 })
      await retryMenu.click()
      const [retryChooser] = await Promise.all([
        pageA.waitForEvent('filechooser', { timeout: 10_000 }),
        pageA.getByRole('menuitem', { name: /Upload files/ }).click(),
      ])
      await retryChooser.setFiles({ name: 'm4-fault.png', mimeType: 'image/png', buffer: PNG_BYTES })
      const retried = await pageA.getByText('Filed under').first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
      const itemsAfterRetry = (await api('GET', '/companion/items')).json.data
      check('AC-DATA-08 retrying the upload after the storage recovers succeeds', retried && itemsAfterRetry.some((i) => i.title === 'm4-fault.png'))

      // A plain 500 without the DEV-90 contract keeps the existing fallback copy and creates no row.
      await pageA.route('**/api/companion/items/upload', (route) => route.request().method() === 'POST'
        ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Something went wrong on this computer.' }) })
        : route.continue())
      try {
        await pageA.goto(`${base}/app/courses/${subject.id}`)
        const plainMenu = pageA.getByRole('button', { name: /^Add materials to/ }).first()
        await plainMenu.waitFor({ timeout: 20_000 })
        await plainMenu.click()
        const [plainChooser] = await Promise.all([
          pageA.waitForEvent('filechooser', { timeout: 10_000 }),
          pageA.getByRole('menuitem', { name: /Upload files/ }).click(),
        ])
        await plainChooser.setFiles({ name: 'm4-plain500.png', mimeType: 'image/png', buffer: PNG_BYTES })
        const fallbackShown = await pageA.getByText("m4-plain500.png didn't upload. Check the connection and try again.").first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false)
        const itemsAfterPlain = (await api('GET', '/companion/items')).json.data
        check('AC-DATA-08 a non-storage 500 keeps the existing fallback copy and creates no item row', fallbackShown && !itemsAfterPlain.some((i) => i.title === 'm4-plain500.png'))
      } finally {
        await pageA.unroute('**/api/companion/items/upload')
      }
    })

    // -------- Cross-cutting: zero external requests, no page errors (AC-EXP-09 viewports) --------
    await runSection('cross-cutting', async () => {
      check('browser made zero requests to any host other than the instance', external.length === 0, external.slice(0, 5).join(' '))
      check('no uncaught page errors during the run', errorsOnPage.length === 0, errorsOnPage.slice(0, 3).join(' | '))
      const logFile = join(dataDir, 'logs', 'acceptance.jsonl')
      const logText = existsSync(logFile) ? readFileSync(logFile, 'utf8') : ''
      check('host acceptance log shows no egress to bilimind.com', !/bilimind\.com/i.test(logText) && !/"action":"egress_blocked"/.test(logText))
    })

    // -------- Mobile and tablet viewports (AC-EXP-09) --------
    await runSection('mobile', async () => {
      const storageState = await contextA.storageState()
      const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', storageState, acceptDownloads: true })
      const p = await phone.newPage()
      track(p)
      trackErrors(p)
      await p.goto(`${base}/app/notes/${welcome.id}`)
      await p.getByText(PHRASE).first().waitFor({ timeout: 20_000 })
      const more = p.getByRole('button', { name: 'More for this page' })
      await more.waitFor({ timeout: 10_000 })
      await more.click()
      const pending = p.waitForEvent('download', { timeout: 20_000 }).catch(() => null)
      await p.getByText('Download as Markdown', { exact: true }).click()
      const dl = await pending
      check('AC-EXP-09 phone browser can export/download a page (Markdown) with no dead button', Boolean(dl) && dl.suggestedFilename() === 'Welcome to BiliMind.md', dl?.suggestedFilename() ?? 'no download')
      await shot(p, '21-phone-note-page')
      // The course menu's host exports are reachable from the phone sheet too (DEV-106).
      await p.goto(`${base}/app/courses/${subject.id}`)
      const phoneActions = p.getByRole('button', { name: 'Course actions' }).first()
      await phoneActions.waitFor({ timeout: 20_000 })
      await phoneActions.click()
      const phoneIcsButton = p.getByRole('button', { name: 'Download calendar (.ics)', exact: true }).first()
      await phoneIcsButton.waitFor({ timeout: 10_000 })
      const phoneIcsPending = p.waitForEvent('download', { timeout: 30_000 }).catch(() => null)
      await phoneIcsButton.click()
      const phoneIcs = await phoneIcsPending
      check('AC-EXP-09 phone browser downloads the course calendar (.ics) from the course menu', Boolean(phoneIcs) && phoneIcs.suggestedFilename() === 'Learning how to learn – calendar.ics', phoneIcs?.suggestedFilename() ?? 'no download')
      await p.goto(`${base}/app/settings`)
      await p.getByRole('heading', { level: 2, name: 'Usage' }).waitFor({ timeout: 20_000 })
      const phoneUsageOverflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      await shot(p, '22-phone-settings-usage')
      await p.goto(`${base}/app/settings?section=preferences`)
      await p.locator('main [role=switch]').first().waitFor({ timeout: 20_000 })
      const phoneOverflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      await shot(p, '23-phone-settings-preferences')
      check('AC-EXP-09 phone settings (Usage and Preferences) has no horizontal overflow', phoneOverflow === false && phoneUsageOverflow === false, `usage=${phoneUsageOverflow} prefs=${phoneOverflow}`)
      await phone.close()

      const tablet = await browser.newContext({ viewport: { width: 768, height: 1024 }, locale: 'en-US', storageState })
      const t = await tablet.newPage()
      track(t)
      await t.goto(`${base}/app/settings?section=preferences`)
      await t.locator('main [role=switch]').first().waitFor({ timeout: 20_000 })
      const tabletOverflow = await t.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      await shot(t, '24-tablet-settings-preferences')
      check('tablet settings page has no horizontal overflow', tabletOverflow === false)
      await tablet.close()
    })

    // -------- Data management: real full backup → restore → delete-all (AC-EXP-04..08, AC-SET-06/09, AC-HOST-03, AC-DATA-06/10) --------
    await runSection('data-management', async () => {
      const preBootstrap = (await api('GET', '/companion/bootstrap')).json.data
      const preName = (await api('GET', '/auth/me')).json.user.name
      const preCredentials = (await api('GET', '/credentials')).json.data
      const titleList = (data) => [...data.subjects.map((s) => s.title)].sort()
      const idList = (rows) => rows.map((r) => r.id).sort()
      const preTitles = titleList(preBootstrap)
      const preItems = idList(preBootstrap.items)
      const preCards = idList(preBootstrap.cards)
      const preDeadlines = idList(preBootstrap.deadlines)

      // Full backup through Settings → Account: real job, real zip download.
      await pageA.goto(`${base}/app/settings?section=account`)
      await pageA.getByRole('heading', { level: 2, name: 'Profile' }).waitFor({ timeout: 20_000 })
      const backup = await downloadFrom(() => pageA.getByRole('button', { name: 'Download full backup' }).click(), 45_000)
      await pageA.getByText('Backup downloaded.').last().waitFor({ timeout: 20_000 }).catch(() => undefined)
      let backupNames = []
      let manifest = null
      if (backup) {
        try {
          const entries = unzipSync(new Uint8Array(backup.bytes))
          backupNames = Object.keys(entries)
          manifest = JSON.parse(strFromU8(entries['manifest.json'] ?? new Uint8Array()))
        } catch { /* asserted below */ }
      }
      const uploadedItem = (await api('GET', '/companion/items')).json.data.find((i) => i.title === 'm4-upload.png')
      check('AC-EXP-04/05 Full backup in Settings downloads a real backup zip with manifest, DB, uploads, config and logs, no secrets',
        Boolean(backup) && /^bilimind-backup-\d{8}T\d{6}Z\.zip$/.test(backup.name)
        && backupNames.includes('manifest.json') && backupNames.includes('companion.db')
        && backupNames.includes('config/config.json') && backupNames.includes('logs/acceptance.jsonl')
        && backupNames.some((n) => n.startsWith('files/') && n.endsWith('.png'))
        && !backupNames.includes('auth.json') && !backupNames.includes('keys.json') && !backupNames.includes('master.key')
        && manifest?.format === 'bilimind-backup/1' && manifest?.secrets_included === false && manifest?.sqlite_user_version === 3
        && Boolean(uploadedItem),
        backup ? `${backup.name} entries=${backupNames.length} format=${manifest?.format}` : 'no download')
      const dataStatus = (await api('GET', '/data/status')).json?.data
      check('AC-HOST-03 /api/data/status reports the schema and stored backup after the UI backup',
        Boolean(dataStatus) && dataStatus.schema_version === 3 && dataStatus.storage?.writable === true && dataStatus.active_job === null && dataStatus.backups?.count >= 1,
        JSON.stringify({ schema: dataStatus?.schema_version, backups: dataStatus?.backups?.count, active: dataStatus?.active_job }))
      await shot(pageA, '25-settings-account-full-backup')

      // Mutate after the backup so the restore has something to undo.
      await post('/companion/subjects', { title: 'After Backup' })
      await api('PATCH', '/auth/profile', { body: { name: 'Grace Hopper' } })
      check('setup: data changed after the backup', (await api('GET', '/companion/subjects')).json.data.some((s) => s.title === 'After Backup') && (await api('GET', '/auth/me')).json.user.name === 'Grace Hopper')

      // Restore failure path: a corrupt .zip is rejected by the server; the dialog keeps live data and can retry.
      await pageA.goto(`${base}/app/settings?section=account`)
      await pageA.getByRole('heading', { level: 2, name: 'Profile' }).waitFor({ timeout: 20_000 })
      await pageA.getByRole('button', { name: 'Restore from a backup…' }).click()
      const restoreDialog = pageA.getByRole('dialog')
      await restoreDialog.getByRole('heading', { name: 'Restore from a backup' }).waitFor({ timeout: 10_000 })
      await restoreDialog.locator('input[type="file"]').setInputFiles({ name: 'broken-backup.zip', mimeType: 'application/zip', buffer: Buffer.from('PK\x03\x04this is not a real backup') })
      await restoreDialog.getByText(/broken-backup\.zip/).waitFor({ timeout: 5_000 })
      await restoreDialog.getByRole('button', { name: 'Restore everything' }).click()
      const restoreFailed = await restoreDialog.getByText("The backup couldn't be restored. Nothing was changed.").first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
      const stillMutated = (await api('GET', '/companion/subjects')).json.data.some((s) => s.title === 'After Backup')
      check('AC-EXP-08 a bad backup shows a clear restore error, keeps the dialog and leaves live data untouched', restoreFailed && stillMutated && (await restoreDialog.getByRole('button', { name: 'Keep everything' }).isEnabled()))
      await shot(pageA, '26-settings-account-restore-failure')

      // Retry with the real backup: the restore succeeds, reloads and brings the data back to the backup point.
      await restoreDialog.locator('input[type="file"]').setInputFiles({ name: backup.name, mimeType: 'application/zip', buffer: backup.bytes })
      await restoreDialog.getByText(new RegExp(backup.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).waitFor({ timeout: 5_000 }).catch(() => undefined)
      const reloaded = pageA.waitForEvent('framenavigated', (frame) => frame === pageA.mainFrame(), { timeout: 40_000 }).catch(() => null)
      await restoreDialog.getByRole('button', { name: 'Restore everything' }).click()
      await pageA.getByText('Backup restored. Reloading…').waitFor({ timeout: 25_000 }).catch(() => undefined)
      await reloaded
      await pageA.getByRole('heading', { level: 2, name: 'Profile' }).waitFor({ timeout: 30_000 })
      const postBootstrap = (await api('GET', '/companion/bootstrap')).json.data
      const postName = (await api('GET', '/auth/me')).json.user.name
      const postCredentials = (await api('GET', '/credentials')).json.data
      const fileAfterRestore = uploadedItem ? (await fetch(`${base}/api/companion-files/${uploadedItem.id}`, { headers: { authorization: `Bearer ${token}` } })).status : 0
      const preRestoreDirs = existsSync(join(dataDir, 'backups')) ? readdirSync(join(dataDir, 'backups')).filter((n) => n.startsWith('pre-restore-')) : []
      check('AC-EXP-06/AC-DATA-06 restoring from the downloaded backup brings the backup state back and keeps the session signed in',
        JSON.stringify(titleList(postBootstrap)) === JSON.stringify(preTitles)
          && !postBootstrap.subjects.some((s) => s.title === 'After Backup')
          && postName === preName && postName === 'Operator'
          && JSON.stringify(idList(postBootstrap.items)) === JSON.stringify(preItems)
          && JSON.stringify(idList(postBootstrap.cards)) === JSON.stringify(preCards)
          && JSON.stringify(idList(postBootstrap.deadlines)) === JSON.stringify(preDeadlines)
          && JSON.stringify(postCredentials.map((c) => [c.provider, c.active, c.last_four])) === JSON.stringify(preCredentials.map((c) => [c.provider, c.active, c.last_four]))
          && fileAfterRestore === 200 && preRestoreDirs.length >= 1,
        `titles=${titleList(postBootstrap).join(',')} name=${postName} file=${fileAfterRestore} snapshots=${preRestoreDirs.length}`)
      await shot(pageA, '27-settings-account-restored')

      // Delete all data for real from Settings → Account.
      await pageA.getByRole('button', { name: 'Delete my account' }).click()
      const deleteDialog = pageA.getByRole('dialog')
      await deleteDialog.getByRole('heading', { name: 'Delete all data on this instance' }).waitFor({ timeout: 10_000 })
      await deleteDialog.getByLabel('Type DELETE to confirm').fill('DELETE')
      await deleteDialog.getByRole('button', { name: 'Delete everything' }).click()
      await pageA.getByText('All data on this instance was deleted.').waitFor({ timeout: 30_000 })
      await waitPath(pageA, '/app')
      await pageA.getByText('Get set up').first().waitFor({ timeout: 20_000 }).catch(() => undefined)
      await pageA.waitForTimeout(800)

      // The UI session survived the delete; sign in again through the API for the checks (other sessions were cleared).
      const relogin = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })
      const freshToken = (await relogin.json()).token
      const apiAfter = (method, path) => api(method, path, { tok: freshToken })
      const emptyBootstrap = (await apiAfter('GET', '/companion/bootstrap')).json.data
      const emptyModules = ['goals', 'subjects', 'slots', 'sessions', 'items', 'topics', 'deadlines', 'cards', 'plan_tasks', 'signals', 'connections', 'checks']
      const stillSomewhere = emptyModules.filter((key) => (emptyBootstrap[key] ?? []).length > 0)
      const credsEmpty = (await apiAfter('GET', '/credentials')).json.data.length === 0
      const backupsEmpty = (await apiAfter('GET', '/data/backups')).json.data.length === 0
      const backupsDirEmpty = readdirSync(join(dataDir, 'backups')).length === 0
      const filesEmpty = readdirSync(join(dataDir, 'files')).length === 0
      const configGone = !existsSync(join(dataDir, 'config', 'config.json'))
      const keysGone = !existsSync(join(dataDir, 'keys.json'))
      const authKept = existsSync(join(dataDir, 'auth.json'))
      const logText = existsSync(join(dataDir, 'logs', 'acceptance.jsonl')) ? readFileSync(join(dataDir, 'logs', 'acceptance.jsonl'), 'utf8') : ''
      const bodyAfter = await pageA.locator('body').innerText()
      check('AC-EXP-07/AC-SET-09/AC-DATA-10 Delete my account really deletes all data and files with no residue, keeps sign-in and lands on an empty app',
        stillSomewhere.length === 0 && credsEmpty && backupsEmpty && backupsDirEmpty && filesEmpty && configGone && keysGone && authKept
          && (await apiAfter('GET', '/auth/me')).json?.user?.name === 'Operator'
          && logText.includes('"action":"delete-all"') && !logText.includes('"action":"backup"')
          && /Get set up/.test(bodyAfter) && !/Learning how to learn/.test(bodyAfter) && /New chat|Today/.test(bodyAfter),
        `nonEmpty=${stillSomewhere.join(',')} files=${filesEmpty} config=${configGone} keys=${keysGone} auth=${authKept}`)
      await shot(pageA, '28-settings-account-deleted-empty')
    })

    await contextA.close()
  }
} catch (error) {
  failed++
  console.log(`FAIL e2e-m4b run threw: ${error instanceof Error ? error.stack : String(error)}`)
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

if (skipped) {
  if (strict) {
    console.log('e2e-m4b: FAIL browser run was skipped in strict mode (CI / BILIMIND_E2E_STRICT=1)')
    process.exit(1)
  }
  console.log('e2e-m4b: skipped (no browser run; set BILIMIND_E2E_STRICT=1 to make a skip fail)')
  process.exit(0)
}
console.log(`e2e-m4b: ${failed === 0 ? 'all checks passed' : `${failed} check(s) failed`}`)
process.exit(failed === 0 ? 0 : 1)
