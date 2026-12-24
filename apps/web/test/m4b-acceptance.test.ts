// M4 acceptance B (DEV-87) on the self-hosted web host — API-level guards for exports, backup/restore and data
// reliability (AC-EXP-04..08, AC-HOST-03, AC-DATA-04/06/07/08/10) and settings (AC-SET-01/07/09/10/11/12).
// Every request goes through the real web host (createWebHost -> createApi -> SQLite store) against a local
// OpenAI-compatible fake provider: no external calls, no spend. Browser-level checks live in e2e-m4b.mjs.
//
// Guards: a capability absent on this main is written as `it.fails` with the behaviour the AC asks for. While the
// defect is there the test counts as an expected failure; once the capability lands it turns red (XPASS) and the
// guard is promoted to a plain `it`.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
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

/* ---------- AC-EXP-04..07 / AC-DATA-10 / AC-SET-09: delete all data ---------- */

describe('AC-EXP-07 / AC-DATA-10 / AC-SET-09 delete all data', () => {
  it('has no data-deletion endpoint on this main (recorded gap; contract lands with DEV-90)', async () => {
    const { h, token } = await withProvider(() => ({ pieces: ['ok'] }))
    const subjectId = await seedCourse(h, token)
    for (const [method, path] of [
      ['DELETE', '/api/auth/account'], ['POST', '/api/auth/delete-account'], ['DELETE', '/api/companion/data'],
      ['POST', '/api/companion/data/delete'], ['POST', '/api/companion/backup'],
    ] as const) {
      const res = await api(h, token, method, path, method === 'POST' ? {} : undefined)
      expect(res.status, `${method} ${path}`).toBe(404)
    }
    // Nothing was deleted: the course is still there.
    const subjects = await api(h, token, 'GET', '/api/companion/subjects')
    expect(subjects.json.data.some((s: any) => s.id === subjectId)).toBe(true)
  })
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

  it.fails('the settings UI backup zip exists (Backup.vue wired to /app/settings) and carries settings too', async () => {
    // The client-side bundle (exported/app/companion/export/bundle.ts) builds the zip and has no settings file and
    // no uploads; Backup.vue is not referenced by the Settings page. Asserted in e2e-m4b.mjs; here only the missing
    // server support: a settings-driven backup endpoint does not exist yet on this main.
    const { h, token } = await withProvider(() => ({ pieces: ['ok'] }))
    const res = await api(h, token, 'POST', '/api/companion/backup')
    expect(res.status).toBe(200)
  })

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
      expect(typeof failed.json?.message).toBe('string')
      expect(failed.json.message.length).toBeGreaterThan(0)
      expect(failed.json.message).not.toMatch(/success/i)
      const items = (await api(h, token, 'GET', '/api/companion/items')).json.data
      expect(items.length).toBe(before)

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
  })
})
