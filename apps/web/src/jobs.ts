// In-memory record of the long data operations (backup, restore, delete): one runs at a time, the UI polls its
// progress, and a failure keeps the same { code, message, hint, retryable } shape as other API errors.
import { randomUUID } from 'node:crypto'
import { errorBodyOf, HttpError, type ErrorBody } from './errors.ts'

export type JobKind = 'backup' | 'restore' | 'delete'
export type JobState = 'running' | 'ready' | 'done' | 'failed'

export interface JobProgress {
  percent: number
  bytes_done: number
  bytes_total: number
  files_done: number
  files_total: number
}

export interface Job {
  id: string
  kind: JobKind
  state: JobState
  phase: string
  progress: JobProgress
  started_at: string
  finished_at: string | null
  result: any
  error: ErrorBody | null
}

export interface JobPatch {
  phase?: string
  percent?: number
  bytes_done?: number
  bytes_total?: number
  files_done?: number
  files_total?: number
}

export type JobUpdate = (patch: JobPatch) => void
export type JobWork = (update: JobUpdate) => Promise<any>

const MAX_JOBS = 50

export function createJobCenter() {
  const jobs = new Map<string, Job>()
  let running: Job | null = null

  const snapshot = (job: Job): Job => JSON.parse(JSON.stringify(job)) as Job

  function trim(): void {
    while (jobs.size > MAX_JOBS) {
      const oldest = [...jobs.values()].filter((job) => job.state !== 'running').sort((a, b) => a.started_at.localeCompare(b.started_at))[0]
      if (!oldest) break
      jobs.delete(oldest.id)
    }
  }

  function active(): Job | null {
    return running ? snapshot(running) : null
  }

  function assertIdle(): void {
    if (!running) return
    throw new HttpError(409, 'data_op_in_progress', `A ${running.kind} is already running. Wait for it to finish, then try again.`, { retryable: true })
  }

  function start(kind: JobKind, work: JobWork): Job {
    assertIdle()
    const job: Job = {
      id: randomUUID(),
      kind,
      state: 'running',
      phase: kind === 'backup' ? 'snapshot' : kind === 'restore' ? 'extract' : 'wipe',
      progress: { percent: 0, bytes_done: 0, bytes_total: 0, files_done: 0, files_total: 0 },
      started_at: new Date().toISOString(),
      finished_at: null,
      result: null,
      error: null,
    }
    jobs.set(job.id, job)
    running = job
    trim()

    const update: JobUpdate = (patch) => {
      if (job.state !== 'running') return
      if (patch.phase) job.phase = patch.phase
      const progress = job.progress
      if (typeof patch.percent === 'number') progress.percent = Math.max(0, Math.min(100, Math.round(patch.percent)))
      for (const key of ['bytes_done', 'bytes_total', 'files_done', 'files_total'] as const) {
        if (typeof patch[key] === 'number') progress[key] = patch[key] as number
      }
    }

    setImmediate(() => {
      void (async () => {
        try {
          const result = await work(update)
          job.result = result ?? null
          job.state = kind === 'backup' ? 'ready' : 'done'
          job.phase = 'done'
          job.progress.percent = 100
          if (job.progress.bytes_total > 0) job.progress.bytes_done = job.progress.bytes_total
        } catch (error) {
          job.error = errorBodyOf(error)
          job.state = 'failed'
        } finally {
          job.finished_at = new Date().toISOString()
          running = null
        }
      })()
    })
    return snapshot(job)
  }

  function get(id: string): Job | null {
    const job = jobs.get(id)
    return job ? snapshot(job) : null
  }

  function list(): Job[] {
    return [...jobs.values()].sort((a, b) => b.started_at.localeCompare(a.started_at) || b.id.localeCompare(a.id)).map(snapshot)
  }

  return { active, assertIdle, start, get, list }
}

export type JobCenter = ReturnType<typeof createJobCenter>
