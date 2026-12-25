// Route probe for the M5 acceptance A slice (DEV-120): prints what the built web host answers for every M5 route
// the exported SPA and its clients call (single-user surfaces, public/share pages, plan/usage, notifications, share
// lifecycle). Reads only; no assertions, no external network. The verdicts are in
// docs/qa/m5a-acceptance-report.md and guarded by m5a-acceptance.test.ts / e2e-m5a.mjs.
// Run: node apps/web/test/m5a-probe.mjs
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = resolve(here, '..')
const mainCjs = join(webDir, 'dist', 'main.cjs')
const spaDir = process.env.BILIMIND_SPA_DIR || join(webDir, '..', 'companion', 'spa')
const PASSWORD = 'm5a probe password 2026!'
const dir = mkdtempSync(join(tmpdir(), 'bm-web-m3a-m4a-probe-m5a-'))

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
async function call(method, path, body, auth = token) {
  const headers = {}
  if (auth) headers.authorization = `Bearer ${auth}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(`${base}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* not JSON */ }
  return { status: res.status, json, text }
}

try {
  token = (await call('POST', '/auth/login', { password: PASSWORD }, null)).json.token
  const course = (await call('POST', '/companion/subjects', { title: 'M5 probe course', format: 'path' })).json.data
  const subjectId = course.id
  const shareId = '00000000-0000-4000-8000-000000000001'
  const itemId = '00000000-0000-4000-8000-000000000002'
  await call('POST', '/companion/items', {
    id: itemId, kind: 'page', subject_id: subjectId, title: 'M5 probe note',
    preview: 'Probe body', meta: { template: 'blank', props: { fresh: true } }, source: 'made',
  })

  console.log('--- authenticated: single-user surfaces, plan state, absent hosted routes ---')
  const authed = [
    ['GET', '/auth/me'],
    ['GET', '/companion/single-user'],
    ['GET', '/companion/usage'],
    ['GET', '/allowance'],
    ['GET', '/notifications'],
    ['GET', '/companion/spending'],
    ['GET', '/companion/bootstrap'],
    ['GET', `/companion/subjects/${subjectId}`],
    ['GET', '/companion/orgs'],
    ['GET', '/organizations'],
    ['GET', '/companion/organizations'],
    ['GET', '/companion/classes'],
    ['GET', '/companion/teams'],
    ['GET', '/companion/plan'],
    ['GET', '/companion/billing'],
    ['GET', '/companion/credits'],
    ['GET', '/companion/subscription'],
    ['GET', '/companion/orders'],
    ['GET', '/companion/invoices'],
    ['POST', '/companion/checkout', {}],
    ['POST', '/billing/topup', {}],
    ['POST', '/notifications/1/read', {}],
  ]
  for (const [method, path, body] of authed) {
    const r = await call(method, path, body)
    console.log(`${method} ${path} -> ${r.status} ${r.text.replace(/\s+/g, ' ').slice(0, 180)}`)
  }

  console.log('--- share lifecycle: create, read-only public card, join refusal, rotate, turn off ---')
  const made = await call('POST', `/companion/subjects/${subjectId}/share`, {})
  const share = made.json?.data
  console.log(`POST /companion/subjects/:id/share -> ${made.status} code=${share?.code ?? ''} url=${share?.url ?? ''}`)
  if (share) {
    console.log(`GET /companion/shares/:id -> ${(await call('GET', `/companion/shares/${share.id}`)).status}`)
    const pub = await call('GET', `/public/shares/${encodeURIComponent(share.code)}`, undefined, null)
    console.log(`GET /public/shares/:code (no auth) -> ${pub.status} ${pub.text.replace(/\s+/g, ' ').slice(0, 140)}`)
    const joined = await call('POST', `/companion/shares/join/${encodeURIComponent(share.code)}`, {})
    console.log(`POST /companion/shares/join/:code -> ${joined.status} ${joined.text.replace(/\s+/g, ' ').slice(0, 140)}`)
    const rotated = await call('POST', `/companion/shares/${share.id}/code`, {})
    const oldCode = await call('GET', `/public/shares/${encodeURIComponent(share.code)}`, undefined, null)
    console.log(`POST /companion/shares/:id/code -> ${rotated.status} ; old code -> ${oldCode.status}`)
    const off = await call('DELETE', `/companion/shares/${share.id}`)
    const afterOff = await call('GET', `/public/shares/${encodeURIComponent(rotated.json?.data?.code ?? '')}`, undefined, null)
    console.log(`DELETE /companion/shares/:id -> ${off.status} ; rotated code -> ${afterOff.status}`)
  }

  console.log('--- signed out ---')
  const anon = [
    ['GET', '/public/shares/abc123'],
    ['GET', '/public/shares/not-a-real-code'],
    ['GET', `/companion/shares/${shareId}`],
    ['POST', '/companion/shares/join/abc123', {}],
    ['GET', `/companion/items/${itemId}`],
    ['GET', `/companion/subjects/${subjectId}`],
  ]
  for (const [method, path, body] of anon) {
    const r = await call(method, path, body, null)
    console.log(`${method} ${path} -> ${r.status} ${r.text.replace(/\s+/g, ' ').slice(0, 180)}`)
  }
  console.log('--- spa page routes (HTTP status only; SPA fallback) ---')
  for (const p of ['/shared/abc123', '/join/abc123', '/app/class/' + subjectId, '/app/settings?section=team', '/app/settings?section=plan', `/p/operator/m5-probe-course`, '/app/p/' + itemId]) {
    for (const [who, auth] of [['anon', null], ['authed', token]]) {
      const res = await fetch(`${base}${p}`, { headers: auth ? { authorization: `Bearer ${auth}` } : {} })
      console.log(`GET ${p} (${who}) -> ${res.status} ${res.headers.get('content-type') || ''}`)
    }
  }
} finally {
  child.kill()
  await new Promise((r) => { child.once('exit', r); setTimeout(r, 4000) })
  rmSync(dir, { recursive: true, force: true })
}
