/**
 * Storage failures reported by the host in the DEV-90 error contract
 * (`{ code, message, hint, retryable }`, HTTP 507 or 500). The server's
 * message says what was not saved and its hint says how to recover, so write
 * paths show both instead of the generic "check the connection" copy.
 * Any other error returns null and the caller keeps its existing copy.
 */
export type StorageCode = 'storage_full' | 'storage_denied' | 'storage_io' | 'storage_corrupt'

export interface StorageFailureInfo {
  code: StorageCode
  message: string
  hint: string
  retryable: boolean
}

// Shown only when a response names the code but omits its message, hint or retryable flag; mirrors the host's contract copy.
const FALLBACK: Record<StorageCode, { message: string; hint: string; retryable: boolean }> = {
  storage_full: {
    message: 'There is no space left on the server to write this. Nothing was saved.',
    hint: 'Free disk space on the server, then try again.',
    retryable: true,
  },
  storage_denied: {
    message: 'The server could not write to its data folder because permission was refused. Nothing was saved.',
    hint: 'Make the data directory writable by the user the server runs as, then try again.',
    retryable: false,
  },
  storage_io: {
    message: 'The server could not read or write its data on disk. Nothing was saved.',
    hint: 'Check the disk and the data directory, then try again.',
    retryable: true,
  },
  storage_corrupt: {
    message: 'The database file is damaged and cannot be read.',
    hint: 'Restore a backup (Settings → Restore, or the restore runbook). Do not keep writing to this data folder.',
    retryable: false,
  },
}

function isStorageCode(value: unknown): value is StorageCode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(FALLBACK, value)
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** The failed request's response body: `ApiError.data`, or the error itself when it already is the body. */
function bodyOf(error: unknown): Record<string, unknown> | null {
  if (!error || typeof error !== 'object') return null
  const data = (error as { data?: unknown }).data
  if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>
  return error as Record<string, unknown>
}

/** The contract fields of a storage failure, or null for every other error. */
export function storageFailureOf(error: unknown): StorageFailureInfo | null {
  const body = bodyOf(error)
  if (!body || !isStorageCode(body.code)) return null
  const fallback = FALLBACK[body.code]
  return {
    code: body.code,
    message: text(body.message) ?? fallback.message,
    hint: text(body.hint) ?? fallback.hint,
    retryable: typeof body.retryable === 'boolean' ? body.retryable : fallback.retryable,
  }
}

/** The server's message and recovery hint as one toast body line, or null when the error is not a storage failure. */
export function storageFailureText(error: unknown): string | null {
  const failure = storageFailureOf(error)
  return failure ? `${failure.message} ${failure.hint}` : null
}
