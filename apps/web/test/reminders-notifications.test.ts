// D-8 reminders (AC-PLN-09) host API guards: notification materialization and read endpoints, and the reminders
// preferences merge. Every request goes through the real web host (createWebHost -> createApi -> SQLite store).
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

/** T1 has its own suite (AC-R-04); silence it so the exact row lists in the T2/T3 and list tests stay about their type. */
async function planOff(api: Api) {
  const res = await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { plan: false } } } })
  expect(res.status).toBe(200)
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
    await planOff(api)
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
    await planOff(api)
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
    await planOff(api)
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
    const off = await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { plan: false, deadlines: false } } } })
    expect(off.status).toBe(200)
    expect(off.json.user.preferences.companion.reminders).toEqual({ plan: false, deadlines: false })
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
    expect(((await api('GET', '/api/notifications')).json.data as any[]).map((r) => r.type).sort()).toEqual(['deadline.due_soon', 'plan.ready', 'reviews.due'])

    const off = await start()
    const other = await subject(off.api)
    await off.api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { reviews: false } } } })
    await card(off.api, other)
    expect(((await off.api('GET', '/api/notifications')).json.data as any[]).map((r) => r.type).sort()).toEqual(['plan.ready'])
    await off.api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { reviews: true } } } })
    expect(((await off.api('GET', '/api/notifications')).json.data as any[]).map((r) => r.type).sort()).toEqual(['plan.ready', 'reviews.due'])
  })
})

/* ---------- AC-R-08: read endpoint, ordering and the 50-row cap ---------- */

describe('AC-R-08 notifications list and read endpoint', () => {
  it('returns the newest 50 first, marks read idempotently and 404s unknown ids', async () => {
    const { api } = await start()
    await planOff(api)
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
      ['ok', 'plan.ready', 1],
      ['ok', 'reviews.due', 1],
    ])
    const prefs = events.filter((e) => e.kind === 'prefs' && e.action === 'reminders.update')
    expect(prefs).toHaveLength(1)
    expect(prefs[0]!.outcome).toBe('ok')
    expect(JSON.stringify(events)).not.toContain('Quiz 1')
    expect(JSON.stringify(events)).not.toContain('Italian')
  })
})

/* ---------- AC-R-04: T1 plan.ready ---------- */

describe('AC-R-04 plan.ready', () => {
  it('generates one plan.ready row for a day whose plan has tasks, with the task count and minutes, and stays idempotent', async () => {
    const { api } = await start()
    const date = utcDay(Date.now())
    const own = await api('POST', '/api/companion/plan-tasks', { id: crypto.randomUUID(), date, kind: 'own', title: 'Revise joins', minutes: 20, position: 0 })
    expect(own.status).toBe(201)

    const first = await api('GET', '/api/notifications')
    expect(first.status).toBe(200)
    const rows = first.json.data as any[]
    expect(rows).toHaveLength(1)
    const [row] = rows
    expect(row).toMatchObject({
      type: 'plan.ready',
      title: "Today's plan is ready",
      body: '1 task · about 20 min',
      read_at: null,
      payload: { date, tasks: 1, minutes: 20, href: '/app' },
    })
    expect(Number.isInteger(row.id)).toBe(true)
    expect(row.created_at).toBe(wire(Date.parse(row.created_at)))
    expect(row).not.toHaveProperty('user_id')

    // Idempotent: plan.ready:{date} already exists, so another read returns the same row and adds nothing.
    const again = await api('GET', '/api/notifications')
    expect(again.status).toBe(200)
    expect(again.json.data.map((r: any) => r.id)).toEqual([row.id])
  })

  it('builds the day plan through ensure() and writes the plural wording with the summed minutes', async () => {
    const { api } = await start()
    const subjectId = await subject(api, 'Italian')
    await deadline(api, subjectId, { kind: 'quiz', title: 'Quiz 1', due_at: wire(Date.now() + 6 * HOUR) })
    await deadline(api, subjectId, { kind: 'final', title: 'Final', due_at: wire(Date.now() + 10 * HOUR) })

    const res = await api('GET', '/api/notifications')
    expect(res.status).toBe(200)
    const rows = (res.json.data as any[]).filter((r) => r.type === 'plan.ready')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      title: "Today's plan is ready",
      body: '2 tasks · about 50 min',
      payload: { date: utcDay(Date.now()), tasks: 2, minutes: 50, href: '/app' },
    })

    // Today sees the same plan ensure() built for the reminder.
    const today = await api('GET', '/api/companion/today')
    expect(today.status).toBe(200)
    expect(today.json.data.plan.tasks).toHaveLength(2)
    expect(today.json.data.plan.minutes).toBe(50)
  })

  it('does not generate plan.ready while the plan switch is off, and keeps rows that already exist', async () => {
    const { api } = await start()
    const date = utcDay(Date.now())
    const own = await api('POST', '/api/companion/plan-tasks', { id: crypto.randomUUID(), date, kind: 'own', title: 'Revise joins', minutes: 20, position: 0 })
    expect(own.status).toBe(201)

    const off = await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { plan: false } } } })
    expect(off.status).toBe(200)
    expect(off.json.user.preferences.companion.reminders).toEqual({ plan: false })
    expect((await api('GET', '/api/notifications')).json.data).toEqual([])

    await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { plan: true } } } })
    const generated = await api('GET', '/api/notifications')
    expect(generated.status).toBe(200)
    expect(generated.json.data).toHaveLength(1)
    expect(generated.json.data[0].type).toBe('plan.ready')
    const keptId = generated.json.data[0].id

    await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { plan: false } } } })
    const kept = await api('GET', '/api/notifications')
    expect(kept.json.data).toHaveLength(1)
    expect(kept.json.data[0].id).toBe(keptId)
  })

  it('logs one reminder.generate event per inserted row, only when the switch is on, and never logs the title or body', async () => {
    const { h, api } = await start()
    const date = utcDay(Date.now())
    await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { plan: false } } } })
    const own = await api('POST', '/api/companion/plan-tasks', { id: crypto.randomUUID(), date, kind: 'own', title: 'Revise joins', minutes: 20, position: 0 })
    expect(own.status).toBe(201)

    const generates = () => h.host.log.all().filter((e) => e.kind === 'reminder' && e.action === 'generate')
    expect((await api('GET', '/api/notifications')).json.data).toEqual([])
    expect(generates()).toHaveLength(0)

    await api('PATCH', '/api/auth/profile', { preferences: { companion: { reminders: { plan: true } } } })
    expect((await api('GET', '/api/notifications')).json.data).toHaveLength(1)
    expect(generates()).toEqual([expect.objectContaining({ outcome: 'ok', type: 'plan.ready', count: 1 })])

    // A second read finds the dedupe_key and inserts nothing: no second event.
    expect((await api('GET', '/api/notifications')).json.data).toHaveLength(1)
    expect(generates()).toHaveLength(1)

    const logged = JSON.stringify(h.host.log.all())
    expect(logged).not.toContain("Today's plan is ready")
    expect(logged).not.toContain('Revise joins')
  })
})
