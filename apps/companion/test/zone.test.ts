import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { browserZone, setZone } from '../merged/app/companion/time.ts'
import { zoneFor } from '../merged/shell/src/api/zone.ts'
import { testApi, uuid } from './helpers.ts'

let t: ReturnType<typeof testApi>
beforeEach(() => { t = testApi() })
afterEach(() => {
  vi.useRealTimers()
  setZone(undefined)
  t.done()
})

const rows = (c: string, data: Record<string, unknown>) => t.post(`/companion/${c}`, { id: uuid(), ...data }).then((r) => {
  expect(r.status, JSON.stringify(r.json)).toBe(201)
  return r.data
})

describe('the zone "today" is read on', () => {
  it('uses the active goal, else the saved preference, else this computer', async () => {
    expect(zoneFor(t.store)).toBe(browserZone())

    await t.patch('/auth/profile', { preferences: { companion: { timezone: 'Pacific/Kiritimati' } } })
    expect(zoneFor(t.store)).toBe('Pacific/Kiritimati')

    const goal = await rows('goals', { title: 'Term', kind: 'term', timezone: 'Europe/Lisbon' })
    expect(zoneFor(t.store)).toBe('Europe/Lisbon')

    await t.patch(`/companion/goals/${goal.id}`, { status: 'done' })
    expect(zoneFor(t.store)).toBe('Pacific/Kiritimati')
  })

  it('ignores a saved value that is not a zone', async () => {
    await t.patch('/auth/profile', { preferences: { companion: { timezone: 'Mars/Olympus' } } })
    expect(zoneFor(t.store)).toBe(browserZone())
  })
})

describe('today with no active goal', () => {
  it('reads the day, counts reviews due and words plan details on the saved preference', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-12-24T12:00:00Z'))
    await t.patch('/auth/profile', { preferences: { companion: { timezone: 'Pacific/Kiritimati' } } })
    const subject = await rows('subjects', { title: 'Probe' })
    await rows('deadlines', { subject_id: subject.id, kind: 'assignment', title: 'Zone probe deadline', due_at: '2027-01-09T10:00:59.999Z' })
    await rows('cards', { subject_id: subject.id, front: 'probe', due_at: '2026-12-25T10:00:59.999Z' })

    const today = (await t.get('/companion/today')).data
    expect(today.date).toBe('2026-12-25')
    expect(today.plan.tasks.find((task: any) => task.title === 'Work on Zone probe deadline')?.detail).toContain('due Sun 10 Jan 00:00')

    const pinned = (await t.get('/companion/today?date=2026-12-25')).data
    expect(pinned.date).toBe('2026-12-25')
    expect(pinned.reviews_due).toBe(0)
  })
})
