import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import type { BoardContext } from '../merged/app/companion/board/context.ts'
import type { BoardParts, MindObj } from '../merged/app/companion/board/model.ts'
import type { MapPlan } from '../merged/app/companion/board/ops.ts'
import type { SeedMind } from '../merged/app/companion/board/templates.ts'

// Mind-map sizes are measured on a canvas; Node has none, so a stub that measures by character count.
const measure = { font: '', measureText: (text: string) => ({ width: text.length * 7 }) }
;(globalThis as { document?: unknown }).document = { createElement: () => ({ getContext: () => measure }) }

const { boardParts, LOCAL, patchObjects, writeMeta } = await import('../merged/app/companion/board/model.ts')
const { addMindChild, applyMap, mindNodes, newMindRoot } = await import('../merged/app/companion/board/ops.ts')
const { placeholderRoot, STARTER_ROOT } = await import('../merged/app/companion/board/starter-root.ts')
const { buildBoard, buildStarter } = await import('../merged/app/companion/board/templates.ts')

const subject = { id: 'course-1', title: 'Learning how to learn', code: 'PSY101', color: 'blue' }

const ctx = (over: Partial<BoardContext> = {}): BoardContext => ({
  subject: subject as BoardContext['subject'],
  deadline: null,
  topics: [],
  sessions: [],
  cards: [],
  items: [],
  deadlines: [],
  me: 'Operator',
  now: new Date('2026-12-24T10:00:00Z'),
  ...over,
})

const plan = (root: string, branches = ['Neurons', 'Memory']): MapPlan => ({
  root: {
    text: root,
    source: 'PSY101',
    children: branches.map((text) => ({
      text,
      source: 'Week 1',
      children: [{ text: `${text} detail`, source: 'slide 2' }],
    })),
  },
  title: `Mapped ${root}`,
  summary: `${branches.length} ideas from 1 topic. Each one names its week or slide.`,
})

function starter(title = 'Biology map', meta: { template?: string; seed_mind?: SeedMind } = {}): BoardParts {
  const doc = buildStarter({ title, meta }, ctx())
  return boardParts(doc)
}

function roots(parts: BoardParts): MindObj[] {
  return [...mindNodes(parts).values()].filter((n) => n.parent === null)
}

describe('the placeholder root a new board opens with', () => {
  it('is the leaf root buildStarter writes, named after the board', () => {
    const parts = starter()
    const [root] = roots(parts)
    expect(root?.text).toBe('Biology map')
    expect(placeholderRoot(parts)).toBe(root?.id)
  })

  it('is replaced by the course map, so the board keeps one tree', () => {
    const parts = starter()
    const before = placeholderRoot(parts)!
    const out = applyMap(parts, plan('Learning how to learn'), { intoRoot: before, at: { x: 0, y: 0 }, color: '#2340e6' })
    const all = roots(parts)
    expect(all).toHaveLength(1)
    expect(out.rootId).toBe(before)
    const root = mindNodes(parts).get(out.rootId)!
    expect(root.text).toBe('Learning how to learn')
    expect(root.source).toBe('PSY101')
    expect(root.color).toBe('#2340e6')
    // Replacing the placeholder counts as the root being written, as creating one does.
    expect(out.added).toBe(1 + 2 + 2)
    expect(placeholderRoot(parts)).toBeNull()
    expect(parts.meta.has(STARTER_ROOT)).toBe(false)
  })

  it('undoes the replacement in one step and the placeholder is recognised again', () => {
    const doc = buildStarter({ title: 'Biology map', meta: {} }, ctx())
    const parts = boardParts(doc)
    const undo = new Y.UndoManager([parts.objects, parts.strokes, parts.erased, parts.moved], { trackedOrigins: new Set([LOCAL]) })
    const before = placeholderRoot(parts)!
    applyMap(parts, plan('Learning how to learn'), { intoRoot: before, at: { x: 0, y: 0 }, color: '#2340e6' })
    expect(roots(parts).map((r) => r.text)).toEqual(['Learning how to learn'])
    undo.undo()
    expect(roots(parts).map((r) => r.text)).toEqual(['Biology map'])
    expect(placeholderRoot(parts)).toBe(before)
  })

  it('is replaced by a deadline map too, not only the course map', () => {
    const parts = starter()
    const out = applyMap(parts, plan('Quiz 2'), { intoRoot: placeholderRoot(parts), at: { x: 0, y: 0 }, color: '#2340e6' })
    expect(roots(parts).map((r) => r.text)).toEqual(['Quiz 2'])
    expect(out.added).toBe(5)
  })

  it('is replaced once; mapping again merges into the tree it became', () => {
    const parts = starter()
    const first = applyMap(parts, plan('Learning how to learn'), { intoRoot: placeholderRoot(parts), at: { x: 0, y: 0 }, color: '#2340e6' })
    const again = roots(parts)[0]!
    expect(placeholderRoot(parts)).toBeNull()
    const second = applyMap(parts, plan('Learning how to learn'), { intoRoot: again.id, at: { x: 0, y: 0 }, color: '#2340e6' })
    expect(second.rootId).toBe(first.rootId)
    expect(second.added).toBe(0)
    expect(roots(parts)).toHaveLength(1)
  })

  it('is still found after the board itself is renamed', () => {
    const parts = starter()
    const rootId = placeholderRoot(parts)
    writeMeta(parts, { title: 'Renamed whiteboard' })
    expect(placeholderRoot(parts)).toBe(rootId)
  })

  it('stops being a placeholder once the reader edits the root or adds a branch', () => {
    const edited = starter()
    patchObjects(edited, { [placeholderRoot(edited)!]: { text: 'My own root' } })
    expect(placeholderRoot(edited)).toBeNull()

    const grown = starter()
    addMindChild(grown, placeholderRoot(grown)!, 'My branch')
    expect(placeholderRoot(grown)).toBeNull()
  })

  it('is not replaced when a root that is not the placeholder is mapped into', () => {
    const parts = starter()
    const rootId = placeholderRoot(parts)!
    patchObjects(parts, { [rootId]: { text: 'My own root' } })
    const out = applyMap(parts, plan('Learning how to learn'), { intoRoot: rootId, at: { x: 0, y: 0 }, color: '#2340e6' })
    expect(out.rootId).toBe(rootId)
    expect(mindNodes(parts).get(rootId)!.text).toBe('My own root')
    expect(out.added).toBe(4)
  })

  it('recognises a placeholder written before the starter marked it', () => {
    const doc = buildBoard('blank', ctx())
    const parts = boardParts(doc)
    writeMeta(parts, { title: 'Old board' })
    const id = newMindRoot(parts, { x: 0, y: 0 }, 'Old board', '#2340e6')
    expect(parts.meta.has(STARTER_ROOT)).toBe(false)
    expect(placeholderRoot(parts)).toBe(id)

    patchObjects(parts, { [id]: { text: 'Some other idea' } })
    expect(placeholderRoot(parts)).toBeNull()
  })

  it('leaves a seeded outline and a template board alone', () => {
    const seeded = starter('Photosynthesis map', { seed_mind: { root: 'Photosynthesis', branches: [{ text: 'Light reactions' }] } })
    expect(placeholderRoot(seeded)).toBeNull()

    const conceptDoc = buildStarter({ title: 'Learning how to learn concept map', meta: { template: 'concept' } }, ctx())
    expect(placeholderRoot(boardParts(conceptDoc))).toBeNull()

    const revisionDoc = buildStarter({ title: 'Quiz 2 revision map', meta: { template: 'revision' } }, ctx({ deadline: { id: 'd1', title: 'Quiz 2', due_at: null, scope_note: null, topic_ids: [] } as never }))
    expect(placeholderRoot(boardParts(revisionDoc))).toBeNull()
  })
})
