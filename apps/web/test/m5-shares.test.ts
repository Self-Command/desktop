// DEV-124 (M5 server B): read-only course share links, the public share page data, course logo upload/read and the
// single-user surface data. Every request goes through the real web host (auth gate, rate limit, SQLite store).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { redactSecretPath } from '../src/app.ts'
import { PublicShareLimiter } from '../src/public-limit.ts'
import { call, login, PNG, startHost, type Running } from './helpers.ts'

const running: Running[] = []
afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
}, 20_000)

const DAY = 86_400_000

async function start(overrides: Parameters<typeof startHost>[0] = {}) {
  const h = await startHost(overrides)
  running.push(h)
  const token = await login(h.base)
  const api = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => call(h.base, method, path, { token, body, headers })
  return { h, token, api }
}

async function makeCourse(api: (method: string, path: string, body?: unknown) => Promise<any>, title = 'Psychology 101', extra: Record<string, unknown> = {}) {
  const res = await api('POST', '/api/companion/subjects', { title, code: 'PSY101', color: 'c8', ...extra })
  expect(res.status, res.text).toBe(201)
  return res.json.data
}

function fileForm(field: string, name: string, type: string, bytes: Buffer, extra: Record<string, string> = {}): FormData {
  const form = new FormData()
  form.append(field, new File([new Uint8Array(bytes)], name, { type }))
  for (const [key, value] of Object.entries(extra)) form.append(key, value)
  return form
}

const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('dev-124 share file body')])

/** A topic, a deadline, a session, an uploaded file and one generated lesson with a block and a question. */
async function seedCourse(h: Running, api: (method: string, path: string, body?: unknown) => Promise<any>, title = 'Psychology 101') {
  const subject = await makeCourse(api, title)
  const topic = await api('POST', '/api/companion/topics', { subject_id: subject.id, title: 'Week 1 · Memory', summary: 'How memory works', position: 0 })
  expect(topic.status, topic.text).toBe(201)
  const deadline = await api('POST', '/api/companion/deadlines', { subject_id: subject.id, kind: 'quiz', title: 'Quiz 1', due_at: '2026-12-30T09:00:00Z', weight_pct: 20 })
  expect(deadline.status, deadline.text).toBe(201)
  const session = await api('POST', '/api/companion/sessions', { subject_id: subject.id, title: 'Lecture 1', starts_at: '2026-12-26T09:00:00Z', ends_at: '2026-12-26T10:30:00Z', location: 'Room 4' })
  expect(session.status, session.text).toBe(201)
  const upload = await api('POST', '/api/companion/items/upload', fileForm('file', 'slides.pdf', 'application/pdf', PDF, { subject_id: subject.id }))
  expect(upload.status, upload.text).toBe(201)

  // Lesson content is normally written by the engine; seed the records the reader produces for a finished lesson.
  const store = h.host.api.store
  const course = store.add('course', null, {
    uuid: crypto.randomUUID(), slug: null, title, topic: title, language: 'en', status: 'ready',
    settings: { companion_subject_id: subject.id },
  })
  const node = store.add('node', course.id, {
    course_id: course.id, key: `week_1_${topic.json.data.id.replace(/-/g, '').slice(-12)}`, title: 'Week 1 · Memory',
    summary: 'How memory works', status: 'ready', topic_id: topic.json.data.id, position: 0, layer: 0, track: 'core',
  })
  store.save('node', node, false)
  const block = store.add('block', node.id, { node_id: node.id, position: 0, type: 'explainer', payload: { markdown: 'Memory has three stages.' } })
  const assessment = store.add('assessment', node.id, {
    node_id: node.id, block_id: block.id, kind: 'mcq', prompt: 'What holds ~7 items?', options: ['Short-term memory', 'Long-term memory'],
    answer_key: { correct_option_id: '0' }, grader: 'deterministic', max_score: 10, position: 0,
  })
  store.add('attempt', assessment.id, { assessment_id: assessment.id, score: 10, passed: true, response: { choice: '0' }, grader_meta: { status: 'graded' } })
  store.put('subjects', { ...store.get('subjects', subject.id)!, generated_course_id: course.id })
  store.put('topics', { ...store.get('topics', topic.json.data.id)!, node_id: node.id })
  return { subject, topic: topic.json.data, deadline: deadline.json.data, session: session.json.data, upload: upload.json.data }
}

describe('owner share links (Bearer)', () => {
  it('creates one link per course, is idempotent, and records share_id on the subject', async () => {
    const { api, h } = await start()
    const course = await makeCourse(api)
    const first = await api('POST', `/api/companion/subjects/${course.id}/share`)
    expect(first.status, first.text).toBe(200)
    const view = first.json.data
    expect(view.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(view.code).toMatch(/^[A-Za-z0-9_-]{32}$/)
    expect(view.url).toBe(`${h.base}/shared/${view.code}`)
    expect(view).toMatchObject({
      title: 'Psychology 101', subject_id: course.id, role: 'owner',
      members_count: 1, limit: null, friends: false, feed: [], class: null,
      read_only: true, single_user: true,
    })
    expect(view.members).toEqual([{ name: 'Ada', initials: 'A', hue: 0, you: true, role: 'owner', progress: null }])
    expect(Date.parse(view.expires_at) - Date.now()).toBeGreaterThan(29 * DAY)
    expect(Date.parse(view.expires_at) - Date.now()).toBeLessThan(31 * DAY)
    expect(view.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/)

    // The panel knows a link exists from the subject row, and a signed-in read returns the same view.
    expect((await api('GET', `/api/companion/subjects/${course.id}`)).json.data.share_id).toBe(view.id)
    const read = await api('GET', `/api/companion/shares/${view.id}`)
    expect(read.status).toBe(200)
    expect(read.json.data).toEqual(view)
    // Editing the course later keeps its share_id (only known fields are patched).
    await api('PATCH', `/api/companion/subjects/${course.id}`, { title: 'Psychology 101 · v2' })
    expect((await api('GET', `/api/companion/subjects/${course.id}`)).json.data.share_id).toBe(view.id)

    // Asking again keeps the same link: an invite click must never invalidate one already sent.
    const again = await api('POST', `/api/companion/subjects/${course.id}/share`)
    expect(again.status).toBe(200)
    expect(again.json.data.id).toBe(view.id)
    expect(again.json.data.code).toBe(view.code)
    // A bad expiry is refused even when the link already exists (no silent 200 on a stale link).
    const bad = await api('POST', `/api/companion/subjects/${course.id}/share`, { expires_in_days: 9999 })
    expect(bad.status).toBe(422)
    expect(bad.json.errors.expires_in_days).toBeTruthy()
    expect((await api('GET', `/api/companion/shares/${view.id}`)).json.data.code).toBe(view.code)
  })

  it('accepts an explicit expiry (1–365 days or null) and refuses anything else with 422', async () => {
    const { api } = await start()
    const course = await makeCourse(api)
    for (const bad of [0, 366, -1, 1.5, '30']) {
      const res = await api('POST', `/api/companion/subjects/${course.id}/share`, { expires_in_days: bad })
      expect(res.status, JSON.stringify(bad)).toBe(422)
      expect(res.json.errors.expires_in_days).toBeTruthy()
    }
    const week = await api('POST', `/api/companion/subjects/${course.id}/share`, { expires_in_days: 7 })
    expect(week.status).toBe(200)
    expect(Date.parse(week.json.data.expires_at) - Date.now()).toBeGreaterThan(6 * DAY)
    expect(Date.parse(week.json.data.expires_at) - Date.now()).toBeLessThan(8 * DAY)

    const other = await makeCourse(api, 'Forever Course')
    const forever = await api('POST', `/api/companion/subjects/${other.id}/share`, { expires_in_days: null })
    expect(forever.status).toBe(200)
    expect(forever.json.data.expires_at).toBeNull()

    expect((await api('POST', '/api/companion/subjects/00000000-0000-0000-0000-000000000000/share')).status).toBe(404)
    expect((await api('POST', '/api/companion/subjects/not-a-uuid/share')).status).toBe(404)
  })

  it('rotates the code (old link dies at once) and revokes idempotently', async () => {
    const { api, h } = await start()
    const course = await makeCourse(api)
    const made = (await api('POST', `/api/companion/subjects/${course.id}/share`)).json.data
    expect((await call(h.base, 'GET', `/api/public/shares/${made.code}`)).status).toBe(200)

    const rotated = await api('POST', `/api/companion/shares/${made.id}/code`)
    expect(rotated.status, rotated.text).toBe(200)
    expect(rotated.json.data.id).toBe(made.id)
    expect(rotated.json.data.code).not.toBe(made.code)
    expect(rotated.json.data.url).toBe(`${h.base}/shared/${rotated.json.data.code}`)
    expect((await call(h.base, 'GET', `/api/public/shares/${made.code}`)).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/public/shares/${rotated.json.data.code}`)).status).toBe(200)

    expect((await api('DELETE', `/api/companion/shares/${made.id}`)).status).toBe(204)
    expect((await api('DELETE', `/api/companion/shares/${made.id}`)).status).toBe(204)
    expect((await call(h.base, 'GET', `/api/public/shares/${rotated.json.data.code}`)).status).toBe(404)
    expect((await api('GET', `/api/companion/shares/${made.id}`)).status).toBe(410)
    expect((await api('GET', `/api/companion/shares/${made.id}`)).json.code).toBe('share_revoked')
    expect((await api('GET', `/api/companion/subjects/${course.id}`)).json.data.share_id).toBeNull()
    expect((await api('POST', `/api/companion/shares/${made.id}/code`)).status).toBe(410)

    expect((await api('GET', `/api/companion/shares/${crypto.randomUUID()}`)).status).toBe(404)
    expect((await api('GET', '/api/companion/shares/nope')).status).toBe(404)
    expect((await api('DELETE', `/api/companion/shares/${crypto.randomUUID()}`)).status).toBe(404)
    expect((await api('POST', `/api/companion/shares/${crypto.randomUUID()}/code`)).status).toBe(404)
  })

  it('401s every share, logo, single-user and billing route without a session', async () => {
    const { h } = await start()
    const subject = crypto.randomUUID()
    const share = crypto.randomUUID()
    for (const [method, path] of [
      ['POST', `/api/companion/subjects/${subject}/share`],
      ['GET', `/api/companion/shares/${share}`],
      ['POST', `/api/companion/shares/${share}/code`],
      ['DELETE', `/api/companion/shares/${share}`],
      ['POST', `/api/companion/shares/join/${'a'.repeat(32)}`],
      ['DELETE', `/api/companion/shares/${share}/membership`],
      ['POST', `/api/companion/shares/${share}/items`],
      ['POST', `/api/companion/shares/${share}/cards`],
      ['POST', `/api/companion/subjects/${subject}/logo`],
      ['GET', '/api/companion-logos/0123456789abcdef01234567'],
      ['GET', '/api/companion/single-user'],
      ['POST', '/api/billing/topup'],
    ] as const) {
      const res = await call(h.base, method, path, { body: ['POST'].includes(method) && !path.endsWith('/topup') ? {} : undefined })
      expect(res.status, `${method} ${path}`).toBe(401)
    }
  })
})

describe('public read-only share (no Bearer)', () => {
  it('returns the card and the course outline, and nothing from another course', async () => {
    const { api, h } = await start()
    const seeded = await seedCourse(h, api, 'Psychology 101')
    const other = await seedCourse(h, api, 'Other Secret Course')
    const share = (await api('POST', `/api/companion/subjects/${seeded.subject.id}/share`)).json.data

    const res = await call(h.base, 'GET', `/api/public/shares/${share.code}`)
    expect(res.status, res.text).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('x-request-id')).toBeTruthy()

    const card = res.json.data
    expect(card).toMatchObject({
      code: share.code, title: 'Psychology 101', course_code: 'PSY101', color: 'c8', by: 'Ada',
      topics: 1, files: 1, dates: 1, members: 1,
      url: `${h.base}/shared/${share.code}`, read_only: true, expires_at: share.expires_at, logo_url: null,
    })
    expect(card.course).toMatchObject({ title: 'Psychology 101', code: 'PSY101', color: 'c8', icon: null, lecturer: null, format: 'weeks' })
    expect(card.course.topics).toHaveLength(1)
    expect(card.course.topics[0]).toMatchObject({ id: seeded.topic.id, parent_id: null, title: 'Week 1 · Memory', summary: 'How memory works', position: 0 })
    expect(card.course.deadlines).toEqual([{ id: seeded.deadline.id, title: 'Quiz 1', kind: 'quiz', due_at: '2026-12-30T09:00:00+00:00', weight_pct: 20, status: 'upcoming' }])
    expect(card.course.sessions).toEqual([{ id: seeded.session.id, title: 'Lecture 1', starts_at: '2026-12-26T09:00:00+00:00', ends_at: '2026-12-26T10:30:00+00:00', location: 'Room 4', cancelled: false }])
    expect(card.course.materials).toHaveLength(1)
    expect(card.course.materials[0]).toMatchObject({ id: seeded.upload.id, title: 'slides.pdf', kind: 'file', mime: 'application/pdf', size: PDF.length })
    expect(card.course.materials[0].url).toBe(`/api/public/shares/${share.code}/files/${seeded.upload.id}`)

    // The generated lesson rides along with its blocks and the question, but never the answer key or anyone's attempt.
    const lesson = card.course.topics[0].lessons[0]
    expect(lesson).toMatchObject({ title: 'Week 1 · Memory', summary: 'How memory works', status: 'ready' })
    expect(lesson.blocks).toHaveLength(1)
    expect(lesson.blocks[0]).toMatchObject({ type: 'explainer', payload: { markdown: 'Memory has three stages.' } })
    expect(lesson.assessments).toHaveLength(1)
    expect(lesson.assessments[0]).toMatchObject({ kind: 'mcq', prompt: 'What holds ~7 items?', options: [{ id: '0', text: 'Short-term memory' }, { id: '1', text: 'Long-term memory' }], max_score: 10 })
    expect(lesson.assessments[0].answer_key).toBeUndefined()
    expect(lesson.assessments[0].attempts).toBeUndefined()
    expect(lesson.assessments[0].attempt_summary).toBeUndefined()
    expect(JSON.stringify(card)).not.toContain('correct_option_id')

    // No other course, and no internal identifiers beyond the share code and its own rows.
    const text = JSON.stringify(card)
    expect(text).not.toContain('Other Secret Course')
    expect(text).not.toContain(other.subject.id)
    expect(text).not.toContain(other.topic.id)
    expect(card.subject_id).toBeUndefined()
    expect(card.share_id).toBeUndefined()

    // HEAD works without a body; edits to the course show on the next read (live view, not a snapshot).
    const head = await call(h.base, 'HEAD', `/api/public/shares/${share.code}`)
    expect(head.status).toBe(200)
    expect(head.text).toBe('')
    await api('PATCH', `/api/companion/subjects/${seeded.subject.id}`, { title: 'Psychology 101 · Updated' })
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}`)).json.data.title).toBe('Psychology 101 · Updated')

    // Deleting the course ends the share.
    expect((await api('DELETE', `/api/companion/subjects/${seeded.subject.id}`)).status).toBe(204)
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}`)).status).toBe(404)
  })

  it('serves only the shared course files, and refuses unknown tokens uniformly', async () => {
    const { api, h } = await start()
    const seeded = await seedCourse(h, api, 'Biology')
    const other = await seedCourse(h, api, 'Chemistry')
    const share = (await api('POST', `/api/companion/subjects/${seeded.subject.id}/share`)).json.data

    const own = await call(h.base, 'GET', `/api/public/shares/${share.code}/files/${seeded.upload.id}`)
    expect(own.status, own.text).toBe(200)
    expect(Buffer.from(await (await fetch(`${h.base}/api/public/shares/${share.code}/files/${seeded.upload.id}`)).arrayBuffer()).equals(PDF)).toBe(true)
    expect(own.headers.get('cache-control')).toBe('no-store')
    expect(own.headers.get('referrer-policy')).toBe('no-referrer')

    // Another course's file — even the owner's own — is not reachable through this token; neither is a topic id.
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}/files/${other.upload.id}`)).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}/files/not-a-uuid`)).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}/files/${seeded.topic.id}`)).status).toBe(404)

    for (const bad of ['a'.repeat(32), 'short', 'bad!token', 'A'.repeat(31)]) {
      const res = await call(h.base, 'GET', `/api/public/shares/${bad}`)
      expect(res.status, bad).toBe(404)
      expect(res.json).toEqual({ message: 'Not found.' })
    }
    expect((await call(h.base, 'GET', `/api/public/shares/${'a'.repeat(32)}`)).json).toEqual({ message: 'Not found.' })

    // Public paths are read-only: no write verb is answered there, with or without a session.
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const res = await call(h.base, method, `/api/public/shares/${share.code}`, { body: {} })
      expect(res.status).toBe(405)
      expect(res.headers.get('x-content-type-options')).toBe('nosniff')
      expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    }
  })

  it('reaches public pages signed out, while every other API still needs a session', async () => {
    const { api, h } = await start()
    const seeded = await seedCourse(h, api, 'Public Check')
    const share = (await api('POST', `/api/companion/subjects/${seeded.subject.id}/share`)).json.data

    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}`)).status).toBe(200)
    expect((await call(h.base, 'GET', `/api/companion/subjects/${seeded.subject.id}`)).status).toBe(401)
    expect((await call(h.base, 'GET', `/api/companion/shares/${share.id}`)).status).toBe(401)
    expect((await call(h.base, 'GET', `/api/companion/items/${seeded.upload.id}`)).status).toBe(401)
    // The SPA shell for the public route is served like any other route.
    expect((await call(h.base, 'GET', `/shared/${share.code}`)).status).toBe(200)
  })
})

describe('expiry and revocation with a virtual clock', () => {
  it('expires a link after its days, clears share_id on the owner read, and can be replaced', async () => {
    let clock = Date.parse('2026-12-25T12:00:00Z')
    const { api, h } = await start({ now: () => clock })
    const course = await makeCourse(api)
    const made = (await api('POST', `/api/companion/subjects/${course.id}/share`, { expires_in_days: 1 })).json.data
    expect(made.expires_at).toBe('2026-12-26T12:00:00+00:00')
    expect((await call(h.base, 'GET', `/api/public/shares/${made.code}`)).status).toBe(200)

    clock += 2 * DAY
    expect((await call(h.base, 'GET', `/api/public/shares/${made.code}`)).status).toBe(404)
    const owner = await api('GET', `/api/companion/shares/${made.id}`)
    expect(owner.status).toBe(410)
    expect(owner.json.code).toBe('share_expired')
    expect((await api('GET', `/api/companion/subjects/${course.id}`)).json.data.share_id).toBeNull()

    // Rotating an expired link brings it back with a new code and a fresh expiry.
    const rotated = await api('POST', `/api/companion/shares/${made.id}/code`, { expires_in_days: 2 })
    expect(rotated.status).toBe(200)
    expect(rotated.json.data.code).not.toBe(made.code)
    expect(rotated.json.data.expires_at).toBe('2026-12-29T12:00:00+00:00')
    expect((await call(h.base, 'GET', `/api/public/shares/${made.code}`)).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/public/shares/${rotated.json.data.code}`)).status).toBe(200)

    // An expired link is replaced (a new row) when the owner creates a share again.
    clock += 3 * DAY
    expect((await call(h.base, 'GET', `/api/public/shares/${rotated.json.data.code}`)).status).toBe(404)
    const fresh = await api('POST', `/api/companion/subjects/${course.id}/share`)
    expect(fresh.status).toBe(200)
    expect(fresh.json.data.id).not.toBe(made.id)
    expect((await call(h.base, 'GET', `/api/public/shares/${fresh.json.data.code}`)).status).toBe(200)
    // The superseded row is revoked, so the one-live-link index still holds.
    expect((await api('GET', `/api/companion/shares/${made.id}`)).status).toBe(410)
  })

  it('a never-expiring link has no expires_at and stays readable', async () => {
    let clock = Date.parse('2026-12-25T12:00:00Z')
    const { api, h } = await start({ now: () => clock })
    const course = await makeCourse(api)
    const made = (await api('POST', `/api/companion/subjects/${course.id}/share`, { expires_in_days: null })).json.data
    expect(made.expires_at).toBeNull()
    clock += 400 * DAY
    expect((await call(h.base, 'GET', `/api/public/shares/${made.code}`)).status).toBe(200)
  })
})

describe('single-user semantics (AC-SU-09 / AC-SU-10)', () => {
  it('refuses join, leave and class sharing with one plain single-user message and no side effects', async () => {
    const { api, h } = await start()
    const seeded = await seedCourse(h, api, 'Algebra')
    const before = (await api('GET', '/api/companion/subjects')).json.data.length
    const share = (await api('POST', `/api/companion/subjects/${seeded.subject.id}/share`)).json.data

    const join = await api('POST', `/api/companion/shares/join/${share.code}`)
    expect(join.status).toBe(403)
    expect(join.json).toEqual({ code: 'single_user', message: expect.stringMatching(/single-user instance.*read-only/) })
    expect((await api('POST', `/api/companion/shares/join/${'b'.repeat(32)}`)).status).toBe(404)

    const leave = await api('DELETE', `/api/companion/shares/${share.id}/membership`)
    expect(leave.status).toBe(403)
    expect(leave.json.message).toMatch(/only member/)
    const items = await api('POST', `/api/companion/shares/${share.id}/items`, { item_id: seeded.upload.id })
    expect(items.status).toBe(403)
    expect(items.json.message).toMatch(/single-user/)
    const cards = await api('POST', `/api/companion/shares/${share.id}/cards`, { card_ids: [crypto.randomUUID()] })
    expect(cards.status).toBe(403)
    expect(cards.json.message).toMatch(/single-user/)

    // Unknown shares are 404 before any refusal; a revoked link is gone (410).
    for (const [method, path, body] of [
      ['DELETE', `/api/companion/shares/${crypto.randomUUID()}/membership`, undefined],
      ['POST', `/api/companion/shares/${crypto.randomUUID()}/items`, {}],
      ['POST', `/api/companion/shares/${crypto.randomUUID()}/cards`, {}],
    ] as const) {
      expect((await api(method, path, body)).status).toBe(404)
    }
    await api('DELETE', `/api/companion/shares/${share.id}`)
    expect((await api('DELETE', `/api/companion/shares/${share.id}/membership`)).status).toBe(410)
    expect((await api('POST', `/api/companion/shares/${share.id}/items`, {})).status).toBe(410)
    expect((await api('POST', `/api/companion/shares/${share.id}/cards`, {})).status).toBe(410)
    // Nothing was copied, added or claimed: still one course, one member.
    expect((await api('GET', '/api/companion/subjects')).json.data.length).toBe(before)
    const view = await api('GET', `/api/companion/shares/${share.id}`)
    expect(view.status).toBe(410)
  })

  it('a deleted course makes its share 404 on owner, public and multi-user routes alike', async () => {
    const { api, h } = await start()
    const seeded = await seedCourse(h, api, 'Gone Course')
    const share = (await api('POST', `/api/companion/subjects/${seeded.subject.id}/share`)).json.data
    expect((await api('DELETE', `/api/companion/subjects/${seeded.subject.id}`)).status).toBe(204)

    expect((await api('GET', `/api/companion/shares/${share.id}`)).status).toBe(404)
    expect((await api('DELETE', `/api/companion/shares/${share.id}/membership`)).status).toBe(404)
    expect((await api('POST', `/api/companion/shares/${share.id}/items`, {})).status).toBe(404)
    expect((await api('POST', `/api/companion/shares/${share.id}/cards`, {})).status).toBe(404)
    expect((await api('POST', `/api/companion/shares/join/${share.code}`)).status).toBe(404)
    expect((await api('POST', `/api/companion/shares/${share.id}/code`)).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}`)).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}/logo`)).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}/files/${seeded.upload.id}`)).status).toBe(404)
  })

  it('answers the single-user surface state and refuses billing top-ups honestly', async () => {
    const { api } = await start()
    const res = await api('GET', '/api/companion/single-user')
    expect(res.status, res.text).toBe(200)
    expect(res.json.data).toMatchObject({
      single_user: true,
      user: { id: 1, name: 'Ada', email: '', locale: 'en', avatar_url: null },
      organization: { id: 1, name: 'This computer', type: 'individual', role: 'owner', is_owner: true, is_current: true, plan: 'local', members_count: 1 },
      subscription: { status: 'active', plan: 'local', plan_label: 'Local', interval: null, is_active: true },
      team: {
        members: [{ name: 'Ada', email: '', role: 'owner', you: true, initials: 'A' }],
        members_count: 1, invites: [], invite_enabled: false,
      },
      classes: [],
      institutions: [],
      billing: { enabled: false, plan: 'local', orders: [], invoices: [], credits: 0, packs: [], currency: null },
      capabilities: { invite: false, join_share: false, collaborate: false, purchase: false, billing: false },
    })

    const topup = await api('POST', '/api/billing/topup', { pack: 'credits-100' })
    expect(topup.status).toBe(403)
    expect(topup.json).toEqual({ code: 'single_user', message: expect.stringMatching(/self-hosted single-user instance.*no plans, top-ups or credits/) })
    expect(topup.json.url).toBeUndefined()
    expect((await api('GET', '/api/companion/usage')).json.data).toMatchObject({ plan: 'local', credits: 0, packs: [] })
    expect((await api('GET', '/api/allowance')).json.data.lessons.unmetered).toBe(true)
  })
})

describe('course logo upload and read', () => {
  it('uploads PNG/JPEG/WebP up to 2 MB, rejects other bytes, and serves it to a session or a cookie', async () => {
    const { api, h, token } = await start()
    const course = await makeCourse(api)

    const bad = await api('POST', `/api/companion/subjects/${course.id}/logo`, fileForm('file', 'logo.gif', 'image/gif', Buffer.from('GIF89a\x01\x00\x01\x00')))
    expect(bad.status).toBe(422)
    expect(bad.json.errors.file).toBeTruthy()
    const svg = await api('POST', `/api/companion/subjects/${course.id}/logo`, fileForm('file', 'logo.svg', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')))
    expect(svg.status).toBe(422)
    const huge = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)])
    expect((await api('POST', `/api/companion/subjects/${course.id}/logo`, fileForm('file', 'huge.png', 'image/png', huge))).status).toBe(422)
    const noFile = new FormData()
    noFile.append('other', 'x')
    expect((await api('POST', `/api/companion/subjects/${course.id}/logo`, noFile)).status).toBe(422)
    expect((await api('POST', `/api/companion/subjects/${crypto.randomUUID()}/logo`, fileForm('file', 'a.png', 'image/png', PNG))).status).toBe(404)

    const uploaded = await api('POST', `/api/companion/subjects/${course.id}/logo`, fileForm('file', 'cover.png', 'image/png', PNG))
    expect(uploaded.status, uploaded.text).toBe(200)
    const icon = uploaded.json.data.icon as string
    expect(icon).toMatch(/^img:[0-9a-f]{28}$/)
    const id = icon.slice(4)
    expect((await api('GET', `/api/companion/subjects/${course.id}`)).json.data.icon).toBe(icon)
    expect(existsSync(join(h.dataDir, 'files', `logo-${id}.png`))).toBe(true)

    const viaBearer = await fetch(`${h.base}/api/companion-logos/${id}`, { headers: { authorization: `Bearer ${token}` } })
    expect(viaBearer.status).toBe(200)
    expect(viaBearer.headers.get('content-type')).toBe('image/png')
    expect(viaBearer.headers.get('cache-control')).toBe('private, max-age=300')
    expect(Buffer.from(await viaBearer.arrayBuffer()).equals(PNG)).toBe(true)
    // An <img> tag cannot send Authorization; the session cookie reads this media route and nothing else.
    expect((await call(h.base, 'GET', `/api/companion-logos/${id}`, { headers: { cookie: `bilimind_token=${token}` } })).status).toBe(200)
    expect((await call(h.base, 'GET', `/api/companion-logos/${id}`)).status).toBe(401)
    expect((await call(h.base, 'GET', `/api/companion-logos/${'a'.repeat(28)}`, { headers: { cookie: `bilimind_token=${token}` } })).status).toBe(404)

    // A second picture replaces the first and removes its file.
    const second = await api('POST', `/api/companion/subjects/${course.id}/logo`, fileForm('file', 'cover2.png', 'image/png', PNG))
    expect(second.status).toBe(200)
    const icon2 = second.json.data.icon as string
    expect(icon2).not.toBe(icon)
    expect(existsSync(join(h.dataDir, 'files', `logo-${icon.slice(4)}.png`))).toBe(false)
    expect((await call(h.base, 'GET', `/api/companion-logos/${id}`, { headers: { cookie: `bilimind_token=${token}` } })).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/companion-logos/${icon2.slice(4)}`, { headers: { cookie: `bilimind_token=${token}` } })).status).toBe(200)

    // JPEG and WebP are stored under their own extension and served as their own type.
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('jpeg body')])
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x10, 0x00, 0x00, 0x00]), Buffer.from('WEBPVP8 '), Buffer.from('webp body')])
    const other = await makeCourse(api, 'Media Types')
    const withJpeg = await api('POST', `/api/companion/subjects/${other.id}/logo`, fileForm('file', 'c.jpg', 'image/jpeg', jpeg))
    expect(withJpeg.status).toBe(200)
    const jpegId = (withJpeg.json.data.icon as string).slice(4)
    expect(existsSync(join(h.dataDir, 'files', `logo-${jpegId}.jpg`))).toBe(true)
    expect((await call(h.base, 'GET', `/api/companion-logos/${jpegId}`, { headers: { cookie: `bilimind_token=${token}` } })).headers.get('content-type')).toBe('image/jpeg')
    const withWebp = await api('POST', `/api/companion/subjects/${other.id}/logo`, fileForm('file', 'c.webp', 'image/webp', webp))
    expect(withWebp.status).toBe(200)
    const webpId = (withWebp.json.data.icon as string).slice(4)
    expect(existsSync(join(h.dataDir, 'files', `logo-${webpId}.webp`))).toBe(true)
    expect((await call(h.base, 'GET', `/api/companion-logos/${webpId}`, { headers: { cookie: `bilimind_token=${token}` } })).headers.get('content-type')).toBe('image/webp')
  })

  it('serves the logo through an active share only, and stops when the link is revoked', async () => {
    const { api, h, token } = await start()
    const course = await makeCourse(api)
    const uploaded = await api('POST', `/api/companion/subjects/${course.id}/logo`, fileForm('file', 'cover.png', 'image/png', PNG))
    const id = (uploaded.json.data.icon as string).slice(4)
    const share = (await api('POST', `/api/companion/subjects/${course.id}/share`)).json.data
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}`)).json.data.logo_url).toBe(`${h.base}/api/public/shares/${share.code}/logo`)

    const logo = await fetch(`${h.base}/api/public/shares/${share.code}/logo`)
    expect(logo.status).toBe(200)
    expect(logo.headers.get('content-type')).toBe('image/png')
    expect(logo.headers.get('cache-control')).toBe('no-store')
    expect(logo.headers.get('referrer-policy')).toBe('no-referrer')
    expect(Buffer.from(await logo.arrayBuffer()).equals(PNG)).toBe(true)
    expect((await call(h.base, 'GET', `/api/public/shares/${'c'.repeat(32)}/logo`)).status).toBe(404)

    await api('DELETE', `/api/companion/shares/${share.id}`)
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}/logo`)).status).toBe(404)
    // The owner's own logo is untouched.
    expect((await call(h.base, 'GET', `/api/companion-logos/${id}`, { headers: { cookie: `bilimind_token=${token}` } })).status).toBe(200)
  })

  it('a course with no logo has a null logo_url and no public logo route', async () => {
    const { api, h } = await start()
    const course = await makeCourse(api)
    const share = (await api('POST', `/api/companion/subjects/${course.id}/share`)).json.data
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}`)).json.data.logo_url).toBeNull()
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}/logo`)).status).toBe(404)
  })
})

describe('public share rate limit', () => {
  it('caps requests per client, locks after repeated invalid tokens, and heals after the window', async () => {
    let clock = 1_000_000
    const limiter = new PublicShareLimiter({ limit: 3, windowMs: 60_000, failThreshold: 2, failWindowMs: 60_000, failLockMs: 30_000 }, () => clock)
    const { api, h } = await start({ publicShareLimiter: limiter })
    const course = await makeCourse(api)
    const share = (await api('POST', `/api/companion/subjects/${course.id}/share`)).json.data

    for (let i = 0; i < 3; i += 1) expect((await call(h.base, 'GET', `/api/public/shares/${share.code}`)).status).toBe(200)
    const capped = await call(h.base, 'GET', `/api/public/shares/${share.code}`)
    expect(capped.status).toBe(429)
    expect(Number(capped.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(capped.headers.get('x-content-type-options')).toBe('nosniff')
    expect(capped.headers.get('referrer-policy')).toBe('no-referrer')
    expect(capped.json.retry_after).toBeGreaterThan(0)
    expect(capped.json.message).toMatch(/Too many requests/)
    // A rate-limited public route does not lock the signed-in API or sign-in.
    expect((await api('GET', '/api/companion/subjects')).status).toBe(200)
    expect((await call(h.base, 'POST', '/api/auth/login', { body: { password: 'correct horse battery staple' } })).status).toBe(200)

    clock += 60_001
    // Two wrong tokens lock this client; a valid token is refused until the lock expires.
    expect((await call(h.base, 'GET', `/api/public/shares/${'d'.repeat(32)}`)).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/public/shares/${'e'.repeat(32)}`)).status).toBe(404)
    const locked = await call(h.base, 'GET', `/api/public/shares/${share.code}`)
    expect(locked.status).toBe(429)
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0)
    clock += 30_001
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}`)).status).toBe(200)
  })

  it('a global ceiling stops a spray even when each client is under its own failure count', async () => {
    let clock = 2_000_000
    const limiter = new PublicShareLimiter({ limit: 100, failThreshold: 100, globalFailThreshold: 3, globalFailWindowMs: 60_000, globalLockMs: 10_000 }, () => clock)
    const { api, h } = await start({ publicShareLimiter: limiter })
    const course = await makeCourse(api)
    const share = (await api('POST', `/api/companion/subjects/${course.id}/share`)).json.data
    for (let i = 0; i < 3; i += 1) expect((await call(h.base, 'GET', `/api/public/shares/${'f'.repeat(32)}`)).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}`)).status).toBe(429)
    clock += 10_001
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}`)).status).toBe(200)
  })

  it('a valid link’s missing subresource 404s are not counted as failed token guesses', async () => {
    let clock = 3_000_000
    const limiter = new PublicShareLimiter({ limit: 100, windowMs: 60_000, failThreshold: 2, failWindowMs: 60_000, failLockMs: 30_000 }, () => clock)
    const { api, h } = await start({ publicShareLimiter: limiter })
    const course = await makeCourse(api)
    const share = (await api('POST', `/api/companion/subjects/${course.id}/share`)).json.data

    for (let i = 0; i < 10; i += 1) {
      const missing = await call(h.base, 'GET', `/api/public/shares/${share.code}/files/${crypto.randomUUID()}`)
      expect(missing.status, `missing file ${i + 1}`).toBe(404)
      expect(missing.headers.get('x-bilimind-share-miss')).toBeNull()
    }
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}`)).status).toBe(200)
    // A course without a logo: its valid link's logo 404s do not count either.
    for (let i = 0; i < 10; i += 1) expect((await call(h.base, 'GET', `/api/public/shares/${share.code}/logo`)).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}`)).status).toBe(200)

    // Dead tokens still count: two misses lock the client until the lock expires.
    expect((await call(h.base, 'GET', `/api/public/shares/${'0'.repeat(32)}`)).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/public/shares/${'1'.repeat(32)}`)).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/public/shares/${share.code}`)).status).toBe(429)
  })
})

describe('migration, storage and instrumentation', () => {
  it('upgrades a pre-shares v1 database with a pre-migration snapshot and keeps its data', async () => {
    const first = await startHost()
    running.push(first)
    const token = await login(first.base)
    const course = (await call(first.base, 'POST', '/api/companion/subjects', { token, body: { title: 'Legacy Course' } })).json.data
    await first.close()
    running.splice(running.indexOf(first), 1)

    // Simulate the previous release: schema v1, no course_shares table.
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(first.dataDir, 'companion.db'))
    db.exec('DROP TABLE course_shares; PRAGMA user_version = 1')
    db.close()

    const upgraded = await startHost({ dir: first.dir })
    running.push(upgraded)
    const token2 = await login(upgraded.base)
    expect((await call(upgraded.base, 'GET', '/api/companion/bootstrap', { token: token2 })).json.data.subjects.map((s: any) => s.title)).toEqual(['Legacy Course'])
    const snapshots = readdirSync(join(upgraded.dataDir, 'backups')).filter((name) => /^pre-migration-v1-.*\.db$/.test(name))
    expect(snapshots).toHaveLength(1)
    const live = new DatabaseSync(join(upgraded.dataDir, 'companion.db'), { readOnly: true })
    try {
      expect(live.prepare('PRAGMA user_version').get()).toEqual({ user_version: 3 })
      expect(live.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'course_shares'").get()).toBeTruthy()
    } finally { live.close() }

    const share = await call(upgraded.base, 'POST', `/api/companion/subjects/${course.id}/share`, { token: token2 })
    expect(share.status).toBe(200)
    expect((await call(upgraded.base, 'GET', `/api/public/shares/${share.json.data.code}`)).status).toBe(200)
  })

  it('keeps shares and logos across a restart', async () => {
    const first = await startHost()
    running.push(first)
    const token = await login(first.base)
    const course = (await call(first.base, 'POST', '/api/companion/subjects', { token, body: { title: 'Durable' } })).json.data
    const share = (await call(first.base, 'POST', `/api/companion/subjects/${course.id}/share`, { token })).json.data
    const uploaded = await call(first.base, 'POST', `/api/companion/subjects/${course.id}/logo`, { token, body: fileForm('file', 'c.png', 'image/png', PNG) })
    const logo = (uploaded.json.data.icon as string).slice(4)
    await first.close()
    running.splice(running.indexOf(first), 1)

    const again = await startHost({ dir: first.dir })
    running.push(again)
    const token2 = await login(again.base)
    expect((await call(again.base, 'GET', `/api/public/shares/${share.code}`)).status).toBe(200)
    expect((await call(again.base, 'GET', `/api/public/shares/${share.code}`)).json.data.logo_url).toBeTruthy()
    const subject = await call(again.base, 'GET', `/api/companion/subjects/${course.id}`, { token: token2 })
    expect(subject.json.data.share_id).toBe(share.id)
    expect(subject.json.data.icon).toBe(`img:${logo}`)
    expect((await call(again.base, 'GET', `/api/companion-logos/${logo}`, { headers: { cookie: `bilimind_token=${token2}` } })).status).toBe(200)
  })

  it('logs share and logo operations without the token, and redacts token paths', async () => {
    const { api, h, token } = await start()
    const seeded = await seedCourse(h, api, 'Telemetry')
    const share = (await api('POST', `/api/companion/subjects/${seeded.subject.id}/share`)).json.data
    await api('POST', `/api/companion/shares/${share.id}/code`)
    const rotated = (await api('GET', `/api/companion/shares/${share.id}`)).json.data
    await call(h.base, 'GET', `/api/public/shares/${rotated.code}`)
    await call(h.base, 'GET', `/api/public/shares/${'0'.repeat(32)}`)
    await api('POST', `/api/companion/shares/join/${rotated.code}`)
    await api('POST', `/api/companion/shares/${share.id}/items`, {})
    await api('POST', '/api/billing/topup', {})
    const uploaded = await api('POST', `/api/companion/subjects/${seeded.subject.id}/logo`, fileForm('file', 'c.png', 'image/png', PNG))
    await call(h.base, 'GET', `/api/companion-logos/${(uploaded.json.data.icon as string).slice(4)}`, { headers: { cookie: `bilimind_token=${token}` } })
    // A missing logo and a course without one both record a failed logo.read.
    expect((await call(h.base, 'GET', '/api/companion-logos/0123456789abcdef0123456789ab', { headers: { cookie: `bilimind_token=${token}` } })).status).toBe(404)
    await api('DELETE', `/api/companion/shares/${share.id}`)

    const logs = await api('GET', '/api/logs?limit=1000')
    const tags = (logs.json.data.events as any[]).map((e) => `${e.kind}:${e.action}:${e.outcome}`)
    for (const tag of ['shares:create:ok', 'shares:rotate:ok', 'shares:read:ok', 'shares:public.read:ok', 'shares:public.read:error', 'shares:join.refused:blocked', 'shares:single_user.action:blocked', 'billing:topup:blocked', 'logo:upload:ok', 'logo:read:ok', 'logo:read:error', 'shares:revoke:ok']) {
      expect(tags, tag).toContain(tag)
    }
    const exported = await api('GET', '/api/logs/export?format=jsonl')
    for (const token of [share.code, rotated.code]) {
      expect(JSON.stringify(logs.json)).not.toContain(token)
      expect(exported.text).not.toContain(token)
    }
    expect(redactSecretPath(`/api/public/shares/${share.code}`)).toBe('/api/public/shares/<redacted>')
    expect(redactSecretPath(`/api/public/shares/${share.code}/logo`)).toBe('/api/public/shares/<redacted>/logo')
    expect(redactSecretPath(`/api/public/shares/${share.code}/files/abc`)).toBe('/api/public/shares/<redacted>/files/abc')
    expect(redactSecretPath(`/api/companion/shares/join/${share.code}`)).toBe('/api/companion/shares/join/<redacted>')
    expect(redactSecretPath('/api/companion/feed/secret.ics')).toBe('/api/companion/feed/<redacted>.ics')
  })

  it('an unhandled API error on a share path logs the path redacted and never the token', async () => {
    const { api, h, token } = await start()
    const course = await makeCourse(api)
    const share = (await api('POST', `/api/companion/subjects/${course.id}/share`)).json.data

    const lines: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      lines.push(args.map((a) => (a instanceof Error ? a.message : String(a))).join(' '))
    })
    const { DatabaseSync } = await import('node:sqlite')
    const other = new DatabaseSync(join(h.dataDir, 'companion.db'))
    other.exec('BEGIN IMMEDIATE')
    let res: Awaited<ReturnType<typeof call>> | null = null
    try {
      res = await call(h.base, 'POST', `/api/companion/shares/join/${share.code}`, { token, body: {} })
    } finally {
      other.exec('ROLLBACK')
      other.close()
      spy.mockRestore()
    }

    expect(res?.status).toBe(500)
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.filter((line) => line.includes(share.code))).toEqual([])
    expect(lines.some((line) => line.includes('/companion/shares/join/<redacted>'))).toBe(true)

    const logs = await api('GET', '/api/logs?limit=1000')
    expect(JSON.stringify(logs.json)).not.toContain(share.code)
  }, 20_000)
})
