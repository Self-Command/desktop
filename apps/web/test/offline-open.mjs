// AC-EXP-03 browser check: export a course from the built web host, stop the host, open the saved HTML from
// file:// with nothing else running, and assert it reads, navigates and grades with zero network requests.
//
// Prerequisites:
//   pnpm --filter @bilimind/web build      (dist/main.cjs; the built player template is in skills/bilimind/templates)
// Run: node apps/web/test/offline-open.mjs
// A Chrome/Edge binary (or a Playwright-managed Chromium) is needed; without one the run reports SKIP and exits 0
// unless BILIMIND_E2E_STRICT=1 or CI=true.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const strict = process.env.BILIMIND_E2E_STRICT === '1' || process.env.CI === 'true'
const dir = mkdtempSync(join(tmpdir(), 'bm-offline-open-'))
const dataDir = join(dir, 'data')
const PASSWORD = 'offline open pass 2026!'

let failed = 0
let skipped = false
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
  for (const opts of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) {
    try { return await chromium.launch({ headless: true, ...opts }) } catch { /* try the next one */ }
  }
  return null
}

let child = null
try {
  if (!skipped && !strict && !(await import('node:fs')).existsSync(mainCjs)) {
    console.log(`SKIP ${mainCjs} is not built; run: pnpm --filter @bilimind/web build`)
    skipped = true
  }
  if (!skipped) {
    mkdirSync(join(dir, 'spa'), { recursive: true })
    writeFileSync(join(dir, 'spa', '200.html'), '<!doctype html><title>spa</title>')
    child = spawn(process.execPath, [mainCjs], {
      env: {
        ...process.env,
        BILIMIND_DATA_DIR: dataDir,
        BILIMIND_PORT: '0',
        BILIMIND_HOST: '127.0.0.1',
        BILIMIND_SPA_DIR: join(dir, 'spa'),
        BILIMIND_PASSWORD: PASSWORD,
        BILIMIND_ACCESS_LOG: '0',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stderr = ''
    child.stderr.on('data', (d) => { stderr += String(d) })
    const url = await new Promise((resolveUrl, reject) => {
      let buf = ''
      const timer = setTimeout(() => reject(new Error(`host did not start: ${stderr}`)), 20_000)
      child.stdout.on('data', (d) => {
        buf += String(d)
        for (const line of buf.split('\n')) {
          try {
            const msg = JSON.parse(line)
            if (msg.msg === 'listening' && msg.url) { clearTimeout(timer); resolveUrl(msg.url) }
          } catch { /* a partial line */ }
        }
      })
      child.on('exit', (code) => reject(new Error(`host exited ${code}: ${stderr}`)))
    })

    const login = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })
    const token = (await login.json()).token
    const subjects = await (await fetch(`${url}/api/companion/subjects`, { headers: { authorization: `Bearer ${token}` } })).json()
    const subject = subjects.data.find((s) => s.generated_course_id != null)
    check('the seeded sample course is present', Boolean(subject), subject?.title)

    const exported = await fetch(`${url}/api/companion/export/course-offline.html?subject_id=${subject.id}`, { headers: { authorization: `Bearer ${token}` } })
    check('export answers 200 HTML as an attachment', exported.status === 200 && (exported.headers.get('content-type') ?? '').startsWith('text/html'), `status=${exported.status} disposition=${exported.headers.get('content-disposition')}`)
    const html = Buffer.from(await exported.arrayBuffer())
    const file = join(dir, 'course-offline.html')
    writeFileSync(file, html)

    // Stop the server before the file is opened: nothing is listening behind it.
    child.kill()
    await new Promise((r) => (child.exitCode !== null ? r() : child.on('exit', r)))
    child = null
    let down = false
    try { await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1500) }) } catch { down = true }
    check('the self-hosted server is stopped', down)

    const browser = await launchBrowser()
    if (!browser) {
      if (strict) check('a Chromium-based browser is available', false)
      else { console.log('SKIP no Chrome/Edge binary found'); skipped = true }
    } else {
      try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
        const requests = []
        page.on('request', (r) => {
          const u = r.url()
          if (!u.startsWith('file:') && !u.startsWith('data:') && !u.startsWith('blob:')) requests.push(u)
        })
        const errors = []
        page.on('pageerror', (e) => errors.push(String(e)))
        page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })

        await page.goto(pathToFileURL(file).href + '#/', { waitUntil: 'load' })
        await page.waitForSelector('#bm-title', { timeout: 10_000 })
        const homeTitle = (await page.locator('#bm-title').innerText()).replace(/\s+/g, ' ').trim()
        check('home renders the course title from file://', homeTitle.toLowerCase() === subject.title.toLowerCase(), homeTitle)
        check('the path is drawn and navigable', (await page.locator('.p-topic').count()) > 0, `${await page.locator('.p-topic').count()} topics`)
        check('the hero object image is inlined and loads', await page.locator('img.obj').first().evaluate((img) => img.complete && img.naturalWidth > 0))

        await page.locator('[data-cta]').first().click()
        await page.waitForSelector('[data-view="lesson"]', { timeout: 10_000 })
        await page.waitForTimeout(800)
        const lessonTitle = (await page.locator('#l-title').innerText()).replace(/\s+/g, ' ').trim()
        check('the lesson opens inside the file', lessonTitle.length > 0, lessonTitle)
        check('lesson blocks render', (await page.locator('[data-frame]').count()) > 0, `${await page.locator('[data-frame]').count()} blocks`)
        const diagramTag = await page.locator('.blk-dgm .tag').first().innerText().catch(() => '')
        check('a diagram without pre-rendered SVG shows the offline text version', diagramTag === 'Text version', diagramTag)

        const question = page.locator('.q').first()
        await question.scrollIntoViewIfNeeded()
        await question.locator('.opt').nth(2).click()
        await question.locator('button.btn.ink', { hasText: 'Check' }).click()
        await question.locator('.verdict').waitFor({ timeout: 5000 })
        const verdict = (await question.locator('.verdict').innerText()).trim()
        check('a quiz item grades offline', verdict === 'Correct', verdict)
        check('progress is kept in localStorage', (await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('bm:c-')))))

        check('zero network requests', requests.length === 0, requests.slice(0, 5).join(', '))
        check('no console or page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
      } finally {
        await browser.close()
      }
    }
  }
} finally {
  if (child) child.kill()
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* best effort */ }
}

if (skipped && strict) failed++
console.log(failed ? `${failed} FAIL` : skipped ? 'SKIP' : 'PASS')
process.exit(failed ? 1 : 0)
