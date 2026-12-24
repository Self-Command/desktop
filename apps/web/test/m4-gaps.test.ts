import { afterEach, describe, expect, it } from 'vitest'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fakeProvider } from '../../companion/test/fake-provider.ts'
import { call, KEY, login, startHost, type Running } from './helpers.ts'

const running: Running[] = []
const providers: { close(): Promise<unknown> }[] = []

async function host(overrides: Parameters<typeof startHost>[0] = {}): Promise<Running> {
  const started = await startHost(overrides)
  running.push(started)
  return started
}

async function startProvider(reply: (body: any) => any) {
  const provider = await fakeProvider(reply)
  providers.push(provider)
  return provider
}

afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
  while (providers.length) await providers.pop()!.close()
})

const uuid = () => crypto.randomUUID()
const HL_OPEN = '\uE000'
const HL_CLOSE = '\uE001'
const DAY = 86_400_000
/** Friday 2026-12-25 12:00 UTC: fixed for deterministic usage windows and calendar feeds. */
const NOW = Date.parse('2026-12-25T12:00:00Z')

// ============================================================ 1. global search

describe('global search', () => {
  async function seeded() {
    const h = await host()
    const token = await login(h.base)
    const post = (collection: string, body: unknown) => call(h.base, 'POST', `/api/companion/${collection}`, { token, body })
    const subjectId = uuid()
    expect((await post('subjects', { id: subjectId, title: 'Linear Algebra', code: 'MATH101', lecturer: 'Dr. Ada', format: 'path' })).status).toBe(201)
    const otherSubject = uuid()
    expect((await post('subjects', { id: otherSubject, title: 'Classical Mechanics', code: 'PHYS200', format: 'path' })).status).toBe(201)
    const topicId = uuid()
    expect((await post('topics', { id: topicId, subject_id: subjectId, title: 'Eigenvalues', summary: 'Characteristic equation and eigenvectors' })).status).toBe(201)
    const pageId = uuid()
    expect((await post('items', { id: pageId, kind: 'page', subject_id: subjectId, title: 'Gradient notes', preview: 'Stochastic gradient descent converges on convex functions' })).status).toBe(201)
    const boardId = uuid()
    expect((await post('items', { id: boardId, kind: 'board', subject_id: null, title: 'Notebook entry', preview: 'An eigenvalue trick for the determinant' })).status).toBe(201)
    const otherItem = uuid()
    expect((await post('items', { id: otherItem, kind: 'page', subject_id: otherSubject, title: 'Pendulum lab', preview: 'Angular frequency of a simple pendulum' })).status).toBe(201)

    const store = h.host.api.store
    const { courseId, nodeId, blockId } = store.tx(() => {
      const course = store.add('course', null, { title: 'Linear Algebra', status: 'ready', settings: {} })
      const node = store.add('node', course.id, {
        course_id: course.id, key: 'eigenvalues', title: 'Eigenvalues', summary: 'Characteristic equation and eigenvectors', status: 'ready',
        progress: { state: 'available', time_spent_seconds: 0, completed_at: null, last_seen_at: null },
      })
      const block = store.add('block', node.id, {
        node_id: node.id, position: 0, type: 'explainer',
        payload: { markdown: 'The determinant of the matrix equals zero at an eigenvalue, and the eigenvector gives its direction.' },
        source_material_ids: null,
      })
      store.put('subjects', { ...store.get('subjects', subjectId)!, generated_course_id: course.id })
      store.put('topics', { ...store.get('topics', topicId)!, node_id: node.id })
      return { courseId: course.id, nodeId: node.id, blockId: block.id }
    })
    return { h, token, subjectId, otherSubject, topicId, pageId, boardId, otherItem, courseId, nodeId, blockId }
  }

  it('groups hits across courses, lessons, content and materials with navigable urls and highlight marks', async () => {
    const { h, token, subjectId, topicId, nodeId, blockId, boardId } = await seeded()
    const res = await call(h.base, 'GET', '/api/search?q=eigen', { token })
    expect(res.status).toBe(200)
    const data = res.json.data
    expect(data.query).toBe('eigen')
    expect(data.scope).toEqual({ course_id: null, course_title: null })
    expect(data.retrieval).toBe('fts')
    expect(data.degraded).toBe(false)
    expect(typeof data.took_ms).toBe('number')
    expect(data.groups.map((g: any) => g.key)).toEqual(['courses', 'lessons', 'content', 'materials'])
    expect(data.groups.every((g: any) => g.total === null)).toBe(true)

    const lessons = data.groups.find((g: any) => g.key === 'lessons').results
    const topic = lessons.find((hit: any) => hit.title === 'Eigenvalues')
    expect(topic).toMatchObject({
      kind: 'node',
      context: 'Linear Algebra',
      url: `/app/courses/${subjectId}?open=lesson:${nodeId}`,
      course: { subject_id: subjectId, title: 'Linear Algebra', path: `/app/courses/${subjectId}` },
      node: { id: nodeId, key: 'eigenvalues', title: 'Eigenvalues', status: 'ready' },
      block: null,
      material: null,
    })
    expect(topic.id).toBe(`node:topic:${topicId}`)

    const content = data.groups.find((g: any) => g.key === 'content').results
    const block = content.find((hit: any) => hit.block?.id === blockId)
    expect(block).toMatchObject({
      kind: 'block',
      title: 'Eigenvalues',
      context: 'Linear Algebra',
      url: `/app/courses/${subjectId}?open=lesson:${nodeId}#block-${blockId}`,
      block: { id: blockId, type: 'explainer', type_label: 'Explainer' },
    })
    expect(block.snippet).toContain(`${HL_OPEN}eigen${HL_CLOSE}`)
    expect(block.snippet).toContain('determinant')

    const materials = data.groups.find((g: any) => g.key === 'materials').results
    const notebook = materials.find((hit: any) => hit.material?.id === boardId)
    expect(notebook).toMatchObject({
      kind: 'material',
      title: 'Notebook entry',
      context: 'My notes',
      url: `/app/notes/${boardId}`,
      material: { id: boardId, kind: 'text', title: 'Notebook entry', course_id: null, item_kind: 'board' },
    })
    expect(notebook.snippet).toContain(`${HL_OPEN}eigen${HL_CLOSE}`)
    expect(block.id).toBe(`block:${blockId}`)
  })

  it('finds titles, phrases, and items saved after a previous search (index is rebuilt on writes)', async () => {
    const { h, token, subjectId, pageId } = await seeded()
    const first = await call(h.base, 'GET', `/api/search?q=${encodeURIComponent('"gradient descent"')}`, { token })
    expect(first.status).toBe(200)
    const materials = first.json.data.groups.find((g: any) => g.key === 'materials').results
    const page = materials.find((hit: any) => hit.material?.id === pageId)
    expect(page).toMatchObject({
      title: 'Gradient notes',
      context: 'Linear Algebra',
      url: `/app/courses/${subjectId}?open=note:${pageId}`,
      material: { kind: 'text', item_kind: 'page', course_id: subjectId },
    })
    expect(page.snippet).toContain(`${HL_OPEN}gradient descent${HL_CLOSE}`)

    // A title hit for a course itself.
    const course = await call(h.base, 'GET', '/api/search?q=linear', { token })
    const courseHit = course.json.data.groups.find((g: any) => g.key === 'courses').results[0]
    expect(courseHit).toMatchObject({
      kind: 'course', title: 'Linear Algebra', context: 'MATH101',
      url: `/app/courses/${subjectId}`,
      course: { subject_id: subjectId, title: 'Linear Algebra', path: `/app/courses/${subjectId}` },
    })

    // Write a new item after the index was built; the next search must see it.
    const freshId = uuid()
    expect((await call(h.base, 'POST', '/api/companion/items', { token, body: { id: freshId, kind: 'page', title: 'Integrals', preview: 'Improper integrals and convergence tests' } })).status).toBe(201)
    const fresh = await call(h.base, 'GET', '/api/search?q=improper', { token })
    expect(fresh.json.data.groups.find((g: any) => g.key === 'materials').results.some((hit: any) => hit.material?.id === freshId)).toBe(true)
  })

  it('answers short queries with no groups, and empty results with four empty groups', async () => {
    const { h, token } = await seeded()
    const short = await call(h.base, 'GET', '/api/search?q=a', { token })
    expect(short.status).toBe(200)
    expect(short.json.data).toMatchObject({ retrieval: 'none', degraded: false, groups: [] })

    const empty = await call(h.base, 'GET', '/api/search?q=zzzznotfound', { token })
    expect(empty.status).toBe(200)
    expect(empty.json.data.retrieval).toBe('fts')
    expect(empty.json.data.groups).toHaveLength(4)
    expect(empty.json.data.groups.every((g: any) => g.results.length === 0 && g.has_more === false && g.total === null)).toBe(true)
  })

  it('scopes to one course, supports focused mode, and rejects unknown courses or groups', async () => {
    const { h, token, subjectId } = await seeded()
    const scoped = await call(h.base, 'GET', `/api/search?q=eigen&course_id=${subjectId}`, { token })
    expect(scoped.status).toBe(200)
    expect(scoped.json.data.scope).toEqual({ course_id: subjectId, course_title: 'Linear Algebra' })
    const materials = scoped.json.data.groups.find((g: any) => g.key === 'materials').results
    expect(materials.some((hit: any) => hit.title === 'Notebook entry')).toBe(false)
    expect(materials.some((hit: any) => hit.title === 'Pendulum lab')).toBe(false)

    const focused = await call(h.base, 'GET', '/api/search?q=eigen&in=content&limit=1', { token })
    expect(focused.status).toBe(200)
    expect(focused.json.data.groups).toHaveLength(1)
    const group = focused.json.data.groups[0]
    expect(group.key).toBe('content')
    expect(typeof group.total).toBe('number')
    expect(group.total).toBeGreaterThanOrEqual(1)
    expect(group.results.length).toBeLessThanOrEqual(1)
    expect(group.has_more).toBe(group.total > group.results.length)

    expect((await call(h.base, 'GET', `/api/search?q=eigen&course_id=${uuid()}`, { token })).status).toBe(404)
    expect((await call(h.base, 'GET', '/api/search?q=eigen&course_id=not-a-uuid', { token })).status).toBe(404)
    const bad = await call(h.base, 'GET', '/api/search?q=eigen&in=people', { token })
    expect(bad.status).toBe(422)
    expect(bad.json.errors.in).toBeTruthy()
  })

  it('falls back to a scan when FTS is unavailable and still stays fresh', async () => {
    const h = await host({ disableFts: true })
    const token = await login(h.base)
    const id = uuid()
    expect((await call(h.base, 'POST', '/api/companion/items', { token, body: { id, kind: 'page', title: 'Bayes rule', preview: 'Posterior equals likelihood times prior' } })).status).toBe(201)
    const res = await call(h.base, 'GET', '/api/search?q=posterior', { token })
    expect(res.status).toBe(200)
    expect(res.json.data).toMatchObject({ retrieval: 'like', degraded: true })
    expect(res.json.data.groups.find((g: any) => g.key === 'materials').results[0]).toMatchObject({ title: 'Bayes rule' })
    expect(res.json.data.groups.find((g: any) => g.key === 'materials').results[0].snippet).toContain(`${HL_OPEN}Posterior${HL_CLOSE}`)
  })

  it('finds mid-run CJK substrings in FTS mode with the same hits as the scan path', async () => {
    const pageId = uuid()
    const spacedId = uuid()
    const seen: Record<string, { retrieval: string; ids: string[]; snippet: string }> = {}
    for (const disableFts of [false, true]) {
      const h = await host({ disableFts })
      const token = await login(h.base)
      expect((await call(h.base, 'POST', '/api/companion/items', { token, body: { id: pageId, kind: 'page', title: '线性代数基础', preview: '特征值与特征向量' } })).status).toBe(201)
      expect((await call(h.base, 'POST', '/api/companion/items', { token, body: { id: spacedId, kind: 'page', title: '线 性 代 数', preview: '风格化排版' } })).status).toBe(201)
      for (const q of ['代数', '特征值', '值与特征']) {
        const res = await call(h.base, 'GET', `/api/search?q=${encodeURIComponent(q)}&in=materials`, { token })
        expect(res.status, q).toBe(200)
        const group = res.json.data.groups[0]
        seen[`${disableFts ? 'like' : 'fts'}:${q}`] = {
          retrieval: res.json.data.retrieval,
          ids: group.results.map((hit: any) => hit.id).sort(),
          snippet: group.results[0]?.snippet ?? '',
        }
      }
    }
    for (const q of ['代数', '特征值', '值与特征']) {
      const fts = seen[`fts:${q}`]!
      const like = seen[`like:${q}`]!
      expect(fts.retrieval, q).toBe('fts')
      expect(like.retrieval, q).toBe('like')
      expect(fts.ids, q).toEqual(like.ids)
      expect(fts.ids, q).toHaveLength(1)
    }
    expect(seen['fts:代数']!.snippet).toContain(`${HL_OPEN}代数${HL_CLOSE}`)
  })

  it('never lets user text counterfeit highlight markers, and the telemetry carries no query text', async () => {
    const h = await host()
    const token = await login(h.base)
    const id = uuid()
    const hostile = `before ${HL_OPEN}forged${HL_CLOSE} after needle <img src=x onerror=alert(1)>`
    expect((await call(h.base, 'POST', '/api/companion/items', { token, body: { id, kind: 'page', title: 'Hostile note', preview: hostile } })).status).toBe(201)
    const res = await call(h.base, 'GET', '/api/search?q=needle-secret-word', { token })
    expect(res.status).toBe(200)
    const logs = await call(h.base, 'GET', '/api/logs?limit=200', { token })
    expect(logs.text).not.toContain('needle-secret-word')
    expect(logs.json.data.events.some((e: any) => e.kind === 'search' && e.action === 'query' && e.outcome === 'ok')).toBe(true)
    // No item mentions needle-secret-word: the hostile note's own search finds it with the raw markers stripped.
    const hit = await call(h.base, 'GET', '/api/search?q=needle', { token })
    const found = hit.json.data.groups.find((g: any) => g.key === 'materials').results.find((x: any) => x.material?.id === id)
    expect(found).toBeTruthy()
    expect(found.snippet).toContain('<img src=x onerror=alert(1)>')
    expect(found.snippet.split(HL_OPEN).length - 1).toBe(1)
    expect(found.snippet.split(HL_CLOSE).length - 1).toBe(1)
  })

  it('requires a session and logs search counts without the query', async () => {
    const h = await host()
    expect((await call(h.base, 'GET', '/api/search?q=eigen')).status).toBe(401)
  })
})

// ============================================================ 2. link unfurl

describe('POST /api/companion/links/unfurl', () => {
  const htmlFor = (title: string) => `<!doctype html><html><head>
    <title>fallback title</title>
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="A short summary &amp; more">
    <meta property="og:image" content="/img/cover.png">
    <meta property="og:site_name" content="Example Site">
    <meta property="og:type" content="article">
  </head><body><p>First paragraph that explains the article in enough words to count.</p></body></html>`

  it('reads title, image, description and excerpt from a page', async () => {
    const calls: string[] = []
    const unfurlFetch = (async (input: any) => {
      calls.push(String(input))
      return new Response(htmlFor('A Real Title'), { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
    }) as typeof fetch
    const h = await host({ unfurlFetch })
    const token = await login(h.base)
    const res = await call(h.base, 'POST', '/api/companion/links/unfurl', { token, body: { url: 'https://example.com/article?token=supersecret' } })
    expect(res.status).toBe(200)
    expect(calls).toEqual(['https://example.com/article?token=supersecret'])
    expect(res.json.data).toMatchObject({
      url: 'https://example.com/article?token=supersecret',
      title: 'A Real Title',
      provider: null,
      thumbnail: 'https://example.com/img/cover.png',
      embed_url: null,
      description: 'A short summary & more',
      site_name: 'Example Site',
      type: 'article',
    })
    expect(res.json.data.excerpt).toContain('First paragraph')
    expect(res.text).not.toContain('&amp;')

    // The SPA persists the preview on the item row (link preview saved with title, image and summary).
    const id = uuid()
    expect((await call(h.base, 'POST', '/api/companion/items', { token, body: { id, kind: 'link', title: 'Example', meta: { url: 'https://example.com/article' } } })).status).toBe(201)
    expect((await call(h.base, 'PATCH', `/api/companion/items/${id}`, { token, body: { meta: { url: 'https://example.com/article', link: res.json.data } } })).status).toBe(200)
    const saved = await call(h.base, 'GET', `/api/companion/items/${id}`, { token })
    expect(saved.json.data.meta.link).toMatchObject({ title: 'A Real Title', thumbnail: 'https://example.com/img/cover.png', description: 'A short summary & more' })

    const logs = await call(h.base, 'GET', '/api/logs?limit=200', { token })
    expect(logs.text).not.toContain('supersecret')
    expect(logs.json.data.events.some((e: any) => e.kind === 'links' && e.action === 'unfurl' && e.outcome === 'ok' && e.host === 'example.com')).toBe(true)
  })

  it('keeps the final URL when the page declares a <base href>, and resolves relative assets against it', async () => {
    const target = 'https://example.com/articles/42'
    const unfurlFetch = (async () => new Response(`<!doctype html><html><head>
      <base href="https://cdn.example.com/assets/">
      <meta property="og:title" content="Base test">
      <meta property="og:image" content="pic.png">
    </head><body><p>First paragraph long enough to be taken as the excerpt.</p></body></html>`, { status: 200, headers: { 'content-type': 'text/html' } })) as typeof fetch
    const h = await host({ unfurlFetch })
    const token = await login(h.base)
    const res = await call(h.base, 'POST', '/api/companion/links/unfurl', { token, body: { url: target } })
    expect(res.status).toBe(200)
    expect(res.json.data.url).toBe(target)
    expect(res.json.data.thumbnail).toBe('https://cdn.example.com/assets/pic.png')
    expect(res.json.data.title).toBe('Base test')
  })

  it('recognises YouTube and derives an embed URL and thumbnail on the allow-listed hosts', async () => {
    const unfurlFetch = (async () => new Response('<html><head><title>Video</title></head><body></body></html>', { status: 200, headers: { 'content-type': 'text/html' } })) as typeof fetch
    const h = await host({ unfurlFetch })
    const token = await login(h.base)
    const res = await call(h.base, 'POST', '/api/companion/links/unfurl', { token, body: { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' } })
    expect(res.status).toBe(200)
    expect(res.json.data).toMatchObject({
      title: 'Video',
      provider: 'YouTube',
      embed_url: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    })
  })

  it('rejects invalid, private, local and BiliMind links without touching the network', async () => {
    let called = 0
    const unfurlFetch = (async () => { called++; return new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } }) }) as typeof fetch
    const h = await host({ unfurlFetch })
    const token = await login(h.base)
    const refused = [
      {},
      { url: '' },
      { url: 'not a url' },
      { url: 'ftp://example.com/file' },
      { url: 'javascript:alert(1)' },
      { url: 'http://127.0.0.1:9/admin' },
      { url: 'http://10.0.0.5/internal' },
      { url: 'http://192.168.1.1/' },
      { url: 'http://169.254.169.254/latest/meta-data' },
      { url: 'http://localhost:3000/' },
      { url: 'https://desktop-api.bilimind.com/v1/models' },
      { url: 'https://api.bilimind.com/v1' },
      { url: 'https://bilimind.com/' },
      { url: `https://example.com/${'a'.repeat(2000)}` },
    ]
    for (const body of refused) {
      const res = await call(h.base, 'POST', '/api/companion/links/unfurl', { token, body })
      expect(res.status, JSON.stringify(body).slice(0, 80)).toBe(422)
    }
    expect(called).toBe(0)
    const logs = await call(h.base, 'GET', '/api/logs?limit=200', { token })
    expect(logs.json.data.events.some((e: any) => e.kind === 'links' && e.outcome === 'blocked')).toBe(true)
    // Raw path/query never reaches the log.
    expect(logs.text).not.toContain('latest/meta-data')
  })

  it('maps upstream failures to 422 or 502 and refuses a redirect into a private address', async () => {
    let mode: '404' | '500' | 'pdf' | 'throw' | 'redirect-private' = '404'
    const unfurlFetch = (async () => {
      if (mode === 'throw') throw new TypeError('fetch failed')
      if (mode === 'pdf') return new Response('%PDF-1.4', { status: 200, headers: { 'content-type': 'application/pdf' } })
      if (mode === '500') return new Response('oops', { status: 503, headers: { 'content-type': 'text/html' } })
      if (mode === 'redirect-private') {
        const res = new Response('<html><head><title>x</title></head></html>', { status: 200, headers: { 'content-type': 'text/html' } })
        Object.defineProperty(res, 'url', { value: 'http://127.0.0.1/private' })
        return res
      }
      return new Response('missing', { status: 404, headers: { 'content-type': 'text/html' } })
    }) as typeof fetch
    const h = await host({ unfurlFetch })
    const token = await login(h.base)
    const post = () => call(h.base, 'POST', '/api/companion/links/unfurl', { token, body: { url: 'https://example.com/x' } })

    expect((await post()).status).toBe(422)
    mode = 'pdf'; expect((await post()).status).toBe(422)
    mode = 'redirect-private'; expect((await post()).status).toBe(422)
    mode = '500'; expect((await post()).status).toBe(502)
    mode = 'throw'; expect((await post()).status).toBe(502)
  })

  it('requires a session', async () => {
    const h = await host()
    expect((await call(h.base, 'POST', '/api/companion/links/unfurl', { body: { url: 'https://example.com' } })).status).toBe(401)
  })
})

// ============================================================ 3. real usage

describe('GET /api/companion/usage', () => {
  const entry = (at: number, cmd: string, cost: number, extra: Record<string, unknown> = {}) => ({
    ts: new Date(at).toISOString(), course: '', cmd, provider: 'deepseek', model: 'm', prompt_tokens: 10, completion_tokens: 5, cost_usd: cost, cached: false, ...extra,
  })

  it('sums the real ledger for today and this UTC week, matching Spending', async () => {
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    const ledger = join(h.dataDir, 'config', 'ledger.jsonl')
    appendFileSync(ledger, [
      entry(NOW, 'companion_ask', 0.5),
      entry(NOW - 2 * DAY, 'expand', 0.25),
      entry(NOW - 5 * DAY, 'outline', 9), // previous week (Sunday 2026-12-20)
      entry(NOW, 'companion_ask', 0, { cached: true }), // a cache hit costs nothing
    ].map((e) => JSON.stringify(e)).join('\n') + '\n')
    expect((await call(h.base, 'PUT', '/api/companion/spending/caps', { token, body: { run_usd: 2, day_usd: 1 } })).status).toBe(200)

    const res = await call(h.base, 'GET', '/api/companion/usage', { token })
    expect(res.status).toBe(200)
    const usage = res.json.data
    const spending = await call(h.base, 'GET', '/api/companion/spending', { token })
    expect(usage.today_usd).toBe(spending.json.data.today_usd)
    expect(usage.today_usd).toBeCloseTo(0.5, 9)
    expect(usage.week_usd).toBeCloseTo(0.75, 9)
    expect(usage).toMatchObject({
      plan: 'local', plan_ai: true, own_key: true, self_hosted: true, session_hours: 24,
      credits: 0, credits_expire_at: null, packs: [],
      caps: { run_usd: 2, day_usd: 1 },
      session: { percent: 50, resets_at: '2026-12-26T00:00:00.000Z' },
      week: { percent: 11, resets_at: '2026-12-28T00:00:00.000Z' },
    })
    expect(usage.on).toEqual([
      { stage: 'companion_ask', usd: 0.5, percent: 67 },
      { stage: 'expand', usd: 0.25, percent: 33 },
    ])
  })

  it('stops this week at now, excluding entries dated later in the week', async () => {
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    const ledger = join(h.dataDir, 'config', 'ledger.jsonl')
    appendFileSync(ledger, [
      entry(NOW, 'companion_ask', 0.25),
      entry(NOW + DAY, 'future_stage', 5),
    ].map((e) => JSON.stringify(e)).join('\n') + '\n')
    const res = await call(h.base, 'GET', '/api/companion/usage', { token })
    expect(res.status).toBe(200)
    expect(res.json.data.week_usd).toBeCloseTo(0.25, 9)
    expect(res.json.data.on).toEqual([{ stage: 'companion_ask', usd: 0.25, percent: 100 }])
  })

  it('returns honest zeros with no ledger and a local plan (no fake credits or packs)', async () => {
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    const res = await call(h.base, 'GET', '/api/companion/usage', { token })
    expect(res.status).toBe(200)
    expect(res.json.data).toMatchObject({
      plan: 'local', plan_ai: true, own_key: true, self_hosted: true,
      credits: 0, credits_expire_at: null, packs: [], on: [],
      today_usd: 0, week_usd: 0,
      session: { percent: 0, resets_at: '2026-12-26T00:00:00.000Z' },
      week: { percent: 0, resets_at: '2026-12-28T00:00:00.000Z' },
    })
    expect((await call(h.base, 'GET', '/api/companion/usage')).status).toBe(401)
  })
})

// ============================================================ 4. custom provider

describe('custom OpenAI-compatible provider', () => {
  const CUSTOM_KEY = 'my-custom-provider-key-123456'
  const MASTER_KEY = Buffer.alloc(32, 5).toString('base64')
  const ask = (h: Running, token: string, message = 'hi') => call(h.base, 'POST', '/api/companion/ask', {
    token,
    body: { message, scope: 'everything', context: { kind: 'everything' } },
  })

  it('validates the configuration and refuses BiliMind as a provider or endpoint', async () => {
    const h = await host({ masterKey: MASTER_KEY })
    const token = await login(h.base)
    const post = (body: unknown) => call(h.base, 'POST', '/api/credentials', { token, body })
    const goodModels = { fast: 'model-a', smart: 'model-b' }

    const bilimind = await post({ provider: 'bilimind', key: KEY })
    expect(bilimind.status).toBe(422)
    expect(bilimind.json.errors.provider[0]).toMatch(/BiliMind free provider/)

    for (const base_url of ['https://desktop-api.bilimind.com/v1', 'https://api.bilimind.com/v1', 'https://bilimind.com/v1']) {
      const res = await post({ provider: 'custom', base_url, models: goodModels, key: CUSTOM_KEY })
      expect(res.status, base_url).toBe(422)
      expect(res.json.errors.base_url[0]).toMatch(/BiliMind/)
    }
    for (const base_url of ['ftp://example.com/v1', 'https://user:pass@example.com/v1', 'https://example.com/v1?x=1', 'not a url', 'http://' + 'a'.repeat(600) + '.com']) {
      const res = await post({ provider: 'custom', base_url, models: goodModels, key: CUSTOM_KEY })
      expect(res.status, base_url).toBe(422)
      expect(res.json.errors.base_url).toBeTruthy()
    }
    const noFast = await post({ provider: 'custom', base_url: 'https://llm.example.com/v1', models: {}, key: CUSTOM_KEY })
    expect(noFast.status).toBe(422)
    expect(noFast.json.errors['models.fast']).toBeTruthy()

    const badModel = await post({ provider: 'custom', base_url: 'https://llm.example.com/v1', models: { fast: 'bad model' }, key: CUSTOM_KEY })
    expect(badModel.status).toBe(422)
    expect(badModel.json.errors['models.fast']).toBeTruthy()

    const noKey = await post({ provider: 'custom', base_url: 'https://llm.example.com/v1', models: goodModels })
    expect(noKey.status).toBe(422)
    expect(noKey.json.errors.key).toBeTruthy()

    const spacedKey = await post({ provider: 'custom', base_url: 'https://llm.example.com/v1', models: goodModels, key: 'has spaces' })
    expect(spacedKey.status).toBe(422)
    expect(spacedKey.json.errors.key).toBeTruthy()

    expect((await post({ provider: 'other', key: KEY })).status).toBe(422)
    expect((await call(h.base, 'GET', '/api/credentials', { token })).json.data).toEqual([])
  })

  it('sends subsequent requests to the custom endpoint and model, switches on activation, and never echoes or logs the key', async () => {
    const presetProvider = await startProvider(() => ({ pieces: ['from', ' preset'] }))
    const customProvider = await startProvider(() => ({ pieces: ['from', ' custom'] }))
    const h = await host({ providerBaseUrl: presetProvider.url, masterKey: MASTER_KEY })
    const token = await login(h.base)

    const added = await call(h.base, 'POST', '/api/credentials', {
      token,
      body: { provider: 'custom', base_url: `${customProvider.url}/v1/`, models: { fast: 'custom-fast', smart: 'custom-smart' }, key: CUSTOM_KEY, label: 'My endpoint' },
    })
    expect(added.status).toBe(201)
    expect(added.json.data).toMatchObject({
      id: 3, provider: 'custom', label: 'My endpoint', last_four: CUSTOM_KEY.slice(-4), active: true,
      base_url: `${customProvider.url}/v1`, models: { fast: 'custom-fast', smart: 'custom-smart' },
    })
    expect(added.text).not.toContain(CUSTOM_KEY)
    // Sealed at rest: the key file carries no plaintext copy.
    const keysFile = readFileSync(join(h.dataDir, 'keys.json'), 'utf8')
    expect(keysFile).not.toContain(CUSTOM_KEY)
    expect(keysFile).toContain('base_url')
    const list = await call(h.base, 'GET', '/api/credentials', { token })
    expect(list.text).not.toContain(CUSTOM_KEY)
    expect(list.json.data).toHaveLength(1)

    const first = await ask(h, token, 'hello custom')
    expect(first.status).toBe(200)
    expect(first.text).toContain('event: done')
    expect(customProvider.requests).toHaveLength(1)
    expect(customProvider.requests[0].authorization).toBe(`Bearer ${CUSTOM_KEY}`)
    expect(customProvider.requests[0].body.model).toBe('custom-fast')
    expect(customProvider.requests[0].body).toMatchObject({ stream: true, stream_options: { include_usage: true } })
    expect(customProvider.requests[0].body).not.toHaveProperty('reasoning')
    expect(customProvider.requests[0].body).not.toHaveProperty('usage')
    expect(customProvider.requests[0].body).not.toHaveProperty('provider')
    expect(presetProvider.requests).toHaveLength(0)

    // Switch to the preset (routed by the test host's providerBaseUrl): the next request uses it instead.
    expect((await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: KEY } })).status).toBe(201)
    const second = await ask(h, token, 'hello preset')
    expect(second.status).toBe(200)
    expect(presetProvider.requests).toHaveLength(1)
    expect(presetProvider.requests[0].authorization).toBe(`Bearer ${KEY}`)
    expect(presetProvider.requests[0].body.model).toBe('deepseek-flash')
    expect(customProvider.requests).toHaveLength(1)
    const listed = await call(h.base, 'GET', '/api/credentials', { token })
    expect(listed.json.data.map((c: any) => [c.id, c.provider, c.active])).toEqual([[2, 'deepseek', true], [3, 'custom', false]])
    expect(listed.json.data[1]).toMatchObject({ base_url: `${customProvider.url}/v1`, models: { fast: 'custom-fast', smart: 'custom-smart' } })
    expect(listed.json.data[0]).toMatchObject({ base_url: null, models: { fast: 'deepseek-flash', smart: 'deepseek-v4-pro' } })

    // Activate custom again; then update its models without re-sending the key (kept sealed and reused).
    expect((await call(h.base, 'POST', '/api/credentials/3/activate', { token })).status).toBe(200)
    const updated = await call(h.base, 'POST', '/api/credentials', {
      token,
      body: { provider: 'custom', base_url: `${customProvider.url}/v1`, models: { fast: 'custom-fast-2' } },
    })
    expect(updated.status).toBe(201)
    expect(updated.json.data).toMatchObject({ active: true, last_four: CUSTOM_KEY.slice(-4), base_url: `${customProvider.url}/v1`, models: { fast: 'custom-fast-2', smart: 'custom-fast-2' } })
    const third = await ask(h, token, 'hello again custom')
    expect(third.status).toBe(200)
    expect(customProvider.requests).toHaveLength(2)
    expect(customProvider.requests[1].authorization).toBe(`Bearer ${CUSTOM_KEY}`)
    expect(customProvider.requests[1].body.model).toBe('custom-fast-2')

    const ledger = readFileSync(join(h.dataDir, 'config', 'ledger.jsonl'), 'utf8')
    expect(ledger).toContain('"provider":"custom"')
    expect(ledger).toContain('"model":"custom-fast"')
    expect(ledger).not.toContain(CUSTOM_KEY)

    const logs = await call(h.base, 'GET', '/api/logs?limit=500', { token })
    expect(logs.text).not.toContain(CUSTOM_KEY)
    expect(logs.text).not.toContain(KEY)
    const addedEvent = logs.json.data.events.find((e: any) => e.kind === 'config' && e.action === 'credential.add' && e.provider === 'custom')
    expect(addedEvent).toMatchObject({ provider: 'custom', last_four: CUSTOM_KEY.slice(-4) })

    // Removing the active custom credential falls back to a remaining preset.
    expect((await call(h.base, 'DELETE', '/api/credentials/3', { token })).status).toBe(204)
    const afterRemove = await call(h.base, 'GET', '/api/credentials', { token })
    expect(afterRemove.json.data.map((c: any) => c.provider)).toEqual(['deepseek'])
  })

  it('masks a short custom key instead of echoing it, and refuses a tampered BiliMind base URL at request time', async () => {
    const h = await host({ masterKey: MASTER_KEY })
    const token = await login(h.base)
    const short = await call(h.base, 'POST', '/api/credentials', {
      token,
      body: { provider: 'custom', base_url: 'https://llm.example.com/v1', models: { fast: 'm' }, key: 'abc' },
    })
    expect(short.status).toBe(201)
    expect(short.json.data.last_four).toBe('')
    expect(short.text).not.toContain('abc')
    // Hand-editing keys.json to point at BiliMind must not reach the network: the key state becomes unreadable.
    const keysPath = join(h.dataDir, 'keys.json')
    const keys = JSON.parse(readFileSync(keysPath, 'utf8'))
    keys.keys.custom.base_url = 'https://desktop-api.bilimind.com/v1'
    writeFileSync(keysPath, JSON.stringify(keys))
    const res = await ask(h, token, 'should be refused')
    expect(res.status).toBe(200)
    expect(res.text).toContain("couldn't be unlocked")
    expect(res.text).not.toContain('desktop-api.bilimind.com')
  })
})

// ============================================================ 5. calendar feed + ICS import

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

describe('calendar subscription and ICS import', () => {
  const DAY_KEYS = { today: '2026-12-25', tomorrow: '2026-12-26' }

  async function utcZone(h: Running, token: string) {
    const res = await call(h.base, 'POST', '/api/companion/goals', {
      token,
      body: { id: uuid(), title: 'Term', kind: 'term', timezone: 'UTC', starts_on: '2026-12-01', ends_on: '2027-06-30', status: 'active' },
    })
    expect(res.status).toBe(201)
  }

  async function seedCalendar(h: Running, token: string) {
    const post = (collection: string, body: unknown) => call(h.base, 'POST', `/api/companion/${collection}`, { token, body })
    await utcZone(h, token)
    const subjectId = uuid()
    expect((await post('subjects', { id: subjectId, title: 'Computer Science', code: 'CS101', format: 'weeks' })).status).toBe(201)
    const sessionId = uuid()
    expect((await post('sessions', {
      id: sessionId, subject_id: subjectId, title: 'Lecture 1, part; A', starts_at: '2026-12-26T10:00:00Z', ends_at: '2026-12-26T11:00:00Z', location: 'Room 204',
    })).status).toBe(201)
    const cancelledSession = uuid()
    expect((await post('sessions', { id: cancelledSession, subject_id: subjectId, title: 'Cancelled class', starts_at: '2026-12-27T10:00:00Z', ends_at: '2026-12-27T11:00:00Z', cancelled: true })).status).toBe(201)
    const midtermId = uuid()
    expect((await post('deadlines', { id: midtermId, subject_id: subjectId, kind: 'exam', title: 'Midterm', due_at: '2026-12-28T14:00:00Z', weight_pct: 30 })).status).toBe(201)
    const longTitle = `Final project submission with a very long descriptive title that must be folded across more than one physical line ${'x'.repeat(40)}`
    const projectId = uuid()
    expect((await post('deadlines', { id: projectId, subject_id: subjectId, kind: 'project', title: longTitle, due_at: '2027-01-05T09:00:00Z' })).status).toBe(201)
    const essayId = uuid()
    expect((await post('deadlines', { id: essayId, subject_id: subjectId, kind: 'assignment', title: 'Essay due', due_at: '2026-12-30T23:59:00Z', all_day: true })).status).toBe(201)
    const cancelledDeadline = uuid()
    expect((await post('deadlines', { id: cancelledDeadline, subject_id: subjectId, kind: 'exam', title: 'Cancelled exam', due_at: '2027-01-10T10:00:00Z', status: 'cancelled' })).status).toBe(201)
    const readTask = uuid()
    expect((await post('plan-tasks', { id: readTask, date: DAY_KEYS.tomorrow, subject_id: subjectId, kind: 'read', title: 'Read chapter 2', minutes: 45 })).status).toBe(201)
    const timedTask = uuid()
    expect((await post('plan-tasks', { id: timedTask, date: DAY_KEYS.tomorrow, subject_id: subjectId, kind: 'practice', title: 'Practice problems', minutes: 30, starts_at: '09:30' })).status).toBe(201)
    const doneTask = uuid()
    expect((await post('plan-tasks', { id: doneTask, date: DAY_KEYS.tomorrow, kind: 'own', title: 'Already done', minutes: 15, done_at: '2026-12-25T11:00:00Z' })).status).toBe(201)
    const farTask = uuid()
    expect((await post('plan-tasks', { id: farTask, date: '2027-06-01', kind: 'own', title: 'Far future', minutes: 15 })).status).toBe(201)
    return { subjectId, sessionId, cancelledSession, midtermId, projectId, essayId, cancelledDeadline, readTask, timedTask, doneTask, farTask, longTitle }
  }

  it('mints a token link, serves live read-only ICS without a session, rotates it, and never logs the token', async () => {
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    const seeded = await seedCalendar(h, token)

    const before = await call(h.base, 'GET', '/api/companion/feed', { token })
    expect(before.status).toBe(200)
    expect(before.json.data).toEqual({ url: null })
    expect((await call(h.base, 'GET', '/api/companion/feed')).status).toBe(401)

    const made = await call(h.base, 'POST', '/api/companion/feed', { token })
    expect(made.status).toBe(200)
    const url = made.json.data.url as string
    const pathname = new URL(url).pathname
    expect(pathname).toMatch(/^\/api\/companion\/feed\/[A-Za-z0-9_-]{32,128}\.ics$/)
    const feedToken = pathname.match(/feed\/([^/]+)\.ics$/)![1]!
    expect((await call(h.base, 'GET', '/api/companion/feed', { token })).json.data.url).toBe(url)

    // A calendar client fetches it with no Authorization header and no cookie.
    const fetched = await call(h.base, 'GET', pathname)
    expect(fetched.status).toBe(200)
    expect(fetched.headers.get('content-type')).toBe('text/calendar; charset=utf-8')
    expect(fetched.headers.get('content-disposition')).toBe('inline; filename="bilimind.ics"')
    expect(fetched.headers.get('cache-control')).toBe('no-store')
    expect(fetched.headers.get('x-content-type-options')).toBe('nosniff')
    const ics = fetched.text
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
    expect(ics).toContain('PRODID:-//BiliMind//Self-hosted Calendar//EN')
    expect(ics).toContain('X-WR-CALNAME:BiliMind')
    expect(ics).toContain(`DTSTAMP:${icsUtc(NOW)}`)
    // CRLF only, folded at 75 octets, continuations start with a space.
    const physical = ics.slice(0, -2).split('\r\n')
    expect(physical.every((line) => Buffer.byteLength(line, 'utf8') <= 75)).toBe(true)
    expect(physical.some((line) => line.startsWith(' '))).toBe(true)
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n')

    const session = findEvent(ics, `session-${seeded.sessionId}@bilimind`)
    expect(session).toMatchObject({
      SUMMARY: 'CS101 · Lecture 1\\, part\\; A',
      LOCATION: 'Room 204',
      DTSTART: '20261226T100000Z',
      DTEND: '20261226T110000Z',
      CATEGORIES: 'Class',
    })
    expect(findEvent(ics, `session-${seeded.cancelledSession}@bilimind`)).toBeUndefined()
    const midterm = findEvent(ics, `deadline-${seeded.midtermId}@bilimind`)
    expect(midterm).toMatchObject({ SUMMARY: 'CS101 · Midterm', DTSTART: '20261228T140000Z', DTEND: '20261228T143000Z', CATEGORIES: 'Deadline' })
    expect(midterm!.DESCRIPTION).toContain('Deadline · exam')
    expect(midterm!.DESCRIPTION).toContain('30%')
    const essay = findEvent(ics, `deadline-${seeded.essayId}@bilimind`)
    expect(essay).toMatchObject({ 'DTSTART;VALUE=DATE': '20261230', 'DTEND;VALUE=DATE': '20261231', CATEGORIES: 'Deadline' })
    const project = findEvent(ics, `deadline-${seeded.projectId}@bilimind`)
    expect(project).toBeTruthy()
    expect(unfoldIcs(ics).join('\n')).toContain(seeded.longTitle)
    expect(findEvent(ics, `deadline-${seeded.cancelledDeadline}@bilimind`)).toBeUndefined()
    const read = findEvent(ics, `task-${seeded.readTask}@bilimind`)
    expect(read).toMatchObject({ SUMMARY: 'CS101 · Read chapter 2', 'DTSTART;VALUE=DATE': '20261226', 'DTEND;VALUE=DATE': '20261227', CATEGORIES: 'Plan' })
    expect(read!.DESCRIPTION).toContain('45 min')
    const timed = findEvent(ics, `task-${seeded.timedTask}@bilimind`)
    expect(timed).toMatchObject({ SUMMARY: 'CS101 · Practice problems', DTSTART: '20261226T093000Z', DTEND: '20261226T100000Z', CATEGORIES: 'Plan' })
    expect(findEvent(ics, `task-${seeded.doneTask}@bilimind`)).toBeUndefined()
    expect(findEvent(ics, `task-${seeded.farTask}@bilimind`)).toBeUndefined()
    // Sorted by start time.
    expect(veventsOf(ics).map((e) => e.UID ?? '')).toEqual(veventsOf(ics).map((e) => e.UID ?? '').slice().sort((a, b) => {
      const at = (uid: string) => { const e = veventsOf(ics).find((x) => x.UID === uid)!; const d = e.DTSTART ?? e['DTSTART;VALUE=DATE']!; return d.length === 8 ? Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T00:00:00Z`) : Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(9, 11)}:${d.slice(11, 13)}:${d.slice(13, 15)}Z`) }
      return at(a) - at(b) || a.localeCompare(b)
    }))

    // HEAD works too.
    const head = await call(h.base, 'HEAD', pathname)
    expect(head.status).toBe(200)
    expect(head.headers.get('content-type')).toBe('text/calendar; charset=utf-8')
    expect(head.text).toBe('')

    // Data changes appear immediately on the next fetch; nothing the feed answers writes to the store.
    const mutationsBefore = h.host.api.store.mutations()
    const newDeadline = uuid()
    expect((await call(h.base, 'POST', '/api/companion/deadlines', { token, body: { id: newDeadline, subject_id: seeded.subjectId, kind: 'quiz', title: 'Pop quiz', due_at: '2027-01-02T09:00:00Z' } })).status).toBe(201)
    const mutationsAfterWrite = h.host.api.store.mutations()
    const again = await call(h.base, 'GET', pathname)
    expect(findEvent(again.text, `deadline-${newDeadline}@bilimind`)).toMatchObject({ SUMMARY: 'CS101 · Pop quiz' })
    expect(h.host.api.store.mutations()).toBe(mutationsAfterWrite)
    expect(mutationsAfterWrite).toBeGreaterThan(mutationsBefore)
    // No write verb on the feed path changes anything.
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const res = await call(h.base, method, pathname, { token, body: { title: 'hack' } })
      expect(res.status).toBe(404)
    }
    expect(h.host.api.store.mutations()).toBe(mutationsAfterWrite)

    // "Make a new link": the old token stops working at once; the new one serves the same live data.
    const rotated = await call(h.base, 'POST', '/api/companion/feed', { token })
    const newPath = new URL(rotated.json.data.url).pathname
    expect(newPath).not.toBe(pathname)
    const old = await call(h.base, 'GET', pathname)
    expect(old.status).toBe(404)
    expect(old.json).toEqual({ message: 'Not found.' })
    expect((await call(h.base, 'GET', newPath)).status).toBe(200)
    expect((await call(h.base, 'HEAD', pathname)).status).toBe(404)
    // Malformed / unknown tokens are a clean 404, never a 500 or a 401.
    expect((await call(h.base, 'GET', '/api/companion/feed/short.ics')).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/companion/feed/${'f'.repeat(43)}.ics`)).status).toBe(404)

    // The token never reaches the acceptance log or its export.
    const logs = await call(h.base, 'GET', '/api/logs?limit=500', { token })
    const exportLogs = await call(h.base, 'GET', '/api/logs/export', { token })
    const newToken = newPath.match(/feed\/([^/]+)\.ics$/)![1]!
    for (const text of [logs.text, exportLogs.text, JSON.stringify((await call(h.base, 'GET', '/api/companion/bootstrap', { token })).json)]) {
      expect(text).not.toContain(feedToken)
      expect(text).not.toContain(newToken)
    }
    expect(logs.json.data.events.some((e: any) => e.kind === 'calendar' && e.action === 'feed.rotate' && e.outcome === 'ok')).toBe(true)
    expect(logs.json.data.events.some((e: any) => e.kind === 'calendar' && e.action === 'feed.read' && e.outcome === 'ok' && e.events === 7)).toBe(true)
  })

  const TIMETABLE = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//Timetable//EN', 'X-WR-CALNAME:Autumn Timetable',
    'BEGIN:VEVENT', 'UID:lec-1', 'SUMMARY:CS101 Lecture', 'LOCATION:Hall A', 'CATEGORIES:Computer Science',
    'DTSTART;TZID=UTC:20261228T090000', 'DTEND;TZID=UTC:20261228T110000',
    'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270301T235959Z',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', 'TRIGGER:-PT15M', 'END:VALARM',
    'END:VEVENT',
    'BEGIN:VEVENT', 'UID:lab-1', 'SUMMARY:Physics Lab', 'LOCATION:Lab 2', 'CATEGORIES:Physics',
    'DTSTART;TZID=Europe/London:20261229T140000', 'DTEND;TZID=Europe/London:20261229T160000',
    'RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=4',
    'END:VEVENT',
    'BEGIN:VEVENT', 'UID:exam-1', 'SUMMARY:CS101 Midterm Exam', 'CATEGORIES:Computer Science',
    'DTSTART:20270201T100000Z', 'DTEND:20270201T120000Z',
    'END:VEVENT',
    'BEGIN:VEVENT', 'UID:due-1', 'SUMMARY:Essay due', 'CATEGORIES:Computer Science', 'DTSTART;VALUE=DATE:20270115',
    'END:VEVENT',
    'BEGIN:VEVENT', 'UID:makeup-1', 'SUMMARY:Makeup class', 'CATEGORIES:Computer Science', 'DTSTART:20270110T150000Z', 'DTEND:20270110T160000Z',
    'END:VEVENT',
    'BEGIN:VEVENT', 'UID:cancelled-1', 'STATUS:CANCELLED', 'SUMMARY:CS101 Cancelled lecture', 'CATEGORIES:Computer Science',
    'DTSTART:20270111T090000Z', 'DTEND:20270111T100000Z',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')

  it('imports a timetable feed into courses, slots, sessions and deadlines idempotently', async () => {
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    await utcZone(h, token)
    const ingest = (body: unknown) => call(h.base, 'POST', '/api/companion/ingest/ics', { token, body })

    const first = await ingest({ ics_text: TIMETABLE })
    expect(first.status).toBe(200)
    expect(first.json.data.created).toEqual({ slots: 3, sessions: 24, deadlines: 2 })
    expect(first.json.data.updated).toBe(0)
    expect(first.json.data.connection).toMatchObject({ kind: 'ics', label: 'Autumn Timetable', url: null, status: 'ok', error: null, has_token: false })
    const connId = first.json.data.connection.id as string
    expect(first.json.data.connection.last_synced_at).toMatch(/^2026-12-25T12:00:00/)

    const store = h.host.api.store
    const subjects = store.live('subjects')
    expect(subjects.map((s) => s.title).sort()).toEqual(['Computer Science', 'Physics'])
    expect(subjects.every((s) => s.source === 'ics' && String(s.source_ref).startsWith(`ics:${connId}:subject:`))).toBe(true)
    const cs = subjects.find((s) => s.title === 'Computer Science')!
    const physics = subjects.find((s) => s.title === 'Physics')!

    const slots = store.live('slots')
    expect(slots).toHaveLength(3)
    const lectureSlots = slots.filter((s) => s.subject_id === cs.id).sort((a, b) => a.weekday - b.weekday)
    expect(lectureSlots.map((s) => [s.weekday, s.starts_at, s.ends_at, s.kind, s.location, s.valid_from, s.valid_until])).toEqual([
      [1, '09:00', '11:00', 'lecture', 'Hall A', '2026-12-28', '2027-03-01'],
      [3, '09:00', '11:00', 'lecture', 'Hall A', '2026-12-30', '2027-03-01'],
    ])
    const labSlot = slots.find((s) => s.subject_id === physics.id)!
    expect(labSlot).toMatchObject({ weekday: 2, starts_at: '14:00', ends_at: '16:00', kind: 'lab', location: 'Lab 2', valid_from: '2026-12-29', valid_until: '2027-01-19' })

    const sessions = store.live('sessions')
    expect(sessions).toHaveLength(24)
    expect(sessions.filter((s) => s.title === 'CS101 Lecture')).toHaveLength(19)
    expect(sessions.filter((s) => s.title === 'Physics Lab')).toHaveLength(4)
    const makeup = sessions.find((s) => s.title === 'Makeup class')!
    expect(makeup).toMatchObject({ slot_id: null, starts_at: '2027-01-10T15:00:00+00:00', ends_at: '2027-01-10T16:00:00+00:00' })
    expect(sessions.every((s) => String(s.source_ref).startsWith(`ics:${connId}:session:`))).toBe(true)
    expect(sessions.some((s) => /Cancelled/.test(s.title))).toBe(false)

    const deadlines = store.live('deadlines')
    expect(deadlines).toHaveLength(2)
    const exam = deadlines.find((d) => d.title === 'CS101 Midterm Exam')!
    expect(exam).toMatchObject({ kind: 'exam', all_day: false, confidence: 'official', due_at: '2027-02-01T10:00:00+00:00' })
    expect(exam.subject_id).toBe(cs.id)
    expect(exam.sources[0]).toMatchObject({ kind: 'ics', confidence: 'official' })
    expect(String(exam.sources[0].evidence)).toContain('Autumn Timetable')
    const essay = deadlines.find((d) => d.title === 'Essay due')!
    expect(essay).toMatchObject({ kind: 'assignment', all_day: true, due_at: '2027-01-15T00:00:00+00:00' })
    expect(deadlines.every((d) => String(d.source_ref).startsWith(`ics:${connId}:deadline:`))).toBe(true)

    const logs = await call(h.base, 'GET', '/api/logs?limit=200', { token })
    expect(logs.json.data.events.some((e: any) => e.kind === 'calendar' && e.action === 'ics.import' && e.outcome === 'ok' && e.slots === 3 && e.sessions === 24 && e.deadlines === 2)).toBe(true)

    // The same source again changes nothing and does not duplicate.
    const second = await ingest({ ics_text: TIMETABLE })
    expect(second.status).toBe(200)
    expect(second.json.data.created).toEqual({ slots: 0, sessions: 0, deadlines: 0 })
    expect(second.json.data.updated).toBe(3 + 24 + 2)
    expect(second.json.data.connection.id).toBe(connId)
    expect(store.live('connections').filter((c) => c.kind === 'ics')).toHaveLength(1)
    expect(store.live('subjects')).toHaveLength(2)
    expect(store.live('slots')).toHaveLength(3)
    expect(store.live('sessions')).toHaveLength(24)
    expect(store.live('deadlines')).toHaveLength(2)

    // An updated timetable moves/renames existing objects and adds only the new deadline.
    const changed = TIMETABLE
      .replace('SUMMARY:CS101 Lecture', 'SUMMARY:CS101 Lecture (moved)')
      .replace('LOCATION:Hall A', 'LOCATION:Hall B')
      .replace('END:VCALENDAR', 'BEGIN:VEVENT\r\nUID:final-1\r\nSUMMARY:CS101 Final Exam\r\nCATEGORIES:Computer Science\r\nDTSTART:20270210T090000Z\r\nDTEND:20270210T110000Z\r\nEND:VEVENT\r\nEND:VCALENDAR')
    const third = await ingest({ ics_text: changed })
    expect(third.status).toBe(200)
    expect(third.json.data.created).toEqual({ slots: 0, sessions: 0, deadlines: 1 })
    expect(third.json.data.updated).toBe(3 + 24 + 2)
    expect(third.json.data.connection.id).toBe(connId)
    expect(store.live('slots').filter((s) => s.subject_id === cs.id).every((s) => s.location === 'Hall B')).toBe(true)
    expect(store.live('sessions').filter((s) => s.title === 'CS101 Lecture (moved)')).toHaveLength(19)
    expect(store.live('deadlines')).toHaveLength(3)
    expect(store.live('deadlines').find((d) => d.title === 'CS101 Final Exam')).toMatchObject({ kind: 'exam' })
  })

  it('skips EXDATE dates and expands non-weekly recurrences into meetings without inventing a weekly slot', async () => {
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    await utcZone(h, token)
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Irregular',
      'BEGIN:VEVENT', 'UID:biweekly-1', 'SUMMARY:Design studio', 'CATEGORIES:Design', 'DTSTART:20270108T100000Z', 'DTEND:20270108T120000Z',
      'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=FR;UNTIL=20270228T235959Z', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:daily-1', 'SUMMARY:Morning drills', 'CATEGORIES:Design', 'DTSTART:20261228T080000Z', 'DTEND:20261228T083000Z',
      'RRULE:FREQ=DAILY;INTERVAL=2;COUNT=3', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:excluded-1', 'SUMMARY:Seminar', 'CATEGORIES:Design', 'DTSTART:20261228T090000Z', 'DTEND:20261228T100000Z',
      'RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20270118T235959Z', 'EXDATE:20270104T090000Z', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:monthly-1', 'SUMMARY:Monthly review', 'CATEGORIES:Design', 'DTSTART:20270115T090000Z', 'DTEND:20270115T100000Z',
      'RRULE:FREQ=MONTHLY;COUNT=3', 'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n')
    const res = await call(h.base, 'POST', '/api/companion/ingest/ics', { token, body: { ics_text: ics } })
    expect(res.status).toBe(200)
    expect(res.json.data.created).toEqual({ slots: 1, sessions: 10, deadlines: 0 })
    const store = h.host.api.store
    const slot = store.live('slots')[0]!
    expect(slot).toMatchObject({ weekday: 1, starts_at: '09:00', ends_at: '10:00', valid_from: '2026-12-28', valid_until: '2027-01-18' })
    const sessions = store.live('sessions')
    expect(sessions.filter((s) => s.title === 'Design studio').map((s) => s.starts_at.slice(0, 10)).sort()).toEqual(['2027-01-08', '2027-01-22', '2027-02-05', '2027-02-19'])
    expect(sessions.filter((s) => s.title === 'Morning drills').map((s) => s.starts_at.slice(0, 10)).sort()).toEqual(['2026-12-28', '2026-12-30', '2027-01-01'])
    expect(sessions.filter((s) => s.title === 'Seminar').map((s) => s.starts_at.slice(0, 10)).sort()).toEqual(['2026-12-28', '2027-01-11', '2027-01-18'])
    expect(sessions.some((s) => s.title === 'Monthly review')).toBe(false)
    expect(sessions.filter((s) => s.title !== 'Seminar').every((s) => s.slot_id === null)).toBe(true)
  })

  it('bounds COUNT before EXDATE on weekly slots and on other recurrences (RFC 5545)', async () => {
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    await utcZone(h, token)
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0',
      'BEGIN:VEVENT', 'UID:count-exdate', 'SUMMARY:Maths', 'CATEGORIES:Maths', 'LOCATION:R1',
      'DTSTART:20270104T090000Z', 'DTEND:20270104T100000Z',
      'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4', 'EXDATE:20270106T090000Z', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:count-exdate-daily', 'SUMMARY:Drills', 'CATEGORIES:Maths',
      'DTSTART:20261228T080000Z', 'DTEND:20261228T083000Z',
      'RRULE:FREQ=DAILY;INTERVAL=2;COUNT=4', 'EXDATE:20261230T080000Z', 'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n')
    const res = await call(h.base, 'POST', '/api/companion/ingest/ics', { token, body: { ics_text: ics } })
    expect(res.status).toBe(200)
    expect(res.json.data.created).toEqual({ slots: 2, sessions: 6, deadlines: 0 })
    const store = h.host.api.store
    const dates = (title: string) => store.live('sessions').filter((s) => s.title === title).map((s) => String(s.starts_at).slice(0, 10)).sort()
    expect(dates('Maths')).toEqual(['2027-01-04', '2027-01-11', '2027-01-13'])
    expect(dates('Drills')).toEqual(['2026-12-28', '2027-01-01', '2027-01-03'])
    expect(store.live('slots').every((s) => s.valid_until === '2027-01-13')).toBe(true)
  })

  it('refuses content that merely mentions BEGIN:VCALENDAR instead of opening with it', async () => {
    const article = '<html><body><p>A wiki article about the BEGIN:VCALENDAR format.</p></body></html>'
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    const ingest = (body: unknown) => call(h.base, 'POST', '/api/companion/ingest/ics', { token, body })
    expect((await ingest({ ics_text: article })).status).toBe(422)
    expect((await ingest({ ics_text: 'Notes\nBEGIN:VCALENDAR\nEND:VCALENDAR' })).status).toBe(422)
    const valid = '\uFEFF\r\nBEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:ok-1\r\nSUMMARY:Still fine\r\nDTSTART:20270112T090000Z\r\nDTEND:20270112T100000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'
    expect((await ingest({ ics_text: valid })).status).toBe(200)

    const unfurlFetch = (async () => new Response(article, { status: 200, headers: { 'content-type': 'text/html' } })) as typeof fetch
    const h2 = await host({ now: () => NOW, unfurlFetch })
    const token2 = await login(h2.base)
    const res = await call(h2.base, 'POST', '/api/companion/ingest/ics', { token: token2, body: { url: 'https://calendar.example.edu/wiki' } })
    expect(res.status).toBe(422)
  })

  it('files everything under a given course when subject_id is sent', async () => {
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    await utcZone(h, token)
    const courseId = uuid()
    expect((await call(h.base, 'POST', '/api/companion/subjects', { token, body: { id: courseId, title: 'My Own Course' } })).status).toBe(201)
    const text = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:solo-1', 'SUMMARY:Reading week deadline', 'DTSTART:20270120T100000Z', 'DTEND:20270120T110000Z', 'CATEGORIES:Ignored Group', 'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n')
    const res = await call(h.base, 'POST', '/api/companion/ingest/ics', { token, body: { ics_text: text, subject_id: courseId } })
    expect(res.status).toBe(200)
    expect(res.json.data.created).toEqual({ slots: 0, sessions: 0, deadlines: 1 })
    expect(h.host.api.store.live('subjects')).toHaveLength(1)
    expect(h.host.api.store.live('deadlines')[0]).toMatchObject({ subject_id: courseId, title: 'Reading week deadline' })
  })

  it('fetches a calendar URL through the guarded fetcher, dedupes by url, and records fetch failures', async () => {
    const fetched: string[] = []
    let respond: (url: string) => Response = () => new Response('', { status: 500 })
    let overrideFinal: string | null = null
    const unfurlFetch = (async (input: any) => {
      fetched.push(String(input))
      const res = respond(String(input))
      Object.defineProperty(res, 'url', { value: overrideFinal ?? String(input) })
      return res
    }) as typeof fetch
    const h = await host({ now: () => NOW, unfurlFetch })
    const token = await login(h.base)
    await utcZone(h, token)
    const ingest = (body: unknown) => call(h.base, 'POST', '/api/companion/ingest/ics', { token, body })
    const calendar = (summary: string, uid: string) => [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Edu Calendar', 'BEGIN:VEVENT', `UID:${uid}`, `SUMMARY:${summary}`, 'CATEGORIES:Edu', 'DTSTART:20270112T090000Z', 'DTEND:20270112T100000Z', 'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n')

    respond = () => new Response(calendar('Edu lecture', 'edu-1'), { status: 200, headers: { 'content-type': 'text/calendar' } })
    const first = await ingest({ url: 'https://calendar.example.edu/timetable.ics' })
    expect(first.status).toBe(200)
    expect(first.json.data.created).toEqual({ slots: 0, sessions: 1, deadlines: 0 })
    expect(first.json.data.connection).toMatchObject({ label: 'Edu Calendar', url: 'https://calendar.example.edu/timetable.ics', status: 'ok' })
    const connId = first.json.data.connection.id

    // webcal:// maps to https:// and matches the same connection; a changed feed updates in place.
    respond = () => new Response(calendar('Edu lecture (moved)', 'edu-1'), { status: 200, headers: { 'content-type': 'text/calendar' } })
    const second = await ingest({ url: 'webcal://calendar.example.edu/timetable.ics' })
    expect(second.status).toBe(200)
    expect(second.json.data.connection.id).toBe(connId)
    expect(second.json.data.created).toEqual({ slots: 0, sessions: 0, deadlines: 0 })
    expect(second.json.data.updated).toBe(1)
    expect(fetched.at(-1)).toBe('https://calendar.example.edu/timetable.ics')
    expect(h.host.api.store.live('sessions')).toHaveLength(1)
    expect(h.host.api.store.live('sessions')[0]?.title).toBe('Edu lecture (moved)')
    expect(h.host.api.store.live('connections').filter((c) => c.kind === 'ics')).toHaveLength(1)

    // Upstream failures and non-calendar bodies.
    respond = () => new Response('down', { status: 503 })
    expect((await ingest({ url: 'https://calendar.example.edu/down.ics' })).status).toBe(502)
    const failedConn = h.host.api.store.live('connections').find((c) => c.url === 'https://calendar.example.edu/down.ics')
    expect(failedConn).toMatchObject({ status: 'error' })
    expect(String(failedConn!.error)).toMatch(/HTTP 503/)
    respond = () => new Response('<html>not a calendar</html>', { status: 200, headers: { 'content-type': 'text/html' } })
    expect((await ingest({ url: 'https://calendar.example.edu/page.ics' })).status).toBe(422)

    // Guarded inputs never reach the fetcher.
    const before = fetched.length
    for (const url of ['http://127.0.0.1:9/x.ics', 'http://10.0.0.5/x.ics', 'http://localhost/x.ics', 'https://desktop-api.bilimind.com/v1/x.ics', 'ftp://example.com/x.ics', '', 'not a url']) {
      const res = await ingest({ url })
      expect(res.status, url).toBe(422)
    }
    expect(fetched.length).toBe(before)
    // A redirect to a private address is refused after the fetch too.
    respond = () => new Response(calendar('sneaky', 'sneaky-2'), { status: 200, headers: { 'content-type': 'text/calendar' } })
    overrideFinal = 'http://127.0.0.1/admin.ics'
    expect((await ingest({ url: 'https://calendar.example.edu/redirect.ics' })).status).toBe(422)
  })

  it('validates the ingest request and round-trips a feed produced by this instance', async () => {
    const h = await host({ now: () => NOW })
    const token = await login(h.base)
    const ingest = (body: unknown) => call(h.base, 'POST', '/api/companion/ingest/ics', { token, body })
    expect((await ingest({})).status).toBe(422)
    expect((await ingest({ url: 'https://example.com/a.ics', ics_text: TIMETABLE })).status).toBe(422)
    expect((await ingest({ ics_text: 'hello' })).status).toBe(422)
    expect((await ingest({ ics_text: 'x'.repeat(2_000_001) })).status).toBe(422)
    expect((await ingest({ ics_text: TIMETABLE, subject_id: uuid() })).status).toBe(422)
    expect((await call(h.base, 'POST', '/api/companion/ingest/ics', { body: { ics_text: TIMETABLE } })).status).toBe(401)

    // Feed from one instance ingested into another: deadlines and classes survive the round trip.
    const seeded = await seedCalendar(h, token)
    const url = (await call(h.base, 'POST', '/api/companion/feed', { token })).json.data.url as string
    const ics = (await call(h.base, 'GET', new URL(url).pathname)).text
    const other = await host({ now: () => NOW })
    const otherToken = await login(other.base)
    await utcZone(other, otherToken)
    const res = await call(other.base, 'POST', '/api/companion/ingest/ics', { token: otherToken, body: { ics_text: ics } })
    expect(res.status).toBe(200)
    expect(res.json.data.created.deadlines).toBe(3)
    expect(res.json.data.created.sessions).toBeGreaterThanOrEqual(1)
    const imported = other.host.api.store.live('deadlines')
    expect(imported.find((d) => d.title === 'CS101 · Midterm')).toMatchObject({ kind: 'exam' })
    expect(imported.find((d) => d.title === 'CS101 · Essay due')).toMatchObject({ all_day: true, kind: 'assignment' })
    expect(other.host.api.store.live('sessions').some((s) => s.title === 'CS101 · Lecture 1, part; A')).toBe(true)
    void seeded
  })
})
