// AC-EXP-03: the offline single-file course page. Every request goes through the real web host (createWebHost ->
// createApi -> SQLite store) with the seeded sample course: no external calls, no spend.
import { afterEach, describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { validateCourse } from '@bilimind/core'
import { call, login, startHost, type Running } from './helpers.ts'

const running: Running[] = []
afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
})

const ROUTE = '/api/companion/export/course-offline.html'
const TEMPLATE = fileURLToPath(new URL('../../../skills/bilimind/templates/player.html', import.meta.url))
const wire = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, '+00:00')

async function startSeeded(overrides: Parameters<typeof startHost>[0] = {}): Promise<{ h: Running; token: string }> {
  const h = await startHost({ seedStarter: true, ...overrides })
  running.push(h)
  return { h, token: await login(h.base) }
}

const api = (h: Running, token: string, method: string, path: string, body?: unknown) => call(h.base, method, path, { token, body })

function scriptOf(html: string, id: string): any {
  const match = html.match(new RegExp(`<script id="${id}" type="application/json">([\\s\\S]*?)</script>`))
  expect(match, `missing <script id="${id}">`).toBeTruthy()
  return JSON.parse(match![1]!)
}

async function sampleSubject(h: Running, token: string): Promise<any> {
  const subjects = await api(h, token, 'GET', '/api/companion/subjects')
  expect(subjects.status).toBe(200)
  const subject = subjects.json.data.find((s: any) => s.generated_course_id != null)
  expect(subject, 'seeded sample course').toBeTruthy()
  return subject
}

describe('AC-EXP-03 offline single-file course page', () => {
  it('exports the current course data as one self-contained HTML file', async () => {
    const { h, token } = await startSeeded()
    const subject = await sampleSubject(h, token)

    const res = await call(h.base, 'GET', `${ROUTE}?subject_id=${subject.id}`, { token })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('content-length')).toBe(String(Buffer.byteLength(res.text, 'utf8')))
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="[^"]+ - offline\.html"; filename\*=UTF-8''/)
    expect(res.text).not.toContain('__BM_COURSE__')

    const course = scriptOf(res.text, 'bm-course')
    const checked = validateCourse(course)
    expect(checked.ok, checked.ok ? '' : checked.errors.join('; ')).toBe(true)
    expect(course.schema).toBe('bilimind.course/1')
    expect(course.title).toBe(subject.title)
    expect(course.lessons.length).toBeGreaterThan(0)

    // What the page shows: the written lessons, their blocks and questions, and the card count.
    const detail = (await api(h, token, 'GET', `/api/courses/${subject.generated_course_id}`)).json.data
    const written = detail.nodes.filter((n: any) => n.status === 'ready')
    expect(written.length).toBe(course.lessons.length)
    expect(course.lessons.map((l: any) => l.title)).toEqual(written.map((n: any) => n.title))
    expect(course.path.filter((t: any) => !t.cut).map((t: any) => t.lesson)).toEqual(course.lessons.map((l: any) => l.id))

    for (const [i, summary] of written.entries()) {
      const lesson = course.lessons[i]
      const node = (await api(h, token, 'GET', `/api/nodes/${summary.id}`)).json.data
      expect(lesson.blocks.length).toBe(node.blocks.length)
      expect(lesson.blocks.map((b: any) => b.type)).toEqual(node.blocks.map((b: any) => b.type))
      for (const [j, block] of lesson.blocks.entries()) {
        const shown = node.blocks[j]
        if (block.type === 'explainer') expect(block.payload.markdown).toBe(shown.payload.markdown)
        if (block.type === 'key_points') expect(block.payload.points).toEqual(shown.payload.points)
        expect(block.cites).toEqual([])
      }
      const quiz = node.blocks.findIndex((b: any) => node.assessments.some((a: any) => a.block_id === b.id))
      if (quiz >= 0) {
        const exported = lesson.blocks[quiz].assessments
        const live = node.assessments.filter((a: any) => a.block_id === node.blocks[quiz].id)
        expect(exported.map((a: any) => a.prompt)).toEqual(live.map((a: any) => a.prompt))
        expect(exported.map((a: any) => a.kind)).toEqual(live.map((a: any) => a.kind))
        expect(exported.every((a: any) => /^q\d+$/.test(a.id))).toBe(true)
      }
    }

    const cards = (await api(h, token, 'GET', `/api/companion/cards?subject_id=${subject.id}`)).json.data
    const liveCards = cards.filter((c: any) => !c.suspended && !c.deleted_at).length
    expect(course.receipts.cards).toBe(liveCards)
    expect(course.receipts.lessons).toBe(course.lessons.length)

    // Single file: object images are data: URIs in #bm-assets; nothing fetches from a relative file or a CDN.
    const assets = scriptOf(res.text, 'bm-assets')
    for (const name of ['obj-book.webp', 'obj-trophy.webp', 'obj-calendar.webp']) {
      expect(assets[`img/${name}`], name).toMatch(/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/)
    }
    expect(res.text).not.toMatch(/<script[^>]+\bsrc=/i)
    expect(res.text).not.toMatch(/<link[^>]+\bhref=["']https?:/i)
  })

  it('answers HEAD with the same headers and no body', async () => {
    const { h, token } = await startSeeded()
    const subject = await sampleSubject(h, token)
    const get = await call(h.base, 'GET', `${ROUTE}?subject_id=${subject.id}`, { token })
    expect(get.status).toBe(200)
    const head = await fetch(`${h.base}${ROUTE}?subject_id=${subject.id}`, { method: 'HEAD', headers: { authorization: `Bearer ${token}` } })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')
    expect(head.headers.get('content-disposition')).toBe(get.headers.get('content-disposition'))
    expect(head.headers.get('content-length')).toBe(String(Buffer.byteLength(get.text, 'utf8')))
  })

  it('builds goal, exam and plan days from the course rows', async () => {
    const { h, token } = await startSeeded()
    const subject = await sampleSubject(h, token)
    const examAt = wire(Date.now() + 3 * 86_400_000)
    const deadline = await api(h, token, 'POST', '/api/companion/deadlines', { subject_id: subject.id, kind: 'exam', title: 'Final exam', due_at: examAt })
    expect(deadline.status).toBe(201)
    const topics = (await api(h, token, 'GET', `/api/companion/topics?subject_id=${subject.id}`)).json.data
    const topic = topics.find((t: any) => t.node_id != null)
    expect(topic).toBeTruthy()
    const task = await api(h, token, 'POST', '/api/companion/plan-tasks', {
      subject_id: subject.id, topic_id: topic.id, date: '2026-01-05', kind: 'lesson', title: 'Study topic', minutes: 35,
    })
    expect(task.status).toBe(201)

    const res = await call(h.base, 'GET', `${ROUTE}?subject_id=${subject.id}`, { token })
    expect(res.status).toBe(200)
    const course = scriptOf(res.text, 'bm-course')
    expect(course.goal.exam_at).toBe(wire(Date.parse(examAt)))
    expect(course.goal.minutes_per_day).toBe(15)
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(examAt))
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
    const examDayKey = `${get('year')}-${get('month')}-${get('day')}`
    const examDay = course.plan.days.find((d: any) => d.date === examDayKey)
    expect(examDay?.exam).toBe(true)
    const planDay = course.plan.days.find((d: any) => d.date === '2026-01-05')
    expect(planDay.minutes).toBe(35)
    expect(planDay.lessons).toHaveLength(1)
    const lesson = course.lessons.find((l: any) => l.id === planDay.lessons[0])
    expect(lesson?.day).toBe('2026-01-05')
    expect(course.plan.used_min).toBe(course.plan.days.reduce((n: number, d: any) => n + d.minutes, 0))
  })

  it('uses the cleaned title for the file name, with an RFC 5987 fallback for non-ASCII titles', async () => {
    const { h, token } = await startSeeded()
    const subject = await sampleSubject(h, token)
    const plain = await call(h.base, 'GET', `${ROUTE}?subject_id=${subject.id}`, { token })
    const plainName = `${subject.title.replace(/[\\/:*?"<>|]+/g, '-')} – offline.html`
    expect(plain.headers.get('content-disposition')).toBe(`attachment; filename="Learning how to learn - offline.html"; filename*=UTF-8''${encodeURIComponent(plainName)}`)

    const renamed = await api(h, token, 'PATCH', `/api/companion/subjects/${subject.id}`, { title: '算法 期末' })
    expect(renamed.status).toBe(200)
    const res = await call(h.base, 'GET', `${ROUTE}?subject_id=${subject.id}`, { token })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="Course - offline.html"; filename*=UTF-8''${encodeURIComponent('算法 期末 – offline.html').replace(/'/g, '%27')}`,
    )
    expect(scriptOf(res.text, 'bm-course').title).toBe('算法 期末')
  })

  it('is read-only: rows and exports stay put across repeated requests', async () => {
    const { h, token } = await startSeeded()
    const subject = await sampleSubject(h, token)
    const before = (await api(h, token, 'GET', '/api/companion/bootstrap')).json.data
    const first = await call(h.base, 'GET', `${ROUTE}?subject_id=${subject.id}`, { token })
    const second = await call(h.base, 'GET', `${ROUTE}?subject_id=${subject.id}`, { token })
    const after = (await api(h, token, 'GET', '/api/companion/bootstrap')).json.data
    expect(first.status).toBe(200)
    expect(second.status).toBe(200)
    for (const key of ['subjects', 'topics', 'cards', 'plan_tasks', 'deadlines', 'sessions']) {
      expect(after[key].length, key).toBe(before[key].length)
    }
    const strip = (html: string) => {
      const course = scriptOf(html, 'bm-course')
      course.built_at = 'pinned'
      course.review.generated_at = 'pinned'
      return course
    }
    expect(strip(second.text)).toEqual(strip(first.text))
  })

  it('records the export in the acceptance log', async () => {
    const { h, token } = await startSeeded()
    const subject = await sampleSubject(h, token)
    expect((await call(h.base, 'GET', `${ROUTE}?subject_id=${subject.id}`, { token })).status).toBe(200)
    expect((await call(h.base, 'GET', `${ROUTE}?subject_id=00000000-0000-4000-8000-000000000000`, { token })).status).toBe(404)
    const logs = await call(h.base, 'GET', '/api/logs?kind=export', { token })
    expect(logs.status).toBe(200)
    const events = logs.json.data.events.filter((e: any) => e.action === 'course.offline')
    expect(events.some((e: any) => e.outcome === 'ok' && e.lessons > 0 && e.bytes > 0)).toBe(true)
    expect(events.some((e: any) => e.outcome === 'error' && e.reason === 'course')).toBe(true)
  })
})

describe('AC-EXP-03 offline export errors', () => {
  it('requires a Bearer session', async () => {
    const { h, token } = await startSeeded()
    const subject = await sampleSubject(h, token)
    const res = await call(h.base, 'GET', `${ROUTE}?subject_id=${subject.id}`)
    expect(res.status).toBe(401)
    expect(res.json.message).toBe('Sign in to continue.')
  })

  it('validates the subject query', async () => {
    const { h, token } = await startSeeded()
    const subject = await sampleSubject(h, token)
    const missing = await call(h.base, 'GET', ROUTE, { token })
    expect(missing.status).toBe(422)
    expect(missing.json).toMatchObject({ code: 'invalid_request', message: 'subject_id is required.', retryable: false })
    expect(missing.json.errors.subject_id).toHaveLength(1)

    const mismatch = await call(h.base, 'GET', `${ROUTE}?subject_id=${subject.id}&course_id=${crypto.randomUUID()}`, { token })
    expect(mismatch.status).toBe(422)
    expect(mismatch.json).toMatchObject({ code: 'invalid_request', message: 'course_id and subject_id must match.', retryable: false })

    for (const id of [crypto.randomUUID(), 'not-a-uuid']) {
      const missingCourse = await call(h.base, 'GET', `${ROUTE}?subject_id=${id}`, { token })
      expect(missingCourse.status).toBe(404)
      expect(missingCourse.json).toMatchObject({ code: 'course_not_found', message: 'Course not found.', retryable: false })
    }
  })

  it('accepts course_id as the alias of subject_id and rejects other methods', async () => {
    const { h, token } = await startSeeded()
    const subject = await sampleSubject(h, token)
    const alias = await call(h.base, 'GET', `${ROUTE}?course_id=${subject.id}`, { token })
    expect(alias.status).toBe(200)
    expect(scriptOf(alias.text, 'bm-course').title).toBe(subject.title)

    const post = await call(h.base, 'POST', `${ROUTE}?subject_id=${subject.id}`, { token, body: {} })
    expect(post.status).toBe(405)
    expect(post.json).toMatchObject({ code: 'method_not_allowed', retryable: false })
    expect(post.headers.get('allow')).toBe('GET, HEAD')
  })

  it('refuses a course with no written lessons', async () => {
    const { h, token } = await startSeeded()
    const created = await api(h, token, 'POST', '/api/companion/courses', {
      proposal: { title: 'Empty course', kind: 'self', summary: 'No lessons yet.', finish: { kind: 'none', label: null, date: null }, minutes_per_week: 60, units: [{ title: 'Unit 1', topics: [{ title: 'Topic A', summary: 'About A.' }] }], deadlines: [] },
    })
    expect(created.status).toBe(201)
    const res = await call(h.base, 'GET', `${ROUTE}?subject_id=${created.json.data.subject_id}`, { token })
    expect(res.status).toBe(422)
    expect(res.json).toMatchObject({ code: 'course_empty', message: 'This course has no written lessons to export yet.', retryable: false })
    expect(res.json.hint).toMatch(/at least one lesson/i)
  })

  it('reports a missing player template or assets as unavailable', async () => {
    expect(existsSync(TEMPLATE)).toBe(true)
    const missingTemplate = await startSeeded({ templatePath: fileURLToPath(new URL('./no-such-player.html', import.meta.url)) })
    const a = await sampleSubject(missingTemplate.h, missingTemplate.token)
    const first = await call(missingTemplate.h.base, 'GET', `${ROUTE}?subject_id=${a.id}`, { token: missingTemplate.token })
    expect(first.status).toBe(503)
    expect(first.json).toMatchObject({ code: 'export_unavailable', retryable: false })

    const missingAssets = await startSeeded({ templatePath: TEMPLATE, assetsDir: fileURLToPath(new URL('./no-such-assets', import.meta.url)) })
    const b = await sampleSubject(missingAssets.h, missingAssets.token)
    const second = await call(missingAssets.h.base, 'GET', `${ROUTE}?subject_id=${b.id}`, { token: missingAssets.token })
    expect(second.status).toBe(503)
    expect(second.json.code).toBe('export_unavailable')
  })
})
