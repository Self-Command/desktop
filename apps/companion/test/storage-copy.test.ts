import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { uploadFailureText } from '../merged/app/companion/create.ts'

const locales = ['en', 'es', 'fr', 'pt', 'ru', 'tr', 'uz'] as const
const overlayRoot = fileURLToPath(new URL('../overlay/i18n/locales', import.meta.url))
const exportedRoot = fileURLToPath(new URL('../exported/i18n/locales', import.meta.url))

describe('refused upload copy (DEV-119)', () => {
  it('shows a storage failure’s message and recovery hint', () => {
    expect(
      uploadFailureText(507, {
        code: 'storage_full',
        message: 'There is no space left on the server to write this. Nothing was saved.',
        hint: 'Free disk space on the server, then try again.',
        retryable: true,
      }),
    ).toBe(
      'There is no space left on the server to write this. Nothing was saved. Free disk space on the server, then try again.',
    )
  })

  it('fills a storage code’s missing message or hint from the contract copy', () => {
    expect(uploadFailureText(500, { code: 'storage_corrupt' })).toBe(
      'The database file is damaged and cannot be read. Restore a backup (Settings → Restore, or the restore runbook). Do not keep writing to this data folder.',
    )
  })

  it('keeps field errors, plain messages, the 413 copy and the fallback for other failures', () => {
    expect(uploadFailureText(422, { errors: { file: ['That file is empty.'] } })).toBe('That file is empty.')
    expect(uploadFailureText(500, { message: 'Something went wrong on this computer.' })).toBe('Something went wrong on this computer.')
    expect(uploadFailureText(413, { message: 'Too large.' })).toBe('Too big, 50 MB at most')
    expect(uploadFailureText(500, null)).toBe("Didn't upload")
    expect(uploadFailureText(500, {})).toBe("Didn't upload")
  })
})

describe('storage failure copy in all seven locales (DEV-119)', () => {
  const keys = ['pageFailed', 'boardFailed', 'boardOpenFailed', 'notSaved', 'notSavedYet'] as const

  function read(path: string): Record<string, unknown> {
    return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
  }

  it('carries every new save key in every locale, translated outside English', () => {
    const english = read(`${overlayRoot}/en/selfhosted.json`).save as Record<string, string>
    for (const code of locales) {
      const save = read(`${overlayRoot}/${code}/selfhosted.json`).save as Record<string, string>
      for (const key of keys) {
        expect(typeof save[key], `${code}: selfhosted.save.${key}`).toBe('string')
        expect(save[key]!.length, `${code}: selfhosted.save.${key}`).toBeGreaterThan(0)
        if (code !== 'en') expect(save[key], `${code}: selfhosted.save.${key}`).not.toBe(english[key])
      }
    }
  })

  it('keeps the notes status keys the page and whiteboard status labels reuse', () => {
    for (const code of locales) {
      const notes = read(`${exportedRoot}/${code}/notes.json`)
      for (const key of ['saving', 'saved', 'offlineKept', 'savedAsYouGo']) {
        expect(typeof notes[key], `${code}: notes.${key}`).toBe('string')
        expect((notes[key] as string).length, `${code}: notes.${key}`).toBeGreaterThan(0)
      }
    }
  })
})
