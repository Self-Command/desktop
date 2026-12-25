import { describe, expect, it } from 'vitest'
import { clearSaveFailure, saveFailureOf, setSaveFailure } from '../merged/app/companion/save-failure.ts'

describe('save failures per open item', () => {
  const failure = { code: 'storage_full', message: 'No space.', hint: 'Free some space.', retryable: true } as const

  it('keeps a failure per item until it is cleared', () => {
    setSaveFailure('page-1', failure)
    setSaveFailure('board-1', { ...failure, code: 'storage_corrupt', retryable: false })
    expect(saveFailureOf('page-1')).toEqual(failure)
    expect(saveFailureOf('board-1')?.code).toBe('storage_corrupt')
    expect(saveFailureOf('other')).toBeNull()
    expect(saveFailureOf(null)).toBeNull()
    expect(saveFailureOf(undefined)).toBeNull()
    clearSaveFailure('page-1')
    expect(saveFailureOf('page-1')).toBeNull()
    expect(saveFailureOf('board-1')?.code).toBe('storage_corrupt')
    clearSaveFailure('board-1')
  })
})
