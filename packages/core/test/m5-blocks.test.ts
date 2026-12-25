import { afterEach, describe, expect, it } from 'vitest'
import {
  BLOCK_META, DISABLED_TYPES, ENABLED_TYPES, PAYLOAD_SCHEMAS, disabledBlockTypes, enableBlockTypes, enabledBlockTypes,
  isEnabledType, payloadIssues, resetEnabledBlockTypes,
} from '../src/blocks.ts'
import { BLOCK_TYPES } from '../src/types.ts'

afterEach(() => resetEnabledBlockTypes())

describe('runtime-enabled block types (M5)', () => {
  it('keeps the 22-type baseline until a host opts in', () => {
    expect(enabledBlockTypes()).toEqual([...ENABLED_TYPES])
    expect(disabledBlockTypes()).toEqual([...DISABLED_TYPES])
    for (const t of ['exam', 'illustration', 'annotated_media', 'video', 'resource']) {
      expect(isEnabledType(t)).toBe(false)
      expect(payloadIssues(t, {})[0]).toBe(`type \`${t}\` is not enabled`)
    }
  })

  it('enables exam and illustration for one host without changing the baseline for another', () => {
    enableBlockTypes(['exam', 'illustration', 'not_a_type' as never])
    expect(enabledBlockTypes()).toEqual(expect.arrayContaining(['exam', 'illustration']))
    expect(enabledBlockTypes()).toHaveLength(ENABLED_TYPES.length + 2)
    expect(disabledBlockTypes()).toEqual(['annotated_media', 'video', 'resource'])
    expect(isEnabledType('exam')).toBe(true)
    expect(isEnabledType('illustration')).toBe(true)
    expect(isEnabledType('annotated_media')).toBe(false)

    expect(payloadIssues('exam', { intro: 'Check yourself.', time_limit_minutes: 20 })).toEqual([])
    expect(payloadIssues('illustration', {
      subject: 'A plant cell', alt_text: 'A cell with a wall and chloroplasts.', intent: 'depiction',
      points: [{ x_pct: 20, y_pct: 30, label: 'Cell wall', detail: 'Rigid outer layer' }],
    })).toEqual([])
    expect(payloadIssues('illustration', { subject: 'A plant cell', intent: 'abstract' }).join(' ')).toMatch(/alt_text|intent/)

    resetEnabledBlockTypes()
    expect(isEnabledType('exam')).toBe(false)
    expect(enabledBlockTypes()).toEqual([...ENABLED_TYPES])
  })

  it('has a schema for every block type and parses the five Phase-2 payloads', () => {
    expect(Object.keys(PAYLOAD_SCHEMAS).sort()).toEqual([...ENABLED_TYPES, ...DISABLED_TYPES].sort())
    // Presenter metadata covers all 27 types, so a CourseBlock['type'] can always index it (player D-1).
    expect(Object.keys(BLOCK_META).sort()).toEqual([...BLOCK_TYPES].sort())
    const resource = { resource_id: 1, title: 'Mitosis', url: 'https://example.org/mitosis', kind: 'article', provider: 'web', why: 'Shows the phases.' }
    expect(PAYLOAD_SCHEMAS.video.safeParse({ items: [{ ...resource, kind: 'video' }], start_seconds: 42 }).success).toBe(true)
    expect(PAYLOAD_SCHEMAS.resource.safeParse({ items: [resource], note: 'Read first.' }).success).toBe(true)
    expect(PAYLOAD_SCHEMAS.annotated_media.safeParse({ media: { ...resource, kind: 'image' }, alt_text: 'Phases of mitosis', hotspots: [{ x_pct: 10, y_pct: 10, label: 'Prophase' }] }).success).toBe(true)
  })
})
