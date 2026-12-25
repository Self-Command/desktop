import { describe, expect, it } from 'vitest'
import { storageFailureOf, storageFailureText } from '../merged/app/companion/storage-error.ts'

describe('storage failures in the DEV-90 error contract', () => {
  it('reads the server message, hint and retryable flag from an ApiError response body', () => {
    const error = Object.assign(new Error('The server could not read or write its data on disk. Nothing was saved.'), {
      status: 500,
      data: {
        code: 'storage_io',
        message: 'The server could not read or write its data on disk. Nothing was saved.',
        hint: 'Check the disk and the data directory, then try again.',
        retryable: true,
      },
    })
    expect(storageFailureOf(error)).toEqual({
      code: 'storage_io',
      message: 'The server could not read or write its data on disk. Nothing was saved.',
      hint: 'Check the disk and the data directory, then try again.',
      retryable: true,
    })
    expect(storageFailureText(error)).toBe(
      'The server could not read or write its data on disk. Nothing was saved. Check the disk and the data directory, then try again.',
    )
  })

  it('recognises all four storage codes and keeps the server retryable flag', () => {
    for (const code of ['storage_full', 'storage_denied', 'storage_io', 'storage_corrupt']) {
      expect(storageFailureOf({ data: { code, message: `m-${code}`, hint: `h-${code}`, retryable: false } })).toEqual({
        code,
        message: `m-${code}`,
        hint: `h-${code}`,
        retryable: false,
      })
    }
  })

  it('accepts a bare response body and trims the strings it reads', () => {
    expect(storageFailureOf({ code: 'storage_full', message: '  Disk full.  ', hint: ' Free space. ' })).toEqual({
      code: 'storage_full',
      message: 'Disk full.',
      hint: 'Free space.',
      retryable: true,
    })
  })

  it('falls back to the contract copy when a known code omits its message, hint or retryable flag', () => {
    expect(storageFailureOf({ data: { code: 'storage_full', retryable: true } })).toEqual({
      code: 'storage_full',
      message: 'There is no space left on the server to write this. Nothing was saved.',
      hint: 'Free disk space on the server, then try again.',
      retryable: true,
    })
    expect(storageFailureOf({ data: { code: 'storage_denied', message: 'Blocked.', hint: '   ' } })).toEqual({
      code: 'storage_denied',
      message: 'Blocked.',
      hint: 'Make the data directory writable by the user the server runs as, then try again.',
      retryable: false,
    })
    expect(storageFailureOf({ data: { code: 'storage_io' } })).toEqual({
      code: 'storage_io',
      message: 'The server could not read or write its data on disk. Nothing was saved.',
      hint: 'Check the disk and the data directory, then try again.',
      retryable: true,
    })
    expect(storageFailureOf({ data: { code: 'storage_corrupt', message: 'Damaged.', hint: '' } })).toEqual({
      code: 'storage_corrupt',
      message: 'Damaged.',
      hint: 'Restore a backup (Settings → Restore, or the restore runbook). Do not keep writing to this data folder.',
      retryable: false,
    })
  })

  it('returns null for every other error so the caller keeps its existing copy', () => {
    expect(storageFailureOf({ data: { message: 'Something went wrong on this computer.' } })).toBeNull()
    expect(storageFailureOf({ data: { code: 'internal', message: 'Boom', hint: 'Try later', retryable: true } })).toBeNull()
    expect(storageFailureOf({ message: 'That provider is not available.', errors: { provider: ['nope'] } })).toBeNull()
    expect(storageFailureOf(Object.assign(new Error('network'), { status: 0, data: null }))).toBeNull()
    expect(storageFailureOf(new Error('boom'))).toBeNull()
    expect(storageFailureOf(null)).toBeNull()
    expect(storageFailureOf('plain text')).toBeNull()
    expect(storageFailureText({ data: { message: 'Not found.' } })).toBeNull()
  })
})
