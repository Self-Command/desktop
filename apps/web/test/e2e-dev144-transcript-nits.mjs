// Regression probe for DEV-144: the two transcript nits found while re-verifying DEV-134 (PR #128).
//
// Root causes it guards (fixed in PR #133, overlay Transcript.vue):
//   1. Saving a transcript edit disables the submit button, so a failed PATCH (500) left keyboard focus on
//      <body>. The alert announced the reason, but a keyboard user had to tab back to Try again. The fix moves
//      focus to Try again inside role=alert once saving settles.
//   2. Edit transcript / Transcribe again rendered before GET /api/capabilities answered, so an STT-off refresh
//      flashed buttons that then vanished (and "Write the transcript" flashed on a recording with no lines).
//      The fix keeps every capabilities-gated control off the page until the read settles; a failed read keeps
//      the existing `unknown` fallback so the controls still appear.
//
// Runs the built web host (apps/web/dist/main.cjs) with the built SPA, a local OpenAI-compatible fake provider
// (no spend, no external network) and a real Chromium browser at 1440x900. Covers:
//   - STT off: GET /api/capabilities is held open while the transcript page renders; zero Edit transcript /
//     Transcribe again / Write the transcript in the DOM or ever seen by a MutationObserver while pending, with
//     an existing transcript and without one; after release the off notice shows and the transcript stays
//     readable; an injected-text probe proves the observer would have caught a flash
//   - STT on: while capabilities is held open the gated controls stay off the page and appear only after it
//     answers (editAt / transcribeAt >= the capabilities responseEnd)
//   - capabilities read failure: the controls still render (unknown fallback, not hidden forever)
//   - PATCH 500: Enter on Edit focuses the first line, Tab reaches Save, Enter submits; the server reason shows
//     in role=alert with the draft kept editable and focus on Try again inside the alert; a second Enter on
//     Try again fails again and keeps focus there; a third Enter succeeds, the PATCH carries the full meta
//     (transcript start/end) and preview, focus returns to Edit transcript, and the text persists on reload
//
// Prerequisites (same as the CI web smoke job):
//   pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
// Run: node apps/web/test/e2e-dev144-transcript-nits.mjs
// Screenshots land in docs/qa/dev-144-evidence/ (override with DEV144_EVIDENCE_DIR).
// Set BILIMIND_E2E_STRICT=1 (or CI=true) to make a skipped browser run exit 1.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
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
const evidenceDir = process.env.DEV144_EVIDENCE_DIR || join(repo, 'docs', 'qa', 'dev-144-evidence')
const STRICT = process.env.CI === 'true' || process.env.BILIMIND_E2E_STRICT === '1'
const PASSWORD = 'dev144 transcript nits 2026!'
const REASON = 'Disk full: transcript write refused.'
const OLD_LINE = 'Original transcript line.'
const NEW_LINE = 'Corrected transcript line.'
const SECTION = 'section[aria-labelledby="rec-transcript"]'
const LINE_SELECTOR = 'textarea[aria-label="Transcript line at 0:00"], input[aria-label="Transcript line at 0:00"]'
const dir = mkdtempSync(join(tmpdir(), 'bm-dev144-'))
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

const provider = await fakeProvider(() => ({ pieces: ['Ok.'] }), {
  transcription: () => ({ text: 'fresh transcript from the fake provider' }),
})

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

/** A promise plus its resolver, so the capabilities route can hold until the test has looked at the page. */
function deferred() {
  let resolvePromise
  const promise = new Promise((r) => { resolvePromise = r })
  return { promise, resolve: resolvePromise }
}
const withTimeout = (promise, ms, label) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error(`timed out waiting for ${label}`)), ms)),
])
const until = async (fn, ms = 12_000, step = 50) => {
  const started = Date.now()
  while (Date.now() - started < ms) {
    try { const value = await fn(); if (value) return value } catch { /* keep trying */ }
    await new Promise((r) => setTimeout(r, step))
  }
  return null
}

// Records the first moment the page shows any gated transcript control (same clock as PerformanceResourceTiming,
// so the STT-on check can compare against GET /api/capabilities' responseEnd). Installed before app boot.
const observerScript = () => {
  window.__probe = { editAt: 0, transcribeAt: 0, writeAt: 0, samples: 0 }
  const scan = () => {
    const probe = window.__probe
    if (!probe || !document.body) return
    const text = document.body.innerText || ''
    if (!text) return
    probe.samples++
    const now = performance.now()
    if (!probe.editAt && text.includes('Edit transcript')) probe.editAt = now
    if (!probe.transcribeAt && text.includes('Transcribe again')) probe.transcribeAt = now
    if (!probe.writeAt && text.includes('Write the transcript')) probe.writeAt = now
  }
  const start = () => {
    const observer = new MutationObserver(scan)
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true })
    window.__probeObserver = observer
    scan()
  }
  if (document.documentElement) start()
  else document.addEventListener('DOMContentLoaded', start)
}

let host
let base
let browser
let token = ''

async function api(method, path, body, auth = token) {
  const headers = {}
  if (auth) headers.authorization = `Bearer ${auth}`
  let payload
  if (body instanceof FormData) payload = body
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body) }
  const res = await fetch(`${base}/api${path}`, { method, headers, body: payload })
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
  return { status: res.status, json, text }
}

async function seedRecording(title, line) {
  const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.from('dev144 guard audio')])
  const form = new FormData()
  form.append('file', new File([wav], `${title}.wav`, { type: 'audio/wav' }))
  const res = await fetch(`${base}/api/companion/items/upload`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form })
  const uploaded = await res.json()
  if (res.status !== 201) throw new Error(`recording upload failed: ${res.status} ${JSON.stringify(uploaded)}`)
  const meta = { ...uploaded.data.meta, duration_s: 30, transcribed_s: line ? 30 : 0 }
  if (line) meta.transcript = [{ start: 0, end: 30, text: line }]
  const patch = await api('PATCH', `/companion/items/${uploaded.data.id}`, { kind: 'recording', title, meta, preview: line ?? '' })
  if (patch.status !== 200) throw new Error(`recording seed patch failed: ${patch.status} ${patch.text.slice(0, 300)}`)
  return uploaded.data.id
}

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
    const external = []
    const pageErrors = []
    const ownOrigin = new URL(base).origin
    const track = (page) => {
      page.on('request', (req) => {
        const raw = req.url()
        if (raw.startsWith('data:') || raw.startsWith('blob:')) return
        try {
          const url = new URL(raw)
          if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== ownOrigin) external.push(raw)
        } catch { /* ignore */ }
      })
      page.on('pageerror', (err) => pageErrors.push(String(err?.message ?? err)))
    }

    const newContext = async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
      const page = await context.newPage()
      page.setDefaultTimeout(25_000)
      track(page)
      await page.addInitScript(observerScript)
      return { context, page }
    }
    const login = async (page) => {
      await page.goto(`${base}/login`)
      await page.getByRole('textbox', { name: /Password/i }).fill(PASSWORD)
      await page.getByRole('button', { name: /^sign in$/i }).click()
      await page.waitForURL((url) => url.pathname === '/app', { timeout: 25_000 })
      await page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ }).waitFor({ timeout: 25_000 })
    }
    const shot = async (page, name) => {
      await page.screenshot({ path: join(evidenceDir, name), animations: 'disabled' }).catch(() => undefined)
    }
    const nextFrames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    const gotoTranscript = async (page, id) => {
      await page.goto(`${base}/app/notes/${id}`)
      await page.getByRole('heading', { name: 'Transcript', exact: true }).waitFor({ timeout: 25_000 })
    }

    /** Holds the first GET /api/capabilities open until `release()`, so the pending state is deterministic. */
    const holdCapabilities = async (page) => {
      const requested = deferred()
      const release = deferred()
      let calls = 0
      await page.route('**/api/capabilities', async (route) => {
        if (route.request().method() !== 'GET') return route.continue()
        calls++
        if (calls === 1) requested.resolve()
        await release.promise
        await route.continue()
      })
      return { requested: requested.promise, release: () => release.resolve(), calls: () => calls }
    }
    /** What the page shows right now, plus the observer's timestamps. */
    const gatedState = (page) => page.evaluate((line) => {
      const text = document.body ? document.body.innerText : ''
      const labels = [...document.querySelectorAll('button, a')].map((el) => (el.textContent || '').trim())
      return {
        probe: { ...window.__probe },
        editBtn: labels.filter((t) => t === 'Edit transcript').length,
        transcribeBtn: labels.filter((t) => t === 'Transcribe again').length,
        writeBtn: labels.filter((t) => t === 'Write the transcript').length,
        hasEdit: text.includes('Edit transcript'),
        hasTranscribe: text.includes('Transcribe again'),
        hasWrite: text.includes('Write the transcript'),
        notice: text.includes('Speech-to-text is off'),
        reading: text.includes(line),
        heading: text.includes('Transcript'),
      }
    }, OLD_LINE)
    const activeInfo = (page) => page.evaluate((sel) => {
      const active = document.activeElement
      if (!active) return null
      const field = document.querySelector(sel)
      const root = document.querySelector('section[aria-labelledby="rec-transcript"]')
      return {
        tag: active.tagName,
        text: (active.textContent || '').trim(),
        ariaLabel: active.getAttribute('aria-label'),
        isBody: active === document.body,
        inAlert: Boolean(active.closest('[role="alert"]')),
        inSection: Boolean(root && root.contains(active)),
        fieldValue: field && 'value' in field ? field.value : null,
        fieldDisabled: field ? Boolean(field.disabled) : null,
      }
    }, LINE_SELECTOR)
    /** Waits until saving has settled after a failure and focus sits on Try again inside the alert. */
    const waitForTryAgainFocus = (page) => page.waitForFunction((sel) => {
      const active = document.activeElement
      const field = document.querySelector(sel)
      return Boolean(
        active && active !== document.body
        && active.closest('[role="alert"]')
        && /^Try again$/i.test((active.textContent || '').trim())
        && field && !field.disabled,
      )
    }, LINE_SELECTOR, { timeout: 8_000 })
    const capsResponseEnd = (page) => page.evaluate(() => {
      const entry = performance.getEntriesByType('resource').find((r) => r.name.includes('/api/capabilities'))
      return entry ? entry.responseEnd : null
    })
    /** Injects visible text once and checks the observer would have recorded it (a non-vacuous flash guard). */
    const observerSanity = (page) => page.evaluate(async () => {
      window.__probe = { editAt: 0, transcribeAt: 0, writeAt: 0, samples: 0 }
      const marker = document.createElement('div')
      marker.id = 'dev144-observer-sanity'
      marker.textContent = 'Edit transcript'
      document.body.appendChild(marker)
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const hit = window.__probe.editAt > 0
      marker.remove()
      return hit
    })

    /* -- Seed through the real API: custom provider (STT off by default), one recording per shape -------- */
    const signIn = await api('POST', '/auth/login', { password: PASSWORD }, '')
    token = signIn.json?.token ?? ''
    const cred = await api('POST', '/credentials', {
      provider: 'custom',
      base_url: `${provider.url}/v1`,
      models: { fast: 'fake-fast', smart: 'fake-smart' },
      key: `sk-${'a'.repeat(24)}`,
      label: 'DEV-144 guard provider',
    })
    const capsOff = (await api('GET', '/capabilities')).json?.data?.capabilities
    check('setup: custom provider saved and STT starts off', token.length === 64 && cred.status === 201 && capsOff?.stt?.status === 'disabled',
      `token=${token.length} cred=${cred.status} stt=${capsOff?.stt?.status}`)
    const withLineId = await seedRecording('DEV144 guard recording with transcript', OLD_LINE)
    const noLineId = await seedRecording('DEV144 guard recording without transcript', null)
    check('setup: recordings with and without an existing transcript seeded', Boolean(withLineId && noLineId))

    /* -- STT off: no gated control while GET /api/capabilities is pending --------------------------------- */
    try {
      const ctx = await newContext()
      try {
        await login(ctx.page)
        const hold = await holdCapabilities(ctx.page)
        await gotoTranscript(ctx.page, withLineId)
        await withTimeout(hold.requested, 10_000, 'GET /api/capabilities')
        await nextFrames(ctx.page)
        const held = await gatedState(ctx.page)
        check('STT off + capabilities pending (with transcript): no Edit/Transcribe/Write in the DOM while the read is held',
          held.heading && held.reading && !held.hasEdit && !held.hasTranscribe && !held.hasWrite
          && held.editBtn === 0 && held.transcribeBtn === 0 && held.writeBtn === 0
          && held.probe.editAt === 0 && held.probe.transcribeAt === 0 && held.probe.writeAt === 0,
          JSON.stringify({ held: { ...held, probe: held.probe }, heldCalls: hold.calls() }))
        hold.release()
        await ctx.page.locator(SECTION).getByText('Speech-to-text is off').waitFor({ timeout: 10_000 })
        await nextFrames(ctx.page)
        const after = await gatedState(ctx.page)
        check('STT off after capabilities answer: off notice shows, transcript stays readable, observer never saw a gated control',
          after.notice && after.reading && !after.hasEdit && !after.hasTranscribe && !after.hasWrite
          && after.editBtn === 0 && after.transcribeBtn === 0 && after.writeBtn === 0
          && after.probe.editAt === 0 && after.probe.transcribeAt === 0 && after.probe.writeAt === 0 && after.probe.samples > 20,
          JSON.stringify(after.probe))
        await shot(ctx.page, 'dev144-stt-off-with-transcript.png')
        const sanity = await observerSanity(ctx.page)
        check('observer sanity: injected "Edit transcript" text is detected', sanity)
      } finally {
        await ctx.context.close().catch(() => undefined)
      }
    } catch (error) {
      sectionFail('STT off with transcript', error)
    }

    try {
      const ctx = await newContext()
      try {
        await login(ctx.page)
        const hold = await holdCapabilities(ctx.page)
        await gotoTranscript(ctx.page, noLineId)
        await withTimeout(hold.requested, 10_000, 'GET /api/capabilities')
        await nextFrames(ctx.page)
        const held = await gatedState(ctx.page)
        check('STT off + capabilities pending (no transcript): no "Write the transcript" while the read is held',
          held.heading && !held.hasEdit && !held.hasTranscribe && !held.hasWrite && held.writeBtn === 0
          && held.probe.editAt === 0 && held.probe.transcribeAt === 0 && held.probe.writeAt === 0,
          JSON.stringify(held.probe))
        hold.release()
        await ctx.page.locator(SECTION).getByText('Speech-to-text is off').waitFor({ timeout: 10_000 })
        await nextFrames(ctx.page)
        const after = await gatedState(ctx.page)
        check('STT off after capabilities answer (no transcript): off notice shows, "Write the transcript" never rendered',
          after.notice && !after.hasEdit && !after.hasTranscribe && !after.hasWrite && after.writeBtn === 0
          && after.probe.editAt === 0 && after.probe.transcribeAt === 0 && after.probe.writeAt === 0 && after.probe.samples > 20,
          JSON.stringify(after.probe))
        await shot(ctx.page, 'dev144-stt-off-no-transcript.png')
      } finally {
        await ctx.context.close().catch(() => undefined)
      }
    } catch (error) {
      sectionFail('STT off without transcript', error)
    }

    /* -- STT on: gated controls wait for capabilities, then appear --------------------------------------- */
    const sttOn = await api('PUT', '/capabilities', { stt: { enabled: true } })
    check('setup: STT switched on -> ready', sttOn.status === 200 && sttOn.json?.data?.capabilities?.stt?.status === 'ready',
      `status=${sttOn.status} stt=${sttOn.json?.data?.capabilities?.stt?.status}`)
    try {
      const ctx = await newContext()
      try {
        await login(ctx.page)
        const hold = await holdCapabilities(ctx.page)
        await gotoTranscript(ctx.page, withLineId)
        await withTimeout(hold.requested, 10_000, 'GET /api/capabilities')
        await nextFrames(ctx.page)
        const held = await gatedState(ctx.page)
        check('STT on + capabilities pending: Edit/Transcribe stay off the page while the read is held',
          held.reading && !held.hasEdit && !held.hasTranscribe && held.editBtn === 0 && held.transcribeBtn === 0
          && held.probe.editAt === 0 && held.probe.transcribeAt === 0,
          JSON.stringify(held.probe))
        hold.release()
        await ctx.page.getByRole('button', { name: 'Edit transcript', exact: true }).waitFor({ timeout: 10_000 })
        await ctx.page.getByRole('button', { name: 'Transcribe again', exact: true }).waitFor({ timeout: 10_000 })
        const after = await gatedState(ctx.page)
        const capsEnd = await capsResponseEnd(ctx.page)
        check('STT on: Edit transcript and Transcribe again appear only after GET /api/capabilities answered',
          after.editBtn === 1 && after.transcribeBtn === 1 && capsEnd !== null
          && after.probe.editAt >= capsEnd && after.probe.transcribeAt >= capsEnd && after.probe.writeAt === 0,
          `editAt=${after.probe.editAt.toFixed(1)} transcribeAt=${after.probe.transcribeAt.toFixed(1)} capsResponseEnd=${capsEnd?.toFixed(1)}`)
      } finally {
        await ctx.context.close().catch(() => undefined)
      }
    } catch (error) {
      sectionFail('STT on ordering', error)
    }

    /* -- capabilities read failure: the existing unknown fallback still renders the controls ------------- */
    try {
      const off = await api('PUT', '/capabilities', { stt: { enabled: false } })
      const ctx = await newContext()
      try {
        await login(ctx.page)
        await ctx.page.route('**/api/capabilities', (route) => route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Capabilities unavailable.' }),
        }))
        await gotoTranscript(ctx.page, withLineId)
        const editBtn = ctx.page.getByRole('button', { name: 'Edit transcript', exact: true })
        const transcribe = ctx.page.getByRole('button', { name: 'Transcribe again', exact: true })
        await editBtn.waitFor({ timeout: 15_000 })
        check('capabilities read failure: unknown fallback still renders Edit transcript / Transcribe again',
          off.status === 200 && (await editBtn.count()) === 1 && (await transcribe.count()) === 1 && (await ctx.page.locator(SECTION).getByText(OLD_LINE).count()) >= 1)
      } finally {
        await ctx.context.close().catch(() => undefined)
      }
    } catch (error) {
      sectionFail('capabilities failure fallback', error)
    }

    /* -- PATCH 500: failed save keeps focus on Try again; Enter retries and succeeds --------------------- */
    const sttOnAgain = await api('PUT', '/capabilities', { stt: { enabled: true } })
    check('setup: STT switched on for the save-failure probe', sttOnAgain.status === 200 && sttOnAgain.json?.data?.capabilities?.stt?.status === 'ready')
    try {
      const ctx = await newContext()
      try {
        await login(ctx.page)
        await gotoTranscript(ctx.page, withLineId)
        const { page } = ctx
        const section = page.locator(SECTION)
        const editBtn = page.getByRole('button', { name: 'Edit transcript', exact: true })
        const transcribeBtn = page.getByRole('button', { name: 'Transcribe again', exact: true })
        await editBtn.waitFor({ timeout: 15_000 })
        check('DEV-134 entry intact: Edit transcript and Transcribe again are both present with a transcript',
          (await editBtn.count()) === 1 && (await transcribeBtn.count()) === 1 && (await section.innerText()).includes(OLD_LINE))

        await editBtn.focus()
        await page.keyboard.press('Enter')
        const textbox = page.getByRole('textbox', { name: 'Transcript line at 0:00' })
        await textbox.waitFor({ timeout: 10_000 })
        await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Transcript line at 0:00', { timeout: 5_000 })
        const opened = await activeInfo(page)
        check('keyboard: Enter on Edit transcript focuses the first line', opened?.ariaLabel === 'Transcript line at 0:00' && opened?.inSection === true, JSON.stringify({ ariaLabel: opened?.ariaLabel }))

        await page.keyboard.press('Control+A')
        await page.keyboard.type(NEW_LINE)
        await page.waitForFunction((sel) => document.querySelector(sel)?.value === 'Corrected transcript line.', LINE_SELECTOR, { timeout: 5_000 })
        await page.keyboard.press('Tab')
        await page.waitForFunction(() => (document.activeElement?.textContent || '').trim() === 'Save changes', { timeout: 5_000 })
        const tabbed = await activeInfo(page)
        check('keyboard: Tab from the only line reaches the Save button', tabbed?.text === 'Save changes', JSON.stringify({ text: tabbed?.text }))

        let patchCalls = 0
        const patchBodies = []
        await page.route(`**/api/companion/items/${withLineId}`, async (route, request) => {
          if (request.method() !== 'PATCH') return route.continue()
          patchCalls++
          try { patchBodies.push(request.postDataJSON()) } catch { patchBodies.push(null) }
          if (patchCalls <= 2) {
            return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: REASON }) })
          }
          return route.continue()
        })

        // First failure: server reason in role=alert, draft kept editable, focus on Try again inside the alert.
        await page.keyboard.press('Enter')
        const alert = section.locator('form [role="alert"]')
        const alertVisible = await alert.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
        if (!alertVisible) {
          const state = await page.evaluate(() => ({
            text: (document.body.innerText || '').replace(/\s+/g, ' ').slice(-600),
            active: `${document.activeElement?.tagName}:${(document.activeElement?.textContent || '').trim().slice(0, 40)}`,
          }))
          throw new Error(`alert not shown: patchCalls=${patchCalls} active=${state.active} text=${state.text}`)
        }
        await waitForTryAgainFocus(page).catch(() => undefined)
        const alertText = (await alert.innerText()).replace(/\s+/g, ' ').trim()
        const focus1 = await activeInfo(page)
        const saveDisabled1 = await page.getByRole('button', { name: 'Save changes', exact: true }).isDisabled().catch(() => null)
        const focusedTryAgain = (focus) => focus !== null && !focus.isBody && focus.inAlert && /^Try again$/i.test(focus.text)
        check('PATCH 500: role=alert shows the server reason and keeps the draft editable',
          alertText.includes(REASON) && focus1?.fieldValue === NEW_LINE && focus1?.fieldDisabled === false && saveDisabled1 === false,
          JSON.stringify({ alertText, field: focus1?.fieldValue, fieldDisabled: focus1?.fieldDisabled }))
        check('PATCH 500: after the failed save focus lands on Try again inside role=alert (not <body>)',
          focusedTryAgain(focus1),
          JSON.stringify({ tag: focus1?.tag, text: focus1?.text, inAlert: focus1?.inAlert, isBody: focus1?.isBody }))
        await shot(page, 'dev144-save-failure-focus.png')

        // Second failure through Enter on the focused Try again.
        await page.keyboard.press('Enter')
        const secondArrived = Boolean(await until(() => patchCalls >= 2, 6_000))
        if (secondArrived) await waitForTryAgainFocus(page).catch(() => undefined)
        const focus2 = await activeInfo(page)
        check('PATCH 500: a second failure via Enter on Try again again lands focus on Try again and keeps the draft',
          patchCalls === 2 && focusedTryAgain(focus2) && focus2.fieldValue === NEW_LINE,
          JSON.stringify({ patchCalls, text: focus2?.text, inAlert: focus2?.inAlert, field: focus2?.fieldValue }))

        // Third attempt succeeds.
        await page.keyboard.press('Enter')
        const savedStatusShown = await section.getByRole('status').filter({ hasText: 'Transcript saved.' })
          .waitFor({ timeout: 8_000 }).then(() => true).catch(() => false)
        let savedOk = false
        if (savedStatusShown) {
          await page.waitForFunction(() => (document.activeElement?.textContent || '').trim() === 'Edit transcript', { timeout: 5_000 }).catch(() => undefined)
          const focus3 = await activeInfo(page)
          const saved = (await api('GET', `/companion/items/${withLineId}`)).json?.data
          const row = saved?.meta?.transcript?.[0]
          const lastBody = patchBodies[patchBodies.length - 1]
          const lastRow = lastBody?.meta?.transcript?.[0]
          savedOk = patchCalls === 3 && focus3?.text === 'Edit transcript' && focus3?.isBody === false
            && row?.text === NEW_LINE && saved?.preview === NEW_LINE
          check('PATCH 500: retry succeeds, saved status shows, focus returns to Edit transcript, meta+preview updated',
            savedOk, JSON.stringify({ patchCalls, focus: focus3?.text, row, preview: saved?.preview }))
          check('PATCH 500: the successful PATCH carries full meta (transcript with start/end) and preview',
            Boolean(lastRow && lastRow.start === 0 && lastRow.end === 30 && lastRow.text === NEW_LINE
              && lastBody?.preview === NEW_LINE && lastBody?.meta?.duration_s === 30 && lastBody?.meta?.transcribed_s === 30),
            JSON.stringify({ transcript: lastBody?.meta?.transcript, preview: lastBody?.preview }))
        } else {
          check('PATCH 500: retry succeeds, saved status shows, focus returns to Edit transcript, meta+preview updated', false, JSON.stringify({ patchCalls, savedStatusShown }))
          check('PATCH 500: the successful PATCH carries full meta (transcript with start/end) and preview', false, 'no successful PATCH')
        }

        await page.reload()
        await page.getByRole('heading', { name: 'Transcript', exact: true }).waitFor({ timeout: 25_000 })
        const persisted = savedOk && await page.getByText(NEW_LINE).first().waitFor({ timeout: 15_000 }).then(() => true).catch(() => false)
        check('PATCH 500: the saved text persists after reload',
          savedOk && persisted && (await page.locator('body').innerText()).includes(NEW_LINE)
          && (await page.getByRole('button', { name: 'Edit transcript', exact: true }).count()) === 1)
      } finally {
        await ctx.context.close().catch(() => undefined)
      }
    } catch (error) {
      sectionFail('PATCH 500 focus and retry', error)
    }

    check('0 external requests during the whole run', external.length === 0, external.slice(0, 5).join(' '))
    check('0 uncaught page errors during the whole run', pageErrors.length === 0, pageErrors.slice(0, 5).join(' ; '))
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
