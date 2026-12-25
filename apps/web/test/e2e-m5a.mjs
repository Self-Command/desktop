// Browser end-to-end checks of the M5 acceptance A slice (DEV-120): single-user surfaces (classes / Team / Plan &
// billing), public / read-only / share pages, and the full-site control audit (AC-UI-07). Runs the built web host
// (apps/web/dist/main.cjs) with the built SPA and a real Chromium browser; no external network, no spend.
// Covers AC-SU-09, AC-SU-10, AC-SU-11, AC-HOST-06, AC-UI-07 in docs/product/bilimind-self-hosted-web-acceptance-criteria.md.
// Final round (main 50f28c2, after DEV-124 #105 + DEV-125 #107): every former XFAIL guard is now a plain check;
// the routes DEV-122 D4 keeps out of scope (no official teacher/institution pages in exported/) are checked as honest
// not-found pages instead of being invented, and the new class fallback / share / join / capabilities surfaces are
// part of the AC-UI-07 crawl.
//
// Prerequisites (same as the CI web smoke job):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-m5a.mjs
// Screenshots and the crawl table land in docs/qa/m5a-evidence/ (override with M5A_EVIDENCE_DIR).
// Set BILIMIND_E2E_STRICT=1 (or CI=true) to make a skipped browser run exit 1.
import { spawn } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const repo = resolve(webDir, '..', '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')
const evidenceDir = process.env.M5A_EVIDENCE_DIR || join(repo, 'docs', 'qa', 'm5a-evidence')
const STRICT = process.env.CI === 'true' || process.env.BILIMIND_E2E_STRICT === '1'
const PASSWORD = 'e2e m5a password 2026!'
const KEY = `sk-${'a'.repeat(24)}`
const dir = mkdtempSync(join(tmpdir(), 'bm-web-m3a-m4a-m5a-'))
const dataDir = join(dir, 'data')
mkdirSync(evidenceDir, { recursive: true })

const requireFromCompanion = createRequire(join(webDir, '..', 'companion', 'package.json'))
let chromium
try {
  ;({ chromium } = requireFromCompanion('playwright-core'))
} catch (error) {
  console.log(`SKIP playwright-core is not installed: ${error instanceof Error ? error.message : error}`)
}
if (!chromium && STRICT) {
  console.log('FAIL strict mode: playwright-core is not installed')
  process.exit(1)
}

let passed = 0
let failed = 0
function check(name, ok, extra = '') {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? `  ${extra}` : ''}`)
}

async function launchBrowser() {
  for (const options of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) {
    try {
      return await chromium.launch({ headless: true, ...options })
    } catch { /* try the next installed browser */ }
  }
  return null
}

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

const STUB_PATTERNS = [
  /coming soon/i,
  /coming later/i,
  /isn['’]t available yet/i,
  /not available yet/i,
  /暂不支持/,
  /placeholder/i,
  /\bTODO\b/,
  /\bWIP\b/,
]
// A state note, not a placeholder: the Integrations list says outright that a hosted-only connector is not available here.
const ALLOWED_STATE = /Not available on this self-hosted instance/

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let host
let base
let browser
let token
let shareCode = null
let shareUrl = null
let shareId = null
try {
  host = await startHost()
  base = host.base
  browser = await launchBrowser()
  if (!browser) throw new Error('no Chromium browser available')

  const external = []
  const pageErrors = []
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
      await sleep(step)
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
  const settle = async (page) => {
    await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => undefined)
  }
  const mainText = (page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').trim())

  /* ---------- seed: real rows through the API ---------- */
  const signIn = await api('POST', '/auth/login', { password: PASSWORD }, null)
  token = signIn.json.token
  const course = (await api('POST', '/companion/subjects', { title: 'Biology', format: 'path' })).json.data
  await api('POST', '/companion/topics', { subject_id: course.id, title: 'Cells', position: 0 })
  const noteId = crypto.randomUUID()
  await api('POST', '/companion/items', {
    id: noteId, kind: 'page', subject_id: course.id, title: 'Photosynthesis notes',
    preview: 'Chlorophyll absorbs light energy in the thylakoid membrane.',
    meta: { template: 'blank', props: { fresh: true } }, source: 'made',
  })
  const boardId = crypto.randomUUID()
  await api('POST', '/companion/items', { id: boardId, kind: 'board', subject_id: course.id, title: 'Cell diagram board', meta: {}, source: 'made' })
  const deadline = (await api('POST', '/companion/deadlines', {
    subject_id: course.id, kind: 'quiz', title: 'Cells quiz', due_at: new Date(Date.now() + 12 * 3_600_000).toISOString(),
  })).json.data
  const today = new Date().toISOString().slice(0, 10)
  const planTask = (await api('POST', '/companion/plan-tasks', {
    date: today, subject_id: course.id, kind: 'own', title: 'Review cells', minutes: 15,
  })).json.data
  // A credential lets Usage draw the real ledger numbers; it never leaves the host (no AI call is made).
  await api('POST', '/credentials', { provider: 'deepseek', key: KEY })
  appendFileSync(join(dataDir, 'config', 'ledger.jsonl'), `${JSON.stringify({
    ts: new Date().toISOString(), course: '', cmd: 'companion_ask', provider: 'deepseek', model: 'm',
    prompt_tokens: 10, completion_tokens: 10, cost_usd: 0.02, cached: false,
  })}\n`)

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const page = await context.newPage()
  page.setDefaultTimeout(25_000)
  track(page)
  await login(page)

  /* ==================================================================== */
  /* AC-SU-09 — single-user surfaces                                      */
  /* ==================================================================== */
  await section('AC-SU-09 single-user surfaces', async () => {
    await page.goto(`${base}/app/settings?section=team`)
    await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor({ timeout: 15_000 })
    const teamText = await mainText(page)
    check('AC-SU-09 Settings → Team states this instance has one account', teamText.includes('This instance has one account.'))
    check('AC-SU-09 Team explains hosted teams/classes/invitations are not run here', /Teams, classes and invitations are part of BiliMind's hosted services/.test(teamText) && /no members to add and nothing to share/.test(teamText))
    const memberRows = await page.locator('main ul > li').count()
    check('AC-SU-09 Team lists exactly the one real member, no invented members', memberRows === 1 && /Owner · the only account on this instance/.test(teamText), `rows=${memberRows}`)
    const teamButtons = await page.locator('main section button').allInnerTexts()
    check('AC-SU-09 Team has no add-member/invite button pretending to work', !teamButtons.some((t) => /invite|add member|invite people/i.test(t)), teamButtons.map((s) => s.trim()).filter(Boolean).join('|') || '(no buttons)')
    await shot(page, '10-settings-team.png')

    await page.goto(`${base}/app/settings?section=preferences`)
    await settle(page)
    const prefsText = await mainText(page)
    check('AC-SU-09 Preferences gives the single-user class-sharing state (no fake class)', prefsText.includes('No classes on this self-hosted instance. Nothing is shared with anyone.'))

    await page.goto(`${base}/app/settings?section=account`)
    await settle(page)
    const accountText = await mainText(page)
    check('AC-SU-09 Account states the one-account rule and honest avatar state', accountText.includes('This instance has one account.') && accountText.includes("Avatar pictures aren't supported on this self-hosted instance; your initials are shown."))
    const avatarControls = await page.evaluate(() => [...document.querySelectorAll('button, a, label, input[type="file"]')]
      .filter((el) => /avatar|profile photo|upload photo|change photo/i.test(`${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''} ${el.textContent ?? ''}`))
      .map((el) => `${el.tagName.toLowerCase()}:${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40)}`))
    check('AC-SU-09 Account has no dead avatar-upload control', avatarControls.length === 0, avatarControls.join('|'))
    // Any file input inside Account's content belongs to the restore flow (labeled "Choose backup file"), not to avatars.
    const fileInputNames = await page.evaluate(() => [...document.querySelectorAll('main input[type="file"]')].map((el) => el.getAttribute('aria-label') || el.labels?.[0]?.textContent?.trim() || ''))
    check('AC-SU-09 any Account file input is the labeled backup restore one', fileInputNames.every((n) => /backup|restore/i.test(n)), fileInputNames.join('|') || '(none)')

    // Official hosted class / teacher / institution pages: DEV-122 D4 keeps pages that are not in exported/
    // out of scope; the exported deep link (/app/class/:id) gets the single-user fallback page.
    const classRoute = `/app/class/${course.id}`
    await page.goto(`${base}${classRoute}`)
    await settle(page)
    const classText = await mainText(page)
    check('AC-SU-09 /app/class/:id opens the single-user class fallback page (not 404 / blank)', classText.includes('Your class') && classText.includes('Classes are hosted') && classText.includes("Classes and classmates are part of BiliMind's hosted services. This self-hosted instance has one account, so there are no classes, teachers or classmates here."), classText.slice(0, 130))
    const classButtons = (await page.locator('main a, main button').allInnerTexts()).map((s) => s.trim()).filter(Boolean)
    check('AC-SU-09 class fallback page offers a way back and no fake join/teacher action', classButtons.includes('Back to Today') && classButtons.includes('Open courses') && !classButtons.some((t) => /join|invite|enroll|create class/i.test(t)), classButtons.join('|'))
    await shot(page, '11-class-fallback.png')

    const outOfScope = ['/app/classes', '/app/org', '/app/teams', '/app/teachers', '/app/institutions', '/app/groups']
    const ungraceful = []
    for (const path of outOfScope) {
      await page.goto(`${base}${path}`)
      await settle(page)
      const text = await mainText(page)
      if (!text.includes('Nothing here.') || !/Back to Today/.test(text)) ungraceful.push(path)
    }
    check('AC-SU-09 (DEV-122 D4 boundary) non-exported surfaces are not invented and fail gracefully (not-found page + way back)', ungraceful.length === 0, ungraceful.join(',') || `${outOfScope.length} routes`)

    // The account menu is where institution modes would live; D4 adds none (no official institution page in exported/).
    await page.goto(`${base}/app`)
    await settle(page)
    await page.getByRole('button', { name: /^Account · Operator$/ }).first().click()
    const menu = page.locator('[role="menu"]').first()
    await menu.waitFor({ state: 'visible', timeout: 8000 })
    const menuText = (await menu.innerText()).replace(/\s+/g, ' ')
    check('AC-SU-09 account menu opens with Settings and Sign out', /Settings/.test(menuText) && /Sign out/.test(menuText), menuText.slice(0, 120))
    check('AC-SU-09 (DEV-122 D4 boundary) account menu has no invented institution/class mode entry', !/class|institution|school|teacher/i.test(menuText), menuText.slice(0, 120))
    await page.keyboard.press('Escape')

    // The course card's "Invite coursemates" action: a real read-only share link with single-user copy.
    await page.goto(`${base}/app/courses`)
    await settle(page)
    await page.getByRole('button', { name: 'More for Biology' }).click()
    const courseMenu = page.locator('[role="menu"]').first()
    await courseMenu.waitFor({ state: 'visible', timeout: 8000 })
    const courseMenuText = (await courseMenu.innerText()).replace(/\s+/g, ' ')
    check('AC-SU-09 course menu exposes "Invite coursemates"', /Invite coursemates/.test(courseMenuText), courseMenuText.slice(0, 160))
    const inviteResponses = []
    let invitePayload = null
    const onResponse = async (response) => {
      if (response.url().includes(`/companion/subjects/${course.id}/share`)) {
        inviteResponses.push(response.status())
        try { invitePayload = (await response.json())?.data ?? null } catch { /* not JSON */ }
      }
    }
    page.on('response', onResponse)
    await courseMenu.getByRole('menuitem', { name: /Invite coursemates/i }).click()
    const toastShown = await until(async () => {
      const t = await mainText(page)
      return /Link copied|Copying isn't allowed/i.test(t) ? t : null
    }, 8000)
    page.off('response', onResponse)
    const toastLine = toastShown ? (toastShown.match(/Link copied[^z]*|Copying isn't allowed here[^z]*/) ?? [''])[0].trim() : ''
    shareCode = invitePayload?.code ?? null
    shareUrl = invitePayload?.url ?? null
    shareId = invitePayload?.id ?? null
    const copiedOk = /Link copied/i.test(toastLine)
    const deniedOk = /Copying isn't allowed here/i.test(toastLine) && toastShown.includes(String(shareUrl).replace(/^https?:\/\//, ''))
    check('AC-SU-09 "Invite coursemates" makes a real read-only share link and says what the link means', inviteResponses.includes(200) && Boolean(shareCode) && /\/shared\//.test(String(shareUrl)) && /can't edit it or join/i.test(toastShown ?? '') && (copiedOk || deniedOk), `status=${inviteResponses.join(',')} url=${String(shareUrl).replace(base, '')} toast="${toastLine.slice(0, 90)}"`)
    await shot(page, '12-invite-shared.png')

    // The course home class panel (path view) now shows the live read-only link and its lifecycle actions.
    await page.goto(`${base}/app/courses/${course.id}?tab=path`)
    await settle(page)
    const panelText = await until(async () => {
      const t = await mainText(page)
      return /Read-only link is on/.test(t) ? t : null
    }, 8000)
    check('AC-SU-09 course class panel shows the live read-only link, single-user copy and no member list', Boolean(panelText) && panelText.includes("They can't edit it or join.") && panelText.includes(String(shareUrl)) && panelText.includes('Copy link') && panelText.includes('New link…') && panelText.includes('Turn off sharing…'), (panelText ?? '').slice(0, 160))
    if (panelText) {
      await page.getByRole('button', { name: 'Turn off sharing…' }).click()
      const dialog = page.getByRole('dialog', { name: /Turn off sharing\?/i })
      await dialog.waitFor({ state: 'visible', timeout: 8000 })
      const dialogText = (await dialog.innerText()).replace(/\s+/g, ' ')
      check('AC-SU-09 "Turn off sharing…" asks first and states the old link stops working', /The link stops working at once\./.test(dialogText) && /Keep sharing/.test(dialogText) && /Turn off sharing/.test(dialogText), dialogText.slice(0, 140))
      await dialog.getByRole('button', { name: 'Keep sharing' }).click()
      await dialog.waitFor({ state: 'hidden', timeout: 8000 })
      const stillLive = await api('GET', `/public/shares/${encodeURIComponent(shareCode)}`, undefined, null)
      check('AC-SU-09 "Keep sharing" cancels the dialog and the link stays live', stillLive.status === 200, `status=${stillLive.status}`)
    }
    await shot(page, '13-class-panel.png')
  })

  /* ==================================================================== */
  /* AC-SU-10 — plan / quota / subscription / payment / credits           */
  /* ==================================================================== */
  await section('AC-SU-10 plan, usage and billing', async () => {
    await page.goto(`${base}/app/settings?section=plan`)
    await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor({ timeout: 15_000 })
    // Plan & billing loads /companion/usage on mount; wait for the real ledger row before reading the page.
    const planText = await until(async () => {
      const t = await mainText(page)
      return /Today: \$0\.02 · This week: \$0\.02/.test(t) ? t : null
    }, 10_000) ?? await mainText(page)
    check('AC-SU-10 Plan & billing states the self-hosted single-user state plainly', planText.includes('This instance is self-hosted for one user.') && planText.includes('There is no plan, subscription, billing or credits here.'))
    check('AC-SU-10 Plan & billing shows real plan and payment values, not a fake subscription', planText.includes('Local (single user)') && planText.includes('None — nothing is billed here.'))
    check('AC-SU-10 Plan & billing shows real usage totals and limits from the ledger', /Today: \$0\.02 · This week: \$0\.02/.test(planText) && /Daily \$2\.00 · per request \$1\.00/.test(planText), (planText.match(/Today: \$[0-9.]+ · This week: \$[0-9.]+/) ?? [''])[0])
    check('AC-SU-10 Plan & billing states no orders/invoices and that upgrades/credits do not apply here', planText.includes('None — this instance makes no charges.') && /Upgrades, subscriptions and credit packs belong to BiliMind's hosted service\. They don't apply to this self-hosted instance, and nothing is billed here\./.test(planText))
    const planButtons = (await page.locator('main button, main a').allInnerTexts()).map((s) => s.trim()).filter(Boolean)
    check('AC-SU-10 Plan & billing offers no buy/upgrade/checkout/credits control', !planButtons.some((t) => /upgrade|buy|purchase|subscribe|pay\b|checkout|add credits|top up/i.test(t)), planButtons.join('|'))
    await shot(page, '20-settings-plan.png')

    await page.getByRole('link', { name: /View usage/i }).or(page.getByRole('button', { name: /View usage/i })).first().click()
    await page.waitForURL((url) => url.pathname === '/app/settings' && url.searchParams.get('section') === 'usage', { timeout: 10_000 })
    await settle(page)
    check('AC-SU-10 "View usage" opens the Usage tab', page.url().includes('section=usage'))
    const usageText = await mainText(page)
    check('AC-SU-10 Usage shows real ledger spend today against the daily limit', usageText.includes('$0.02') && usageText.includes('of $2.00') && /1% of daily limit/.test(usageText), usageText.slice(usageText.indexOf('Today'), usageText.indexOf('Today') + 140))
    check('AC-SU-10 Usage shows the week total and its stage split', usageText.includes('This week') && /Chat 100%/.test(usageText))
    check('AC-SU-10 Usage shows no invented plan, credits or upgrade', !/BiliMind Pro|Upgrade to Pro|credits|top up/i.test(usageText))
    await shot(page, '21-settings-usage.png')

    await page.goto(`${base}/app/settings?section=plan`)
    await settle(page)
    await page.getByRole('link', { name: /Spending limits/i }).or(page.getByRole('button', { name: /Spending limits/i })).first().click()
    await page.waitForURL((url) => url.pathname === '/app/settings' && url.searchParams.get('section') === 'spending', { timeout: 10_000 })
    const spendingText = await until(async () => {
      const t = await mainText(page)
      return /\$2\.00/.test(t) && /today/i.test(t) ? t : null
    }, 10_000)
    check('AC-SU-10 "Spending limits" opens Spending with the real daily limit', page.url().includes('section=spending') && Boolean(spendingText), (spendingText ?? await mainText(page)).slice(0, 120))

    await page.goto(`${base}/app/settings?section=plan`)
    await settle(page)
    await page.getByRole('link', { name: /AI keys and models/i }).or(page.getByRole('button', { name: /AI keys and models/i })).first().click()
    await page.waitForURL((url) => url.pathname === '/app/settings' && url.searchParams.get('section') === 'keys', { timeout: 10_000 })
    check('AC-SU-10 "AI keys and models" opens the API keys tab', page.url().includes('section=keys'))

    // API state behind the pages: real, unmetered, and no fake billing route.
    const usage = await api('GET', '/companion/usage')
    check('AC-SU-10 GET /companion/usage reports self_hosted with zero credits and no packs', usage.status === 200 && usage.json.data.self_hosted === true && usage.json.data.credits === 0 && Array.isArray(usage.json.data.packs) && usage.json.data.packs.length === 0 && usage.json.data.today_usd === 0.02)
    const allowance = await api('GET', '/allowance')
    check('AC-SU-10 GET /allowance is unmetered with no plan limit or top-up credits', allowance.status === 200 && allowance.json.data.lessons.unmetered === true && allowance.json.data.lessons.plan_limit === null && allowance.json.data.lessons.topup_remaining === 0)
    const billingProbes = [['GET', '/companion/billing'], ['GET', '/companion/subscription'], ['GET', '/companion/orders'], ['GET', '/companion/credits'], ['POST', '/companion/checkout']]
    const billingStatuses = []
    for (const [method, path] of billingProbes) billingStatuses.push(`${path}=${(await api(method, path, method === 'POST' ? {} : undefined)).status}`)
    check('AC-SU-10 no billing/orders/credits/checkout route answers with a fake success', billingStatuses.every((s) => s.endsWith('=404')), billingStatuses.join(' '))
    const topup = await api('POST', '/billing/topup', {})
    check('AC-SU-10 POST /billing/topup refuses with a clear single-user message (no charge)', topup.status === 403 && topup.json.code === 'single_user' && /single-user/i.test(topup.json.message ?? ''), `${topup.status} ${topup.json?.code}`)
    const singleUser = await api('GET', '/companion/single-user')
    const su = singleUser.json?.data
    check('AC-SU-10 GET /companion/single-user reports one member, no classes, no orders and zero credits', singleUser.status === 200 && su?.single_user === true && su?.team?.members?.length === 1 && su?.team?.invite_enabled === false && Array.isArray(su?.classes) && su.classes.length === 0 && su?.billing?.credits === 0 && su?.billing?.orders?.length === 0 && su?.billing?.enabled === false, JSON.stringify(su?.billing ?? null))
    check('AC-SU-10 pages made 0 external requests (no payment or hosted service contact)', external.length === 0, external.slice(0, 3).join(' '))
  })

  /* ==================================================================== */
  /* AC-SU-11 + AC-HOST-06 — public, read-only and share pages            */
  /* ==================================================================== */
  await section('AC-SU-11 + AC-HOST-06 public and share pages', async () => {
    // Signed out: own private content is refused.
    const anon = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const anonPage = await anon.newPage()
    anonPage.setDefaultTimeout(25_000)
    track(anonPage)
    await anonPage.goto(`${base}/app/notes/${noteId}`)
    await anonPage.waitForURL((url) => url.pathname === '/login', { timeout: 15_000 }).catch(() => undefined)
    check('AC-SU-11 a signed-out visitor is refused private app content (sent to sign in)', new URL(anonPage.url()).pathname === '/login', anonPage.url().replace(base, ''))
    const anonItem = await api('GET', `/companion/items/${noteId}`, undefined, null)
    const anonSubject = await api('GET', `/companion/subjects/${course.id}`, undefined, null)
    check('AC-SU-11 private API rows refuse missing sessions with 401', anonItem.status === 401 && anonSubject.status === 401, `${anonItem.status}/${anonSubject.status}`)

    // The share link the Invite action made opens read-only for anyone, no session needed.
    check('AC-HOST-06 the Invite action produced a share code for the public page checks', Boolean(shareCode), String(shareCode))
    await anonPage.goto(`${base}/shared/${shareCode}`)
    await anonPage.getByText('Read-only').first().waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined)
    await anonPage.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => undefined)
    const sharedText = await anonPage.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').trim())
    check('AC-SU-11 + AC-HOST-06 /shared/:code opens signed-out as a read-only course page with the owner content', new URL(anonPage.url()).pathname === `/shared/${shareCode}` && sharedText.includes('Biology') && sharedText.includes('Shared by Operator') && sharedText.includes('Read-only') && sharedText.includes('Cells') && sharedText.includes('Cells quiz') && sharedText.includes('Read-only page. Nothing here can be edited.'), sharedText.slice(0, 180))
    const editable = await anonPage.evaluate(() => document.querySelectorAll('input, textarea, select, [contenteditable="true"]').length)
    check('AC-SU-11 the read-only share page has no editable fields or join/register form', editable === 0, `editable=${editable}`)
    const sharedControls = (await anonPage.locator('a, button').allInnerTexts()).map((s) => s.trim()).filter(Boolean)
    check('AC-SU-11 the share page offers no fake join/collaborate action', !sharedControls.some((t) => /join|sign up|register|add note|edit/i.test(t)), sharedControls.join('|').slice(0, 120))
    await shot(anonPage, '30-shared-page.png')

    await anonPage.goto(`${base}/join/${shareCode}`)
    await anonPage.getByText(/you can't join a class/i).waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined)
    const joinText = await anonPage.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').trim())
    check('AC-HOST-06 the official /join/:code form opens signed-out as the read-only page with a single-user notice', joinText.includes("This instance has one account, so you can't join a class. You can read the course below.") && joinText.includes('Biology') && joinText.includes('Read-only page. Nothing here can be edited.'), joinText.slice(0, 160))
    await shot(anonPage, '31-join-page.png')

    // Anonymous API: the live code answers the card; unknown codes are 404, never a 401 sign-in wall.
    const publicLive = await api('GET', `/public/shares/${encodeURIComponent(shareCode)}`, undefined, null)
    check('AC-HOST-06 GET /api/public/shares/:code answers signed-out readers with the read-only card', publicLive.status === 200 && publicLive.json?.data?.title === 'Biology' && publicLive.json?.data?.code === shareCode && typeof publicLive.json?.data?.by === 'string', `${publicLive.status} ${publicLive.json?.data?.title}`)
    const publicUnknown = await api('GET', '/public/shares/not-a-real-code', undefined, null)
    check('AC-HOST-06 an unknown share code answers 404 (not 401 sign-in)', publicUnknown.status === 404, `status=${publicUnknown.status}`)

    // Rotation and turn-off revoke the old link at once; join answers one plain single-user refusal.
    const chemistry = (await api('POST', '/companion/subjects', { title: 'Chemistry', format: 'path' })).json.data
    const chemShare = (await api('POST', `/companion/subjects/${chemistry.id}/share`, {})).json.data
    const code1 = chemShare.code
    check('AC-SU-11 a second course makes its own share code', Boolean(code1) && code1 !== shareCode)
    await anonPage.goto(`${base}/shared/${code1}`)
    await anonPage.getByText('Chemistry').first().waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined)
    check('AC-SU-11 the new code opens that course read-only', (await anonPage.evaluate(() => document.body.innerText)).includes('Chemistry'))
    const rotated = await api('POST', `/companion/shares/${chemShare.id}/code`, {})
    const code2 = rotated.json?.data?.code
    check('AC-SU-11 rotating the link returns a new code', rotated.status === 200 && Boolean(code2) && code2 !== code1)
    const oldApi = await api('GET', `/public/shares/${encodeURIComponent(code1)}`, undefined, null)
    const newApi = await api('GET', `/public/shares/${encodeURIComponent(code2)}`, undefined, null)
    check('AC-SU-11 the replaced code stops working and the new one works', oldApi.status === 404 && newApi.status === 200, `${oldApi.status}/${newApi.status}`)
    await anonPage.goto(`${base}/shared/${code1}`)
    await anonPage.getByText("This link isn't available").waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined)
    const goneText = await anonPage.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').trim())
    check('AC-SU-11 the replaced link shows the clear unavailable state (not blank or sign-in)', goneText.includes("This link isn't available") && goneText.includes('The link may have been turned off or replaced.'), goneText.slice(0, 120))
    await shot(anonPage, '32-share-unavailable.png')
    const revoked = await api('DELETE', `/companion/shares/${chemShare.id}`)
    const afterRevoke = await api('GET', `/public/shares/${encodeURIComponent(code2)}`, undefined, null)
    check('AC-SU-11 turning sharing off revokes the live link at once', revoked.status === 204 && afterRevoke.status === 404, `delete=${revoked.status} public=${afterRevoke.status}`)
    const joinRefusal = await api('POST', `/companion/shares/join/${encodeURIComponent(shareCode)}`, {})
    check('AC-SU-11 joining a share link answers a clear single-user refusal (403 single_user)', joinRefusal.status === 403 && joinRefusal.json?.code === 'single_user' && /single-user/i.test(joinRefusal.json?.message ?? ''), `${joinRefusal.status} ${joinRefusal.json?.code}`)
    await anon.close()
  })

  /* ==================================================================== */
  /* AC-UI-07 — full-site control audit                                   */
  /* ==================================================================== */
  await section('AC-UI-07 full-site control audit', async () => {
    const settingsSections = ['usage', 'spending', 'preferences', 'integrations', 'account', 'plan', 'keys', 'team', 'logs']
    const routes = [
      '/app', '/app/courses', `/app/courses/${course.id}`, `/app/courses/${course.id}?tab=path`,
      '/app/notes', `/app/notes/${noteId}`, `/app/b/${boardId}`,
      '/app/chat', '/app/ask', '/app/new', '/app/start', '/app/calendar', '/app/tasks', `/app/tasks/${planTask.id}`,
      `/app/d/${deadline.id}`, '/app/practice', '/app/check', '/app/notion', '/app/connect', '/app/settings',
      ...settingsSections.map((s) => `/app/settings?section=${s}`),
      `/app/class/${course.id}`, `/shared/${shareCode}`, `/join/${shareCode}`, '/sandbox',
    ]
    const crawl = []
    const allHrefs = new Set()
    const stubHits = []
    let controlsTotal = 0

    const inspect = () => page.evaluate(() => {
      const clean = (s) => (s || '').replace(/\s+/g, ' ').trim().slice(0, 80)
      // Accessible name by the standard sources: aria-labelledby, aria-label, title, content, native label, placeholder.
      const name = (el) => {
        if (el.getAttribute('aria-hidden') === 'true') return ''
        const by = el.getAttribute('aria-labelledby')
        if (by) {
          const t = by.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ')
          if (clean(t)) return clean(t)
        }
        const direct = clean(el.getAttribute('aria-label')) || clean(el.getAttribute('title')) || clean(el.textContent)
        if (direct) return direct
        if (el.labels && el.labels.length) {
          const t = [...el.labels].map((l) => l.textContent).join(' ')
          if (clean(t)) return clean(t)
        }
        const wrap = el.closest('label')
        if (wrap && clean(wrap.textContent)) return clean(wrap.textContent)
        return clean(el.getAttribute('placeholder'))
      }
      const visible = (el) => {
        const r = el.getBoundingClientRect()
        const s = getComputedStyle(el)
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'
      }
      // Decorative, non-focusable markers (tabindex=-1, aria-hidden) are not keyboard controls.
      const interactive = (el) => el.tabIndex >= 0 && el.getAttribute('aria-hidden') !== 'true'
      const nodes = [...document.querySelectorAll('a[href],button,[role="button"],[role="menuitem"],[role="tab"],input,select,textarea,summary')].filter((el) => visible(el) && interactive(el))
      const controls = nodes.map((el) => ({
        tag: el.tagName.toLowerCase(),
        name: name(el),
        href: el.tagName === 'A' ? el.getAttribute('href') : null,
        disabled: el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true',
        visible: true,
      }))
      return {
        path: location.pathname + location.search,
        title: document.title,
        text: (document.body.innerText || '').replace(/\s+/g, ' ').trim(),
        controls,
      }
    })

    for (const route of routes) {
      await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded' })
      await settle(page)
      const info = await inspect()
      controlsTotal += info.controls.length
      for (const c of info.controls) if (c.href && c.href.startsWith('/') && !c.href.startsWith('//')) allHrefs.add(c.href.split('#')[0])
      const stubs = STUB_PATTERNS.filter((p) => p.test(info.text) || info.controls.some((c) => p.test(c.name)))
      const notFound = info.text.includes('Nothing here.')
      if (stubs.length) stubHits.push(`${route}: ${stubs.map((r) => r.source).join(',')}`)
      const unnamed = info.controls.filter((c) => !c.name).length
      crawl.push({ route, final: info.path, title: info.title, notFound, controls: info.controls.length, unnamed, stubs: stubs.length, len: info.text.length })
      console.log(`AUDIT ${route} -> ${info.path} | h="${info.title}" | controls=${info.controls.length} unnamed=${unnamed} stubs=${stubs.length} notFound=${notFound}`)
    }

    // Visit every internal link the crawl found that the explicit list did not cover.
    const visited = new Set(routes)
    const brokenLinks = []
    let linksChecked = 0
    for (const href of allHrefs) {
      if (visited.has(href)) continue
      if (href.startsWith('/api/') || href.startsWith('/_nuxt/')) continue
      visited.add(href)
      linksChecked++
      await page.goto(`${base}${href}`, { waitUntil: 'domcontentloaded' })
      await settle(page)
      const info = await inspect()
      if (info.text.includes('Nothing here.')) brokenLinks.push(href)
      if (STUB_PATTERNS.some((p) => p.test(info.text))) stubHits.push(`link ${href}: stub phrase`)
    }

    // Stub / placeholder text anywhere in the visited pages, minus the honest state notes.
    const visibleStubs = stubHits.filter((hit) => !ALLOWED_STATE.test(hit))
    check('AC-UI-07 crawled every reachable route: no placeholder pages, no "coming soon"/"not supported" text', visibleStubs.length === 0, visibleStubs.slice(0, 5).join(' ; '))
    check('AC-UI-07 no internal link from a reachable page leads to the not-found page', brokenLinks.length === 0, brokenLinks.slice(0, 8).join(','))
    const unnamedTotal = crawl.reduce((n, r) => n + r.unnamed, 0)
    check('AC-UI-07 every visible control has an accessible name', unnamedTotal <= 0, `unnamed=${unnamedTotal} over ${crawl.length} pages`)

    // Manual spot checks on the controls users actually press.
    await page.goto(`${base}/app/settings`)
    await settle(page)
    const tabNames = (await page.getByRole('navigation', { name: 'Settings' }).getByRole('button').allInnerTexts()).map((s) => s.trim()).filter(Boolean)
    const tabHeads = []
    let tabEmpty = 0
    for (const tab of tabNames) {
      await page.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: tab, exact: true }).click()
      await settle(page)
      const heading = await page.locator('main h2, main h3').first().innerText().catch(() => '')
      const len = (await mainText(page)).length
      tabHeads.push(`${tab}=${heading.trim()}`)
      if (len < 200) tabEmpty++
    }
    check('AC-UI-07 all 9 Settings tabs switch, update ?section and render content', tabNames.length === 9 && tabEmpty === 0, tabHeads.join(' | '))

    // Theme toggle really flips the theme.
    const beforeTheme = await page.evaluate(() => document.documentElement.className + '|' + document.documentElement.getAttribute('data-theme'))
    await page.getByRole('button', { name: /Switch to the dark theme|Switch to the light theme/ }).first().click()
    await sleep(150)
    const afterTheme = await page.evaluate(() => document.documentElement.className + '|' + document.documentElement.getAttribute('data-theme'))
    check('AC-UI-07 the theme toggle changes the page theme', beforeTheme !== afterTheme, `${beforeTheme} -> ${afterTheme}`)

    // Activity (notifications) opens and marks all read.
    await page.goto(`${base}/app`)
    await settle(page)
    await page.getByRole('button', { name: 'Activity' }).click()
    const activityText = await until(async () => {
      const t = await mainText(page)
      return /Mark all read/.test(t) ? t : null
    }, 6000)
    check('AC-UI-07 the Activity panel lists real reminders with Mark all read', Boolean(activityText) && /Flashcards are due|plan is ready|Cells quiz/.test(activityText), (activityText ?? '').slice(-140))
    if (activityText) {
      await page.getByRole('button', { name: /Mark all read/i }).click()
      await settle(page)
      const list = await api('GET', '/notifications')
      const unread = list.json.data.filter((n) => !n.read_at).length
      check('AC-UI-07 Mark all read marks the notifications read on the server', unread === 0, `unread=${unread}`)
    }

    // Global search palette opens and filters (the same surface the M4-A suite drives from Notes).
    await page.goto(`${base}/app/notes`)
    await settle(page)
    await page.getByRole('button', { name: 'New note' }).waitFor({ timeout: 15_000 })
    await page.keyboard.press('Control+k')
    const palette = page.getByRole('dialog', { name: /search/i })
    await palette.waitFor({ state: 'visible', timeout: 10_000 })
    await palette.getByRole('combobox').fill('Photosynthesis')
    await palette.getByRole('option', { name: /Photosynthesis notes/ }).first().waitFor({ timeout: 8000 })
    check('AC-UI-07 Ctrl+K search opens and finds the seeded note', true)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    // Integrations list filters and honest states.
    await page.goto(`${base}/app/settings?section=integrations`)
    await settle(page)
    const allEntries = await mainText(page)
    await page.getByRole('tab', { name: /^School\s*4$/ }).click()
    await settle(page)
    const schoolText = await mainText(page)
    check('AC-UI-07 Integrations category filter narrows the list to the 4 school apps', /Moodle/.test(schoolText) && /Google Classroom/.test(schoolText) && !/Notion/.test(schoolText))
    await page.getByRole('tab', { name: /^All\s*20$/ }).click()
    await settle(page)
    check('AC-UI-07 Integrations hosted-only entries carry an explicit self-hosted state, not a dead button', /Not available on this self-hosted instance/.test(allEntries) && /In the browser|Not connected|Set up/.test(allEntries))

    // Settings → API keys: the AI capabilities block — real status per ability, real write on toggle, honest state after.
    await page.goto(`${base}/app/settings?section=keys`)
    await settle(page)
    const capsText = await until(async () => {
      const t = await mainText(page)
      return /AI capabilities/.test(t) && /Read images/.test(t) ? t : null
    }, 8000)
    check('AC-UI-07 Settings → API keys shows the AI capabilities block with the four abilities and honest states', Boolean(capsText) && /Read images/.test(capsText) && /Read aloud/.test(capsText) && /Speech to text/.test(capsText) && /Draw illustrations/.test(capsText) && /Not configured — your model service can't read images\./.test(capsText) && /Off — nothing is read aloud\./.test(capsText) && /Off — recordings aren't written down\./.test(capsText) && /Off — illustrations stay as text\./.test(capsText), (capsText ?? '').slice(0, 140))
    const capSwitches = page.locator('main [role="switch"]')
    const capSwitchCount = await capSwitches.count()
    check('AC-UI-07 the capabilities block exposes 4 labelled switches', capSwitchCount === 4 && /cap-/.test(await capSwitches.first().getAttribute('aria-labelledby') ?? ''), `count=${capSwitchCount}`)
    const capWrites = []
    const onCapResponse = (response) => {
      if (response.url().includes('/api/capabilities') && response.request().method() === 'PUT') capWrites.push(response.status())
    }
    page.on('response', onCapResponse)
    await capSwitches.nth(2).click()
    const afterToggle = await until(async () => {
      const t = await mainText(page)
      return /Not configured — no speech-to-text service is set up here\./.test(t) ? t : null
    }, 8000)
    page.off('response', onCapResponse)
    check('AC-UI-07 flipping Speech to text writes the preference and states plainly it is not configured (no fake success)', capWrites.includes(200) && Boolean(afterToggle) && (await capSwitches.nth(2).getAttribute('aria-checked')) === 'false', `put=${capWrites.join(',')} checked=${await capSwitches.nth(2).getAttribute('aria-checked')}`)
    await shot(page, '50-settings-capabilities.png')

    // Three viewports: no horizontal overflow on the M5 surfaces.
    const state = await context.storageState()
    for (const [label, width, height] of [['tablet', 834, 1112], ['phone', 390, 844]]) {
      const vp = await browser.newContext({ viewport: { width, height }, storageState: state })
      const p = await vp.newPage()
      p.setDefaultTimeout(25_000)
      track(p)
      const overflow = []
      for (const route of ['/app', '/app/courses', `/app/class/${course.id}`, `/shared/${shareCode}`, `/join/${shareCode}`, '/app/settings?section=plan', '/app/settings?section=team', '/app/settings?section=usage', '/app/settings?section=integrations', '/app/settings?section=keys']) {
        await p.goto(`${base}${route}`, { waitUntil: 'domcontentloaded' })
        await p.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => undefined)
        const w = await p.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth, len: document.body.innerText.trim().length }))
        if (w.scroll > w.inner + 1 || w.len < 100) overflow.push(`${route}(${w.scroll}>${w.inner},len=${w.len})`)
      }
      check(`AC-UI-07 ${label} ${width}x${height}: M5 pages render without horizontal overflow or blank content`, overflow.length === 0, overflow.join(' '))
      if (label === 'phone') {
        await p.goto(`${base}/app/settings?section=team`, { waitUntil: 'domcontentloaded' })
        await p.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => undefined)
        await shot(p, '40-phone-settings-team.png')
        await p.goto(`${base}/shared/${shareCode}`, { waitUntil: 'domcontentloaded' })
        await p.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => undefined)
        await shot(p, '41-phone-shared-page.png')
      }
      await vp.close()
    }

    writeFileSync(join(evidenceDir, 'ui07-audit.json'), JSON.stringify({ crawled_at: new Date().toISOString(), routeCount: crawl.length, controlsTotal, linksChecked, brokenLinks, stubHits, crawl }, null, 2))
    console.log(`AUDIT SUMMARY routes=${crawl.length} controls=${controlsTotal} linksChecked=${linksChecked} brokenLinks=${brokenLinks.length} stubs=${stubHits.length}`)
    check('AC-UI-07 audit found no unreachable page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' ; '))
    check('AC-UI-07 0 external requests during the whole run', external.length === 0, external.slice(0, 5).join(' '))
  })

  console.log(`\nSUMMARY: PASS=${passed} FAIL=${failed}`)
  process.exitCode = failed > 0 ? 1 : 0
} finally {
  await browser?.close().catch(() => undefined)
  if (host) {
    host.child.kill()
    await new Promise((r) => { host.child.once('exit', r); setTimeout(r, 4000) })
  }
  rmSync(dir, { recursive: true, force: true })
}
