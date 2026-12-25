// M5 acceptance A (DEV-120) on the self-hosted web host — API-level guards for the single-user surfaces, public /
// read-only / share pages and plan / usage state (AC-SU-09, AC-SU-10, AC-SU-11, AC-HOST-06).
// Every request goes through the real web host (createWebHost -> createApi -> SQLite store): no external calls, no spend.
// The former `it.fails` share guards are plain `it` since DEV-124 serves share links, the public card and the
// single-user join refusal; the class/institution pages themselves belong to DEV-122/125.
import { afterEach, describe, expect, it } from 'vitest'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { call, login, startHost, type Running } from './helpers.ts'

const running: Running[] = []
afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
})

async function start(): Promise<{ h: Running; token: string }> {
  const h = await startHost()
  running.push(h)
  const token = await login(h.base)
  return { h, token }
}

type H = Running
const api = (h: H, token: string, method: string, path: string, body?: unknown) =>
  call(h.base, method, path, { token, body })

/** Append one real spend row to the ledger the CLI, Spending and Usage share. */
function spend(h: H, cost = 0.02, cmd = 'companion_ask'): void {
  const row = { ts: new Date().toISOString(), course: '', cmd, provider: 'deepseek', model: 'm', prompt_tokens: 10, completion_tokens: 10, cost_usd: cost, cached: false }
  writeFileSync(join(h.dataDir, 'config', 'ledger.jsonl'), `${JSON.stringify(row)}\n`, { flag: 'a' })
}

async function seedCourse(h: H, token: string): Promise<{ id: string; itemId: string }> {
  const course = await api(h, token, 'POST', '/api/companion/subjects', { title: 'Biology', format: 'path' })
  expect(course.status).toBe(201)
  const itemId = crypto.randomUUID()
  const item = await api(h, token, 'POST', '/api/companion/items', {
    id: itemId, kind: 'page', subject_id: course.json.data.id, title: 'Photosynthesis notes',
    preview: 'Chlorophyll absorbs light.', meta: { template: 'blank', props: { fresh: true } }, source: 'made',
  })
  expect(item.status).toBe(201)
  return { id: course.json.data.id, itemId }
}

/* -------------------------------------------------------------------------- */
/* AC-SU-09: single-user surfaces                                              */
/* -------------------------------------------------------------------------- */

describe('M5-A single-user surfaces (AC-SU-09)', () => {
  it('the one account is real: individual organisation, local subscription, no invented members or teams', async () => {
    const { h, token } = await start()
    const me = await api(h, token, 'GET', '/api/auth/me')
    expect(me.status).toBe(200)
    expect(me.json.user.name).toBe('Ada')
    expect(me.json.organization).toMatchObject({ type: 'individual', is_owner: true, role: 'owner', plan: 'local' })
    expect(me.json.subscription).toMatchObject({ plan: 'local', is_active: true })
    // No fake membership/team/class rows are served: the hosted-only collections are absent on this host.
    for (const path of ['/api/companion/orgs', '/api/companion/classes', '/api/companion/teams']) {
      expect((await api(h, token, 'GET', path)).status).toBe(404)
    }
  })

  it('notifications are real rows and marking one read persists the read time', async () => {
    const { h, token } = await start()
    const course = await seedCourse(h, token)
    // A deadline due inside 24 hours materialises a real reminder row.
    const deadline = await api(h, token, 'POST', '/api/companion/deadlines', {
      subject_id: course.id, kind: 'quiz', title: 'Cells quiz', due_at: new Date(Date.now() + 12 * 3_600_000).toISOString(),
    })
    expect(deadline.status).toBe(201)
    const list = await api(h, token, 'GET', '/api/notifications')
    expect(list.status).toBe(200)
    expect(list.json.data.length).toBeGreaterThan(0)
    const first = list.json.data[0]
    expect(first.read_at).toBeNull()
    const read = await api(h, token, 'POST', `/api/notifications/${first.id}/read`)
    expect(read.status).toBe(200)
    expect(read.json.data.read_at).toBeTruthy()
    const again = await api(h, token, 'GET', '/api/notifications')
    expect(again.json.data.find((n: { id: number }) => n.id === first.id).read_at).toBeTruthy()
  })

  it('AC-SU-09 + AC-HOST-06: the class panel / course menu can make a real share link for a course', async () => {
    // The course menu's "Invite coursemates" and `CompanionClassPanel.invite()` call this; DEV-124 serves the link.
    const { h, token } = await start()
    const course = await seedCourse(h, token)
    const made = await api(h, token, 'POST', `/api/companion/subjects/${course.id}/share`, {})
    expect(made.status).toBe(200)
    expect(made.json.data).toMatchObject({ subject_id: course.id, role: 'owner', members_count: 1 })
    expect(typeof made.json.data.url).toBe('string')
    expect(typeof made.json.data.code).toBe('string')
    // Real single-user state: only the owner, never invented members or progress.
    expect(made.json.data.members).toHaveLength(1)
    expect(made.json.data.members[0]).toMatchObject({ you: true, role: 'owner', progress: null })
    const view = await api(h, token, 'GET', `/api/companion/shares/${made.json.data.id}`)
    expect(view.status).toBe(200)
    expect(view.json.data.members_count).toBe(1)
  })
})

/* -------------------------------------------------------------------------- */
/* AC-SU-10: plan, quota, subscription, payment, credits                       */
/* -------------------------------------------------------------------------- */

describe('M5-A plan, usage and billing state (AC-SU-10)', () => {
  it('usage reports the real ledger spend with a self-hosted state, and no plan quota, credits or packs', async () => {
    const { h, token } = await start()
    spend(h, 0.02)
    const usage = await api(h, token, 'GET', '/api/companion/usage')
    expect(usage.status).toBe(200)
    const u = usage.json.data
    expect(u).toMatchObject({ plan: 'local', self_hosted: true, own_key: true, today_usd: 0.02, week_usd: 0.02 })
    expect(u.caps).toEqual({ run_usd: 1, day_usd: 2 })
    expect(u.credits).toBe(0)
    expect(u.packs).toEqual([])
    expect(u.on).toEqual([{ stage: 'companion_ask', usd: 0.02, percent: 100 }])
  })

  it('allowance is unmetered: no plan limit, no plan usage and no top-up credits', async () => {
    const { h, token } = await start()
    const res = await api(h, token, 'GET', '/api/allowance')
    expect(res.status).toBe(200)
    const lessons = res.json.data.lessons
    expect(lessons).toMatchObject({ metered: false, plan_limit: null, plan_used: 0, plan_remaining: 0, topup_remaining: 0, unmetered: true })
    expect(res.json.data.packs).toEqual([])
  })

  it('billing, order, subscription, credit and checkout routes never answer with a fake success', async () => {
    const { h, token } = await start()
    const probes: [string, string, unknown?][] = [
      ['GET', '/api/companion/billing'],
      ['GET', '/api/companion/subscription'],
      ['GET', '/api/companion/orders'],
      ['GET', '/api/companion/invoices'],
      ['GET', '/api/companion/credits'],
      ['GET', '/api/companion/plan'],
      ['POST', '/api/companion/checkout', {}],
    ]
    for (const [method, path, body] of probes) {
      const res = await api(h, token, method, path, body)
      expect(res.status, `${method} ${path}`).toBe(404)
    }
  })
})

/* -------------------------------------------------------------------------- */
/* AC-SU-11 + AC-HOST-06: public, read-only and share pages                    */
/* -------------------------------------------------------------------------- */

describe('M5-A public, read-only and share pages (AC-SU-11, AC-HOST-06)', () => {
  it('pass guard: private content refuses a request with no session or a bad token', async () => {
    const { h, token } = await start()
    const course = await seedCourse(h, token)
    for (const path of [`/api/companion/items/${course.itemId}`, `/api/companion/subjects/${course.id}`]) {
      expect((await call(h.base, 'GET', path)).status).toBe(401)
      expect((await call(h.base, 'GET', path, { token: 'not-a-session' })).status).toBe(401)
    }
    // Another user's nonexistent share id is not leaked either.
    expect((await api(h, token, 'GET', '/api/companion/shares/00000000-0000-4000-8000-000000000001')).status).toBe(404)
  })

  it('AC-SU-11 + AC-HOST-06: a share code opens a read-only card without a session, and a replaced code stops working', async () => {
    const { h, token } = await start()
    const course = await seedCourse(h, token)
    const made = await api(h, token, 'POST', `/api/companion/subjects/${course.id}/share`, {})
    expect(made.status).toBe(200)
    const code = made.json.data.code as string
    // Signed out: the public link shows the card and the owner's content (read-only), not a 401 sign-in wall.
    const card = await call(h.base, 'GET', `/api/public/shares/${encodeURIComponent(code)}`)
    expect(card.status).toBe(200)
    expect(card.json.data).toMatchObject({ code, title: 'Biology', by: 'Ada', members: 1 })
    // A code that does not exist is refused as not found, not as a sign-in prompt.
    expect((await call(h.base, 'GET', '/api/public/shares/not-a-real-code')).status).toBe(404)
    // New link: the old code stops working; the new one still opens the card.
    const rotated = await api(h, token, 'POST', `/api/companion/shares/${made.json.data.id}/code`, {})
    expect(rotated.status).toBe(200)
    expect(rotated.json.data.code).not.toBe(code)
    expect((await call(h.base, 'GET', `/api/public/shares/${encodeURIComponent(code)}`)).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/public/shares/${encodeURIComponent(rotated.json.data.code)}`)).status).toBe(200)
  })

  it('AC-SU-11: joining a share link answers a clear single-user explanation instead of 404 Not found', async () => {
    const { h, token } = await start()
    const course = await seedCourse(h, token)
    const made = await api(h, token, 'POST', `/api/companion/subjects/${course.id}/share`, {})
    expect(made.status).toBe(200)
    const join = await api(h, token, 'POST', `/api/companion/shares/join/${encodeURIComponent(made.json.data.code)}`, {})
    expect(join.status).toBe(403)
    expect(join.json.code).toBe('single_user')
    expect(join.json.message).toMatch(/single-user/i)
    expect(join.json.message.length).toBeGreaterThan(10)
  })
})
