import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../overlay/i18n/locales', import.meta.url))
const locales = ['en', 'es', 'fr', 'pt', 'ru', 'tr', 'uz']
const voiceKeys = [
  'speakingMissingTitle',
  'speakingMissingBody',
  'speakingOffTitle',
  'speakingOffBody',
  'dialogueTitle',
  'dialogueBody',
  'dialogueOffBody',
]

describe('seven locales carry the Speaking/Dialogue off-state copy (DEV-138)', () => {
  it('has a non-empty selfhosted.m5.voice string for every missing and off key in all seven locales', () => {
    expect(readdirSync(root).sort()).toEqual([...locales].sort())
    for (const code of locales) {
      const selfhosted = JSON.parse(readFileSync(`${root}/${code}/selfhosted.json`, 'utf8'))
      for (const key of voiceKeys) {
        const text = selfhosted?.m5?.voice?.[key]
        expect(typeof text, `${code}: selfhosted.m5.voice.${key}`).toBe('string')
        expect((text as string).length, `${code}: selfhosted.m5.voice.${key}`).toBeGreaterThan(0)
      }
    }
  })
})
