import { describe, expect, it } from 'vitest'
import { editFields } from '../merged/app/companion/row-patch.ts'

const note = {
  id: 'n1',
  kind: 'page',
  title: 'Shared note',
  subject_id: null,
  session_id: null,
  topic_id: null,
  parent_id: null,
  position: 0,
  pinned: false,
  meta: { template: 'blank', props: { fresh: true } },
  source: 'made',
  created_at: '2026-12-24T09:00:00+00:00',
  updated_at: '2026-12-24T09:00:00+00:00',
}

describe('the fields an edit to an existing row sends', () => {
  it('sends only the changed field when the patch names just the change', () => {
    expect(editFields(note, { id: 'n1', pinned: true })).toEqual({
      id: 'n1',
      created_at: note.created_at,
      pinned: true,
    })
  })

  it('does not resend fields of a whole row that match the local copy', () => {
    const outgoing = editFields(note, { ...note, subject_id: 'course-1' })
    expect(outgoing).toEqual({ id: 'n1', created_at: note.created_at, subject_id: 'course-1' })
    expect('pinned' in outgoing).toBe(false)
    expect('meta' in outgoing).toBe(false)
    expect('title' in outgoing).toBe(false)
  })

  it('keeps D-5: device B moving a note leaves device A\'s pin on the server', () => {
    // Device B holds the row as it loaded it; device A has since pinned it.
    const server = { ...note, pinned: true }
    // The menu's Move to… patch, matched against B's stale copy.
    const outgoing = editFields(note, {
      id: note.id,
      subject_id: 'course-1',
      session_id: null,
      topic_id: null,
      parent_id: null,
      position: 0,
    })
    const { id: _id, created_at: _createdAt, ...fields } = outgoing
    const merged = { ...server, ...fields }
    expect(merged).toMatchObject({ subject_id: 'course-1', pinned: true })
  })

  it('sends fields cleared to null or set to false', () => {
    expect(editFields(note, { id: 'n1', subject_id: 'course-1', pinned: true })).toMatchObject({ subject_id: 'course-1', pinned: true })
    expect(editFields({ ...note, subject_id: 'course-1', pinned: true }, { id: 'n1', subject_id: null, pinned: false })).toEqual({
      id: 'n1',
      created_at: note.created_at,
      subject_id: null,
      pinned: false,
    })
  })

  it('compares nested objects and arrays by value, ignoring key order', () => {
    expect(editFields(note, { id: 'n1', meta: { props: { fresh: true }, template: 'blank' } })).toEqual({
      id: 'n1',
      created_at: note.created_at,
    })
    expect(editFields(note, { id: 'n1', meta: { template: 'blank', props: { fresh: false } } })).toMatchObject({
      meta: { template: 'blank', props: { fresh: false } },
    })
    const deadline = { id: 'd1', created_at: note.created_at, topic_ids: ['t1', 't2'], sources: [{ kind: 'user', evidence: 'x' }] }
    expect(editFields(deadline, { id: 'd1', topic_ids: ['t1', 't2'], sources: [{ kind: 'user', evidence: 'x' }] })).toEqual({
      id: 'd1',
      created_at: note.created_at,
    })
    expect(editFields(deadline, { id: 'd1', topic_ids: ['t1'] })).toMatchObject({ topic_ids: ['t1'] })
  })

  it('never sends created_at, updated_at or undefined values, and keeps the local created_at', () => {
    const outgoing = editFields(note, {
      id: 'n1',
      title: 'Renamed',
      created_at: '1999-01-01T00:00:00+00:00',
      updated_at: '1999-01-01T00:00:00+00:00',
      preview: undefined,
    })
    expect(outgoing).toEqual({ id: 'n1', created_at: note.created_at, title: 'Renamed' })
    expect(editFields({ id: 'n2', title: 'New' }, { id: 'n2', title: 'Newer' })).toEqual({ id: 'n2', title: 'Newer' })
  })
})
