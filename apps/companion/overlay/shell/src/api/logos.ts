// A course's own cover picture (`subjects.icon = "img:<28 hex>"`): uploaded as PNG, JPEG or WebP up to 2 MB,
// stored beside the other uploaded files and served only to a signed-in session or through an active share link.
import { randomBytes } from 'node:crypto'
import { createReadStream, existsSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { sniff } from './files.ts'
import { notFound, ok } from './respond.ts'
import { wire } from './rows.ts'
import { Invalid, UUID } from './rules.ts'
import { writeFileAtomic } from './storage.ts'
import type { Row, Store } from './store.ts'

export const LOGO_MAX_BYTES = 2 * 1024 * 1024
export const LOGO_ICON = /^img:([0-9a-f]{28})$/
const LOGO_MIMES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
const EXT_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }

export type Observe = (event: { kind: string; action: string; outcome: string; [key: string]: unknown }) => void

export interface LogoFile {
  path: string
  mime: string
}

export function logoFile(filesDir: string, id: string): LogoFile | null {
  if (!/^[0-9a-f]{28}$/.test(id)) return null
  for (const [ext, mime] of Object.entries(EXT_MIME)) {
    const path = join(filesDir, `logo-${id}.${ext}`)
    if (existsSync(path)) return { path, mime }
  }
  return null
}

export function logoResponse(file: LogoFile, extraHeaders: Record<string, string> = {}): Response {
  let size: number
  try { size = statSync(file.path).size } catch { return notFound('Not found.') }
  return new Response(Readable.toWeb(createReadStream(file.path)) as unknown as ReadableStream, {
    status: 200,
    headers: {
      'content-type': file.mime,
      'content-length': String(size),
      'cache-control': 'private, max-age=300',
      'x-content-type-options': 'nosniff',
      ...extraHeaders,
    },
  })
}

/** The bytes alone decide the type: SVG, GIF and anything else are refused before a file is written. */
export function logoKind(name: string, bytes: Buffer): { mime: string; extension: string } {
  if (bytes.length > LOGO_MAX_BYTES) throw new Invalid({ file: ['That picture is over the 2 MB limit. Pick a smaller one.'] })
  const kind = sniff(bytes, name)
  if (!kind || !(kind.mime in LOGO_MIMES)) throw new Invalid({ file: ['Pick a PNG, JPEG or WebP picture.'] })
  return { mime: kind.mime, extension: LOGO_MIMES[kind.mime]! }
}

export interface LogoDeps {
  filesDir: string
  observe?: Observe
}

export function logosApi(store: Store, deps: LogoDeps) {
  const filesDir = deps.filesDir
  const note: Observe = (event) => {
    try { deps.observe?.(event) } catch { /* logging must never fail the request */ }
  }

  function read(name: string): Response {
    const file = logoFile(filesDir, name)
    if (!file) {
      note({ kind: 'logo', action: 'read', outcome: 'error', reason: 'missing' })
      return notFound('Not found.')
    }
    const used = store.live('subjects').some((s) => s.icon === `img:${name}`)
    if (!used) {
      note({ kind: 'logo', action: 'read', outcome: 'error', reason: 'unused' })
      return notFound('Not found.')
    }
    note({ kind: 'logo', action: 'read', outcome: 'ok' })
    return logoResponse(file)
  }

  function save(subjectId: string, bytes: Buffer, kind: { mime: string; extension: string }): Response {
    if (!UUID.test(subjectId)) return notFound('Course not found.')
    const subject = store.get('subjects', subjectId)
    if (!subject) return notFound('Course not found.')
    const id = randomBytes(14).toString('hex')
    const path = join(filesDir, `logo-${id}.${kind.extension}`)
    writeFileAtomic(path, bytes)
    let saved: Row
    try {
      saved = store.put('subjects', { ...subject, icon: `img:${id}` })
    } catch (error) {
      try { unlinkSync(path) } catch { /* the row failure is the one to report */ }
      throw error
    }
    const old = String(subject.icon ?? '').match(LOGO_ICON)
    if (old && old[1] !== id) {
      const stillUsed = store.live('subjects').some((s) => s.id !== subjectId && s.icon === `img:${old[1]}`)
      if (!stillUsed) {
        for (const ext of Object.keys(EXT_MIME)) {
          try { unlinkSync(join(filesDir, `logo-${old[1]}.${ext}`)) } catch { /* already gone */ }
        }
      }
    }
    note({ kind: 'logo', action: 'upload', outcome: 'ok', mime: kind.mime, size: bytes.length })
    return ok(wire('subjects', saved), 200)
  }

  return { read, save }
}
