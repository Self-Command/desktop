// Folder zip uploads: inspect every central-directory entry before unpacking anything, then write only the readable
// source files under an imports folder, one entry at a time, bounded while inflating. A single unsafe entry rejects
// the whole archive.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, resolve, sep } from 'node:path'
import { Inflate } from 'fflate'
import { SKIP_FILE, SOURCE_EXTS } from '@bilimind/engine/course'
import { Invalid } from '../rules.ts'

export const MAX_FOLDER_ZIP_BYTES = 50 * 1024 * 1024
export const MAX_FOLDER_FILES = 500
export const MAX_FOLDER_DEPTH = 4
export const MAX_ZIP_ENTRIES = 2_000
export const MAX_FOLDER_UNCOMPRESSED = 200 * 1024 * 1024
export const MAX_FOLDER_ENTRY_UNCOMPRESSED = 64 * 1024 * 1024

const MAX_RATIO = 100
const RATIO_FLOOR = 1024 * 1024
const TOTAL_RATIO_FLOOR = 8 * 1024 * 1024
const INFLATE_CHUNK = 64 * 1024
const ZIP_SIGNATURE = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05 || b[2] === 0x07)
const BAD_CHARS = /[\x00-\x1f\x7f:*?"<>|]/
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i
const SKIP_DIR = new Set(['node_modules', 'bilimind-out', 'crew', '.codebuddy', '.workbuddy', '.vscode', '__pycache__'])
const UTF8 = new TextDecoder('utf-8', { fatal: true })
const UNREADABLE = 'That .zip is damaged or not a readable archive.'

export interface ExtractedFolder {
  /** Files written, with their original relative paths. */
  entries: { path: string; bytes: number }[]
  /** File entries present but not extracted (ignored or unsupported type). */
  ignored: number
  bytes: number
}

export interface FolderZipFailure {
  code: string
  message: string
}

function fail(code: string, message: string): never {
  throw new Invalid({ file: [message] }, code)
}

/** Export the failure shape without throwing, for logging a rejected upload. */
export function failureOf(error: unknown): FolderZipFailure {
  if (error instanceof Invalid) return { code: error.code ?? 'corrupt', message: error.message }
  return { code: 'corrupt', message: UNREADABLE }
}

interface SafePath {
  path: string
  segments: string[]
  depth: number
}

function safePath(raw: string): SafePath {
  if (!raw) fail('path_traversal', 'The .zip contains an empty file name.')
  const normalized = raw.replace(/\\/g, '/')
  if (normalized.startsWith('/')) fail('path_traversal', 'The .zip contains an absolute path.')
  if (/^[A-Za-z]:/.test(normalized)) fail('path_traversal', 'The .zip contains a drive-letter path.')
  const body = normalized.endsWith('/') ? normalized.slice(0, -1) : normalized
  if (!body) fail('path_traversal', 'The .zip contains an empty file name.')
  const segments = body.split('/')
  if (segments.some((part) => part === '')) fail('path_traversal', 'The .zip contains an empty path segment.')
  if (segments.some((part) => part === '.' || part === '..')) fail('path_traversal', 'The .zip contains a path that escapes the folder (..).')
  for (const part of segments) {
    if (BAD_CHARS.test(part)) fail('path_traversal', 'The .zip contains a file name with unsupported characters.')
    if (part.endsWith('.') || part.endsWith(' ')) fail('path_traversal', 'The .zip contains a file name ending in a dot or space.')
    if (part.length > 255) fail('path_traversal', 'The .zip contains a path segment longer than 255 characters.')
    if (WINDOWS_RESERVED.test(part)) fail('path_traversal', 'The .zip contains a reserved file name.')
  }
  const path = segments.join('/')
  if (path.length > 800) fail('path_traversal', 'The .zip contains a path that is too long.')
  return { path, segments, depth: segments.length - 1 }
}

function ignored(segments: string[], isDir: boolean): boolean {
  if (segments[0] === '__MACOSX') return true
  if (segments.some((part) => part.startsWith('.'))) return true
  if (isDir) return false
  if (segments.slice(0, -1).some((part) => SKIP_DIR.has(part))) return true
  const name = segments[segments.length - 1]!
  return SKIP_FILE.test(name)
}

function decodeName(raw: Uint8Array, flags: number): string {
  if (flags & 0x800) {
    try { return UTF8.decode(raw) } catch { fail('corrupt', 'The .zip contains a file name that is not valid UTF-8.') }
  }
  try { return UTF8.decode(raw) } catch { return Buffer.from(raw).toString('latin1') }
}

interface Entry {
  path: string
  segments: string[]
  depth: number
  isDir: boolean
  method: number
  compSize: number
  uncompSize: number
  dataStart: number
}

/** The deflate stream of one entry, stopping as soon as it produces more bytes than the central directory declared. */
function inflateBounded(compressed: Uint8Array, expected: number): Uint8Array {
  const chunks: Uint8Array[] = []
  let total = 0
  let overflow = false
  const inflate = new Inflate((chunk) => {
    if (overflow) return
    total += chunk.byteLength
    if (total > expected) { overflow = true; return }
    chunks.push(chunk)
  })
  try {
    if (!compressed.byteLength) inflate.push(new Uint8Array(0), true)
    for (let off = 0; off < compressed.byteLength && !overflow; off += INFLATE_CHUNK) {
      const end = Math.min(compressed.byteLength, off + INFLATE_CHUNK)
      inflate.push(compressed.subarray(off, end), end === compressed.byteLength)
    }
  } catch {
    fail('corrupt', UNREADABLE)
  }
  if (overflow) fail('zip_bomb', 'The .zip expands beyond its declared size (possible zip bomb).')
  const out = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.byteLength }
  return out
}

function readEntries(bytes: Uint8Array): { files: Entry[]; ordered: Entry[]; declared: number; compressed: number } {
  const len = bytes.byteLength
  if (len < 22 || !ZIP_SIGNATURE(bytes)) fail('not_zip', 'That file is not a .zip archive.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = (at: number) => view.getUint16(at, true)
  const u32 = (at: number) => view.getUint32(at, true)

  let eocd = -1
  const stop = Math.max(0, len - 22 - 65535)
  for (let at = len - 22; at >= stop; at--) {
    if (u32(at) === 0x06054b50) { eocd = at; break }
  }
  if (eocd < 0) fail('not_zip', 'That file is not a readable .zip archive.')
  const disk = u16(eocd + 4)
  const cdDisk = u16(eocd + 6)
  const onDisk = u16(eocd + 8)
  const count = u16(eocd + 10)
  const cdSize = u32(eocd + 12)
  const cdOffset = u32(eocd + 16)
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) fail('unsupported_archive', 'ZIP64 archives are not supported for folder uploads.')
  if (disk !== 0 || cdDisk !== 0 || onDisk !== count) fail('corrupt', 'Multi-part .zip archives are not supported.')
  if (count === 0) fail('empty', 'That .zip is empty.')
  if (count > MAX_ZIP_ENTRIES) fail('too_many_entries', `That .zip has more than ${MAX_ZIP_ENTRIES} entries.`)
  if (cdOffset + cdSize > len) fail('corrupt', UNREADABLE)

  const ordered: Entry[] = []
  const seen = new Set<string>()
  let cursor = cdOffset
  let declared = 0
  let compressed = 0
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > len) fail('corrupt', UNREADABLE)
    if (u32(cursor) !== 0x02014b50) fail('corrupt', UNREADABLE)
    const flags = u16(cursor + 8)
    const method = u16(cursor + 10)
    const compSize = u32(cursor + 20)
    const uncompSize = u32(cursor + 24)
    const nameLen = u16(cursor + 28)
    const extraLen = u16(cursor + 30)
    const commentLen = u16(cursor + 32)
    const diskStart = u16(cursor + 34)
    const externalAttr = u32(cursor + 38)
    const localOffset = u32(cursor + 42)
    const end = cursor + 46 + nameLen + extraLen + commentLen
    if (end > len) fail('corrupt', UNREADABLE)
    const raw = decodeName(bytes.subarray(cursor + 46, cursor + 46 + nameLen), flags)
    cursor = end

    if ((flags & 0x1) !== 0 || (flags & 0x40) !== 0) fail('encrypted', 'Password-protected .zip files are not supported. Remove the password and upload again.')
    if (diskStart !== 0) fail('corrupt', 'Multi-part .zip archives are not supported.')
    if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOffset === 0xffffffff) fail('unsupported_archive', 'ZIP64 archives are not supported for folder uploads.')

    const unixMode = (externalAttr >>> 16) & 0xffff
    const fileType = unixMode & 0xf000
    if (fileType === 0xa000) fail('symlink', 'The .zip contains a symbolic link, which is not allowed.')
    if (fileType !== 0 && fileType !== 0x4000 && fileType !== 0x8000) fail('unsupported_entry', 'The .zip contains a special file, which is not allowed.')
    const isDir = raw.endsWith('/') || fileType === 0x4000 || (fileType === 0 && (externalAttr & 0x10) !== 0)
    const info = safePath(raw)
    if (method !== 0 && method !== 8) fail('unsupported_compression', 'That .zip uses a compression method that is not supported.')

    const key = info.path.toLowerCase()
    if (seen.has(key)) fail('duplicate_path', `The .zip has more than one entry at ${info.path}.`)
    seen.add(key)

    if (uncompSize > MAX_FOLDER_ENTRY_UNCOMPRESSED) fail('too_large', 'A file in that .zip is larger than 64 MB after unpacking.')
    declared += uncompSize
    compressed += compSize
    if (declared > MAX_FOLDER_UNCOMPRESSED) fail('too_large', 'That .zip unpacks to more than 200 MB.')
    if (uncompSize > RATIO_FLOOR && uncompSize > MAX_RATIO * Math.max(compSize, 1)) fail('zip_bomb', 'That .zip has an unusually high compression ratio (possible zip bomb).')

    if (localOffset + 30 > len) fail('corrupt', UNREADABLE)
    if (u32(localOffset) !== 0x04034b50) fail('corrupt', UNREADABLE)
    const localName = u16(localOffset + 26)
    const localExtra = u16(localOffset + 28)
    const dataStart = localOffset + 30 + localName + localExtra
    if (dataStart + compSize > len) fail('corrupt', UNREADABLE)

    ordered.push({ path: info.path, segments: info.segments, depth: info.depth, isDir, method, compSize, uncompSize, dataStart })
  }

  // A file cannot also be a directory another entry lives under.
  const filePaths = new Set(ordered.filter((e) => !e.isDir).map((e) => e.path.toLowerCase()))
  for (const entry of ordered) {
    for (let i = 1; i < entry.segments.length; i++) {
      if (filePaths.has(entry.segments.slice(0, i).join('/').toLowerCase())) fail('duplicate_path', `The .zip uses ${entry.path} both as a file and as a folder.`)
    }
  }
  if (declared > TOTAL_RATIO_FLOOR && declared > MAX_RATIO * Math.max(compressed, 1)) fail('zip_bomb', 'That .zip has an unusually high compression ratio (possible zip bomb).')

  const files: Entry[] = []
  let nonIgnored = 0
  for (const entry of ordered) {
    if (entry.isDir) continue
    if (ignored(entry.segments, false)) continue
    nonIgnored++
    if (nonIgnored > MAX_FOLDER_FILES) fail('too_many_files', `That .zip has more than ${MAX_FOLDER_FILES} files.`)
    if (entry.depth > MAX_FOLDER_DEPTH) fail('too_deep', `The folder is nested more than ${MAX_FOLDER_DEPTH} levels deep (${entry.path}).`)
    if (SOURCE_EXTS.has(extname(entry.segments[entry.segments.length - 1]!).toLowerCase())) files.push(entry)
  }
  if (!files.length) fail('empty', 'No readable files in that folder. PDF, PPTX, DOCX, Markdown, TXT or HTML files work.')
  return { files, ordered, declared, compressed }
}

/** Validate a folder zip and write its readable source files under `destDir` (existing paths preserved). */
export function extractFolderZip(bytes: Uint8Array, destDir: string): ExtractedFolder {
  const { files, ordered } = readEntries(bytes)
  const root = resolve(destDir)
  const inside = (candidate: string) => candidate === root || candidate.startsWith(root + sep)
  const fileCount = ordered.filter((e) => !e.isDir).length
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const entries: { path: string; bytes: number }[] = []
  let total = 0
  try {
    for (const entry of files) {
      if (entry.uncompSize > MAX_FOLDER_UNCOMPRESSED - total) fail('too_large', 'That .zip unpacks to more than 200 MB.')
      const data = entry.method === 0
        ? (() => {
          if (entry.compSize !== entry.uncompSize) fail('corrupt', UNREADABLE)
          return bytes.subarray(entry.dataStart, entry.dataStart + entry.compSize)
        })()
        : inflateBounded(bytes.subarray(entry.dataStart, entry.dataStart + entry.compSize), entry.uncompSize)
      if (data.byteLength !== entry.uncompSize) fail('corrupt', UNREADABLE)
      const dest = resolve(root, ...entry.segments)
      if (!inside(dest)) fail('path_traversal', 'The .zip contains a path outside the folder.')
      mkdirSync(dirname(dest), { recursive: true, mode: 0o700 })
      writeFileSync(dest, data, { mode: 0o600 })
      total += data.byteLength
      entries.push({ path: entry.path, bytes: data.byteLength })
    }
  } catch (error) {
    try { rmSync(root, { recursive: true, force: true }) } catch { /* best effort */ }
    throw error
  }
  return { entries, ignored: fileCount - entries.length, bytes: total }
}

export const folderFileName = (name: string): string => basename(name).replace(/\.zip$/i, '') || 'folder'
