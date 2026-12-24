// Storage failures, in one place: which errno / SQLite codes mean the disk rather than the request, and how files are
// written so a failed write never leaves a half file behind or lets the caller report success.
import { closeSync, fsyncSync, mkdirSync, openSync, renameSync, statfsSync, unlinkSync, writeSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'

export type StorageCode = 'storage_full' | 'storage_denied' | 'storage_io' | 'storage_corrupt'

export interface StorageFailure {
  code: StorageCode
  status: number
  message: string
  hint: string
  retryable: boolean
}

const FAILURES: Record<StorageCode, Omit<StorageFailure, 'code'>> = {
  storage_full: {
    status: 507,
    message: 'There is no space left on the server to write this. Nothing was saved.',
    hint: 'Free disk space on the server, then try again.',
    retryable: true,
  },
  storage_denied: {
    status: 500,
    message: 'The server could not write to its data folder because permission was refused. Nothing was saved.',
    hint: 'Make the data directory writable by the user the server runs as, then try again.',
    retryable: false,
  },
  storage_io: {
    status: 500,
    message: 'The server could not read or write its data on disk. Nothing was saved.',
    hint: 'Check the disk and the data directory, then try again.',
    retryable: true,
  },
  storage_corrupt: {
    status: 500,
    message: 'The database file is damaged and cannot be read.',
    hint: 'Restore a backup (Settings → Restore, or the restore runbook). Do not keep writing to this data folder.',
    retryable: false,
  },
}

export function failureOf(code: StorageCode, message?: string): StorageFailure {
  return { code, ...FAILURES[code], ...(message ? { message } : {}) }
}

export function isStorageFailure(value: unknown): value is StorageFailure {
  return Boolean(value) && typeof value === 'object' && typeof (value as StorageFailure).code === 'string' && (value as StorageFailure).code in FAILURES
}

/** An error that already knows which storage failure it is (free-space preflight, integrity_check, etc.). */
export class StorageError extends Error {
  readonly failure: StorageFailure
  constructor(code: StorageCode, message?: string) {
    const failure = failureOf(code, message)
    super(failure.message)
    this.name = 'StorageError'
    this.failure = failure
  }
}

// SQLite primary result codes (errcode & 0xff).
const SQLITE_READONLY = 8
const SQLITE_IOERR = 10
const SQLITE_CORRUPT = 11
const SQLITE_FULL = 13
const SQLITE_CANTOPEN = 14
const SQLITE_NOTADB = 26

const BY_ERRNO: Record<string, StorageCode> = {
  ENOSPC: 'storage_full',
  EDQUOT: 'storage_full',
  EFBIG: 'storage_full',
  EACCES: 'storage_denied',
  EPERM: 'storage_denied',
  EROFS: 'storage_denied',
  EIO: 'storage_io',
  ENOTDIR: 'storage_io',
  EISDIR: 'storage_io',
  EEXIST: 'storage_io',
  EBUSY: 'storage_io',
  EMFILE: 'storage_io',
  ENFILE: 'storage_io',
  ENOENT: 'storage_io',
}

export function classifyStorageError(error: unknown): StorageFailure | null {
  if (!error || typeof error !== 'object') return null
  if (error instanceof StorageError) return error.failure
  const failure = (error as { failure?: unknown }).failure
  if (isStorageFailure(failure)) return failure
  const raw = error as { code?: unknown; errcode?: unknown; errstr?: unknown; message?: unknown }
  if (typeof raw.code === 'string' && raw.code in BY_ERRNO) return failureOf(BY_ERRNO[raw.code]!)
  if (raw.code === 'ERR_SQLITE_ERROR') {
    const primary = typeof raw.errcode === 'number' ? raw.errcode & 0xff : null
    const text = `${typeof raw.errstr === 'string' ? raw.errstr : ''} ${typeof raw.message === 'string' ? raw.message : ''}`.toLowerCase()
    if (primary === SQLITE_FULL) return failureOf('storage_full')
    if (primary === SQLITE_CORRUPT || primary === SQLITE_NOTADB) return failureOf('storage_corrupt')
    if (primary === SQLITE_READONLY) return failureOf('storage_denied')
    if (primary === SQLITE_IOERR || primary === SQLITE_CANTOPEN) return failureOf('storage_io')
    if (text.includes('not a database') || text.includes('malformed') || text.includes('corrupt')) return failureOf('storage_corrupt')
    if (text.includes('readonly') || text.includes('read-only')) return failureOf('storage_denied')
    if (text.includes('disk is full') || text.includes('database or disk is full')) return failureOf('storage_full')
    if (text.includes('disk i/o') || text.includes('unable to open')) return failureOf('storage_io')
  }
  return null
}

/**
 * Write a file in full or not at all: a sibling temp file, flushed, then renamed over the target. A failure removes the
 * temp file and rethrows the original error, so the caller can classify it and the target keeps its old contents (or
 * stays absent).
 */
export function writeFileAtomic(path: string, data: Uint8Array | string, opts: { mode?: number } = {}): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = join(dirname(path), `.${randomUUID()}.tmp`)
  const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : data
  let fd: number | null = null
  try {
    fd = openSync(tmp, 'w', opts.mode ?? 0o600)
    let offset = 0
    while (offset < bytes.length) offset += writeSync(fd, bytes, offset, bytes.length - offset)
    fsyncSync(fd)
    closeSync(fd)
    fd = null
    renameSync(tmp, path)
  } catch (error) {
    if (fd !== null) { try { closeSync(fd) } catch { /* already failing */ } }
    try { unlinkSync(tmp) } catch { /* nothing left to remove */ }
    throw error
  }
}

/** Free and total bytes on the volume holding `dir`, or null when the platform cannot say. */
export function spaceAt(dir: string): { free_bytes: number; total_bytes: number } | null {
  try {
    const stats = statfsSync(dir)
    const unit = Number(stats.bsize)
    if (!Number.isFinite(unit) || unit <= 0) return null
    const clamp = (n: number) => (Number.isFinite(n) && n > 0 ? Math.min(Number.MAX_SAFE_INTEGER, Math.round(n)) : 0)
    return { free_bytes: clamp(unit * Number(stats.bavail)), total_bytes: clamp(unit * Number(stats.blocks)) }
  } catch {
    return null
  }
}

/** Refuse a write that cannot fit while keeping a safety margin, before spending time on it. */
export function requireSpace(dir: string, bytes: number, margin = 16 * 1024 * 1024): void {
  const space = spaceAt(dir)
  if (!space) return
  if (space.free_bytes < bytes + margin) {
    throw new StorageError('storage_full', `There is not enough free space on the server for this (${Math.ceil(bytes / 1_048_576)} MB needed, ${Math.floor(space.free_bytes / 1_048_576)} MB free). Nothing was saved.`)
  }
}
