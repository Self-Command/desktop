// D-8 reminders (AC-PLN-09) host API guards: notification materialization and read endpoints, and the reminders
// preferences merge. Every request goes through the real web host (createWebHost -> createApi -> SQLite store).
// T1 plan.ready is deferred until DEV-56 fixes ensure()'s tombstone check (spec §15 kill criteria), so the AC-R-04
// guard is an expected failure here.
import { afterEach, describe, expect, it } from 'vitest'
import { call, login, startHost, type ApiResult, type Running } from './helpers.ts'

const running: Running[] = []
afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
}, 20_000)

const HOUR = 3_600_000
const DAY = 86_400_000
const wire = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, '+00:00')
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16)
const expectedWhen = (dueMs: number, nowMs: number) => `${utcDay(dueMs) === utcDay(nowMs) ? 'today' : 'tomorrow'} ${hhmm(dueMs)}`

type Api = (method: string, path: string, body?: unknown) => Promise<ApiResult>

async function start(overrides: Parameters<typeof startHost>[0] = {}) {
  const h = await startHost(overrides)
  running.push(h)
  const token = await login(h.base)
  const api: Api = (method, path, body) => call(h.base, method, path, { token, body })
  // A term goal in UTC makes the date words and times in reminder titles deterministic on every machine.
  const goal = await api('POST', '/api/companion/goals', { title: 'Term', kind: 'term', timezone: 'UTC', status: 'active' })
  expect(goal.status).toBe(201)
  return { h, token, api }
}

async function subject(api: Api, title = 'Italian') {
  const res = await api('POST', '/api/companion/subjects', { title })
  expect(res.status).toBe(201)
  return res.json.data.id as string
}

async function deadline(api: Api, subjectId: string, fields: Record<string, unknown>) {
  const res = await api('POST', '/api/companion/deadlines', { subject_id: subjectId, kind: 'quiz', title: 'Quiz', ...fields })
  expect(res.status).toBe(201)
  return res.json.data
}

async function card(api: Api, subjectId: string, fields: Record<string, unknown> = {}) {
  const res = await api('POST', '/api/companion/cards', {
    id: crypto.randomUUID(),
    subject_id: subjectId,
    front: 'andare',
    back: 'to go',
    due_at: wire(Date.now() - HOUR),
    ...fields,
  })
  expect(res.status).toBe(201)
  return res.json.data
}

/* ---------- AC-R-02: reminders preferences ---------- */

describe('AC-R-02 reminders preferences', () => {
  it('saves the four switches, merges key by key and ignores invalid or unknown keys', async () => {
    const { api } = await start()
    expect((await api('GET', '/api/auth/me')).json.user.preferences?.companion?.reminders).toBeUndefined()

    const full = { plan: false, deadlines: true, reviews: true, browser: true }
    const saved = await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: full } } })
    expect(saved.status).toBe(200)
    expect(saved.json.user.preferences.companion.reminders).toEqual(full)
    expect((await api('GET', '/api/auth/me')).json.user.preferences.companion.reminders).toEqual(full)

    // A partial patch keeps the other keys; unknown and non-boolean values are ignored, never 422.
    const merged = await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { plan: true, browser: 'yes', snooze: 10 } } } })
    expect(merged.status).toBe(200)
    expect(merged.json.user.preferences.companion.reminders).toEqual({ plan: true, deadlines: true, reviews: true, browser: true })

    const ignored = await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { deadlines: 0, reviews: null, nope: true } } } })
    expect(ignored.status).toBe(200)
    expect(ignored.json.user.preferences.companion.reminders).toEqual({ plan: true, deadlines: true, reviews: true, browser: true })

    // Other companion switches survive the reminders merge.
    await api('PATCH', '/api/auth/profile', { preferences: { companion: { try_first: true } } })
    const both = await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { reviews: false } } } })
    expect(both.status).toBe(200)
    expect(both.json.user.preferences.companion).toEqual({ try_first: true, reminders: { plan: true, deadlines: true, reviews: false, browser: true } })
  })

  it('keeps the saved reminders across a host restart', async () => {
    const first = await startHost()
    running.push(first)
    const token = await login(first.base)
    const saved = await call(first.base, 'PATCH', '/api/auth/profile', { token, body: { preferences: { companion: { reminders: { plan: false, deadlines: true, reviews: false, browser: true } } } } })
    expect(saved.status).toBe(200)
    await first.close()

    const again = await startHost({ dir: first.dir })
    running.push(again)
    const me = await call(again.base, 'GET', '/api/auth/me', { token })
    expect(me.status).toBe(200)
    expect(me.json.user.preferences.companion.reminders).toEqual({ plan: false, deadlines: true, reviews: false, browser: true })
  })
})

/* ---------- AC-R-06: T2 deadline.due_soon ---------- */

describe('AC-R-06 deadline.due_soon', () => {
  it('fires once for each live upcoming deadline inside 24 hours, skips done/dateless/outside ones, and fires again after rescheduling', async () => {
    const { api } = await start()
    const subjectId = await subject(api, 'Italian')
    const now = Date.now()
    const dueWire = wire(now + 12 * HOUR)
    const dueMs = Date.parse(dueWire)
    const due = await deadline(api, subjectId, { kind: 'quiz', title: 'Quiz 1', due_at: dueWire, weight_pct: 20 })
    await deadline(api, subjectId, { kind: 'final', title: 'Final', due_at: wire(now + 48 * HOUR) })
    await deadline(api, subjectId, { kind: 'quiz', title: 'Done quiz', due_at: wire(now + 12 * HOUR), status: 'done' })
    await deadline(api, subjectId, { kind: 'assignment', title: 'No date', due_at: null })
    await deadline(api, subjectId, { kind: 'quiz', title: 'Already past', due_at: wire(now - 2 * HOUR) })

    const expectedTitle = `Quiz 1 is due ${expectedWhen(dueMs, Date.now())}`
    const first = await api('GET', '/api/notifications')
    expect(first.status).toBe(200)
    const rows = first.json.data as any[]
    expect(rows).toHaveLength(1)
    const [row] = rows
    expect(row).toMatchObject({
      type: 'deadline.due_soon',
      title: expectedTitle,
      body: 'Italian · quiz',
      read_at: null,
      payload: { deadline_id: due.id, due_at: dueWire, kind: 'quiz', subject_id: subjectId, href: `/app/d/${due.id}` },
    })
    expect(Number.isInteger(row.id)).toBe(true)
    expect(row.created_at).toBe(wire(Date.parse(row.created_at)))
    expect(row).not.toHaveProperty('user_id')

    // Idempotent: the same dedupe_key never creates a second row.
    const again = await api('GET', '/api/notifications')
    expect(again.json.data.map((r: any) => r.id)).toEqual([row.id])

    // Moving the deadline inside another part of the window changes the dedupe_key and reminds once more.
    const movedWire = wire(now + 15 * HOUR)
    const moved = await api('PATCH', `/api/companion/deadlines/${due.id}`, { due_at: movedWire })
    expect(moved.status).toBe(200)
    const afterMove = await api('GET', '/api/notifications')
    const movedRows = afterMove.json.data as any[]
    expect(movedRows).toHaveLength(2)
    expect(movedRows.map((r: any) => r.payload.due_at).sort()).toEqual([dueWire, movedWire].sort())
    const movedRow = movedRows.find((r: any) => r.payload.due_at === movedWire)!
    expect(movedRow.title).toMatch(/^Quiz 1 is due (today|tomorrow) \d{2}:\d{2}$/)
    expect(movedRows.filter((r: any) => r.payload.deadline_id === due.id)).toHaveLength(2)
  })
})

/* ---------- AC-R-07: T3 reviews.due ---------- */

describe('AC-R-07 reviews.due', () => {
  it('counts only unsuspended, non-question cards due by the end of the local day and generates one row per day', async () => {
    const { api } = await start()
    const subjectId = await subject(api)
    await card(api, subjectId)
    await card(api, subjectId)
    await card(api, subjectId, { suspended: true })
    await card(api, subjectId, { kind: 'question' })
    await card(api, subjectId, { due_at: wire(Date.parse(`${utcDay(Date.now() + DAY)}T12:00:00Z`)) })

    const date = utcDay(Date.now())
    const first = await api('GET', '/api/notifications')
    expect(first.status).toBe(200)
    const rows = first.json.data as any[]
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      type: 'reviews.due',
      title: 'Flashcards are due today',
      body: '2 cards to review · about 2 min',
      read_at: null,
      payload: { date, cards: 2, minutes: 2, href: '/app/practice' },
    })
    const again = await api('GET', '/api/notifications')
    expect(again.json.data.map((r: any) => r.id)).toEqual([rows[0].id])
  })

  it('uses the singular wording and minutes for one card', async () => {
    const { api } = await start()
    const subjectId = await subject(api)
    await card(api, subjectId)
    const rows = (await api('GET', '/api/notifications')).json.data as any[]
    expect(rows).toHaveLength(1)
    expect(rows[0].body).toBe('1 card to review · about 1 min')
    expect(rows[0].payload).toMatchObject({ cards: 1, minutes: 1 })
  })
})

/* ---------- AC-R-05: type switches gate new rows, keep existing ones ---------- */

describe('AC-R-05 reminder switches gate generation', () => {
  it('does not generate a type while it is off, keeps rows already generated, and interprets missing keys as on', async () => {
    const { api } = await start()
    const subjectId = await subject(api, 'Italian')
    const off = await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { deadlines: false } } } })
    expect(off.status).toBe(200)
    expect(off.json.user.preferences.companion.reminders).toEqual({ deadlines: false })
    const due = await deadline(api, subjectId, { kind: 'quiz', title: 'Quiz 1', due_at: wire(Date.now() + 5 * HOUR) })
    expect((await api('GET', '/api/notifications')).json.data).toEqual([])

    await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { deadlines: true } } } })
    const generated = await api('GET', '/api/notifications')
    expect(generated.json.data).toHaveLength(1)
    const keptId = generated.json.data[0].id

    await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { deadlines: false } } } })
    await deadline(api, subjectId, { kind: 'quiz', title: 'Quiz 2', due_at: wire(Date.now() + 6 * HOUR) })
    const kept = await api('GET', '/api/notifications')
    expect(kept.json.data).toHaveLength(1)
    expect(kept.json.data[0].id).toBe(keptId)
    expect(kept.json.data[0].payload.deadline_id).toBe(due.id)
  })

  it('gates reviews.due off when reviews is false and treats non-boolean switches as their defaults', async () => {
    const { api } = await start()
    const subjectId = await subject(api)
    // Garbage values are ignored rather than stored: defaults leave deadlines and reviews on.
    const garbage = await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { deadlines: 'no', reviews: 0, browser: 'on', bogus: true } } } })
    expect(garbage.status).toBe(200)
    expect(garbage.json.user.preferences.companion.reminders).toEqual({})
    await deadline(api, subjectId, { kind: 'quiz', title: 'Quiz 1', due_at: wire(Date.now() + 5 * HOUR) })
    await card(api, subjectId)
    expect(((await api('GET', '/api/notifications')).json.data as any[]).map((r) => r.type).sort()).toEqual(['deadline.due_soon', 'reviews.due'])

    const off = await start()
    const other = await subject(off.api)
    await off.api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { reviews: false } } } })
    await card(off.api, other)
    expect((await off.api('GET', '/api/notifications')).json.data).toEqual([])
    await off.api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { reviews: true } } } })
    expect(((await off.api('GET', '/api/notifications')).json.data as any[]).map((r) => r.type)).toEqual(['reviews.due'])
  })
})

/* ---------- AC-R-08: read endpoint, ordering and the 50-row cap ---------- */

describe('AC-R-08 notifications list and read endpoint', () => {
  it('returns the newest 50 first, marks read idempotently and 404s unknown ids', async () => {
    const { api } = await start()
    const subjectId = await subject(api, 'Italian')
    const base = Date.now()
    for (let i = 0; i < 60; i++) {
      await deadline(api, subjectId, { kind: 'quiz', title: `D${i}`, due_at: wire(base + HOUR + i * 60_000) })
    }

    const list = await api('GET', '/api/notifications')
    expect(list.status).toBe(200)
    const rows = list.json.data as any[]
    expect(rows).toHaveLength(50)
    expect(rows.map((r) => r.id)).toEqual([...rows.map((r) => r.id)].sort((a, b) => b - a))
    expect(rows[0].title).toMatch(/^D59 is due /)
    expect(rows.at(-1).title).toMatch(/^D10 is due /)
    expect(rows.every((r) => r.type === 'deadline.due_soon' && r.read_at === null)).toBe(true)

    const repeat = await api('GET', '/api/notifications')
    expect(repeat.json.data.map((r: any) => r.id)).toEqual(rows.map((r: any) => r.id))

    const target = rows[0]
    const marked = await api('POST', `/api/notifications/${target.id}/read`)
    expect(marked.status).toBe(200)
    expect(marked.json.data).toMatchObject({
      id: target.id,
      type: target.type,
      title: target.title,
      body: target.body,
      payload: target.payload,
      created_at: target.created_at,
    })
    expect(marked.json.data.read_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/)
    const readAt = marked.json.data.read_at

    // Waiting a second proves the second call returned the saved read_at instead of writing a new one.
    await new Promise((resolve) => setTimeout(resolve, 1_100))
    const repeated = await api('POST', `/api/notifications/${target.id}/read`)
    expect(repeated.status).toBe(200)
    expect(repeated.json.data.read_at).toBe(readAt)
    const relisted = await api('GET', '/api/notifications')
    expect(relisted.json.data.find((r: any) => r.id === target.id).read_at).toBe(readAt)
    expect(relisted.json.data.find((r: any) => r.id !== target.id).read_at).toBeNull()

    for (const missing of ['999999', 'abc', '1.5', '-1', '99999999999999999999']) {
      const res = await api('POST', `/api/notifications/${missing}/read`)
      expect(res.status, missing).toBe(404)
      expect(res.json).toEqual({ message: 'Notification not found.' })
    }
  })
})

/* ---------- instrumentation and untouched surfaces ---------- */

describe('reminder instrumentation and unchanged endpoints', () => {
  it('logs generation once per new row and reminder preference updates, and leaves Today and bootstrap untouched', async () => {
    const { h, api } = await start()
    const subjectId = await subject(api, 'Italian')
    await deadline(api, subjectId, { kind: 'quiz', title: 'Quiz 1', due_at: wire(Date.now() + 6 * HOUR) })
    await card(api, subjectId)

    await api('GET', '/api/companion/today')
    await api('GET', '/api/companion/bootstrap')
    expect(h.host.log.all().filter((e) => e.kind === 'reminder')).toHaveLength(0)
    expect((await api('GET', '/api/companion/today')).json.data).not.toHaveProperty('notifications')
    expect((await api('GET', '/api/companion/bootstrap')).json.data).not.toHaveProperty('notifications')

    await api('GET', '/api/notifications')
    await api('GET', '/api/notifications')
    const updated = await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { plan: false } } } })
    expect(updated.status).toBe(200)

    const events = h.host.log.all()
    const generated = events.filter((e) => e.kind === 'reminder' && e.action === 'generate')
    expect(generated.map((e) => [e.outcome, e.type, e.count]).sort()).toEqual([
      ['ok', 'deadline.due_soon', 1],
      ['ok', 'reviews.due', 1],
    ])
    const prefs = events.filter((e) => e.kind === 'prefs' && e.action === 'reminders.update')
    expect(prefs).toHaveLength(1)
    expect(prefs[0]!.outcome).toBe('ok')
    expect(JSON.stringify(events)).not.toContain('Quiz 1')
    expect(JSON.stringify(events)).not.toContain('Italian')
  })
})

/* ---------- AC-R-04: deferred on DEV-56 (D-10) ---------- */

describe('AC-R-04 plan.ready (deferred on DEV-56)', () => {
  // Spec §15 kill criteria: T1 calls ensure(store, date), which on main counts tombstoned plan-tasks as written
  // (D-10, fixed by DEV-56). T2 + T3 ship first; enable T1 together with AC-R-04 once DEV-56 is on main.
  it.fails('AC-R-04 (deferred until DEV-56): T1 plan.ready is generated for a day whose plan has tasks', async () => {
    const { api } = await start()
    const own = await api('POST', '/api/companion/plan-tasks', { id: crypto.randomUUID(), date: utcDay(Date.now()), kind: 'own', title: 'Revise joins', minutes: 20, position: 0 })
    expect(own.status).toBe(201)
    const rows = (await api('GET', '/api/notifications')).json.data as any[]
    expect(rows.map((r) => r.type)).toEqual(['plan.ready'])
    expect(rows[0]).toMatchObject({
      title: "Today's plan is ready",
      body: '1 task · about 20 min',
      payload: { date: utcDay(Date.now()), tasks: 1, minutes: 20, href: '/app' },
    })
  })
})
