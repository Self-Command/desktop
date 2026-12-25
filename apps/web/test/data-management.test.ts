// M4 server-side data management (DEV-90): full backup, restore (same and fresh environment), delete-all,
// schema migration and rollback, and storage-failure reporting. Covers AC-EXP-04..08, AC-HOST-03, AC-SET-06/09,
// AC-DATA-04/06/07/08/10.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { createBackup } from '../src/backup.ts'
import { backupCommand, restoreCommand, type CliIo } from '../src/cli.ts'
import { createWebHost } from '../src/app.ts'
import { errorBodyOf } from '../src/errors.ts'
import { MIGRATIONS, SCHEMA_VERSION, type Migration } from '../../companion/merged/shell/src/api/store.ts'
import { call, login, makeFixtureSpa, PNG, startHost, type Running } from './helpers.ts'

const running: Running[] = []
const tempDirs: string[] = []
const MASTER_KEY = Buffer.alloc(32, 7).toString('base64')
const MASTER_KEY_FILE = `${'ab'.repeat(32)}\n`

async function host(overrides: Parameters<typeof startHost>[0] = {}): Promise<Running> {
  const started = await startHost(overrides)
  running.push(started)
  return started
}

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'bm-data-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

interface JobView {
  id: string
  kind: string
  state: string
  phase: string
  progress: { percent: number; bytes_done: number; bytes_total: number; files_done: number; files_total: number }
  result: any
  error: null | { code: string; message: string; hint?: string; retryable: boolean }
}

async function waitJob(base: string, token: string, id: string, timeoutMs = 25_000): Promise<JobView> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const res = await call(base, 'GET', `/api/data/jobs/${id}`, { token })
    expect(res.status, res.text).toBe(200)
    const job = res.json.data as JobView
    if (job.state !== 'running') return job
    if (Date.now() > deadline) throw new Error(`job ${id} did not finish in ${timeoutMs}ms`)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

async function startBackup(base: string, token: string, body?: unknown): Promise<JobView> {
  const res = await call(base, 'POST', '/api/data/backup', { token, ...(body !== undefined ? { body } : {}) })
  expect(res.status, res.text).toBe(202)
  return waitJob(base, token, res.json.data.id)
}

async function startRestore(base: string, token: string, archive: Buffer | { backup_id: string }): Promise<JobView> {
  const init = Buffer.isBuffer(archive)
    ? { token, body: new Uint8Array(archive), headers: { 'content-type': 'application/zip' } }
    : { token, body: archive }
  const res = await call(base, 'POST', '/api/data/restore', init)
  expect(res.status, res.text).toBe(202)
  return waitJob(base, token, res.json.data.id)
}

async function fetchRaw(base: string, method: string, path: string, token?: string, body?: BodyInit, headers: Record<string, string> = {}) {
  const all: Record<string, string> = { ...headers }
  if (token) all.authorization = `Bearer ${token}`
  const res = await fetch(`${base}${path}`, { method, headers: all, body })
  const bytes = Buffer.from(await res.arrayBuffer())
  let json: any = null
  try { json = JSON.parse(bytes.toString('utf8')) } catch { /* binary */ }
  return { status: res.status, headers: res.headers, bytes, json, text: bytes.toString('utf8') }
}

async function createSubject(base: string, token: string, title: string) {
  const res = await call(base, 'POST', '/api/companion/subjects', { token, body: { title } })
  expect(res.status, res.text).toBe(201)
  return res.json.data
}

async function uploadPng(base: string, token: string, name: string) {
  const form = new FormData()
  form.set('file', new File([PNG], name, { type: 'image/png' }))
  const res = await call(base, 'POST', '/api/companion/items/upload', { token, body: form })
  expect(res.status, res.text).toBe(201)
  return res.json.data
}

async function downloadBackup(base: string, token: string, backupId: string): Promise<Buffer> {
  const res = await fetchRaw(base, 'GET', `/api/data/backups/${encodeURIComponent(backupId)}/download`, token)
  expect(res.status, res.text).toBe(200)
  expect(res.headers.get('content-type')).toBe('application/zip')
  expect(res.headers.get('content-disposition')).toContain(`attachment; filename="${backupId}"`)
  return res.bytes
}

async function bootstrap(base: string, token: string) {
  const res = await call(base, 'GET', '/api/companion/bootstrap', { token })
  expect(res.status, res.text).toBe(200)
  return res.json.data
}

const entriesOf = (zip: Buffer): Record<string, Buffer> => {
  const files = unzipSync(new Uint8Array(zip))
  return Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, Buffer.from(bytes)]))
}

const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

function captureCli(): { io: CliIo; out: string[]; err: string[] } {
  const out: string[] = []
  const err: string[] = []
  return { io: { out: (line) => out.push(line), err: (line) => err.push(line) }, out, err }
}

describe('backup and restore (AC-EXP-04/05/06, AC-HOST-03, AC-DATA-06)', () => {
  it('backs up all business data and files as a verified zip, then a restore brings the backup state back', async () => {
    const h = await host({ masterKey: MASTER_KEY })
    const token = await login(h.base)
    const subject = await createSubject(h.base, token, 'Physics 101')
    const uploaded = await uploadPng(h.base, token, 'diagram.png')
    expect((await call(h.base, 'PATCH', '/api/auth/profile', { token, body: { name: 'Ada Backup', preferences: { reading: { size: 18 } } } })).status).toBe(200)
    expect((await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: `sk-${'b'.repeat(24)}` } })).status).toBe(201)
    expect((await call(h.base, 'PUT', '/api/companion/spending/caps', { token, body: { run_usd: 2, day_usd: 5 } })).status).toBe(200)
    const authBefore = readFileSync(join(h.dataDir, 'auth.json'))
    const keysBefore = readFileSync(join(h.dataDir, 'keys.json'))

    const started = await call(h.base, 'POST', '/api/data/backup', { token, body: {} })
    expect(started.status, started.text).toBe(202)
    expect(started.json.data).toMatchObject({ kind: 'backup', state: 'running' })
    expect(started.json.data.progress).toMatchObject({ percent: 0, bytes_done: 0 })
    const job = await waitJob(h.base, token, started.json.data.id)
    expect(job.state).toBe('ready')
    expect(job.phase).toBe('done')
    expect(job.progress.percent).toBe(100)
    expect(job.progress.bytes_total).toBeGreaterThan(0)
    expect(job.result).toMatchObject({
      filename: job.result.backup_id,
      download_url: `/api/data/backups/${encodeURIComponent(job.result.backup_id)}/download`,
      manifest: { format: 'bilimind-backup/1', sqlite_user_version: 3, secrets_included: false },
    })
    expect(job.result.backup_id).toMatch(/^bilimind-backup-\d{8}T\d{6}Z\.zip$/)
    expect(job.result.manifest.stats.files).toBeGreaterThanOrEqual(1)
    expect(job.result.manifest.companion_db_sha256).toMatch(/^[0-9a-f]{64}$/)

    const listed = await call(h.base, 'GET', '/api/data/backups', { token })
    expect(listed.status).toBe(200)
    expect(listed.json.data.map((b: any) => b.backup_id)).toContain(job.result.backup_id)
    expect(listed.json.data[0].sha256).toBe(job.result.sha256)

    const zip = await downloadBackup(h.base, token, job.result.backup_id)
    expect(sha256(zip)).toBe(job.result.sha256)
    const entries = entriesOf(zip)
    expect(Object.keys(entries)).toEqual(expect.arrayContaining([
      'manifest.json', 'companion.db', `files/${uploaded.meta.path}`, 'config/config.json', 'logs/acceptance.jsonl',
    ]))
    expect(entries['keys.json']).toBeUndefined()
    expect(entries['auth.json']).toBeUndefined()
    expect(entries['master.key']).toBeUndefined()
    expect(JSON.parse(strFromU8(new Uint8Array(entries['manifest.json']!)))).toMatchObject({ format: 'bilimind-backup/1', secrets_included: false })
    // The snapshot database is consistent and at the current schema version.
    const snapshotDb = join(tempDir(), 'snapshot.db')
    writeFileSync(snapshotDb, entries['companion.db']!)
    const checked = new DatabaseSync(snapshotDb, { readOnly: true })
    try {
      expect(checked.prepare('PRAGMA integrity_check').all()).toEqual([{ integrity_check: 'ok' }])
      expect(checked.prepare('PRAGMA user_version').get()).toEqual({ user_version: 3 })
    } finally { checked.close() }

    // Change things after the backup.
    expect((await call(h.base, 'PATCH', '/api/auth/profile', { token, body: { name: 'Ada Changed' } })).status).toBe(200)
    const later = await createSubject(h.base, token, 'After Backup')
    const laterFile = await uploadPng(h.base, token, 'later.png')
    const changed = await bootstrap(h.base, token)
    expect(changed.subjects.map((s: any) => s.title).sort()).toEqual(['After Backup', 'Physics 101'])

    // Restore the backup into the same environment.
    const restoreJob = await startRestore(h.base, token, { backup_id: job.result.backup_id })
    expect(restoreJob.state).toBe('done')
    expect(restoreJob.phase).toBe('done')
    expect(restoreJob.progress.percent).toBe(100)
    expect(restoreJob.result).toMatchObject({ source: 'backup_id', backup_id: job.result.backup_id, schema_version: 3, migrated_from: null })
    expect(restoreJob.result.files_restored).toBeGreaterThanOrEqual(1)
    expect(restoreJob.result.bytes_restored).toBeGreaterThan(0)
    expect(restoreJob.result.pre_restore_snapshot).toMatch(/^pre-restore-/)

    // The session that asked for the restore is still signed in.
    const me = await call(h.base, 'GET', '/api/auth/me', { token })
    expect(me.status).toBe(200)
    expect(me.json.user.name).toBe('Ada Backup')

    const restored = await bootstrap(h.base, token)
    expect(restored.subjects.map((s: any) => s.title)).toEqual(['Physics 101'])
    expect(restored.subjects[0].id).toBe(subject.id)
    expect(restored.items.map((i: any) => i.id)).toEqual([uploaded.id])
    expect(restored.items.some((i: any) => i.id === laterFile.id)).toBe(false)
    void later
    const file = await fetchRaw(h.base, 'GET', `/api/companion-files/${uploaded.id}`, token)
    expect(file.status).toBe(200)
    expect(file.bytes.equals(PNG)).toBe(true)
    const spending = await call(h.base, 'GET', '/api/companion/spending', { token })
    expect(spending.json.data.caps).toEqual({ run_usd: 2, day_usd: 5 })
    expect((await call(h.base, 'GET', '/api/credentials', { token })).json.data).toHaveLength(1)

    // Pre-restore snapshot kept for manual rollback, including the original secrets (the live ones stay in place).
    const snapshotDir = join(h.dataDir, 'backups', restoreJob.result.pre_restore_snapshot)
    expect(existsSync(join(snapshotDir, 'companion.db'))).toBe(true)
    expect(readFileSync(join(snapshotDir, 'auth.json')).equals(authBefore)).toBe(true)
    expect(readFileSync(join(snapshotDir, 'keys.json')).equals(keysBefore)).toBe(true)
    expect(readFileSync(join(h.dataDir, 'auth.json')).equals(authBefore)).toBe(true)
    expect(readFileSync(join(h.dataDir, 'keys.json')).equals(keysBefore)).toBe(true)
    // Acceptance log records both operations.
    const logs = await call(h.base, 'GET', '/api/logs?limit=1000', { token })
    const tags = (logs.json.data.events as any[]).map((e) => `${e.kind}:${e.action}:${e.outcome}`)
    expect(tags).toContain('backup:full:ok')
    expect(tags).toContain('restore:full:ok')
  })

  it('includes secrets only when asked, and never master.key', async () => {
    const h = await host({ masterKey: MASTER_KEY })
    const token = await login(h.base)
    await createSubject(h.base, token, 'Secret Test')
    expect((await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: `sk-${'c'.repeat(24)}` } })).status).toBe(201)

    const job = await startBackup(h.base, token, { include_secrets: true })
    expect(job.state).toBe('ready')
    expect(job.result.manifest.secrets_included).toBe(true)
    const entries = entriesOf(await downloadBackup(h.base, token, job.result.backup_id))
    expect(entries['keys.json']).toBeTruthy()
    expect(entries['auth.json']).toBeTruthy()
    expect(entries['master.key']).toBeUndefined()
  })

  it('restores an uploaded backup into a fresh environment', async () => {
    const source = await host({ masterKey: MASTER_KEY })
    const sourceToken = await login(source.base)
    const subject = await createSubject(source.base, sourceToken, 'Biology')
    const uploaded = await uploadPng(source.base, sourceToken, 'cell.png')
    await call(source.base, 'PATCH', '/api/auth/profile', { token: sourceToken, body: { name: 'Ada Source' } })
    const job = await startBackup(source.base, sourceToken)
    expect(job.state).toBe('ready')
    const zip = await downloadBackup(source.base, sourceToken, job.result.backup_id)
    await source.cleanup()
    running.splice(running.indexOf(source), 1)

    const fresh = await host({ masterKey: MASTER_KEY })
    const freshToken = await login(fresh.base)
    expect((await bootstrap(fresh.base, freshToken)).subjects).toEqual([])
    const restoredJob = await startRestore(fresh.base, freshToken, zip)
    expect(restoredJob.state).toBe('done')
    expect(restoredJob.result).toMatchObject({ source: 'upload', backup_id: null, schema_version: 3 })
    expect((await call(fresh.base, 'GET', '/api/auth/me', { token: freshToken })).json.user.name).toBe('Ada Source')
    const state = await bootstrap(fresh.base, freshToken)
    expect(state.subjects.map((s: any) => s.title)).toEqual(['Biology'])
    expect(state.subjects[0].id).toBe(subject.id)
    const file = await fetchRaw(fresh.base, 'GET', `/api/companion-files/${uploaded.id}`, freshToken)
    expect(file.status).toBe(200)
    expect(file.bytes.equals(PNG)).toBe(true)
    // The fresh instance's own auth.json survived (the default backup carries no secrets) and the live log is kept.
    expect(existsSync(join(fresh.dataDir, 'auth.json'))).toBe(true)
    expect(existsSync(join(fresh.dataDir, 'keys.json'))).toBe(false)
  })

  it('restores an older-schema backup by migrating the staged database before switching', async () => {
    const source = await host()
    const sourceToken = await login(source.base)
    await createSubject(source.base, sourceToken, 'Old Course')
    const job = await startBackup(source.base, sourceToken)
    const zip = await downloadBackup(source.base, sourceToken, job.result.backup_id)
    await source.cleanup()
    running.splice(running.indexOf(source), 1)

    const next: Migration = {
      version: SCHEMA_VERSION + 1,
      name: 'next-marker',
      up(db) { db.exec('CREATE TABLE IF NOT EXISTS next_marker (id INTEGER PRIMARY KEY)') },
    }
    const upgraded = await host({ migrations: [...MIGRATIONS, next] })
    const token = await login(upgraded.base)
    const restoredJob = await startRestore(upgraded.base, token, zip)
    expect(restoredJob.state).toBe('done')
    expect(restoredJob.result).toMatchObject({ schema_version: SCHEMA_VERSION + 1, migrated_from: SCHEMA_VERSION })
    expect((await bootstrap(upgraded.base, token)).subjects.map((s: any) => s.title)).toEqual(['Old Course'])
    const db = new DatabaseSync(join(upgraded.dataDir, 'companion.db'), { readOnly: true })
    try {
      expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION + 1 })
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'next_marker'").get()).toBeTruthy()
    } finally { db.close() }
  })

  it('backs up and restores offline from the command line', async () => {
    const source = await host({ masterKey: MASTER_KEY })
    const token = await login(source.base)
    await createSubject(source.base, token, 'CLI Course')
    const uploaded = await uploadPng(source.base, token, 'cli.png')
    await source.close()

    const outFile = join(tempDir(), 'cli-backup.zip')
    const cli = captureCli()
    const backed = await backupCommand(['--backup', '--data-dir', source.dataDir, '--out', outFile], process.env, cli.io)
    expect(backed, cli.err.join('\n')).toBe(0)
    const result = JSON.parse(cli.out.at(-1)!)
    expect(result).toMatchObject({ ok: true, path: outFile, manifest: { format: 'bilimind-backup/1' } })
    expect(existsSync(outFile)).toBe(true)
    expect(sha256(readFileSync(outFile))).toBe(result.sha256)

    const freshDir = tempDir()
    const fresh = captureCli()
    const restored = await restoreCommand(['--restore', outFile, '--data-dir', freshDir], process.env, fresh.io)
    expect(restored, fresh.err.join('\n')).toBe(0)
    const restoredJson = JSON.parse(fresh.out.at(-1)!)
    expect(restoredJson).toMatchObject({ ok: true, source: 'cli', schema_version: 3 })
    expect(existsSync(join(freshDir, 'companion.db'))).toBe(true)

    const reopened = await host({ dir: tempDir(), dataDir: freshDir, masterKey: MASTER_KEY, seedStarter: false })
    const reopenedToken = await login(reopened.base)
    const state = await bootstrap(reopened.base, reopenedToken)
    expect(state.subjects.map((s: any) => s.title)).toEqual(['CLI Course'])
    const file = await fetchRaw(reopened.base, 'GET', `/api/companion-files/${uploaded.id}`, reopenedToken)
    expect(file.bytes.equals(PNG)).toBe(true)

    // A running server refuses an offline restore (db_in_use).
    const blocked = captureCli()
    const refused = await restoreCommand(['--restore', outFile, '--data-dir', freshDir], process.env, blocked.io)
    expect(refused).toBe(1)
    expect(JSON.parse(blocked.err.at(-1)!).error).toMatchObject({ code: 'db_in_use', retryable: true })
  })

  it('keeps data and files reachable after the data folder is moved (AC-DATA-04)', async () => {
    const h = await host()
    const token = await login(h.base)
    await createSubject(h.base, token, 'Portable')
    const uploaded = await uploadPng(h.base, token, 'portable.png')
    await h.close()
    const movedDir = join(tempDir(), 'moved-data')
    renameSync(h.dataDir, movedDir)
    const moved = await host({ dir: tempDir(), dataDir: movedDir })
    const movedToken = await login(moved.base)
    const state = await bootstrap(moved.base, movedToken)
    expect(state.subjects.map((s: any) => s.title)).toContain('Portable')
    const file = await fetchRaw(moved.base, 'GET', `/api/companion-files/${uploaded.id}`, movedToken)
    expect(file.status).toBe(200)
    expect(file.bytes.equals(PNG)).toBe(true)
  })

  it('reports phases and progress while the backup engine runs', async () => {
    const h = await host()
    const token = await login(h.base)
    await createSubject(h.base, token, 'Progress')
    await uploadPng(h.base, token, 'a.png')
    await call(h.base, 'PUT', '/api/companion/spending/caps', { token, body: { run_usd: 2, day_usd: 5 } })
    writeFileSync(join(h.dataDir, 'files', 'extra.bin'), Buffer.alloc(1024 * 1024, 3))
    const phases: string[] = []
    let lastPercent = -1
    let monotonic = true
    const result = await createBackup({
      dataDir: h.dataDir,
      configDir: join(h.dataDir, 'config'),
      version: '1.1.0',
      onProgress: (p) => {
        phases.push(p.phase)
        if (p.percent < lastPercent) monotonic = false
        lastPercent = p.percent
        expect(p.bytes_done).toBeLessThanOrEqual(p.bytes_total)
      },
    })
    expect(new Set(phases)).toEqual(new Set(['snapshot', 'files', 'config', 'logs', 'archive', 'finalize']))
    expect(monotonic).toBe(true)
    expect(result.manifest.stats.files).toBe(2)
    expect(result.manifest.stats.files_bytes).toBe(PNG.length + 1024 * 1024)
  })

  it('orders and prunes same-second backups by sequence, keeping the truly newest (F2)', async () => {
    const h = await host()
    const token = await login(h.base)
    await createSubject(h.base, token, 'Prune')
    const backupsDir = join(h.dataDir, 'backups')
    // Ten backups made in the same UTC second: the unsuffixed name is the oldest, -10 the newest (-9 .. -2 in between).
    const oldNames = ['bilimind-backup-20200101T000000Z.zip', ...Array.from({ length: 9 }, (_, i) => `bilimind-backup-20200101T000000Z-${i + 2}.zip`)]
    for (const name of oldNames) writeFileSync(join(backupsDir, name), 'old placeholder archive')

    const listed = await call(h.base, 'GET', '/api/data/backups', { token })
    const oldOrder = (listed.json.data as any[]).map((entry) => entry.backup_id as string).filter((id) => id.startsWith('bilimind-backup-20200101T000000Z'))
    expect(oldOrder).toEqual([...oldNames].reverse())

    // Keeping 3 after a new backup keeps the new one plus -10 and -9; base and -2 .. -8 are pruned.
    const fresh = await createBackup({ dataDir: h.dataDir, configDir: join(h.dataDir, 'config'), version: '1.1.0', keep: 3 })
    const remaining = readdirSync(backupsDir).filter((name) => name.endsWith('.zip')).sort()
    expect(remaining).toEqual([fresh.filename, 'bilimind-backup-20200101T000000Z-10.zip', 'bilimind-backup-20200101T000000Z-9.zip'].sort())
  })
})

describe('API guards and job rules', () => {
  it('requires a session for every data route', async () => {
    const h = await host()
    const routes: [string, string][] = [
      ['POST', '/api/data/backup'], ['POST', '/api/data/restore'], ['POST', '/api/data/delete'],
      ['GET', '/api/data/status'], ['GET', '/api/data/jobs'], ['GET', '/api/data/backups'],
      ['GET', '/api/data/backups/bilimind-backup-20260101T000000Z.zip/download'],
    ]
    for (const [method, path] of routes) {
      const res = await call(h.base, method, path)
      expect(res.status, `${method} ${path}`).toBe(401)
      expect(res.headers.get('www-authenticate')).toBe('Bearer')
    }
  })

  it('validates requests: confirm token, backup ids, media types, upload limits and job ids', async () => {
    const h = await host({ restoreMaxBytes: 1024 })
    const token = await login(h.base)

    const noConfirm = await call(h.base, 'POST', '/api/data/delete', { token, body: {} })
    expect(noConfirm.status).toBe(422)
    expect(noConfirm.json).toMatchObject({ code: 'confirm_required', retryable: false })
    expect(noConfirm.json.errors?.confirm).toBeTruthy()
    const wrongConfirm = await call(h.base, 'POST', '/api/data/delete', { token, body: { confirm: 'yes' } })
    expect(wrongConfirm.status).toBe(422)
    expect(wrongConfirm.json.code).toBe('confirm_required')

    const badId = await call(h.base, 'POST', '/api/data/restore', { token, body: { backup_id: '../auth.json' } })
    expect(badId.status).toBe(422)
    expect(badId.json.code).toBe('invalid_request')
    const missing = await call(h.base, 'POST', '/api/data/restore', { token, body: { backup_id: 'bilimind-backup-20260101T000000Z.zip' } })
    expect(missing.status).toBe(404)
    expect(missing.json.code).toBe('backup_not_found')

    const form = new FormData()
    form.set('file', new Blob([new Uint8Array([1, 2, 3])], { type: 'application/zip' }), 'backup.zip')
    const multipart = await call(h.base, 'POST', '/api/data/restore', { token, body: form })
    expect(multipart.status).toBe(415)
    expect(multipart.json.code).toBe('unsupported_media_type')

    const tooBig = await fetchRaw(h.base, 'POST', '/api/data/restore', token, new Uint8Array(2048), { 'content-type': 'application/zip' })
    expect(tooBig.status).toBe(413)
    expect(tooBig.json).toMatchObject({ code: 'archive_too_large', retryable: false })
    expect(readdirSync(join(h.dataDir, 'backups')).filter((name) => name.startsWith('.upload-'))).toEqual([])

    const unknownJob = await call(h.base, 'GET', '/api/data/jobs/00000000-0000-4000-8000-000000000000', { token })
    expect(unknownJob.status).toBe(404)
    expect(unknownJob.json.code).toBe('job_not_found')
    const badDownload = await call(h.base, 'GET', '/api/data/backups/not-a-backup/download', { token })
    expect(badDownload.status).toBe(422)
    expect(badDownload.json.code).toBe('invalid_request')
    const missingDownload = await call(h.base, 'GET', '/api/data/backups/bilimind-backup-20260101T000000Z.zip/download', { token })
    expect(missingDownload.status).toBe(404)
    expect(missingDownload.json.code).toBe('backup_not_found')
    expect((await call(h.base, 'GET', '/api/data/backup', { token })).status).toBe(405)
  })

  it('runs one data operation at a time and reports the active job in /api/data/status', async () => {
    const h = await host()
    const token = await login(h.base)
    await createSubject(h.base, token, 'Busy')
    // An incompressible file keeps the backup job running long enough for a second request to meet it.
    writeFileSync(join(h.dataDir, 'files', 'big.bin'), Buffer.alloc(24 * 1024 * 1024, 0).map((_, i) => (i * 31) % 251))

    const first = await call(h.base, 'POST', '/api/data/backup', { token, body: {} })
    expect(first.status).toBe(202)
    const status = await call(h.base, 'GET', '/api/data/status', { token })
    expect(status.status).toBe(200)
    expect(status.json.data).toMatchObject({ version: '1.1.0', schema_version: 3, storage: { writable: true } })
    expect(typeof status.json.data.database.bytes).toBe('number')
    expect(status.json.data.active_job?.id).toBe(first.json.data.id)

    const second = await call(h.base, 'POST', '/api/data/backup', { token, body: {} })
    expect(second.status).toBe(409)
    expect(second.json).toMatchObject({ code: 'data_op_in_progress', retryable: true })
    const restoreBusy = await call(h.base, 'POST', '/api/data/restore', { token, body: { backup_id: 'bilimind-backup-20260101T000000Z.zip' } })
    expect(restoreBusy.status).toBe(409)
    expect(restoreBusy.json.code).toBe('data_op_in_progress')

    const job = await waitJob(h.base, token, first.json.data.id)
    expect(job.state).toBe('ready')
    const idle = await call(h.base, 'GET', '/api/data/status', { token })
    expect(idle.json.data.active_job).toBeNull()
    expect(idle.json.data.backups.count).toBe(1)
    const jobs = await call(h.base, 'GET', '/api/data/jobs', { token })
    expect(jobs.json.data[0]).toMatchObject({ id: job.id, state: 'ready', kind: 'backup' })
  })
})

describe('delete all data (AC-EXP-07, AC-SET-09, AC-DATA-10)', () => {
  it('deletes business data, files, settings, keys and server backups with no leftovers, and keeps sign-in', async () => {
    const dir = tempDir()
    mkdirSync(join(dir, 'data'), { recursive: true })
    writeFileSync(join(dir, 'data', 'master.key'), MASTER_KEY_FILE)
    const h = await host({ dir })
    const token = await login(h.base)
    const marker = 'UNIQUE-MARKER-7f3a9c'
    await createSubject(h.base, token, marker)
    const uploaded = await uploadPng(h.base, token, 'wipe.png')
    writeFileSync(join(h.dataDir, 'files', 'orphan-note.txt'), marker)
    await call(h.base, 'PATCH', '/api/auth/profile', { token, body: { name: 'Ada Delete', preferences: { reading: { size: 22 } } } })
    expect((await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: `sk-${'d'.repeat(24)}` } })).status).toBe(201)
    expect((await call(h.base, 'PUT', '/api/companion/spending/caps', { token, body: { run_usd: 3, day_usd: 6 } })).status).toBe(200)
    const backup = await startBackup(h.base, token)
    expect(backup.state).toBe('ready')
    expect(existsSync(join(h.dataDir, 'keys.json'))).toBe(true)
    expect(existsSync(join(h.dataDir, 'config', 'config.json'))).toBe(true)

    const deleted = await call(h.base, 'POST', '/api/data/delete', { token, body: { confirm: 'delete-all' } })
    expect(deleted.status, deleted.text).toBe(202)
    const job = await waitJob(h.base, token, deleted.json.data.id)
    expect(job.state).toBe('done')
    expect(job.error).toBeNull()
    expect(job.result).toMatchObject({ irreversible: true, kept: ['auth.json', 'master.key'] })
    expect(job.result.deleted.files).toBeGreaterThanOrEqual(2)
    expect(job.result.deleted.bytes).toBeGreaterThan(PNG.length)
    expect(job.result.deleted.backups).toBeGreaterThanOrEqual(1)

    // Every module is empty and the session survived.
    const me = await call(h.base, 'GET', '/api/auth/me', { token })
    expect(me.status).toBe(200)
    const state = await bootstrap(h.base, token)
    for (const key of ['goals', 'subjects', 'slots', 'sessions', 'items', 'topics', 'deadlines', 'cards', 'plan_tasks', 'signals', 'connections', 'checks']) {
      expect(state[key], key).toEqual([])
    }
    expect((await call(h.base, 'GET', '/api/credentials', { token })).json.data).toEqual([])
    expect((await call(h.base, 'GET', '/api/data/backups', { token })).json.data).toEqual([])
    expect((await call(h.base, 'GET', '/api/companion/spending', { token })).json.data.caps).toMatchObject({ run_usd: expect.any(Number), day_usd: expect.any(Number) })

    // Storage check: files, config, keys and backups are gone; sign-in, master key and the log stay.
    expect(readdirSync(join(h.dataDir, 'files'))).toEqual([])
    expect(existsSync(join(h.dataDir, 'config', 'config.json'))).toBe(false)
    expect(existsSync(join(h.dataDir, 'keys.json'))).toBe(false)
    expect(readdirSync(join(h.dataDir, 'backups'))).toEqual([])
    expect(existsSync(join(h.dataDir, 'auth.json'))).toBe(true)
    expect(existsSync(join(h.dataDir, 'master.key'))).toBe(true)
    const log = readFileSync(join(h.dataDir, 'logs', 'acceptance.jsonl'), 'utf8')
    expect(log).toContain('"action":"delete-all"')
    expect(log).toContain('"outcome":"ok"')
    // The local log was reset: only the deletion event remains.
    expect(log).not.toContain('"action":"backup"')
    expect(log).not.toContain('"action":"start"')

    // No residue: the marker string is not in the database file or any file under the data root (except the audit log).
    const leftovers: string[] = []
    const walk = (at: string): void => {
      for (const entry of readdirSync(at, { withFileTypes: true })) {
        const path = join(at, entry.name)
        if (entry.isDirectory()) { walk(path); continue }
        if (path.includes(`${join('data', 'logs')}`)) continue
        if (readFileSync(path).includes(Buffer.from(marker))) leftovers.push(path)
      }
    }
    walk(h.dataDir)
    expect(leftovers).toEqual([])
    void uploaded

    // A restart keeps the instance empty (sample data is not re-seeded) and sign-in still works.
    await h.close()
    running.splice(running.indexOf(h), 1)
    const reopened = await host({ dir, seedStarter: true })
    const reopenedToken = await login(reopened.base)
    expect((await bootstrap(reopened.base, reopenedToken)).subjects).toEqual([])
  })
})

describe('storage failures are visible, retryable and never fake success (AC-DATA-08, AC-EXP-08)', () => {
  it('a failed upload answers with a storage error envelope and creates no row or partial file', async () => {
    const h = await host()
    const token = await login(h.base)
    const filesDir = join(h.dataDir, 'files')
    rmSync(filesDir, { recursive: true, force: true })
    writeFileSync(filesDir, 'this file blocks the folder')

    const form = new FormData()
    form.set('file', new File([PNG], 'blocked.png', { type: 'image/png' }))
    const res = await call(h.base, 'POST', '/api/companion/items/upload', { token, body: form })
    expect(res.status).toBe(500)
    expect(res.json).toMatchObject({ code: 'storage_io', retryable: true })
    expect(res.json.message).toMatch(/Nothing was saved/i)
    expect(typeof res.json.hint).toBe('string')
    expect((await bootstrap(h.base, token)).items).toEqual([])
    expect(readdirSync(h.dataDir).filter((name) => name.endsWith('.tmp'))).toEqual([])
    const logs = await call(h.base, 'GET', '/api/logs?kind=storage', { token })
    expect(logs.json.data.events.length).toBeGreaterThanOrEqual(1)

    // Fix the storage and retry: the same request succeeds.
    rmSync(filesDir, { force: true })
    mkdirSync(filesDir)
    const retried = await call(h.base, 'POST', '/api/companion/items/upload', { token, body: form })
    expect(retried.status, retried.text).toBe(201)
  })

  it('a backup that cannot write fails with a storage error, leaves no partial archive, and succeeds on retry', async () => {
    const h = await host()
    const token = await login(h.base)
    await createSubject(h.base, token, 'Retry Me')
    const backupsDir = join(h.dataDir, 'backups')
    rmSync(backupsDir, { recursive: true, force: true })
    writeFileSync(backupsDir, 'this file blocks the backups folder')

    const first = await call(h.base, 'POST', '/api/data/backup', { token, body: {} })
    expect(first.status, first.text).toBe(202)
    const failed = await waitJob(h.base, token, first.json.data.id)
    expect(failed.state).toBe('failed')
    expect(failed.error).toMatchObject({ code: 'storage_io', retryable: true })
    expect(typeof failed.error?.hint).toBe('string')
    expect(statSync(backupsDir).isFile()).toBe(true)
    expect(readdirSync(h.dataDir).filter((name) => name.endsWith('.partial') || name.startsWith('.work-') || name.startsWith('.upload-'))).toEqual([])
    const logs = await call(h.base, 'GET', '/api/logs?limit=1000', { token })
    expect((logs.json.data.events as any[]).some((e) => e.kind === 'backup' && e.action === 'full' && e.outcome === 'error')).toBe(true)

    rmSync(backupsDir, { force: true })
    mkdirSync(backupsDir)
    const retry = await startBackup(h.base, token)
    expect(retry.state).toBe('ready')
    expect(retry.error).toBeNull()
    expect(readdirSync(backupsDir).some((name) => name.endsWith('.zip'))).toBe(true)
  })

  it('a damaged database fails startup with storage_corrupt and leaves the file untouched', async () => {
    const dir = tempDir()
    const dataDir = join(dir, 'data')
    mkdirSync(dataDir, { recursive: true })
    const dbPath = join(dataDir, 'companion.db')
    const damaged = Buffer.from('this is definitely not a sqlite database file, just bytes')
    writeFileSync(dbPath, damaged)
    let thrown: unknown = null
    try {
      const wrong = createWebHost({ dataDir, spaDir: makeFixtureSpa(dir), host: '127.0.0.1', port: 0, userName: 'Ada', password: 'correct horse battery staple', seedStarter: false, accessLog: false, warn: () => undefined })
      await wrong.listen()
      await wrong.close()
    } catch (error) { thrown = error }
    expect(thrown).toBeTruthy()
    expect(errorBodyOf(thrown)).toMatchObject({ code: 'storage_corrupt', retryable: false })
    expect(readFileSync(dbPath).equals(damaged)).toBe(true)
    expect(existsSync(join(dataDir, '.host.pid'))).toBe(false)
  })
})

describe('schema migrations and rollback (AC-DATA-07)', () => {
  it('snapshots an unversioned database, migrates it to the current schema and keeps its data', async () => {
    const first = await host()
    const token = await login(first.base)
    await createSubject(first.base, token, 'Legacy Course')
    await first.close()
    running.splice(running.indexOf(first), 1)

    // Simulate a data folder from a build before schema versioning.
    const db = new DatabaseSync(join(first.dataDir, 'companion.db'))
    db.exec('PRAGMA user_version = 0')
    db.close()

    const reopened = await host({ dir: first.dir })
    const reopenedToken = await login(reopened.base)
    expect((await bootstrap(reopened.base, reopenedToken)).subjects.map((s: any) => s.title)).toEqual(['Legacy Course'])

    const backups = readdirSync(join(reopened.dataDir, 'backups'))
    const snapshotName = backups.find((name) => /^pre-migration-v0-.*\.db$/.test(name))
    expect(snapshotName).toBeTruthy()
    const snapshot = new DatabaseSync(join(reopened.dataDir, 'backups', snapshotName!), { readOnly: true })
    try {
      expect(snapshot.prepare('PRAGMA integrity_check').all()).toEqual([{ integrity_check: 'ok' }])
      expect(snapshot.prepare('PRAGMA user_version').get()).toEqual({ user_version: 0 })
      expect((snapshot.prepare("SELECT count(*) AS n FROM rows WHERE collection = 'subjects'").get() as { n: number }).n).toBe(1)
    } finally { snapshot.close() }
    const live = new DatabaseSync(join(reopened.dataDir, 'companion.db'), { readOnly: true })
    try { expect(live.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION }) } finally { live.close() }
    const logs = await call(reopened.base, 'GET', '/api/logs?limit=1000', { token: reopenedToken })
    const events = logs.json.data.events as any[]
    expect(events.some((e) => e.kind === 'backup' && e.action === 'pre-migration' && e.outcome === 'ok')).toBe(true)
    expect(events.some((e) => e.kind === 'migration' && e.action === 'schema' && e.outcome === 'ok' && e.from === 0 && e.to === SCHEMA_VERSION)).toBe(true)
  })

  it('a failed migration rolls back its transaction, snapshots first, and the previous version still starts', async () => {
    const first = await host()
    const token = await login(first.base)
    await createSubject(first.base, token, 'Keep Me')
    await first.close()
    running.splice(running.indexOf(first), 1)

    const broken: Migration = {
      version: SCHEMA_VERSION + 1,
      name: 'broken',
      up(db) {
        db.exec('CREATE TABLE should_roll_back (x INTEGER)')
        throw new Error('simulated migration failure')
      },
    }
    let thrown: unknown = null
    try {
      await startHost({ dir: first.dir, migrations: [...MIGRATIONS, broken] })
    } catch (error) { thrown = error }
    expect(thrown).toBeTruthy()
    const body = errorBodyOf(thrown)
    expect(body.code).toBe('migration_failed')
    expect(body.message).toMatch(/simulated migration failure/)
    expect(body.message).toMatch(new RegExp(`Pre-migration snapshot: backups\\/pre-migration-v${SCHEMA_VERSION}-`))
    expect(body.hint).toMatch(/previous/i)

    const backups = readdirSync(join(first.dataDir, 'backups'))
    expect(backups.some((name) => new RegExp(`^pre-migration-v${SCHEMA_VERSION}-.*\\.db$`).test(name))).toBe(true)
    const db = new DatabaseSync(join(first.dataDir, 'companion.db'), { readOnly: true })
    try {
      expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION })
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'should_roll_back'").get()).toBeUndefined()
      expect((db.prepare("SELECT count(*) AS n FROM rows WHERE collection = 'subjects'").get() as { n: number }).n).toBe(1)
    } finally { db.close() }
    expect(existsSync(join(first.dataDir, '.host.pid'))).toBe(false)

    // Roll back to the previous build: it starts on the untouched data.
    const rolledBack = await host({ dir: first.dir })
    const rolledBackToken = await login(rolledBack.base)
    expect((await bootstrap(rolledBack.base, rolledBackToken)).subjects.map((s: any) => s.title)).toEqual(['Keep Me'])
    const logs = await call(rolledBack.base, 'GET', '/api/logs?limit=1000', { token: rolledBackToken })
    expect((logs.json.data.events as any[]).some((e) => e.kind === 'migration' && e.action === 'schema' && e.outcome === 'error')).toBe(true)
  })

  it('refuses a database written by a newer version with schema_newer and does not touch it', async () => {
    const newerVersion: Migration = {
      version: SCHEMA_VERSION + 1,
      name: 'newer-marker',
      up(db) { db.exec('CREATE TABLE newer_marker (id INTEGER PRIMARY KEY)') },
    }
    const newer = await host({ migrations: [...MIGRATIONS, newerVersion] })
    const token = await login(newer.base)
    await createSubject(newer.base, token, 'Future')
    await newer.close()
    running.splice(running.indexOf(newer), 1)

    let thrown: unknown = null
    try {
      await startHost({ dir: newer.dir })
    } catch (error) { thrown = error }
    expect(thrown).toBeTruthy()
    const body = errorBodyOf(thrown)
    expect(body.code).toBe('schema_newer')
    expect(body.hint).toMatch(/previous version/i)
    const db = new DatabaseSync(join(newer.dataDir, 'companion.db'), { readOnly: true })
    try {
      expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION + 1 })
      expect((db.prepare("SELECT count(*) AS n FROM rows WHERE collection = 'subjects'").get() as { n: number }).n).toBe(1)
    } finally { db.close() }
  })

  it('fails a restore whose staged migration breaks, along with migration_failed, leaving live data alone', async () => {
    const source = await host()
    const sourceToken = await login(source.base)
    await createSubject(source.base, sourceToken, 'Has Data')
    const job = await startBackup(source.base, sourceToken)
    const zip = await downloadBackup(source.base, sourceToken, job.result.backup_id)
    await source.cleanup()
    running.splice(running.indexOf(source), 1)

    const picky: Migration = {
      version: SCHEMA_VERSION + 1,
      name: 'picky',
      up(db) {
        db.exec('CREATE TABLE IF NOT EXISTS picky_marker (id INTEGER PRIMARY KEY)')
        const row = db.prepare("SELECT count(*) AS n FROM rows WHERE collection = 'subjects'").get() as { n: number }
        if (row.n > 0) throw new Error('this migration refuses courses')
      },
    }
    const target = await host({ migrations: [...MIGRATIONS, picky] })
    const token = await login(target.base)
    await createSubject(target.base, token, 'Live Local')
    const failed = await startRestore(target.base, token, zip)
    expect(failed.state).toBe('failed')
    expect(failed.error).toMatchObject({ code: 'migration_failed', retryable: false })
    const state = await bootstrap(target.base, token)
    expect(state.subjects.map((s: any) => s.title)).toEqual(['Live Local'])
    expect(readdirSync(join(target.dataDir, 'backups')).filter((name) => name.startsWith('.restore-'))).toEqual([])
  })
})

describe('restore failure paths never damage live data (AC-EXP-06, AC-EXP-08)', () => {
  it('rejects invalid, unsafe and tampered archives with codes and changes nothing', async () => {
    const h = await host()
    const token = await login(h.base)
    await createSubject(h.base, token, 'Live Data')
    const backup = await startBackup(h.base, token)
    const goodZip = await downloadBackup(h.base, token, backup.result.backup_id)
    const goodEntries = entriesOf(goodZip)
    const manifest = JSON.parse(strFromU8(new Uint8Array(goodEntries['manifest.json']!)))
    const backupsDir = join(h.dataDir, 'backups')

    const assertStillLive = async () => {
      const state = await bootstrap(h.base, token)
      expect(state.subjects.map((s: any) => s.title)).toEqual(['Live Data'])
      expect(existsSync(join(backupsDir, backup.result.backup_id))).toBe(true)
      expect(readdirSync(backupsDir).filter((name) => name.startsWith('.upload-') || name.startsWith('.restore-') || name.startsWith('.work-'))).toEqual([])
    }

    // Not a zip at all.
    const garbage = await startRestore(h.base, token, Buffer.from('this is not a backup archive'))
    expect(garbage.state).toBe('failed')
    expect(garbage.error).toMatchObject({ code: 'invalid_archive', retryable: false })
    await assertStillLive()

    // A zip with a path-traversal entry.
    const traversal = Buffer.from(zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'companion.db': new Uint8Array(goodEntries['companion.db']!),
      '../escape.txt': strToU8('escape'),
    }))
    const unsafe = await startRestore(h.base, token, traversal)
    expect(unsafe.state).toBe('failed')
    expect(unsafe.error?.code).toBe('invalid_archive')
    expect(existsSync(join(h.dataDir, 'escape.txt'))).toBe(false)
    expect(existsSync(join(h.dir, 'escape.txt'))).toBe(false)
    await assertStillLive()

    // Database bytes differ from the manifest checksum.
    const tamperedDb = Buffer.from(goodEntries['companion.db']!)
    const at = Math.floor(tamperedDb.length / 2)
    tamperedDb[at] = (tamperedDb[at] ?? 0) ^ 0xff
    const tampered = Buffer.from(zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'companion.db': new Uint8Array(tamperedDb) }))
    const checksum = await startRestore(h.base, token, tampered)
    expect(checksum.state).toBe('failed')
    expect(checksum.error?.code).toBe('integrity_failed')
    await assertStillLive()

    // A corrupt database with a manifest that matches it still fails integrity_check.
    const corruptDb = Buffer.from('not a database, padded so the size matches the manifest exactly'.padEnd(manifest.companion_db_bytes, '!'))
    const corruptManifest = { ...manifest, companion_db_sha256: sha256(corruptDb), companion_db_bytes: corruptDb.length }
    const corrupt = Buffer.from(zipSync({ 'manifest.json': strToU8(JSON.stringify(corruptManifest)), 'companion.db': new Uint8Array(corruptDb) }))
    const integrity = await startRestore(h.base, token, corrupt)
    expect(integrity.state).toBe('failed')
    expect(integrity.error?.code).toBe('integrity_failed')
    await assertStillLive()

    // A backup whose schema is newer than this build refuses with schema_newer.
    const future = JSON.parse(JSON.stringify(manifest))
    const futureDbPath = join(tempDir(), 'future.db')
    writeFileSync(futureDbPath, goodEntries['companion.db']!)
    const futureDb = new DatabaseSync(futureDbPath)
    futureDb.exec('PRAGMA user_version = 99')
    futureDb.close()
    const futureBytes = readFileSync(futureDbPath)
    const futureManifest = { ...future, companion_db_sha256: sha256(futureBytes), companion_db_bytes: futureBytes.length }
    const fromFuture = Buffer.from(zipSync({ 'manifest.json': strToU8(JSON.stringify(futureManifest)), 'companion.db': new Uint8Array(futureBytes) }))
    const newer = await startRestore(h.base, token, fromFuture)
    expect(newer.state).toBe('failed')
    expect(newer.error?.code).toBe('schema_newer')
    await assertStillLive()
  })

  it('a failure during install rolls back to the pre-restore state, including auth.json and keys.json (F1)', async () => {
    const h = await host({ faults: { restoreInstall: true } })
    const token = await login(h.base)
    await createSubject(h.base, token, 'Before Backup')
    expect((await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: `sk-${'e'.repeat(24)}` } })).status).toBe(201)
    const authBefore = readFileSync(join(h.dataDir, 'auth.json'))
    const keysBefore = readFileSync(join(h.dataDir, 'keys.json'))
    const backup = await startBackup(h.base, token)
    expect(backup.result.manifest.secrets_included).toBe(false)
    const zip = await downloadBackup(h.base, token, backup.result.backup_id)
    // State recorded in the backup is only "Before Backup"; the live state has one more subject.
    await createSubject(h.base, token, 'Created After Backup')

    const failed = await startRestore(h.base, token, zip)
    expect(failed.state).toBe('failed')
    expect(failed.error).toMatchObject({ code: 'restore_failed', retryable: true })
    expect(failed.error?.hint).toMatch(/previous data/i)

    const state = await bootstrap(h.base, token)
    expect(state.subjects.map((s: any) => s.title).sort()).toEqual(['Before Backup', 'Created After Backup'])
    const me = await call(h.base, 'GET', '/api/auth/me', { token })
    expect(me.status).toBe(200)
    // The rollback must put the original secrets back, byte for byte: sign-in and AI keys still work.
    expect(existsSync(join(h.dataDir, 'auth.json')), 'auth.json must survive a failed restore').toBe(true)
    expect(existsSync(join(h.dataDir, 'keys.json')), 'keys.json must survive a failed restore').toBe(true)
    expect(readFileSync(join(h.dataDir, 'auth.json')).equals(authBefore)).toBe(true)
    expect(readFileSync(join(h.dataDir, 'keys.json')).equals(keysBefore)).toBe(true)
    expect((await call(h.base, 'GET', '/api/credentials', { token })).json.data).toHaveLength(1)
    const backupsDir = join(h.dataDir, 'backups')
    expect(readdirSync(backupsDir).some((name) => name.startsWith('pre-restore-'))).toBe(true)
    expect(readdirSync(backupsDir).filter((name) => name.startsWith('.restore-'))).toEqual([])
    // The host is still fully serving writes and new backups.
    await createSubject(h.base, token, 'After Rollback')
    const again = await startBackup(h.base, token)
    expect(again.state).toBe('ready')

    // Restart without a password in the environment: auth.json alone must still let the operator sign in (no 503).
    await h.close()
    running.splice(running.indexOf(h), 1)
    const reopened = await host({ dir: h.dir, password: undefined })
    expect(reopened.host.passwordSource).toBe('file')
    const reopenedToken = await login(reopened.base)
    const afterRestart = await bootstrap(reopened.base, reopenedToken)
    expect(afterRestart.subjects.map((s: any) => s.title).sort()).toEqual(['After Rollback', 'Before Backup', 'Created After Backup'])
    expect((await call(reopened.base, 'GET', '/api/credentials', { token: reopenedToken })).json.data).toHaveLength(1)
  })
})
