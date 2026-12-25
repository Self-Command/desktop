// DEV-127: durable job records (schema v3) — lesson writing and folder builds persist their state beside the
// backup/restore/delete jobs; after a restart a job that was running reads as interrupted with a reason and a retry,
// finished jobs keep their results, and backup / restore / delete stay consistent with the jobs table.
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { unzipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { SCHEMA_VERSION } from '../../companion/merged/shell/src/api/store.ts'
import { newJob, saveJob } from '../../companion/merged/shell/src/api/jobs.ts'
import { fakeProvider, inPieces, type FakeReply } from '../../companion/test/fake-provider.ts'
import { call, KEY, login, startHost, type Running } from './helpers.ts'

const running: Running[] = []
const providers: { close(): Promise<unknown> }[] = []
const tempDirs: string[] = []
afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
  while (providers.length) await providers.pop()!.close()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
}, 30_000)

const api = (h: Running, token: string, method: string, path: string, body?: unknown) => call(h.base, method, path, { token, body })

const PROPOSAL = {
  title: 'Jobs Course', kind: 'self', summary: 'A course for the jobs test.',
  finish: { kind: 'none', label: null, date: null }, minutes_per_week: 90,
  units: [{ title: 'Unit 1', topics: [{ title: 'Topic A', summary: 'About topic A.' }, { title: 'Topic B', summary: 'About topic B.' }] }],
  deadlines: [],
}

const LESSON = {
  blocks: [
    { type: 'explainer', payload: { markdown: 'Essere pairs with verbs of motion.' } },
    { type: 'diagram', payload: { format: 'mermaid', source: 'flowchart TD\n  A[Verb] --> B[Essere]', caption: 'Which helper', alt_text: 'A verb splits into essere or avere' } },
    { type: 'analogy', payload: { markdown: 'Essere is a mirror.', breaks_down_when: 'Avere verbs do not mirror.' } },
  ],
}

function replyFor(lesson: () => FakeReply) {
  return (body: any): FakeReply => {
    const system = String(body.messages?.[0]?.content ?? '')
    const user = String(body.messages?.at(-1)?.content ?? '')
    if (system.includes('You classify one lesson')) return { pieces: [JSON.stringify({ archetype: 'conceptual' })] }
    if (system.includes('You check one answer') || system.includes('higher_order') || system.includes('one question that asks more')) return { pieces: [JSON.stringify({ assessments: [] })] }
    if (user.includes('ARCHETYPE:')) return lesson()
    return { pieces: ['Ok.'] }
  }
}

async function start(overrides: { lesson?: () => FakeReply; host?: Parameters<typeof startHost>[0] } = {}) {
  const provider = await fakeProvider(replyFor(overrides.lesson ?? (() => ({ pieces: inPieces(JSON.stringify(LESSON), 200) }))))
  providers.push(provider)
  const h = await startHost({ providerBaseUrl: provider.url, ...(overrides.host ?? {}) })
  running.push(h)
  const token = await login(h.base)
  const cred = await api(h, token, 'POST', '/api/credentials', { provider: 'deepseek', key: KEY })
  expect(cred.status, cred.text).toBe(201)
  return { h, token, provider }
}

async function restart(old: { h: Running; provider: { url: string } }) {
  await old.h.close()
  running.splice(running.indexOf(old.h), 1)
  const h = await startHost({ dir: old.h.dir, providerBaseUrl: old.provider.url })
  running.push(h)
  const token = await login(h.base)
  return { h, token }
}

async function seedCourse(h: Running, token: string) {
  const created = await api(h, token, 'POST', '/api/companion/courses', { proposal: PROPOSAL })
  expect(created.status, created.text).toBe(201)
  const topics = ((await api(h, token, 'GET', '/api/companion/topics')).json.data as any[]).filter((t) => t.subject_id === created.json.data.subject_id)
  return { subjectId: created.json.data.subject_id as string, topics }
}

async function startLesson(h: Running, token: string, title: string) {
  const topics = ((await api(h, token, 'GET', '/api/companion/topics')).json.data as any[])
  const topic = topics.find((t) => t.title === title)
  const bridge = await api(h, token, 'POST', `/api/companion/topics/${topic.id}/lesson`)
  expect(bridge.status, bridge.text).toBe(200)
  return bridge.json.data as { course_id: number; node_id: number }
}

async function waitDataJob(base: string, token: string, id: string, timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const res = await call(base, 'GET', `/api/data/jobs/${id}`, { token })
    expect(res.status, res.text).toBe(200)
    if (res.json.data.state !== 'running') return res.json.data
    if (Date.now() > deadline) throw new Error(`job ${id} did not finish in ${timeoutMs}ms`)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe('jobs schema v3 (expand-only)', () => {
  it('migrates a v2 database with a pre-migration snapshot, keeps its data and backfills no jobs', async () => {
    const { h, token } = await start()
    await api(h, token, 'POST', '/api/companion/subjects', { title: 'Before v3' })
    await h.close()
    running.splice(running.indexOf(h), 1)

    // The previous release's database: schema v2, no jobs table.
    const db = new DatabaseSync(join(h.dataDir, 'companion.db'))
    db.exec('DROP TABLE jobs; PRAGMA user_version = 2')
    db.close()

    const upgraded = await startHost({ dir: h.dir })
    running.push(upgraded)
    const token2 = await login(upgraded.base)

    expect(SCHEMA_VERSION).toBe(3)
    expect((await api(upgraded, token2, 'GET', '/api/data/status')).json.data).toMatchObject({ schema_version: 3 })
    expect((await api(upgraded, token2, 'GET', '/api/companion/subjects')).json.data.map((s: any) => s.title)).toContain('Before v3')
    expect((await api(upgraded, token2, 'GET', '/api/jobs')).json.data).toEqual([])

    const snapshots = readdirSync(join(upgraded.dataDir, 'backups')).filter((name) => /^pre-migration-v2-.*\.db$/.test(name))
    expect(snapshots).toHaveLength(1)
    const live = new DatabaseSync(join(upgraded.dataDir, 'companion.db'), { readOnly: true })
    try {
      expect(live.prepare('PRAGMA user_version').get()).toEqual({ user_version: 3 })
      expect(live.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'jobs'").get()).toBeTruthy()
    } finally { live.close() }
    // Rollback path: restoring the untouched v2 snapshot (revert the build, put the snapshot back) keeps the data.
    const rollback = new DatabaseSync(join(upgraded.dataDir, 'backups', snapshots[0]!), { readOnly: true })
    try {
      expect(rollback.prepare('PRAGMA user_version').get()).toEqual({ user_version: 2 })
      expect(rollback.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' })
    } finally { rollback.close() }
  })
})

describe('lesson writing jobs', () => {
  it('records a lesson generation from running to done, keeps its result across a restart and records a failure with retry', async () => {
    let fail = false
    const pieces = inPieces(JSON.stringify(LESSON), 100)
    const { h, token, provider } = await start({ lesson: () => (fail ? { status: 500, error: 'writer down' } : { pieces, delayMs: 40 }) })
    const { topics } = await seedCourse(h, token)
    const topicA = topics.find((t) => t.title === 'Topic A')
    const bridgeA = await api(h, token, 'POST', `/api/companion/topics/${topicA.id}/lesson`)
    const expandedA = await api(h, token, 'POST', `/api/courses/${bridgeA.json.data.course_id}/expand`, { node_ids: [bridgeA.json.data.node_id] })
    expect(expandedA.status, expandedA.text).toBe(202)

    // While the writer streams, the job is already readable and says what it is writing.
    const runningJob = (await api(h, token, 'GET', '/api/jobs?state=running')).json.data.find((j: any) => j.kind === 'lesson.generate')
    expect(runningJob, JSON.stringify((await api(h, token, 'GET', '/api/jobs')).json.data)).toBeTruthy()
    expect(runningJob).toMatchObject({
      state: 'running',
      detail: { course_id: bridgeA.json.data.course_id, node_id: bridgeA.json.data.node_id, title: expect.any(String), instruction: null },
    })

    await h.host.api.settled()
    const doneJob = (await api(h, token, 'GET', `/api/jobs/${runningJob.id}`)).json.data
    expect(doneJob).toMatchObject({ state: 'done', phase: 'done', error: null, result: { node_id: bridgeA.json.data.node_id, course_id: bridgeA.json.data.course_id } })
    expect(doneJob.result.blocks).toBeGreaterThanOrEqual(3)
    expect(doneJob.finished_at).toBeTruthy()

    // A failure keeps the reason and whether a retry can work; the retry writes a new job and leaves the first one failed.
    fail = true
    const topicB = topics.find((t) => t.title === 'Topic B')
    const bridgeB = await api(h, token, 'POST', `/api/companion/topics/${topicB.id}/lesson`)
    expect((await api(h, token, 'POST', `/api/courses/${bridgeB.json.data.course_id}/expand`, { node_ids: [bridgeB.json.data.node_id] })).status).toBe(202)
    await h.host.api.settled()
    const failedJob = (await api(h, token, 'GET', '/api/jobs?kind=lesson.generate&state=failed')).json.data.find((j: any) => j.detail?.node_id === bridgeB.json.data.node_id)
    expect(failedJob, 'a failed lesson write must leave a failed job').toBeTruthy()
    expect(failedJob.error).toMatchObject({ code: 'generation_failed', retryable: true })
    expect(failedJob.error.message).toBeTruthy()
    expect(failedJob.detail).toMatchObject({ course_id: bridgeB.json.data.course_id, node_id: bridgeB.json.data.node_id })
    expect(failedJob.finished_at).toBeTruthy()

    fail = false
    expect((await api(h, token, 'POST', `/api/courses/${bridgeB.json.data.course_id}/expand`, { node_ids: [bridgeB.json.data.node_id] })).status).toBe(202)
    await h.host.api.settled()
    const forB = (await api(h, token, 'GET', '/api/jobs?kind=lesson.generate')).json.data.filter((j: any) => j.detail?.node_id === bridgeB.json.data.node_id)
    expect(forB.map((j: any) => j.state).sort()).toEqual(['done', 'failed'])

    // Restart: completed jobs and their results are still readable, and the lesson itself is intact.
    const reopened = await restart({ h, provider })
    const afterA = (await api(reopened.h, reopened.token, 'GET', `/api/jobs/${doneJob.id}`)).json.data
    expect(afterA).toMatchObject({ id: doneJob.id, state: 'done', result: doneJob.result, error: null, detail: doneJob.detail })
    const nodeA = (await api(reopened.h, reopened.token, 'GET', `/api/nodes/${bridgeA.json.data.node_id}`)).json.data
    expect(nodeA.status).toBe('ready')
    expect(nodeA.blocks.length).toBeGreaterThanOrEqual(3)
  }, 60_000)
})

describe('restart honesty', () => {
  it('marks jobs left running as interrupted with a reason and retry hint, keeps the V1 reset, and lets the lesson retry succeed', async () => {
    const { h, token, provider } = await start()
    const { topics } = await seedCourse(h, token)
    const topicA = topics.find((t) => t.title === 'Topic A')
    const bridge = await api(h, token, 'POST', `/api/companion/topics/${topicA.id}/lesson`)
    const { course_id: courseId, node_id: nodeId } = bridge.json.data

    // A process that stopped mid-write: the lesson and its job were left saying "generating", and a backup was mid-files.
    const node = h.host.api.store.rec('node', nodeId)!
    h.host.api.store.save('node', { ...node, status: 'generating', writing_since: new Date().toISOString() })
    const lessonJob = newJob('lesson.generate', 'generating', { detail: { course_id: courseId, node_id: nodeId, title: node.title, instruction: null } })
    saveJob(h.host.api.store.db, lessonJob)
    const backupJob = newJob('backup', 'files', { progress: { percent: 40, bytes_done: 40, bytes_total: 100, files_done: 1, files_total: 3 }, detail: { include_secrets: false } })
    saveJob(h.host.api.store.db, backupJob)

    await h.close()
    running.splice(running.indexOf(h), 1)
    const reopened = await startHost({ dir: h.dir, providerBaseUrl: provider.url })
    running.push(reopened)
    const token2 = await login(reopened.base)

    const lessonAfter = (await api(reopened, token2, 'GET', `/api/jobs/${lessonJob.id}`)).json.data
    expect(lessonAfter).toMatchObject({ state: 'failed', phase: 'generating', detail: lessonJob.detail })
    expect(lessonAfter.error).toMatchObject({ code: 'interrupted', retryable: true })
    expect(lessonAfter.error.message).toMatch(/stopped before this lesson finished/)
    expect(lessonAfter.error.hint).toBeTruthy()
    expect(lessonAfter.finished_at).toBeTruthy()

    const backupAfter = (await api(reopened, token2, 'GET', `/api/jobs/${backupJob.id}`)).json.data
    expect(backupAfter).toMatchObject({ state: 'failed', phase: 'files', progress: { percent: 40 } })
    expect(backupAfter.error).toMatchObject({ code: 'interrupted', retryable: true })
    expect(backupAfter.error.message).toMatch(/stopped before the backup finished/)

    // The V1 reset still runs: the lesson goes back to waiting, not left spinning.
    const nodeAfter = (await api(reopened, token2, 'GET', `/api/nodes/${nodeId}`)).json.data
    expect(nodeAfter.status).toBe('stub')
    expect(nodeAfter.writing_for).toBeNull()

    // The data-operation view sees the interrupted backup but not the lesson job.
    expect((await api(reopened, token2, 'GET', '/api/data/status')).json.data.active_job).toBeNull()
    expect((await api(reopened, token2, 'GET', '/api/data/jobs')).json.data.map((j: any) => j.id)).toEqual([backupJob.id])
    expect((await api(reopened, token2, 'GET', `/api/data/jobs/${lessonJob.id}`)).status).toBe(404)

    // The interruption is in the acceptance log for whoever reads it at 3 a.m.
    const log = reopened.host.log.query({ kind: 'jobs' }).events
    expect(log.some((e) => e.action === 'interrupt' && e.outcome === 'ok' && Number(e.count) >= 2)).toBe(true)

    // Retry works; the interrupted record stays for the audit trail.
    const retried = await api(reopened, token2, 'POST', `/api/courses/${courseId}/expand`, { node_ids: [nodeId] })
    expect(retried.status, retried.text).toBe(202)
    await reopened.host.api.settled()
    expect((await api(reopened, token2, 'GET', `/api/nodes/${nodeId}`)).json.data.status).toBe('ready')
    const jobs = (await api(reopened, token2, 'GET', '/api/jobs?kind=lesson.generate')).json.data
    expect(jobs.map((j: any) => j.state).sort()).toEqual(['done', 'failed'])
  }, 60_000)
})

describe('backup, restore and delete', () => {
  it('backs up job history without the backup itself, restores it consistently, and clears it on delete', async () => {
    const { h, token } = await start()
    await seedCourse(h, token)
    // Lesson A is written before the backup.
    const bridgeA = await startLesson(h, token, 'Topic A')
    await api(h, token, 'POST', `/api/courses/${bridgeA.course_id}/expand`, { node_ids: [bridgeA.node_id] })
    await h.host.api.settled()
    const jobA = (await api(h, token, 'GET', '/api/jobs?kind=lesson.generate')).json.data[0]
    expect(jobA.state).toBe('done')

    const backup = (await call(h.base, 'POST', '/api/data/backup', { token, body: {} })).json.data
    const backupDone = await waitDataJob(h.base, token, backup.id)
    expect(backupDone.state).toBe('ready')

    // The archive's jobs table holds the finished lesson job and not the backup job that is writing the archive.
    const zip = unzipSync(new Uint8Array(await (await fetch(`${h.base}/api/data/backups/${encodeURIComponent(backupDone.result.backup_id)}/download`, { headers: { authorization: `Bearer ${token}` } })).arrayBuffer()))
    const dir = mkdtempSync(join(tmpdir(), 'bm-jobs-archive-'))
    tempDirs.push(dir)
    const archivePath = join(dir, 'companion.db')
    writeFileSync(archivePath, zip['companion.db']!)
    const archive = new DatabaseSync(archivePath, { readOnly: true })
    try {
      const rows = archive.prepare('SELECT id, kind, state FROM jobs').all() as { id: string; kind: string; state: string }[]
      expect(rows).toEqual([{ id: jobA.id, kind: 'lesson.generate', state: 'done' }])
    } finally { archive.close() }

    // Lesson B is written after the backup: neither its job nor its lesson survives a restore to that point.
    const bridgeB = await startLesson(h, token, 'Topic B')
    await api(h, token, 'POST', `/api/courses/${bridgeB.course_id}/expand`, { node_ids: [bridgeB.node_id] })
    await h.host.api.settled()
    const jobB = (await api(h, token, 'GET', '/api/jobs?kind=lesson.generate')).json.data.find((j: any) => j.detail?.node_id === bridgeB.node_id)
    expect(jobB.state).toBe('done')

    const restoreStart = await call(h.base, 'POST', '/api/data/restore', { token, body: { backup_id: backupDone.result.backup_id } })
    expect(restoreStart.status, restoreStart.text).toBe(202)
    const restored = await waitDataJob(h.base, token, restoreStart.json.data.id)
    expect(restored.state).toBe('done')
    const afterRestore = (await api(h, token, 'GET', '/api/jobs')).json.data
    expect(afterRestore.map((j: any) => j.id).sort()).toEqual([jobA.id, restored.id].sort())
    expect(afterRestore.find((j: any) => j.id === jobA.id)).toMatchObject({ state: 'done', result: jobA.result, detail: jobA.detail })
    expect(afterRestore.find((j: any) => j.id === restored.id)).toMatchObject({ kind: 'restore', state: 'done' })
    expect((await api(h, token, 'GET', `/api/jobs/${jobB.id}`)).status).toBe(404)
    const nodeB = (await api(h, token, 'GET', `/api/nodes/${bridgeB.node_id}`)).json.data
    expect(nodeB.status).toBe('stub')
    expect(nodeB.blocks).toEqual([])

    // Delete all data wipes the jobs table; the completed delete job is the one record left.
    const deleteStart = await call(h.base, 'POST', '/api/data/delete', { token, body: { confirm: 'delete-all' } })
    expect(deleteStart.status, deleteStart.text).toBe(202)
    const deleted = await waitDataJob(h.base, token, deleteStart.json.data.id)
    expect(deleted.state).toBe('done')
    const afterDelete = (await api(h, token, 'GET', '/api/jobs')).json.data
    expect(afterDelete.map((j: any) => j.id)).toEqual([deleted.id])
    expect(afterDelete[0]).toMatchObject({ kind: 'delete', state: 'done' })
    expect((await api(h, token, 'GET', `/api/jobs/${jobA.id}`)).status).toBe(404)
    expect((await api(h, token, 'GET', '/api/data/jobs')).json.data.map((j: any) => j.id)).toEqual([deleted.id])
  }, 60_000)

  it('marks a job that was running at backup time as interrupted once that backup is restored', async () => {
    const { h, token } = await start()
    const atBackup = newJob('lesson.generate', 'generating', { detail: { course_id: 1, node_id: 2, title: 'Was writing' } })
    saveJob(h.host.api.store.db, atBackup)

    const backup = (await call(h.base, 'POST', '/api/data/backup', { token, body: {} })).json.data
    const backupDone = await waitDataJob(h.base, token, backup.id)
    expect(backupDone.state).toBe('ready')

    const restoreStart = await call(h.base, 'POST', '/api/data/restore', { token, body: { backup_id: backupDone.result.backup_id } })
    expect(restoreStart.status, restoreStart.text).toBe(202)
    const restored = await waitDataJob(h.base, token, restoreStart.json.data.id)
    expect(restored.state).toBe('done')

    const after = (await api(h, token, 'GET', `/api/jobs/${atBackup.id}`)).json.data
    expect(after).toMatchObject({ state: 'failed', phase: 'generating', detail: atBackup.detail })
    expect(after.error).toMatchObject({ code: 'interrupted', retryable: true })
    expect(after.finished_at).toBeTruthy()
    expect((await api(h, token, 'GET', '/api/jobs')).json.data.filter((j: any) => j.state === 'running')).toEqual([])
  }, 60_000)
})

describe('/api/jobs guards', () => {
  it('requires a session, validates filters and answers 404 for an unknown job', async () => {
    const { h, token } = await start()
    for (const path of ['/api/jobs', '/api/jobs/00000000-0000-4000-8000-000000000000']) {
      const res = await call(h.base, 'GET', path)
      expect(res.status, path).toBe(401)
    }
    expect((await call(h.base, 'POST', '/api/jobs', { token, body: {} })).status).toBe(405)
    expect((await call(h.base, 'GET', '/api/jobs?kind=nope', { token })).status).toBe(422)
    expect((await call(h.base, 'GET', '/api/jobs?state=nope', { token })).status).toBe(422)
    expect((await call(h.base, 'GET', '/api/jobs?limit=0', { token })).status).toBe(422)
    expect((await call(h.base, 'GET', '/api/jobs?limit=abc', { token })).status).toBe(422)
    const missing = await call(h.base, 'GET', '/api/jobs/00000000-0000-4000-8000-000000000000', { token })
    expect(missing.status).toBe(404)
    expect(missing.json.code).toBe('job_not_found')
  })
})
