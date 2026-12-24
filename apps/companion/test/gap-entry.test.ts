import { describe, expect, it } from 'vitest'
import { canCompareGaps } from '../merged/app/companion/doc/gap-entry.ts'
import type { CompanionStore } from '../merged/app/companion/store.ts'
import type { Item } from '../merged/app/companion/types.ts'

const item = (extra: Partial<Item> = {}): Item => ({
  id: crypto.randomUUID(),
  subject_id: 'course-1',
  session_id: null,
  topic_id: 'topic-1',
  parent_id: null,
  kind: 'page',
  title: 'Note',
  preview: null,
  meta: {},
  source: 'made',
  source_ref: null,
  position: 0,
  pinned: false,
  ...extra,
})

const storeWith = (items: Item[]) => ({ items: { value: items } }) as unknown as CompanionStore

describe('whether a page offers "What did I miss?"', () => {
  it('offers it on a class note even before the class has material', () => {
    expect(canCompareGaps(item({ session_id: 'session-1' }), storeWith([]))).toBe(true)
  })

  it('offers it on a topic note when the same course and topic have material', () => {
    const note = item()
    const reading = item({ kind: 'link', preview: 'Memory is built by retrieval and spacing.' })
    expect(canCompareGaps(note, storeWith([note, reading]))).toBe(true)
  })

  it('does not offer it on a topic note with no material, or only material in another topic or course', () => {
    const note = item()
    const otherTopic = item({ kind: 'link', topic_id: 'topic-2', preview: 'Elsewhere.' })
    const otherCourse = item({ kind: 'file', subject_id: 'course-2' })
    expect(canCompareGaps(note, storeWith([note]))).toBe(false)
    expect(canCompareGaps(note, storeWith([note, otherTopic, otherCourse]))).toBe(false)
  })

  it('does not count a page made in the app as material, but counts an imported page', () => {
    const note = item()
    const madePage = item({ kind: 'page', source: 'made', preview: 'My own notes' })
    expect(canCompareGaps(note, storeWith([note, madePage]))).toBe(false)
    const importedPage = item({ kind: 'page', source: 'import', preview: 'A reading' })
    expect(canCompareGaps(note, storeWith([note, madePage, importedPage]))).toBe(true)
  })

  it('does not offer it on a note with neither a class nor a topic', () => {
    const loose = item({ topic_id: null })
    expect(canCompareGaps(loose, storeWith([loose, item({ kind: 'file', topic_id: null, subject_id: null })]))).toBe(false)
  })
})
