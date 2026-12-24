// Streaming zip read/write for backup archives. Writing never holds a whole file (or the archive) in memory;
// extracting checks every entry name and enforces hard size ceilings before anything reaches the data root.
import { closeSync, fsyncSync, mkdirSync, openSync, readSync, statSync, writeSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'
import { Zip, ZipDeflate, ZipPassThrough, Unzip, UnzipInflate, UnzipPassThrough } from 'fflate'
import { classifyStorageError, StorageError } from '../../companion/merged/shell/src/api/storage.ts'
import { HttpError } from './errors.ts'
import { tick } from './util.ts'

const errorOf = (error: unknown): Error => {
  if (error instanceof Error) return error
  const storage = classifyStorageError(error)
  if (storage) return new StorageError(storage.code, storage.message)
  return new Error(String(error))
}

export class ArchiveError extends HttpError {
  constructor(message: string, code: 'invalid_archive' | 'integrity_failed' | 'archive_too_large' = 'invalid_archive') {
    super(code === 'archive_too_large' ? 413 : 422, code, message, { retryable: false })
  }
}

// Media and Office files are already compressed; deflating them again only burns CPU.
const STORE_ONLY = /\.(png|jpe?g|gif|webp|heic|heif|mp4|mov|webm|m4a|mp3|ogg|wav|pdf|zip|docx|pptx|xlsx)$/i
export const isAlreadyCompressed = (name: string): boolean => STORE_ONLY.test(name)

export class ZipWriter {
  private fd: number | null
  private readonly zip: Zip
  private failure: Error | null = null

  constructor(path: string) {
    this.fd = openSync(path, 'w', 0o600)
    const fd = this.fd
    this.zip = new Zip((err, chunk) => {
      if (err) { this.failure ??= err; return }
      if (!chunk || !chunk.length) return
      try {
        let offset = 0
        while (offset < chunk.length) offset += writeSync(fd, chunk, offset, chunk.length - offset)
      } catch (error) { this.failure ??= error as Error }
    })
  }

  private check(): void {
    if (this.failure) throw this.failure
  }

  addBuffer(name: string, data: Uint8Array, mtime: Date = new Date()): void {
    this.check()
    const file = new ZipDeflate(name, { level: 6 })
    file.mtime = mtime
    this.zip.add(file)
    file.push(data, true)
    this.check()
  }

  async addFile(entry: { name: string; source: string; size: number; mtime: Date; compress: boolean }, onBytes?: (bytes: number) => void | Promise<void>): Promise<void> {
    this.check()
    const file = entry.compress ? new ZipDeflate(entry.name, { level: 6 }) : new ZipPassThrough(entry.name)
    file.mtime = entry.mtime
    this.zip.add(file)
    if (entry.size === 0) {
      file.push(new Uint8Array(0), true)
      this.check()
      return
    }
    const fd = openSync(entry.source, 'r')
    try {
      const chunkSize = 512 * 1024
      const buffer = Buffer.allocUnsafe(Math.min(chunkSize, entry.size))
      let position = 0
      while (position < entry.size) {
        const read = readSync(fd, buffer, 0, Math.min(buffer.length, entry.size - position), position)
        if (read <= 0) break
        position += read
        // fflate's streaming zip consumes the chunk in push(); a copy keeps that independent of the reuse below.
        file.push(new Uint8Array(buffer.subarray(0, read)), false)
        this.check()
        if (onBytes) await onBytes(read)
        await tick()
      }
      file.push(new Uint8Array(0), true)
      this.check()
    } finally {
      closeSync(fd)
    }
  }

  finish(): void {
    if (this.fd === null) return
    const fd = this.fd
    this.fd = null
    try {
      this.zip.end()
      this.check()
      fsyncSync(fd)
    } finally {
      try { closeSync(fd) } catch { /* already closed */ }
    }
  }

  abort(): void {
    if (this.fd === null) return
    const fd = this.fd
    this.fd = null
    try { this.zip.end() } catch { /* best effort */ }
    try { closeSync(fd) } catch { /* already closed */ }
  }
}

const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/** A zip entry name that stays under the extraction folder and cannot reach anywhere else. */
export function safeEntryName(name: string): string | null {
  if (!name || name.length > 1024 || name.includes('\0') || name.includes('\\')) return null
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) return null
  const parts = name.split('/').filter((part) => part.length > 0)
  if (!parts.length) return null
  for (const part of parts) {
    if (part === '.' || part === '..' || part.length > 255) return null
    if (part.includes(':') || part.endsWith('.') || part.endsWith(' ') || WINDOWS_DEVICE.test(part)) return null
  }
  return parts.join('/')
}

export interface ExtractOptions {
  /** Which entry names belong in this kind of archive; anything else fails the extraction. */
  allowed(name: string): boolean
  maxBytes: number
  maxFileBytes?: number
  maxEntries?: number
  onProgress?: (compressedDone: number, compressedTotal: number, bytesDone: number, filesDone: number) => void
}

export interface ExtractResult {
  files: string[]
  bytes: number
}

/** Stream a zip from disk into `targetDir`; throws ArchiveError / StorageError and leaves cleanup to the caller. */
export async function extractZip(archivePath: string, targetDir: string, opts: ExtractOptions): Promise<ExtractResult> {
  const root = resolve(targetDir)
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const maxEntries = opts.maxEntries ?? 100_000
  const maxFileBytes = opts.maxFileBytes ?? opts.maxBytes
  const files: string[] = []
  const seen = new Set<string>()
  let bytes = 0
  let entries = 0
  let failure: Error | null = null
  let open: { fd: number; written: number } | null = null

  const reject = (error: Error) => { if (!failure) failure = error }

  const unzip = new Unzip()
  unzip.register(UnzipInflate)
  unzip.register(UnzipPassThrough)
  unzip.onfile = (file) => {
    if (failure) return
    if (file.name.endsWith('/')) return // directory entry
    entries += 1
    if (entries > maxEntries) return reject(new ArchiveError('The archive has too many entries.'))
    const name = safeEntryName(file.name)
    if (!name) return reject(new ArchiveError(`The archive has an unsafe entry name: ${JSON.stringify(file.name.slice(0, 120))}.`))
    if (!opts.allowed(name)) return reject(new ArchiveError(`The archive contains an entry a backup never has: ${JSON.stringify(name.slice(0, 120))}.`))
    if (seen.has(name)) return reject(new ArchiveError(`The archive lists ${JSON.stringify(name)} twice.`))
    seen.add(name)
    const target = resolve(root, ...name.split('/'))
    if (!target.startsWith(root + sep)) return reject(new ArchiveError(`The archive entry escapes the restore folder: ${JSON.stringify(file.name.slice(0, 120))}.`))
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 })
    let fd: number
    try {
      fd = openSync(target, 'w', 0o600)
    } catch (error) {
      return reject(errorOf(error))
    }
    const state = { fd, written: 0 }
    open = state
    file.ondata = (err, chunk, final) => {
      if (failure) return
      if (err) return reject(new ArchiveError('That file is not a readable backup archive.'))
      if (chunk && chunk.length) {
        state.written += chunk.length
        if (state.written > maxFileBytes || bytes + chunk.length > opts.maxBytes) {
          return reject(new ArchiveError('The archive expands beyond the allowed size.'))
        }
        try {
          let offset = 0
          while (offset < chunk.length) offset += writeSync(state.fd, chunk, offset, chunk.length - offset)
        } catch (error) {
          return reject(errorOf(error))
        }
        bytes += chunk.length
      }
      if (final) {
        try { closeSync(state.fd) } catch { /* closing after write */ }
        open = null
        files.push(name)
      }
    }
    file.start()
  }

  const fd = openSync(archivePath, 'r')
  try {
    const head = Buffer.alloc(4)
    if (readSync(fd, head, 0, 4, 0) < 4 || head.toString('latin1') !== 'PK\u0003\u0004') {
      throw new ArchiveError('That file is not a backup archive (not a zip).')
    }
    const size = statSync(archivePath).size
    const buffer = Buffer.allocUnsafe(512 * 1024)
    let position = 0
    while (position < size && !failure) {
      const read = readSync(fd, buffer, 0, Math.min(buffer.length, size - position), position)
      if (read <= 0) break
      position += read
      try {
        unzip.push(new Uint8Array(buffer.subarray(0, read)), false)
      } catch (error) {
        reject(error instanceof HttpError ? error : errorOf(error))
      }
      if (failure) break
      opts.onProgress?.(position, size, bytes, files.length)
      await tick()
    }
    if (!failure) {
      try { unzip.push(new Uint8Array(0), true) } catch { /* truncated central directory is caught by validation below */ }
    }
  } finally {
    if (open) { const state = open as { fd: number }; try { closeSync(state.fd) } catch { /* already closed */ } open = null }
    closeSync(fd)
  }
  if (failure) throw failure
  return { files, bytes }
}
