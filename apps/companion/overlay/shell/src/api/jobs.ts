// Long-running operations (lesson writing, folder builds, backup/restore/delete): one row per job, written as it
// changes. The worker that owns a job keeps it in memory while it runs; after a restart the table is the truth, so a
// job that was running can be reported as stopped, with why and how to retry, instead of disappearing.
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

export type JobKind = 'backup' | 'restore' | 'delete' | 'lesson.generate' | 'lesson.regenerate' | 'block.rewrite' | 'folder.build'
export type JobState = 'running' | 'ready' | 'done' | 'failed'

export interface JobProgress {
  percent: number
  bytes_done: number
  bytes_total: number
  files_done: number
  files_total: number
}

/** The { code, message, hint?, retryable } shape every other error in the API uses. */
export interface JobError {
  code: string
  message: string
  hint?: string
  retryable: boolean
}

export interface Job {
  id: string
  kind: JobKind
  state: JobState
  phase: string
  progress: JobProgress | null
  started_at: string
  finished_at: string | null
  result: unknown
  error: JobError | null
  /** What the job worked on, so a reader can link to it or retry it: ids, titles, instructions. */
  detail: Record<string, unknown> | null
}

export const JOB_KINDS: readonly JobKind[] = ['backup', 'restore', 'delete', 'lesson.generate', 'lesson.regenerate', 'block.rewrite', 'folder.build']
export const JOB_STATES: readonly JobState[] = ['running', 'ready', 'done', 'failed']
export const DATA_JOB_KINDS: readonly JobKind[] = ['backup', 'restore', 'delete']
/** How many finished jobs are kept in the table; running ones are never trimmed. Enforced on every finished save. */
export const KEEP_JOBS = 50

interface JobRow {
  id: string
  kind: string
  state: string
  phase: string
  progress: string | null
  started_at: string
  finished_at: string | null
  result: string | null
  error: string | null
  detail: string | null
}

const text = (value: unknown): string | null => (value === null || value === undefined ? null : JSON.stringify(value))
const parse = <T>(value: string | null): T | null => {
  if (value === null) return null
  try { return JSON.parse(value) as T } catch { return null }
}

function wire(row: JobRow): Job {
  return {
    id: row.id,
    kind: row.kind as JobKind,
    state: row.state as JobState,
    phase: row.phase,
    progress: parse<JobProgress>(row.progress),
    started_at: row.started_at,
    finished_at: row.finished_at,
    result: parse<unknown>(row.result),
    error: parse<JobError>(row.error),
    detail: parse<Record<string, unknown>>(row.detail),
  }
}

/** A job as it starts: running, with no result or error yet. */
export function newJob(kind: JobKind, phase: string, opts: { detail?: Record<string, unknown> | null; progress?: JobProgress | null; id?: string; started_at?: string } = {}): Job {
  return {
    id: opts.id ?? randomUUID(),
    kind,
    state: 'running',
    phase,
    progress: opts.progress ?? null,
    started_at: opts.started_at ?? new Date().toISOString(),
    finished_at: null,
    result: null,
    error: null,
    detail: opts.detail ?? null,
  }
}

/** Insert or replace one job by id, so the same write also lands a job whose earlier row was moved aside by a restore or a delete. */
export function saveJob(db: DatabaseSync, job: Job): void {
  db.prepare(`
    INSERT INTO jobs (id, kind, state, phase, progress, started_at, finished_at, result, error, detail)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET
      kind = excluded.kind, state = excluded.state, phase = excluded.phase, progress = excluded.progress,
      started_at = excluded.started_at, finished_at = excluded.finished_at, result = excluded.result,
      error = excluded.error, detail = excluded.detail
  `).run(
    job.id, job.kind, job.state, job.phase, text(job.progress), job.started_at,
    job.finished_at, text(job.result), text(job.error), text(job.detail),
  )
  if (job.state !== 'running') trimJobs(db)
}

/**
 * Change a job that already has a row; never inserts. Background work (lesson writing, folder builds) uses this
 * after its first save, so a job whose row was wiped by delete-all — or was not in the restored backup — cannot be
 * brought back by work that finishes late. Returns false when the row is gone.
 */
export function updateJob(db: DatabaseSync, job: Job): boolean {
  const result = db.prepare(`
    UPDATE jobs SET kind = ?, state = ?, phase = ?, progress = ?, started_at = ?, finished_at = ?, result = ?, error = ?, detail = ?
    WHERE id = ?
  `).run(
    job.kind, job.state, job.phase, text(job.progress), job.started_at,
    job.finished_at, text(job.result), text(job.error), text(job.detail), job.id,
  )
  if (Number(result.changes) === 0) return false
  if (job.state !== 'running') trimJobs(db)
  return true
}

export function getJob(db: DatabaseSync, id: string): Job | null {
  const row = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as unknown as JobRow | undefined
  return row ? wire(row) : null
}

export interface JobFilter {
  kinds?: readonly JobKind[]
  state?: JobState
  limit?: number
}

/** Newest first. The table is capped at KEEP_JOBS, so a plain bounded list is the whole history. */
export function listJobs(db: DatabaseSync, filter: JobFilter = {}): Job[] {
  const where: string[] = []
  const args: (string | number)[] = []
  if (filter.kinds) {
    if (!filter.kinds.length) return []
    where.push(`kind IN (${filter.kinds.map(() => '?').join(', ')})`)
    args.push(...filter.kinds)
  }
  if (filter.state) {
    where.push('state = ?')
    args.push(filter.state)
  }
  args.push(Math.max(1, Math.min(filter.limit ?? KEEP_JOBS, 200)))
  const rows = db.prepare(`SELECT * FROM jobs${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY started_at DESC, id DESC LIMIT ?`).all(...args) as unknown as JobRow[]
  return rows.map(wire)
}

export function activeJob(db: DatabaseSync, kinds?: readonly JobKind[]): Job | null {
  return listJobs(db, { ...(kinds ? { kinds } : {}), state: 'running', limit: 1 })[0] ?? null
}

export function trimJobs(db: DatabaseSync, keep = KEEP_JOBS): void {
  db.prepare(`DELETE FROM jobs WHERE state != 'running' AND id NOT IN (SELECT id FROM jobs ORDER BY started_at DESC, id DESC LIMIT ?)`).run(keep)
}

// What the user is told when a job was still running when the process stopped. The work is over; the message says
// what state the data is in and how to go again.
const INTERRUPTED: Record<JobKind, { message: string; hint: string }> = {
  backup: {
    message: 'BiliMind stopped before the backup finished. No backup was saved; start the backup again.',
    hint: 'Start the backup again from Settings, under Account.',
  },
  restore: {
    message: 'BiliMind stopped before the restore finished. Check your courses and notes, then restore the backup again if needed.',
    hint: 'Restore the same backup again from Settings, under Account.',
  },
  delete: {
    message: 'BiliMind stopped before deleting all data finished. Run the delete again; it is safe to repeat.',
    hint: 'Run Delete all data again from Settings, under Account.',
  },
  'lesson.generate': {
    message: 'BiliMind stopped before this lesson finished writing. Anything saved before the stop is kept; try again.',
    hint: 'Open the lesson and write it again.',
  },
  'lesson.regenerate': {
    message: 'BiliMind stopped before this lesson was regenerated. The lesson kept what it had; try again.',
    hint: 'Open the lesson and regenerate it again.',
  },
  'block.rewrite': {
    message: 'BiliMind stopped before this part was rewritten. The lesson kept its previous content; try again.',
    hint: 'Open the lesson and rewrite that part again.',
  },
  'folder.build': {
    message: 'BiliMind stopped before the course build finished. Pick the folder again and start the build.',
    hint: 'Pick the folder again and build the course.',
  },
}

/**
 * Call once when the database opens: every job still marked running belonged to a process that is gone. Each one
 * becomes a failed job with code `interrupted`, its last phase kept, and a retryable error that says what to do.
 */
export function reconcileInterruptedJobs(db: DatabaseSync, now = new Date()): { count: number; kinds: JobKind[] } {
  const rows = db.prepare("SELECT id, kind FROM jobs WHERE state = 'running'").all() as unknown as { id: string; kind: string }[]
  if (!rows.length) return { count: 0, kinds: [] }
  const at = now.toISOString()
  const update = db.prepare("UPDATE jobs SET state = 'failed', finished_at = ?, error = ? WHERE id = ? AND state = 'running'")
  const kinds: JobKind[] = []
  for (const row of rows) {
    const kind = row.kind as JobKind
    const said = INTERRUPTED[kind] ?? { message: 'BiliMind stopped before this job finished. Try again.', hint: 'Try the operation again.' }
    update.run(at, JSON.stringify({ code: 'interrupted', message: said.message, hint: said.hint, retryable: true } satisfies JobError), row.id)
    if (!kinds.includes(kind)) kinds.push(kind)
  }
  return { count: rows.length, kinds }
}
