// Browser end-to-end check of the M4 acceptance B slice (DEV-87): exports, backup/restore entry points, settings
// and data reliability (AC-EXP-01..09, AC-SET-01/02/05..12, AC-HOST-03/04, AC-DATA-04/06/07/08/10) on the built
// self-hosted web host.
//
// Runs the real apps/web/dist/main.cjs with the built SPA and a real Chromium-based browser, against the sample
// content seeded by the host (no AI calls, no spend, no network). Checks that guard a known open gap are XFAIL: they
// assert the expected behaviour, print XFAIL while the gap is there, and turn into a failing XPASS once fixed.
//
// Prerequisites (same as the CI web smoke job):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-m4b.mjs
// Env: M4B_EVIDENCE_DIR (default docs/qa/m4-b-evidence) for screenshots and downloaded exports; M4B_SCREENSHOTS=0
// to skip them. Under CI (CI=true) or BILIMIND_E2E_STRICT=1, a skipped browser run fails instead of passing.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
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
let xfailed = 0
let skipped = false
const strict = process.env.BILIMIND_E2E_STRICT === '1' || process.env.CI === 'true'
function check(name, ok, extra = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? `  ${extra}` : ''}`)
}
/** Guards an open gap: XFAIL while the expected behaviour is still missing, XPASS (and fails) once it works. */
function xfail(name, ok, extra = '') {
  if (ok) {
    failed++
    console.log(`XPASS ${name} (gap closed — drop the XFAIL guard)${extra ? `  ${extra}` : ''}`)
  } else {
    xfailed++
    console.log(`XFAIL ${name}${extra ? `  ${extra}` : ''}`)
  }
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

    // Seed the data the exports and the settings have to reflect.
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

    // -------- Settings tabs and the official settings surface (AC-SET-05/06/08/11/12, EXP-04/07) --------
    await runSection('settings-tabs', async () => {
      await pageA.goto(`${base}/app/settings?section=keys`)
      await pageA.getByRole('heading', { name: 'Settings' }).waitFor({ timeout: 20_000 })
      const tabs = (await pageA.locator('nav[aria-label="Settings"] button').allInnerTexts()).map((t) => t.trim())
      await shot(pageA, '01-settings-ai-key')
      const settingsText = await pageA.locator('main').innerText()
      const official = ['Usage', 'Preferences', 'Integrations', 'Account', 'Plan & billing', 'API keys', 'Team']
      const missing = official.filter((t) => !tabs.some((x) => x.toLowerCase() === t.toLowerCase()))
      xfail('AC-SET-08 all seven official settings tabs exist', missing.length === 0, `present=${tabs.join('|')} missing=${missing.join('|')}`)
      check('settings offers at least Preferences and the self-hosted key/log tabs', tabs.includes('Preferences') && tabs.includes('AI key') && tabs.includes('Local logs'), tabs.join('|'))

      await pageA.goto(`${base}/app/settings?section=usage`)
      await pageA.waitForTimeout(900)
      const usageText = await pageA.locator('main').innerText()
      await shot(pageA, '02-settings-usage-section')
      // The Settings → Usage tab is still pending DEV-93; the server route is real ledger data since DEV-89.
      xfail('AC-SET-12 settings → Usage is a real self-hosted usage page', /Today|This week|% used/i.test(usageText) && !/API keys/.test(usageText), usageText.replace(/\s+/g, ' ').slice(0, 80))
      const ledger = join(dataDir, 'config', 'ledger.jsonl')
      const hadLedger = existsSync(ledger)
      const ledgerBefore = hadLedger ? readFileSync(ledger, 'utf8') : ''
      writeFileSync(ledger, `${ledgerBefore}${JSON.stringify({ ts: new Date().toISOString(), course: '', cmd: 'companion_ask', provider: 'custom', model: 'e2e-model', prompt_tokens: 10, completion_tokens: 5, cost_usd: 0.5, cached: false })}\n`)
      try {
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
      } finally {
        if (hadLedger) writeFileSync(ledger, ledgerBefore)
        else rmSync(ledger, { force: true })
      }

      await pageA.goto(`${base}/app/settings?section=account`)
      await pageA.waitForTimeout(700)
      const accountText = await pageA.locator('main').innerText()
      await shot(pageA, '03-settings-account-section')
      xfail('AC-EXP-04 settings offers "Back up everything / Download everything"', /Back up everything|Download everything/i.test(accountText), accountText.replace(/\s+/g, ' ').slice(0, 60))
      xfail('AC-EXP-07 / AC-SET-06 settings offers export-all and delete-all data with confirmation', /Delete account|Delete my account/i.test(accountText) && /Back up|download/i.test(accountText))
      xfail('AC-SET-05 settings → Integrations manages connected apps and calendar subscriptions', /Integrations/i.test(await pageA.locator('nav[aria-label="Settings"]').innerText()))

      await pageA.goto(`${base}/app/settings?section=keys`)
      await pageA.waitForTimeout(700)
      const keysText = await pageA.locator('main').innerText()
      const hasCustomFields = /base url|custom provider|model.*fast|smart/i.test(keysText)
      xfail('AC-SET-11 settings → API keys can configure a custom OpenAI-compatible provider (base URL, fast/smart models)', hasCustomFields, keysText.replace(/\s+/g, ' ').slice(0, 80))
      // Provider choices are the two presets only — no bilimind provider, no custom endpoint.
      await pageA.getByRole('button', { name: /Paste your own key/ }).click()
      const providerFormText = await pageA.locator('main').innerText()
      await pageA.waitForTimeout(300)
      const providerOptions = await pageA.locator('main select').first().evaluateAll((els) => els.flatMap((e) => [...e.options].map((o) => `${o.value}:${o.textContent.trim()}`)))
      check('AC-SET-11 provider choices are the presets only (DeepSeek / OpenRouter), no bilimind or custom provider',
        providerOptions.join(',') === 'openrouter:OpenRouter,deepseek:DeepSeek' && !/base url|model/i.test(providerFormText),
        providerOptions.join(','))
      await pageA.getByRole('button', { name: /Cancel/ }).click().catch(() => undefined)
    })

    // -------- Page exports: Word, Markdown, plain text, print-to-PDF (AC-EXP-01/02) --------
    await runSection('page-exports', async () => {
      await pageA.goto(`${base}/app/notes/${welcome.id}`)
      await pageA.getByText(PHRASE).first().waitFor({ timeout: 20_000 })
      const more = pageA.getByRole('button', { name: 'More for this page' })
      await more.click()
      await pageA.locator('[role=menuitem]').first().waitFor({ timeout: 10_000 })
      pageMenu = (await pageA.locator('[role=menuitem]').allInnerTexts()).map((t) => t.split('\n')[0].trim())
      await shot(pageA, '04-page-export-menu')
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
      await shot(pageA, '05-board-export-menu')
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
      await shot(pageA, '06-course-export-menu')
      check('course menu offers "Download this course"', courseMenu.includes('Download this course'), courseMenu.join(' | '))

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
      }

      // Missing official formats on this main: offline single-file course page and a calendar (.ics) export.
      const allMenus = [...pageMenu, ...boardMenu, ...courseMenu].join(' | ')
      xfail('AC-EXP-01 export formats include a calendar file (.ics)', /\.ics|iCal|calendar file/i.test(allMenus))
      xfail('AC-EXP-03 offline single-file course page export entry exists', /offline|single-file|player|course\.html/i.test(allMenus))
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
      await shot(pageA, '07-export-progress-toast')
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
      await shot(pageA, '08-export-failure-toast')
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
      await shot(pageA, '09-settings-preferences')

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
      await shot(pageA, '10-settings-preferences-dark')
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

      // Share my results: saves, and on a single-user instance the class view never claims a class exists.
      const share = pageA.locator('[role=switch][aria-labelledby="cp-share-label"]')
      const shareBefore = await share.getAttribute('aria-checked')
      const shareResp = pageA.waitForResponse((r) => /\/api\/auth\/profile/.test(r.url()) && r.request().method() === 'PATCH', { timeout: 10_000 }).catch(() => null)
      await share.click()
      await shareResp
      await pageA.reload()
      await pageA.locator('[role=switch][aria-labelledby="cp-share-label"]').waitFor({ timeout: 20_000 })
      const shareAfter = await pageA.locator('[role=switch][aria-labelledby="cp-share-label"]').getAttribute('aria-checked')
      const me4 = (await api('GET', '/auth/me')).json.user
      const deadline = (await api('GET', '/companion/deadlines')).json.data[0]
      const klass = deadline ? (await api('GET', `/companion/deadlines/${deadline.id}/class`)).json.data : null
      check('AC-SET-10 "Share my results with my class" saves; single-user class state is honest (no class, nothing sent)', shareBefore !== shareAfter && me4.preferences?.companion?.share_results === (shareAfter === 'true') && (!klass || (klass.possible === false && klass.sharing === false)), `${shareBefore} -> ${shareAfter}`)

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
      await shot(pageA, '11-quiet-ai-note')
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

      // Profile: avatar and display name have no control in settings.
      await pageA.goto(`${base}/app/settings?section=preferences`)
      await pageA.waitForTimeout(1200)
      const profileControls = await pageA.locator('main input[aria-label*="name" i], main input[name="name"], main input[aria-label*="avatar" i], main button[aria-label*="avatar" i]').count()
      xfail('AC-SET-01 settings lets me set an avatar and display name', profileControls > 0, `controls=${profileControls}`)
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
      await shot(pageA, '12-course-materials-upload')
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
      xfail('AC-SET-09 account menu / settings offers "Delete account" (delete all data)', /Delete (my )?account/i.test(accountMenu))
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
        await faultChooser.setFiles({ name: 'm4-fault.png', mimeType: 'image/png', buffer: PNG_BYTES })
        faultShown = await pageA.getByText(/m4-fault\.png didn't upload/).first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false)
        // DEV-90 contract: a refused write answers { code, message, hint } and the toast shows message + hint.
        const faultMessage = await pageA.getByText(/Nothing was saved\./).first().waitFor({ timeout: 2000 }).then(() => true).catch(() => false)
        const faultHint = await pageA
          .getByText(/Check the disk and the data directory, then try again\.|Make the data directory writable by the user the server runs as, then try again\.|Free disk space on the server, then try again\./)
          .first()
          .waitFor({ timeout: 2000 })
          .then(() => true)
          .catch(() => false)
        await shot(pageA, '13-upload-failure-toast')
        const itemsAfterFault = (await api('GET', '/companion/items')).json.data
        check('AC-DATA-08 a failed upload shows the server storage message and recovery hint, creates no item row and never reports success', faultShown && faultMessage && faultHint && !itemsAfterFault.some((i) => i.title === 'm4-fault.png'))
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
      await shot(p, '14-phone-note-page')
      await p.goto(`${base}/app/settings?section=preferences`)
      await p.locator('main [role=switch]').first().waitFor({ timeout: 20_000 })
      const phoneOverflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      await shot(p, '15-phone-settings-preferences')
      check('AC-EXP-09 phone settings page has no horizontal overflow', phoneOverflow === false)
      await phone.close()

      const tablet = await browser.newContext({ viewport: { width: 768, height: 1024 }, locale: 'en-US', storageState })
      const t = await tablet.newPage()
      track(t)
      await t.goto(`${base}/app/settings?section=preferences`)
      await t.locator('main [role=switch]').first().waitFor({ timeout: 20_000 })
      const tabletOverflow = await t.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      await shot(t, '16-tablet-settings-preferences')
      check('tablet settings page has no horizontal overflow', tabletOverflow === false)
      await tablet.close()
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
console.log(`e2e-m4b: ${failed === 0 ? 'all checks passed' : `${failed} check(s) failed`}${xfailed ? ` (${xfailed} XFAIL guards)` : ''}`)
process.exit(failed === 0 ? 0 : 1)
