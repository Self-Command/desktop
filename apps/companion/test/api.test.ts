import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { testApi, uuid } from './helpers.ts'
import { attachmentWire } from '../merged/shell/src/api/lessons/wire.ts'

let t: ReturnType<typeof testApi>
beforeEach(() => { t = testApi() })
afterEach(() => t.done())

const subject = async () => (await t.post('/companion/subjects', { id: uuid(), title: 'Databases' })).data

describe('the local user and the stubs', () => {
  it('answers /auth/me without a token, and merges preferences key by key', async () => {
    expect((await t.get('/auth/me')).json.user).toMatchObject({ id: 1, name: 'Ada' })
    await t.patch('/auth/profile', { preferences: { companion: { try_first: true } } })
    const { json } = await t.patch('/auth/profile', { preferences: { companion: { share_results: false } } })
    expect(json.user.preferences.companion).toEqual({ try_first: true, share_results: false })
  })

  it('refuses a non-null avatar_url with 422 and changes nothing else in the request', async () => {
    const before = (await t.get('/auth/me')).json.user
    for (const avatar_url of ['https://example.invalid/ada.png', '', 42]) {
      const res = await t.patch('/auth/profile', {
        name: 'Grace Hopper', locale: 'es', preferences: { companion: { try_first: true } }, avatar_url,
      })
      expect(res.status).toBe(422)
      expect(res.json).toEqual({ message: 'The avatar_url field is invalid.', errors: { avatar_url: ['The avatar_url field is invalid.'] } })
    }
    expect((await t.get('/auth/me')).json.user).toEqual(before)
  })

  it('treats avatar_url null as a no-op and keeps applying the other fields', async () => {
    const res = await t.patch('/auth/profile', { name: 'Grace Hopper', avatar_url: null })
    expect(res.status).toBe(200)
    expect(res.json.user).toMatchObject({ name: 'Grace Hopper', locale: 'en', avatar_url: null })
    const bare = await t.patch('/auth/profile', { avatar_url: null })
    expect(bare.status).toBe(200)
    expect(bare.json.user).toMatchObject({ name: 'Grace Hopper', locale: 'en', avatar_url: null })
  })

  it('leaves the profile update unchanged when avatar_url is absent', async () => {
    const res = await t.patch('/auth/profile', { name: 'Ada Lovelace', locale: 'es', preferences: { companion: { try_first: true } } })
    expect(res.status).toBe(200)
    expect(res.json.user).toMatchObject({ name: 'Ada Lovelace', locale: 'es', avatar_url: null })
    expect(res.json.user.preferences.companion).toEqual({ try_first: true })
  })

  it('stands the hosted account screens down', async () => {
    expect((await t.get('/companion/usage')).data.own_key).toBe(true)
    expect((await t.get('/allowance')).data.lessons.unmetered).toBe(true)
    const s = await subject()
    const d = (await t.post('/companion/deadlines', { subject_id: s.id, kind: 'quiz', title: 'Quiz' })).data
    expect((await t.get(`/companion/deadlines/${d.id}/class`)).data.possible).toBe(false)
  })

  it('says "not yet" for what only runs on a server, in the shape the SPA reads', async () => {
    for (const path of ['/companion/connect/moodle/sync', '/organizations']) {
      const res = await t.post(path, {})
      expect(res.status).toBe(404)
    }
  })
})

describe('collections', () => {
  it('creates with the client id, retries as an update, refuses a deleted id', async () => {
    const id = uuid()
    const made = await t.post('/companion/subjects', { id, title: 'Networks' })
    expect(made.status).toBe(201)
    expect(made.data).toMatchObject({ id, color: 'c8', source: 'manual', format: 'weeks', position: 0, archived_at: null, sample: false })
    expect((await t.post('/companion/subjects', { id, title: 'Networks 2' })).status).toBe(200)
    expect((await t.get(`/companion/subjects/${id}`)).data.title).toBe('Networks 2')
    expect((await t.del(`/companion/subjects/${id}`)).status).toBe(204)
    expect((await t.get(`/companion/subjects/${id}`)).status).toBe(404)
    expect((await t.post('/companion/subjects', { id, title: 'Back' })).status).toBe(409)
  })

  it('validates like the hosted API, 422 with the field named', async () => {
    const res = await t.post('/companion/slots', { subject_id: uuid(), kind: 'nap', weekday: 9, starts_at: '09:00', ends_at: '10:00' })
    expect(res.status).toBe(422)
    expect(Object.keys(res.json.errors).sort()).toEqual(['kind', 'subject_id', 'weekday'])
    const s = await subject()
    const late = await t.post('/companion/sessions', { subject_id: s.id, title: 'L', starts_at: '2026-11-02T10:00:00Z', ends_at: '2026-11-02T09:00:00Z' })
    expect(late.json.errors.ends_at).toBeTruthy()
  })

  it('drops keys it does not know, and never stores what the server derives', async () => {
    const s = await subject()
    const res = await t.patch(`/companion/subjects/${s.id}`, { ...s, title: 'DB', sample: true, surprise: 1 })
    expect(res.status).toBe(200)
    expect(res.data.title).toBe('DB')
    expect(res.data.sample).toBe(false)
    expect(res.data.surprise).toBeUndefined()
  })

  it('filters, with null meaning the Notebook, and orders by position', async () => {
    const s = await subject()
    await t.post('/companion/items', { id: uuid(), kind: 'page', title: 'Loose' })
    await t.post('/companion/items', { id: uuid(), kind: 'page', title: 'One', subject_id: s.id })
    await t.post('/companion/items', { id: uuid(), kind: 'page', title: 'Two', subject_id: s.id })
    expect((await t.get('/companion/items?subject_id=null')).data.map((i: any) => i.title)).toEqual(['Loose'])
    expect((await t.get(`/companion/items?subject_id=${s.id}`)).data.map((i: any) => [i.title, i.position])).toEqual([['One', 0], ['Two', 1]])
  })

  it('deleting a course tombstones what is under it, and a goal releases its courses', async () => {
    const goal = (await t.post('/companion/goals', { id: uuid(), title: 'Term', kind: 'term' })).data
    expect(goal.timezone).toBeTruthy()
    const s = (await t.post('/companion/subjects', { id: uuid(), title: 'A', goal_id: goal.id })).data
    const topic = (await t.post('/companion/topics', { id: uuid(), subject_id: s.id, title: 'T' })).data
    await t.del(`/companion/goals/${goal.id}`)
    expect((await t.get(`/companion/subjects/${s.id}`)).data.goal_id).toBeNull()
    await t.del(`/companion/subjects/${s.id}`)
    expect((await t.get(`/companion/topics/${topic.id}`)).status).toBe(404)
    const changed = (await t.get(`/companion/changes?since=${encodeURIComponent(new Date(Date.now() - 60_000).toISOString())}`)).data
    expect(changed.topics.find((r: any) => r.id === topic.id).deleted_at).toBeTruthy()
  })

  it('never returns a connection token', async () => {
    const res = await t.post('/companion/connections', { id: uuid(), kind: 'ics', label: 'Feed', token: 'secret-value' })
    expect(res.data.token).toBeUndefined()
    expect(res.data.has_token).toBe(true)
  })
})

describe('deadlines', () => {
  it('always carry a source, and a hand edit records its change', async () => {
    const s = await subject()
    const made = (await t.post('/companion/deadlines', { id: uuid(), subject_id: s.id, kind: 'quiz', title: 'Quiz 1', due_at: '2026-11-05T09:00:00+05:00' })).data
    expect(made.sources).toHaveLength(1)
    expect(made.sources[0]).toMatchObject({ kind: 'user', confidence: 'own', evidence: 'Added by you.' })
    expect(made.due_at).toBe('2026-11-05T04:00:00+00:00')
    expect(made.tentative).toBe(false)

    const same = (await t.patch(`/companion/deadlines/${made.id}`, { due_at: '2026-11-05T04:00:00Z' })).data
    expect(same.sources).toHaveLength(1)

    const moved = (await t.patch(`/companion/deadlines/${made.id}`, { due_at: '2026-11-06T04:00:00Z', sources: [] })).data
    expect(moved.sources).toHaveLength(2)
    expect(moved.sources[1].change.due_at).toEqual({ from: '2026-11-05T04:00:00+00:00', to: '2026-11-06T04:00:00+00:00' })
    expect(moved.sources[1].evidence).toBe('Changed by you.')
  })

  it('heard and unconfirmed is tentative; a scope keeps only live topics', async () => {
    const s = await subject()
    const topic = (await t.post('/companion/topics', { id: uuid(), subject_id: s.id, title: 'T' })).data
    const d = (await t.post('/companion/deadlines', { id: uuid(), subject_id: s.id, kind: 'quiz', title: 'Q', confidence: 'heard', topic_ids: [topic.id] })).data
    expect(d.tentative).toBe(true)
    expect((await t.patch(`/companion/deadlines/${d.id}`, { confirmed: true })).data.tentative).toBe(false)
    await t.del(`/companion/topics/${topic.id}`)
    expect((await t.get(`/companion/deadlines/${d.id}`)).data.topic_ids).toEqual([])
    expect((await t.post('/companion/deadlines', { subject_id: s.id, kind: 'quiz', title: 'R', topic_ids: [uuid()] })).status).toBe(422)
  })

  it('readiness has the full shape with nothing checked', async () => {
    const s = await subject()
    await t.post('/companion/topics', { id: uuid(), subject_id: s.id, title: 'T' })
    const d = (await t.post('/companion/deadlines', { id: uuid(), subject_id: s.id, kind: 'final', title: 'Final', due_at: '2027-01-10T09:00:00Z' })).data
    const r = (await t.get(`/companion/deadlines/${d.id}/readiness`)).data
    expect(r).toMatchObject({ percent: 0, checked: 0, total: 1, calibration: null })
    expect(r.topics[0]).toMatchObject({ percent: null, state: 'unstudied' })
  })
})

describe('documents', () => {
  it('keeps updates in order, once each, and compaction drops what the snapshot holds', async () => {
    const item = (await t.post('/companion/items', { id: uuid(), kind: 'page', title: 'P' })).data
    const a = uuid()
    const b = uuid()
    expect((await t.post(`/companion/items/${item.id}/updates`, { id: a, update: 'AAAA' })).status).toBe(201)
    await t.post(`/companion/items/${item.id}/updates`, { id: a, update: 'AAAA' })
    await t.post(`/companion/items/${item.id}/updates`, { id: b, update: 'BBBB' })
    await t.post(`/companion/items/${item.id}/updates`, { update: 'CCCC' })
    expect((await t.get(`/companion/items/${item.id}/doc`)).data.updates.map((u: any) => u.update)).toEqual(['AAAA', 'BBBB', 'CCCC'])

    await t.patch(`/companion/items/${item.id}`, { snapshot: 'U05BUA==', merged_through: b })
    const doc = (await t.get(`/companion/items/${item.id}/doc`)).data
    expect(doc.snapshot).toBe('U05BUA==')
    expect(doc.updates.map((u: any) => u.update)).toEqual(['CCCC'])
    expect((await t.get(`/companion/items/${item.id}`)).data.snapshot).toBeUndefined()
  })

  it('refuses a document on a file, and anything that is not base64', async () => {
    const page = (await t.post('/companion/items', { id: uuid(), kind: 'page' })).data
    expect((await t.post(`/companion/items/${page.id}/updates`, { update: '<<not base64>>' })).status).toBe(422)
    const link = (await t.post('/companion/items', { id: uuid(), kind: 'link' })).data
    expect((await t.post(`/companion/items/${link.id}/updates`, { update: 'AAAA' })).status).toBe(422)
  })
})

describe('cards', () => {
  it('a new card is due now with an empty fsrs state; a retried review lands once; an older one does not overwrite', async () => {
    const card = (await t.post('/companion/cards', { id: uuid(), front: 'Q' })).data
    expect(card).toMatchObject({ kind: 'basic', back: '', suspended: false })
    expect(card.fsrs.state).toBe(0)

    const id = uuid()
    const later = { rating: 3, fsrs: { state: 2, reps: 2 }, due_at: '2026-12-01T00:00:00Z', reviewed_at: '2026-11-10T00:00:00Z', id }
    expect((await t.post(`/companion/cards/${card.id}/review`, later)).data.fsrs.reps).toBe(2)
    await t.post(`/companion/cards/${card.id}/review`, { ...later, fsrs: { reps: 99 } })
    expect((await t.get(`/companion/cards/${card.id}`)).data.fsrs.reps).toBe(2)

    await t.post(`/companion/cards/${card.id}/review`, { ...later, id: uuid(), fsrs: { reps: 1 }, reviewed_at: '2026-11-01T00:00:00Z' })
    expect((await t.get(`/companion/cards/${card.id}`)).data.fsrs.reps).toBe(2)
    const reviews = t.store.db.prepare('SELECT count(*) AS n FROM card_reviews').get() as { n: number }
    expect(reviews.n).toBe(2)
  })
})

describe('files', () => {
  const form = (bytes: Uint8Array | string, name: string, extra: Record<string, string> = {}) => {
    const f = new FormData()
    f.append('file', new File([bytes as BlobPart], name))
    for (const [k, v] of Object.entries(extra)) f.append(k, v)
    return f
  }
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])

  it('stores an upload, filed where it was told, and serves it back with ranges', async () => {
    const s = await subject()
    const res = await t.call('POST', '/companion/items/upload', form(PNG, 'board photo.png', { subject_id: s.id }))
    expect(res.status).toBe(201)
    expect(res.data).toMatchObject({ kind: 'photo', title: 'board photo.png', subject_id: s.id })
    expect(res.data.file_url).toBe(`app://bilimind/api/companion-files/${res.data.id}`)

    const whole = await t.get(`/companion-files/${res.data.id}`)
    expect(whole.headers.get('content-type')).toBe('image/png')
    expect(whole.headers.get('x-content-type-options')).toBe('nosniff')
    const part = await t.call('GET', `/companion-files/${res.data.id}`, undefined, { range: 'bytes=0-3' })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe('bytes 0-3/12')
  })

  it('files an upload under a course topic and validates topic_id like subject_id / session_id', async () => {
    const s = await subject()
    const topic = (await t.post('/companion/topics', { subject_id: s.id, title: 'Joins' })).data
    const res = await t.call('POST', '/companion/items/upload', form(PNG, 'joins.png', { subject_id: s.id, topic_id: topic.id }))
    expect(res.status).toBe(201)
    expect(res.data).toMatchObject({ kind: 'photo', subject_id: s.id, session_id: null, topic_id: topic.id })
    expect((await t.get(`/companion/items/${res.data.id}`)).data.topic_id).toBe(topic.id)
    expect((await t.get(`/companion/items?topic_id=${topic.id}`)).data.map((r: any) => r.id)).toContain(res.data.id)

    for (const topic_id of [uuid(), 'not-a-uuid']) {
      const bad = await t.call('POST', '/companion/items/upload', form(PNG, 'bad.png', { topic_id }))
      expect(bad.status).toBe(422)
      expect(bad.json.errors.topic_id[0]).toMatch(/topic_id is invalid/i)
    }
    // A topic alone is filed as topic only: the course is never inferred from it, same as a session alone.
    const only = await t.call('POST', '/companion/items/upload', form(PNG, 'only.png', { topic_id: topic.id }))
    expect(only.status).toBe(201)
    expect(only.data).toMatchObject({ subject_id: null, topic_id: topic.id })
    expect(only.data.meta.suggested_subject_id).toBeUndefined()
  })

  it('refuses script and unknown types, whatever they are called', async () => {
    for (const [body, name] of [['<svg onload="x()"/>', 'a.svg'], ['<html></html>', 'a.txt'], ['<!doctype html>', 'a.md'], ['plain', 'a.exe']] as const) {
      expect((await t.call('POST', '/companion/items/upload', form(body, name))).status).toBe(422)
    }
    expect((await t.call('POST', '/companion/items/upload', form('notes', 'a.txt'))).status).toBe(201)
  })

  it('extracts an HTML page to visible plain text: title first, scripts, styles and embedded blocks dropped, entities decoded', async () => {
    const page = [
      '<!DOCTYPE html>',
      '<html><head><title>Lecture 1 &mdash; Trees</title>',
      '<style>body { color: red }</style>',
      '<script>window.secret = "no"</script></head>',
      '<body onload="evil()">',
      '<!-- hidden note -->',
      '<h1>Binary trees</h1>',
      '<p>Each node has <b>at most two</b> children &amp; a parent.</p>',
      '<noscript>Enable JS</noscript>',
      '<template><p>template text</p></template>',
      '<svg><text>svg text</text></svg>',
      '<iframe src="https://example.com">iframe text</iframe>',
      '<object data="x">object text</object>',
      '<embed src="x.swf">',
      '<ul><li>Left</li><li>Right</li></ul>',
      '</body></html>',
    ].join('\n')
    const res = await t.call('POST', '/companion/items/upload', form(page, 'lecture.html'))
    expect(res.status).toBe(201)
    expect(res.data).toMatchObject({ kind: 'file', title: 'lecture.html', meta: { mime: 'text/plain', source_mime: 'text/html', extracted: true } })
    expect(res.data.meta.path).toMatch(/\.txt$/)
    const text = readFileSync(join(t.store.filesDir, res.data.meta.path), 'utf8')
    expect(text.startsWith('Lecture 1 — Trees\n')).toBe(true)
    for (const kept of ['Binary trees', 'Each node has at most two children & a parent.', 'Left', 'Right']) expect(text).toContain(kept)
    for (const gone of ['<', '>', 'window.secret', 'color: red', 'hidden note', 'Enable JS', 'template text', 'svg text', 'iframe text', 'object text', 'onload']) {
      expect(text, gone).not.toContain(gone)
    }
    // The download is the extracted text as text/plain, never the original page.
    const file = await t.get(`/companion-files/${res.data.id}`)
    expect(file.headers.get('content-type')).toBe('text/plain')
    expect(file.headers.get('content-disposition')).toMatch(/^attachment;/)
    expect(file.text).toBe(text)
  })

  it('recognises HTML by extension or by its bytes (including a .txt) and decodes UTF-8 BOM and declared charsets', async () => {
    const byExt = await t.call('POST', '/companion/items/upload', form('<!doctype html><html><body>Plain-looking page</body></html>', 'notes.htm'))
    expect(byExt.status).toBe(201)
    expect(byExt.data).toMatchObject({ title: 'notes.htm', meta: { mime: 'text/plain', source_mime: 'text/html', extracted: true } })
    expect(readFileSync(join(t.store.filesDir, byExt.data.meta.path), 'utf8')).toBe('Plain-looking page')

    const byBytes = await t.call('POST', '/companion/items/upload', form('<!doctype html><html><body><p>Disguised as text</p></body></html>', 'notes.txt'))
    expect(byBytes.status).toBe(201)
    expect(byBytes.data).toMatchObject({ title: 'notes.txt', meta: { mime: 'text/plain', source_mime: 'text/html', extracted: true } })
    expect(readFileSync(join(t.store.filesDir, byBytes.data.meta.path), 'utf8')).toBe('Disguised as text')

    const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('<!doctype html><html><body>Bom page</body></html>')])
    const withBom = await t.call('POST', '/companion/items/upload', form(bom, 'bom.html'))
    expect(withBom.status).toBe(201)
    expect(readFileSync(join(t.store.filesDir, withBom.data.meta.path), 'utf8')).toBe('Bom page')

    // A page that declares GBK is decoded with its charset, never stored as mojibake.
    const gbk = Buffer.concat([
      Buffer.from('<!doctype html><html><head><meta http-equiv="Content-Type" content="text/html; charset=gbk"></head><body><p>'),
      Buffer.from([0xc4, 0xe3, 0xba, 0xc3]),
      Buffer.from('</p></body></html>'),
    ])
    const decoded = await t.call('POST', '/companion/items/upload', form(gbk, 'gbk.html'))
    expect(decoded.status).toBe(201)
    expect(readFileSync(join(t.store.filesDir, decoded.data.meta.path), 'utf8')).toBe('你好')

    // A fragment without <body> is still read for its visible text.
    const fragment = await t.call('POST', '/companion/items/upload', form('<h1>Fragment</h1><p>Still readable</p>', 'frag.html'))
    expect(fragment.status).toBe(201)
    expect(readFileSync(join(t.store.filesDir, fragment.data.meta.path), 'utf8')).toBe('Fragment\n\nStill readable')
  })

  it('drops the content of unclosed svg, template, noscript, iframe and object elements', async () => {
    const repro = await t.call('POST', '/companion/items/upload', form('<html><body><p>Visible</p><svg><text>SVG HIDDEN</text></body></html>', 'repro.html'))
    expect(repro.status).toBe(201)
    expect(readFileSync(join(t.store.filesDir, repro.data.meta.path), 'utf8')).toBe('Visible')

    for (const tag of ['svg', 'template', 'noscript', 'iframe', 'object']) {
      const page = `<html><body><p>Visible</p><${tag}><p>${tag} HIDDEN</p></body></html>`
      const res = await t.call('POST', '/companion/items/upload', form(page, `unclosed-${tag}.html`))
      expect(res.status, tag).toBe(201)
      const text = readFileSync(join(t.store.filesDir, res.data.meta.path), 'utf8')
      expect(text, tag).toBe('Visible')
      expect(text, tag).not.toContain('HIDDEN')
    }
  })

  it('keeps the text after a self-closing dropped element', async () => {
    for (const tag of ['svg', 'template', 'noscript', 'iframe', 'object']) {
      const page = `<html><body><p>Before</p><${tag} /><p>After ${tag}</p></body></html>`
      const res = await t.call('POST', '/companion/items/upload', form(page, `self-closing-${tag}.html`))
      expect(res.status, tag).toBe(201)
      expect(readFileSync(join(t.store.filesDir, res.data.meta.path), 'utf8'), tag).toBe(`Before\n\nAfter ${tag}`)
    }
    for (const page of [
      '<html><body><svg/><p>Visible</p></body></html>',
      '<html><body><iframe src="x"/><p>Visible</p></body></html>',
      '<html><body><object data="x"/><p>Visible</p></body></html>',
    ]) {
      const res = await t.call('POST', '/companion/items/upload', form(page, 'tight.html'))
      expect(res.status, page).toBe(201)
      expect(readFileSync(join(t.store.filesDir, res.data.meta.path), 'utf8'), page).toBe('Visible')
    }
  })

  it('does not treat quoted attribute values or title text as unclosed dropped elements', async () => {
    for (const page of [
      '<p title="<svg>">Visible</p>',
      '<p title="<template>">Visible</p>',
      '<p title="a <object> b">Visible</p>',
      '<p title="<script>">Visible</p>',
      "<p title='<iframe src=\"x\">'>Visible</p>",
    ]) {
      const res = await t.call('POST', '/companion/items/upload', form(page, 'attr.html'))
      expect(res.status, page).toBe(201)
      expect(readFileSync(join(t.store.filesDir, res.data.meta.path), 'utf8'), page).toBe('Visible')
    }

    // `<title>` is RCDATA: `<svg>` there is text, not an element, so nothing is dropped.
    const titled = await t.call('POST', '/companion/items/upload', form('<title>Using <svg></title></head><body><p>Visible</p>', 'title.html'))
    expect(titled.status).toBe(201)
    expect(readFileSync(join(t.store.filesDir, titled.data.meta.path), 'utf8')).toBe('Using\nVisible')

    // The other RCDATA element, `<textarea>`, behaves the same.
    const textarea = await t.call('POST', '/companion/items/upload', form('<html><body><textarea>Use <svg> here</textarea><p>Visible</p></body></html>', 'textarea.html'))
    expect(textarea.status).toBe(201)
    const areaText = readFileSync(join(t.store.filesDir, textarea.data.meta.path), 'utf8')
    expect(areaText).toContain('Use')
    expect(areaText).toContain('Visible')
    expect(areaText).not.toContain('<')
  })

  it('extracts a UTF-16 HTML document instead of sniffing its BOM as an MP3 frame', async () => {
    const page = '<!doctype html><html><head><title>UTF-16</title></head><body><p>UTF-16 body</p></body></html>'
    const utf16be = (text: string) => {
      const le = Buffer.from(text, 'utf16le')
      for (let i = 0; i < le.length; i += 2) { const b = le[i]!; le[i] = le[i + 1]!; le[i + 1] = b }
      return le
    }
    for (const [name, bytes] of [
      ['le.html', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(page, 'utf16le')])],
      ['be.html', Buffer.concat([Buffer.from([0xfe, 0xff]), utf16be(page)])],
    ] as const) {
      const res = await t.call('POST', '/companion/items/upload', form(bytes, name))
      expect(res.status, name).toBe(201)
      expect(res.data, name).toMatchObject({ kind: 'file', title: name, meta: { mime: 'text/plain', source_mime: 'text/html', extracted: true } })
      expect(readFileSync(join(t.store.filesDir, res.data.meta.path), 'utf8'), name).toBe('UTF-16\nUTF-16 body')
    }
    // UTF-16 HTML bytes are recognised whatever the extension says; `<script>`-led content stays refused.
    const disguised = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('<!doctype html><html><body><p>UTF-16 as text</p></body></html>', 'utf16le')])
    const txt = await t.call('POST', '/companion/items/upload', form(disguised, 'notes.txt'))
    expect(txt.status).toBe(201)
    expect(readFileSync(join(t.store.filesDir, txt.data.meta.path), 'utf8')).toBe('UTF-16 as text')
    const scriptLed = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('<script>alert(1)</script><p>hi</p>', 'utf16le')])
    expect((await t.call('POST', '/companion/items/upload', form(scriptLed, 'script.html'))).status).toBe(422)
  })

  it('still recognises real MP3 files by ID3 tag or Layer III frame sync', async () => {
    const id3 = Buffer.concat([Buffer.from('ID3'), Buffer.from([0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])])
    const frame = Buffer.from([0xff, 0xfb, 0x90, 0x64, 0x00, 0x00, 0x00, 0x00])
    for (const [label, bytes] of [['id3', id3], ['frame', frame]] as const) {
      const res = await t.call('POST', '/companion/items/upload', form(bytes, `${label}.mp3`))
      expect(res.status, label).toBe(201)
      expect(res.data, label).toMatchObject({ kind: 'file', title: `${label}.mp3`, meta: { mime: 'audio/mpeg' } })
      expect(res.data.meta.path, label).toMatch(/\.mp3$/)
    }
  })

  it('refuses SVG, script-led, script-only, empty and undecodable HTML with a reason and creates no item', async () => {
    const before = (await t.get('/companion/items')).data.length
    const cases: [string, string, RegExp][] = [
      ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'pic.svg', /cannot attach that kind of file/i],
      ['<svg onload="x()"/>', 'pic.txt', /cannot attach that kind of file/i],
      ['<script>alert(1)</script><p>hi</p>', 'script.html', /cannot attach that kind of file/i],
      ['<!doctype html><html><body><script>alert(1)</script></body></html>', 'script-only.html', /no readable text/i],
      ['<html><body></body></html>', 'empty.html', /no readable text/i],
      ['<html><body><script>alert(1)</script></body></html>', 'empty.txt', /no readable text/i],
    ]
    for (const [body, name, reason] of cases) {
      const res = await t.call('POST', '/companion/items/upload', form(body, name))
      expect(res.status, name).toBe(422)
      expect(res.json.errors.file[0], name).toMatch(reason)
    }
    // Declared UTF-8 with bytes that are not UTF-8: refused, never stored as mojibake.
    const broken = Buffer.concat([
      Buffer.from('<!doctype html><html><head><meta charset="utf-8"></head><body>'),
      Buffer.from([0xff, 0xfe, 0xfd]),
      Buffer.from('</body></html>'),
    ])
    const undecodable = await t.call('POST', '/companion/items/upload', form(broken, 'broken.html'))
    expect(undecodable.status).toBe(422)
    expect(undecodable.json.errors.file[0]).toMatch(/could not be decoded/i)
    expect((await t.get('/companion/items')).data).toHaveLength(before)
  })

  it('never reads outside its folder, whatever meta.path says', async () => {
    const item = (await t.post('/companion/items', { id: uuid(), kind: 'file', meta: { path: '../companion.db', mime: 'text/plain' } })).data
    expect((await t.get(`/companion-files/${item.id}`)).status).toBe(404)
    readFileSync(join(t.dir, 'data', 'companion.db'))
  })

  it('builds file links on the origin the request came in on', async () => {
    const origin = 'http://127.0.0.1:4100'
    const made = await t.call('POST', '/companion/items/upload', form(PNG, 'board photo.png'), {}, origin)
    expect(made.status).toBe(201)
    const expected = `${origin}/api/companion-files/${made.data.id}`
    expect(made.data.file_url).toBe(expected)
    expect((await t.call('GET', `/companion/items/${made.data.id}`, undefined, {}, origin)).data.file_url).toBe(expected)
    expect((await t.call('GET', '/companion/items', undefined, {}, origin)).data.find((i: any) => i.id === made.data.id).file_url).toBe(expected)
    // The desktop still gets its own scheme.
    expect((await t.get(`/companion/items/${made.data.id}`)).data.file_url).toBe(`app://bilimind/api/companion-files/${made.data.id}`)
  })

  it('builds attachment links on the request origin', () => {
    const rec = { uuid: 'a-1', node_id: 1, name: 'pic.png', mime: 'image/png', bytes: 3, position: 0, created_at: '' }
    expect(attachmentWire(rec as never).url).toBe('app://bilimind/api/attachments/a-1/file')
    expect(attachmentWire(rec as never, 'http://127.0.0.1:4100').url).toBe('http://127.0.0.1:4100/api/attachments/a-1/file')
  })
})

describe('survival', () => {
  it('everything is still there after a restart', async () => {
    const s = await subject()
    const item = (await t.post('/companion/items', { id: uuid(), kind: 'board', title: 'B', subject_id: s.id })).data
    await t.post(`/companion/items/${item.id}/updates`, { update: 'AAAA' })
    await t.patch('/auth/profile', { preferences: { inks: ['#112233'] } })
    t.restart()
    const boot = (await t.get('/companion/bootstrap')).data
    expect(boot.subjects.map((r: any) => r.title)).toEqual(['Databases'])
    expect(boot.items[0].title).toBe('B')
    expect((await t.get(`/companion/items/${item.id}/doc`)).data.updates).toHaveLength(1)
    expect((await t.get('/auth/me')).json.user.preferences.inks).toEqual(['#112233'])
  })

  it('a failure halfway leaves nothing written', async () => {
    const before = t.store.db.prepare('SELECT count(*) AS n FROM rows').get() as { n: number }
    expect(() => t.store.tx(() => {
      t.store.put('goals', { id: uuid(), title: 'half' })
      throw new Error('boom')
    })).toThrow('boom')
    expect(t.store.db.prepare('SELECT count(*) AS n FROM rows').get()).toEqual(before)
  })

  it('an older goal with finish_kind "none" is normalised to null on open, so a whole-row PATCH is accepted', async () => {
    const goal = (await t.post('/companion/goals', { title: 'Italian', kind: 'self' })).data
    // As an older build stored it.
    t.store.db.prepare(`UPDATE rows SET body = json_set(body, '$.finish_kind', 'none') WHERE id = ?`).run(goal.id)
    t.restart()
    const row = (await t.get(`/companion/goals/${goal.id}`)).data
    expect(row.finish_kind).toBeNull()
    const patched = await t.patch(`/companion/goals/${goal.id}`, { ...row, ends_on: '2027-01-31' })
    expect(patched.status).toBe(200)
    expect(patched.data.ends_on).toBe('2027-01-31')
  })
})

describe('bootstrap and changes', () => {
  it('bootstrap is bounded, changes carries what moved', async () => {
    const s = await subject()
    await t.post('/companion/cards', { id: uuid(), subject_id: s.id, front: 'due now' })
    await t.post('/companion/cards', { id: uuid(), subject_id: s.id, front: 'later', due_at: '2099-01-01T00:00:00Z' })
    await t.post('/companion/sessions', { id: uuid(), subject_id: s.id, title: 'Ancient', starts_at: '2000-01-01T10:00:00Z', ends_at: '2000-01-01T11:00:00Z' })
    const weeks = (n: number) => new Date(Date.now() + n * 7 * 86_400_000).toISOString()
    for (const [title, at] of [['Back 7', -7], ['Back 9', -9], ['Ahead 15', 15], ['Ahead 17', 17]] as const) {
      await t.post('/companion/sessions', { id: uuid(), subject_id: s.id, title, starts_at: weeks(at), ends_at: weeks(at) })
    }
    const boot = (await t.get('/companion/bootstrap')).data
    expect(boot.cards.map((c: any) => c.front)).toEqual(['due now'])
    expect(boot.sessions.map((c: any) => c.title).sort()).toEqual(['Ahead 15', 'Back 7'])
    expect(boot.card_counts).toMatchObject({ total: 2, due: 1 })
    expect(boot.card_counts.by_subject[s.id]).toEqual({ total: 2, due: 1 })
    expect(boot.server_time).toMatch(/\+00:00$/)
    expect((await t.get('/companion/changes')).status).toBe(422)
  })
})
