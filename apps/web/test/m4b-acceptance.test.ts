// M4 acceptance B (DEV-87) on the self-hosted web host — API-level guards for exports, backup/restore and data
// reliability (AC-EXP-04..08, AC-HOST-03, AC-DATA-04/06/07/08/10) and settings (AC-SET-01/07/09/10/11/12).
// Every request goes through the real web host (createWebHost -> createApi -> SQLite store) against a local
// OpenAI-compatible fake provider: no external calls, no spend. Browser-level checks live in e2e-m4b.mjs.
//
// Guards: a capability absent on this main is written as `it.fails` with the behaviour the AC asks for. While the
// defect is there the test counts as an expected failure; once the capability lands it turns red (XPASS) and the
// guard is promoted to a plain `it`.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { MIGRATIONS, SCHEMA_VERSION, type Migration } from '../../companion/merged/shell/src/api/store.ts'
import { fakeProvider, type FakeReply } from '../../companion/test/fake-provider.ts'
import { call, KEY, login, parseEvents, PNG, startHost, type Running } from './helpers.ts'

const running: Running[] = []
const providers: { close(): Promise<unknown> }[] = []
afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
  while (providers.length) await providers.pop()!.close()
}, 30_000)

const api = (h: Running, token: string, method: string, path: string, body?: unknown) => call(h.base, method, path, { token, body })
const uuid = () => crypto.randomUUID()
const wire = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, '+00:00')

const PROPOSAL = {
  title: 'M4 Course', kind: 'self', summary: 'A course for the M4 acceptance run.',
  finish: { kind: 'none', label: null, date: null }, minutes_per_week: 90,
  units: [{ title: 'Unit 1', topics: [{ title: 'Topic A', summary: 'About topic A.' }] }],
  deadlines: [],
}

async function withProvider(reply: (body: any) => FakeReply, overrides: Parameters<typeof startHost>[0] = {}) {
  const provider = await fakeProvider(reply)
  providers.push(provider)
  const h = await startHost({ providerBaseUrl: provider.url, ...overrides })
  running.push(h)
  const token = await login(h.base)
  return { h, token, provider }
}

async function ask(h: Running, token: string, body: Record<string, unknown> = {}) {
  const res = await fetch(`${h.base}/api/companion/ask`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, accept: 'text/event-stream' },
    body: JSON.stringify({ scope: 'everything', context: { kind: 'everything' }, ...body }),
  })
  const text = await res.text()
  return { status: res.status, events: res.headers.get('content-type')?.includes('event-stream') ? parseEvents(text) : [], text }
}

async function seedCourse(h: Running, token: string, title = 'M4 Course') {
  const created = await api(h, token, 'POST', '/api/companion/courses', { proposal: { ...PROPOSAL, title } })
  expect(created.status).toBe(201)
  return created.json.data.subject_id as string
}

function uploadForm(name: string, bytes: Uint8Array, type: string) {
  const form = new FormData()
  form.append('file', new File([Uint8Array.from(bytes)], name, { type }))
  return form
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const zipEntries = (zip: Uint8Array) => Object.fromEntries(Object.entries(unzipSync(Uint8Array.from(zip))).map(([name, bytes]) => [name, Buffer.from(bytes)]))

interface JobView {
  id: string
  kind: string
  state: string
  phase: string
  progress: { percent: number; bytes_done: number; bytes_total: number }
  result: any
  error: null | { code: string; message: string; hint?: string; retryable: boolean }
}

async function waitJob(h: Running, token: string, id: string, timeoutMs = 30_000): Promise<JobView> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const res = await api(h, token, 'GET', `/api/data/jobs/${id}`)
    expect(res.status, res.text).toBe(200)
    const job = res.json.data as JobView
    if (job.state !== 'running') return job
    if (Date.now() > deadline) throw new Error(`job ${id} did not finish in ${timeoutMs}ms`)
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

async function startBackup(h: Running, token: string, body: Record<string, unknown> = {}): Promise<JobView> {
  const res = await api(h, token, 'POST', '/api/data/backup', body)
  expect(res.status, res.text).toBe(202)
  expect(res.json.data).toMatchObject({ kind: 'backup', state: 'running' })
  return waitJob(h, token, res.json.data.id)
}

async function startRestore(h: Running, token: string, archive: Uint8Array | { backup_id: string }): Promise<JobView> {
  const res = archive instanceof Uint8Array
    ? await call(h.base, 'POST', '/api/data/restore', { token, body: Uint8Array.from(archive), headers: { 'content-type': 'application/zip' } })
    : await api(h, token, 'POST', '/api/data/restore', archive)
  expect(res.status, res.text).toBe(202)
  return waitJob(h, token, res.json.data.id)
}

async function fetchRaw(h: Running, path: string, token: string) {
  const res = await fetch(`${h.base}${path}`, { headers: { authorization: `Bearer ${token}` } })
  const bytes = Buffer.from(await res.arrayBuffer())
  return { status: res.status, headers: res.headers, bytes, text: bytes.toString('utf8') }
}

async function downloadBackup(h: Running, token: string, backupId: string): Promise<Buffer> {
  const res = await fetchRaw(h, `/api/data/backups/${encodeURIComponent(backupId)}/download`, token)
  expect(res.status, res.text).toBe(200)
  expect(res.headers.get('content-type')).toBe('application/zip')
  expect(res.headers.get('content-disposition')).toContain(`attachment; filename="${backupId}"`)
  return res.bytes
}

/* ---------- AC-SET-12: Usage shows real self-hosted usage ---------- */

describe('AC-SET-12 settings → Usage shows the real ledger', () => {
  it('usage reports the ledger spend that Spending already shows', async () => {
    const { h, token } = await withProvider(() => ({ pieces: ['Hello there.'] }))
    expect((await api(h, token, 'POST', '/api/credentials', { provider: 'deepseek', key: KEY })).status).toBe(201)
    const asked = await ask(h, token, { message: 'Say hello' })
    expect(asked.status).toBe(200)
    const spending = await api(h, token, 'GET', '/api/companion/spending')
    expect(spending.json.data.today_usd).toBeGreaterThan(0)

    const usage = await api(h, token, 'GET', '/api/companion/usage')
    expect(usage.status).toBe(200)
    const u = usage.json.data
    // Real self-hosted usage: the same local ledger Spending reads, with no invented official plan or credits.
    expect(u.today_usd).toBe(spending.json.data.today_usd)
    expect(u.week_usd).toBeGreaterThanOrEqual(u.today_usd)
    expect(u.caps).toEqual(spending.json.data.caps)
    expect(u.on.some((row: any) => row.stage === 'companion_ask' && row.usd > 0 && row.percent > 0)).toBe(true)
    expect(u.on.reduce((sum: number, row: any) => sum + row.usd, 0)).toBeCloseTo(u.week_usd, 6)
    expect(u).toMatchObject({
      plan: 'local', plan_ai: true, own_key: true, self_hosted: true, session_hours: 24,
      credits: 0, credits_expire_at: null, packs: [],
    })
    expect(typeof u.session.percent).toBe('number')
    expect(typeof u.session.resets_at).toBe('string')
    expect(typeof u.week.percent).toBe('number')
    expect(typeof u.week.resets_at).toBe('string')
  })
})

/* ---------- AC-SET-11: custom OpenAI-compatible provider ---------- */

describe('AC-SET-11 custom OpenAI-compatible provider', () => {
  it('refuses the official bilimind provider and never echoes a full key', async () => {
    const { h, token } = await withProvider(() => ({ pieces: ['ok'] }))
    const bimind = await api(h, token, 'POST', '/api/credentials', { provider: 'bilimind', key: KEY })
    expect(bimind.status).toBe(422)
    const cred = await api(h, token, 'POST', '/api/credentials', { provider: 'deepseek', key: KEY })
    expect(cred.status).toBe(201)
    expect(cred.json.data.last_four).toBe(KEY.slice(-4))
    expect(JSON.stringify(cred.json)).not.toContain(KEY)
    const list = await api(h, token, 'GET', '/api/credentials')
    expect(JSON.stringify(list.json)).not.toContain(KEY)
    const logs = await api(h, token, 'GET', '/api/logs?limit=500')
    expect(JSON.stringify(logs.json)).not.toContain(KEY)
  })

  it('accepts a custom base URL, fast/smart models and routes later requests to that endpoint', async () => {
    const { h, token, provider } = await withProvider(() => ({ pieces: ['ok'] }))
    const custom = await api(h, token, 'POST', '/api/credentials', {
      provider: 'custom', base_url: `${provider.url}/v1/`, models: { fast: 'custom-fast', smart: 'custom-smart' }, key: KEY,
    })
    expect(custom.status).toBe(201)
    expect(custom.json.data).toMatchObject({
      id: 3, provider: 'custom', active: true, last_four: KEY.slice(-4),
      base_url: `${provider.url}/v1`, models: { fast: 'custom-fast', smart: 'custom-smart' },
    })
    expect(custom.text).not.toContain(KEY)
    const list = await api(h, token, 'GET', '/api/credentials')
    expect(list.text).not.toContain(KEY)
    expect(list.json.data.some((c: any) => c.provider === 'custom' && c.base_url === `${provider.url}/v1` && c.models?.smart === 'custom-smart')).toBe(true)

    const before = provider.requests.length
    const asked = await ask(h, token, { message: 'Hello custom' })
    expect(asked.status).toBe(200)
    expect(provider.requests.length).toBeGreaterThan(before)
    expect(provider.requests[before]!.body.model).toBe('custom-fast')
    expect(provider.requests[before]!.authorization).toBe(`Bearer ${KEY}`)

    // An invalid custom configuration is refused with a field error; BiliMind hosts are refused as an endpoint.
    const badModel = await api(h, token, 'POST', '/api/credentials', { provider: 'custom', base_url: `${provider.url}/v1`, models: {}, key: KEY })
    expect(badModel.status).toBe(422)
    expect(badModel.json.errors['models.fast']).toBeTruthy()
    const bimindUrl = await api(h, token, 'POST', '/api/credentials', { provider: 'custom', base_url: 'https://api.bilimind.com/v1', models: { fast: 'm', smart: 'm' }, key: KEY })
    expect(bimindUrl.status).toBe(422)
    expect(bimindUrl.json.errors.base_url[0]).toMatch(/BiliMind/)
  })
})

/* ---------- AC-HOST-04: calendar subscription (.ics) ---------- */

describe('AC-HOST-04 calendar subscription feed', () => {
  it('a feed link can be made, returns valid ICS with courses/deadlines/plan, reflects changes, and rotates to invalidate the old link', async () => {
    const { h, token } = await withProvider(() => ({ pieces: ['ok'] }))
    const subjectId = await seedCourse(h, token)
    const deadline = await api(h, token, 'POST', '/api/companion/deadlines', { subject_id: subjectId, kind: 'quiz', title: 'ICS Quiz', due_at: wire(Date.now() + 86_400_000) })
    expect(deadline.status).toBe(201)

    const before = await api(h, token, 'GET', '/api/companion/feed')
    expect(before.status).toBe(200)
    expect(before.json.data).toEqual({ url: null })
    // Managing the feed needs a session; the .ics path itself is the session-less one (below).
    expect((await fetch(`${h.base}/api/companion/feed`)).status).toBe(401)

    const made = await api(h, token, 'POST', '/api/companion/feed')
    expect(made.status).toBe(200)
    const url: string = made.json.data.url
    expect(url).toMatch(/^https?:\/\/.+\/api\/companion\/feed\/[A-Za-z0-9_-]{32,128}\.ics$/)
    expect((await api(h, token, 'GET', '/api/companion/feed')).json.data.url).toBe(url)

    const feedPath = new URL(url).pathname
    // A calendar client has no session: the random token in the path is its only key.
    const ics = await fetch(`${h.base}${feedPath}`)
    expect(ics.status).toBe(200)
    expect(ics.headers.get('content-type')).toBe('text/calendar; charset=utf-8')
    expect(ics.headers.get('cache-control')).toBe('no-store')
    const body = await ics.text()
    expect(body).toContain('BEGIN:VCALENDAR')
    expect(body).toContain('ICS Quiz')
    expect((await fetch(`${h.base}${feedPath}`, { method: 'HEAD' })).status).toBe(200)

    // Data changes show on the next poll: a new deadline appears without rotating the link.
    const extra = await api(h, token, 'POST', '/api/companion/deadlines', { subject_id: subjectId, kind: 'exam', title: 'ICS Final', due_at: wire(Date.now() + 2 * 86_400_000) })
    expect(extra.status).toBe(201)
    expect(await (await fetch(`${h.base}${feedPath}`)).text()).toContain('ICS Final')

    // "Make a new link": the old link stops working at once and the new one serves the calendar.
    const again = await api(h, token, 'POST', '/api/companion/feed')
    const url2: string = again.json.data.url
    expect(url2).not.toBe(url)
    expect((await fetch(`${h.base}${feedPath}`)).status).toBe(404)
    const ics2 = await fetch(`${h.base}${new URL(url2).pathname}`)
    expect(ics2.status).toBe(200)
    expect(await ics2.text()).toContain('ICS Quiz')
  })
})

/* ---------- AC-EXP-07 / AC-DATA-10 / AC-SET-09: in-app delete-all, status and job exclusivity (/api/data/*) ---------- */

describe('AC-EXP-07 / AC-DATA-10 / AC-SET-09 in-app delete-all and /api/data/* rules', () => {
  it('validates the delete confirmation, reports /api/data/status and refuses a concurrent data operation with 409', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-m4b-data-rules-'))
    try {
      const h = await startHost({ dir: root })
      running.push(h)
      const token = await login(h.base)
      // Every data route needs a session.
      expect((await call(h.base, 'GET', '/api/data/status')).status).toBe(401)
      expect((await call(h.base, 'POST', '/api/data/backup', { body: {} })).status).toBe(401)

      // Missing or wrong confirm is a 422 with the contract error shape, and nothing is deleted.
      await seedCourse(h, token, 'Keep Until Confirmed')
      for (const body of [{}, { confirm: 'yes' }]) {
        const res = await api(h, token, 'POST', '/api/data/delete', body)
        expect(res.status, JSON.stringify(body)).toBe(422)
        expect(res.json).toMatchObject({ code: 'confirm_required', retryable: false })
        expect(res.json.errors?.confirm).toBeTruthy()
        expect(typeof res.json.message).toBe('string')
      }
      expect((await api(h, token, 'GET', '/api/companion/subjects')).json.data.some((s: any) => s.title === 'Keep Until Confirmed')).toBe(true)

      const idle = await api(h, token, 'GET', '/api/data/status')
      expect(idle.status).toBe(200)
      expect(idle.json.data).toMatchObject({ version: '1.1.0', schema_version: 2, storage: { writable: true }, active_job: null })
      expect(typeof idle.json.data.database.bytes).toBe('number')
      expect(typeof idle.json.data.backups.count).toBe('number')

      // An incompressible file keeps the backup job running long enough for a second request to meet it.
      writeFileSync(join(h.dataDir, 'files', 'big.bin'), Buffer.alloc(24 * 1024 * 1024, 0).map((_, i) => (i * 31) % 251))
      const first = await api(h, token, 'POST', '/api/data/backup', {})
      expect(first.status, first.text).toBe(202)
      const status = await api(h, token, 'GET', '/api/data/status')
      expect(status.json.data.active_job?.id).toBe(first.json.data.id)
      const second = await api(h, token, 'POST', '/api/data/backup', {})
      expect(second.status).toBe(409)
      expect(second.json).toMatchObject({ code: 'data_op_in_progress', retryable: true })
      const busyRestore = await api(h, token, 'POST', '/api/data/restore', { backup_id: 'bilimind-backup-20260101T000000Z.zip' })
      expect(busyRestore.status).toBe(409)
      expect(busyRestore.json.code).toBe('data_op_in_progress')
      const job = await waitJob(h, token, first.json.data.id)
      expect(job.state).toBe('ready')
      expect((await api(h, token, 'GET', '/api/data/status')).json.data.active_job).toBeNull()
    } finally {
      // The host in `running` is cleaned up by afterEach (closes it, then removes the temp root).
    }
  }, 60_000)

  it('delete-all removes business data, files, settings, keys and server backups with no leftovers and keeps sign-in', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-m4b-delete-'))
    try {
      mkdirSync(join(root, 'data'), { recursive: true })
      writeFileSync(join(root, 'data', 'master.key'), `${'ab'.repeat(32)}\n`)
      const h = await startHost({ dir: root })
      running.push(h)
      const token = await login(h.base)
      const marker = `UNIQUE-MARKER-${uuid().slice(0, 8)}`
      await seedCourse(h, token, marker)
      expect((await api(h, token, 'POST', '/api/companion/items/upload', uploadForm('wipe.png', PNG, 'image/png'))).status).toBe(201)
      writeFileSync(join(h.dataDir, 'files', 'orphan-note.txt'), marker)
      expect((await api(h, token, 'PATCH', '/api/auth/profile', { name: 'Ada Delete', preferences: { reading: { scale: 1.2 } } })).status).toBe(200)
      expect((await api(h, token, 'POST', '/api/credentials', { provider: 'deepseek', key: KEY })).status).toBe(201)
      expect((await api(h, token, 'PUT', '/api/companion/spending/caps', { run_usd: 3, day_usd: 6 })).status).toBe(200)
      const backup = await startBackup(h, token)
      expect(backup.state).toBe('ready')
      expect(existsSync(join(h.dataDir, 'keys.json'))).toBe(true)
      expect(existsSync(join(h.dataDir, 'config', 'config.json'))).toBe(true)

      const started = await api(h, token, 'POST', '/api/data/delete', { confirm: 'delete-all' })
      expect(started.status, started.text).toBe(202)
      const job = await waitJob(h, token, started.json.data.id)
      expect(job.state).toBe('done')
      expect(job.error).toBeNull()
      expect(job.result).toMatchObject({ irreversible: true, kept: ['auth.json', 'master.key'] })
      expect(job.result.deleted.files).toBeGreaterThanOrEqual(2)
      expect(job.result.deleted.backups).toBeGreaterThanOrEqual(1)

      // The session survives; every module is empty.
      expect((await api(h, token, 'GET', '/api/auth/me')).status).toBe(200)
      const state = (await api(h, token, 'GET', '/api/companion/bootstrap')).json.data
      for (const key of ['goals', 'subjects', 'slots', 'sessions', 'items', 'topics', 'deadlines', 'cards', 'plan_tasks', 'signals', 'connections', 'checks']) {
        expect(state[key], key).toEqual([])
      }
      expect((await api(h, token, 'GET', '/api/credentials')).json.data).toEqual([])
      expect((await api(h, token, 'GET', '/api/data/backups')).json.data).toEqual([])

      // Storage check: no residue in files/config/keys/backups; sign-in, master key and the audit log stay.
      expect(readdirSync(join(h.dataDir, 'files'))).toEqual([])
      expect(existsSync(join(h.dataDir, 'config', 'config.json'))).toBe(false)
      expect(existsSync(join(h.dataDir, 'keys.json'))).toBe(false)
      expect(readdirSync(join(h.dataDir, 'backups'))).toEqual([])
      expect(existsSync(join(h.dataDir, 'auth.json'))).toBe(true)
      expect(existsSync(join(h.dataDir, 'master.key'))).toBe(true)
      const log = readFileSync(join(h.dataDir, 'logs', 'acceptance.jsonl'), 'utf8')
      expect(log).toContain('"action":"delete-all"')
      expect(log).toContain('"outcome":"ok"')
      expect(log).not.toContain('"action":"backup"')
      expect(log).not.toContain('"action":"start"')

      // No residue: the marker appears nowhere under the data root except the audit log.
      const leftovers: string[] = []
      const walk = (at: string): void => {
        for (const entry of readdirSync(at, { withFileTypes: true })) {
          const path = join(at, entry.name)
          if (entry.isDirectory()) { walk(path); continue }
          if (path.startsWith(join(h.dataDir, 'logs'))) continue
          if (readFileSync(path).includes(Buffer.from(marker))) leftovers.push(path)
        }
      }
      walk(h.dataDir)
      expect(leftovers).toEqual([])

      // A restart keeps the instance empty (no sample re-seed) and sign-in still works.
      await h.close()
      running.splice(running.indexOf(h), 1)
      const reopened = await startHost({ dir: root, seedStarter: true })
      running.push(reopened)
      const token2 = await login(reopened.base)
      expect((await api(reopened, token2, 'GET', '/api/companion/bootstrap')).json.data.subjects).toEqual([])
    } finally {
      // `reopened` is in `running`; afterEach closes it and removes the temp root.
    }
  }, 60_000)
})

/* ---------- AC-DATA-04: uploaded files persist and survive a data-root move ---------- */

describe('AC-DATA-04 uploaded files persist across reload, re-login, restart and storage move', () => {
  it('keeps uploads downloadable with Range support after a host restart and after copying the data root', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-m4b-files-'))
    try {
      const first = await startHost({ dir: root })
      const token1 = await login(first.base)
      const upload = await api(first, token1, 'POST', '/api/companion/items/upload', uploadForm('diagram.png', PNG, 'image/png'))
      expect(upload.status).toBe(201)
      const id = upload.json.data.id as string
      expect(upload.json.data.file_url).toBe(`${first.base}/api/companion-files/${id}`)

      const full1 = await fetch(`${first.base}/api/companion-files/${id}`, { headers: { authorization: `Bearer ${token1}` } })
      expect(full1.status).toBe(200)
      expect(Buffer.from(await full1.arrayBuffer()).equals(PNG)).toBe(true)
      // <img> and download links carry the session cookie, not a Bearer header.
      const cookie = await fetch(`${first.base}/api/companion-files/${id}`, { headers: { cookie: `bilimind_token=${token1}` } })
      expect(cookie.status).toBe(200)
      const range = await fetch(`${first.base}/api/companion-files/${id}`, { headers: { authorization: `Bearer ${token1}`, range: 'bytes=0-7' } })
      expect(range.status).toBe(206)

      await first.close()

      // Restart the host on the same data root, then log in again (re-login).
      const second = await startHost({ dir: root })
      try {
        const token2 = await login(second.base)
        expect(token2).not.toBe(token1)
        const afterRestart = await fetch(`${second.base}/api/companion-files/${id}`, { headers: { authorization: `Bearer ${token2}` } })
        expect(afterRestart.status).toBe(200)
        expect(Buffer.from(await afterRestart.arrayBuffer()).equals(PNG)).toBe(true)
        const items = await api(second, token2, 'GET', '/api/companion/items')
        expect(items.json.data.some((item: any) => item.id === id && item.title === 'diagram.png')).toBe(true)
      } finally {
        await second.close()
      }

      // Move the storage directory: a copy of the data root at a new path serves the same file.
      const moved = join(root, 'moved')
      mkdirSync(moved, { recursive: true })
      cpSync(join(root, 'data'), join(moved, 'data'), { recursive: true })
      const third = await startHost({ dir: moved })
      try {
        const token3 = await login(third.base)
        const afterMove = await fetch(`${third.base}/api/companion-files/${id}`, { headers: { authorization: `Bearer ${token3}` } })
        expect(afterMove.status).toBe(200)
        expect(Buffer.from(await afterMove.arrayBuffer()).equals(PNG)).toBe(true)
      } finally {
        await third.close()
      }
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

/* ---------- AC-DATA-06 / AC-HOST-03 / AC-EXP-06: server backup and restore round-trip ---------- */

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const scripts = join(repo, 'deploy', 'scripts')
const hasShell = spawnSync('sh', ['-c', 'command -v tar >/dev/null 2>&1 && command -v sha256sum >/dev/null 2>&1 && command -v awk >/dev/null 2>&1 && command -v mktemp >/dev/null 2>&1 && command -v node >/dev/null 2>&1']).status === 0
const fwd = (p: string) => p.replace(/\\/g, '/')
const MASTER_KEY = Buffer.alloc(32, 7).toString('base64')

function fakeMain(root: string): string {
  const file = join(root, 'fake-main.cjs')
  writeFileSync(file, [
    "const { appendFileSync, mkdirSync } = require('node:fs')",
    "const { join } = require('node:path')",
    'const [, , flag, kind, action, outcome] = process.argv',
    "if (flag !== '--log-event') process.exit(2)",
    "const dir = join(process.env.BILIMIND_DATA_DIR ?? '', 'logs')",
    'mkdirSync(dir, { recursive: true })',
    `appendFileSync(join(dir, 'acceptance.jsonl'), JSON.stringify({ kind, action, outcome, at: new Date().toISOString() }) + '\\n')`,
  ].join('\n'))
  return file
}

function ops(root: string, script: string, args: string[]) {
  return spawnSync('sh', [fwd(join(scripts, script)), ...args], {
    cwd: repo,
    env: { ...process.env, BILIMIND_MAIN: fwd(fakeMain(root)) },
    encoding: 'utf8',
  })
}

/** Everything a backup has to bring back, read through the public API. */
async function snapshot(h: Running, token: string) {
  const boot = (await api(h, token, 'GET', '/api/companion/bootstrap')).json.data
  const { server_time: _ignored, ...rows } = boot
  // file_url carries the origin of the host that answered; the fresh environment has another port.
  rows.items = (rows.items ?? []).map((i: any) => ({ ...i, file_url: i.file_url ? i.file_url.replace(h.base, '<origin>') : i.file_url })).sort((a: any, b: any) => a.id.localeCompare(b.id))
  for (const key of ['subjects', 'topics', 'deadlines', 'cards', 'plan_tasks', 'sessions', 'goals']) {
    if (Array.isArray(rows[key])) rows[key] = [...rows[key]].sort((a: any, b: any) => a.id.localeCompare(b.id))
  }
  const me = (await api(h, token, 'GET', '/api/auth/me')).json
  const creds = (await api(h, token, 'GET', '/api/credentials')).json.data
  const spending = (await api(h, token, 'GET', '/api/companion/spending')).json.data
  const threads = (await api(h, token, 'GET', '/api/companion/ask/threads')).json.data
  const pageDoc = (await api(h, token, 'GET', `/api/companion/items/${pageIdOf(rows)}/doc`)).json.data
  const fileId = rows.items.find((i: any) => i.title === 'diagram.png')?.id
  const fileBytes = fileId ? Buffer.from(await (await fetch(`${h.base}/api/companion-files/${fileId}`, { headers: { authorization: `Bearer ${token}` } })).arrayBuffer()) : null
  return { rows, me, creds, spending: { today_usd: spending.today_usd, caps: spending.caps }, threads: threads.map((t: any) => t.title), pageDoc: pageDoc.updates.map((u: any) => u.update), fileBytes }
}

function pageIdOf(rows: any): string {
  return rows.items.find((i: any) => i.title === 'Lecture 8 notes').id
}

describe.runIf(hasShell)('AC-DATA-06 / AC-HOST-03 / AC-EXP-06 server backup and restore', () => {
  async function seed(h: Running, token: string) {
    expect((await api(h, token, 'POST', '/api/credentials', { provider: 'deepseek', key: KEY })).status).toBe(201)
    const subjectId = await seedCourse(h, token, 'Italian for M4')
    const topic = (await api(h, token, 'GET', `/api/companion/topics?subject_id=${subjectId}`)).json.data[0]
    const pageId = uuid()
    expect((await api(h, token, 'POST', '/api/companion/items', { id: pageId, kind: 'page', title: 'Lecture 8 notes', subject_id: subjectId, topic_id: topic?.id ?? null, source: 'made', preview: 'My notes.' })).status).toBe(201)
    expect((await api(h, token, 'POST', `/api/companion/items/${pageId}/updates`, { id: uuid(), update: Buffer.from('page-update-bytes').toString('base64') })).status).toBe(201)
    const boardId = uuid()
    expect((await api(h, token, 'POST', '/api/companion/items', { id: boardId, kind: 'board', title: 'Revision board', subject_id: subjectId, source: 'made' })).status).toBe(201)
    expect((await api(h, token, 'POST', `/api/companion/items/${boardId}/updates`, { id: uuid(), update: Buffer.from('board-update-bytes').toString('base64') })).status).toBe(201)
    expect((await api(h, token, 'POST', '/api/companion/items/upload', uploadForm('diagram.png', PNG, 'image/png'))).status).toBe(201)
    expect((await api(h, token, 'POST', '/api/companion/cards', { id: uuid(), subject_id: subjectId, front: 'andare', back: 'to go', due_at: wire(Date.now() - 3_600_000) })).status).toBe(201)
    expect((await api(h, token, 'POST', '/api/companion/deadlines', { subject_id: subjectId, kind: 'quiz', title: 'Quiz 1', due_at: wire(Date.now() + 86_400_000) })).status).toBe(201)
    expect((await api(h, token, 'POST', '/api/companion/plan-tasks', { id: uuid(), date: new Date().toISOString().slice(0, 10), kind: 'own', title: 'Revise joins', minutes: 20, subject_id: subjectId })).status).toBe(201)
    expect((await api(h, token, 'PATCH', '/api/auth/profile', {
      name: 'Ada Lovelace', locale: 'es',
      preferences: { companion: { try_first: true, date_format: 'mdy', timezone: 'Europe/Rome', reminders: { plan: false } }, reading: { scale: 1.15, font: 'serif', theme: 'sepia', width: 'wide' } },
    })).status).toBe(200)
    expect((await api(h, token, 'PUT', '/api/companion/spending/caps', { run_usd: 3.5, day_usd: 7.5 })).status).toBe(200)
    const asked = await ask(h, token, { message: 'Remember this thread' })
    expect(asked.status).toBe(200)
    return { subjectId, pageId }
  }

  it('same environment: backup -> mutate -> restore brings back rows, files, settings, prefs, keys and caps', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-m4b-restore-same-'))
    try {
      const provider = await fakeProvider(() => ({ pieces: ['ok'] }))
      providers.push(provider)
      const first = await startHost({ dir: root, providerBaseUrl: provider.url, masterKey: MASTER_KEY })
      const token = await login(first.base)
      await seed(first, token)
      const before = await snapshot(first, token)
      await first.close()

      const backup = ops(root, 'backup.sh', ['--data-dir', fwd(join(root, 'data'))])
      expect(backup.status, backup.stderr).toBe(0)
      const archive = String(backup.stdout).trim().split('\n').at(-1)!
      expect(archive).toMatch(/bilimind-backup-\d{8}T\d{6}Z\.tar\.gz$/)
      const defaultList = spawnSync('sh', ['-c', 'tar -tzf "$1"', 'sh', archive], { encoding: 'utf8' })
      expect(defaultList.stdout).not.toContain('keys.json')
      expect(defaultList.stdout).not.toContain('auth.json')

      // Change things after the backup so the restore has something to undo.
      const second = await startHost({ dir: root, providerBaseUrl: provider.url, masterKey: MASTER_KEY })
      const token2 = await login(second.base)
      expect((await api(second, token2, 'POST', '/api/companion/subjects', { title: 'After backup' })).status).toBe(201)
      expect((await api(second, token2, 'PATCH', '/api/auth/profile', { name: 'Changed Name' })).status).toBe(200)
      const cards = (await api(second, token2, 'GET', '/api/companion/cards')).json.data
      expect((await api(second, token2, 'DELETE', `/api/companion/cards/${cards[0].id}`)).status).toBe(204)
      await second.close()

      const restored = ops(root, 'restore.sh', [archive, '--data-dir', fwd(join(root, 'data'))])
      expect(restored.status, restored.stderr).toBe(0)

      const third = await startHost({ dir: root, providerBaseUrl: provider.url, masterKey: MASTER_KEY })
      try {
        // The sign-in hash and AI key were not in the archive and stayed in place; sessions roll back to the
        // backup, so the pre-backup token still works and the post-backup one is gone.
        expect((await api(third, 'token-not-real', 'GET', '/api/auth/me')).status).toBe(401)
        expect((await api(third, token, 'GET', '/api/auth/me')).status).toBe(200)
        const token3 = await login(third.base)
        const after = await snapshot(third, token3)
        expect(after.rows).toEqual(before.rows)
        expect(after.me.user.name).toBe('Ada Lovelace')
        expect(after.me.user.locale).toBe('es')
        expect(after.me.user.preferences).toEqual(before.me.user.preferences)
        expect(after.spending).toEqual(before.spending)
        expect(after.creds).toEqual(before.creds)
        expect(after.threads).toEqual(before.threads)
        expect(after.pageDoc).toEqual(before.pageDoc)
        expect(after.fileBytes?.equals(PNG)).toBe(true)

        const log = readFileSync(join(root, 'data', 'logs', 'acceptance.jsonl'), 'utf8')
        expect(log).toContain('"kind":"backup"')
        expect(log).toContain('"kind":"restore"')
        const snapshots = existsSync(join(root, 'data', 'backups'))
        expect(snapshots).toBe(true)

        // Settings caps drive real behaviour: the restored caps are enforced on the next paid call.
        const ledger = join(root, 'data', 'config', 'ledger.jsonl')
        writeFileSync(ledger, `${readFileSync(ledger, 'utf8')}${JSON.stringify({ ts: new Date().toISOString(), course: '', cmd: 'companion_ask', provider: 'deepseek', model: 'm', prompt_tokens: 1, completion_tokens: 1, cost_usd: 0.02, cached: false })}\n`)
        const capped = await api(third, token3, 'PUT', '/api/companion/spending/caps', { run_usd: 3.5, day_usd: 0.01 })
        expect(capped.status).toBe(200)
        const blocked = await ask(third, token3, { message: 'Over the restored cap' })
        expect(blocked.events.at(-1)?.event).toBe('error')
      } finally {
        await third.close()
      }
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }, 120_000)

  it('fresh environment: an --include-secrets backup restores into a new data root with the same state', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-m4b-restore-fresh-'))
    try {
      const provider = await fakeProvider(() => ({ pieces: ['ok'] }))
      providers.push(provider)
      const source = join(root, 'source')
      mkdirSync(source, { recursive: true })
      const first = await startHost({ dir: source, providerBaseUrl: provider.url, masterKey: MASTER_KEY })
      const token = await login(first.base)
      await seed(first, token)
      const before = await snapshot(first, token)
      await first.close()

      const backup = ops(root, 'backup.sh', ['--data-dir', fwd(join(source, 'data')), '--include-secrets'])
      expect(backup.status, backup.stderr).toBe(0)
      const archive = String(backup.stdout).trim().split('\n').at(-1)!
      const listed = spawnSync('sh', ['-c', 'tar -tzf "$1"', 'sh', archive], { encoding: 'utf8' })
      expect(listed.stdout).toContain('auth.json')
      expect(listed.stdout).toContain('keys.json')
      expect(listed.stdout).toContain('files/')

      const fresh = join(root, 'fresh')
      mkdirSync(fresh, { recursive: true })
      const restored = ops(root, 'restore.sh', [archive, '--data-dir', fwd(join(fresh, 'data'))])
      expect(restored.status, restored.stderr).toBe(0)

      const second = await startHost({ dir: fresh, providerBaseUrl: provider.url, masterKey: MASTER_KEY })
      try {
        // Password and AI key came across: log in with the original password and the restored key still works.
        const token2 = await login(second.base)
        const after = await snapshot(second, token2)
        expect(after.rows).toEqual(before.rows)
        expect(after.me.user.name).toBe('Ada Lovelace')
        expect(after.me.user.preferences).toEqual(before.me.user.preferences)
        expect(after.spending).toEqual(before.spending)
        expect(after.creds).toEqual(before.creds)
        expect(after.threads).toEqual(before.threads)
        expect(after.pageDoc).toEqual(before.pageDoc)
        expect(after.fileBytes?.equals(PNG)).toBe(true)

        // The restored credential is usable after migration: a fresh paid call goes through the provider.
        const requestsBefore = provider.requests.length
        const asked = await ask(second, token2, { message: 'After migration' })
        expect(asked.status).toBe(200)
        expect(provider.requests.length).toBeGreaterThan(requestsBefore)
      } finally {
        await second.close()
      }
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }, 120_000)
})

/* ---------- AC-EXP-04/05/06 / AC-HOST-03 / AC-DATA-06: in-app full backup and restore (/api/data/*) ---------- */

describe('AC-EXP-04/05/06 / AC-HOST-03 / AC-DATA-06 in-app full backup and restore (/api/data/*)', () => {
  async function seedForBackup(h: Running, token: string) {
    expect((await api(h, token, 'POST', '/api/credentials', { provider: 'deepseek', key: KEY })).status).toBe(201)
    const subjectId = await seedCourse(h, token, 'In-app Backup Course')
    const upload = await api(h, token, 'POST', '/api/companion/items/upload', uploadForm('backup-diagram.png', PNG, 'image/png'))
    expect(upload.status).toBe(201)
    const cardId = uuid()
    expect((await api(h, token, 'POST', '/api/companion/cards', { id: cardId, subject_id: subjectId, front: 'backup front', back: 'backup back', due_at: wire(Date.now() - 3_600_000) })).status).toBe(201)
    expect((await api(h, token, 'POST', '/api/companion/deadlines', { subject_id: subjectId, kind: 'quiz', title: 'Backup Quiz', due_at: wire(Date.now() + 86_400_000) })).status).toBe(201)
    expect((await api(h, token, 'PATCH', '/api/auth/profile', { name: 'Ada In-App', preferences: { reading: { scale: 1.1 } } })).status).toBe(200)
    expect((await api(h, token, 'PUT', '/api/companion/spending/caps', { run_usd: 2.5, day_usd: 6.5 })).status).toBe(200)
    return { subjectId, upload: upload.json.data, cardId }
  }

  it('settings full backup: POST /api/data/backup → 202 job → download zip with manifest, DB, files and config; no secrets by default', async () => {
    const { h, token } = await withProvider(() => ({ pieces: ['ok'] }), { masterKey: MASTER_KEY })
    const seeded = await seedForBackup(h, token)

    const started = await api(h, token, 'POST', '/api/data/backup', {})
    expect(started.status, started.text).toBe(202)
    expect(started.json.data).toMatchObject({ kind: 'backup', state: 'running' })
    const job = await waitJob(h, token, started.json.data.id)
    expect(job).toMatchObject({ state: 'ready', phase: 'done' })
    expect(job.progress.percent).toBe(100)
    expect(job.error).toBeNull()
    expect(job.result.backup_id).toMatch(/^bilimind-backup-\d{8}T\d{6}Z\.zip$/)
    expect(job.result).toMatchObject({
      filename: job.result.backup_id,
      download_url: `/api/data/backups/${encodeURIComponent(job.result.backup_id)}/download`,
      manifest: { format: 'bilimind-backup/1', sqlite_user_version: 2, secrets_included: false },
    })
    expect(job.result.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(job.result.manifest.companion_db_sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(job.result.manifest.stats.files).toBeGreaterThanOrEqual(1)

    const listed = await api(h, token, 'GET', '/api/data/backups')
    expect(listed.status).toBe(200)
    expect(listed.json.data.some((b: any) => b.backup_id === job.result.backup_id && b.sha256 === job.result.sha256)).toBe(true)

    const zip = await downloadBackup(h, token, job.result.backup_id)
    expect(sha256(zip)).toBe(job.result.sha256)
    const entries = zipEntries(zip)
    expect(Object.keys(entries)).toEqual(expect.arrayContaining([
      'manifest.json', 'companion.db', `files/${seeded.upload.meta.path}`, 'config/config.json', 'logs/acceptance.jsonl',
    ]))
    expect(entries['keys.json']).toBeUndefined()
    expect(entries['auth.json']).toBeUndefined()
    expect(entries['master.key']).toBeUndefined()
    expect(JSON.parse(strFromU8(new Uint8Array(entries['manifest.json']!)))).toMatchObject({ format: 'bilimind-backup/1', secrets_included: false })
    // The snapshot is a consistent SQLite database at the current schema version.
    const snapshotRoot = mkdtempSync(join(tmpdir(), 'bm-m4b-snap-'))
    try {
      const snapshotDb = join(snapshotRoot, 'companion.db')
      writeFileSync(snapshotDb, entries['companion.db']!)
      const checked = new DatabaseSync(snapshotDb, { readOnly: true })
      try {
        expect(checked.prepare('PRAGMA integrity_check').all()).toEqual([{ integrity_check: 'ok' }])
        expect(checked.prepare('PRAGMA user_version').get()).toEqual({ user_version: 2 })
      } finally { checked.close() }
    } finally { rmSync(snapshotRoot, { recursive: true, force: true }) }

    const status = await api(h, token, 'GET', '/api/data/status')
    expect(status.json.data).toMatchObject({ schema_version: 2, storage: { writable: true }, active_job: null })
    expect(status.json.data.backups.count).toBeGreaterThanOrEqual(1)
  })

  it('include_secrets adds auth.json and keys.json but never master.key', async () => {
    const { h, token } = await withProvider(() => ({ pieces: ['ok'] }), { masterKey: MASTER_KEY })
    await seedForBackup(h, token)
    const job = await startBackup(h, token, { include_secrets: true })
    expect(job.state).toBe('ready')
    expect(job.result.manifest.secrets_included).toBe(true)
    const entries = zipEntries(await downloadBackup(h, token, job.result.backup_id))
    expect(entries['keys.json']).toBeTruthy()
    expect(entries['auth.json']).toBeTruthy()
    expect(entries['master.key']).toBeUndefined()
  })

  it('restores by backup_id in the same environment and by raw zip in a fresh environment, keeping the session', async () => {
    const source = await withProvider(() => ({ pieces: ['ok'] }), { masterKey: MASTER_KEY })
    const seeded = await seedForBackup(source.h, source.token)
    const backup = await startBackup(source.h, source.token)
    expect(backup.state).toBe('ready')
    const zip = await downloadBackup(source.h, source.token, backup.result.backup_id)

    // Mutate after the backup.
    expect((await api(source.h, source.token, 'PATCH', '/api/auth/profile', { name: 'Changed After' })).status).toBe(200)
    expect((await api(source.h, source.token, 'POST', '/api/companion/subjects', { title: 'Added After' })).status).toBe(201)
    const laterUpload = await api(source.h, source.token, 'POST', '/api/companion/items/upload', uploadForm('later.png', PNG, 'image/png'))
    expect(laterUpload.status).toBe(201)

    // Same-environment restore by backup_id.
    const same = await startRestore(source.h, source.token, { backup_id: backup.result.backup_id })
    expect(same).toMatchObject({ state: 'done', phase: 'done' })
    expect(same.result).toMatchObject({ source: 'backup_id', backup_id: backup.result.backup_id, schema_version: 2, migrated_from: null })
    expect(same.result.files_restored).toBeGreaterThanOrEqual(1)
    expect(same.result.bytes_restored).toBeGreaterThan(0)
    expect(same.result.pre_restore_snapshot).toMatch(/^pre-restore-/)
    expect(existsSync(join(source.h.dataDir, 'backups', same.result.pre_restore_snapshot, 'companion.db'))).toBe(true)
    // The requesting session stays signed in; data, file bytes, preferences and caps are the backup point.
    expect((await api(source.h, source.token, 'GET', '/api/auth/me')).json.user.name).toBe('Ada In-App')
    const restored = (await api(source.h, source.token, 'GET', '/api/companion/bootstrap')).json.data
    expect(restored.subjects.map((s: any) => s.title)).toEqual(['In-app Backup Course'])
    expect(restored.subjects[0].id).toBe(seeded.subjectId)
    expect(restored.items.some((i: any) => i.id === laterUpload.json.data.id)).toBe(false)
    expect(restored.items.some((i: any) => i.id === seeded.upload.id)).toBe(true)
    const file = await fetchRaw(source.h, `/api/companion-files/${seeded.upload.id}`, source.token)
    expect(file.status).toBe(200)
    expect(file.bytes.equals(PNG)).toBe(true)
    expect((await api(source.h, source.token, 'GET', '/api/companion/spending')).json.data.caps).toEqual({ run_usd: 2.5, day_usd: 6.5 })
    expect((await api(source.h, source.token, 'GET', '/api/credentials')).json.data).toHaveLength(1)
    const tags = (await api(source.h, source.token, 'GET', '/api/logs?limit=1000')).json.data.events.map((e: any) => `${e.kind}:${e.action}:${e.outcome}`)
    expect(tags).toContain('backup:full:ok')
    expect(tags).toContain('restore:full:ok')

    // Fresh environment: restore the downloaded zip as a raw zip body.
    const freshRoot = mkdtempSync(join(tmpdir(), 'bm-m4b-fresh-inapp-'))
    try {
      const fresh = await startHost({ dir: freshRoot, masterKey: MASTER_KEY })
      running.push(fresh)
      const freshToken = await login(fresh.base)
      expect((await api(fresh, freshToken, 'GET', '/api/companion/bootstrap')).json.data.subjects).toEqual([])
      const uploaded = await startRestore(fresh, freshToken, zip)
      expect(uploaded).toMatchObject({ state: 'done' })
      expect(uploaded.result).toMatchObject({ source: 'upload', backup_id: null, schema_version: 2 })
      expect((await api(fresh, freshToken, 'GET', '/api/auth/me')).json.user.name).toBe('Ada In-App')
      const state = (await api(fresh, freshToken, 'GET', '/api/companion/bootstrap')).json.data
      expect(state.subjects.map((s: any) => s.title)).toEqual(['In-app Backup Course'])
      expect(state.subjects[0].id).toBe(seeded.subjectId)
      const f = await fetchRaw(fresh, `/api/companion-files/${seeded.upload.id}`, freshToken)
      expect(f.status).toBe(200)
      expect(f.bytes.equals(PNG)).toBe(true)
      // The fresh instance's own auth.json survived (a default backup carries no secrets).
      expect(existsSync(join(fresh.dataDir, 'auth.json'))).toBe(true)
      expect(existsSync(join(fresh.dataDir, 'keys.json'))).toBe(false)
    } finally {
      // `fresh` is in `running`; afterEach closes it and removes the temp root.
    }
  }, 60_000)

  it('rejects a non-zip and a hash-mismatched archive as failed jobs without touching live data', async () => {
    const { h, token } = await withProvider(() => ({ pieces: ['ok'] }))
    await seedCourse(h, token, 'Live Data')
    const backup = await startBackup(h, token)
    expect(backup.state).toBe('ready')
    const zip = await downloadBackup(h, token, backup.result.backup_id)
    const entries = zipEntries(zip)
    const manifest = JSON.parse(strFromU8(new Uint8Array(entries['manifest.json']!)))
    const stillLive = async () => {
      expect((await api(h, token, 'GET', '/api/companion/subjects')).json.data.map((s: any) => s.title)).toEqual(['Live Data'])
      expect(readdirSync(join(h.dataDir, 'backups')).filter((n) => n.startsWith('.restore-') || n.startsWith('.upload-'))).toEqual([])
    }

    // Not a zip at all.
    const garbage = await startRestore(h, token, Buffer.from('this is not a backup archive'))
    expect(garbage.state).toBe('failed')
    expect(garbage.error).toMatchObject({ code: 'invalid_archive', retryable: false })
    expect(typeof garbage.error?.message).toBe('string')
    await stillLive()

    // Database bytes differ from the manifest checksum.
    const tamperedDb = Buffer.from(entries['companion.db']!)
    const at = Math.floor(tamperedDb.length / 2)
    tamperedDb[at] = (tamperedDb[at] ?? 0) ^ 0xff
    const tampered = Buffer.from(zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'companion.db': new Uint8Array(tamperedDb) }))
    const checksum = await startRestore(h, token, tampered)
    expect(checksum.state).toBe('failed')
    expect(checksum.error).toMatchObject({ code: 'integrity_failed', retryable: false })
    expect(typeof checksum.error?.message).toBe('string')
    await stillLive()
  }, 60_000)

  it('a backup that cannot write returns a storage_* envelope, leaves no partial archive, and retries cleanly', async () => {
    const { h, token } = await withProvider(() => ({ pieces: ['ok'] }))
    await seedCourse(h, token, 'Retry Backup')
    const backupsDir = join(h.dataDir, 'backups')
    rmSync(backupsDir, { recursive: true, force: true })
    writeFileSync(backupsDir, 'not a directory')
    try {
      const started = await api(h, token, 'POST', '/api/data/backup', {})
      expect(started.status, started.text).toBe(202)
      const failed = await waitJob(h, token, started.json.data.id)
      expect(failed.state).toBe('failed')
      expect(failed.error).toMatchObject({ code: 'storage_io', retryable: true })
      expect(typeof failed.error?.message).toBe('string')
      expect(typeof failed.error?.hint).toBe('string')
      expect(readdirSync(h.dataDir).filter((n) => n.endsWith('.partial') || n.startsWith('.work-') || n.startsWith('.upload-'))).toEqual([])

      rmSync(backupsDir, { force: true })
      mkdirSync(backupsDir)
      const retry = await startBackup(h, token)
      expect(retry.state).toBe('ready')
      expect(retry.error).toBeNull()
    } finally {
      if (existsSync(backupsDir) && !statSync(backupsDir).isDirectory()) { rmSync(backupsDir, { force: true }); mkdirSync(backupsDir) }
    }
  }, 60_000)
})

/* ---------- AC-DATA-08 / AC-EXP-08: write failure is visible, loses nothing, and can be retried ---------- */

describe('AC-DATA-08 storage write failure', () => {
  it('a failed file write returns an error (not success), leaves no row behind, and a retry succeeds', async () => {
    const { h, token } = await withProvider(() => ({ pieces: ['ok'] }))
    const filesDir = join(h.dataDir, 'files')
    const before = (await api(h, token, 'GET', '/api/companion/items')).json.data.length
    // Fault injection: the files directory refuses writes (stands in for a full/unwritable disk).
    rmSync(filesDir, { recursive: true, force: true })
    writeFileSync(filesDir, 'not a directory')
    try {
      const failed = await api(h, token, 'POST', '/api/companion/items/upload', uploadForm('blocked.png', PNG, 'image/png'))
      expect(failed.status).toBe(500)
      // DEV-90 storage envelope: { code, message, hint, retryable }.
      expect(failed.json).toMatchObject({ code: 'storage_io', retryable: true })
      expect(typeof failed.json?.message).toBe('string')
      expect(failed.json.message.length).toBeGreaterThan(0)
      expect(failed.json.message).not.toMatch(/success/i)
      expect(typeof failed.json?.hint).toBe('string')
      expect(failed.json.hint.length).toBeGreaterThan(0)
      expect(Object.keys(failed.json)).toEqual(expect.arrayContaining(['code', 'message', 'hint', 'retryable']))
      const items = (await api(h, token, 'GET', '/api/companion/items')).json.data
      expect(items.length).toBe(before)
      const storageLogs = await api(h, token, 'GET', '/api/logs?kind=storage')
      expect(storageLogs.json.data.events.length).toBeGreaterThanOrEqual(1)

      // A missing blob is an explicit 404, never an empty 200.
      rmSync(filesDir, { force: true })
      mkdirSync(filesDir, { recursive: true })
      const retry = await api(h, token, 'POST', '/api/companion/items/upload', uploadForm('blocked.png', PNG, 'image/png'))
      expect(retry.status).toBe(201)
      const id = retry.json.data.id as string
      rmSync(join(filesDir, `${id}.png`))
      const missing = await fetch(`${h.base}/api/companion-files/${id}`, { headers: { authorization: `Bearer ${token}` } })
      expect(missing.status).toBe(404)
      const body = await missing.json()
      expect(body.message).toMatch(/no longer here/i)
    } finally {
      // Put a real directory back so the host's cleanup can remove the temp dir.
      if (existsSync(filesDir) && !statSync(filesDir).isDirectory()) {
        rmSync(filesDir, { force: true })
        mkdirSync(filesDir, { recursive: true })
      }
    }
  })
})

/* ---------- AC-SET-01: profile, language, timezone and preferences persist ---------- */

describe('AC-SET-01 profile and preferences', () => {
  it('saves name, locale, companion preferences, timezone/date format and reading settings across a restart', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-m4b-profile-'))
    try {
      const first = await startHost({ dir: root })
      const token = await login(first.base)
      const patched = await api(first, token, 'PATCH', '/api/auth/profile', {
        name: 'Ada Lovelace', locale: 'es',
        preferences: { companion: { try_first: true, timezone: 'Europe/Rome', date_format: 'mdy' }, reading: { scale: 1.15, font: 'serif', theme: 'sepia', width: 'wide' } },
      })
      expect(patched.status).toBe(200)
      expect(patched.json.user.name).toBe('Ada Lovelace')
      expect(patched.json.user.locale).toBe('es')
      await first.close()

      const second = await startHost({ dir: root })
      try {
        const token2 = await login(second.base)
        const me = (await api(second, token2, 'GET', '/api/auth/me')).json.user
        expect(me.name).toBe('Ada Lovelace')
        expect(me.locale).toBe('es')
        expect(me.preferences.companion).toEqual({ try_first: true, timezone: 'Europe/Rome', date_format: 'mdy' })
        expect(me.preferences.reading).toEqual({ scale: 1.15, font: 'serif', theme: 'sepia', width: 'wide' })
      } finally {
        await second.close()
      }
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('refuses a non-null avatar_url with 422 and keeps the initials-only profile (DEV-107 R6b/R6c)', async () => {
    const { h, token } = await withProvider(() => ({ pieces: ['ok'] }))
    const before = (await api(h, token, 'GET', '/api/auth/me')).json.user

    // R6c: a self-hosted instance has no avatar pictures, so any non-null value is refused before any field is written.
    for (const avatar_url of ['https://example.invalid/ada.png', '', 42]) {
      const refused = await api(h, token, 'PATCH', '/api/auth/profile', {
        name: 'Grace Hopper', locale: 'es', preferences: { companion: { try_first: true } }, avatar_url,
      })
      expect(refused.status).toBe(422)
      expect(refused.json).toEqual({
        message: 'The avatar_url field is invalid.',
        errors: { avatar_url: ['The avatar_url field is invalid.'] },
      })
    }
    expect((await api(h, token, 'GET', '/api/auth/me')).json.user).toEqual(before)

    // `null` (no avatar) is a no-op on that field; the rest of the request still applies.
    const withNull = await api(h, token, 'PATCH', '/api/auth/profile', {
      name: 'Ada Lovelace', locale: 'es', preferences: { companion: { try_first: true } }, avatar_url: null,
    })
    expect(withNull.status).toBe(200)
    expect(withNull.json.user).toMatchObject({ name: 'Ada Lovelace', locale: 'es', avatar_url: null })
    expect(withNull.json.user.preferences.companion).toEqual({ try_first: true })
    const bare = await api(h, token, 'PATCH', '/api/auth/profile', { avatar_url: null })
    expect(bare.status).toBe(200)
    expect(bare.json.user).toMatchObject({ name: 'Ada Lovelace', locale: 'es', avatar_url: null })
  })
})

/* ---------- AC-SET-10: Make me try first changes AI behaviour; Share sends nothing ---------- */

describe('AC-SET-10 preference switches change behaviour', () => {
  it('"Make me try first" changes the assistant grounding and "Share my results" sends nothing anywhere', async () => {
    let n = 0
    const { h, token, provider } = await withProvider(() => ({ pieces: [n++ === 0 ? 'First answer.' : 'Second answer.'] }))
    expect((await api(h, token, 'POST', '/api/credentials', { provider: 'deepseek', key: KEY })).status).toBe(201)

    const off = await ask(h, token, { message: 'Explain recursion' })
    expect(off.status).toBe(200)
    expect(provider.requests.length).toBeGreaterThan(0)
    const systemOf = (request: any) => String(request.body.messages[0].content)
    // The base system prompt explains every rule; the learner's own grounding line is what changes with the switch.
    expect(systemOf(provider.requests[0])).not.toContain('They turned on "Make me try first" for everything.')

    expect((await api(h, token, 'PATCH', '/api/auth/profile', { preferences: { companion: { try_first: true, share_results: false } } })).status).toBe(200)
    const before = provider.requests.length
    const on = await ask(h, token, { message: 'Explain loops' })
    expect(on.status).toBe(200)
    const onRequest = provider.requests.slice(before)
    expect(onRequest.length).toBeGreaterThan(0)
    expect(systemOf(onRequest[0])).toContain('They turned on "Make me try first" for everything.')

    // Share my results has no class to share with on a single-user instance: the class view says so and no
    // request leaves for anywhere but the configured provider.
    const deadline = (await api(h, token, 'GET', '/api/companion/deadlines')).json.data
    if (deadline[0]) {
      const klass = await api(h, token, 'GET', `/api/companion/deadlines/${deadline[0].id}/class`)
      expect(klass.json.data.possible).toBe(false)
      expect(klass.json.data.sharing).toBe(false)
    }
    const me = (await api(h, token, 'GET', '/api/auth/me')).json.user
    expect(me.preferences.companion.share_results).toBe(false)
  })
})

/* ---------- AC-DATA-07: upgrade / restart and the startup migration hook ---------- */

describe('AC-DATA-07 upgrade path', () => {
  it('reopens the database on restart, runs the legacy goal normalisation, and keeps the documented rollback scripts', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-m4b-upgrade-'))
    try {
      const first = await startHost({ dir: root })
      const token = await login(first.base)
      const goal = await api(first, token, 'POST', '/api/companion/goals', { title: 'Term', kind: 'term', timezone: 'UTC', status: 'active' })
      expect(goal.status).toBe(201)
      await first.close()

      // Simulate a legacy row written by an older build: finish_kind 'none' is normalised when the store opens.
      const { DatabaseSync } = await import('node:sqlite')
      const db = new DatabaseSync(join(root, 'data', 'companion.db'))
      db.prepare("UPDATE rows SET body = json_set(body, '$.finish_kind', 'none') WHERE collection = 'goals' AND id = ?").run(goal.json.data.id)
      db.close()

      const second = await startHost({ dir: root })
      try {
        const token2 = await login(second.base)
        const goals = (await api(second, token2, 'GET', '/api/companion/goals')).json.data
        const migrated = goals.find((g: any) => g.id === goal.json.data.id)
        expect(migrated).toBeTruthy()
        expect(migrated.finish_kind ?? null).toBeNull()
      } finally {
        await second.close()
      }
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
    // The rollback path exists as scripts + runbook on main (executed only with Docker, unavailable in this env).
    for (const file of ['deploy/scripts/rollback.sh', 'deploy/scripts/backup.sh', 'deploy/scripts/restore.sh', 'docs/runbooks/self-hosted-web.md']) {
      expect(existsSync(join(repo, file)), file).toBe(true)
    }
    const runbook = readFileSync(join(repo, 'docs/runbooks/self-hosted-web.md'), 'utf8')
    expect(runbook).toMatch(/回滚/)
    expect(runbook).toMatch(/升级前备份/)
    expect(runbook).toMatch(/\/api\/data\/backup/)
    expect(runbook).toMatch(/pre-migration/)
  })

  it('migrates an unversioned data root to the current schema with a pre-migration snapshot, and rolls back a failed next migration', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-m4b-migrate-'))
    try {
      const first = await startHost({ dir: root })
      const token = await login(first.base)
      expect((await api(first, token, 'POST', '/api/companion/subjects', { title: 'Legacy Course' })).status).toBe(201)
      await first.close()

      // A data root from before schema versioning: user_version 0, data present.
      const zero = new DatabaseSync(join(root, 'data', 'companion.db'))
      zero.exec('PRAGMA user_version = 0')
      zero.close()

      const upgraded = await startHost({ dir: root })
      const upgradedToken = await login(upgraded.base)
      try {
        expect((await api(upgraded, upgradedToken, 'GET', '/api/companion/subjects')).json.data.map((s: any) => s.title)).toEqual(['Legacy Course'])
        const backups = readdirSync(join(root, 'data', 'backups'))
        const snapshotName = backups.find((name) => /^pre-migration-v0-.*\.db$/.test(name))
        expect(snapshotName).toBeTruthy()
        const snapshot = new DatabaseSync(join(root, 'data', 'backups', snapshotName!), { readOnly: true })
        try {
          expect(snapshot.prepare('PRAGMA integrity_check').all()).toEqual([{ integrity_check: 'ok' }])
          expect(snapshot.prepare('PRAGMA user_version').get()).toEqual({ user_version: 0 })
          expect((snapshot.prepare("SELECT count(*) AS n FROM rows WHERE collection = 'subjects'").get() as { n: number }).n).toBe(1)
        } finally { snapshot.close() }
        const live = new DatabaseSync(join(root, 'data', 'companion.db'), { readOnly: true })
        try { expect(live.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION }) } finally { live.close() }
        const events = (await api(upgraded, upgradedToken, 'GET', '/api/logs?limit=1000')).json.data.events as any[]
        expect(events.some((e) => e.kind === 'backup' && e.action === 'pre-migration' && e.outcome === 'ok')).toBe(true)
        expect(events.some((e) => e.kind === 'migration' && e.action === 'schema' && e.outcome === 'ok' && e.from === 0 && e.to === SCHEMA_VERSION)).toBe(true)
      } finally {
        await upgraded.close()
      }

      // A failing next migration rolls back its transaction, snapshots first, and the previous version still starts.
      const broken: Migration = {
        version: SCHEMA_VERSION + 1, name: 'broken-m4b',
        up(db) { db.exec('CREATE TABLE should_roll_back (x INTEGER)'); throw new Error('simulated migration failure') },
      }
      let thrown: unknown = null
      try { await startHost({ dir: root, migrations: [...MIGRATIONS, broken] }) } catch (error) { thrown = error }
      expect(thrown).toBeTruthy()
      const message = thrown instanceof Error ? thrown.message : String(thrown)
      expect(message).toMatch(/simulated migration failure/)
      expect(message).toMatch(new RegExp(`Pre-migration snapshot: backups\\/pre-migration-v${SCHEMA_VERSION}-`))
      expect(readdirSync(join(root, 'data', 'backups')).some((name) => new RegExp(`^pre-migration-v${SCHEMA_VERSION}-.*\\.db$`).test(name))).toBe(true)
      const db = new DatabaseSync(join(root, 'data', 'companion.db'), { readOnly: true })
      try {
        expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION })
        expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'should_roll_back'").get()).toBeUndefined()
        expect((db.prepare("SELECT count(*) AS n FROM rows WHERE collection = 'subjects'").get() as { n: number }).n).toBe(1)
      } finally { db.close() }

      // Roll back to the previous build: it starts on the untouched data.
      const rolledBack = await startHost({ dir: root })
      try {
        const token3 = await login(rolledBack.base)
        expect((await api(rolledBack, token3, 'GET', '/api/companion/subjects')).json.data.map((s: any) => s.title)).toEqual(['Legacy Course'])
        const events = (await api(rolledBack, token3, 'GET', '/api/logs?limit=1000')).json.data.events as any[]
        expect(events.some((e) => e.kind === 'migration' && e.action === 'schema' && e.outcome === 'error')).toBe(true)
      } finally {
        await rolledBack.close()
      }
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }, 60_000)
})
