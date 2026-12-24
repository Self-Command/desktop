import { afterEach, describe, expect, it } from 'vitest'
import { call, login, startHost, type Running } from './helpers.ts'
import { parseIcs } from '../../companion/merged/shell/src/api/calendar.ts'

const running: Running[] = []

async function host(overrides: Parameters<typeof startHost>[0] = {}): Promise<Running> {
  const started = await startHost(overrides)
  running.push(started)
  return started
}

afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
})

const uuid = () => crypto.randomUUID()
/** Friday 2026-12-25 12:00 UTC: fixed so event windows and DTSTAMP are deterministic. */
const NOW = Date.parse('2026-12-25T12:00:00Z')
const icsUtc = (ms: number): string => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')

function unfoldIcs(ics: string): string[] {
  return ics.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n')
}

function veventsOf(ics: string): Record<string, string>[] {
  const lines = unfoldIcs(ics)
  const out: Record<string, string>[] = []
  let current: Record<string, string> | null = null
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { current = {}; continue }
    if (line === 'END:VEVENT') { if (current) out.push(current); current = null; continue }
    if (!current) continue
    const at = line.indexOf(':')
    if (at < 0) continue
    current[line.slice(0, at)] = line.slice(at + 1)
  }
  return out
}

const findEvent = (ics: string, uid: string) => veventsOf(ics).find((e) => e.UID === uid)

const EXPORT = '/api/companion/export/calendar.ics'

describe('calendar .ics export', () => {
  async function seed(h: Running, token: string) {
    const post = (collection: string, body: unknown) => call(h.base, 'POST', `/api/companion/${collection}`, { token, body })
    expect((await post('goals', { id: uuid(), title: 'Term', kind: 'term', timezone: 'UTC', starts_on: '2026-12-01', ends_on: '2027-06-30', status: 'active' })).status).toBe(201)
    const subjectA = uuid()
    expect((await post('subjects', { id: subjectA, title: 'Computer Science', code: 'CS101', format: 'weeks' })).status).toBe(201)
    const subjectB = uuid()
    expect((await post('subjects', { id: subjectB, title: 'Linear Algebra', code: 'MATH101', format: 'path' })).status).toBe(201)

    const sessionA = uuid()
    expect((await post('sessions', {
      id: sessionA, subject_id: subjectA, title: 'Lecture 1, part; A', starts_at: '2026-12-26T10:00:00Z', ends_at: '2026-12-26T11:00:00Z', location: 'Room 204',
    })).status).toBe(201)
    const cancelledSession = uuid()
    expect((await post('sessions', { id: cancelledSession, subject_id: subjectA, title: 'Cancelled class', starts_at: '2026-12-27T10:00:00Z', ends_at: '2026-12-27T11:00:00Z', cancelled: true })).status).toBe(201)
    const midterm = uuid()
    expect((await post('deadlines', { id: midterm, subject_id: subjectA, kind: 'exam', title: 'Midterm', due_at: '2026-12-28T14:00:00Z', weight_pct: 30 })).status).toBe(201)
    const essay = uuid()
    expect((await post('deadlines', { id: essay, subject_id: subjectA, kind: 'assignment', title: 'Essay due', due_at: '2026-12-30T23:59:00Z', all_day: true })).status).toBe(201)
    const cancelledDeadline = uuid()
    expect((await post('deadlines', { id: cancelledDeadline, subject_id: subjectA, kind: 'exam', title: 'Cancelled exam', due_at: '2027-01-10T10:00:00Z', status: 'cancelled' })).status).toBe(201)
    const readTask = uuid()
    expect((await post('plan-tasks', { id: readTask, date: '2026-12-26', subject_id: subjectA, kind: 'read', title: 'Read chapter 2', minutes: 45 })).status).toBe(201)
    const timedTask = uuid()
    expect((await post('plan-tasks', { id: timedTask, date: '2026-12-26', subject_id: subjectA, kind: 'practice', title: 'Practice problems', minutes: 30, starts_at: '09:30' })).status).toBe(201)
    const doneTask = uuid()
    expect((await post('plan-tasks', { id: doneTask, date: '2026-12-26', subject_id: subjectA, kind: 'own', title: 'Already done', minutes: 15, done_at: '2026-12-25T11:00:00Z' })).status).toBe(201)

    const sessionB = uuid()
    expect((await post('sessions', { id: sessionB, subject_id: subjectB, title: 'Tutorial 1', starts_at: '2026-12-29T09:00:00Z', ends_at: '2026-12-29T10:00:00Z' })).status).toBe(201)
    const deadlineB = uuid()
    expect((await post('deadlines', { id: deadlineB, subject_id: subjectB, kind: 'quiz', title: 'Quiz 3', due_at: '2026-12-31T16:00:00Z' })).status).toBe(201)
    const taskB = uuid()
    expect((await post('plan-tasks', { id: taskB, date: '2026-12-27', subject_id: subjectB, kind: 'read', title: 'Problem set', minutes: 60 })).status).toBe(201)

    const looseTask = uuid()
    expect((await post('plan-tasks', { id: looseTask, date: '2026-12-26', kind: 'own', title: 'Review notes', minutes: 20 })).status).toBe(201)
    const farTask = uuid()
    expect((await post('plan-tasks', { id: farTask, date: '2027-06-01', kind: 'own', title: 'Far future', minutes: 15 })).status).toBe(201)

    return {
      subjectA, subjectB, sessionA, cancelledSession, midterm, essay, cancelledDeadline,
      readTask, timedTask, doneTask, sessionB, deadlineB, taskB, looseTask, farTask,
    }
  }

  it('exports every class, deadline and open plan task as a downloadable .ics identical to the live feed', async () => {
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    const seeded = await seed(h, token)

    const res = await call(h.base, 'GET', EXPORT, { token })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/calendar; charset=utf-8')
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="BiliMind - calendar.ics"; filename*=UTF-8''${encodeURIComponent('BiliMind – calendar.ics')}`,
    )
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('content-length')).toBe(String(Buffer.byteLength(res.text, 'utf8')))

    const ics = res.text
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
    expect(ics).toContain('PRODID:-//BiliMind//Self-hosted Calendar//EN')
    expect(ics).toContain('X-WR-CALNAME:BiliMind')
    expect(ics).toContain(`DTSTAMP:${icsUtc(NOW)}`)
    // A one-off snapshot carries no subscription refresh hints.
    expect(ics).not.toContain('REFRESH-INTERVAL')
    expect(ics).not.toContain('X-PUBLISHED-TTL')
    // CRLF only, folded at 75 octets.
    const physical = ics.slice(0, -2).split('\r\n')
    expect(physical.every((line) => Buffer.byteLength(line, 'utf8') <= 75)).toBe(true)
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n')

    // The file parses as a calendar and holds both courses' classes, deadlines and open plan tasks, plus the unfiled one.
    const parsed = parseIcs(ics, 'UTC')
    expect(parsed.name).toBe('BiliMind')
    expect(parsed.events).toHaveLength(9)
    expect(parsed.events.map((e) => e.uid).sort()).toEqual([
      `deadline-${seeded.midterm}@bilimind`,
      `deadline-${seeded.essay}@bilimind`,
      `deadline-${seeded.deadlineB}@bilimind`,
      `session-${seeded.sessionA}@bilimind`,
      `session-${seeded.sessionB}@bilimind`,
      `task-${seeded.readTask}@bilimind`,
      `task-${seeded.timedTask}@bilimind`,
      `task-${seeded.looseTask}@bilimind`,
      `task-${seeded.taskB}@bilimind`,
    ].sort())

    expect(findEvent(ics, `session-${seeded.sessionA}@bilimind`)).toMatchObject({
      SUMMARY: 'CS101 · Lecture 1\\, part\\; A', LOCATION: 'Room 204',
      DTSTART: '20261226T100000Z', DTEND: '20261226T110000Z', CATEGORIES: 'Class',
    })
    expect(findEvent(ics, `deadline-${seeded.midterm}@bilimind`)).toMatchObject({
      SUMMARY: 'CS101 · Midterm', DTSTART: '20261228T140000Z', DTEND: '20261228T143000Z', CATEGORIES: 'Deadline',
    })
    expect(findEvent(ics, `deadline-${seeded.midterm}@bilimind`)!.DESCRIPTION).toContain('Deadline · exam')
    expect(findEvent(ics, `deadline-${seeded.midterm}@bilimind`)!.DESCRIPTION).toContain('30%')
    expect(findEvent(ics, `deadline-${seeded.essay}@bilimind`)).toMatchObject({
      'DTSTART;VALUE=DATE': '20261230', 'DTEND;VALUE=DATE': '20261231', CATEGORIES: 'Deadline',
    })
    expect(findEvent(ics, `task-${seeded.readTask}@bilimind`)).toMatchObject({
      SUMMARY: 'CS101 · Read chapter 2', 'DTSTART;VALUE=DATE': '20261226', 'DTEND;VALUE=DATE': '20261227', CATEGORIES: 'Plan',
    })
    expect(findEvent(ics, `task-${seeded.readTask}@bilimind`)!.DESCRIPTION).toContain('45 min')
    expect(findEvent(ics, `task-${seeded.timedTask}@bilimind`)).toMatchObject({
      SUMMARY: 'CS101 · Practice problems', DTSTART: '20261226T093000Z', DTEND: '20261226T100000Z', CATEGORIES: 'Plan',
    })
    expect(findEvent(ics, `task-${seeded.looseTask}@bilimind`)).toMatchObject({
      SUMMARY: 'Review notes', 'DTSTART;VALUE=DATE': '20261226', CATEGORIES: 'Plan',
    })
    // Cancelled rows, done tasks and tasks outside the −7…+42 day window never appear.
    expect(findEvent(ics, `session-${seeded.cancelledSession}@bilimind`)).toBeUndefined()
    expect(findEvent(ics, `deadline-${seeded.cancelledDeadline}@bilimind`)).toBeUndefined()
    expect(findEvent(ics, `task-${seeded.doneTask}@bilimind`)).toBeUndefined()
    expect(findEvent(ics, `task-${seeded.farTask}@bilimind`)).toBeUndefined()

    // Chronological, ties by UID.
    const order = (uid: string) => {
      const e = findEvent(ics, uid)!
      const d = e.DTSTART ?? e['DTSTART;VALUE=DATE']!
      return d.length === 8
        ? Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T00:00:00Z`)
        : Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(9, 11)}:${d.slice(11, 13)}:${d.slice(13, 15)}Z`)
    }
    const uids = veventsOf(ics).map((e) => e.UID!)
    expect(uids).toEqual(uids.slice().sort((a, b) => order(a) - order(b) || a.localeCompare(b)))

    // Same events as the subscription feed renders for the same store and clock.
    const made = await call(h.base, 'POST', '/api/companion/feed', { token })
    const feed = await call(h.base, 'GET', new URL(made.json.data.url).pathname)
    expect(feed.status).toBe(200)
    expect(veventsOf(ics)).toEqual(veventsOf(feed.text))
  })

  it('scopes to one course with subject_id (or the course_id alias), names the file after it, and keeps unfiled rows out', async () => {
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    const seeded = await seed(h, token)

    const scoped = await call(h.base, 'GET', `${EXPORT}?subject_id=${seeded.subjectA}`, { token })
    expect(scoped.status).toBe(200)
    expect(scoped.headers.get('content-type')).toBe('text/calendar; charset=utf-8')
    expect(scoped.headers.get('content-disposition')).toBe(
      `attachment; filename="Computer Science - calendar.ics"; filename*=UTF-8''${encodeURIComponent('Computer Science – calendar.ics')}`,
    )
    expect(scoped.text).toContain('X-WR-CALNAME:Computer Science')
    const uids = parseIcs(scoped.text, 'UTC').events.map((e) => e.uid).sort()
    expect(uids).toEqual([
      `session-${seeded.sessionA}@bilimind`,
      `deadline-${seeded.midterm}@bilimind`,
      `deadline-${seeded.essay}@bilimind`,
      `task-${seeded.readTask}@bilimind`,
      `task-${seeded.timedTask}@bilimind`,
    ].sort())
    expect(scoped.text).not.toContain(`session-${seeded.sessionB}@bilimind`)
    expect(scoped.text).not.toContain(`task-${seeded.looseTask}@bilimind`)

    // The alias gives the same file; both together must agree.
    const alias = await call(h.base, 'GET', `${EXPORT}?course_id=${seeded.subjectA}`, { token })
    expect(alias.status).toBe(200)
    expect(alias.text).toBe(scoped.text)
    expect(alias.headers.get('content-disposition')).toBe(scoped.headers.get('content-disposition'))
    const both = await call(h.base, 'GET', `${EXPORT}?subject_id=${seeded.subjectA}&course_id=${seeded.subjectA}`, { token })
    expect(both.status).toBe(200)
    expect(both.text).toBe(scoped.text)
    const clash = await call(h.base, 'GET', `${EXPORT}?subject_id=${seeded.subjectA}&course_id=${seeded.subjectB}`, { token })
    expect(clash.status).toBe(422)
    expect(clash.json).toEqual({
      code: 'invalid_request', message: 'course_id and subject_id must match.', retryable: false,
      errors: { subject_id: ['course_id and subject_id must match.'], course_id: ['course_id and subject_id must match.'] },
    })

    // HEAD answers headers only.
    const head = await call(h.base, 'HEAD', `${EXPORT}?subject_id=${seeded.subjectA}`, { token })
    expect(head.status).toBe(200)
    expect(head.headers.get('content-type')).toBe('text/calendar; charset=utf-8')
    expect(head.headers.get('content-disposition')).toBe(scoped.headers.get('content-disposition'))
    expect(head.text).toBe('')

    // The other course gets its own events and calendar name.
    const other = await call(h.base, 'GET', `${EXPORT}?subject_id=${seeded.subjectB}`, { token })
    expect(other.status).toBe(200)
    expect(other.text).toContain('X-WR-CALNAME:Linear Algebra')
    expect(parseIcs(other.text, 'UTC').events.map((e) => e.uid).sort()).toEqual([
      `session-${seeded.sessionB}@bilimind`,
      `deadline-${seeded.deadlineB}@bilimind`,
      `task-${seeded.taskB}@bilimind`,
    ].sort())
  })

  it('rejects unknown, malformed and deleted courses, wrong methods and missing sessions with JSON errors', async () => {
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    const seeded = await seed(h, token)

    for (const raw of ['not-a-uuid', uuid(), '']) {
      const res = await call(h.base, 'GET', `${EXPORT}?subject_id=${encodeURIComponent(raw)}`, { token })
      expect(res.status).toBe(404)
      expect(res.headers.get('content-type')).toMatch(/application\/json/)
      expect(res.json).toEqual({ code: 'course_not_found', message: 'Course not found.', retryable: false })
    }
    const gone = await call(h.base, 'DELETE', `/api/companion/subjects/${seeded.subjectB}`, { token })
    expect(gone.status).toBe(204)
    const deleted = await call(h.base, 'GET', `${EXPORT}?subject_id=${seeded.subjectB}`, { token })
    expect(deleted.status).toBe(404)
    expect(deleted.json).toEqual({ code: 'course_not_found', message: 'Course not found.', retryable: false })

    const anon = await call(h.base, 'GET', EXPORT)
    expect(anon.status).toBe(401)
    expect(anon.json).toEqual({ message: 'Sign in to continue.' })

    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const res = await call(h.base, method, EXPORT, { token, body: { title: 'hack' } })
      expect(res.status).toBe(405)
      expect(res.json).toEqual({ code: 'method_not_allowed', message: 'Method not allowed.', retryable: false })
    }

    // Nothing above wrote to the store.
    expect(h.host.api.store.live('subjects')).toHaveLength(1)
  })

  it('is read-only, needs no feed token and leaves the subscription link untouched', async () => {
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    const seeded = await seed(h, token)

    const feedBefore = await call(h.base, 'GET', '/api/companion/feed', { token })
    expect(feedBefore.json.data).toEqual({ url: null })
    const mutations = h.host.api.store.mutations()
    const first = await call(h.base, 'GET', `${EXPORT}?subject_id=${seeded.subjectA}`, { token })
    const second = await call(h.base, 'GET', `${EXPORT}?subject_id=${seeded.subjectA}`, { token })
    expect(first.status).toBe(200)
    expect(second.text).toBe(first.text)
    await call(h.base, 'GET', EXPORT, { token })
    await call(h.base, 'HEAD', EXPORT, { token })
    await call(h.base, 'GET', `${EXPORT}?subject_id=${uuid()}`, { token })
    expect(h.host.api.store.mutations()).toBe(mutations)
    expect((await call(h.base, 'GET', '/api/companion/feed', { token })).json.data).toEqual({ url: null })

    // An existing subscription token is neither rotated nor required by the export.
    const made = await call(h.base, 'POST', '/api/companion/feed', { token })
    const url = made.json.data.url
    const exported = await call(h.base, 'GET', EXPORT, { token })
    expect(exported.status).toBe(200)
    expect((await call(h.base, 'GET', '/api/companion/feed', { token })).json.data.url).toBe(url)
    expect((await call(h.base, 'GET', new URL(url).pathname)).status).toBe(200)
  })

  it('sanitizes the course title in the download name and keeps an ASCII fallback', async () => {
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    const post = (collection: string, body: unknown) => call(h.base, 'POST', `/api/companion/${collection}`, { token, body })

    const weird = uuid()
    expect((await post('subjects', { id: weird, title: 'DB/Systems: "A*B?"', code: 'DB1', format: 'path' })).status).toBe(201)
    const reserved = uuid()
    expect((await post('subjects', { id: reserved, title: 'CON', code: 'WIN1', format: 'path' })).status).toBe(201)
    const cjk = uuid()
    expect((await post('subjects', { id: cjk, title: '线性代数', code: 'MATH2', format: 'path' })).status).toBe(201)
    const long = uuid()
    const longTitle = 'A'.repeat(120)
    expect((await post('subjects', { id: long, title: longTitle, code: 'LONG', format: 'path' })).status).toBe(201)

    const weirdRes = await call(h.base, 'GET', `${EXPORT}?subject_id=${weird}`, { token })
    expect(weirdRes.status).toBe(200)
    expect(weirdRes.headers.get('content-disposition')).toBe(
      `attachment; filename="DB-Systems- -A-B - calendar.ics"; filename*=UTF-8''${encodeURIComponent('DB-Systems- -A-B- – calendar.ics')}`,
    )

    const reservedRes = await call(h.base, 'GET', `${EXPORT}?subject_id=${reserved}`, { token })
    expect(reservedRes.status).toBe(200)
    expect(reservedRes.headers.get('content-disposition')).toBe(
      `attachment; filename="CON_ - calendar.ics"; filename*=UTF-8''${encodeURIComponent('CON_ – calendar.ics')}`,
    )

    const cjkRes = await call(h.base, 'GET', `${EXPORT}?subject_id=${cjk}`, { token })
    expect(cjkRes.status).toBe(200)
    expect(cjkRes.headers.get('content-disposition')).toBe(
      `attachment; filename="Course - calendar.ics"; filename*=UTF-8''${encodeURIComponent('线性代数 – calendar.ics')}`,
    )
    expect(cjkRes.text).toContain(`X-WR-CALNAME:${'线性代数'}`)

    const longRes = await call(h.base, 'GET', `${EXPORT}?subject_id=${long}`, { token })
    expect(longRes.status).toBe(200)
    expect(longRes.headers.get('content-disposition')).toBe(
      `attachment; filename="${'A'.repeat(100)} - calendar.ics"; filename*=UTF-8''${encodeURIComponent(`${'A'.repeat(100)} – calendar.ics`)}`,
    )
  })

  it('logs an acceptance event for each export without recording course titles', async () => {
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    const seeded = await seed(h, token)

    expect((await call(h.base, 'GET', EXPORT, { token })).status).toBe(200)
    expect((await call(h.base, 'GET', `${EXPORT}?subject_id=${seeded.subjectA}`, { token })).status).toBe(200)
    expect((await call(h.base, 'GET', `${EXPORT}?subject_id=${uuid()}`, { token })).status).toBe(404)

    const logs = await call(h.base, 'GET', '/api/logs?kind=export&limit=500', { token })
    expect(logs.status).toBe(200)
    const exports = (logs.json.data.events as Record<string, unknown>[])
      .filter((e) => e.action === 'calendar.ics')
      .map(({ kind, action, outcome, scope, events, classes, deadlines, tasks, reason }) => ({ kind, action, outcome, scope, events, classes, deadlines, tasks, reason }))
    expect(exports).toEqual([
      { kind: 'export', action: 'calendar.ics', outcome: 'error', scope: undefined, events: undefined, classes: undefined, deadlines: undefined, tasks: undefined, reason: 'course' },
      { kind: 'export', action: 'calendar.ics', outcome: 'ok', scope: 'course', events: 5, classes: 1, deadlines: 2, tasks: 2, reason: undefined },
      { kind: 'export', action: 'calendar.ics', outcome: 'ok', scope: 'all', events: 9, classes: 2, deadlines: 3, tasks: 4, reason: undefined },
    ])
    expect(logs.text).not.toContain('Computer Science')
    expect(logs.text).not.toContain('Linear Algebra')
  })
})
