// M4 acceptance A (DEV-86) on the self-hosted web host — API-level guards for the search, import, integration and
// folder-course slice (AC-SRC-01..13, AC-HOST-02/05, AC-CRT-04, AC-SET-05).
// Every request goes through the real web host (createWebHost -> createApi -> SQLite store): no external calls, no spend.
import { afterEach, describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { call, KEY, login, PNG, startHost, type Running } from './helpers.ts'

const here = dirname(fileURLToPath(import.meta.url))
const requireFromCompanion = createRequire(join(here, '..', '..', 'companion', 'package.json'))
const { strToU8, zipSync } = requireFromCompanion('fflate') as {
  strToU8: (text: string) => Uint8Array
  zipSync: (files: Record<string, Uint8Array>) => Uint8Array
}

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

const uploadForm = (bytes: Uint8Array | Buffer, name: string, type: string, extra: Record<string, string> = {}) => {
  const form = new FormData()
  form.set('file', new File([bytes as unknown as BlobPart], name, { type }))
  for (const [key, value] of Object.entries(extra)) form.set(key, value)
  return form
}

const upload = (h: H, token: string, bytes: Uint8Array | Buffer, name: string, type: string, extra: Record<string, string> = {}) =>
  call(h.base, 'POST', '/api/companion/items/upload', { token, body: uploadForm(bytes, name, type, extra) })

const notionZip = (files: Record<string, string>) => {
  const entries: Record<string, Uint8Array> = {}
  for (const [name, body] of Object.entries(files)) entries[name] = strToU8(body)
  return new Uint8Array(zipSync(entries))
}

async function restart(h: Running): Promise<Running> {
  const i = running.indexOf(h)
  if (i >= 0) running.splice(i, 1)
  await h.close()
  const again = await startHost({ dir: h.dir })
  running.push(again)
  return again
}

/* -------------------------------------------------------------------------- */
/* Search: AC-SRC-01..03, AC-HOST-02                                           */
/* -------------------------------------------------------------------------- */

describe('M4-A global search (AC-SRC-01/02/03, AC-HOST-02)', () => {
  it('AC-SRC-01 + AC-HOST-02: GET /api/search answers the palette contract with grouped hits and their targets', async () => {
    const { h, token } = await start()
    const course = (await api(h, token, 'POST', '/api/companion/subjects', { title: 'Biology', format: 'path' })).json.data
    const pageId = crypto.randomUUID()
    const page = await api(h, token, 'POST', '/api/companion/items', {
      id: pageId, kind: 'page', subject_id: course.id, title: 'Photosynthesis notes',
      preview: 'Chlorophyll absorbs light energy in the thylakoid membrane.',
      meta: { template: 'blank', props: { fresh: true } }, source: 'made',
    })
    expect(page.status).toBe(201)

    const res = await api(h, token, 'GET', '/api/search?q=photosynthesis')
    expect(res.status).toBe(200)
    // The response shape `useSearch.ts` reads: groups -> results -> hit with a locator `hitUrl` navigates to.
    const data = res.json.data
    expect(data.groups.map((g: any) => g.key)).toEqual(['courses', 'lessons', 'content', 'materials'])
    expect(['fts', 'like', 'none']).toContain(data.retrieval)
    const hits = data.groups.flatMap((g: any) => g.results ?? [])
    const note = hits.find((hit: any) => hit.kind === 'material' && hit.material?.id === pageId)
    expect(note).toMatchObject({
      title: 'Photosynthesis notes',
      url: `/app/courses/${course.id}?open=note:${pageId}`,
      material: { id: pageId, item_kind: 'page', course_id: course.id },
    })
    // R7.2: matches arrive as plain text wrapped in private-use marks for `splitHighlights`, never as HTML.
    expect(note.snippet).toContain('\uE000Photosynthesis\uE001')
  })

  it('AC-SRC-03: a course-scoped search narrows to that course and an unmatched query answers empty groups, not groups: []', async () => {
    const { h, token } = await start()
    const first = (await api(h, token, 'POST', '/api/companion/subjects', { title: 'Algorithms', format: 'path' })).json.data
    const second = (await api(h, token, 'POST', '/api/companion/subjects', { title: 'Chemistry', format: 'path' })).json.data
    const firstPage = crypto.randomUUID()
    const secondPage = crypto.randomUUID()
    await api(h, token, 'POST', '/api/companion/items', { id: firstPage, kind: 'page', subject_id: first.id, title: 'Gradient descent', meta: { template: 'blank' }, source: 'made' })
    await api(h, token, 'POST', '/api/companion/items', { id: secondPage, kind: 'page', subject_id: second.id, title: 'Gradient curves', meta: { template: 'blank' }, source: 'made' })

    const scoped = await api(h, token, 'GET', `/api/search?q=gradient&course_id=${second.id}`)
    expect(scoped.status).toBe(200)
    const scopedData = scoped.json.data
    expect(scopedData.scope).toEqual({ course_id: second.id, course_title: 'Chemistry' })
    const scopedIds = scopedData.groups.flatMap((g: any) => g.results ?? []).map((hit: any) => hit.material?.id)
    expect(scopedIds).toEqual([secondPage])

    const wide = await api(h, token, 'GET', '/api/search?q=gradient')
    expect(wide.status).toBe(200)
    const wideIds = wide.json.data.groups.flatMap((g: any) => g.results ?? []).map((hit: any) => hit.material?.id)
    expect(wideIds).toEqual(expect.arrayContaining([firstPage, secondPage]))

    // R7.2: a question with no answer is the four groups with empty result lists — `groups: []` means "no usable token".
    const empty = await api(h, token, 'GET', '/api/search?q=zzzznothingmatches')
    expect(empty.status).toBe(200)
    const emptyGroups = empty.json.data.groups
    expect(emptyGroups.map((g: any) => g.key)).toEqual(['courses', 'lessons', 'content', 'materials'])
    expect(emptyGroups.every((g: any) => Array.isArray(g.results) && g.results.length === 0)).toBe(true)

    const short = await api(h, token, 'GET', '/api/search?q=a')
    expect(short.status).toBe(200)
    expect(short.json.data.groups).toEqual([])
  })
})

/* -------------------------------------------------------------------------- */
/* Materials, links and folder imports: AC-SRC-04/05/06, AC-CRT-04             */
/* -------------------------------------------------------------------------- */

describe('M4-A material uploads and imports (AC-SRC-04/05/06)', () => {
  it('AC-SRC-04: PDF, PowerPoint, Excel, text, image, audio and video upload, download back, and unknown types are refused with a reason', async () => {
    const { h, token } = await start()
    const files: [string, string, Buffer][] = [
      ['notes.pdf', 'application/pdf', Buffer.from('%PDF-1.4\n%fake\n')],
      ['slides.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('slides')])],
      ['sheet.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('sheet')])],
      ['notes.txt', 'text/plain', Buffer.from('plain lecture notes')],
      ['card.png', 'image/png', PNG],
      ['lecture.mp3', 'audio/mpeg', Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00')],
      ['clip.mp4', 'video/mp4', Buffer.from('\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00')],
    ]
    for (const [name, type, bytes] of files) {
      const res = await upload(h, token, bytes, name, type)
      expect(res.status, name).toBe(201)
      const served = await call(h.base, 'GET', `/api/companion-files/${res.json.data.id}`, { token })
      expect(served.status, `${name} download`).toBe(200)
    }

    // Unsupported types are refused with the reason, never silently dropped.
    const exe = await upload(h, token, Buffer.from('MZ\x90\x00\x03'), 'program.exe', 'application/octet-stream')
    expect(exe.status).toBe(422)
    expect(exe.json.errors.file[0]).toMatch(/cannot attach that kind of file/i)
  })

  it('AC-SRC-04: HTML materials upload as extracted plain text, never as stored or served markup; SVG, script-only and empty pages are refused', async () => {
    const { h, token } = await start()
    const page = [
      '<!doctype html><html><head><title>Lecture 1 &mdash; Trees</title>',
      '<style>body { color: red }</style><script>window.secret = "no"</script></head>',
      '<body onload="evil()"><h1>Binary trees</h1>',
      '<p>Each node has <b>at most two</b> children &amp; a parent.</p>',
      '<script>alert(1)</script></body></html>',
    ].join('\n')
    const html = await upload(h, token, Buffer.from(page), 'lecture.html', 'text/html')
    expect(html.status).toBe(201)
    expect(html.json.data).toMatchObject({ kind: 'file', title: 'lecture.html', meta: { mime: 'text/plain', source_mime: 'text/html', extracted: true } })
    expect(html.json.data.meta.path).toMatch(/\.txt$/)

    // R5.4 guards: the stored bytes are the extracted text — no tags, script or style content — and no raw HTML file exists.
    const stored = readFileSync(join(h.dataDir, 'files', html.json.data.meta.path), 'utf8')
    expect(stored.startsWith('Lecture 1 — Trees\n')).toBe(true)
    expect(stored).toContain('Each node has at most two children & a parent.')
    for (const gone of ['<', '>', 'window.secret', 'alert(1)', 'color: red', 'onload']) expect(stored, gone).not.toContain(gone)
    expect(readdirSync(join(h.dataDir, 'files')).filter((name) => /\.html?$/i.test(name))).toEqual([])

    // The download is the extracted text as a text/plain attachment, never the original page.
    const served = await call(h.base, 'GET', `/api/companion-files/${html.json.data.id}`, { token })
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('text/plain')
    expect(served.headers.get('content-disposition')).toMatch(/^attachment;/)
    expect(served.text).toBe(stored)

    // HTML bytes are recognised whatever the extension says; a fragment without <body> is read too.
    const disguised = await upload(h, token, Buffer.from('<!doctype html><html><body><p>Disguised as text</p></body></html>'), 'notes.txt', 'text/plain')
    expect(disguised.status).toBe(201)
    expect(disguised.json.data).toMatchObject({ title: 'notes.txt', meta: { mime: 'text/plain', source_mime: 'text/html', extracted: true } })
    const htm = await upload(h, token, Buffer.from('<h1>Fragment</h1><p>Still readable</p>'), 'notes.htm', 'text/html')
    expect(htm.status).toBe(201)
    expect(readFileSync(join(h.dataDir, 'files', htm.json.data.meta.path), 'utf8')).toBe('Fragment\n\nStill readable')

    // R5.4 refusals: SVG, script-led, script-only, empty and undecodable input give a reason and create no item.
    const before = (await api(h, token, 'GET', '/api/companion/items')).json.data.length
    const broken = Buffer.concat([
      Buffer.from('<!doctype html><html><head><meta charset="utf-8"></head><body>'),
      Buffer.from([0xff, 0xfe, 0xfd]),
      Buffer.from('</body></html>'),
    ])
    const refused: [string, string, Buffer, RegExp][] = [
      ['pic.svg', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), /cannot attach that kind of file/i],
      ['pic.txt', 'text/plain', Buffer.from('<svg onload="x()"/>'), /cannot attach that kind of file/i],
      ['script.html', 'text/html', Buffer.from('<script>alert(1)</script><p>hi</p>'), /cannot attach that kind of file/i],
      ['script-only.html', 'text/html', Buffer.from('<!doctype html><html><body><script>alert(1)</script></body></html>'), /no readable text/i],
      ['empty.html', 'text/html', Buffer.from('<html><body> </body></html>'), /no readable text/i],
      ['broken.html', 'text/html', broken, /could not be decoded/i],
    ]
    for (const [name, type, bytes, reason] of refused) {
      const res = await upload(h, token, bytes, name, type)
      expect(res.status, name).toBe(422)
      expect(res.json.errors.file[0], name).toMatch(reason)
    }
    expect((await api(h, token, 'GET', '/api/companion/items')).json.data).toHaveLength(before)

    // R5.5 round trip: the item and its plain-text file survive a restart and still download as text/plain.
    const again = await restart(h)
    const tok = await login(again.base)
    const row = await api(again, tok, 'GET', `/api/companion/items/${html.json.data.id}`)
    expect(row.status).toBe(200)
    expect(row.json.data).toMatchObject({ title: 'lecture.html', meta: { mime: 'text/plain', extracted: true } })
    const after = await call(again.base, 'GET', `/api/companion-files/${html.json.data.id}`, { token: tok })
    expect(after.status).toBe(200)
    expect(after.headers.get('content-type')).toBe('text/plain')
    expect(after.text).toBe(stored)
  })

  it('AC-SRC-05: POST /companion/links/unfurl exists and refuses private/local addresses per the SSRF rule', async () => {
    const { h, token } = await start()
    for (const url of ['http://127.0.0.1:9/secret', 'http://169.254.169.254/latest/meta-data', 'file:///etc/passwd']) {
      const res = await api(h, token, 'POST', '/api/companion/links/unfurl', { url })
      expect([400, 422], url).toContain(res.status)
      expect(typeof res.json.message, url).toBe('string')
    }
    const pub = await api(h, token, 'POST', '/api/companion/links/unfurl', { url: 'https://example.com/article' })
    expect(pub.status).not.toBe(404)
  })

  it('AC-SRC-05 partial: a link saved as an item keeps its URL and title across a restart', async () => {
    const { h, token } = await start()
    const saved = await api(h, token, 'POST', '/api/companion/items', {
      id: crypto.randomUUID(), kind: 'link', title: 'Example', preview: 'https://example.com/article',
      meta: { url: 'https://example.com/article' }, source: 'made',
    })
    expect(saved.status).toBe(201)
    const again = await restart(h)
    const tok = await login(again.base)
    const row = await api(again, tok, 'GET', `/api/companion/items/${saved.json.data.id}`)
    expect(row.status).toBe(200)
    expect(row.json.data).toMatchObject({ kind: 'link', title: 'Example', meta: { url: 'https://example.com/article' } })
  })

  it('AC-SRC-06: several materials uploaded together all file under the chosen course, traced by title and stored path', async () => {
    const { h, token } = await start()
    const course = (await api(h, token, 'POST', '/api/companion/subjects', { title: 'Organic Chemistry', format: 'path' })).json.data
    const names = ['week1.md', 'week2.txt', 'diagram.png']
    const created = []
    for (const name of names) {
      const bytes = name.endsWith('.png') ? PNG : Buffer.from(`# ${name}\n\ncontent`)
      const res = await upload(h, token, bytes, name, name.endsWith('.png') ? 'image/png' : name.endsWith('.md') ? 'text/markdown' : 'text/plain', { subject_id: course.id })
      expect(res.status, name).toBe(201)
      expect(res.json.data.subject_id, name).toBe(course.id)
      expect(res.json.data.title, name).toBe(name)
      expect(res.json.data.meta.path, name).toBeTruthy()
      created.push(res.json.data)
    }
    const listed = await api(h, token, 'GET', `/api/companion/items?subject_id=${course.id}`)
    expect(listed.status).toBe(200)
    expect(listed.json.data.map((i: any) => i.title).sort()).toEqual([...names].sort())
  })

  it('AC-CRT-04: the folder pick route offers a configured server-side folder (BILIMIND_IMPORT_ROOT)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-m4a-import-root-'))
    writeFileSync(join(root, 'lecture.md'), '# Lecture\n\nChlorophyll absorbs light.\n')
    const previous = process.env.BILIMIND_IMPORT_ROOT
    process.env.BILIMIND_IMPORT_ROOT = root
    try {
      const { h, token } = await start()
      const picked = await api(h, token, 'POST', '/api/companion/folders/pick', {})
      expect(picked.status).toBe(200)
      expect(picked.json.data).toMatchObject({ id: expect.any(String), title: expect.any(String) })
    } finally {
      if (previous === undefined) delete process.env.BILIMIND_IMPORT_ROOT
      else process.env.BILIMIND_IMPORT_ROOT = previous
      rmSync(root, { recursive: true, force: true })
    }
  })
})

/* -------------------------------------------------------------------------- */
/* Integrations: AC-SRC-07..13, AC-SET-05                                     */
/* -------------------------------------------------------------------------- */

describe('M4-A integrations and settings (AC-SRC-07/09/10/11/12, AC-SET-05)', () => {
  it('AC-SRC-09 partial: an integration with no server credentials says so with 503 and keeps the working import door', async () => {
    const { h, token } = await start()
    const status = await api(h, token, 'GET', '/api/companion/imports/notion')
    expect(status.status).toBe(200)
    expect(status.json.data).toEqual({ available: false, connected: false, workspace: null })
    const connect = await api(h, token, 'POST', '/api/companion/imports/notion/connect', {})
    expect(connect.status).toBe(503)
    expect(connect.json.message).toMatch(/export \.zip/i)
    // The export-zip door the message points at still works.
    const zip = await call(h.base, 'POST', '/api/companion/imports/notion', {
      token, body: (() => { const f = new FormData(); f.set('file', new File([notionZip({ 'Page 11111111111111111111111111111111.md': 'Note.\n' }) as BlobPart], 'export.zip')); return f })(),
    })
    expect(zip.status).toBe(200)
    expect(zip.json.data.pages).toBe(1)
  })

  it('AC-SRC-11 partial: a repeated Notion export import keeps its source marker and adds nothing the second time', async () => {
    const { h, token } = await start()
    const bytes = notionZip({
      'Lecture 12345678901234567890123456789012.md': '# Lecture\n\nPhotosynthesis happens in the chloroplast.\n',
      'Assignments 22222222222222222222222222222222.csv': 'Name,Due date,Type\nEssay,2026-11-20,assignment\n',
    })
    const post = () => {
      const form = new FormData()
      form.set('file', new File([bytes as BlobPart], 'export.zip'))
      return call(h.base, 'POST', '/api/companion/imports/notion', { token, body: form })
    }
    const first = await post()
    expect(first.status).toBe(200)
    expect(first.json.data).toMatchObject({ pages: 1, unchanged: 0, deadlines: 1 })
    expect(first.json.data.items[0]).toMatchObject({ source: 'import', source_ref: 'notion:12345678901234567890123456789012' })
    expect(first.json.data.signals[0]).toMatchObject({ channel: 'import', status: 'pending' })

    const second = await post()
    expect(second.status).toBe(200)
    expect(second.json.data).toMatchObject({ pages: 0, unchanged: 1, deadlines: 0, items: [], signals: [] })
    const imported = await api(h, token, 'GET', '/api/companion/items?source=import')
    expect(imported.json.data).toHaveLength(1)
  })

  it('AC-SRC-10/12 partial: a connection keeps its status and can be removed while imported data stays', async () => {
    const { h, token } = await start()
    const created = await api(h, token, 'POST', '/api/companion/connections', {
      kind: 'moodle', label: 'University Moodle', url: 'https://moodle.example.edu', site_url: 'https://moodle.example.edu',
    })
    expect(created.status).toBe(201)
    expect(created.json.data).toMatchObject({ kind: 'moodle', label: 'University Moodle', status: 'pending' })
    const patched = await api(h, token, 'PATCH', `/api/companion/connections/${created.json.data.id}`, { status: 'ok', last_synced_at: new Date().toISOString() })
    expect(patched.status).toBe(200)
    expect(patched.json.data.status).toBe('ok')

    const note = await api(h, token, 'POST', '/api/companion/items', { id: crypto.randomUUID(), kind: 'page', title: 'Imported lecture', meta: { template: 'blank' }, source: 'import' })
    expect(note.status).toBe(201)
    const del = await api(h, token, 'DELETE', `/api/companion/connections/${created.json.data.id}`)
    expect(del.status).toBe(204)
    expect((await api(h, token, 'GET', '/api/companion/connections')).json.data).toHaveLength(0)
    expect((await api(h, token, 'GET', `/api/companion/items/${note.json.data.id}`)).status).toBe(200)
  })

  it('AC-SRC-07 + AC-SET-05: the integration routes the exported UI calls are served (Classroom status, MCP connections)', async () => {
    const { h, token } = await start()
    const classroom = await api(h, token, 'GET', '/api/companion/imports/classroom')
    expect(classroom.status).toBe(200)
    expect(typeof classroom.json.data.available).toBe('boolean')
    const mcp = await api(h, token, 'GET', '/api/companion/mcp/connections')
    expect(mcp.status).toBe(200)
    expect(Array.isArray(mcp.json.data)).toBe(true)
  })

  it('AC-SRC-09: a failed Classroom connect answers a clear, retryable error instead of 404 Not found', async () => {
    const { h, token } = await start()
    const res = await api(h, token, 'POST', '/api/companion/imports/classroom/connect', {})
    expect(res.status).not.toBe(404)
    expect(typeof res.json.message).toBe('string')
    expect(res.json.message.length).toBeGreaterThan(10)
  })
})
