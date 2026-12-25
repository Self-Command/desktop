import { afterEach, describe, expect, it } from 'vitest'
import { testApi, uuid } from './helpers.ts'
import {
  classroomHttpError,
  type ClassroomAssignment,
  type ClassroomCourse,
  type ClassroomSource,
} from '../merged/shell/src/api/integrations/classroom.ts'
import { IntegrationError } from '../merged/shell/src/api/integrations/errors.ts'
import { youtubePlaylistId } from '../merged/shell/src/api/integrations/youtube.ts'

const open: { done(): void }[] = []
afterEach(() => { while (open.length) open.pop()!.done() })
function api(options?: Parameters<typeof testApi>[0]) {
  const t = testApi(options)
  open.push(t)
  return t
}

const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/* -------------------------------------------------------------------------- */
/* Classroom (AC-SRC-07 / 09 / 10 / 11 / 12)                                  */
/* -------------------------------------------------------------------------- */

const COURSES: ClassroomCourse[] = [
  { id: 'c1', name: 'Algebra I', section: 'Period 2', alternateLink: 'https://classroom.google.com/c/c1' },
  { id: 'c2', name: 'Biology', section: null },
]

const ASSIGNMENTS: Record<string, ClassroomAssignment[]> = {
  c1: [
    { id: 'a1', title: 'Problem set 1', dueDate: { year: 2026, month: 12, day: 20 }, dueTime: { hours: 15, minutes: 30 }, alternateLink: 'https://classroom.google.com/c/c1/a/a1', workType: 'ASSIGNMENT' },
    { id: 'a2', title: 'Class quiz', dueDate: { year: 2026, month: 12, day: 22 }, workType: 'QUIZ' },
    { id: 'a3', title: 'Undated reading', workType: 'ASSIGNMENT' },
  ],
  c2: [
    { id: 'a4', title: 'Lab report', dueDate: { year: 2026, month: 12, day: 19 }, dueTime: { hours: 9, minutes: 0 }, workType: 'ASSIGNMENT' },
  ],
}

const cloneAssignments = (): Record<string, ClassroomAssignment[]> => JSON.parse(JSON.stringify(ASSIGNMENTS)) as Record<string, ClassroomAssignment[]>

function classroomSource(options: {
  courses?: ClassroomCourse[]
  assignments?: Record<string, ClassroomAssignment[]>
  listCourses?: () => Promise<ClassroomCourse[]>
  listAssignments?: (courseId: string) => Promise<ClassroomAssignment[]>
  revoke?: () => Promise<void>
} = {}): ClassroomSource {
  return {
    connectUrl: (state, redirect) => `https://accounts.google.com/consent?state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirect)}`,
    listCourses: options.listCourses ?? (async () => options.courses ?? COURSES),
    listAssignments: options.listAssignments ?? (async (id) => options.assignments?.[id] ?? ASSIGNMENTS[id] ?? []),
    revoke: options.revoke ?? (async () => undefined),
  }
}

describe('Google Classroom routes', () => {
  it('reports status honestly without a source, and keeps the entry retryable', async () => {
    const t = api()
    const status = await t.get('/companion/imports/classroom')
    expect(status.status).toBe(200)
    expect(status.data).toEqual({ available: false, connected: false, courses: 0, last_synced_at: null, error: null })

    const connect = await t.post('/companion/imports/classroom/connect', {})
    expect(connect.status).toBe(503)
    expect(connect.json).toMatchObject({ code: 'not_configured', retryable: true })
    expect(connect.json.message.length).toBeGreaterThan(20)
    expect(connect.json.required_config).toContain('BILIMIND_GOOGLE_CLASSROOM_CLIENT_ID')
    expect((await t.get('/companion/imports/classroom')).status).toBe(200)

    const sync = await t.post('/companion/imports/classroom/sync', {})
    expect(sync.status).toBe(409)
    expect(sync.json).toMatchObject({ code: 'not_connected', retryable: true })

    // A recorded connection with no source: sync fails transparently and marks the row stopped, entry kept.
    const conn = (await t.post('/companion/connections', { kind: 'classroom', label: 'Google Classroom' })).data
    const refused = await t.post('/companion/imports/classroom/sync', {})
    expect(refused.status).toBe(503)
    expect(refused.json.code).toBe('not_configured')
    const row = (await t.get(`/companion/connections/${conn.id}`)).data
    expect(row).toMatchObject({ status: 'error', state: 'stopped' })
    expect(row.error).toMatch(/not set up/i)
    expect((await t.get('/companion/connections')).data).toHaveLength(1)
  })

  it('connects, imports classes and dated coursework once, then moves or retitles in place', async () => {
    const assignments = cloneAssignments()
    const source = classroomSource({
      listAssignments: async (id) => assignments[id] ?? [],
    })
    const t = api({ integrations: { classroom: source } })
    expect((await t.get('/companion/imports/classroom')).data).toMatchObject({ available: true, connected: false })

    const connect = await t.post('/companion/imports/classroom/connect', {})
    expect(connect.status).toBe(200)
    expect(connect.data.url).toMatch(/^https:\/\/accounts\.google\.com\/consent\?state=/)
    expect(connect.data.url).toContain(`redirect_uri=${encodeURIComponent('app://bilimind/api/companion/imports/classroom/callback')}`)

    const conn = (await t.post('/companion/connections', { kind: 'classroom', label: 'Google Classroom' })).data
    expect(conn.state).toBe('waiting')

    const first = await t.post('/companion/imports/classroom/sync', {})
    expect(first.status).toBe(200)
    expect(first.data).toMatchObject({ courses: 2, deadlines: 3, moved: 0 })
    expect(first.data.connection).toMatchObject({ id: conn.id, status: 'ok', state: 'workingChecked', error: null })
    expect(first.data.connection.last_synced_at).toBeTruthy()

    const subjects = (await t.get('/companion/subjects?source=classroom')).data
    expect(subjects).toHaveLength(2)
    const algebra = subjects.find((s: any) => s.source_ref === 'classroom:course:c1')
    expect(algebra).toMatchObject({ title: 'Algebra I', code: 'Period 2', source: 'classroom', source_url: 'https://classroom.google.com/c/c1', sample: false })
    const biology = subjects.find((s: any) => s.source_ref === 'classroom:course:c2')
    expect(biology).toMatchObject({ title: 'Biology', code: null, source: 'classroom' })

    const deadlines = (await t.get('/companion/deadlines')).data
    expect(deadlines).toHaveLength(3)
    expect(deadlines.some((d: any) => d.title === 'Undated reading')).toBe(false)
    const a1 = deadlines.find((d: any) => d.source_ref === 'classroom:coursework:a1')
    expect(a1).toMatchObject({
      title: 'Problem set 1', kind: 'assignment', due_at: '2026-12-20T15:30:00+00:00', all_day: false,
      confidence: 'official', subject_id: algebra.id, deleted_at: null,
    })
    expect(a1.sources).toHaveLength(1)
    expect(a1.sources[0]).toMatchObject({ kind: 'classroom', confidence: 'official', url: 'https://classroom.google.com/c/c1/a/a1' })
    expect(a1.sources[0].evidence).toContain('Algebra I')
    const a2 = deadlines.find((d: any) => d.source_ref === 'classroom:coursework:a2')
    expect(a2).toMatchObject({ kind: 'quiz', due_at: '2026-12-22T23:59:00+00:00', all_day: true })

    const status = (await t.get('/companion/imports/classroom')).data
    expect(status).toMatchObject({ available: true, connected: true, courses: 2, error: null })
    expect(status.last_synced_at).toBe(first.data.connection.last_synced_at)

    // The same sync again adds nothing and keeps every row id.
    const second = await t.post('/companion/imports/classroom/sync', {})
    expect(second.status).toBe(200)
    expect(second.data).toMatchObject({ courses: 2, deadlines: 0, moved: 0 })
    expect((await t.get('/companion/deadlines')).data.map((d: any) => d.id)).toEqual(deadlines.map((d: any) => d.id))

    // A moved due date counts as moved; a retitled assignment updates without counting as moved.
    assignments.c1![0] = { ...assignments.c1![0]!, dueDate: { year: 2026, month: 12, day: 21 } }
    assignments.c1![1] = { ...assignments.c1![1]!, title: 'Class quiz (revised)' }
    const third = await t.post('/companion/imports/classroom/sync', {})
    expect(third.status).toBe(200)
    expect(third.data).toMatchObject({ courses: 2, deadlines: 0, moved: 1 })
    const after = (await t.get('/companion/deadlines')).data
    expect(after).toHaveLength(3)
    expect(after.find((d: any) => d.source_ref === 'classroom:coursework:a1')).toMatchObject({ id: a1.id, due_at: '2026-12-21T15:30:00+00:00' })
    expect(after.find((d: any) => d.source_ref === 'classroom:coursework:a2')).toMatchObject({ title: 'Class quiz (revised)' })

    const fourth = await t.post('/companion/imports/classroom/sync', {})
    expect(fourth.data).toMatchObject({ courses: 2, deadlines: 0, moved: 0 })
  })

  it('records every mocked upstream failure on the connection, keeps data, and recovers on retry', async () => {
    type Mode = 'ok' | 'unauthorized' | 'auth_failed' | 'token_expired' | 'service_unavailable' | 'network' | 'timeout'
    let mode: Mode = 'ok'
    const source: ClassroomSource = {
      async listCourses() {
        if (mode === 'unauthorized') throw new IntegrationError('unauthorized', 'Google Classroom did not accept the sign-in. Reconnect Google Classroom and try again.')
        if (mode === 'auth_failed') throw new IntegrationError('auth_failed', 'Google Classroom sign-in failed. Reconnect Google Classroom and try again.')
        if (mode === 'token_expired') throw new IntegrationError('token_expired', 'Google Classroom sign-in expired. Reconnect Google Classroom and try again.')
        if (mode === 'service_unavailable') throw new IntegrationError('service_unavailable', 'Google Classroom did not answer. Try Sync now again in a minute.')
        if (mode === 'network') throw new TypeError('fetch failed')
        if (mode === 'timeout') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' })
        return COURSES
      },
      listAssignments: async (id) => ASSIGNMENTS[id] ?? [],
    }
    const t = api({ integrations: { classroom: source } })
    const conn = (await t.post('/companion/connections', { kind: 'classroom', label: 'Google Classroom' })).data
    const good = await t.post('/companion/imports/classroom/sync', {})
    expect(good.status).toBe(200)
    const syncedAt = good.data.connection.last_synced_at
    const subjectIds = (await t.get('/companion/subjects?source=classroom')).data.map((s: any) => s.id)
    const deadlineIds = (await t.get('/companion/deadlines')).data.map((d: any) => d.id)

    const expected: [Mode, number, string][] = [
      ['unauthorized', 502, 'unauthorized'],
      ['auth_failed', 502, 'auth_failed'],
      ['token_expired', 502, 'token_expired'],
      ['service_unavailable', 502, 'service_unavailable'],
      ['network', 502, 'network'],
      ['timeout', 504, 'timeout'],
    ]
    for (const [failure, status, code] of expected) {
      mode = failure
      const res = await t.post('/companion/imports/classroom/sync', {})
      expect(res.status, failure).toBe(status)
      expect(res.json, failure).toMatchObject({ code, retryable: true })
      expect(res.json.message.length, failure).toBeGreaterThan(10)
      const row = (await t.get(`/companion/connections/${conn.id}`)).data
      expect(row, failure).toMatchObject({ status: 'error', state: 'stopped', error: res.json.message, last_synced_at: syncedAt })
      const view = (await t.get('/companion/imports/classroom')).data
      expect(view, failure).toMatchObject({ connected: true, courses: 2, error: res.json.message })
      expect((await t.get('/companion/connections')).data, failure).toHaveLength(1)
    }
    expect((await t.get('/companion/subjects?source=classroom')).data.map((s: any) => s.id)).toEqual(subjectIds)
    expect((await t.get('/companion/deadlines')).data.map((d: any) => d.id)).toEqual(deadlineIds)

    mode = 'ok'
    const recovered = await t.post('/companion/imports/classroom/sync', {})
    expect(recovered.status).toBe(200)
    expect(recovered.data).toMatchObject({ courses: 2, deadlines: 0, moved: 0 })
    expect(recovered.data.connection).toMatchObject({ status: 'ok', state: 'workingChecked', error: null })
  })

  it('rejects a concurrent Sync now instead of calling the source twice', async () => {
    let release: () => void = () => undefined
    let started: () => void = () => undefined
    const begun = new Promise<void>((resolve) => { started = resolve })
    const gate = new Promise<void>((resolve) => { release = resolve })
    let listing = 0
    const source = classroomSource({
      listCourses: async () => {
        listing++
        started()
        await gate
        return COURSES
      },
    })
    const t = api({ integrations: { classroom: source } })
    await t.post('/companion/connections', { kind: 'classroom', label: 'Google Classroom' })
    const first = t.post('/companion/imports/classroom/sync', {})
    await begun
    const second = await t.post('/companion/imports/classroom/sync', {})
    expect(second.status).toBe(409)
    expect(second.json.code).toBe('sync_in_progress')
    release()
    const firstResult = await first
    expect(firstResult.status).toBe(200)
    expect(listing).toBe(1)
  })

  it('disconnects: revokes best-effort, keeps imported classes and deadlines, and stops syncing', async () => {
    let revoked = 0
    const source = classroomSource({ revoke: async () => { revoked++ } })
    const t = api({ integrations: { classroom: source } })
    const conn = (await t.post('/companion/connections', { kind: 'classroom', label: 'Google Classroom' })).data
    expect((await t.post('/companion/imports/classroom/sync', {})).status).toBe(200)

    const removed = await t.del(`/companion/connections/${conn.id}`)
    expect(removed.status).toBe(204)
    expect(revoked).toBe(1)
    expect((await t.get('/companion/imports/classroom')).data).toMatchObject({ connected: false, courses: 2, last_synced_at: null })
    expect((await t.get('/companion/subjects?source=classroom')).data).toHaveLength(2)
    expect((await t.get('/companion/deadlines')).data).toHaveLength(3)
    const again = await t.post('/companion/imports/classroom/sync', {})
    expect(again.status).toBe(409)
    expect(again.json.code).toBe('not_connected')

    // A failing revoke at Google must not stop the local disconnect.
    const stubborn = classroomSource({ revoke: async () => { throw new Error('google is down') } })
    const t2 = api({ integrations: { classroom: stubborn } })
    const conn2 = (await t2.post('/companion/connections', { kind: 'classroom', label: 'Google Classroom' })).data
    expect((await t2.del(`/companion/connections/${conn2.id}`)).status).toBe(204)
    expect((await t2.get(`/companion/connections/${conn2.id}`)).status).toBe(404)
  })

  it('maps Google HTTP failures to the shared vocabulary', () => {
    expect(classroomHttpError(400, 'invalid_client').code).toBe('auth_failed')
    expect(classroomHttpError(401, 'invalid_grant').code).toBe('token_expired')
    expect(classroomHttpError(401).code).toBe('unauthorized')
    expect(classroomHttpError(403, 'insufficientPermissions').code).toBe('forbidden')
    expect(classroomHttpError(403, 'rateLimitExceeded').code).toBe('rate_limited')
    expect(classroomHttpError(429).code).toBe('rate_limited')
    expect(classroomHttpError(500).code).toBe('service_unavailable')
    expect(classroomHttpError(503).code).toBe('service_unavailable')
  })
})

/* -------------------------------------------------------------------------- */
/* YouTube playlists (AC-SRC-09 / 11, SSRF)                                   */
/* -------------------------------------------------------------------------- */

const PLAYLIST_URL = 'https://www.youtube.com/playlist?list=PLabcdefghijklmnop'

const videoItem = (video: { id: string; title: string }, position: number) => ({
  snippet: {
    title: video.title, position,
    thumbnails: { high: { url: `https://i.ytimg.com/vi/${video.id}/hq.jpg` } },
    resourceId: { videoId: video.id },
  },
  contentDetails: { videoId: video.id },
})

const playlistFetcher = (videos: { id: string; title: string }[], calls: { url: string; headers: Record<string, string> }[] = []): typeof fetch => {
  return (async (input, init) => {
    const url = new URL(String(input))
    calls.push({ url: url.toString(), headers: Object.fromEntries(new Headers(init?.headers).entries()) })
    if (url.pathname.endsWith('/playlists')) {
      return jsonRes({ items: [{ snippet: { title: 'Algebra playlist', channelTitle: 'Ada Channel', description: 'Ten lessons' } }] })
    }
    if (url.pathname.endsWith('/playlistItems')) {
      const token = url.searchParams.get('pageToken')
      if (!token) return jsonRes({ items: [videoItem(videos[0]!, 0)], nextPageToken: 'page-2' })
      return jsonRes({ items: videos.slice(1).map((video, index) => videoItem(video, index + 1)) })
    }
    return jsonRes({}, 404)
  }) as typeof fetch
}

describe('YouTube playlist import', () => {
  it('validates playlist links, refuses private addresses, and says when no API key is configured', async () => {
    const t = api()
    for (const url of [
      'not a url',
      'https://example.com/playlist?list=PLabcdefghijklmnop',
      'https://www.youtube.com/watch?v=abcdefghijk',
      'https://www.youtube.com/playlist?list=RDabcdefghijklmnop',
      'https://www.youtube.com/playlist?list=short',
    ]) {
      const res = await t.post('/companion/imports/youtube', { url })
      expect(res.status, url).toBe(422)
      expect(res.json, url).toMatchObject({ code: 'invalid_url', retryable: false })
      expect(res.json.errors.url, url).toBeTruthy()
    }
    for (const url of [
      'http://127.0.0.1/playlist?list=PLabcdefghijklmnop',
      'http://localhost/playlist?list=PLabcdefghijklmnop',
      'http://[::1]/playlist?list=PLabcdefghijklmnop',
      'http://169.254.169.254/playlist?list=PLabcdefghijklmnop',
      'http://10.0.0.1/playlist?list=PLabcdefghijklmnop',
    ]) {
      const res = await t.post('/companion/imports/youtube', { url })
      expect(res.status, url).toBe(422)
      expect(res.json, url).toMatchObject({ code: 'refused', retryable: false })
    }
    const unconfigured = await t.post('/companion/imports/youtube', { url: PLAYLIST_URL })
    expect(unconfigured.status).toBe(503)
    expect(unconfigured.json).toMatchObject({ code: 'not_configured', retryable: true })
    expect(unconfigured.json.required_config).toContain('BILIMIND_YOUTUBE_API_KEY')

    // An invalid subject_id answers the shared vocabulary: code invalid_url, retryable false, errors.subject_id kept.
    for (const subjectId of [uuid(), 'not-a-uuid']) {
      const badSubject = await t.post('/companion/imports/youtube', { url: PLAYLIST_URL, subject_id: subjectId })
      expect(badSubject.status, subjectId).toBe(422)
      expect(badSubject.json, subjectId).toMatchObject({
        code: 'invalid_url', retryable: false,
        message: 'The selected subject_id is invalid.',
        errors: { subject_id: ['The selected subject_id is invalid.'] },
      })
    }
    expect((await t.get('/companion/items')).data).toHaveLength(0)
  })

  it('accepts the same hosts and playlist ids as the SPA', () => {
    expect(youtubePlaylistId('https://www.youtube.com/playlist?list=PLabcdefghijklmnop&si=abc')).toBe('PLabcdefghijklmnop')
    expect(youtubePlaylistId('https://m.youtube.com/playlist?list=PLabcdefghijklmnop')).toBe('PLabcdefghijklmnop')
    expect(youtubePlaylistId('https://music.youtube.com/playlist?list=PLabcdefghijklmnop')).toBe('PLabcdefghijklmnop')
    expect(() => youtubePlaylistId('https://youtu.be/PLabcdefghijklmnop')).toThrow()
  })

  it('imports a paged playlist as a page of link items, dedupes a repeat and updates in place', async () => {
    const calls: { url: string; headers: Record<string, string> }[] = []
    let videos = [{ id: 'vid00000001', title: 'Lesson one' }, { id: 'vid00000002', title: 'Lesson two' }]
    let fetcher = playlistFetcher(videos, calls)
    const proxy: typeof fetch = (input, init) => fetcher(input, init)
    const t = api({ integrations: { youtubeApiKey: 'test-key', fetch: proxy } })
    const subject = (await t.post('/companion/subjects', { id: uuid(), title: 'Math' })).data

    const first = await t.post('/companion/imports/youtube', { url: PLAYLIST_URL, subject_id: subject.id })
    expect(first.status).toBe(200)
    expect(first.data).toMatchObject({ created: 2, updated: 0, unchanged: 0 })
    expect(first.data.page).toMatchObject({
      kind: 'page', title: 'Algebra playlist', preview: 'Ten lessons', subject_id: subject.id,
      source: 'import', source_ref: 'youtube:playlist:PLabcdefghijklmnop',
    })
    expect(first.data.items).toHaveLength(2)
    expect(first.data.items[0]).toMatchObject({
      kind: 'link', title: 'Lesson one', parent_id: first.data.page.id, position: 0,
      source: 'import', source_ref: 'youtube:video:vid00000001',
      meta: {
        url: 'https://www.youtube.com/watch?v=vid00000001',
        link: {
          url: 'https://www.youtube.com/watch?v=vid00000001', title: 'Lesson one', provider: 'YouTube',
          thumbnail: 'https://i.ytimg.com/vi/vid00000001/hq.jpg', embed_url: 'https://www.youtube-nocookie.com/embed/vid00000001',
        },
      },
    })

    // Key in the header only, never in a URL; two pages were read.
    expect(calls).toHaveLength(3)
    for (const call of calls) {
      expect(call.url).not.toContain('test-key')
      expect(call.url).not.toContain('key=')
      expect(call.headers['x-goog-api-key']).toBe('test-key')
    }

    const pageId = first.data.page.id
    const second = await t.post('/companion/imports/youtube', { url: PLAYLIST_URL, subject_id: subject.id })
    expect(second.status).toBe(200)
    expect(second.data).toMatchObject({ created: 0, updated: 0, unchanged: 2 })
    expect(second.data.page.id).toBe(pageId)
    expect(second.data.items.map((item: any) => item.id)).toEqual(first.data.items.map((item: any) => item.id))

    videos = [{ id: 'vid00000002', title: 'Lesson two renamed' }, { id: 'vid00000001', title: 'Lesson one' }]
    fetcher = playlistFetcher(videos, calls)
    const third = await t.post('/companion/imports/youtube', { url: PLAYLIST_URL, subject_id: subject.id })
    expect(third.status).toBe(200)
    expect(third.data).toMatchObject({ created: 0, updated: 2, unchanged: 0 })
    expect(third.data.page.id).toBe(pageId)
    expect(third.data.items.map((item: any) => item.title)).toEqual(['Lesson two renamed', 'Lesson one'])

    const stored = (await t.get('/companion/items?source=import')).data
    expect(stored).toHaveLength(3)
    expect((await t.get('/companion/items')).data).toHaveLength(3)

    // A video removed upstream leaves its old child row in place; the response lists only current videos.
    videos = [{ id: 'vid00000002', title: 'Lesson two renamed' }]
    fetcher = playlistFetcher(videos, calls)
    const fourth = await t.post('/companion/imports/youtube', { url: PLAYLIST_URL, subject_id: subject.id })
    expect(fourth.status).toBe(200)
    expect(fourth.data).toMatchObject({ created: 0, updated: 0, unchanged: 1 })
    expect(fourth.data.items.map((item: any) => item.source_ref)).toEqual(['youtube:video:vid00000002'])
    const kept = (await t.get('/companion/items')).data
    expect(kept).toHaveLength(3)
    expect(kept.some((item: any) => item.source_ref === 'youtube:video:vid00000001')).toBe(true)
  })

  it('turns mocked YouTube failures into clear codes and writes nothing', async () => {
    const cases: { name: string; fetcher: typeof fetch; status: number; code: string }[] = [
      { name: 'bad key', fetcher: (async () => jsonRes({ error: { status: 'PERMISSION_DENIED', errors: [{ reason: 'keyInvalid' }] } }, 403)) as typeof fetch, status: 502, code: 'auth_failed' },
      { name: 'quota', fetcher: (async () => jsonRes({ error: { status: 'RESOURCE_EXHAUSTED', errors: [{ reason: 'quotaExceeded' }] } }, 403)) as typeof fetch, status: 503, code: 'rate_limited' },
      { name: 'missing', fetcher: (async () => jsonRes({}, 404)) as typeof fetch, status: 404, code: 'not_found' },
      { name: 'server down', fetcher: (async () => jsonRes({}, 500)) as typeof fetch, status: 502, code: 'service_unavailable' },
      { name: 'network', fetcher: (async () => { throw new TypeError('fetch failed') }) as typeof fetch, status: 502, code: 'network' },
      { name: 'timeout', fetcher: (async () => { throw Object.assign(new Error('timed out'), { name: 'TimeoutError' }) }) as typeof fetch, status: 504, code: 'timeout' },
      { name: 'private resolve', fetcher: (async () => { throw new Error('www.googleapis.com is on a private network') }) as typeof fetch, status: 422, code: 'refused' },
      { name: 'garbage', fetcher: (async () => new Response('not json', { status: 200 })) as typeof fetch, status: 502, code: 'service_unavailable' },
    ]
    for (const testCase of cases) {
      const t = api({ integrations: { youtubeApiKey: 'test-key', fetch: testCase.fetcher } })
      const res = await t.post('/companion/imports/youtube', { url: PLAYLIST_URL })
      expect(res.status, testCase.name).toBe(testCase.status)
      expect(res.json.code, testCase.name).toBe(testCase.code)
      expect(res.json.message.length, testCase.name).toBeGreaterThan(10)
      expect(res.json.retryable, testCase.name).toBe(testCase.status !== 422 && testCase.status !== 404)
      expect((await t.get('/companion/items')).data, testCase.name).toHaveLength(0)
    }

    // A failure on the second API call leaves no half-imported page behind.
    const partial: typeof fetch = (async (input) => {
      const url = new URL(String(input))
      return url.pathname.endsWith('/playlists') ? jsonRes({ items: [{ snippet: { title: 'Halfway' } }] }) : jsonRes({}, 503)
    }) as typeof fetch
    const t = api({ integrations: { youtubeApiKey: 'k', fetch: partial } })
    const res = await t.post('/companion/imports/youtube', { url: PLAYLIST_URL })
    expect(res.status).toBe(502)
    expect(res.json.code).toBe('service_unavailable')
    expect((await t.get('/companion/items')).data).toHaveLength(0)
  })
})

/* -------------------------------------------------------------------------- */
/* MCP connections and connection state (AC-SRC-10 / 12)                     */
/* -------------------------------------------------------------------------- */

describe('MCP connections', () => {
  it('lists and disconnects MCP connections honestly, keeping other data', async () => {
    const t = api()
    expect((await t.get('/companion/mcp/connections')).data).toEqual([])

    const made = await t.post('/companion/connections', { id: uuid(), kind: 'mcp', label: 'ChatGPT', token: 'secret-token', meta: { connected_at: '2026-12-01T00:00:00Z' } })
    expect(made.status).toBe(201)
    const row = (await t.get(`/companion/connections/${made.data.id}`)).data
    expect(row.token).toBeUndefined()
    expect(row.has_token).toBe(true)
    expect((await t.get('/companion/mcp/connections')).data).toEqual([{ id: made.data.id, name: 'ChatGPT', connected_at: '2026-12-01T00:00:00Z' }])

    const note = (await t.post('/companion/items', { id: uuid(), kind: 'page', title: 'Kept', meta: { template: 'blank' }, source: 'import' })).data
    const removed = await t.del(`/companion/mcp/connections/${made.data.id}`)
    expect(removed.status).toBe(204)
    expect((await t.get('/companion/mcp/connections')).data).toEqual([])
    expect((await t.get(`/companion/connections/${made.data.id}`)).status).toBe(404)
    expect((await t.get(`/companion/items/${note.id}`)).status).toBe(200)

    const again = await t.del(`/companion/mcp/connections/${made.data.id}`)
    expect(again.status).toBe(404)
    expect(again.json).toMatchObject({ code: 'not_found', message: 'MCP connection not found.' })
    expect((await t.del(`/companion/mcp/connections/${uuid()}`)).status).toBe(404)
    expect((await t.del('/companion/mcp/connections/not-a-uuid')).status).toBe(404)
  })
})

describe('connection state and Sync now', () => {
  it('derives the integrations.json state vocabulary from connection rows', async () => {
    const t = api()
    const moodle = (await t.post('/companion/connections', { kind: 'moodle', label: 'Moodle' })).data
    expect(moodle.state).toBe('waiting')
    expect((await t.patch(`/companion/connections/${moodle.id}`, { status: 'ok' })).data.state).toBe('connected')
    expect((await t.patch(`/companion/connections/${moodle.id}`, { status: 'ok', last_synced_at: '2026-12-20T10:00:00Z' })).data.state).toBe('workingChecked')
    expect((await t.patch(`/companion/connections/${moodle.id}`, { status: 'error', error: 'It stopped answering.' })).data.state).toBe('stopped')

    const ics = (await t.post('/companion/connections', { kind: 'ics', label: 'Timetable' })).data
    expect(ics.state).toBe('notSetUp')
    // status:'error' wins over notSetUp when an ics row has no url yet.
    expect((await t.patch(`/companion/connections/${ics.id}`, { status: 'error', error: 'Feed unreachable.' })).data.state).toBe('stopped')
    expect((await t.patch(`/companion/connections/${ics.id}`, { status: 'ok', url: 'https://example.edu/cal.ics' })).data.state).toBe('linkMade')
    expect((await t.patch(`/companion/connections/${ics.id}`, { status: 'ok', url: 'https://example.edu/cal.ics', last_synced_at: '2026-12-20T10:00:00Z' })).data.state).toBe('workingChecked')

    const boot = (await t.get('/companion/bootstrap')).data
    expect(boot.connections.find((row: any) => row.id === moodle.id).state).toBe('stopped')
    expect(boot.connections.find((row: any) => row.id === ics.id).state).toBe('workingChecked')
  })

  it('dispatches Sync now by connection kind with clear unsupported and unconfigured answers', async () => {
    const t = api()
    const moodle = (await t.post('/companion/connections', { kind: 'moodle', label: 'Moodle' })).data
    const moodleSync = await t.post(`/companion/connections/${moodle.id}/sync`, {})
    expect(moodleSync.status).toBe(503)
    expect(moodleSync.json).toMatchObject({ code: 'not_configured', retryable: true })
    const stopped = (await t.get(`/companion/connections/${moodle.id}`)).data
    expect(stopped).toMatchObject({ status: 'error', state: 'stopped' })
    expect(stopped.error).toMatch(/Moodle sign-in is not set up/)

    for (const kind of ['mcp', 'email', 'teams', 'notion']) {
      const conn = (await t.post('/companion/connections', { kind, label: kind })).data
      const res = await t.post(`/companion/connections/${conn.id}/sync`, {})
      expect(res.status, kind).toBe(409)
      expect(res.json.code, kind).toBe('unsupported')
      expect((await t.get(`/companion/connections/${conn.id}`)).data.status, kind).toBe('pending')
    }

    const ics = (await t.post('/companion/connections', { kind: 'ics', label: 'Timetable', url: 'https://example.edu/cal.ics' })).data
    const icsSync = await t.post(`/companion/connections/${ics.id}/sync`, {})
    expect(icsSync.status).toBe(409)
    expect(icsSync.json.code).toBe('unsupported')
    expect((await t.get(`/companion/connections/${ics.id}`)).data.status).toBe('pending')
    expect((await t.post(`/companion/connections/${uuid()}/sync`, {})).status).toBe(404)

    const source = classroomSource()
    const c = api({ integrations: { classroom: source } })
    const conn = (await c.post('/companion/connections', { kind: 'classroom', label: 'Google Classroom' })).data
    const synced = await c.post(`/companion/connections/${conn.id}/sync`, {})
    expect(synced.status).toBe(200)
    expect(synced.data).toMatchObject({ courses: 2, deadlines: 3, moved: 0 })
    expect(synced.data.connection).toMatchObject({ id: conn.id, status: 'ok', state: 'workingChecked' })
  })

  it('logs integration events without URLs, playlist ids, tokens or keys', async () => {
    const events: { kind: string; action: string; outcome: string; [key: string]: unknown }[] = []
    const fetcher: typeof fetch = (async (input) => {
      const url = new URL(String(input))
      return url.pathname.endsWith('/playlists') ? jsonRes({ items: [{ snippet: { title: 'P' } }] }) : jsonRes({ items: [] })
    }) as typeof fetch
    const t = api({ observe: (event) => events.push(event), integrations: { youtubeApiKey: 'super-secret-key', fetch: fetcher } })
    await t.post('/companion/imports/youtube', { url: PLAYLIST_URL })
    const conn = (await t.post('/companion/connections', { kind: 'mcp', label: 'Claude', token: 'mcp-secret-token' })).data
    await t.del(`/companion/mcp/connections/${conn.id}`)
    const actions = events.filter((event) => event.kind === 'integrations').map((event) => `${event.action}:${event.outcome}`)
    expect(actions).toEqual(['youtube.import:ok', 'mcp.disconnect:ok'])
    const dump = JSON.stringify(events)
    expect(dump).not.toContain('super-secret-key')
    expect(dump).not.toContain('mcp-secret-token')
    expect(dump).not.toContain('PLabcdefghijklmnop')
    expect(dump).not.toContain('youtube.com')
  })
})
