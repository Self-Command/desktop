// Route probe for the M4 acceptance A slice (DEV-86): prints what the built web host answers for every M4-A route the
// exported SPA and its clients call. Reads only; no assertions, no external network. The verdicts are in
// docs/qa/m4a-acceptance-report.md and guarded by m4a-acceptance.test.ts / e2e-m4a.mjs.
// Run: node apps/web/test/m4a-probe.mjs
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')
const PASSWORD = 'm4a probe password 2026!'
const dir = mkdtempSync(join(tmpdir(), 'bm-web-m3a-m4a-probe-'))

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
child.stderr.on('data', (chunk) => (stderr += chunk))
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

let token
async function call(method, path, body) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(`${base}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* not JSON */ }
  return { status: res.status, json, text }
}

try {
  token = (await call('POST', '/auth/login', { password: PASSWORD })).json.token
  const list = [
    ['GET', '/search?q=photosynthesis'],
    ['POST', '/companion/links/unfurl', { url: 'https://example.com/article' }],
    ['POST', '/companion/links/unfurl', { url: 'http://127.0.0.1:9/secret' }],
    ['POST', '/companion/imports/youtube', { url: 'https://www.youtube.com/playlist?list=PLabcdefghijkl' }],
    ['GET', '/companion/imports/classroom'],
    ['POST', '/companion/imports/classroom/connect', {}],
    ['GET', '/companion/imports/notion'],
    ['POST', '/companion/imports/notion/connect', {}],
    ['GET', '/companion/mcp/connections'],
    ['GET', '/companion/connections'],
    ['GET', '/companion/calendar/feed'],
    ['POST', '/companion/folders/pick', {}],
    ['POST', '/companion/folders/upload', {}],
    ['POST', '/materials', {}],
  ]
  for (const [method, path, body] of list) {
    const r = await call(method, path, body)
    console.log(`${method} ${path} -> ${r.status} ${r.text.replace(/\s+/g, ' ').slice(0, 160)}`)
  }
} finally {
  child.kill()
  await new Promise((r) => { child.once('exit', r); setTimeout(r, 4000) })
  rmSync(dir, { recursive: true, force: true })
}
