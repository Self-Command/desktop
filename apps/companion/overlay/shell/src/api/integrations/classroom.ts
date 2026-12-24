// Google Classroom, server side: the status/connect/sync routes `exported/app/companion/imports/classroom.ts` calls.
// A real Google OAuth client is out of scope for this build (AC-SRC-08 / HOST-05 stay unknown), so the network side
// sits behind `ClassroomSource`: production has none and says so honestly; tests inject a fake source to cover
// import, dedupe and every failure category. Classes become courses (`source:'classroom'`) and dated coursework
// becomes official deadlines, keyed by `source_ref` so a second sync updates instead of duplicating.
import { randomBytes } from 'node:crypto'
import { createRow } from '../rows.ts'
import { wireTime, type Row, type Store } from '../store.ts'
import { IntegrationError, classifyFailure } from './errors.ts'

export interface ClassroomStatus {
  available: boolean
  connected: boolean
  courses: number
  last_synced_at: string | null
  error: string | null
}

export interface ClassroomCourse {
  id: string
  name: string
  section?: string | null
  alternateLink?: string | null
}

export interface ClassroomAssignment {
  id: string
  title: string
  dueDate?: { year: number; month: number; day: number } | null
  dueTime?: { hours?: number; minutes?: number } | null
  alternateLink?: string | null
  workType?: string | null
}

/** What a sync needs from Google. `connectUrl` is only present when sign-in is wired. */
export interface ClassroomSource {
  connectUrl?(state: string, redirectUri: string): string
  listCourses(signal?: AbortSignal): Promise<ClassroomCourse[]>
  listAssignments(courseId: string, signal?: AbortSignal): Promise<ClassroomAssignment[]>
  /** Best-effort token revocation on disconnect; failures never block removing the local connection. */
  revoke?(): Promise<void>
}

export const CLASSROOM_NOT_CONFIGURED =
  'Google Classroom sign-in is not set up on this instance. Add your classes and due dates yourself, or configure a Google OAuth client to connect Classroom.'
export const CLASSROOM_NOT_CONNECTED = 'Google Classroom is not connected. Connect it first.'
export const CLASSROOM_REQUIRED_CONFIG = [
  'BILIMIND_GOOGLE_CLASSROOM_CLIENT_ID',
  'BILIMIND_GOOGLE_CLASSROOM_CLIENT_SECRET',
  'BILIMIND_GOOGLE_CLASSROOM_REDIRECT_URI',
]

const MAX_COURSES = 200
const MAX_ASSIGNMENTS = 5000
const MAX_COURSE_TITLE = 200
const MAX_DEADLINE_TITLE = 300
const MAX_SYNC_MS = 45_000

export function classroomNotConfigured(): IntegrationError {
  return new IntegrationError('not_configured', CLASSROOM_NOT_CONFIGURED, { extra: { required_config: CLASSROOM_REQUIRED_CONFIG } })
}

/** Map an upstream Google HTTP status to the shared failure vocabulary. */
export function classroomHttpError(status: number, reason?: string | null): IntegrationError {
  const why = (reason ?? '').toLowerCase()
  if (status === 400 && (why.includes('invalid_grant') || why.includes('invalid_client'))) {
    return new IntegrationError('auth_failed', 'Google Classroom sign-in failed. Reconnect Google Classroom and try again.')
  }
  if (status === 401) {
    if (why.includes('invalid_grant') || why.includes('expired') || why.includes('revoked')) {
      return new IntegrationError('token_expired', 'Google Classroom sign-in expired. Reconnect Google Classroom and try again.')
    }
    return new IntegrationError('unauthorized', 'Google Classroom did not accept the sign-in. Reconnect Google Classroom and try again.')
  }
  if (status === 403) {
    if (why.includes('rate') || why.includes('quota') || why.includes('limit')) {
      return new IntegrationError('rate_limited', 'Google Classroom is busy right now. Try Sync now again in a minute.')
    }
    return new IntegrationError('forbidden', 'Google Classroom refused this request. Check that the Classroom permissions are granted.')
  }
  if (status === 429) return new IntegrationError('rate_limited', 'Google Classroom is busy right now. Try Sync now again in a minute.')
  if (status === 404) return new IntegrationError('not_found', 'That Google Classroom item was not found.')
  if (status >= 500) return new IntegrationError('service_unavailable', 'Google Classroom did not answer. Try Sync now again in a minute.')
  return new IntegrationError('service_unavailable', 'Google Classroom did not answer. Try Sync now again in a minute.')
}

export function classroomStatus(store: Store, available: boolean): ClassroomStatus {
  const connection = store.live('connections').find((row) => row.kind === 'classroom') ?? null
  const courses = store.live('subjects').filter((row) => row.source === 'classroom').length
  return {
    available,
    connected: connection !== null,
    courses,
    last_synced_at: connection?.last_synced_at ?? null,
    error: connection?.error ?? null,
  }
}

/** Hand the browser to Google's consent screen. Only reachable when a source with `connectUrl` is configured. */
export function classroomConnect(store: Store, source: ClassroomSource | undefined, origin: string, now: number): { url: string } {
  if (!source?.connectUrl) throw classroomNotConfigured()
  const state = randomBytes(24).toString('base64url')
  store.setMeta('classroom_oauth_state', { state, expires_at: now + 10 * 60_000 })
  const redirectUri = `${origin.replace(/\/+$/, '')}/api/companion/imports/classroom/callback`
  return { url: source.connectUrl(state, redirectUri) }
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function safeUrl(value: unknown, max = 2000): string | null {
  if (typeof value !== 'string' || !value || value.length > max) return null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

function deadlineKind(workType: string | null | undefined): string {
  const type = (workType ?? '').toUpperCase()
  return type.includes('QUIZ') || type.includes('QUESTION') ? 'quiz' : 'assignment'
}

/** A coursework's due instant in UTC, or null when it has no usable due date (those are not imported). */
function dueOf(assignment: ClassroomAssignment): { at: number; allDay: boolean } | null {
  const due = assignment.dueDate
  if (!due || !Number.isInteger(due.year) || !Number.isInteger(due.month) || !Number.isInteger(due.day)) return null
  if (due.month < 1 || due.month > 12 || due.day < 1 || due.day > 31) return null
  const check = new Date(Date.UTC(due.year, due.month - 1, due.day))
  if (check.getUTCFullYear() !== due.year || check.getUTCMonth() !== due.month - 1 || check.getUTCDate() !== due.day) return null
  const time = assignment.dueTime
  const hasTime = Boolean(time && Number.isInteger(time.hours) && Number.isInteger(time.minutes))
  const hours = hasTime ? time!.hours! : 23
  const minutes = hasTime ? time!.minutes! : 59
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null
  return { at: Date.UTC(due.year, due.month - 1, due.day, hours, minutes), allDay: !hasTime }
}

export interface ClassroomSyncDeps {
  now: () => number
  timeoutMs?: number
}

export interface ClassroomSyncResult {
  connection: Row
  /** Classes checked this run. */
  courses: number
  /** Deadlines created this run. */
  deadlines: number
  /** Existing deadlines whose due time changed this run. */
  moved: number
}

interface CourseDraft {
  id: string
  title: string
  code: string | null
  url: string | null
}

interface DeadlineDraft {
  courseId: string
  id: string
  title: string
  kind: string
  at: number
  allDay: boolean
  url: string | null
}

function markFailed(store: Store, connection: Row, failure: IntegrationError, now: () => number): void {
  try {
    store.tx(() => {
      const current = store.get('connections', connection.id)
      if (!current) return
      store.put('connections', {
        ...current,
        status: 'error',
        error: failure.message.slice(0, 2000),
        meta: { ...(current.meta && typeof current.meta === 'object' ? current.meta : {}), last_error_code: failure.code, last_error_at: wireTime(now()) },
      })
    })
  } catch { /* recording the failure must not hide the original one */ }
}

/**
 * Pull every class and dated assignment first, then write them in one transaction: a failure part way through
 * leaves the imported data as it was and only marks the connection as stopped with the reason.
 */
export async function syncClassroom(store: Store, connection: Row, source: ClassroomSource, deps: ClassroomSyncDeps): Promise<ClassroomSyncResult> {
  const courses: CourseDraft[] = []
  const deadlines: DeadlineDraft[] = []
  try {
    const signal = AbortSignal.timeout(deps.timeoutMs ?? MAX_SYNC_MS)
    const rawCourses = await source.listCourses(signal)
    if (!Array.isArray(rawCourses)) {
      throw new IntegrationError('service_unavailable', 'Google Classroom did not answer with a class list. Try Sync now again in a minute.')
    }
    const seenCourses = new Set<string>()
    for (const raw of rawCourses) {
      if (courses.length >= MAX_COURSES) break
      const id = typeof raw?.id === 'string' ? raw.id.trim().slice(0, 200) : ''
      if (!id || seenCourses.has(id)) continue
      seenCourses.add(id)
      courses.push({
        id,
        title: cleanText(raw.name, MAX_COURSE_TITLE) || 'Untitled class',
        code: cleanText(raw.section, 40) || null,
        url: safeUrl(raw.alternateLink),
      })
    }
    for (const course of courses) {
      if (deadlines.length >= MAX_ASSIGNMENTS) break
      const list = await source.listAssignments(course.id, signal)
      if (!Array.isArray(list)) {
        throw new IntegrationError('service_unavailable', 'Google Classroom did not answer with a coursework list. Try Sync now again in a minute.')
      }
      for (const raw of list) {
        if (deadlines.length >= MAX_ASSIGNMENTS) break
        const id = typeof raw?.id === 'string' ? raw.id.trim().slice(0, 200) : ''
        const title = cleanText(raw?.title, MAX_DEADLINE_TITLE)
        const due = dueOf(raw)
        if (!id || !title || !due) continue
        deadlines.push({
          courseId: course.id,
          id,
          title,
          kind: deadlineKind(raw.workType),
          at: due.at,
          allDay: due.allDay,
          url: safeUrl(raw.alternateLink),
        })
      }
    }
  } catch (error) {
    const failure = classifyFailure(error, 'Google Classroom did not answer. Try Sync now again in a minute.')
    markFailed(store, connection, failure, deps.now)
    throw failure
  }
  return store.tx(() => applySync(store, connection, courses, deadlines, deps.now()))
}

function applySync(store: Store, connection: Row, courses: CourseDraft[], drafts: DeadlineDraft[], now: number): ClassroomSyncResult {
  const subjectsByRef = new Map<string, Row>()
  for (const subject of store.live('subjects')) {
    if (subject.source === 'classroom' && typeof subject.source_ref === 'string') subjectsByRef.set(subject.source_ref, subject)
  }
  const deadlinesByRef = new Map<string, Row>()
  for (const deadline of store.live('deadlines')) {
    if (typeof deadline.source_ref === 'string' && deadline.source_ref.startsWith('classroom:')) deadlinesByRef.set(deadline.source_ref, deadline)
  }

  const subjectIds = new Map<string, string>()
  const courseTitles = new Map<string, string>()
  for (const course of courses) {
    const ref = `classroom:course:${course.id}`
    courseTitles.set(course.id, course.title)
    const existing = subjectsByRef.get(ref)
    if (existing) {
      subjectIds.set(course.id, existing.id)
      const patch: Record<string, unknown> = {}
      if (existing.title !== course.title) patch.title = course.title
      if ((existing.code ?? null) !== course.code) patch.code = course.code
      if ((existing.source_url ?? null) !== course.url) patch.source_url = course.url
      if (Object.keys(patch).length) store.put('subjects', { ...existing, ...patch })
      continue
    }
    const made = createRow(store, 'subjects', {
      title: course.title,
      code: course.code,
      source: 'classroom',
      source_ref: ref,
      source_url: course.url,
    })
    subjectIds.set(course.id, made.id)
    subjectsByRef.set(ref, made)
  }

  let created = 0
  let moved = 0
  for (const draft of drafts) {
    const subjectId = subjectIds.get(draft.courseId)
    if (!subjectId) continue
    const ref = `classroom:coursework:${draft.id}`
    const dueAt = wireTime(draft.at)
    const existing = deadlinesByRef.get(ref)
    if (existing) {
      const dueChanged = !existing.due_at || Date.parse(existing.due_at) !== draft.at || Boolean(existing.all_day) !== draft.allDay
      const titleChanged = existing.title !== draft.title
      if (dueChanged || titleChanged) {
        store.put('deadlines', {
          ...existing,
          ...(titleChanged ? { title: draft.title } : {}),
          ...(dueChanged ? { due_at: dueAt, all_day: draft.allDay } : {}),
        })
        if (dueChanged) moved++
      }
      continue
    }
    const courseTitle = courseTitles.get(draft.courseId) ?? 'Google Classroom'
    const row = createRow(store, 'deadlines', {
      subject_id: subjectId,
      kind: draft.kind,
      title: draft.title,
      due_at: dueAt,
      all_day: draft.allDay,
      status: 'upcoming',
      confidence: 'official',
      source_ref: ref,
      sources: [{
        kind: 'classroom',
        confidence: 'official',
        evidence: `Google Classroom: ${courseTitle} — ${draft.title}`.slice(0, 300),
        url: draft.url,
      }],
    })
    deadlinesByRef.set(ref, row)
    created++
  }

  const updated = store.put('connections', {
    ...connection,
    status: 'ok',
    last_synced_at: wireTime(now),
    error: null,
    meta: {
      ...(connection.meta && typeof connection.meta === 'object' ? connection.meta : {}),
      last_sync: { courses: courses.length, deadlines: created, moved },
      last_error_code: null,
    },
  })
  return { connection: updated, courses: courses.length, deadlines: created, moved }
}
