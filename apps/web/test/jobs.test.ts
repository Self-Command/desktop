// DEV-127: durable job records (schema v3) — lesson writing and folder builds persist their state beside the
// backup/restore/delete jobs; after a restart a job that was running reads as interrupted with a reason and a retry,
// finished jobs keep their results, and backup / restore / delete stay consistent with the jobs table.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { unzipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { SCHEMA_VERSION } from '../../companion/merged/shell/src/api/store.ts'
import { newJob, saveJob } from '../../companion/merged/shell/src/api/jobs.ts'
import { fakeProvider, inPieces, type FakeReply } from '../../companion/test/fake-provider.ts'
import { call, KEY, login, parseEvents, startHost, type Running } from './helpers.ts'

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

const REWRITE = { blocks: [{ type: 'analogy', payload: { markdown: 'A new mirror.', breaks_down_when: 'Never quite.' } }] }

const showcase = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'showcase', 'courses', 'ds-final')

/** Make delete-all fail inside its database transaction, after the file cleanup has run; the tables stay as they were. */
async function failDelete(h: Running, token: string): Promise<void> {
  h.host.api.store.db.exec(`
    CREATE TABLE injected_delete_failure (id INTEGER PRIMARY KEY);
    INSERT INTO injected_delete_failure (id) VALUES (1);
    CREATE TRIGGER injected_delete_failure_abort BEFORE DELETE ON injected_delete_failure
    BEGIN SELECT RAISE(ABORT, 'injected delete-all failure'); END;
  `)
  const started = await call(h.base, 'POST', '/api/data/delete', { token, body: { confirm: 'delete-all' } })
  expect(started.status, started.text).toBe(202)
  const failed = await waitDataJob(h.base, token, started.json.data.id)
  expect(failed.state).toBe('failed')
  expect(failed.error).toMatchObject({ code: 'delete_failed', retryable: true })
}

/** A folder build held open until `release()`; `started()` turns true once the build worker is entered. */
function gatedBuild() {
  let release!: () => void
  let started = false
  const gate = new Promise<void>((resolve) => { release = resolve })
  return {
    started: () => started,
    release: () => release(),
    build: async () => {
      started = true
      await gate
      return { course: showcase }
    },
  }
}

/** A server import root with one readable file, named `notes`. */
function folderRoot(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(root)
  mkdirSync(join(root, 'notes'), { recursive: true })
  writeFileSync(join(root, 'notes', 'lecture.md'), '# Lecture\n\nContent.\n')
  return root
}

/** Pick the `notes` server folder and start asking the chat to build a course from it; the SSE call stays in flight. */
async function startFolderBuild(h: Running, token: string): Promise<{ reply: ReturnType<typeof call> }> {
  const picked = await api(h, token, 'POST', '/api/companion/folders/pick', { path: 'notes' })
  expect(picked.status, picked.text).toBe(200)
  expect(picked.json.data).toMatchObject({ title: 'notes', source: 'server' })
  const reply = call(h.base, 'POST', '/api/companion/ask', {
    token,
    headers: { accept: 'text/event-stream' },
    body: { message: 'Get me ready', scope: 'everything', context: { kind: 'everything' }, attachments: [{ kind: 'moodle', label: picked.json.data.title, subject_id: picked.json.data.id }] },
  })
  return { reply }
}

async function waitForBuildJob(h: Running, token: string): Promise<void> {
  await waitFor(async () => (await api(h, token, 'GET', '/api/jobs?kind=folder.build')).json.data.some((j: any) => j.state === 'running'), 'the folder build job to be running')
}

function replyFor(lesson: () => FakeReply, rewrite: () => FakeReply = () => ({ pieces: [JSON.stringify(REWRITE)] })) {
  return (body: any): FakeReply => {
    const system = String(body.messages?.[0]?.content ?? '')
    const user = String(body.messages?.at(-1)?.content ?? '')
    if (system.includes('You classify one lesson')) return { pieces: [JSON.stringify({ archetype: 'conceptual' })] }
    if (system.includes('You check one answer') || system.includes('higher_order') || system.includes('one question that asks more')) return { pieces: [JSON.stringify({ assessments: [] })] }
    if (user.includes('THE PART TO REWRITE')) return rewrite()
    if (user.includes('ARCHETYPE:')) return lesson()
    return { pieces: ['Ok.'] }
  }
}

async function start(overrides: { lesson?: () => FakeReply; rewrite?: () => FakeReply; host?: Parameters<typeof startHost>[0] } = {}) {
  const provider = await fakeProvider(replyFor(overrides.lesson ?? (() => ({ pieces: inPieces(JSON.stringify(LESSON), 200) })), overrides.rewrite))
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

async function waitFor(check: () => Promise<boolean>, what: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (await check()) return
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 15))
  }
}

/** Whether any file under the data root (except the local log and the ignored folders) still holds this text. */
function dataFilesContain(dataDir: string, marker: string, skip: string[] = []): boolean {
  const logs = join(dataDir, 'logs')
  const visit = (at: string): boolean => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name)
      if (path === logs || skip.some((prefix) => path === prefix || path.startsWith(prefix))) continue
      if (entry.isDirectory()) { if (visit(path)) return true; continue }
      if (entry.isFile() && readFileSync(path).includes(Buffer.from(marker))) return true
    }
    return false
  }
  return visit(dataDir)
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
    expect(failedJob.phase).toBe('generating')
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

  it('records a block rewrite as done, and a failed rewrite keeps its rewriting phase', async () => {
    let fail = false
    const { h, token } = await start({ rewrite: () => (fail ? { status: 500, error: 'rewriter down' } : { pieces: inPieces(JSON.stringify(REWRITE), 80) }) })
    await seedCourse(h, token)
    const bridge = await startLesson(h, token, 'Topic A')
    await api(h, token, 'POST', `/api/courses/${bridge.course_id}/expand`, { node_ids: [bridge.node_id] })
    await h.host.api.settled()
    const node = (await api(h, token, 'GET', `/api/nodes/${bridge.node_id}`)).json.data
    const block = node.blocks.find((b: any) => b.type === 'analogy')
    expect(block).toBeTruthy()

    const rewritten = await api(h, token, 'POST', `/api/nodes/${bridge.node_id}/blocks/${block.id}/rewrite`, { instruction: 'tighter' })
    expect(rewritten.status, rewritten.text).toBe(202)
    await h.host.api.settled()
    const done = (await api(h, token, 'GET', '/api/jobs?kind=block.rewrite')).json.data[0]
    expect(done).toMatchObject({ state: 'done', phase: 'done', result: { node_id: bridge.node_id, block_id: block.id } })
    expect(done.detail).toMatchObject({ course_id: bridge.course_id, node_id: bridge.node_id, block_id: block.id, instruction: 'tighter' })
    expect((await api(h, token, 'GET', `/api/nodes/${bridge.node_id}`)).json.data.blocks.find((b: any) => b.id === block.id).payload.markdown).toBe('A new mirror.')

    fail = true
    const again = await api(h, token, 'POST', `/api/nodes/${bridge.node_id}/blocks/${block.id}/rewrite`, { instruction: 'again' })
    expect(again.status, again.text).toBe(202)
    await h.host.api.settled()
    const failed = (await api(h, token, 'GET', '/api/jobs?kind=block.rewrite&state=failed')).json.data[0]
    expect(failed).toMatchObject({ state: 'failed', phase: 'rewriting', detail: { node_id: bridge.node_id, block_id: block.id, instruction: 'again' } })
    expect(failed.error).toMatchObject({ code: 'rewrite_failed', retryable: true })
    // The previous content stayed.
    expect((await api(h, token, 'GET', `/api/nodes/${bridge.node_id}`)).json.data.blocks.find((b: any) => b.id === block.id).payload.markdown).toBe('A new mirror.')
  }, 60_000)
})

describe('retention', () => {
  it('keeps the jobs table at 50 finished rows, writer jobs included', async () => {
    const { h, token } = await start()
    const insert = h.host.api.store.db.prepare(`INSERT INTO jobs (id, kind, state, phase, progress, started_at, finished_at, result, error, detail) VALUES (?, 'lesson.generate', 'done', 'done', NULL, ?, ?, NULL, NULL, NULL)`)
    for (let i = 0; i < 60; i += 1) {
      const stamp = String(i % 60).padStart(2, '0')
      insert.run(crypto.randomUUID(), `2026-01-01T00:00:${stamp}.000Z`, `2026-01-01T00:01:${stamp}.000Z`)
    }
    expect((h.host.api.store.db.prepare('SELECT count(*) AS n FROM jobs').get() as { n: number }).n).toBe(60)

    await seedCourse(h, token)
    const bridge = await startLesson(h, token, 'Topic A')
    expect((await api(h, token, 'POST', `/api/courses/${bridge.course_id}/expand`, { node_ids: [bridge.node_id] })).status).toBe(202)
    await h.host.api.settled()

    // The writer's terminal update trims the table itself, without the data job center doing anything.
    expect((h.host.api.store.db.prepare('SELECT count(*) AS n FROM jobs').get() as { n: number }).n).toBe(50)
    expect((await api(h, token, 'GET', '/api/jobs?limit=1')).json.data[0]).toMatchObject({ kind: 'lesson.generate', state: 'done' })
    expect((await api(h, token, 'GET', '/api/jobs')).json.data).toHaveLength(50)
  }, 60_000)
})

describe('delete and restore races with in-flight work', () => {
  it('delete-all leaves only the delete job when a lesson write finishes after the wipe', async () => {
    // A slow stream keeps the lesson write in flight while delete-all runs.
    const pieces = inPieces(JSON.stringify(LESSON), 40)
    const { h, token } = await start({ lesson: () => ({ pieces, delayMs: 100 }) })
    await seedCourse(h, token)
    const bridge = await startLesson(h, token, 'Topic A')
    const expanded = await api(h, token, 'POST', `/api/courses/${bridge.course_id}/expand`, { node_ids: [bridge.node_id], instruction: 'secret topic note' })
    expect(expanded.status, expanded.text).toBe(202)
    await waitFor(async () => (await api(h, token, 'GET', '/api/jobs?state=running')).json.data.some((j: any) => j.kind === 'lesson.generate'), 'the lesson job to be running')
    const lessonJob = (await api(h, token, 'GET', '/api/jobs?state=running')).json.data.find((j: any) => j.kind === 'lesson.generate')

    const started = await call(h.base, 'POST', '/api/data/delete', { token, body: { confirm: 'delete-all' } })
    expect(started.status, started.text).toBe(202)
    const deleted = await waitDataJob(h.base, token, started.json.data.id)
    expect(deleted.state).toBe('done')

    // The writer finishes its model call after the wipe: it must write nothing back.
    await h.host.api.settled()
    expect((await api(h, token, 'GET', '/api/jobs')).json.data.map((j: any) => j.id)).toEqual([deleted.id])
    const db = h.host.api.store.db
    expect((db.prepare('SELECT count(*) AS n FROM jobs').get() as { n: number }).n).toBe(1)
    expect((db.prepare('SELECT count(*) AS n FROM records').get() as { n: number }).n).toBe(0)
    expect((db.prepare('SELECT count(*) AS n FROM rows').get() as { n: number }).n).toBe(0)
    expect((await api(h, token, 'GET', `/api/jobs/${lessonJob.id}`)).status).toBe(404)
    // The deleted lesson's instruction did not come back into any file under the data root.
    expect(dataFilesContain(h.dataDir, 'secret topic note')).toBe(false)
  }, 60_000)

  // DEV-139: delete-all marks in-flight work stale only when its wipe commits. A delete that fails with the tables
  // intact leaves the writer live, so it finishes its job and its node normally instead of sticking mid-flight.
  it('DEV-139: a delete-all that fails midway leaves no in-flight writer job running and no node generating', async () => {
    const pieces = inPieces(JSON.stringify(LESSON), 40)
    const { h, token, provider } = await start({ lesson: () => ({ pieces, delayMs: 100 }) })
    await seedCourse(h, token)
    const bridge = await startLesson(h, token, 'Topic A')
    const expanded = await api(h, token, 'POST', `/api/courses/${bridge.course_id}/expand`, { node_ids: [bridge.node_id] })
    expect(expanded.status, expanded.text).toBe(202)
    // Wait until the writer is streaming its lesson, so the delete runs while the write is in flight.
    await waitFor(async () => provider.requests.some((r: any) => r.body?.stream === true), 'the lesson model call to start')
    const lessonJob = (await api(h, token, 'GET', '/api/jobs?state=running')).json.data.find((j: any) => j.kind === 'lesson.generate')
    expect(lessonJob).toMatchObject({ state: 'running', phase: 'generating' })
    expect((await api(h, token, 'GET', `/api/nodes/${bridge.node_id}`)).json.data.status).toBe('generating')

    await failDelete(h, token)

    // The writer finishes its model call after the failed delete. Neither its job nor its lesson may stay mid-flight.
    await h.host.api.settled()
    expect((await api(h, token, 'GET', '/api/jobs?state=running')).json.data).toEqual([])
    const stored = (await api(h, token, 'GET', `/api/jobs/${lessonJob.id}`)).json.data
    expect(stored).toMatchObject({ state: 'done', phase: 'done', error: null })
    expect(stored.finished_at).toBeTruthy()
    const node = (await api(h, token, 'GET', `/api/nodes/${bridge.node_id}`)).json.data
    expect(node.status).toBe('ready')
    expect(node.writing_for).toBeNull()
    expect(node.blocks.length).toBeGreaterThan(0)
    // The failed delete kept the tables, so the lesson write was not a wipe and its records are still there.
    const db = h.host.api.store.db
    expect((db.prepare('SELECT count(*) AS n FROM records').get() as { n: number }).n).toBeGreaterThan(0)
  }, 60_000)

  it('DEV-139: a block rewrite in flight when delete-all fails finishes its job and its block', async () => {
    const { h, token, provider } = await start({ rewrite: () => ({ pieces: [JSON.stringify(REWRITE)], delayMs: 400 }) })
    await seedCourse(h, token)
    const bridge = await startLesson(h, token, 'Topic A')
    await api(h, token, 'POST', `/api/courses/${bridge.course_id}/expand`, { node_ids: [bridge.node_id] })
    await h.host.api.settled()
    const node = (await api(h, token, 'GET', `/api/nodes/${bridge.node_id}`)).json.data
    const block = node.blocks.find((b: any) => b.type === 'analogy')
    expect(block).toBeTruthy()

    const rewritten = await api(h, token, 'POST', `/api/nodes/${bridge.node_id}/blocks/${block.id}/rewrite`, { instruction: 'tighter' })
    expect(rewritten.status, rewritten.text).toBe(202)
    // Wait until the rewrite's model call is in flight, so the delete runs while the rewrite is waiting on it.
    await waitFor(async () => provider.requests.some((r: any) => String(r.body?.messages?.at(-1)?.content ?? '').includes('THE PART TO REWRITE')), 'the rewrite model call to start')
    expect((await api(h, token, 'GET', '/api/jobs?state=running')).json.data.some((j: any) => j.kind === 'block.rewrite')).toBe(true)
    expect((await api(h, token, 'GET', `/api/nodes/${bridge.node_id}`)).json.data.blocks.find((b: any) => b.id === block.id).rewriting).toBe(true)

    await failDelete(h, token)
    await h.host.api.settled()

    expect((await api(h, token, 'GET', '/api/jobs?state=running')).json.data).toEqual([])
    const stored = (await api(h, token, 'GET', '/api/jobs?kind=block.rewrite')).json.data[0]
    expect(stored).toMatchObject({ state: 'done', phase: 'done', result: { node_id: bridge.node_id, block_id: block.id } })
    expect(stored.finished_at).toBeTruthy()
    const after = (await api(h, token, 'GET', `/api/nodes/${bridge.node_id}`)).json.data
    const updated = after.blocks.find((b: any) => b.id === block.id)
    expect(updated.rewriting).toBe(false)
    expect(updated.payload.markdown).toBe('A new mirror.')
    expect(after.status).toBe('ready')
  }, 60_000)

  it('DEV-139: a folder build in flight when delete-all fails finishes its job and imports the course', async () => {
    const build = gatedBuild()
    const { h, token } = await start({ host: { importRoot: folderRoot('bm-delete-fail-folder-'), folders: { build: build.build } } })
    try {
      const { reply } = await startFolderBuild(h, token)
      await waitFor(async () => build.started(), 'the folder build to start')
      await waitForBuildJob(h, token)

      await failDelete(h, token)
      build.release()
      const answer = await reply
      expect(answer.status, answer.text.slice(0, 200)).toBe(200)
      const done = parseEvents(answer.text).find((e) => e.event === 'done')
      expect(done?.data.message.text).toContain('lessons from 5 files')

      expect((await api(h, token, 'GET', '/api/jobs?state=running')).json.data).toEqual([])
      const stored = (await api(h, token, 'GET', '/api/jobs?kind=folder.build')).json.data[0]
      expect(stored).toMatchObject({ state: 'done', phase: 'done', detail: { origin: 'server' } })
      expect(stored.finished_at).toBeTruthy()
      expect(typeof stored.result.course_id).toBe('number')
      expect((h.host.api.store.db.prepare('SELECT count(*) AS n FROM records').get() as { n: number }).n).toBeGreaterThan(0)
    } finally {
      build.release()
    }
  }, 60_000)

  it('DEV-139: a delete-all that fails after the tables were cleared still leaves in-flight work writing nothing', async () => {
    const build = gatedBuild()
    const { h, token } = await start({ host: { importRoot: folderRoot('bm-delete-wiped-folder-'), faults: { deleteAfterWipe: true }, folders: { build: build.build } } })
    try {
      const { reply } = await startFolderBuild(h, token)
      await waitFor(async () => build.started(), 'the folder build to start')
      await waitForBuildJob(h, token)

      const started = await call(h.base, 'POST', '/api/data/delete', { token, body: { confirm: 'delete-all' } })
      expect(started.status, started.text).toBe(202)
      const failed = await waitDataJob(h.base, token, started.json.data.id)
      expect(failed.state).toBe('failed')
      expect(failed.error).toMatchObject({ code: 'delete_failed', retryable: true })

      build.release()
      const answer = await reply
      const done = parseEvents(answer.text).find((e) => e.event === 'done')
      expect(done?.data.message.text).toContain('cleared or restored')

      // The wipe committed before the failure: the build is stale and writes nothing into the empty database.
      const db = h.host.api.store.db
      expect((db.prepare('SELECT count(*) AS n FROM records').get() as { n: number }).n).toBe(0)
      expect((await api(h, token, 'GET', '/api/companion/subjects')).json.data).toEqual([])
      expect((await api(h, token, 'GET', '/api/jobs')).json.data.map((j: any) => j.id)).toEqual([failed.id])
      expect((await api(h, token, 'GET', '/api/jobs?state=running')).json.data).toEqual([])
    } finally {
      build.release()
    }
  }, 60_000)

  it('restore leaves no trace of a lesson write that was in flight when the database was swapped', async () => {
    let slow = false
    const slowPieces = inPieces(JSON.stringify(LESSON), 40)
    const { h, token } = await start({ lesson: () => (slow ? { pieces: slowPieces, delayMs: 100 } : { pieces: inPieces(JSON.stringify(LESSON), 200) }) })
    await seedCourse(h, token)
    const bridgeA = await startLesson(h, token, 'Topic A')
    await api(h, token, 'POST', `/api/courses/${bridgeA.course_id}/expand`, { node_ids: [bridgeA.node_id] })
    await h.host.api.settled()
    const jobA = (await api(h, token, 'GET', '/api/jobs?kind=lesson.generate')).json.data[0]
    const backup = (await call(h.base, 'POST', '/api/data/backup', { token, body: {} })).json.data
    const backupDone = await waitDataJob(h.base, token, backup.id)
    expect(backupDone.state).toBe('ready')

    // A slow lesson write starts after the backup, then the backup is restored while it is still writing.
    slow = true
    const bridgeB = await startLesson(h, token, 'Topic B')
    const oldApi = h.host.api
    const expanded = await api(h, token, 'POST', `/api/courses/${bridgeB.course_id}/expand`, { node_ids: [bridgeB.node_id], instruction: 'must not come back' })
    expect(expanded.status, expanded.text).toBe(202)
    await waitFor(async () => (await api(h, token, 'GET', '/api/jobs?state=running')).json.data.some((j: any) => j.kind === 'lesson.generate'), 'the lesson job to be running')
    const racingJob = (await api(h, token, 'GET', '/api/jobs?state=running')).json.data.find((j: any) => j.kind === 'lesson.generate')
    expect(racingJob.detail.instruction).toBe('must not come back')

    const started = await call(h.base, 'POST', '/api/data/restore', { token, body: { backup_id: backupDone.result.backup_id } })
    expect(started.status, started.text).toBe(202)
    const restored = await waitDataJob(h.base, token, started.json.data.id)
    expect(restored.state).toBe('done')

    // The old writer finishes its model call after the swap; nothing it did reached the restored database.
    await oldApi.settled()
    const after = (await api(h, token, 'GET', '/api/jobs')).json.data
    expect(after.map((j: any) => j.id).sort()).toEqual([jobA.id, restored.id].sort())
    expect((await api(h, token, 'GET', `/api/jobs/${racingJob.id}`)).status).toBe(404)
    const nodeB = (await api(h, token, 'GET', `/api/nodes/${bridgeB.node_id}`)).json.data
    expect(nodeB.status).toBe('stub')
    expect(nodeB.blocks).toEqual([])
    // Nothing in the live data root (the pre-restore snapshot under backups/ is the rollback copy, not live data).
    expect(dataFilesContain(h.dataDir, 'must not come back', [join(h.dataDir, 'backups')])).toBe(false)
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
