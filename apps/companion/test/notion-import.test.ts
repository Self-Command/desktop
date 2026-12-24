import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { testApi, uuid } from './helpers.ts'
import { localInstant, zoneFor } from '../merged/shell/src/api/zone.ts'
import { wireTime } from '../merged/shell/src/api/store.ts'

let t: ReturnType<typeof testApi>
beforeEach(() => { t = testApi() })
afterEach(() => t.done())

const zip = (files: Record<string, string>) => {
  const entries: Record<string, Uint8Array> = {}
  for (const [name, body] of Object.entries(files)) entries[name] = strToU8(body)
  return new Uint8Array(zipSync(entries))
}

const upload = (bytes: Uint8Array, name = 'notion.zip', extra: Record<string, string> = {}) => {
  const form = new FormData()
  form.append('file', new File([bytes as BlobPart], name))
  for (const [key, value] of Object.entries(extra)) form.append(key, value)
  return t.call('POST', '/companion/imports/notion', form)
}

const subject = async (title = 'Databases') => (await t.post('/companion/subjects', { id: uuid(), title })).data

describe('notion import', () => {
  it('reports no page picker on this instance and says so for its routes', async () => {
    expect((await t.get('/companion/imports/notion')).data).toEqual({ available: false, connected: false, workspace: null })
    expect((await t.post('/companion/imports/notion/connect', {})).status).toBe(503)
    expect((await t.get('/companion/imports/notion/pages')).status).toBe(503)
    expect((await t.post('/companion/imports/notion/pages', { pages: [] })).status).toBe(503)
  })

  it('turns export pages into seeded pages, keeping the tree and escaping raw HTML', async () => {
    const course = await subject()
    const bytes = zip({
      'Root page 11111111111111111111111111111111.md': '# Root page\n\nIntro with **bold** and <script>alert(1)</script>.\n\n- one\n- two\n',
      'Root page 11111111111111111111111111111111/Child page 22222222222222222222222222222222.md': '## Child\n\n![shot](https://example.org/a.png)\n\nSee [the reading](https://example.org/r).',
      'image.png': 'not read',
    })
    const res = await upload(bytes, 'Export.zip', { subject_id: course.id })
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ pages: 2, unchanged: 0, deadlines: 0, tables_left: 0, signals: [] })
    const root = res.data.items.find((i: any) => i.title === 'Root page')
    const child = res.data.items.find((i: any) => i.title === 'Child page')
    expect(root).toMatchObject({ kind: 'page', subject_id: course.id, source: 'import', parent_id: null, file_url: null })
    expect(root.source_ref).toBe('notion:11111111111111111111111111111111')
    expect(root.preview).toContain('Intro with bold')
    expect(root.meta).toMatchObject({ template: 'blank', props: { fresh: true } })
    expect(root.meta.seed_html).toContain('<h2>Root page</h2>')
    expect(root.meta.seed_html).toContain('<strong>bold</strong>')
    expect(root.meta.seed_html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(root.meta.seed_html).not.toContain('<script>')
    expect(root.meta.seed_html).toContain('<ul>')
    expect(child.parent_id).toBe(root.id)
    expect(child.meta.seed_html).toContain('<h2>Child</h2>')
    expect(child.meta.seed_html).toContain('<a href="https://example.org/r" target="_blank" rel="noopener noreferrer nofollow">the reading</a>')
    // The pages are ordinary rows the store and the notes list see.
    expect((await t.get(`/companion/items/${root.id}`)).data.title).toBe('Root page')
  })

  it('brings an assignments table in as one pending signal, applied on the learner\'s yes', async () => {
    const course = await subject('Databases')
    const bytes = zip({
      'Notes 33333333333333333333333333333333.md': 'Reading notes.\n',
      'Assignments 44444444444444444444444444444444.csv': 'Name,Due date,Type\n"Lab 4: joins",2026-11-05,lab\nMidterm,"November 12, 2026",midterm\nUndated task,,assignment\n',
      'Reading list 55555555555555555555555555555555.csv': 'Title,Author\nSQL,Date\n',
    })
    const res = await upload(bytes, 'Export.zip', { subject_id: course.id })
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ pages: 1, unchanged: 0, deadlines: 2, tables_left: 1 })
    expect(res.data.signals).toHaveLength(1)
    const signal = res.data.signals[0]
    expect(signal).toMatchObject({ channel: 'import', confidence: 'heard', status: 'pending', subject_id: course.id })
    expect(signal.facts.map((f: any) => [f.type, f.payload.title, f.payload.kind])).toEqual([
      ['deadline.create', 'Lab 4: joins', 'lab'],
      ['deadline.create', 'Midterm', 'midterm'],
    ])
    const zone = zoneFor(t.store)
    expect(signal.facts[0].payload.due_at).toBe(wireTime(localInstant('2026-11-05', '23:59', zone)))
    expect(signal.facts[1].payload.due_at).toBe(wireTime(localInstant('2026-11-12', '23:59', zone)))
    expect(signal.facts[0].subject_guess).toMatchObject({ id: course.id, title: 'Databases' })
    expect(signal.facts[0].evidence).toContain('Lab 4: joins')

    // Nothing is on the calendar yet; the signal waits on Today until they say yes.
    expect((await t.get(`/companion/deadlines?subject_id=${course.id}`)).data).toHaveLength(0)
    const applied = await t.post(`/companion/signals/${signal.id}/apply`, {})
    expect(applied.status).toBe(200)
    const deadlines = (await t.get(`/companion/deadlines?subject_id=${course.id}`)).data
    expect(deadlines.map((d: any) => [d.title, d.kind, d.confirmed]).sort()).toEqual([
      ['Lab 4: joins', 'lab', false],
      ['Midterm', 'midterm', false],
    ])
  })

  it('files into My notes when no course is named, and takes the course picked for its deadlines', async () => {
    const bytes = zip({ 'Loose 66666666666666666666666666666666.md': 'A page with no course.\n', 'Tasks.csv': 'Task,Due\nEssay,2026-12-01\n' })
    const res = await upload(bytes)
    expect(res.status).toBe(200)
    expect(res.data.items[0]).toMatchObject({ subject_id: null, title: 'Loose', parent_id: null })
    const signal = res.data.signals[0]
    expect(signal).toMatchObject({ subject_id: null, channel: 'import' })
    expect(signal.facts[0].subject_guess).toMatchObject({ id: null, title: null })

    // With no course it waits; the "Add to a course" pick is sent per fact index and the deadline lands there.
    expect((await t.post(`/companion/signals/${signal.id}/apply`, {})).status).toBe(422)
    const course = await subject('Databases')
    const applied = await t.post(`/companion/signals/${signal.id}/apply`, { subjects: { 0: course.id } })
    expect(applied.status).toBe(200)
    expect(applied.data.deadlines).toHaveLength(1)
    expect(applied.data.deadlines[0]).toMatchObject({ title: 'Essay', subject_id: course.id, kind: 'assignment' })
  })

  it('leaves pages it already brought in alone, so the same export twice adds nothing', async () => {
    const bytes = zip({
      'Page 77777777777777777777777777777777.md': 'First.\n',
      'Tasks.csv': 'Task,Due\nEssay,2026-12-01\n',
    })
    const first = await upload(bytes)
    expect(first.data).toMatchObject({ pages: 1, unchanged: 0, deadlines: 1 })
    const second = await upload(bytes)
    expect(second.status).toBe(200)
    expect(second.data).toMatchObject({ pages: 0, unchanged: 1, deadlines: 0, tables_left: 0, items: [], signals: [] })
    expect((await t.get('/companion/items?source=import')).data).toHaveLength(1)
    expect((await t.get('/companion/signals?channel=import')).data).toHaveLength(1)

    // Deleted since: still left alone, not brought back.
    await t.del(`/companion/items/${first.data.items[0].id}`)
    expect((await upload(bytes)).data).toMatchObject({ pages: 0, unchanged: 1, items: [] })
  })

  it('reads an Obsidian vault zip too: folders, frontmatter titles and nested subpages', async () => {
    const bytes = zip({
      'Vault/Index.md': '---\ntitle: Course index\ntags: [study]\n---\nBack to [[Index]].\n',
      'Vault/Systems/Consistency.md': '# Consistency\n\nOne copy of the truth.\n',
    })
    const res = await upload(bytes, 'vault.zip')
    expect(res.status).toBe(200)
    expect(res.data.items.map((i: any) => i.title).sort()).toEqual(['Consistency', 'Course index'])
    const index = res.data.items.find((i: any) => i.title === 'Course index')
    expect(index.meta.seed_html).not.toContain('tags: [study]')
    expect(index.meta.seed_html).toContain('Back to [[Index]].')
  })

  it('refuses what is not a zip, an unknown course, and an empty export', async () => {
    expect((await upload(strToU8('plain text, not a zip'), 'notes.zip')).status).toBe(422)
    expect((await upload(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00]), 'broken.zip')).status).toBe(422)
    expect((await upload(zip({ 'a.md': 'x' }), 'notion.zip', { subject_id: uuid() })).status).toBe(422)
    const empty = await upload(new Uint8Array(zipSync({})), 'empty.zip')
    expect(empty.status).toBe(200)
    expect(empty.data).toEqual({ items: [], signals: [], pages: 0, unchanged: 0, deadlines: 0, tables_left: 0 })
    const noFile = new FormData()
    expect((await t.call('POST', '/companion/imports/notion', noFile)).status).toBe(422)
  })
})
