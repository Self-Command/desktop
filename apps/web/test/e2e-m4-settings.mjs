// Browser end-to-end check of the M4 settings, integrations, data-management and custom
// provider screens (DEV-93): the built web host serves the SPA and the real auth/profile/
// bootstrap endpoints; the M4 API routes (DEV-89 / DEV-90 / DEV-94 contracts) are answered
// by a contract-shaped mock in this script so the UI can be verified before those host
// routes are merged. Run after `pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build`:
//
//   node apps/web/test/e2e-m4-settings.mjs
//
// Like e2e-m1.mjs: needs a Chrome/Edge binary or a Playwright Chromium; no browser → SKIP (exit 0)
// unless CI=true or BILIMIND_E2E_STRICT=1.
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
const dir = mkdtempSync(join(tmpdir(), 'bm-web-m4-e2e-'))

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

const ISO = '2026-12-25T10:00:00.000Z'
const mock = {
  usage: {
    plan: 'local',
    plan_ai: true,
    own_key: true,
    self_hosted: true,
    session_hours: 24,
    session: { percent: 8, resets_at: '2026-12-26T00:00:00.000Z' },
    week: { percent: 3, resets_at: '2026-12-28T00:00:00.000Z' },
    credits: 0,
    credits_expire_at: null,
    packs: [],
    on: [
      { stage: 'companion_ask', usd: 0.08, percent: 48 },
      { stage: 'expand_node', usd: 0.05, percent: 31 },
      { stage: 'outline', usd: 0.02, percent: 12 },
      { stage: 'companion_gaps', usd: 0.015, percent: 9 },
    ],
    today_usd: 0.42,
    week_usd: 3.1,
    caps: { run_usd: 5, day_usd: 5 },
  },
  usageFail: false,
  usageEmpty: false,
  credentials: [
    { id: 2, provider: 'deepseek', label: null, last_four: 'wxyz', active: true, created_at: ISO, last_used_at: null, base_url: null, models: { fast: 'deepseek-chat', smart: 'deepseek-reasoner' } },
  ],
  credentialServerError: null,
  feedUrl: null,
  feedToken: 1,
  classroom: { available: false, connected: false, courses: 0, last_synced_at: null, error: null },
  classroomConnectUrl: null,
  mcp: [],
  extraConnections: [],
  icsSyncs: 0,
  disconnectFail: false,
  youtubeNotConfigured: false,
  backupFail: false,
  restoreFail: false,
  deleteFail: false,
  requests: [],
}

const jobSpecs = []
function jobSpec(kind, failure) {
  const spec = { id: `job-${kind}-${jobSpecs.length + 1}`, kind, failure, polls: 0 }
  jobSpecs.push(spec)
  return spec
}
function jobFor(spec, polls) {
  const base = {
    id: spec.id,
    kind: spec.kind,
    state: 'running',
    phase: spec.kind === 'backup' ? 'snapshot' : spec.kind === 'restore' ? 'extract' : 'wipe',
    progress: { percent: 0, bytes_done: 0, bytes_total: 0, files_done: 0, files_total: 0 },
    started_at: ISO,
    finished_at: null,
    result: null,
    error: null,
  }
  if (spec.kind === 'backup') {
    if (polls <= 1) return { ...base, state: 'running', phase: 'snapshot', progress: { ...base.progress, percent: 15 } }
    if (polls === 2) return { ...base, state: 'running', phase: 'files', progress: { ...base.progress, percent: 55 } }
    if (spec.failure) {
      return { ...base, state: 'failed', phase: 'files', finished_at: ISO, error: { code: 'storage_full', message: 'The disk is full.', hint: 'Free up space on the server.', retryable: true } }
    }
    return {
      ...base,
      state: 'ready',
      phase: 'done',
      finished_at: ISO,
      progress: { ...base.progress, percent: 100 },
      result: {
        backup_id: 'bilimind-backup-20261225T000000Z.zip',
        filename: 'bilimind-backup-20261225T000000Z.zip',
        size_bytes: 2048,
        sha256: 'abc',
        created_at: ISO,
        download_url: '/api/data/backups/bilimind-backup-20261225T000000Z.zip/download',
      },
    }
  }
  if (spec.kind === 'restore') {
    if (polls <= 1) return { ...base, state: 'running', phase: 'validate', progress: { ...base.progress, percent: 75 } }
    if (polls === 2) return { ...base, state: 'running', phase: 'install', progress: { ...base.progress, percent: 92 } }
    if (spec.failure) {
      return { ...base, state: 'failed', phase: 'validate', finished_at: ISO, error: { code: 'integrity_failed', message: 'The archive hash does not match.', retryable: false } }
    }
    return {
      ...base,
      state: 'done',
      phase: 'done',
      finished_at: ISO,
      progress: { ...base.progress, percent: 100 },
      result: { source: 'upload', backup_id: null, restored_at: ISO, files_restored: 1, bytes_restored: 2048, schema_version: 1, migrated_from: null, pre_restore_snapshot: 'pre-restore-test' },
    }
  }
  if (polls <= 1) return { ...base, state: 'running', phase: 'wipe', progress: { ...base.progress, percent: 5 } }
  if (polls === 2) return { ...base, state: 'running', phase: 'cleanup', progress: { ...base.progress, percent: 95 } }
  if (spec.failure) {
    return { ...base, state: 'failed', phase: 'wipe', finished_at: ISO, error: { code: 'delete_failed', message: 'The wipe stopped part way.', retryable: true } }
  }
  return {
    ...base,
    state: 'done',
    phase: 'done',
    finished_at: ISO,
    progress: { ...base.progress, percent: 100 },
    result: { deleted_at: ISO, deleted: { files: 0, bytes: 0, backups: 0 }, kept: ['auth.json', 'master.key'], irreversible: true },
  }
}

function safeJson(text) {
  try { return JSON.parse(text) } catch { return text }
}

async function installMocks(page) {
  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const method = request.method()
    const pathname = url.pathname.replace(/^\/api/, '')
    const bodyText = request.postData()
    mock.requests.push({ method, path: pathname, query: url.search, body: bodyText ? safeJson(bodyText) : null })

    const json = (status, body) => route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(body) })

    if (pathname === '/companion/bootstrap' && method === 'GET' && mock.extraConnections.length) {
      const response = await route.fetch()
      const payload = await response.json()
      payload.data.connections = [...(payload.data.connections ?? []), ...mock.extraConnections]
      return route.fulfill({ response, json: payload })
    }
    if (pathname === '/companion/usage' && method === 'GET') {
      if (mock.usageFail) return json(500, { message: 'The ledger could not be read.' })
      if (mock.usageEmpty) {
        return json(200, { data: { ...mock.usage, on: [], today_usd: 0, week_usd: 0, session: { percent: 0, resets_at: '2026-12-26T00:00:00.000Z' } } })
      }
      return json(200, { data: mock.usage })
    }
    if (pathname === '/credentials' && method === 'GET') return json(200, { data: mock.credentials })
    if (pathname === '/credentials' && method === 'POST') {
      const body = safeJson(bodyText ?? '{}')
      if (mock.credentialServerError) return json(422, { message: 'Some of those details need fixing.', errors: mock.credentialServerError })
      const created = {
        id: 3,
        provider: body.provider,
        label: body.label ?? null,
        last_four: typeof body.key === 'string' ? body.key.slice(-4) : '',
        active: true,
        created_at: ISO,
        last_used_at: null,
        base_url: body.provider === 'custom' ? (body.base_url ?? null) : null,
        models: body.models ?? (body.provider === 'deepseek' ? { fast: 'deepseek-chat', smart: 'deepseek-reasoner' } : null),
      }
      mock.credentials = [...mock.credentials.map((row) => ({ ...row, active: false })), created]
      return json(201, { data: created })
    }
    if (pathname === '/companion/feed' && method === 'GET') return json(200, { data: { url: mock.feedUrl } })
    if (pathname === '/companion/feed' && method === 'POST') {
      mock.feedUrl = `http://127.0.0.1/api/companion/feed/${mock.feedToken++}.ics`
      return json(200, { data: { url: mock.feedUrl } })
    }
    if (pathname === '/companion/imports/classroom' && method === 'GET') return json(200, { data: mock.classroom })
    if (pathname === '/companion/imports/classroom/connect' && method === 'POST') {
      if (mock.classroomConnectUrl) return json(200, { data: { url: mock.classroomConnectUrl } })
      return json(503, { message: 'Google Classroom is not configured on this server. Add a Google sign-in client to turn it on.', code: 'not_configured', retryable: true })
    }
    if (pathname === '/companion/imports/classroom/sync' && method === 'POST') {
      const connection = { id: 'classroom-conn-1', kind: 'classroom', label: 'Google Classroom', url: null, site_url: null, status: 'ok', last_synced_at: ISO, error: null, meta: {}, state: 'workingChecked' }
      mock.classroom = { available: true, connected: true, courses: 3, last_synced_at: ISO, error: null }
      mock.extraConnections = [...mock.extraConnections.filter((row) => row.kind !== 'classroom'), connection]
      return json(200, { data: { connection, courses: 3, deadlines: 2, moved: 0 } })
    }
    if (pathname === '/companion/mcp/connections' && method === 'GET') return json(200, { data: mock.mcp })
    if (pathname.startsWith('/companion/mcp/connections/') && method === 'DELETE') {
      const id = decodeURIComponent(pathname.split('/').pop() ?? '')
      mock.mcp = mock.mcp.filter((row) => row.id !== id)
      return route.fulfill({ status: 204 })
    }
    if (pathname === '/companion/ingest/ics' && method === 'POST') {
      mock.icsSyncs += 1
      const first = mock.icsSyncs === 1
      const connection = {
        id: 'ics-conn-1',
        kind: 'ics',
        label: 'Timetable',
        url: 'https://calendar.example.edu/timetable.ics',
        site_url: null,
        status: 'ok',
        last_synced_at: first ? null : ISO,
        error: null,
        meta: {},
        state: first ? 'linkMade' : 'workingChecked',
      }
      mock.extraConnections = [...mock.extraConnections.filter((row) => row.kind !== 'ics'), connection]
      return json(200, {
        data: {
          connection,
          created: first ? { slots: 2, sessions: 1, deadlines: 0 } : { slots: 0, sessions: 0, deadlines: 0 },
          updated: first ? 0 : 2,
        },
      })
    }
    if (pathname.startsWith('/companion/connections/') && method === 'DELETE') {
      if (mock.disconnectFail) return json(500, { message: 'The connection could not be removed.' })
      const id = decodeURIComponent(pathname.split('/').pop() ?? '')
      mock.extraConnections = mock.extraConnections.filter((row) => row.id !== id)
      if (id === 'classroom-conn-1') mock.classroom = { ...mock.classroom, connected: false }
      return route.fulfill({ status: 204 })
    }
    if (pathname === '/companion/imports/youtube' && method === 'POST') {
      if (mock.youtubeNotConfigured) {
        return json(503, { message: 'YouTube import is not configured on this server. Set BILIMIND_YOUTUBE_API_KEY to turn it on.', code: 'not_configured', retryable: true })
      }
      const page = { id: 'yt-page-1', kind: 'page', title: 'Calculus playlist', meta: {}, updated_at: ISO }
      const items = [{ id: 'yt-item-1', kind: 'link', title: 'Derivatives', meta: {}, updated_at: ISO }]
      return json(200, { data: { page, items, created: 2, updated: 1, unchanged: 0 } })
    }
    if (pathname === '/data/jobs' && method === 'GET') return json(200, { data: [] })
    if (pathname === '/data/backup' && method === 'POST') {
      const spec = jobSpec('backup', mock.backupFail)
      return json(202, { data: jobFor(spec, 0) })
    }
    if (pathname === '/data/restore' && method === 'POST') {
      const spec = jobSpec('restore', mock.restoreFail)
      return json(202, { data: jobFor(spec, 0) })
    }
    if (pathname === '/data/delete' && method === 'POST') {
      const spec = jobSpec('delete', mock.deleteFail)
      return json(202, { data: jobFor(spec, 0) })
    }
    const jobMatch = pathname.match(/^\/data\/jobs\/([^/]+)$/)
    if (jobMatch && method === 'GET') {
      const spec = jobSpecs.find((row) => row.id === jobMatch[1])
      if (!spec) return json(404, { code: 'job_not_found', message: 'That job was not found.', retryable: false })
      spec.polls += 1
      return json(200, { data: jobFor(spec, spec.polls) })
    }
    const downloadMatch = pathname.match(/^\/data\/backups\/([^/]+)\/download$/)
    if (downloadMatch && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/zip',
        headers: {
          'content-disposition': `attachment; filename="${decodeURIComponent(downloadMatch[1])}"`,
          'cache-control': 'no-store',
        },
        body: Buffer.from('PK\x03\x04mock-backup'),
      })
    }

    return route.continue()
  })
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
    const login = async (page, password) => {
      await page.getByRole('textbox', { name: /password/i }).fill(password)
      await page.getByRole('button', { name: /^sign in$/i }).click()
    }
    const waitPath = (page, pathname) => page.waitForURL((url) => url.pathname === pathname, { timeout: 15_000 })

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    await installMocks(page)

    // --- Sign in ---------------------------------------------------------------------------
    await page.goto(`${base}/app/settings`)
    await waitPath(page, '/login')
    await login(page, PASSWORD)
    await page.waitForURL((url) => url.pathname === '/app/settings', { timeout: 15_000 })

    // --- 1. Web settings: 9 tabs, default Usage, unknown section falls back -------------------
    await page.getByRole('heading', { level: 2, name: 'Usage' }).waitFor({ timeout: 15_000 })
    const tabs = await page.locator('nav[aria-label="Settings"] button').evaluateAll((els) => els.map((el) => el.textContent.trim()))
    check('Web settings shows the 9 tabs in the official order', JSON.stringify(tabs) === JSON.stringify(['Usage', 'Spending', 'Preferences', 'Integrations', 'Account', 'Plan & billing', 'API keys', 'Team', 'Local logs']), tabs.join(' | '))
    check('/app/settings defaults to Usage on the web host', (await page.getByRole('button', { name: 'Usage', exact: true }).getAttribute('aria-current')) === 'page')
    await page.goto(`${base}/app/settings?section=not-a-section`)
    await page.getByRole('heading', { level: 2, name: 'Usage' }).waitFor({ timeout: 15_000 })
    check('an unknown section falls back to Usage, never a blank page', (await page.getByRole('button', { name: 'Usage', exact: true }).getAttribute('aria-current')) === 'page')

    // --- 2. Usage: real ledger numbers, no plan/credits/packs ---------------------------------
    await page.getByText('$0.42').waitFor({ timeout: 15_000 })
    const usageText = await page.locator('main').innerText()
    check('Usage shows today, the daily cap and the percent of limit', usageText.includes('$0.42') && usageText.includes('of $5.00') && usageText.includes('8% of daily limit') && usageText.includes('Resets at'))
    check('Usage shows this week and the by-stage split', usageText.includes('$3.10') && usageText.includes('This week by kind of work') && usageText.includes('Chat 48%') && usageText.includes('Lessons 31%') && usageText.includes('Building courses 12%') && usageText.includes('Maps 9%'))
    check('Usage renders no Pro upgrade, credits or packs on a self-hosted instance', !/Upgrade to Pro|Credits|Top up|per month/i.test(usageText))
    const barValue = await page.getByRole('progressbar', { name: 'Today' }).getAttribute('aria-valuenow')
    check('Usage progress bar carries aria-valuenow', barValue === '8', String(barValue))

    // Usage → Spending link
    await page.getByRole('link', { name: 'Limits, by course and recent calls' }).click()
    await page.waitForURL((url) => url.searchParams.get('section') === 'spending', { timeout: 10_000 })
    await page.getByText('daily limit', { exact: false }).first().waitFor({ timeout: 15_000 })
    check('the Usage → Spending link opens the Spending tab', (await page.getByRole('button', { name: 'Spending', exact: true }).getAttribute('aria-current')) === 'page')

    // Usage empty ledger
    mock.usageEmpty = true
    await page.goto(`${base}/app/settings?section=usage`)
    await page.getByText('No cost recorded this week yet.').waitFor({ timeout: 15_000 })
    const usageEmptyText = await page.locator('main').innerText()
    check('Usage with an empty ledger says costs appear after the first request', usageEmptyText.includes('Costs appear here after your first request to your model provider.') && usageEmptyText.includes('$0.00'))
    mock.usageEmpty = false

    // Usage failure + retry
    mock.usageFail = true
    await page.goto(`${base}/app/settings?section=usage`)
    await page.getByText("Your usage didn't load.").waitFor({ timeout: 15_000 })
    const failText = await page.locator('main').innerText()
    check('Usage load failure shows an alert with the reason and Retry', failText.includes('The ledger could not be read.') && (await page.getByRole('button', { name: 'Try again' }).isVisible()))
    mock.usageFail = false
    await page.getByRole('button', { name: 'Try again' }).click()
    await page.getByText('$0.42').waitFor({ timeout: 15_000 })
    check('Usage Retry loads the real numbers again', true)

    // Usage with no key: guidance, no fake spend
    mock.credentials = []
    await page.goto(`${base}/app/settings?section=usage`)
    await page.getByText('No AI provider yet').waitFor({ timeout: 15_000 })
    const noKeyText = await page.locator('main').innerText()
    const addKeyLink = page.getByRole('link', { name: 'Add an AI key' })
    check('Usage with no key guides to add one instead of showing fake spend', noKeyText.includes('Add a DeepSeek, OpenRouter or custom provider key to start using AI.') && (await addKeyLink.getAttribute('href')) === '/app/settings?section=keys')
    mock.credentials = [
      { id: 2, provider: 'deepseek', label: null, last_four: 'wxyz', active: true, created_at: ISO, last_used_at: null, base_url: null, models: { fast: 'deepseek-chat', smart: 'deepseek-reasoner' } },
    ]

    // --- 3. API keys: custom OpenAI-compatible provider ---------------------------------------
    await page.goto(`${base}/app/settings?section=keys`)
    await page.getByRole('heading', { level: 2, name: 'API keys' }).waitFor({ timeout: 15_000 })
    await page.getByText('In use: DeepSeek · fast deepseek-chat · smart deepseek-reasoner').waitFor({ timeout: 15_000 })
    const keysText = await page.locator('main').innerText()
    check('API keys shows the active provider summary and keeps the existing key row', keysText.includes('DeepSeek') && keysText.includes('wxyz') && keysText.includes('In use'))
    await page.getByRole('button', { name: 'Paste your own key' }).click()
    await page.locator('#cred-provider').selectOption('custom')
    await page.getByLabel('Base URL').waitFor({ timeout: 10_000 })
    check('choosing Custom shows Base URL, Fast model and Smart model', (await page.getByLabel('Base URL').isVisible()) && (await page.getByLabel('Fast model').isVisible()) && (await page.getByLabel('Smart model').isVisible()))

    // client validation: empty form does not hit the network
    const credentialPosts = () => mock.requests.filter((row) => row.method === 'POST' && row.path === '/credentials').length
    const postsBefore = credentialPosts()
    await page.getByRole('button', { name: 'Save key' }).click()
    await page.getByText('Enter the base URL of your OpenAI-compatible endpoint.').waitFor({ timeout: 5_000 })
    const validationText = await page.locator('form').innerText()
    check('custom provider validation names each missing field', validationText.includes('Enter the model name for fast work.') && validationText.includes('Enter the API key for this endpoint.'))
    check('custom provider client validation sends no request', credentialPosts() === postsBefore)

    // official BiliMind host is refused client-side
    await page.getByLabel('Base URL').fill('https://desktop-api.bilimind.com/v1')
    await page.getByLabel('Fast model').fill('gpt-4o-mini')
    await page.getByLabel('Secret key').fill('sk-custom-secret-1234567890')
    await page.getByRole('button', { name: 'Save key' }).click()
    await page.getByText("The official BiliMind service can't be used here. Enter your own OpenAI-compatible endpoint.").waitFor({ timeout: 5_000 })
    check('a bilimind.com base URL is refused before any request', credentialPosts() === postsBefore)

    // save a valid custom provider
    await page.getByLabel('Base URL').fill('https://api.example.com/v1/')
    await page.getByLabel('Smart model').fill('gpt-4o')
    await page.getByRole('button', { name: 'Save key' }).click()
    await page.getByText('Custom provider saved and in use.').waitFor({ timeout: 10_000 })
    const post = mock.requests.slice().reverse().find((row) => row.method === 'POST' && row.path === '/credentials')
    check('custom provider POST sends base_url (trailing slash stripped) and models {fast, smart}',
      post && post.body.provider === 'custom' && post.body.base_url === 'https://api.example.com/v1' && post.body.models?.fast === 'gpt-4o-mini' && post.body.models?.smart === 'gpt-4o' && post.body.key === 'sk-custom-secret-1234567890',
      JSON.stringify(post?.body))
    await page.getByText('In use: Custom (api.example.com) · fast gpt-4o-mini · smart gpt-4o').waitFor({ timeout: 10_000 })
    const afterSaveText = await page.locator('main').innerText()
    check('saved custom provider shows summary, host and models, and never echoes the key', afterSaveText.includes('Custom') && afterSaveText.includes('api.example.com') && afterSaveText.includes('fast: gpt-4o-mini') && afterSaveText.includes('smart: gpt-4o') && afterSaveText.includes('7890') && !afterSaveText.includes('sk-custom-secret-1234567890'))
    check('the form closes and clears after a successful save', !(await page.getByLabel('Base URL').isVisible().catch(() => false)))

    // server-side 422 maps onto the field and keeps what was typed
    mock.credentialServerError = { base_url: ['That base URL is not reachable from this server.'] }
    await page.getByRole('button', { name: 'Paste your own key' }).click()
    await page.locator('#cred-provider').selectOption('custom')
    await page.getByLabel('Base URL').fill('https://api.other.example/v1')
    await page.getByLabel('Fast model').fill('model-a')
    await page.getByLabel('Secret key').fill('sk-another-secret-0000')
    await page.getByRole('button', { name: 'Save key' }).click()
    await page.getByText('That base URL is not reachable from this server.').waitFor({ timeout: 10_000 })
    check('a 422 from the server lands on the field and keeps the input', (await page.getByLabel('Base URL').inputValue()) === 'https://api.other.example/v1')
    mock.credentialServerError = null
    await page.getByRole('button', { name: 'Cancel' }).click()

    // --- 4. Integrations: directory, search, filters, deep links -------------------------------
    mock.requests.length = 0
    await page.goto(`${base}/app/settings?section=integrations`)
    await page.getByRole('heading', { level: 2, name: 'Integrations' }).waitFor({ timeout: 15_000 })
    await page.locator('[data-integration]').first().waitFor({ timeout: 15_000 })
    const rowCount = await page.locator('[data-integration]').count()
    const directoryText = await page.locator('main').innerText()
    const groupsPresent = ['School', 'Calendar', 'Files & notes', 'Videos & courses', 'Cards', 'AI assistants', 'Chat & email'].every((name) => directoryText.includes(name))
    check('Integrations lists all 20 official entries in 7 groups', rowCount === 20 && groupsPresent, `rows=${rowCount}`)
    check('entries use the official descriptions', directoryText.includes('Courses, files by week, assignments, quizzes and grades, kept current') && directoryText.includes('A set becomes BiliMind cards: paste its Export text'))
    check('hosted entries show the self-hosted unavailable state and no Connect button',
      (await page.locator('[data-integration="moodle"]').innerText()).includes('Not available on this self-hosted instance') && !(await page.locator('[data-integration="moodle"]').innerText()).includes('Connect'))

    // search
    await page.getByRole('searchbox', { name: 'Find an app' }).fill('moodle')
    await page.waitForFunction(() => document.querySelectorAll('[data-integration]').length === 1, { timeout: 5_000 })
    check('search filters the catalog to matching entries', (await page.locator('[data-integration]').first().getAttribute('data-integration')) === 'moodle')
    await page.getByRole('button', { name: 'Clear the search' }).click()
    await page.waitForFunction(() => document.querySelectorAll('[data-integration]').length === 20, { timeout: 5_000 })
    await page.getByRole('tab', { name: /^Calendar/ }).click()
    await page.waitForFunction(() => document.querySelectorAll('[data-integration]').length === 1, { timeout: 5_000 })
    check('the group filter narrows to one group', (await page.locator('[data-integration]').first().getAttribute('data-integration')) === 'googlecalendar')
    await page.getByRole('tab', { name: /^All/ }).click()
    await page.waitForFunction(() => document.querySelectorAll('[data-integration]').length === 20, { timeout: 5_000 })
    await page.getByRole('searchbox', { name: 'Find an app' }).fill('zzzz-no-such-app')
    await page.getByText('No app by that name here yet. Tell us below.').waitFor({ timeout: 5_000 })
    check('an empty search shows the no-match state', (await page.locator('[data-integration]').count()) === 0)
    await page.getByRole('button', { name: 'Clear the search' }).click()

    // deep link ?open=chatgpt opens the unavailable sheet
    await page.goto(`${base}/app/settings?section=integrations&open=chatgpt`)
    const chatgptDialog = page.getByRole('dialog')
    await chatgptDialog.getByRole('heading', { name: 'ChatGPT' }).waitFor({ timeout: 15_000 })
    const chatgptSheetText = await chatgptDialog.innerText()
    check('?open=chatgpt opens the ChatGPT sheet explaining the hosted limit',
      chatgptSheetText.includes("This connection runs through BiliMind's hosted services. This self-hosted instance does not use them, so the connection can't be made here.") &&
      chatgptSheetText.includes('You can still add the same material by uploading files, pasting text or adding links in Notes.') &&
      !/Connect|Reconnect|Sync now/.test(chatgptSheetText))
    check('the sheet has no fake interactive controls beyond Close', (await chatgptDialog.getByRole('button').count()) === 2)
    await chatgptDialog.getByRole('button', { name: 'Close' }).last().click()
    await chatgptDialog.waitFor({ state: 'detached', timeout: 10_000 })
    await page.waitForURL((url) => url.searchParams.get('section') === 'integrations' && !url.searchParams.has('open'), { timeout: 10_000 })
    check('closing the deep-linked sheet removes open from the URL', true)

    await page.goto(`${base}/app/settings?section=integrations&open=claude`)
    await page.getByRole('dialog').getByRole('heading', { name: 'Claude' }).waitFor({ timeout: 15_000 })
    check('?open=claude opens the Claude sheet', true)
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click()
    await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 10_000 })

    // Google Calendar sheet: make link, two-step make-new, row status
    await page.locator('[data-integration="googlecalendar"]').waitFor({ timeout: 15_000 })
    const calendarRow = page.locator('[data-integration="googlecalendar"]')
    await calendarRow.getByText('Not set up').waitFor({ timeout: 15_000 })
    await calendarRow.getByRole('button', { name: 'Set up' }).click()
    const calendarDialog = page.getByRole('dialog')
    await calendarDialog.getByRole('heading', { name: 'Google Calendar' }).waitFor({ timeout: 15_000 })
    await calendarDialog.getByRole('button', { name: 'Make my calendar link' }).click()
    await page.getByText('Your calendar link is ready').waitFor({ timeout: 10_000 })
    await calendarDialog.getByRole('button', { name: 'Shared it by mistake? Make a new link' }).click()
    await calendarDialog.getByText('Calendars using the old link stop updating.').waitFor({ timeout: 5_000 })
    await calendarDialog.getByRole('button', { name: 'Make a new link' }).click()
    await page.getByText('New link made. The old one no longer works.').waitFor({ timeout: 10_000 })
    const firstUrl = mock.feedUrl
    const feedPosts = mock.requests.filter((row) => row.method === 'POST' && row.path === '/companion/feed')
    check('Make my calendar link and Make a new link each rotate the feed link', feedPosts.length === 2 && firstUrl?.includes('/api/companion/feed/2.ics') === true, firstUrl ?? '')
    await calendarDialog.getByRole('button', { name: 'Close' }).click()
    await calendarDialog.waitFor({ state: 'detached', timeout: 10_000 })
    await calendarRow.getByText('Link made').waitFor({ timeout: 10_000 })
    check('the row shows Link made after a calendar link exists', (await calendarRow.getByRole('button', { name: 'Manage' }).isVisible()))

    // Timetable link: connect, Sync now, disconnect confirmation
    const timetableRow = page.locator('[data-integration="timetable"]')
    await timetableRow.getByText('Not connected').waitFor({ timeout: 15_000 })
    await timetableRow.getByRole('button', { name: 'Add a link' }).click()
    const timetableDialog = page.getByRole('dialog')
    await timetableDialog.getByRole('heading', { name: 'Timetable link' }).waitFor({ timeout: 15_000 })
    check('the timetable sheet carries the official note', (await timetableDialog.innerText()).includes('This link is read on this instance. Changes in your calendar feed come in on the next sync.'))
    await timetableDialog.locator('#cp-ics').fill('https://calendar.example.edu/timetable.ics')
    await timetableDialog.getByRole('button', { name: 'Add my timetable' }).click()
    await timetableDialog.getByText('Done:').waitFor({ timeout: 10_000 })
    await timetableDialog.getByRole('button', { name: 'Close' }).click()
    await timetableDialog.waitFor({ state: 'detached', timeout: 10_000 })
    await timetableRow.getByText('Link made').waitFor({ timeout: 10_000 })
    check('a connected timetable row offers Sync now', await timetableRow.getByRole('button', { name: 'Sync now' }).isVisible())

    await timetableRow.getByRole('button', { name: 'Sync now' }).click()
    await page.getByText('Timetable link is up to date').waitFor({ timeout: 10_000 })
    await timetableRow.getByText(/Working, checked/).waitFor({ timeout: 10_000 })
    check('Sync now re-imports and shows the checked time', timetableRow && mock.icsSyncs === 2)

    // Disconnect: keep first, then confirm
    await timetableRow.getByRole('button', { name: 'Show' }).click()
    await page.getByRole('menuitem', { name: 'Disconnect' }).click()
    const disconnectDialog = page.getByRole('dialog')
    await disconnectDialog.getByRole('heading', { name: 'Disconnect Timetable link?' }).waitFor({ timeout: 10_000 })
    await disconnectDialog.getByText("Future changes from Timetable link won't come in. What is already in BiliMind stays.").waitFor({ timeout: 5_000 })
    const keepFocused = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')
    check('the disconnect confirmation focuses the safe button and explains what stays', keepFocused.includes('Keep it connected'), keepFocused)
    await disconnectDialog.getByRole('button', { name: 'Keep it connected' }).click()
    await disconnectDialog.waitFor({ state: 'detached', timeout: 10_000 })
    check('Keep it connected closes without disconnecting', (await timetableRow.getByRole('button', { name: 'Sync now' }).isVisible()))

    mock.disconnectFail = true
    await timetableRow.getByRole('button', { name: 'Show' }).click()
    await page.getByRole('menuitem', { name: 'Disconnect' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).last().click()
    await page.getByRole('dialog').getByText("Timetable link wasn't disconnected. Try again.").waitFor({ timeout: 10_000 })
    check('a failed disconnect keeps the dialog open with the server detail', (await page.getByRole('dialog').innerText()).includes('The connection could not be removed.'))
    mock.disconnectFail = false
    await page.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).last().click()
    await page.getByText('Timetable link is disconnected. Imported items stay in BiliMind.').waitFor({ timeout: 10_000 })
    await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 10_000 })
    await timetableRow.getByText('Not connected').waitFor({ timeout: 10_000 })
    check('disconnecting returns the row to Not connected', await timetableRow.getByRole('button', { name: 'Add a link' }).isVisible())

    // Classroom: honest not-configured state with retry
    const classroomRow = page.locator('[data-integration="classroom"]')
    await classroomRow.getByText('Not available on this self-hosted instance').waitFor({ timeout: 15_000 })
    await classroomRow.getByRole('button', { name: 'Connect' }).click()
    await classroomRow.getByText('Google Classroom is not configured on this server. Add a Google sign-in client to turn it on.').waitFor({ timeout: 10_000 })
    check('Classroom keeps the entry, shows the server reason and a Retry button', await classroomRow.getByRole('button', { name: 'Try again' }).isVisible())

    // Classroom connected: state, Sync now, disconnect (injected through the bootstrap snapshot)
    mock.classroom = { available: true, connected: true, courses: 3, last_synced_at: ISO, error: null }
    mock.extraConnections = [{ id: 'classroom-conn-1', kind: 'classroom', label: 'Google Classroom', url: null, site_url: null, status: 'ok', last_synced_at: ISO, error: null, meta: {}, state: 'workingChecked' }]
    await page.goto(`${base}/app/settings?section=integrations`)
    await classroomRow.getByText(/Working, checked/).waitFor({ timeout: 15_000 })
    check('a connected Classroom row shows its checked state and Sync now', await classroomRow.getByRole('button', { name: 'Sync now' }).isVisible())
    await classroomRow.getByRole('button', { name: 'Sync now' }).click()
    await page.getByText('Google Classroom is up to date').waitFor({ timeout: 10_000 })
    await classroomRow.getByRole('button', { name: 'Show' }).click()
    await page.getByRole('menuitem', { name: 'Disconnect' }).click()
    await page.getByRole('dialog').getByRole('heading', { name: 'Disconnect Google Classroom?' }).waitFor({ timeout: 10_000 })
    await page.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).last().click()
    await page.getByText('Google Classroom is disconnected. Imported items stay in BiliMind.').waitFor({ timeout: 10_000 })
    await classroomRow.getByText('Not connected').waitFor({ timeout: 10_000 })
    check('disconnecting Classroom removes the connection and keeps the entry', await classroomRow.getByRole('button', { name: 'Connect' }).isVisible())

    // MCP connector: real connection state and disconnect
    const chatgptRow = page.locator('[data-integration="chatgpt"]')
    await chatgptRow.getByText('Not available on this self-hosted instance').waitFor({ timeout: 15_000 })
    await chatgptRow.getByRole('button', { name: 'How it works' }).click()
    await page.getByRole('dialog').getByRole('heading', { name: 'ChatGPT' }).waitFor({ timeout: 10_000 })
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click()
    await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 10_000 })

    mock.mcp = [{ id: 'mcp-1', name: 'ChatGPT', connected_at: ISO }]
    await page.goto(`${base}/app/settings?section=integrations`)
    await chatgptRow.getByText('Connected · ChatGPT').waitFor({ timeout: 15_000 })
    await chatgptRow.getByRole('button', { name: 'Disconnect' }).click()
    await page.getByRole('dialog').getByRole('heading', { name: 'Disconnect ChatGPT?' }).waitFor({ timeout: 10_000 })
    await page.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).last().click()
    await page.getByText('ChatGPT is disconnected. Imported items stay in BiliMind.').waitFor({ timeout: 10_000 })
    await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 10_000 })
    await chatgptRow.getByText('Not available on this self-hosted instance').waitFor({ timeout: 10_000 })
    check('an existing MCP connection shows Connected and can be disconnected', mock.mcp.length === 0)

    // YouTube sheet: import success + not-configured failure with retry
    const youtubeRow = page.locator('[data-integration="youtube"]')
    await youtubeRow.getByRole('button', { name: 'Add a video' }).click()
    const youtubeDialog = page.getByRole('dialog')
    await youtubeDialog.getByRole('heading', { name: 'Add a YouTube video' }).waitFor({ timeout: 10_000 })
    await youtubeDialog.locator('#cp-youtube-url').fill('https://www.youtube.com/playlist?list=PL123')
    await youtubeDialog.getByRole('button', { name: 'Add a video' }).click()
    await page.getByText('YouTube import finished').waitFor({ timeout: 10_000 })
    await youtubeDialog.getByText('2 new, 1 updated, 0 unchanged').waitFor({ timeout: 5_000 })
    const openPage = youtubeDialog.getByRole('link', { name: 'Open the page' })
    check('a YouTube import reports its counts and links to the new page', (await openPage.getAttribute('href')) === '/app/notes/yt-page-1')
    mock.youtubeNotConfigured = true
    await youtubeDialog.locator('#cp-youtube-url').fill('https://www.youtube.com/playlist?list=PL456')
    await youtubeDialog.getByRole('button', { name: 'Add a video' }).click()
    await youtubeDialog.getByText('YouTube import is not configured on this server. Set BILIMIND_YOUTUBE_API_KEY to turn it on.').waitFor({ timeout: 10_000 })
    check('a not-configured YouTube import shows the reason, a Retry and the Notes alternative',
      (await youtubeDialog.getByRole('button', { name: 'Try again' }).isVisible()) && (await youtubeDialog.innerText()).includes('You can still add the same material by uploading files, pasting text or adding links in Notes.'))
    await youtubeDialog.getByRole('button', { name: 'Close' }).last().click()
    await youtubeDialog.waitFor({ state: 'detached', timeout: 10_000 })
    mock.youtubeNotConfigured = false

    // Quizlet: sheet → official paste modal
    await page.locator('[data-integration="quizlet"]').getByRole('button', { name: 'Paste a set' }).click()
    await page.getByRole('dialog').getByRole('heading', { name: 'Quizlet' }).waitFor({ timeout: 10_000 })
    await page.getByRole('dialog').getByRole('button', { name: 'Paste a set' }).click()
    await page.getByRole('dialog').getByRole('heading', { name: 'Cards from Quizlet' }).waitFor({ timeout: 10_000 })
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').getByRole('heading', { name: 'Cards from Quizlet' }).waitFor({ state: 'detached', timeout: 10_000 })
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click()
    await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 10_000 })
    check('Quizlet opens the exported paste modal', true)

    // In-app flows navigate to their pages
    await page.locator('[data-integration="notion"]').getByRole('button', { name: 'Bring pages in' }).click()
    await waitPath(page, '/app/notion')
    check('Notion opens /app/notion', true)
    await page.goto(`${base}/app/settings?section=integrations`)
    await page.locator('[data-integration="dropbox"]').getByRole('button', { name: 'Add a link' }).click()
    await waitPath(page, '/app/notes')
    check('Dropbox opens /app/notes', true)

    // --- 5. Account: profile, backup, restore, delete ------------------------------------------
    await page.goto(`${base}/app/settings?section=account`)
    await page.getByRole('heading', { level: 2, name: 'Profile' }).waitFor({ timeout: 15_000 })
    const accountText = await page.locator('main').innerText()
    check('Account shows Profile, official archive, Full backup, Restore and Delete account',
      accountText.includes('Back up everything') && accountText.includes('Download everything') && accountText.includes('Full backup') && accountText.includes('Restore from a backup') && accountText.includes('Delete account') && accountText.includes('Delete my account'))
    check('the official archive is distinguished from the restorable full backup',
      accountText.includes('For reading and other apps. Uploaded files, chats and settings are not in this archive — use Full backup for those.'))

    // Profile name saves through the real PATCH /auth/profile
    const nameInput = page.getByLabel('Display name')
    await nameInput.fill('')
    check('an empty display name cannot be saved', await page.getByRole('button', { name: 'Save', exact: true }).isDisabled())
    await nameInput.fill('Operator Two')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 })
    check('Profile saves a new display name', (await nameInput.inputValue()) === 'Operator Two')

    // Full backup: progress → ready → download
    mock.requests.length = 0
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      page.getByRole('button', { name: 'Download full backup' }).click(),
    ])
    await page.getByText('Backup downloaded.').last().waitFor({ timeout: 15_000 })
    const backupPost = mock.requests.find((row) => row.method === 'POST' && row.path === '/data/backup')
    check('full backup runs a job without secrets and downloads only once it is ready',
      backupPost?.body?.include_secrets === false && /^bilimind-backup-\d{8}T\d{6}Z\.zip$/.test(download.suggestedFilename()), download.suggestedFilename())
    const backupPolls = mock.requests.filter((row) => row.method === 'GET' && row.path.startsWith('/data/jobs/job-backup-'))
    check('full backup polls the job for progress and completion', backupPolls.length >= 3, `polls=${backupPolls.length}`)

    // Full backup failure: storage_full is explained and retryable; no download before ready
    mock.backupFail = true
    await page.getByRole('button', { name: 'Download full backup' }).click()
    await page.getByText('Free up space on the server and try again.').waitFor({ timeout: 15_000 })
    const backupFailText = await page.locator('main').innerText()
    check('a failed backup says what happened, that nothing changed, and the storage hint',
      backupFailText.includes("The backup couldn't be made. Nothing was changed. Try again.") && backupFailText.includes('The disk is full.'))
    mock.backupFail = false
    const [retryDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      page.locator('main').getByRole('button', { name: 'Try again' }).click(),
    ])
    await page.getByText('Backup downloaded.').last().waitFor({ timeout: 15_000 })
    check('Retry on a failed backup succeeds and downloads the archive', /^bilimind-backup-/.test(retryDownload.suggestedFilename()))

    // Restore modal: invalid file rejected, valid file uploads, failure keeps data, success reloads
    await page.getByRole('button', { name: 'Restore from a backup…' }).click()
    const restoreDialog = page.getByRole('dialog')
    await restoreDialog.getByRole('heading', { name: 'Restore from a backup' }).waitFor({ timeout: 10_000 })
    const initialFocus = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')
    check('restore modal opens with focus on Keep everything and Restore disabled', initialFocus.includes('Keep everything') && (await restoreDialog.getByRole('button', { name: 'Restore everything' }).isDisabled()), initialFocus)
    check('restore intro warns that current data will be replaced', (await restoreDialog.innerText()).includes("This replaces all current data and settings with the backup. Download a backup first if you want to keep what is here now."))
    await restoreDialog.locator('input[type="file"]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a zip') })
    await restoreDialog.getByText('Choose a BiliMind backup .zip file.').waitFor({ timeout: 5_000 })
    check('a non-zip file is rejected before upload and Restore stays disabled', await restoreDialog.getByRole('button', { name: 'Restore everything' }).isDisabled())
    await restoreDialog.locator('input[type="file"]').setInputFiles({ name: 'bilimind-backup-20261225T000000Z.zip', mimeType: 'application/zip', buffer: Buffer.from('PK\x03\x04restore') })
    await restoreDialog.getByText(/bilimind-backup-20261225T000000Z\.zip/).waitFor({ timeout: 5_000 })
    check('a chosen zip shows its name and enables Restore everything', await restoreDialog.getByRole('button', { name: 'Restore everything' }).isEnabled())

    mock.restoreFail = true
    await restoreDialog.getByRole('button', { name: 'Restore everything' }).click()
    await restoreDialog.getByText('The archive hash does not match.').waitFor({ timeout: 15_000 })
    const restoreFailText = await restoreDialog.innerText()
    check('a failed restore says nothing was changed and keeps the dialog open',
      restoreFailText.includes("The backup couldn't be restored. Nothing was changed.") && (await restoreDialog.getByRole('button', { name: 'Keep everything' }).isEnabled()))
    mock.restoreFail = false
    const reloaded = page.waitForEvent('framenavigated', (frame) => frame === page.mainFrame(), { timeout: 20_000 })
    await restoreDialog.getByRole('button', { name: 'Restore everything' }).click()
    await restoreDialog.getByText('Backup restored. Reloading…').waitFor({ timeout: 15_000 })
    await reloaded
    await page.getByRole('heading', { level: 2, name: 'Profile' }).waitFor({ timeout: 20_000 })
    check('a successful restore reports done and reloads the app', new URL(page.url()).searchParams.get('section') === 'account')

    // Delete everything: consequences, confirmation phrase, failure then success
    mock.requests.length = 0
    await page.getByRole('button', { name: 'Delete my account' }).click()
    const deleteDialog = page.getByRole('dialog')
    await deleteDialog.getByRole('heading', { name: 'Delete all data on this instance' }).waitFor({ timeout: 10_000 })
    const deleteText = await deleteDialog.innerText()
    check('the delete dialog lists the consequences and what stays',
      ['Courses, lessons and lesson content', 'Notes and whiteboards', 'AI chats', 'Flashcards, plans, tasks, deadlines and grades', 'Uploaded files, attachments and recordings', 'Settings and preferences', 'Local logs', "AI keys (you'll need to add them again)"].every((line) => deleteText.includes(line)) &&
      deleteText.includes("This can't be undone. Download a full backup first if you want to keep anything.") &&
      deleteText.includes('Nothing is kept except this instance itself and its sign-in password.'))
    const deleteFocus = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')
    check('the delete dialog starts on Keep my account with Delete everything disabled', deleteFocus.includes('Keep my account') && (await deleteDialog.getByRole('button', { name: 'Delete everything' }).isDisabled()), deleteFocus)
    await deleteDialog.getByLabel('Type DELETE to confirm').fill('delete')
    check('a wrong confirmation phrase keeps Delete everything disabled', await deleteDialog.getByRole('button', { name: 'Delete everything' }).isDisabled())
    await deleteDialog.getByLabel('Type DELETE to confirm').fill('DELETE')
    check('typing DELETE enables Delete everything', await deleteDialog.getByRole('button', { name: 'Delete everything' }).isEnabled())

    mock.deleteFail = true
    await deleteDialog.getByRole('button', { name: 'Delete everything' }).click()
    await deleteDialog.getByText('The wipe stopped part way.').waitFor({ timeout: 15_000 })
    check('a failed delete keeps the dialog open with a retryable alert', (await deleteDialog.innerText()).includes("That didn't work. Try again.") && (await deleteDialog.getByRole('button', { name: 'Delete everything' }).isEnabled()))
    mock.deleteFail = false
    await deleteDialog.getByRole('button', { name: 'Delete everything' }).click()
    await page.getByText('All data on this instance was deleted.').waitFor({ timeout: 15_000 })
    await waitPath(page, '/app')
    const deletePost = mock.requests.find((row) => row.method === 'POST' && row.path === '/data/delete')
    check('delete sends confirm delete-all and lands on an empty app after success', deletePost?.body?.confirm === 'delete-all')
    await page.getByRole('heading', { name: 'Settings' }).waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)

    // --- 6. Plan & billing, Team, Preferences, Spending, Local logs -----------------------------
    await page.goto(`${base}/app/settings?section=plan`)
    await page.getByRole('heading', { level: 2, name: 'Plan & billing' }).waitFor({ timeout: 15_000 })
    await page.getByText('This instance is self-hosted for one user.').waitFor({ timeout: 15_000 })
    const planText = await page.locator('main').innerText()
    check('Plan & billing shows the honest single-user state and the real ledger totals',
      planText.includes('There is no plan, subscription, billing or credits here.') &&
      planText.includes('Local (single user)') &&
      planText.includes('None — nothing is billed here.') &&
      planText.includes('Today: $0.42 · This week: $3.10'))
    // The self-hosted page names the hosted "Upgrades and credit packs" section in prose; what must be absent is a
    // purchase/checkout control or a price. Check the controls themselves, not the explanatory copy.
    const planControls = (await page.locator('main button, main a').allInnerTexts()).map((t) => t.trim()).filter(Boolean)
    check('Plan & billing renders no upgrade, buy, checkout or price control',
      planText.includes('Upgrades and credit packs') &&
      planText.includes("They don't apply to this self-hosted instance") &&
      !/\$\d+(\.\d+)?\s*\/\s*(month|mo|year)/i.test(planText) &&
      !planControls.some((t) => /upgrade|buy|purchase|checkout|subscribe|add credits|top up|pay\b/i.test(t)),
      planControls.join('|'))
    await page.getByRole('link', { name: 'View usage' }).click()
    await page.waitForURL((url) => url.searchParams.get('section') === 'usage', { timeout: 10_000 })
    await page.goto(`${base}/app/settings?section=plan`)
    await page.getByRole('link', { name: 'Spending limits' }).click()
    await page.waitForURL((url) => url.searchParams.get('section') === 'spending', { timeout: 10_000 })
    check('Plan & billing links to Usage and Spending', true)

    await page.goto(`${base}/app/settings?section=team`)
    await page.getByRole('heading', { level: 2, name: 'Team' }).waitFor({ timeout: 15_000 })
    const teamText = await page.locator('main').innerText()
    check('Team shows the single account and no fake invite/add controls',
      teamText.includes('This instance has one account.') &&
      teamText.includes('Owner · the only account on this instance') &&
      teamText.includes('Members') &&
      !/Invite|Add member|Create class/i.test(teamText))

    await page.goto(`${base}/app/settings?section=preferences`)
    await page.getByRole('heading', { name: 'About this instance' }).waitFor({ timeout: 15_000 })
    const prefsText = await page.locator('main').innerText()
    check('Preferences shows the honest single-user Share state (no switch, no class-numbers promise)',
      prefsText.includes('Share my results with my class') &&
      prefsText.includes('No classes on this self-hosted instance. Nothing is shared with anyone.') &&
      !prefsText.includes('Class numbers show once 5 classmates are here.'))
    const switchCount = await page.locator('main button[role="switch"]').count()
    const reminderSwitchCount = await page.locator('main button[role="switch"]').evaluateAll((els) => els.filter((el) => {
      const id = el.getAttribute('aria-labelledby')
      const label = id ? document.getElementById(id)?.textContent ?? '' : el.getAttribute('aria-label') ?? ''
      return /Today's plan|Deadlines and exams|Flashcards due|Browser notifications/i.test(label)
    }).length)
    check('Preferences keeps all reminder switches and the About block', reminderSwitchCount === 4 && switchCount === 6, `switches=${switchCount} reminders=${reminderSwitchCount}`)

    await page.goto(`${base}/app/settings?section=spending`)
    await page.getByText('daily limit', { exact: false }).first().waitFor({ timeout: 15_000 })
    check('Spending still opens from its M1 deep link', (await page.getByRole('button', { name: 'Spending', exact: true }).getAttribute('aria-current')) === 'page')
    await page.goto(`${base}/app/settings?section=logs`)
    await page.getByRole('heading', { name: 'Local logs' }).waitFor({ timeout: 15_000 })
    check('Local logs still opens from its M1 deep link', (await page.getByRole('button', { name: 'Local logs', exact: true }).getAttribute('aria-current')) === 'page')

    // --- 7. Phone viewport: 320px has no page overflow; tabs scroll inside the nav --------------
    const phone = await browser.newContext({ viewport: { width: 320, height: 720 } })
    const phonePage = await phone.newPage()
    await installMocks(phonePage)
    await phonePage.goto(`${base}/app/settings?section=integrations`)
    await waitPath(phonePage, '/login')
    await login(phonePage, PASSWORD)
    await phonePage.waitForURL((url) => url.pathname === '/app/settings' && url.searchParams.get('section') === 'integrations', { timeout: 15_000 })
    await phonePage.locator('[data-integration]').first().waitFor({ timeout: 15_000 })
    const phoneLayout = await phonePage.evaluate(() => {
      const nav = document.querySelector('nav[aria-label="Settings"]')
      return {
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        tabsScroll: nav ? nav.scrollWidth > nav.clientWidth : false,
      }
    })
    check('Integrations at 320px has no page horizontal scroll; the tabs scroll inside the nav', phoneLayout.overflow === false && phoneLayout.tabsScroll === true, JSON.stringify(phoneLayout))
    await phonePage.goto(`${base}/app/settings?section=account`)
    await phonePage.getByRole('heading', { level: 2, name: 'Profile' }).waitFor({ timeout: 15_000 })
    const accountOverflow = await phonePage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    check('Account at 320px has no horizontal scroll', accountOverflow === false)
    await phonePage.goto(`${base}/app/settings?section=integrations`)
    await phonePage.locator('[data-integration="timetable"]').waitFor({ timeout: 15_000 })
    const rowActionHeight = await phonePage.locator('[data-integration="timetable"]').getByRole('button', { name: 'Add a link' }).boundingBox()
    check('row actions are at least 44px tall on a phone', Boolean(rowActionHeight && rowActionHeight.height >= 44), JSON.stringify(rowActionHeight))
    await phone.close()

    await context.close()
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
    console.log('e2e-m4-settings: FAIL browser run was skipped in strict mode (CI / BILIMIND_E2E_STRICT=1)')
    process.exit(1)
  }
  console.log('e2e-m4-settings: skipped (no browser run; set BILIMIND_E2E_STRICT=1 to make a skip fail)')
  process.exit(0)
}
console.log(`e2e-m4-settings: ${failed === 0 ? 'all checks passed' : `${failed} check(s) failed`}`)
process.exit(failed === 0 ? 0 : 1)
