// U-2 (DEV-53 / AC-NOTE-11): paste and drag of links, images and files inside a note on the self-hosted web host.
// Runs against the real built host (`apps/web/dist/main.cjs`) with a real Chromium; no external calls.
// Run after `pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build`:
//   node apps/web/test/e2e-m3a-u2.mjs
// Deliberately not wired into CI (like e2e-m3a-defects.mjs): it drives the OS clipboard and trusted drag events.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const repo = resolve(webDir, '..', '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')
const evidenceDir = process.env.M3A_U2_DIR || join(repo, 'docs', 'qa', 'm3a-evidence', 'verify', 'u2')
const PASSWORD = 'e2e m3a u2 paste drop 2026!'
const dir = mkdtempSync(join(tmpdir(), 'm3a-u2-'))
mkdirSync(evidenceDir, { recursive: true })

const CRC_TABLE = (() => {
  const table = []
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const pngChunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}
const makePng = (w, h, rgb = [45, 100, 184]) => {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = rgb[0]; raw[o + 1] = rgb[1]; raw[o + 2] = rgb[2] }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))])
}
const PNG = makePng(120, 80)
const MD = Buffer.from('# Window drop\n\nDropped onto the window.\n')

let fails = 0
const check = (name, ok, detail = '') => {
  if (!ok) fails++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `  ${detail}` : ''}`)
}
const observe = (name, detail = '') => console.log(`INFO ${name}${detail ? `  ${detail}` : ''}`)
const until = async (fn, ms = 10_000, step = 100) => {
  const started = Date.now()
  while (Date.now() - started < ms) {
    try { const value = await fn(); if (value) return value } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, step))
  }
  return null
}

const requireFromCompanion = createRequire(join(webDir, '..', 'companion', 'package.json'))
let chromium
try { ;({ chromium } = requireFromCompanion('playwright-core')) } catch { console.log('SKIP playwright-core missing'); process.exit(0) }

const host = spawn(process.execPath, [mainCjs], {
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
host.stderr.on('data', (c) => { stderr += c })
const base = await new Promise((resolveUrl, reject) => {
  const timer = setTimeout(() => reject(new Error(`host did not start\n${stderr}`)), 30_000)
  let out = ''
  host.stdout.on('data', (chunk) => {
    out += chunk
    for (const line of out.split('\n')) {
      if (!line.trim()) continue
      try {
        const event = JSON.parse(line)
        if (event.msg === 'listening' && typeof event.url === 'string') { clearTimeout(timer); resolveUrl(event.url) }
      } catch { /* not JSON */ }
    }
  })
  host.once('exit', (code) => { clearTimeout(timer); reject(new Error(`host exited (${code})\n${stderr}`)) })
})

const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }).catch(() =>
  chromium.launch({ headless: true, args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }))

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base }).catch(() => undefined)
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  await page.goto(`${base}/login`)
  await page.getByRole('textbox', { name: /password/i }).fill(PASSWORD)
  await page.getByRole('button', { name: /^sign in$/i }).click()
  await page.waitForURL((url) => url.pathname === '/app', { timeout: 20_000 })
  const token = (await context.cookies()).find((c) => c.name === 'bilimind_token')?.value ?? ''
  const api = async (method, path, body) => {
    const headers = { authorization: `Bearer ${token}` }
    const res = await fetch(`${base}/api${path}`, { method, headers, ...(body !== undefined ? { 'content-type': 'application/json', body: JSON.stringify(body) } : {}) })
    const text = await res.text()
    let json = null
    try { json = text ? JSON.parse(text) : null } catch { /* not JSON */ }
    return { status: res.status, json, text }
  }
  const notePage = (await api('POST', '/companion/items', {
    id: crypto.randomUUID(), kind: 'page', title: 'U-2 paste and drop', meta: { template: 'blank', props: { fresh: true } }, source: 'made',
  })).json.data
  const openNote = async () => {
    await page.goto(`${base}/app/notes/${notePage.id}`)
    const prose = page.locator('.ProseMirror').first()
    await prose.waitFor({ timeout: 15_000 })
    await until(async () => (await prose.locator('p').count()) > 0 || (await prose.innerText()).length > 0, 5000)
    await until(async () => (await page.locator('.pg-status').innerText().catch(() => '')).trim() === 'Saved', 10_000)
    return prose
  }
  const waitSaved = async () => {
    const ok = await until(async () => (await page.locator('.pg-status').innerText().catch(() => '')).trim() === 'Saved', 15_000)
    // The status flips before the last Yjs update round-trip settles on some builds; wait for one refresh beat.
    await page.waitForFunction(() => document.querySelector('.pg-status')?.textContent?.trim() === 'Saved', null, { timeout: 5000 }).catch(() => undefined)
    return Boolean(ok)
  }
  let prose = await openNote()
  const itemsOfKind = async (kind) => (await api('GET', `/companion/items?kind=${kind}`)).json.data

  /* 1. Paste a link: pasted URL becomes a link and survives save + reload. */
  await prose.click()
  await page.keyboard.type('Read the planner: ')
  let linkMethod = 'clipboard'
  try {
    await page.evaluate(async () => { await navigator.clipboard.writeText('https://example.org/planner') })
    await page.keyboard.press('Control+V')
  } catch {
    linkMethod = 'synthetic'
    await page.evaluate(() => {
      const dt = new DataTransfer()
      dt.setData('text/plain', 'https://example.org/planner')
      document.querySelector('.ProseMirror')?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    })
  }
  const pastedAnchor = await until(async () => (await prose.locator('a[href*="example.org/planner"]').count()) > 0, 6000)
  check('U-2 paste link: a pasted URL becomes a link in the note', Boolean(pastedAnchor), `method=${linkMethod}`)
  await waitSaved()
  prose = await openNote()
  const linkAfterReload = await until(async () => (await prose.locator('a[href*="example.org/planner"]').count()) > 0, 6000)
  check('U-2 paste link: the link survives save + reload', Boolean(linkAfterReload))
  await page.screenshot({ path: join(evidenceDir, 'u2-link-pasted.png') })

  /* 2. Paste a clipboard image: inserted as an image block (data URL in the doc), rendered and saved. */
  await prose.click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  const photoBefore = new Set((await itemsOfKind('photo')).map((i) => i.id))
  let imageMethod = 'clipboard'
  try {
    await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })])
    }, PNG.toString('base64'))
    await page.keyboard.press('Control+V')
  } catch (error) {
    imageMethod = `synthetic (${error instanceof Error ? error.message : String(error)})`
    await page.evaluate((b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const dt = new DataTransfer()
      dt.items.add(new File([bytes], 'clipboard-shot.png', { type: 'image/png' }))
      document.querySelector('.ProseMirror')?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    }, PNG.toString('base64'))
  }
  const pastedImg = await until(async () => {
    const el = prose.locator('.pg-image img').first()
    if (!(await el.count())) return null
    return el.evaluate((img) => ({ complete: img.complete, naturalWidth: img.naturalWidth, src: (img.getAttribute('src') ?? '').slice(0, 40) }))
  }, 8000)
  const newPhotos = (await itemsOfKind('photo')).filter((i) => !photoBefore.has(i.id))
  observe('paste clipboard image: official behavior', `method=${imageMethod} img=${JSON.stringify(pastedImg)} newPhotoItems=${newPhotos.length} (embedded as a data URL, not uploaded as an item)`)
  check('U-2 paste clipboard image: the pasted image renders in the note', Boolean(pastedImg && pastedImg.naturalWidth > 0), JSON.stringify(pastedImg))
  await waitSaved()
  prose = await openNote()
  const imgAfterReload = await until(async () => {
    const el = prose.locator('.pg-image img').first()
    if (!(await el.count())) return null
    return el.evaluate((img) => ({ complete: img.complete, naturalWidth: img.naturalWidth, src: (img.getAttribute('src') ?? '').slice(0, 40) }))
  }, 8000)
  check('U-2 paste clipboard image: the image survives save + reload', Boolean(imgAfterReload && imgAfterReload.naturalWidth > 0), JSON.stringify(imgAfterReload))
  await page.screenshot({ path: join(evidenceDir, 'u2-clipboard-image-pasted.png') })

  /* 3. Drag an image file onto the note page: uploaded to My notes as a photo item (official window drop), not embedded. */
  prose = await openNote()
  const blocksBeforeDrop = await prose.locator('.pg-image').count()
  const photoBeforeDrop = new Set((await itemsOfKind('photo')).map((i) => i.id))
  const dtPhoto = await page.evaluateHandle((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const dt = new DataTransfer()
    dt.items.add(new File([bytes], 'dropped-photo.png', { type: 'image/png' }))
    return dt
  }, PNG.toString('base64'))
  await page.dispatchEvent('.ProseMirror', 'dragover', { dataTransfer: dtPhoto })
  await page.dispatchEvent('.ProseMirror', 'drop', { dataTransfer: dtPhoto })
  const droppedPhoto = await until(async () => (await itemsOfKind('photo')).filter((i) => !photoBeforeDrop.has(i.id)).find((i) => i.title === 'dropped-photo.png') ?? null, 12_000)
  const toastAfterDrop = (await page.locator('body').innerText()).match(/Saved to [^\n]+/)?.[0] ?? ''
  check('U-2 drag image onto the note page: uploaded as a photo item in My notes on the instance origin',
    Boolean(droppedPhoto) && droppedPhoto.file_url === `${base}/api/companion-files/${droppedPhoto.id}` && !droppedPhoto.subject_id && /Saved to My notes/.test(toastAfterDrop),
    `item=${droppedPhoto?.id ?? 'none'} file_url=${droppedPhoto?.file_url ?? ''} toast="${toastAfterDrop}"`)
  observe('drag image onto the note page: landing point', `not embedded in the open note (blocks ${blocksBeforeDrop}->${await prose.locator('.pg-image').count()}); saved to My notes and reopenable`)
  await page.screenshot({ path: join(evidenceDir, 'u2-file-dropped-on-page.png') })
  if (droppedPhoto) {
    await page.goto(`${base}/app/notes/${droppedPhoto.id}`)
    await page.getByText('dropped-photo.png').first().waitFor({ timeout: 15_000 })
    const rendered = await until(async () => {
      const img = page.locator('figure img').first()
      if (!(await img.count())) return null
      const state = await img.evaluate((el) => ({ complete: el.complete, naturalWidth: el.naturalWidth }))
      return state.naturalWidth > 0 ? state : null
    }, 8000)
    const fetched = await page.evaluate(async (url) => { const r = await fetch(url); return { status: r.status, bytes: (await r.arrayBuffer()).byteLength } }, droppedPhoto.file_url)
    check('U-2 dropped image is reopenable: the photo note renders the same-origin image and the session fetches the bytes',
      Boolean(rendered && rendered.naturalWidth === 120) && fetched.status === 200 && fetched.bytes === PNG.length,
      `img=${JSON.stringify(rendered)} fetch=${fetched.status}/${fetched.bytes}B`)
    await page.screenshot({ path: join(evidenceDir, 'u2-dropped-photo-reopened.png') })
  }

  /* 4. Drag a document onto the window (outside the editor): uploaded to My notes as a file item, reopenable. */
  prose = await openNote()
  const fileBeforeDrop = new Set((await itemsOfKind('file')).map((i) => i.id))
  const dtMd = await page.evaluateHandle((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const dt = new DataTransfer()
    dt.items.add(new File([bytes], 'window-drop.md', { type: 'text/markdown' }))
    return dt
  }, MD.toString('base64'))
  await page.dispatchEvent('.pg-top', 'dragover', { dataTransfer: dtMd })
  await page.dispatchEvent('.pg-top', 'drop', { dataTransfer: dtMd })
  const droppedMd = await until(async () => (await itemsOfKind('file')).filter((i) => !fileBeforeDrop.has(i.id)).find((i) => i.title === 'window-drop.md') ?? null, 12_000)
  const toastAfterWindowDrop = (await page.locator('body').innerText()).match(/Saved to [^\n]+/)?.[0] ?? ''
  check('U-2 drag document onto the window: uploaded as a file item in My notes on the instance origin',
    Boolean(droppedMd) && droppedMd.file_url === `${base}/api/companion-files/${droppedMd.id}` && !droppedMd.subject_id && /Saved to My notes/.test(toastAfterWindowDrop),
    `item=${droppedMd?.id ?? 'none'} file_url=${droppedMd?.file_url ?? ''} toast="${toastAfterWindowDrop}"`)
  await page.screenshot({ path: join(evidenceDir, 'u2-file-dropped-on-window.png') })
  if (droppedMd) {
    await page.goto(`${base}/app/notes/${droppedMd.id}`)
    await page.getByText('window-drop.md').first().waitFor({ timeout: 15_000 })
    const downloadHref = await page.locator('a[download]').first().getAttribute('href').catch(() => null)
    const fetched = await page.evaluate(async (url) => { const r = await fetch(url); return { status: r.status, text: await r.text() } }, droppedMd.file_url)
    check('U-2 dropped document is reopenable: Download link is same-origin and the session fetches the text',
      downloadHref === `${base}/api/companion-files/${droppedMd.id}` && fetched.status === 200 && fetched.text.includes('Dropped onto the window'),
      `download=${downloadHref} fetch=${fetched.status}`)
    await page.screenshot({ path: join(evidenceDir, 'u2-dropped-md-reopened.png') })
  }

  /* 5. Drag a link into the note editor: the dropped link becomes an anchor and survives save + reload. */
  prose = await openNote()
  await page.evaluate(() => {
    const a = document.createElement('a')
    a.id = 'u2-drag-source'
    a.href = 'https://example.org/mouse-dragged'
    a.textContent = 'drag me'
    a.draggable = true
    a.style.cssText = 'position:fixed;left:8px;top:8px;z-index:99999;background:#fff;padding:6px;border:1px solid #333'
    document.body.appendChild(a)
  })
  const srcBox = await page.locator('#u2-drag-source').boundingBox()
  const targetHandle = await prose.locator('p').last().elementHandle()
  const tgtBox = await targetHandle.boundingBox()
  await page.mouse.move(srcBox.x + srcBox.width / 2, srcBox.y + srcBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(tgtBox.x + 40, tgtBox.y + tgtBox.height / 2, { steps: 12 })
  await page.mouse.move(tgtBox.x + 60, tgtBox.y + tgtBox.height / 2, { steps: 4 })
  await page.mouse.up()
  const draggedAnchor = await until(async () => (await prose.locator('a[href*="example.org/mouse-dragged"]').count()) > 0, 6000)
  await page.evaluate(() => document.getElementById('u2-drag-source')?.remove())
  check('U-2 drag link into the note editor: the dropped link becomes an anchor', Boolean(draggedAnchor))
  await waitSaved()
  prose = await openNote()
  const draggedAfterReload = await until(async () => (await prose.locator('a[href*="example.org/mouse-dragged"]').count()) > 0, 6000)
  check('U-2 drag link into the note editor: the anchor survives save + reload', Boolean(draggedAfterReload))
  await page.screenshot({ path: join(evidenceDir, 'u2-link-dragged.png') })
} catch (error) {
  console.log(`ERROR e2e-m3a-u2 threw: ${error instanceof Error ? error.stack ?? error.message : error}`)
  fails++
} finally {
  await browser.close().catch(() => undefined)
  host.kill()
}
console.log(fails ? `e2e-m3a-u2: ${fails} check(s) failed` : 'e2e-m3a-u2: all checks PASS')
process.exit(fails ? 1 : 0)
