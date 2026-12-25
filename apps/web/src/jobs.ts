// The data-management job center (backup, restore, delete): one runs at a time, the UI polls its progress, and a
// failure keeps the same { code, message, hint, retryable } shape as other API errors. Every job lives in the `jobs`
// table: the in-memory record is the freshest read while this process runs, and the table is what a restart sees.
import type { DatabaseSync } from 'node:sqlite'
import {
  DATA_JOB_KINDS, KEEP_JOBS, activeJob, getJob, listJobs, newJob, saveJob, trimJobs,
  type Job, type JobError, type JobKind, type JobProgress, type JobState,
} from '../../companion/merged/shell/src/api/jobs.ts'
import { errorBodyOf, HttpError } from './errors.ts'

export type { Job, JobError, JobKind, JobProgress, JobState }

export type DataJobKind = 'backup' | 'restore' | 'delete'
const DATA_KINDS = DATA_JOB_KINDS as readonly DataJobKind[]

export interface JobPatch {
  phase?: string
  percent?: number
  bytes_done?: number
  bytes_total?: number
  files_done?: number
  files_total?: number
}

export type JobUpdate = (patch: JobPatch) => void
export type JobWork = (update: JobUpdate) => Promise<unknown>

/** Progress is written at most this often; phase changes and the terminal state are always written at once. */
const PROGRESS_EVERY_MS = 250

const zero = (): JobProgress => ({ percent: 0, bytes_done: 0, bytes_total: 0, files_done: 0, files_total: 0 })
const snapshot = (job: Job): Job => JSON.parse(JSON.stringify(job)) as Job
const isDataKind = (kind: JobKind): boolean => (DATA_KINDS as readonly JobKind[]).includes(kind)

export function createJobCenter(db: () => DatabaseSync) {
  const jobs = new Map<string, Job>()
  let running: Job | null = null

  function load(): void {
    jobs.clear()
    for (const job of listJobs(db(), { kinds: DATA_KINDS })) jobs.set(job.id, job)
    if (running) jobs.set(running.id, running)
  }

  function persist(job: Job): void {
    saveJob(db(), job)
  }

  function trim(): void {
    try { trimJobs(db(), KEEP_JOBS) } catch { /* pruning is best effort */ }
    while (jobs.size > KEEP_JOBS) {
      const oldest = [...jobs.values()].filter((job) => job.state !== 'running').sort((a, b) => a.started_at.localeCompare(b.started_at) || a.id.localeCompare(b.id))[0]
      if (!oldest) break
      jobs.delete(oldest.id)
    }
  }

  function active(): Job | null {
    if (running) return snapshot(running)
    const row = activeJob(db(), DATA_KINDS)
    return row ? snapshot(row) : null
  }

  function assertIdle(): void {
    const current = active()
    if (!current) return
    throw new HttpError(409, 'data_op_in_progress', `A ${current.kind} is already running. Wait for it to finish, then try again.`, { retryable: true })
  }

  function start(kind: DataJobKind, work: JobWork, detail: Record<string, unknown> | null = null): Job {
    assertIdle()
    const job = newJob(kind, kind === 'backup' ? 'snapshot' : kind === 'restore' ? 'extract' : 'wipe', { progress: zero(), detail })
    jobs.set(job.id, job)
    running = job
    try {
      persist(job)
    } catch (error) {
      running = null
      jobs.delete(job.id)
      throw error
    }
    trim()

    let lastWrite = Date.now()
    let lastPhase = job.phase
    const update: JobUpdate = (patch) => {
      if (job.state !== 'running') return
      if (patch.phase) job.phase = patch.phase
      const progress = job.progress ?? (job.progress = zero())
      if (typeof patch.percent === 'number') progress.percent = Math.max(0, Math.min(100, Math.round(patch.percent)))
      for (const key of ['bytes_done', 'bytes_total', 'files_done', 'files_total'] as const) {
        if (typeof patch[key] === 'number') progress[key] = patch[key] as number
      }
      const now = Date.now()
      if (job.phase !== lastPhase || now - lastWrite >= PROGRESS_EVERY_MS) {
        lastPhase = job.phase
        lastWrite = now
        try { persist(job) } catch { /* the work keeps going; the terminal write retries the row */ }
      }
    }

    setImmediate(() => {
      void (async () => {
        try {
          const result = await work(update)
          job.result = result ?? null
          job.state = kind === 'backup' ? 'ready' : 'done'
          job.phase = 'done'
          const progress = job.progress ?? (job.progress = zero())
          progress.percent = 100
          if (progress.bytes_total > 0) progress.bytes_done = progress.bytes_total
        } catch (error) {
          job.error = errorBodyOf(error)
          job.state = 'failed'
        } finally {
          job.finished_at = new Date().toISOString()
          running = null
          try { persist(job) } catch { /* the in-memory record still answers until a restart */ }
          trim()
        }
      })()
    })
    return snapshot(job)
  }

  function get(id: string): Job | null {
    const live = jobs.get(id)
    if (live) return snapshot(live)
    const row = getJob(db(), id)
    if (!row || !isDataKind(row.kind)) return null
    return snapshot(row)
  }

  function list(): Job[] {
    return [...jobs.values()].sort((a, b) => b.started_at.localeCompare(a.started_at) || b.id.localeCompare(a.id)).map(snapshot)
  }

  /** Reload from the database after it was replaced (restore) or wiped (delete); the live operation stays visible. */
  function reload(): void {
    load()
    trim()
  }

  load()

  return { active, assertIdle, start, get, list, reload }
}

export type JobCenter = ReturnType<typeof createJobCenter>
