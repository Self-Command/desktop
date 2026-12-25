// M5 block enablement: exam and illustration enter the prompt catalogue, the schema enum and the normaliser only
// when a host opts in; the default build stays at the 22-type baseline.
import { afterEach, describe, expect, it } from 'vitest'
import { enableBlockTypes, resetEnabledBlockTypes } from '@bilimind/core'
import { normalisePayload } from '../src/normalise/blocks.ts'
import { normaliseRawBlocks } from '../src/normalise/lesson.ts'
import { expandSchema, payloadCatalogue } from '../src/prompts/expand.ts'

afterEach(() => resetEnabledBlockTypes())

const catalogueHead = (type: string) => new RegExp(`^${type}\\s+\\{`, 'm')

describe('Phase-2 block types in the writer prompt', () => {
  it('the default catalogue and schema keep exam/illustration out', () => {
    expect(catalogueHead('exam').test(payloadCatalogue())).toBe(false)
    expect(catalogueHead('illustration').test(payloadCatalogue())).toBe(false)
    const types = (expandSchema().properties.blocks.items.properties.type.enum) as string[]
    expect(types).not.toContain('exam')
    expect(types).not.toContain('illustration')
  })

  it('enabling exam and illustration opens the prompt catalogue and the schema enum; research types stay closed', () => {
    enableBlockTypes(['exam', 'illustration'])
    const catalogue = payloadCatalogue()
    expect(catalogueHead('exam').test(catalogue)).toBe(true)
    expect(catalogueHead('illustration').test(catalogue)).toBe(true)
    expect(catalogueHead('video').test(catalogue)).toBe(false)
    expect(catalogueHead('annotated_media').test(catalogue)).toBe(false)
    const types = (expandSchema().properties.blocks.items.properties.type.enum) as string[]
    expect(types).toEqual(expect.arrayContaining(['exam', 'illustration']))
    expect(types).not.toContain('video')
  })
})

describe('normalisers for the Phase-2 payloads', () => {
  const ctx = { language: 'en' }

  it('normalises an illustration: subject, alt_text, intent default, clamped points, dropped junk', () => {
    const good = normalisePayload('illustration', {
      subject: 'A labelled leaf cross-section',
      alt_text: 'A leaf with upper epidermis, palisade layer and veins.',
      caption: 'Leaf anatomy',
      intent: 'contrast',
      points: [{ x_pct: 42, y_pct: 18, label: 'Upper epidermis', detail: 'Outer layer' }, { label: 'no position' }, { x_pct: 200, y_pct: -5, label: 'Edge' }],
    }, ctx)
    expect(good).toEqual({
      payload: {
        subject: 'A labelled leaf cross-section', alt_text: 'A leaf with upper epidermis, palisade layer and veins.', caption: 'Leaf anatomy', intent: 'contrast',
        points: [{ x_pct: 42, y_pct: 18, label: 'Upper epidermis', detail: 'Outer layer' }, { x_pct: 100, y_pct: 0, label: 'Edge' }],
      },
    })
    const defaulted = normalisePayload('illustration', { subject: 'A cell', alt_text: 'A cell.', intent: 'weird' }, ctx)
    expect(defaulted.payload).toMatchObject({ intent: 'depiction' })
    expect(defaulted.payload).not.toHaveProperty('caption')
    expect(normalisePayload('illustration', { subject: 'Only a subject' }, ctx).payload).toBeNull()
  })

  it('normalises an exam payload and drops unusable numbers', () => {
    expect(normalisePayload('exam', { intro: 'Sit it.', time_limit_minutes: 30.4 }, ctx).payload).toEqual({ intro: 'Sit it.', time_limit_minutes: 30 })
    expect(normalisePayload('exam', { time_limit_minutes: 9999 }, ctx).payload).toEqual({})
    expect(normalisePayload('exam', {}, ctx).payload).toEqual({})
  })

  it('refuses the research-backed types with a reason instead of an empty block', () => {
    for (const type of ['annotated_media', 'video', 'resource']) {
      const out = normalisePayload(type as never, {}, ctx)
      expect(out.payload).toBeNull()
      expect(out.why).toMatch(/research/)
    }
  })

  it('keeps an exam block with its items and drops an illustration missing alt_text, with repair notes', () => {
    enableBlockTypes(['exam', 'illustration'])
    const repairs: string[] = []
    const blocks = normaliseRawBlocks([
      {
        type: 'exam',
        payload: { intro: 'Check what stuck.', time_limit_minutes: 15 },
        assessments: [{ kind: 'mcq', prompt: 'Which organelle captures light?', bloom: 'apply', grader: 'deterministic', options: [{ id: 'a', text: 'Chloroplast' }, { id: 'b', text: 'Nucleus' }], answer_key: { correct_option_ids: ['a'] }, max_score: 100 }],
      },
      { type: 'illustration', payload: { subject: 'A cell', alt_text: 'A plant cell.', intent: 'depiction' } },
      { type: 'illustration', payload: { subject: 'No description' } },
      { type: 'video', payload: {} },
    ], { key: 'k', allowsCode: false, suppliedChunkIds: [] }, repairs)
    expect(blocks.map((b) => b.type)).toEqual(['exam', 'illustration'])
    expect(blocks[0]!.assessments).toHaveLength(1)
    expect(blocks[1]!.payload).toMatchObject({ subject: 'A cell', alt_text: 'A plant cell.' })
    expect(repairs.join('\n')).toMatch(/dropped illustration/)
    expect(repairs.join('\n')).toMatch(/dropped a video block/)
  })
})
