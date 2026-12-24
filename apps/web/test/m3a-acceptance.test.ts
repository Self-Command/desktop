// M3 acceptance A (DEV-53) on the self-hosted web host — API-level end-to-end guards for notes, whiteboards,
// notes AI (gaps / course map), document sync and the chat's note/cards/map/quiz actions
// (AC-NOTE-01/03/04/05/07/09/11, AC-BRD-07/08, AC-AI-09, AC-DATA-03).
// Every request goes through the real web host (createWebHost -> createApi -> SQLite store) against a local
// OpenAI-compatible fake provider: no external calls, no spend.
import { afterEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { fakeProvider, inPieces, type FakeReply } from '../../companion/test/fake-provider.ts'
// The row-patch helper store.upsert uses (apps/companion/overlay/app/companion/row-patch.ts, generated into merged/).
import { editFields } from '../../companion/merged/app/companion/row-patch.ts'
import { call, KEY, login, parseEvents, PNG, startHost, type Running } from './helpers.ts'

const here = dirname(fileURLToPath(import.meta.url))
// yjs is a dependency of @bilimind/companion (the page/board document model); load its CJS build for the doc tests.
const Y = createRequire(join(here, '..', '..', 'companion', 'package.json'))('yjs') as any

const running: Running[] = []
const providers: { close(): Promise<unknown> }[] = []
afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
  while (providers.length) await providers.pop()!.close()
}, 20_000)

const MATERIAL_MD = '# Photosynthesis\n\nChlorophyll absorbs light energy in the thylakoid membrane.\n\nThe Calvin cycle fixes carbon dioxide in the stroma.\n'

function replyFor(overrides: Partial<Record<'gaps' | 'map' | 'chat', () => FakeReply>> = {}) {
  return (body: any): FakeReply => {
    const system = String(body.messages[0].content)
    if (system.includes('You help a university student check their lecture notes')) {
      return overrides.gaps?.() ?? { pieces: [JSON.stringify({ gaps: [] })] }
    }
    if (system.includes('You draw a revision mind map')) return overrides.map?.() ?? { pieces: [JSON.stringify({ ideas: [] })] }
    if (system.includes('You are BiliMind')) return overrides.chat?.() ?? { pieces: inPieces('Here is what you asked for.') }
    return { pieces: ['Ok.'] }
  }
}

async function start(overrides?: Parameters<typeof replyFor>[0], hostOverrides: Parameters<typeof startHost>[0] = {}) {
  const provider = await fakeProvider(replyFor(overrides))
  providers.push(provider)
  const h = await startHost({ providerBaseUrl: provider.url, ...hostOverrides })
  running.push(h)
  const token = await login(h.base)
  const cred = await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: KEY } })
  expect(cred.status).toBe(201)
  return { h, token, provider }
}

type H = Running
const api = (h: H, token: string, method: string, path: string, body?: unknown) => call(h.base, method, path, { token, body })

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')

/** Close a host and bring a new one up on the same data folder (what a service restart does). */
async function restart(h: Running, extra: Parameters<typeof startHost>[0] = {}): Promise<Running> {
  const i = running.indexOf(h)
  if (i >= 0) running.splice(i, 1)
  await h.close()
  const again = await startHost({ dir: h.dir, ...extra })
  running.push(again)
  return again
}

async function ask(h: H, token: string, body: Record<string, unknown>) {
  const res = await fetch(`${h.base}/api/companion/ask`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, accept: 'text/event-stream' },
    body: JSON.stringify({ scope: 'everything', context: { kind: 'everything' }, ...body }),
  })
  const text = await res.text()
  return { status: res.status, events: res.headers.get('content-type')?.includes('event-stream') ? parseEvents(text) : [], text }
}

const uploadForm = (bytes: Uint8Array | Buffer, name: string, type: string, extra: Record<string, string> = {}) => {
  const form = new FormData()
  form.set('file', new File([bytes as unknown as BlobPart], name, { type }))
  for (const [k, v] of Object.entries(extra)) form.set(k, v)
  return form
}

describe('M3-A notes and whiteboards (AC-NOTE-01/05, CRS-03 data)', () => {
  it('notes and boards: create, file, nest, pin, filter, delete and tombstones persist across a restart', async () => {
    const { h, token } = await start()
    const course = (await api(h, token, 'POST', '/api/companion/subjects', { title: 'Databases', format: 'path' })).json.data
    const parentId = crypto.randomUUID()
    const childId = crypto.randomUUID()
    const boardId = crypto.randomUUID()

    const parent = await api(h, token, 'POST', '/api/companion/items', { id: parentId, kind: 'page', title: 'Lecture 8', meta: { template: 'blank' }, source: 'made' })
    expect(parent.status).toBe(201)
    const child = await api(h, token, 'POST', '/api/companion/items', { id: childId, kind: 'page', title: 'Normal forms', parent_id: parentId, subject_id: course.id, meta: { template: 'blank', props: { fresh: true } }, source: 'made' })
    expect(child.status).toBe(201)
    const board = await api(h, token, 'POST', '/api/companion/items', { id: boardId, kind: 'board', title: 'B-tree map', subject_id: course.id, parent_id: parentId, source: 'made' })
    expect(board.status).toBe(201)

    // Edit, pin, reorder; unknown / non-writable fields (an archive flag, a made-up key) never stick.
    const patched = await api(h, token, 'PATCH', `/api/companion/items/${childId}`, { title: 'Normal forms (1NF–3NF)', pinned: true, position: 4, preview: 'First normal form removes repeating groups.', archived_at: '2026-01-01T00:00:00Z', bogus: 1 })
    expect(patched.status).toBe(200)
    expect(patched.json.data).toMatchObject({ title: 'Normal forms (1NF–3NF)', pinned: true, position: 4, preview: 'First normal form removes repeating groups.', subject_id: course.id })
    expect(patched.json.data.archived_at).toBeUndefined()
    expect(patched.json.data.bogus).toBeUndefined()

    // The notes list filters the way the sidebar tree reads it.
    const byParent = (await api(h, token, 'GET', `/api/companion/items?parent_id=${parentId}`)).json.data
    expect(byParent.map((i: any) => i.id).sort()).toEqual([boardId, childId].sort())
    expect((await api(h, token, 'GET', '/api/companion/items?kind=board')).json.data.map((i: any) => i.id)).toContain(boardId)
    expect((await api(h, token, 'GET', `/api/companion/items?kind=page&pinned=true`)).json.data.map((i: any) => i.id)).toEqual([childId])
    expect((await api(h, token, 'GET', `/api/companion/items?subject_id=${course.id}&kind=page`)).json.data.map((i: any) => i.id)).toEqual([childId])

    // A deleted note is tombstoned: gone from the list and from GET, and its id cannot be reused.
    const removed = await api(h, token, 'DELETE', `/api/companion/items/${childId}`)
    expect(removed.status).toBe(204)
    expect((await api(h, token, 'GET', `/api/companion/items/${childId}`)).status).toBe(404)
    expect((await api(h, token, 'GET', `/api/companion/items?parent_id=${parentId}`)).json.data.map((i: any) => i.id)).toEqual([boardId])
    const resurrect = await api(h, token, 'POST', '/api/companion/items', { id: childId, kind: 'page', title: 'Again' })
    expect(resurrect.status).toBe(409)

    // A restarted host still has the rows, the tombstone and the filters.
    const again = await restart(h)
    const tok2 = await login(again.base)
    expect((await call(again.base, 'GET', `/api/companion/items/${boardId}`, { token: tok2 })).json.data.title).toBe('B-tree map')
    expect((await call(again.base, 'GET', `/api/companion/items/${childId}`, { token: tok2 })).status).toBe(404)
    expect((await call(again.base, 'GET', `/api/companion/items?parent_id=${parentId}`, { token: tok2 })).json.data.map((i: any) => i.id)).toEqual([boardId])

    // Deleting a course tombstones the notes filed under it.
    await call(again.base, 'DELETE', `/api/companion/subjects/${course.id}`, { token: tok2 })
    expect((await call(again.base, 'GET', `/api/companion/items/${boardId}`, { token: tok2 })).status).toBe(404)
    expect((await call(again.base, 'GET', `/api/companion/items/${parentId}`, { token: tok2 })).json.data.title).toBe('Lecture 8')
  })
})

describe('M3-A document sync (AC-NOTE-04, AC-BRD-08, AC-DATA-03)', () => {
  it('page documents merge two devices\' Yjs updates without loss, compact, and survive a restart', async () => {
    const provider = await fakeProvider(replyFor())
    providers.push(provider)
    const h = await startHost({ providerBaseUrl: provider.url })
    running.push(h)
    const token = await login(h.base)
    const pageId = crypto.randomUUID()
    await call(h.base, 'POST', '/api/companion/items', { token, body: { id: pageId, kind: 'page', title: 'Sync me', source: 'made' } })

    const paragraph = (text: string) => {
      const el = new Y.XmlElement('paragraph')
      el.insert(0, [new Y.XmlText(text)])
      return el
    }
    const base = new Y.Doc()
    base.getText('title').insert(0, 'Sync me')
    base.getXmlFragment('default').insert(0, [paragraph('Base line.')])
    const baseUpdate = Y.encodeStateAsUpdate(base)

    // Device A and device B both start from the server's copy and each adds a paragraph before either syncs.
    const deviceA = new Y.Doc()
    Y.applyUpdate(deviceA, baseUpdate)
    deviceA.getXmlFragment('default').insert(1, [paragraph('Alpha from device A.')])
    const deviceB = new Y.Doc()
    Y.applyUpdate(deviceB, baseUpdate)
    deviceB.getXmlFragment('default').insert(1, [paragraph('Beta from device B.')])
    // Another concurrent edit: each device appends to the title at once.
    deviceB.getText('title').insert(0, 'B: ')

    const idBase = crypto.randomUUID()
    const idA = crypto.randomUUID()
    const idB = crypto.randomUUID()
    const push = (id: string, update: Uint8Array) => call(h.base, 'POST', `/api/companion/items/${pageId}/updates`, { token, body: { id, update: b64(update) } })
    expect((await push(idBase, baseUpdate)).status).toBe(201)
    expect((await push(idA, Y.encodeStateAsUpdate(deviceA, Y.encodeStateVector(base)))).status).toBe(201)
    expect((await push(idB, Y.encodeStateAsUpdate(deviceB, Y.encodeStateVector(base)))).status).toBe(201)
    // A retried push is idempotent: same id, no duplicate log entry.
    const retried = await push(idA, Y.encodeStateAsUpdate(deviceA, Y.encodeStateVector(base)))
    expect(retried.status).toBe(201)
    expect(retried.json.data.id).toBe(idA)

    const docBefore = (await call(h.base, 'GET', `/api/companion/items/${pageId}/doc`, { token })).json.data
    expect(docBefore.updates.map((u: any) => u.id)).toEqual([idBase, idA, idB])

    const merge = (state: { snapshot: string | null; updates: { update: string }[] }) => {
      const doc = new Y.Doc()
      if (state.snapshot) Y.applyUpdate(doc, Buffer.from(state.snapshot, 'base64'))
      for (const u of state.updates) Y.applyUpdate(doc, Buffer.from(u.update, 'base64'))
      const paragraphs = doc.getXmlFragment('default').toArray().map((n: any) => (typeof n.toArray === 'function' ? n.toArray().map((c: any) => c.toString()).join('') : n.toString()))
      return { doc, paragraphs, title: doc.getText('title').toString() }
    }
    const merged = merge(docBefore)
    expect(merged.paragraphs).toContain('Base line.')
    expect(merged.paragraphs).toContain('Alpha from device A.')
    expect(merged.paragraphs).toContain('Beta from device B.')
    expect(merged.paragraphs).toHaveLength(3)
    expect(merged.title).toContain('Sync me')
    expect(merged.title).toContain('B: ')

    // Compaction: save the merged state as the snapshot through seq(idB); no later update is lost.
    const compacted = await api(h, token, 'PATCH', `/api/companion/items/${pageId}`, { snapshot: b64(Y.encodeStateAsUpdate(merged.doc)), merged_through: idB })
    expect(compacted.status).toBe(200)
    const docAfterCompact = (await call(h.base, 'GET', `/api/companion/items/${pageId}/doc`, { token })).json.data
    expect(docAfterCompact.snapshot).toBeTruthy()
    expect(docAfterCompact.updates).toHaveLength(0)

    // A later edit lands on top of the snapshot and survives the next compaction.
    const laterDoc = new Y.Doc()
    Y.applyUpdate(laterDoc, Y.encodeStateAsUpdate(merged.doc))
    laterDoc.getXmlFragment('default').insert(3, [paragraph('Gamma after compaction.')])
    const idC = crypto.randomUUID()
    expect((await push(idC, Y.encodeStateAsUpdate(laterDoc, Y.encodeStateVector(merged.doc)))).status).toBe(201)

    // Restart the host on the same data: snapshot and the later update are both there, and still merge.
    const again = await restart(h, { providerBaseUrl: provider.url })
    const tok2 = await login(again.base)
    const docAfterRestart = (await call(again.base, 'GET', `/api/companion/items/${pageId}/doc`, { token: tok2 })).json.data
    expect(docAfterRestart.snapshot).toBe(docAfterCompact.snapshot)
    expect(docAfterRestart.updates.map((u: any) => u.id)).toEqual([idC])
    const final = merge(docAfterRestart)
    expect(final.paragraphs).toEqual(expect.arrayContaining(['Base line.', 'Alpha from device A.', 'Beta from device B.', 'Gamma after compaction.']))

    // Refusals: bad base64, a non-document item, an unknown item, a non-uuid update id.
    expect((await call(again.base, 'POST', `/api/companion/items/${pageId}/updates`, { token: tok2, body: { update: 'not base64!!' } })).status).toBe(422)
    const fileId = crypto.randomUUID()
    await call(again.base, 'POST', '/api/companion/items', { token: tok2, body: { id: fileId, kind: 'file', title: 'a.txt', meta: { mime: 'text/plain', size: 1, path: 'x.txt' } } })
    expect((await call(again.base, 'POST', `/api/companion/items/${fileId}/updates`, { token: tok2, body: { update: b64(baseUpdate) } })).status).toBe(422)
    expect((await call(again.base, 'POST', `/api/companion/items/${crypto.randomUUID()}/updates`, { token: tok2, body: { update: b64(baseUpdate) } })).status).toBe(404)
    expect((await call(again.base, 'POST', `/api/companion/items/${pageId}/updates`, { token: tok2, body: { id: 'nope', update: b64(baseUpdate) } })).status).toBe(422)
  })

  it('two devices: field-level PATCHes merge; a raw whole-row PATCH (which the SPA no longer sends) can still revert a field changed elsewhere', async () => {
    const { h, token } = await start()
    const course = (await api(h, token, 'POST', '/api/companion/subjects', { title: 'Databases', format: 'path' })).json.data
    const noteId = crypto.randomUUID()
    await api(h, token, 'POST', '/api/companion/items', { id: noteId, kind: 'page', title: 'Shared note', meta: { template: 'blank' }, source: 'made' })

    // Field-level patches from two devices both stick (the server overlays only the fields sent).
    await api(h, token, 'PATCH', `/api/companion/items/${noteId}`, { pinned: true })
    const moved = await api(h, token, 'PATCH', `/api/companion/items/${noteId}`, { subject_id: course.id })
    expect(moved.json.data).toMatchObject({ pinned: true, subject_id: course.id })

    // The server has no version check: a raw whole-row PATCH carrying a stale copy overwrites the field device A changed.
    const staleOnDeviceB = (await api(h, token, 'GET', `/api/companion/items/${noteId}`)).json.data
    staleOnDeviceB.pinned = false // device B loaded the note before device A pinned it
    const clobber = await api(h, token, 'PATCH', `/api/companion/items/${noteId}`, { ...staleOnDeviceB, title: 'Shared note (B)' })
    expect(clobber.status).toBe(200)
    expect(clobber.json.data).toMatchObject({ title: 'Shared note (B)', pinned: false })
  })

  it('DATA-03 guard: a concurrent pin on device A is kept when device B moves the same note with the field-level payload the SPA sends', async () => {
    const { h, token } = await start()
    const course = (await api(h, token, 'POST', '/api/companion/subjects', { title: 'Databases', format: 'path' })).json.data
    const noteId = crypto.randomUUID()
    await api(h, token, 'POST', '/api/companion/items', { id: noteId, kind: 'page', title: 'Shared note', meta: { template: 'blank' }, source: 'made' })
    // Device B loads the note before device A pins it, so its copy still says pinned: false.
    const staleOnDeviceB = (await api(h, token, 'GET', `/api/companion/items/${noteId}`)).json.data
    await api(h, token, 'PATCH', `/api/companion/items/${noteId}`, { pinned: true })

    // Device B's "Move to… → course" against its stale copy: notes/actions.ts (moveMany -> refile) sends these fields,
    // and store.upsert passes them through the SPA's editFields before the PATCH. If upsert ever sends the stale row
    // again, `pinned` comes back and this guard fails.
    const moveToCourse = { id: noteId, subject_id: course.id, session_id: null, topic_id: null, parent_id: null, position: 0 }
    const outgoing = editFields(staleOnDeviceB, moveToCourse)
    expect(outgoing).toEqual({ id: noteId, created_at: staleOnDeviceB.created_at, subject_id: course.id })
    expect('pinned' in outgoing).toBe(false)

    const moved = await api(h, token, 'PATCH', `/api/companion/items/${noteId}`, outgoing)
    expect(moved.status).toBe(200)
    expect(moved.json.data).toMatchObject({ pinned: true, subject_id: course.id })
    const row = (await api(h, token, 'GET', `/api/companion/items/${noteId}`)).json.data
    expect(row).toMatchObject({ pinned: true, subject_id: course.id })
  })
})

describe('M3-A AC-DATA-03 R4 concurrency guards (§9.7 criteria 3-6)', () => {
  it('R4-3 same field: two devices rename one note and both converge on the last write, with one row', async () => {
    const { h, token } = await start()
    const noteId = crypto.randomUUID()
    await api(h, token, 'POST', '/api/companion/items', { id: noteId, kind: 'page', title: 'Original', meta: { template: 'blank' }, source: 'made' })
    const boot = (await api(h, token, 'GET', '/api/companion/bootstrap')).json.data
    const onA = (await api(h, token, 'GET', `/api/companion/items/${noteId}`)).json.data
    const onB = (await api(h, token, 'GET', `/api/companion/items/${noteId}`)).json.data

    // Both devices send the field-level payload the SPA sends; A's write lands first and B's lands second.
    const a = await api(h, token, 'PATCH', `/api/companion/items/${noteId}`, editFields(onA, { id: noteId, title: 'Title from A' }))
    expect(a.status).toBe(200)
    expect(a.json.data.title).toBe('Title from A')
    const b = await api(h, token, 'PATCH', `/api/companion/items/${noteId}`, editFields(onB, { id: noteId, title: 'Title from B' }))
    expect(b.status).toBe(200)
    expect(b.json.data.title).toBe('Title from B')

    // One row, no duplicate: the list and the next sync carry the last write, and both devices read the same row.
    const listed = (await api(h, token, 'GET', '/api/companion/items?kind=page')).json.data.filter((i: any) => i.id === noteId)
    expect(listed).toHaveLength(1)
    expect(listed[0].title).toBe('Title from B')
    const synced = (await api(h, token, 'GET', `/api/companion/changes?since=${encodeURIComponent(boot.server_time)}`)).json.data.items.filter((i: any) => i.id === noteId)
    expect(synced).toHaveLength(1)
    expect(synced[0].title).toBe('Title from B')
    expect((await api(h, token, 'GET', `/api/companion/items/${noteId}`)).json.data.title).toBe('Title from B')
  })

  it('R4-4 delete vs stale edit: a stale edit cannot resurrect a deleted note; PATCH is 404 and the POST fallback is 409', async () => {
    const { h, token } = await start()
    const noteId = crypto.randomUUID()
    await api(h, token, 'POST', '/api/companion/items', { id: noteId, kind: 'page', title: 'Doomed', meta: { template: 'blank' }, source: 'made' })
    const boot = (await api(h, token, 'GET', '/api/companion/bootstrap')).json.data
    const staleOnB = (await api(h, token, 'GET', `/api/companion/items/${noteId}`)).json.data

    expect((await api(h, token, 'DELETE', `/api/companion/items/${noteId}`)).status).toBe(204)
    // Device B still holds the old row: the PATCH the SPA tries first is a 404, and so is the POST it falls back to.
    const staleEdit = editFields(staleOnB, { id: noteId, title: 'Stale edit' })
    expect((await api(h, token, 'PATCH', `/api/companion/items/${noteId}`, staleEdit)).status).toBe(404)
    const fallback = await api(h, token, 'POST', '/api/companion/items', { ...staleOnB, ...staleEdit, title: 'Stale edit' })
    expect(fallback.status).toBe(409)
    expect(fallback.json.message).toBe('This was deleted.')

    // The tombstone stands: gone from reads and lists, and the other device's next sync carries the deletion.
    expect((await api(h, token, 'GET', `/api/companion/items/${noteId}`)).status).toBe(404)
    expect((await api(h, token, 'GET', '/api/companion/items?kind=page')).json.data.map((i: any) => i.id)).not.toContain(noteId)
    const delta = (await api(h, token, 'GET', `/api/companion/changes?since=${encodeURIComponent(boot.server_time)}`)).json.data
    expect(delta.items.find((i: any) => i.id === noteId)?.deleted_at).toBeTruthy()

    // A restart keeps the tombstone: still 404 / 409, never resurrected.
    const again = await restart(h)
    const tok2 = await login(again.base)
    expect((await call(again.base, 'PATCH', `/api/companion/items/${noteId}`, { token: tok2, body: staleEdit })).status).toBe(404)
    const afterRestart = await call(again.base, 'POST', '/api/companion/items', { token: tok2, body: { ...staleOnB, title: 'Stale edit' } })
    expect(afterRestart.status).toBe(409)
    expect(afterRestart.json.message).toBe('This was deleted.')
  })

  it('R4-5 card order: a late older review never overwrites a newer review, and a replayed review lands once', async () => {
    const { h, token } = await start()
    const cardId = crypto.randomUUID()
    const now = new Date()
    const due = new Date(now.getTime() + 86_400_000)
    const created = await api(h, token, 'POST', '/api/companion/cards', { id: cardId, front: 'What is a primary key?', back: 'A unique row identifier.', due_at: now.toISOString() })
    expect(created.status).toBe(201)
    const fsrs = { due: due.toISOString(), stability: 3.1, difficulty: 5.2, elapsed_days: 0, scheduled_days: 1, learning_steps: 0, reps: 1, lapses: 0, state: 2 }
    const logId = crypto.randomUUID()
    const logs = () => (h.host.api.store.db.prepare('SELECT COUNT(*) AS n FROM card_reviews WHERE card_id = ?').get(cardId) as { n: number }).n

    const newer = await api(h, token, 'POST', `/api/companion/cards/${cardId}/review`, { id: logId, rating: 3, fsrs, due_at: due.toISOString(), reviewed_at: now.toISOString() })
    expect(newer.status).toBe(200)
    expect(newer.json.data.fsrs).toEqual(fsrs)
    expect(logs()).toBe(1)

    // The same review retried (same id) is logged once and leaves the card as it was.
    const replay = await api(h, token, 'POST', `/api/companion/cards/${cardId}/review`, { id: logId, rating: 3, fsrs, due_at: due.toISOString(), reviewed_at: now.toISOString() })
    expect(replay.status).toBe(200)
    expect(logs()).toBe(1)
    expect(replay.json.data.last_review_at).toBe(newer.json.data.last_review_at)

    // The other device's older review arrives late: it is logged, but the newer schedule stands on every read.
    const older = new Date(now.getTime() - 3_600_000)
    const late = await api(h, token, 'POST', `/api/companion/cards/${cardId}/review`, { id: crypto.randomUUID(), rating: 1, fsrs: { ...fsrs, due: older.toISOString(), reps: 9 }, due_at: older.toISOString(), reviewed_at: older.toISOString() })
    expect(late.status).toBe(200)
    expect(late.json.data.fsrs).toEqual(fsrs)
    expect(late.json.data.due_at).toBe(newer.json.data.due_at)
    expect(late.json.data.last_review_at).toBe(newer.json.data.last_review_at)
    const stored = (await api(h, token, 'GET', `/api/companion/cards/${cardId}`)).json.data
    expect(stored).toMatchObject({ fsrs, due_at: newer.json.data.due_at, last_review_at: newer.json.data.last_review_at })
    expect(logs()).toBe(2)
  })

  it('R4-6 lesson time: study seconds from two devices are summed on the lesson progress', async () => {
    const { h, token } = await start()
    const course = (await api(h, token, 'POST', '/api/companion/courses', {
      proposal: { title: 'Study time', kind: 'self', units: [{ title: 'Unit 1', topics: [{ title: 'Topic 1' }] }] },
    })).json.data
    const topic = (await api(h, token, 'GET', '/api/companion/topics')).json.data.find((t: any) => t.subject_id === course.subject_id)
    const bridge = (await api(h, token, 'POST', `/api/companion/topics/${topic.id}/lesson`)).json.data

    const deviceA = await call(h.base, 'POST', `/api/nodes/${bridge.node_id}/progress`, { token, body: { time_spent_seconds: 120 } })
    expect(deviceA.status).toBe(200)
    expect(deviceA.json.data).toMatchObject({ state: 'in_progress', time_spent_seconds: 120 })
    // Device B studies the same lesson and finishes it: its seconds add up rather than replacing device A's.
    const deviceB = await call(h.base, 'POST', `/api/nodes/${bridge.node_id}/progress`, { token, body: { state: 'completed', time_spent_seconds: 300 } })
    expect(deviceB.status).toBe(200)
    expect(deviceB.json.data).toMatchObject({ state: 'completed', time_spent_seconds: 420 })
    const stored = (await call(h.base, 'GET', `/api/nodes/${bridge.node_id}`, { token })).json.data
    expect(stored.progress).toMatchObject({ state: 'completed', time_spent_seconds: 420 })
  })
})

describe('M3-A notes AI and course map (AC-NOTE-07, AC-AI-09, AC-BRD-07)', () => {
  async function classNote(h: H, token: string, withMaterial: boolean) {
    const course = (await api(h, token, 'POST', '/api/companion/subjects', { title: 'Biology', format: 'path' })).json.data
    const topic = (await api(h, token, 'POST', '/api/companion/topics', { subject_id: course.id, title: 'Photosynthesis', summary: 'How plants make sugar from light.' })).json.data
    const now = Date.now()
    const session = (await api(h, token, 'POST', '/api/companion/sessions', { subject_id: course.id, topic_id: topic.id, title: 'Lecture 1 · Photosynthesis', starts_at: new Date(now - 3600e3).toISOString(), ends_at: new Date(now + 3600e3).toISOString() })).json.data
    let material: any = null
    if (withMaterial) {
      const up = await call(h.base, 'POST', '/api/companion/items/upload', { token, body: uploadForm(Buffer.from(MATERIAL_MD), 'photosynthesis.md', 'text/markdown', { session_id: session.id }) })
      expect(up.status).toBe(201)
      material = up.json.data
    }
    const page = (await api(h, token, 'POST', '/api/companion/items', { id: crypto.randomUUID(), kind: 'page', title: 'Lecture 1 notes', subject_id: course.id, topic_id: topic.id, session_id: session.id, meta: { template: 'blank' }, source: 'made' })).json.data
    return { course, topic, session, material, page }
  }

  it('gaps compares notes with the class material, keeps only gaps whose quote is really in it, and never calls the model without material', async () => {
    let gapsReply: any = null
    const { h, token, provider } = await start({
      gaps: () => {
        const req = provider.requests.at(-1)!
        const user = String(req.body.messages.at(-1)!.content)
        const id = user.match(/\[(E\d+) · photosynthesis\.md/)?.[1] ?? 'E1'
        gapsReply = {
          gaps: [
            // Valid: the quote is verbatim in the material and absent from the notes.
            { title: 'Calvin cycle', body: 'The Calvin cycle fixes carbon dioxide in the stroma.', why: 'in the reading, not in your notes', sources: [{ excerpt: id, quote: 'The Calvin cycle fixes carbon dioxide in the stroma.' }] },
            // Fabricated: the quote is not in the material -> must be thrown away.
            { title: 'Invented fact', body: 'Something the material never says.', why: 'made up', sources: [{ excerpt: id, quote: 'This sentence appears nowhere in the slides at all.' }] },
            // Already in the notes (even though it is in the material) -> not a gap.
            { title: 'Chlorophyll', body: 'Chlorophyll absorbs light energy.', why: 'already noted', sources: [{ excerpt: id, quote: 'Chlorophyll absorbs light energy in the thylakoid membrane.' }] },
          ],
        }
        return { pieces: [JSON.stringify(gapsReply)] }
      },
    })
    const { material, page } = await classNote(h, token, true)
    const notes = 'Photosynthesis notes: chlorophyll absorbs light energy in the thylakoid membrane.'
    const res = await api(h, token, 'POST', `/api/companion/items/${page.id}/gaps`, { text: notes })
    expect(res.status).toBe(200)
    const data = res.json.data
    expect(data.reason).toBeNull()
    expect(data.compared).toContain('photosynthesis.md')
    expect(data.gaps.map((g: any) => g.title)).toEqual(['Calvin cycle'])
    expect(data.gaps[0].body).toContain('Calvin cycle fixes carbon dioxide')
    expect(data.gaps[0].sources).toEqual([expect.objectContaining({ kind: 'file', label: expect.stringContaining('photosynthesis.md'), item_id: material.id, at_seconds: null })])
    expect(data.material).toEqual({ items: 1, excerpts: expect.any(Number) })
    expect(data.material.excerpts).toBeGreaterThan(0)

    // The model saw the learner's notes and the actual excerpt text under an excerpt id.
    const user = String(provider.requests.at(-1)!.body.messages.at(-1)!.content)
    expect(user).toContain('THE STUDENT\'S NOTES')
    expect(user).toContain('chlorophyll absorbs light energy')
    expect(user).toMatch(/\[E\d+ · photosynthesis\.md[^\]]*\]/)
    expect(user).toContain('The Calvin cycle fixes carbon dioxide in the stroma.')

    // No material on this note's class -> a clear no-material answer, and no model call at all.
    const empty = await classNote(h, token, false)
    const before = provider.requests.length
    const none = await api(h, token, 'POST', `/api/companion/items/${empty.page.id}/gaps`, { text: 'Some notes.' })
    expect(none.status).toBe(200)
    expect(none.json.data).toMatchObject({ reason: 'no-material', gaps: [] })
    expect(provider.requests.length).toBe(before)

    // Only a page can be compared; unknown ids are 404; a provider failure is a 503 with a sentence.
    const boardId = crypto.randomUUID()
    await api(h, token, 'POST', '/api/companion/items', { id: boardId, kind: 'board', title: 'Map', session_id: empty.session.id, subject_id: empty.course.id })
    expect((await api(h, token, 'POST', `/api/companion/items/${boardId}/gaps`, { text: 'x' })).status).toBe(422)
    expect((await api(h, token, 'POST', `/api/companion/items/${crypto.randomUUID()}/gaps`, { text: 'x' })).status).toBe(404)
    provider.close() // the model is now unreachable
    const down = await api(h, token, 'POST', `/api/companion/items/${page.id}/gaps`, { text: notes })
    expect(down.status).toBe(503)
    expect(down.json.message).toMatch(/could not compare your notes/i)
  })

  it('board map lays out the course topics with only quote-backed ideas, and refuses a board with no course', async () => {
    let mapSeen: any = null
    const { h, token, provider } = await start({
      map: () => {
        const user = String(provider.requests.at(-1)!.body.messages.at(-1)!.content)
        mapSeen = user
        return {
          pieces: [JSON.stringify({
            ideas: [
              // Valid: quotes T1's own summary (an excerpt under T1).
              { topic: 'T1', label: 'Light absorption', source: 'T1', quote: 'How plants make sugar from light.' },
              // Fabricated quote -> dropped.
              { topic: 'T1', label: 'Fake branch', source: 'T1', quote: 'This phrase is not in any excerpt.' },
              // Echo of the topic title -> dropped.
              { topic: 'T2', label: 'Cell respiration', source: 'T2', quote: 'Cell respiration releases energy' },
              // Unknown topic id -> dropped.
              { topic: 'T9', label: 'Nowhere', source: 'T1', quote: 'How plants make sugar from light.' },
            ],
          })],
        }
      },
    })
    const course = (await api(h, token, 'POST', '/api/companion/subjects', { title: 'Biology', format: 'path' })).json.data
    const t1 = (await api(h, token, 'POST', '/api/companion/topics', { subject_id: course.id, title: 'Photosynthesis', summary: 'How plants make sugar from light.' })).json.data
    const t2 = (await api(h, token, 'POST', '/api/companion/topics', { subject_id: course.id, title: 'Cell respiration', summary: 'Cell respiration releases energy from glucose.' })).json.data
    const boardId = crypto.randomUUID()
    await api(h, token, 'POST', '/api/companion/items', { id: boardId, kind: 'board', title: 'Biology map', subject_id: course.id, parent_id: null, source: 'made' })

    const res = await api(h, token, 'POST', `/api/companion/items/${boardId}/map`, { scope: 'course' })
    expect(res.status).toBe(200)
    const plan = res.json.data
    expect(plan.root).toMatchObject({ id: 'root', label: 'Biology', item_id: null })
    expect(plan.root.children.map((b: any) => b.label)).toEqual(['Photosynthesis', 'Cell respiration'])
    const branch1 = plan.root.children[0]
    expect(branch1.children).toHaveLength(1)
    expect(branch1.children[0]).toMatchObject({ label: 'Light absorption', source_label: expect.stringContaining('Topic') })
    expect(branch1.children[0].topic_id).toBe(t1.id)
    const branch2 = plan.root.children[1]
    expect(branch2.children).toHaveLength(0)
    expect(branch2.topic_id).toBe(t2.id)
    expect(plan.summary).toMatch(/3 ideas from 2 topics/)
    // The prompt carried the course and every topic's excerpts with ids.
    expect(mapSeen).toContain('COURSE: Biology')
    expect(mapSeen).toMatch(/## T1 · Photosynthesis/)
    expect(mapSeen).toContain('How plants make sugar from light.')

    // A board in no course says so; an unknown board is 404; a provider failure is a 503.
    const looseId = crypto.randomUUID()
    await api(h, token, 'POST', '/api/companion/items', { id: looseId, kind: 'board', title: 'Loose board', source: 'made' })
    const loose = await api(h, token, 'POST', `/api/companion/items/${looseId}/map`, { scope: 'course' })
    expect(loose.status).toBe(422)
    expect(loose.json.message).toMatch(/File this board under a course first/)
    expect((await api(h, token, 'POST', `/api/companion/items/${crypto.randomUUID()}/map`, { scope: 'course' })).status).toBe(404)
    provider.close()
    const down = await api(h, token, 'POST', `/api/companion/items/${boardId}/map`, { scope: 'course' })
    expect(down.status).toBe(503)
    expect(down.json.message).toMatch(/could not draw the map/i)
  })
})

describe('M3-A chat actions and imports (AC-NOTE-03/06/08, AC-NOTE-09/11, AC-BRD-07 chat path)', () => {
  it('chat offers a note, flashcards, a mind map and a quiz from the model\'s fenced actions, and stores them on the message', async () => {
    // Route by the question text so each turn's fence is the one that question asked for.
    const provider = await fakeProvider((body: any) => {
      const system = String(body.messages[0].content)
      const user = String(body.messages.at(-1).content)
      if (!system.includes('You are BiliMind')) return { pieces: ['Ok.'] }
      const fence = (actions: unknown[]) => `Here you go.\n\`\`\`actions\n${JSON.stringify(actions)}\n\`\`\``
      if (/flashcards/i.test(user)) return { pieces: inPieces(fence([{ type: 'create_cards', cards: [
        { front: 'Chlorophyll', back: 'Absorbs light' }, { front: 'Stroma', back: 'Calvin cycle site' }, { front: 'Thylakoid', back: 'Light reactions site' }, { front: 'Oxygen', back: 'Released by splitting water' },
      ] }]), 60) }
      if (/mind map/i.test(user)) return { pieces: inPieces(fence([{ type: 'create_board', title: 'Photosynthesis map', root: 'Photosynthesis', branches: [{ title: 'Light reactions', children: [{ title: 'Split water' }] }, { title: 'Calvin cycle', children: [] }, { title: 'Chlorophyll', children: [] }] }]), 60) }
      if (/quiz/i.test(user)) return { pieces: inPieces(fence([{ type: 'quiz', questions: [{ q: 'Where does the Calvin cycle happen?', a: 'Stroma' }, { q: 'What gas is fixed?', a: 'Carbon dioxide' }, { q: 'What pigment absorbs light?', a: 'Chlorophyll' }] }]), 60) }
      if (/note/i.test(user)) return { pieces: inPieces(fence([{ type: 'create_page', title: 'Photosynthesis summary', markdown: '# Photosynthesis\n\nLight energy becomes chemical energy.\n\n- Light reactions\n- Calvin cycle' }]), 60) }
      return { pieces: ['Just an answer.'] }
    })
    providers.push(provider)
    const fresh = await startHost({ providerBaseUrl: provider.url })
    running.push(fresh)
    const tok = await login(fresh.base)
    await call(fresh.base, 'POST', '/api/credentials', { token: tok, body: { provider: 'deepseek', key: KEY } })

    let threadId: string | null = null
    const doneActions = async (message: string) => {
      const asked = await ask(fresh, tok, { message, ...(threadId ? { thread_id: threadId } : {}) })
      expect(asked.status).toBe(200)
      const start = asked.events.find((e) => e.event === 'start')
      if (start?.data?.thread_id) threadId = start.data.thread_id
      const done = asked.events.find((e) => e.event === 'done')
      expect(done).toBeTruthy()
      return done!.data.message
    }
    const pageMsg = await doneActions('Write a note about photosynthesis')
    expect(pageMsg.actions).toEqual([expect.objectContaining({ type: 'create_page', title: 'Photosynthesis summary', subject_id: null })])
    expect(pageMsg.actions[0].markdown).toContain('Light reactions')

    const cardsMsg = await doneActions('Make flashcards on photosynthesis')
    expect(cardsMsg.actions[0]).toMatchObject({ type: 'create_cards', subject_id: null, topic_id: null })
    expect(cardsMsg.actions[0].cards).toHaveLength(4)
    expect(cardsMsg.actions[0].cards[0]).toEqual({ front: 'Chlorophyll', back: 'Absorbs light' })

    const mapMsg = await doneActions('Make a mind map on photosynthesis')
    expect(mapMsg.actions[0]).toMatchObject({ type: 'create_board', title: 'Photosynthesis map', root: 'Photosynthesis' })
    expect(mapMsg.actions[0].branches).toHaveLength(3)
    expect(mapMsg.actions[0].branches[0].children[0].title).toBe('Split water')

    const quizMsg = await doneActions('Make a quiz on photosynthesis')
    expect(quizMsg.actions[0]).toMatchObject({ type: 'quiz' })
    expect(quizMsg.actions[0].questions).toHaveLength(3)
    expect(quizMsg.actions[0].questions[0]).toEqual({ q: 'Where does the Calvin cycle happen?', a: 'Stroma' })

    // The thread and its offered actions are kept on the server for the next visit.
    const threads = (await call(fresh.base, 'GET', '/api/companion/ask/threads', { token: tok })).json.data
    expect(threads.map((t: any) => t.id)).toContain(threadId)
    const thread = (await call(fresh.base, 'GET', `/api/companion/ask/threads/${threadId}`, { token: tok })).json.data
    const offered = thread.messages.flatMap((m: any) => m.actions ?? [])
    expect(offered.map((a: any) => a.type)).toEqual(expect.arrayContaining(['create_page', 'create_cards', 'create_board', 'quiz']))
  })

  it('uploads keep readable documents and images, extract HTML to plain text, refuse SVG, and serve the bytes back', async () => {
    const { h, token } = await start()
    const upload = (bytes: Uint8Array | Buffer, name: string, type: string) => call(h.base, 'POST', '/api/companion/items/upload', { token, body: uploadForm(bytes, name, type) })

    const md = await upload(Buffer.from(MATERIAL_MD), 'photosynthesis.md', 'text/markdown')
    expect(md.status).toBe(201)
    expect(md.json.data).toMatchObject({ kind: 'file', title: 'photosynthesis.md' })
    expect(md.json.data.meta.mime).toBe('text/markdown')
    const docx = await upload(Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('fake docx body')]), 'essay.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    expect(docx.status).toBe(201)
    expect(docx.json.data.meta.mime).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    const png = await upload(PNG, 'diagram.png', 'image/png')
    expect(png.status).toBe(201)
    expect(png.json.data.kind).toBe('photo')

    // Files come back byte-for-byte from the same authenticated instance.
    const served = await call(h.base, 'GET', `/api/companion-files/${md.json.data.id}`, { token })
    expect(served.status).toBe(200)
    expect(served.text).toBe(MATERIAL_MD)
    expect(served.headers.get('content-type')).toBe('text/markdown')
    expect((await call(h.base, 'GET', `/api/companion-files/${docx.json.data.id}`, { token })).headers.get('content-disposition')).toMatch(/attachment; filename\*=UTF-8''essay\.docx/)
    // A photo is served inline with its real bytes.
    const img = await fetch(`${h.base}/api/companion-files/${png.json.data.id}`, { headers: { authorization: `Bearer ${token}` } })
    expect(img.status).toBe(200)
    expect(Buffer.from(await img.arrayBuffer()).equals(PNG)).toBe(true)

    // HTML is accepted only as extracted plain text (R5): the raw page never reaches disk or a response.
    const html = await upload(Buffer.from('<!doctype html><html><head><title>Page title</title></head><body><h1>Hello</h1><script>alert(1)</script></body></html>'), 'page.html', 'text/html')
    expect(html.status).toBe(201)
    expect(html.json.data).toMatchObject({ kind: 'file', title: 'page.html', meta: { mime: 'text/plain', source_mime: 'text/html', extracted: true } })
    const htmlServed = await call(h.base, 'GET', `/api/companion-files/${html.json.data.id}`, { token })
    expect(htmlServed.status).toBe(200)
    expect(htmlServed.headers.get('content-type')).toBe('text/plain')
    expect(htmlServed.headers.get('content-disposition')).toMatch(/^attachment;/)
    expect(htmlServed.text).toBe('Page title\nHello')

    // HTML bytes are recognised whatever the extension claims, and still saved as extracted plain text.
    const htmlAsTxt = await upload(Buffer.from('<!doctype html><html><body><p>Hello from a .txt</p></body></html>'), 'page.txt', 'text/plain')
    expect(htmlAsTxt.status).toBe(201)
    expect(htmlAsTxt.json.data).toMatchObject({ title: 'page.txt', meta: { mime: 'text/plain', source_mime: 'text/html', extracted: true } })
    expect((await call(h.base, 'GET', `/api/companion-files/${htmlAsTxt.json.data.id}`, { token })).text).toBe('Hello from a .txt')

    // Script-capable types never enter the origin.
    const svg = await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'pic.svg', 'image/svg+xml')
    expect(svg.status).toBe(422)
    const scriptLed = await upload(Buffer.from('<script>alert(1)</script><p>hi</p>'), 'script.html', 'text/html')
    expect(scriptLed.status).toBe(422)
    expect(scriptLed.json.errors.file[0]).toMatch(/cannot attach that kind of file/i)
  })
})

describe('M3-A D-1 file links and media cookie boundary (DEV-66)', () => {
  it('builds file links on the instance origin and accepts the session cookie only on GET/HEAD file routes', async () => {
    const { h, token } = await start()
    const upload = (bytes: Uint8Array | Buffer, name: string, type: string) => call(h.base, 'POST', '/api/companion/items/upload', { token, body: uploadForm(bytes, name, type) })
    const md = await upload(Buffer.from(MATERIAL_MD), 'lecture.md', 'text/markdown')
    expect(md.status).toBe(201)
    expect(md.json.data.file_url).toBe(`${h.base}/api/companion-files/${md.json.data.id}`)
    expect((await api(h, token, 'GET', `/api/companion/items/${md.json.data.id}`)).json.data.file_url).toBe(md.json.data.file_url)
    expect((await api(h, token, 'GET', '/api/companion/bootstrap')).json.data.items.find((i: any) => i.id === md.json.data.id).file_url).toBe(md.json.data.file_url)

    const course = (await api(h, token, 'POST', '/api/companion/courses', {
      proposal: { title: 'D-1 course', kind: 'self', units: [{ title: 'Unit 1', topics: [{ title: 'Topic 1' }] }] },
    })).json.data
    const topic = (await api(h, token, 'GET', '/api/companion/topics')).json.data.find((t: any) => t.subject_id === course.subject_id)
    const bridge = (await api(h, token, 'POST', `/api/companion/topics/${topic.id}/lesson`)).json.data
    const att = await call(h.base, 'POST', `/api/nodes/${bridge.node_id}/attachments`, { token, body: uploadForm(PNG, 'board.png', 'image/png') })
    expect(att.status).toBe(201)
    expect(att.json.data.url).toBe(`${h.base}/api/attachments/${att.json.data.uuid}/file`)

    const filePath = `/api/companion-files/${md.json.data.id}`
    const attPath = `/api/attachments/${att.json.data.uuid}/file`
    const cookie = { cookie: `theme=dark; bilimind_token=${token}` }

    // No credentials: both file routes stay closed.
    expect((await call(h.base, 'GET', filePath)).status).toBe(401)
    expect((await call(h.base, 'GET', attPath)).status).toBe(401)

    // What <img> and a[download] send: the SPA session cookie, no Authorization header, on GET and HEAD only.
    const byCookie = await fetch(`${h.base}${filePath}`, { headers: cookie })
    expect(byCookie.status).toBe(200)
    expect(await byCookie.text()).toBe(MATERIAL_MD)
    expect((await fetch(`${h.base}${filePath}`, { method: 'HEAD', headers: cookie })).status).toBe(200)
    const attByCookie = await fetch(`${h.base}${attPath}`, { headers: cookie })
    expect(attByCookie.status).toBe(200)
    expect(Buffer.from(await attByCookie.arrayBuffer()).equals(PNG)).toBe(true)
    expect((await call(h.base, 'GET', attPath, { token })).status).toBe(200)

    // The cookie authorizes no other route and no write, including writes aimed at the file routes themselves.
    for (const path of ['/api/auth/me', '/api/companion/bootstrap', '/api/companion/items', `/api/companion/items/${md.json.data.id}`, '/api/credentials', `/api/nodes/${bridge.node_id}`]) {
      expect((await call(h.base, 'GET', path, { headers: cookie })).status, `cookie GET ${path}`).toBe(401)
    }
    for (const path of [`${filePath}/extra`, `${attPath}/extra`, `/api/attachments/${att.json.data.uuid}`, '/api/companion-files/']) {
      expect((await call(h.base, 'GET', path, { headers: cookie })).status, `cookie GET ${path}`).toBe(401)
    }
    expect((await call(h.base, 'POST', '/api/companion/items/upload', { headers: cookie, body: uploadForm(PNG, 'cookie.png', 'image/png') })).status).toBe(401)
    expect((await call(h.base, 'PATCH', `/api/companion/items/${md.json.data.id}`, { headers: cookie, body: { title: 'Cookie edit' } })).status).toBe(401)
    expect((await call(h.base, 'DELETE', `/api/companion/items/${md.json.data.id}`, { headers: cookie })).status).toBe(401)
    expect((await call(h.base, 'POST', '/api/auth/logout', { headers: cookie })).status).toBe(401)
    expect((await call(h.base, 'POST', filePath, { headers: cookie })).status).toBe(401)
    expect((await call(h.base, 'DELETE', attPath, { headers: cookie })).status).toBe(401)

    // Bad cookie, and a bad Bearer beside a good cookie: 401 (no fallback from Bearer to cookie).
    expect((await call(h.base, 'GET', filePath, { headers: { cookie: `bilimind_token=${'f'.repeat(64)}` } })).status).toBe(401)
    expect((await call(h.base, 'GET', filePath, { headers: { cookie: 'bilimind_token=' } })).status).toBe(401)
    expect((await call(h.base, 'GET', filePath, { headers: { ...cookie, authorization: `Bearer ${'f'.repeat(64)}` } })).status).toBe(401)

    // An expired session is refused exactly like a revoked one.
    const stale = await login(h.base)
    const db = new DatabaseSync(join(h.dataDir, 'companion.db'))
    db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run('2020-01-01T00:00:00.000Z', createHash('sha256').update(stale).digest('hex'))
    db.close()
    expect((await call(h.base, 'GET', filePath, { headers: { cookie: `bilimind_token=${stale}` } })).status).toBe(401)
    expect((await call(h.base, 'GET', filePath, { token: stale })).status).toBe(401)
    expect((await call(h.base, 'POST', '/api/auth/logout', { token })).status).toBe(204)
    expect((await call(h.base, 'GET', filePath, { headers: cookie })).status).toBe(401)
    expect((await call(h.base, 'GET', filePath, { token })).status).toBe(401)
  })
})
