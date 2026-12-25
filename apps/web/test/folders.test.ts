// Folder import on the web host (DEV-95 / AC-CRT-04): zip upload validation and unpacking, BILIMIND_IMPORT_ROOT
// browse/pick, build-to-course source mapping, and the forked folder worker. Real host, real SQLite, no external calls.
import { afterEach, describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { call, KEY, login, parseEvents, startHost, type Running } from './helpers.ts'
import { BilimindError } from '@bilimind/engine/contracts'
import { webFolderDeps } from '../src/folders.ts'

const here = dirname(fileURLToPath(import.meta.url))
const requireFromCompanion = createRequire(join(here, '..', '..', 'companion', 'package.json'))
const { strToU8, zipSync } = requireFromCompanion('fflate') as {
  strToU8: (text: string) => Uint8Array
  zipSync: (files: Record<string, Uint8Array | [Uint8Array, Record<string, unknown>]>) => Uint8Array
}
const showcase = join(here, '..', '..', '..', 'showcase', 'courses', 'ds-final')
const INGEST = JSON.parse(readFileSync(join(showcase, 'crew', 'ingest.json'), 'utf8')) as { files: { material_id: number; name: string }[] }
const COURSE = JSON.parse(readFileSync(join(showcase, 'course.json'), 'utf8')) as { lessons: { id: string; blocks: { cites?: { file?: string }[] }[] }[] }

const running: Running[] = []
const temp: string[] = []
afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
  for (const dir of temp.splice(0)) {
    for (let attempt = 0; attempt < 5; attempt++) {
      try { rmSync(dir, { recursive: true, force: true }); break } catch { await new Promise((resolve) => setTimeout(resolve, 200)) }
    }
  }
})

const mk = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  temp.push(dir)
  return dir
}

async function start(overrides: Parameters<typeof startHost>[0] = {}) {
  const h = await startHost(overrides)
  running.push(h)
  const token = await login(h.base)
  return { h, token }
}

const api = (h: Running, token: string, method: string, path: string, body?: unknown) => call(h.base, method, path, { token, body })

const zipOf = (files: Record<string, Uint8Array | [Uint8Array, Record<string, unknown>]>) => new Uint8Array(zipSync(files))

function formOf(bytes: Uint8Array, name: string, extra: Record<string, string> = {}): FormData {
  const form = new FormData()
  form.set('file', new File([bytes as unknown as BlobPart], name, { type: 'application/zip' }))
  for (const [key, value] of Object.entries(extra)) form.set(key, value)
  return form
}

const uploadZip = (h: Running, token: string, files: Record<string, Uint8Array | [Uint8Array, Record<string, unknown>]>, name = 'week-1.zip', extra: Record<string, string> = {}) =>
  api(h, token, 'POST', '/api/companion/folders/upload', formOf(zipOf(files), name, extra))

/** Patch the central directory of a zip (flags, declared sizes) for security fixtures. */
function patchCentral(bytes: Uint8Array, edit: (view: DataView, entries: number[]) => void): Uint8Array {
  const copy = new Uint8Array(bytes)
  const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength)
  const entries: number[] = []
  for (let at = 0; at <= copy.byteLength - 4; at++) if (view.getUint32(at, true) === 0x02014b50) entries.push(at)
  edit(view, entries)
  return copy
}

async function uploadPatched(h: Running, token: string, bytes: Uint8Array, name = 'patched.zip') {
  return api(h, token, 'POST', '/api/companion/folders/upload', formOf(bytes, name))
}

const asUser = async (h: Running, token: string, path: string): Promise<Buffer> => {
  const res = await fetch(`${h.base}${path}`, { headers: { authorization: `Bearer ${token}` } })
  expect(res.status, path).toBe(200)
  return Buffer.from(await res.arrayBuffer())
}

const showcaseZip = (prefix: string) => {
  const entries: Record<string, Uint8Array> = {}
  for (const file of INGEST.files) entries[`${prefix}${file.name}`] = new Uint8Array(readFileSync(join(showcase, 'sources', file.name)))
  return entries
}

/* -------------------------------------------------------------------------- */
/* Zip upload: accept + unpack                                                 */
/* -------------------------------------------------------------------------- */

describe('POST /api/companion/folders/upload', () => {
  it('unpacks readable files with their original paths, ignores junk and reports counts', async () => {
    const { h, token } = await start()
    const res = await uploadZip(h, token, {
      'notes/lecture-1.md': strToU8('# Lecture 1\n\nChlorophyll absorbs light.\n'),
      'week1/lecture-2.txt': strToU8('Second lecture notes.\n'),
      '.hidden.md': strToU8('hidden'),
      '__MACOSX/._lecture-1.md': strToU8('resource fork'),
      'LICENSE.md': strToU8('licence'),
      'image.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
      'node_modules/pkg/readme.md': strToU8('dependency docs'),
    }, 'week-1.zip')
    expect(res.status).toBe(201)
    expect(res.json.data).toMatchObject({ files: 2, ignored: 5, source: 'upload', title: 'week-1' })
    expect(res.json.data.id).toMatch(/^folder:[0-9a-f-]{36}$/)
    expect(res.json.data.bytes).toBeGreaterThan(0)
    expect(JSON.stringify(res.json.data)).not.toContain(h.dataDir)

    const dir = join(h.dataDir, 'imports', String(res.json.data.id).slice('folder:'.length))
    expect(readFileSync(join(dir, 'notes', 'lecture-1.md'), 'utf8')).toContain('Chlorophyll')
    expect(readFileSync(join(dir, 'week1', 'lecture-2.txt'), 'utf8')).toBe('Second lecture notes.\n')
    expect(existsSync(join(dir, '.hidden.md'))).toBe(false)
    expect(existsSync(join(dir, 'LICENSE.md'))).toBe(false)
    expect(existsSync(join(dir, 'image.png'))).toBe(false)
    expect(existsSync(join(dir, 'node_modules'))).toBe(false)

    const status = await api(h, token, 'GET', '/api/companion/folders/status')
    expect(status.status).toBe(200)
    expect(status.json).toEqual({ data: { running: false, building: null } })
    expect((await api(h, token, 'DELETE', '/api/companion/folders/build')).status).toBe(404)

    const events = h.host.log.query({ kind: 'folder' }).events
    expect(events.some((e) => e.action === 'upload' && e.outcome === 'ok' && e.files === 2 && e.ignored === 5)).toBe(true)
  })

  it('accepts a file exactly at depth 4 and uses an explicit title', async () => {
    const { h, token } = await start()
    const ok = await uploadZip(h, token, { 'a/b/c/d/file.md': strToU8('deep ok') }, 'deep.zip', { title: 'Week 1 — slides' })
    expect(ok.status).toBe(201)
    expect(ok.json.data).toMatchObject({ files: 1, title: 'Week 1 — slides', source: 'upload' })
  })
})

/* -------------------------------------------------------------------------- */
/* Zip upload: security rejections                                             */
/* -------------------------------------------------------------------------- */

describe('folder zip safety', () => {
  const reject = async (files: Record<string, Uint8Array | [Uint8Array, Record<string, unknown>]>, code: string) => {
    const { h, token } = await start()
    const res = await uploadZip(h, token, files, 'bad.zip')
    expect(res.status, JSON.stringify(res.json)).toBe(422)
    expect(res.json.code).toBe(code)
    expect(typeof res.json.message).toBe('string')
    expect(Array.isArray(res.json.errors.file)).toBe(true)
    const imports = join(h.dataDir, 'imports')
    if (existsSync(imports)) expect(readdirSync(imports)).toEqual([])
    return res
  }

  it.each([
    ['../evil.md', 'path_traversal'],
    ['a/../../evil.md', 'path_traversal'],
    ['/etc/evil.md', 'path_traversal'],
    ['C:/evil.md', 'path_traversal'],
    ['..\\evil.md', 'path_traversal'],
    ['a/b/c/d/e/file.md', 'too_deep'],
    ['CON.md', 'path_traversal'],
    ['a:b.md', 'path_traversal'],
  ])('rejects unsafe entry %s with %s', async (name, code) => {
    await reject({ [name]: strToU8('evil') }, code)
  })

  it('rejects symlinks, encrypted entries, duplicate paths and zip bombs', async () => {
    await reject({ 'link.md': [strToU8('target'), { os: 3, attrs: 0o120777 << 16 }] }, 'symlink')
    await reject({ 'a.md': strToU8('one'), 'A.md': strToU8('two') }, 'duplicate_path')

    const { h, token } = await start()
    const plain = zipOf({ 'lecture.md': strToU8('content') })
    const encrypted = patchCentral(plain, (view, entries) => {
      for (const at of entries) view.setUint16(at + 8, view.getUint16(at + 8, true) | 0x1, true)
    })
    const enc = await uploadPatched(h, token, encrypted)
    expect(enc.status).toBe(422)
    expect(enc.json.code).toBe('encrypted')

    const zeros = new Uint8Array(2 * 1024 * 1024)
    const bomb = await uploadZip(h, token, { 'bomb.md': zeros }, 'bomb.zip')
    expect(bomb.status).toBe(422)
    expect(bomb.json.code).toBe('zip_bomb')

    const twoFiles = zipOf({ 'one.md': strToU8('one'), 'two.md': strToU8('two') })
    const hugeDeclared = patchCentral(twoFiles, (view, entries) => {
      for (const at of entries) view.setUint32(at + 24, 120 * 1024 * 1024, true)
    })
    const huge = await uploadPatched(h, token, hugeDeclared)
    expect(huge.status).toBe(422)
    expect(huge.json.code).toBe('too_large')
  })

  it('rejects archives over 500 files, over 2,000 entries, unreadable, empty and corrupt zips', async () => {
    const many: Record<string, Uint8Array> = {}
    for (let i = 0; i <= 500; i++) many[`f${i}.md`] = strToU8(`file ${i}`)
    await reject(many, 'too_many_files')

    const entries: Record<string, Uint8Array> = {}
    for (let i = 0; i < 2001; i++) entries[`d${i}/`] = new Uint8Array(0)
    await reject(entries, 'too_many_entries')

    await reject({ 'image.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 'LICENSE.md': strToU8('licence') }, 'empty')

    const { h, token } = await start()
    const notZip = await uploadPatched(h, token, strToU8('not a zip at all'))
    expect(notZip.status).toBe(422)
    expect(notZip.json.code).toBe('not_zip')

    const good = zipOf({ 'lecture.md': strToU8('content') })
    const truncated = good.subarray(0, good.byteLength - 10)
    const cut = await uploadPatched(h, token, truncated)
    expect(cut.status).toBe(422)
    expect(['not_zip', 'corrupt']).toContain(cut.json.code)
  })

  it('rejects an upload over 50 MB', async () => {
    const { h, token } = await start()
    const big = new Uint8Array(50 * 1024 * 1024 + 1)
    const res = await api(h, token, 'POST', '/api/companion/folders/upload', formOf(big, 'big.zip'))
    expect(res.status).toBe(422)
    expect(res.json.code).toBe('too_large')
  })

  it('requires the file field', async () => {
    const { h, token } = await start()
    const form = new FormData()
    form.set('title', 'nothing')
    const res = await api(h, token, 'POST', '/api/companion/folders/upload', form)
    expect(res.status).toBe(422)
    expect(res.json.code).toBe('file_required')
  })
})

/* -------------------------------------------------------------------------- */
/* Read-only server import root                                                */
/* -------------------------------------------------------------------------- */

describe('BILIMIND_IMPORT_ROOT (server folders)', () => {
  const makeRoot = async () => {
    const root = mk('bm-import-root-')
    mkdirSync(join(root, 'course-a', 'week1'), { recursive: true })
    writeFileSync(join(root, 'course-a', 'week1', 'lecture.md'), '# Lecture\n\nChlorophyll.\n')
    writeFileSync(join(root, 'course-a', 'notes.txt'), 'notes\n')
    mkdirSync(join(root, 'other'), { recursive: true })
    writeFileSync(join(root, 'other', 'secret.md'), 'other\n')
    return root
  }

  it('is unavailable when not configured: browse says so and pick is null', async () => {
    const { h, token } = await start()
    const listed = await api(h, token, 'GET', '/api/companion/folders/server')
    expect(listed.status).toBe(200)
    expect(listed.json.data).toMatchObject({ available: false, path: null, files: 0, dirs: [], parent: null })
    expect(listed.json.data.reason).toMatch(/BILIMIND_IMPORT_ROOT is not set/)
    const picked = await api(h, token, 'POST', '/api/companion/folders/pick', {})
    expect(picked.status).toBe(200)
    expect(picked.json).toEqual({ data: null })
    expect((await api(h, token, 'POST', '/api/companion/folders/pick', { path: '' })).json).toEqual({ data: null })
  })

  it('browses directories under the root and never exposes absolute paths', async () => {
    const root = await makeRoot()
    const { h, token } = await start({ importRoot: root })
    const top = await api(h, token, 'GET', '/api/companion/folders/server')
    expect(top.status).toBe(200)
    expect(top.json.data).toMatchObject({ available: true, reason: null, path: '', files: 3, parent: null })
    expect(top.json.data.title).toMatch(/^bm-import-root-/)
    expect(top.json.data.dirs.map((d: any) => d.name).sort()).toEqual(['course-a', 'other'])
    expect(top.json.data.dirs.find((d: any) => d.name === 'course-a')).toMatchObject({ path: 'course-a', files: 2 })
    expect(JSON.stringify(top.json)).not.toContain(root)

    const sub = await api(h, token, 'GET', '/api/companion/folders/server?path=course-a')
    expect(sub.json.data).toMatchObject({ available: true, path: 'course-a', title: 'course-a', files: 2, parent: '' })
    expect(sub.json.data.dirs).toEqual([{ name: 'week1', path: 'course-a/week1', files: 1 }])

    const nested = await api(h, token, 'GET', '/api/companion/folders/server?path=course-a/week1')
    expect(nested.json.data).toMatchObject({ path: 'course-a/week1', title: 'week1', files: 1, parent: 'course-a', dirs: [] })
  })

  it('picks the root or a subdirectory and keeps the root untouched', async () => {
    const root = await makeRoot()
    const before = readdirSync(root).sort()
    const { h, token } = await start({ importRoot: root })

    const rootPick = await api(h, token, 'POST', '/api/companion/folders/pick', {})
    expect(rootPick.status).toBe(200)
    expect(rootPick.json.data).toMatchObject({ files: 3, source: 'server', path: '' })
    expect(rootPick.json.data.id).toMatch(/^folder:/)
    expect(JSON.stringify(rootPick.json)).not.toContain(root)

    const subPick = await api(h, token, 'POST', '/api/companion/folders/pick', { path: 'course-a' })
    expect(subPick.status).toBe(200)
    expect(subPick.json.data).toMatchObject({ title: 'course-a', files: 2, source: 'server', path: 'course-a' })
    expect(readdirSync(root).sort()).toEqual(before)
  })

  it('honours BILIMIND_IMPORT_ROOT from the environment when no option is passed (QA guard)', async () => {
    const root = await makeRoot()
    const previous = process.env.BILIMIND_IMPORT_ROOT
    process.env.BILIMIND_IMPORT_ROOT = root
    try {
      const { h, token } = await start()
      const picked = await api(h, token, 'POST', '/api/companion/folders/pick', {})
      expect(picked.status).toBe(200)
      expect(picked.json.data).toMatchObject({ id: expect.any(String), title: root.split(/[\\/]/).pop() })
    } finally {
      if (previous === undefined) delete process.env.BILIMIND_IMPORT_ROOT
      else process.env.BILIMIND_IMPORT_ROOT = previous
    }
  })

  it('reports an unusable root as unavailable and picks nothing', async () => {
    const missing = join(tmpdir(), `bm-missing-root-${Date.now()}`)
    const { h, token } = await start({ importRoot: missing })
    const listed = await api(h, token, 'GET', '/api/companion/folders/server')
    expect(listed.json.data.available).toBe(false)
    expect(listed.json.data.reason).toMatch(/not a readable directory/)
    expect((await api(h, token, 'POST', '/api/companion/folders/pick', {})).json).toEqual({ data: null })
  })

  it('rejects traversal, absolute paths, missing folders and symlinks', async () => {
    const root = await makeRoot()
    const outside = mk('bm-outside-')
    writeFileSync(join(outside, 'secret.md'), 'secret')
    let hasLinks = true
    try {
      symlinkSync(outside, join(root, 'escape'), process.platform === 'win32' ? 'junction' : 'dir')
    } catch {
      hasLinks = false
    }
    const { h, token } = await start({ importRoot: root })

    for (const path of ['../outside', '/etc', 'course-a/../../outside', 'course-a/..', 'C:/Windows']) {
      const res = await api(h, token, 'POST', '/api/companion/folders/pick', { path })
      expect(res.status, path).toBe(422)
      expect(res.json.code, path).toBe('path_invalid')
      const browse = await api(h, token, 'GET', `/api/companion/folders/server?path=${encodeURIComponent(path)}`)
      expect(browse.status, path).toBe(422)
    }
    const missing = await api(h, token, 'POST', '/api/companion/folders/pick', { path: 'no-such-folder' })
    expect(missing.status).toBe(422)
    expect(missing.json.code).toBe('not_found')

    if (hasLinks) {
      const listed = await api(h, token, 'GET', '/api/companion/folders/server')
      expect(listed.json.data.dirs.map((d: any) => d.name)).not.toContain('escape')
      const pickLink = await api(h, token, 'POST', '/api/companion/folders/pick', { path: 'escape' })
      expect(pickLink.status).toBe(422)
      expect(pickLink.json.code).toBe('symlink')
      const browseLink = await api(h, token, 'GET', '/api/companion/folders/server?path=escape')
      expect(browseLink.status).toBe(422)
      expect(browseLink.json.code).toBe('symlink')

      // A symlink inside a picked folder would let the engine read outside the root.
      symlinkSync(outside, join(root, 'course-a', 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
      const insideLink = await api(h, token, 'POST', '/api/companion/folders/pick', { path: 'course-a' })
      expect(insideLink.status).toBe(422)
      expect(insideLink.json.code).toBe('symlink')
    }
  })
})

/* -------------------------------------------------------------------------- */
/* Build: course created, sources traceable                                    */
/* -------------------------------------------------------------------------- */

describe('building a course from an uploaded zip', () => {
  const askFolder = (h: Running, token: string, id: string, label: string) => call(h.base, 'POST', '/api/companion/ask', {
    token,
    headers: { accept: 'text/event-stream' },
    body: { message: 'Get me ready for the final', scope: 'everything', context: { kind: 'everything' }, attachments: [{ kind: 'moodle', label, subject_id: id }] },
  })

  it('creates the course and links every material back to its file inside the zip', async () => {
    const { h, token } = await start({ folders: { build: async ({ progress }) => { progress('Reading your files…'); return { course: showcase } } } })
    expect((await api(h, token, 'POST', '/api/credentials', { provider: 'deepseek', key: KEY })).status).toBe(201)

    const uploaded = await uploadZip(h, token, showcaseZip('week1/'), 'ds-final.zip', { title: 'Data Structures' })
    expect(uploaded.status).toBe(201)
    expect(uploaded.json.data).toMatchObject({ files: 5, source: 'upload', title: 'Data Structures' })

    const reply = await askFolder(h, token, uploaded.json.data.id, uploaded.json.data.title)
    expect(reply.status).toBe(200)
    const events = parseEvents(reply.text)
    expect(events.filter((e) => e.event === 'status').map((e) => e.data.text)).toContain('Reading your files…')
    const done = events.find((e) => e.event === 'done')
    expect(done).toBeTruthy()
    expect(done!.data.message.text).toContain('lessons from 5 files')
    expect(done!.data.message.actions.map((a: any) => a.label)).toEqual(['Open the course', 'See what was checked'])

    const subjects = (await api(h, token, 'GET', '/api/companion/subjects')).json.data
    const subject = subjects.find((s: any) => s.title === 'CSC2103 Data Structures final')
    expect(subject).toBeTruthy()
    const course = (await api(h, token, 'GET', `/api/courses/${subject.generated_course_id}`)).json.data
    expect(course.source_origin).toBe('upload')
    expect(course.nodes.filter((n: any) => n.status === 'ready').length).toBe(3)

    const items = (await api(h, token, 'GET', '/api/companion/items')).json.data
      .filter((i: any) => i.subject_id === subject.id && i.kind === 'file' && i.source === 'import')
    expect(items).toHaveLength(5)
    for (const file of INGEST.files) {
      const item = items.find((i: any) => i.meta.material_id === file.material_id)
      expect(item, file.name).toBeTruthy()
      expect(item.title).toBe(file.name)
      expect(item.source_ref).toBe(`upload:week1/${file.name}`)
      expect(item.meta).toMatchObject({
        material_id: file.material_id,
        original_path: `week1/${file.name}`,
        origin: 'upload',
        source_name: file.name,
        mime: 'application/pdf',
      })
      const original = readFileSync(join(showcase, 'sources', file.name))
      expect(item.meta.size).toBe(original.byteLength)
      expect(item.meta.sha256).toBe(createHash('sha256').update(original).digest('hex'))
      expect(item.file_url).toContain(`/api/companion-files/${item.id}`)
      expect(await asUser(h, token, `/api/companion-files/${item.id}`)).toEqual(original)
    }

    // Block citations resolve to the ingest material ids.
    const ready = course.nodes.filter((n: any) => n.status === 'ready')
    const cited: number[] = []
    for (const node of ready) {
      const detail = (await api(h, token, 'GET', `/api/nodes/${node.id}`)).json.data
      for (const block of detail.blocks) {
        expect(Array.isArray(block.source_material_ids)).toBe(true)
        for (const id of block.source_material_ids) {
          expect(id).toBeGreaterThanOrEqual(1)
          expect(id).toBeLessThanOrEqual(5)
          cited.push(id)
        }
      }
    }
    expect(cited).toContain(2)
    expect(cited.length).toBeGreaterThan(0)
    // The fixture's first citing block points at sources/CSC2103-L02-hash-tables.pdf (material 2).
    const firstCite = COURSE.lessons.flatMap((l) => l.blocks).flatMap((b) => b.cites ?? []).find((c) => c.file)?.file
    expect(firstCite).toBe('sources/CSC2103-L02-hash-tables.pdf')

    const eventsLog = h.host.log.query({ kind: 'folder' }).events
    expect(eventsLog.some((e) => e.action === 'build' && e.outcome === 'ok' && e.source === 'upload' && typeof e.course_id === 'number')).toBe(true)

    // The build is a persisted job with the course it made (DEV-127).
    const buildJob = (await api(h, token, 'GET', '/api/jobs?kind=folder.build')).json.data[0]
    expect(buildJob).toMatchObject({ state: 'done', phase: 'done', detail: { title: 'Data Structures', origin: 'upload' } })
    expect(buildJob.result).toMatchObject({ course_id: course.id, subject_id: subject.id })
  })

  it('keeps the chat-level errors for an unknown token and for a failed build', async () => {
    const { h, token } = await start({ folders: { build: async () => { throw new BilimindError('The build was stopped before it finished.') } } })
    expect((await api(h, token, 'POST', '/api/credentials', { provider: 'deepseek', key: KEY })).status).toBe(201)
    const unknown = parseEvents((await askFolder(h, token, 'folder:not-one-i-gave-out', 'x')).text).find((e) => e.event === 'done')!
    expect(unknown.data.message.text).toContain('needs picking again')

    const uploaded = await uploadZip(h, token, { 'lecture.md': strToU8('# Lecture\n\nContent.') }, 'fail.zip')
    expect(uploaded.status).toBe(201)
    const failed = parseEvents((await askFolder(h, token, uploaded.json.data.id, uploaded.json.data.title)).text).find((e) => e.event === 'done')!
    expect(failed.data.message.text).toContain("couldn't finish building")
    // A failed build is a failed job with its reason (DEV-127).
    const failedJob = (await api(h, token, 'GET', '/api/jobs?kind=folder.build')).json.data[0]
    expect(failedJob).toMatchObject({ state: 'failed', detail: { origin: 'upload' } })
    expect(failedJob.error).toMatchObject({ code: 'build_failed', retryable: true })
    expect(failedJob.error.message).toContain('stopped before it finished')
  })
})

describe('building a course from a server folder', () => {
  it('picks a directory under BILIMIND_IMPORT_ROOT and traces materials to the import root path', async () => {
    const root = mk('bm-import-build-')
    mkdirSync(join(root, 'ds-final'), { recursive: true })
    for (const file of INGEST.files) writeFileSync(join(root, 'ds-final', file.name), readFileSync(join(showcase, 'sources', file.name)))
    const before = readdirSync(root, { recursive: true }).map(String).sort()

    const { h, token } = await start({
      importRoot: root,
      folders: { build: async ({ progress }) => { progress('Reading your files…'); return { course: showcase } } },
    })
    expect((await api(h, token, 'POST', '/api/credentials', { provider: 'deepseek', key: KEY })).status).toBe(201)
    const picked = await api(h, token, 'POST', '/api/companion/folders/pick', { path: 'ds-final' })
    expect(picked.status).toBe(200)
    expect(picked.json.data).toMatchObject({ title: 'ds-final', files: 5, source: 'server', path: 'ds-final' })

    const reply = await call(h.base, 'POST', '/api/companion/ask', {
      token,
      headers: { accept: 'text/event-stream' },
      body: { message: 'Get me ready', scope: 'everything', context: { kind: 'everything' }, attachments: [{ kind: 'moodle', label: picked.json.data.title, subject_id: picked.json.data.id }] },
    })
    const done = parseEvents(reply.text).find((e) => e.event === 'done')
    expect(done!.data.message.text).toContain('lessons from 5 files')

    const subjects = (await api(h, token, 'GET', '/api/companion/subjects')).json.data
    const subject = subjects.find((s: any) => s.format === 'path' && s.title === 'CSC2103 Data Structures final')
    expect(subject).toBeTruthy()
    const course = (await api(h, token, 'GET', `/api/courses/${subject.generated_course_id}`)).json.data
    expect(course.source_origin).toBe('server')
    const items = (await api(h, token, 'GET', '/api/companion/items')).json.data
      .filter((i: any) => i.subject_id === subject.id && i.kind === 'file' && i.source === 'import')
    expect(items).toHaveLength(5)
    for (const file of INGEST.files) {
      const item = items.find((i: any) => i.meta.material_id === file.material_id)
      expect(item.source_ref).toBe(`server:ds-final/${file.name}`)
      expect(item.meta.original_path).toBe(`ds-final/${file.name}`)
      expect(item.meta.origin).toBe('server')
    }
    expect(readdirSync(root, { recursive: true }).map(String).sort()).toEqual(before)
  })
})

/* -------------------------------------------------------------------------- */
/* Forked worker                                                               */
/* -------------------------------------------------------------------------- */

describe('web folder worker', () => {
  it('runs the pipeline in a forked process with the engine env, streams progress and stops on cancel', async () => {
    const dir = mk('bm-worker-')
    const script = join(dir, 'worker.cjs')
    writeFileSync(script, [
      "const fs = require('node:fs'); const path = require('node:path');",
      "process.on('message', (m) => {",
      "  if (m?.type !== 'start') return;",
      "  if (m.sentence === 'hang') { process.send({ type: 'progress', text: 'Reading your files…' }); return; }",
      "  process.send({ type: 'progress', text: 'Reading your files…' });",
      "  fs.writeFileSync(path.join(process.cwd(), 'env.json'), JSON.stringify({",
      "    provider: process.env.BILIMIND_PROVIDER, baseUrl: process.env.BILIMIND_BASE_URL, home: process.env.BILIMIND_HOME,",
      "    free: process.env.BILIMIND_FREE, noLocal: process.env.BILIMIND_NO_ENV_LOCAL, key: process.env.DEEPSEEK_API_KEY,",
      "    fast: process.env.BILIMIND_MODEL_FAST, smart: process.env.BILIMIND_MODEL_SMART,",
      "    cwd: process.cwd(), src: m.src, sentence: m.sentence,",
      "    config: m.config ? { provider: m.config.provider, baseUrl: m.config.baseUrl, key: m.config.apiKey, fast: m.config.models?.fast, smart: m.config.models?.reasoning } : null,",
      "  }));",
      "  process.send({ type: 'done', course: path.join(process.cwd(), 'built', 'course') });",
      "});",
    ].join('\n'))
    const deps = webFolderDeps({ importRoot: null, dataDir: join(dir, 'data'), configDir: join(dir, 'config'), workerPath: script })
    const outRoot = join(dir, 'out')
    const progress: string[] = []
    const config = {
      provider: 'deepseek' as const,
      baseUrl: 'https://api.deepseek.com',
      apiKey: KEY,
      keySource: 'user-config' as const,
      models: { fast: 'deepseek-chat', reasoning: 'deepseek-reasoner' },
      userDir: join(dir, 'config'),
      ledgerPath: join(dir, 'config', 'ledger.jsonl'),
      caps: { runUsd: 1, dayUsd: 2 },
      reserveUsd: { deepseek: 0, openrouter: 0, bilimind: 0, custom: 0 },
      demoDay: false,
    }
    const out = await deps.build({ src: join(dir, 'src'), sentence: 'Get me ready', outRoot, config, progress: (t) => progress.push(t) })
    expect(out.course).toBe(join(outRoot, 'built', 'course'))
    expect(progress).toEqual(['Reading your files…'])
    const env = JSON.parse(readFileSync(join(outRoot, 'env.json'), 'utf8'))
    expect(env).toMatchObject({
      provider: 'deepseek', baseUrl: 'https://api.deepseek.com', home: join(dir, 'config'), free: '0', noLocal: '1',
      key: KEY, fast: 'deepseek-chat', smart: 'deepseek-reasoner', cwd: outRoot, sentence: 'Get me ready',
      config: { provider: 'deepseek', baseUrl: 'https://api.deepseek.com', key: KEY, fast: 'deepseek-chat', smart: 'deepseek-reasoner' },
    })

    const hanging = deps.build({ src: join(dir, 'src'), sentence: 'hang', outRoot, config, progress: () => undefined })
    await new Promise((resolve) => setTimeout(resolve, 300))
    deps.stop()
    await expect(hanging).rejects.toThrow(/stopped before it finished/)
    await new Promise((resolve) => setTimeout(resolve, 300))
  })
})
