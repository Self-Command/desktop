// The JSON error envelope the host's own routes (/api/data/*) and CLI exits use, and that job failures carry:
// { code, message, hint?, retryable, errors? }. Storage errors from the shared API already arrive in this shape.
import { classifyStorageError, type StorageFailure } from '../../companion/merged/shell/src/api/storage.ts'

export interface ErrorBody {
  code: string
  message: string
  hint?: string
  retryable: boolean
  errors?: Record<string, string[]>
}

export class HttpError extends Error {
  readonly status: number
  readonly code: string
  readonly hint?: string
  readonly retryable: boolean
  readonly errors?: Record<string, string[]>

  constructor(status: number, code: string, message: string, opts: { hint?: string; retryable?: boolean; errors?: Record<string, string[]> } = {}) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
    this.hint = opts.hint
    this.retryable = opts.retryable ?? false
    this.errors = opts.errors
  }

  body(): ErrorBody {
    return {
      code: this.code,
      message: this.message,
      ...(this.hint ? { hint: this.hint } : {}),
      retryable: this.retryable,
      ...(this.errors ? { errors: this.errors } : {}),
    }
  }
}

export function storageBody(failure: StorageFailure): ErrorBody {
  return { code: failure.code, message: failure.message, hint: failure.hint, retryable: failure.retryable }
}

// Domain errors thrown by the store's migration runner carry their own code and hint.
const CODED = new Set(['schema_newer', 'migration_failed'])

export function errorBodyOf(error: unknown): ErrorBody {
  if (error instanceof HttpError) return error.body()
  const storage = classifyStorageError(error)
  if (storage) return storageBody(storage)
  if (error && typeof error === 'object') {
    const coded = error as { code?: unknown; hint?: unknown; message?: unknown; retryable?: unknown }
    if (typeof coded.code === 'string' && CODED.has(coded.code) && typeof coded.message === 'string') {
      return {
        code: coded.code,
        message: coded.message,
        ...(typeof coded.hint === 'string' ? { hint: coded.hint } : {}),
        retryable: coded.retryable === true,
      }
    }
  }
  return { code: 'internal', message: 'Something went wrong on this computer.', retryable: true }
}

export function statusOf(error: unknown, body: ErrorBody = errorBodyOf(error)): number {
  if (error instanceof HttpError) return error.status
  const storage = classifyStorageError(error)
  if (storage) return storage.status
  if (body.code === 'schema_newer') return 422
  return 500
}

export function toHttpFailure(error: unknown): { status: number; body: ErrorBody } {
  const body = errorBodyOf(error)
  return { status: statusOf(error, body), body }
}
