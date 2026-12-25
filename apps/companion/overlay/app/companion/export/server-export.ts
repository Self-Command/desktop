/**
 * The host's server-side exports: the offline single-file course page
 * (`/api/companion/export/course-offline.html`, DEV-104) and the calendar
 * `.ics` file (`/api/companion/export/calendar.ics`, DEV-105).
 *
 * Both endpoints need the bearer token, so the SPA fetches them and saves the
 * Blob itself (`use-server-export.ts`), and a failure arrives as JSON
 * `{code, message, hint?, retryable}`. This module is the pure half: paths,
 * the authoritative `filename*` from Content-Disposition, and the error shape.
 */

export type ServerExportKind = 'offline' | 'calendar'

export const SERVER_EXPORT_PATHS: Record<ServerExportKind, string> = {
  offline: '/companion/export/course-offline.html',
  calendar: '/companion/export/calendar.ics',
}

/** The content type each export must come back as; anything else is a failure, not a file. */
export const SERVER_EXPORT_TYPES: Record<ServerExportKind, string> = {
  offline: 'text/html',
  calendar: 'text/calendar',
}

/** A 200 that is not the export (an empty body, or an HTML error page): never saved as the file. */
export const BAD_EXPORT_RESPONSE = 'bad_response'

export function serverExportPath(kind: ServerExportKind, subjectId?: string | null): string {
  const path = SERVER_EXPORT_PATHS[kind]
  const id = subjectId?.trim()
  return id ? `${path}?subject_id=${encodeURIComponent(id)}` : path
}

export interface ServerExportErrorBody {
  code?: unknown
  message?: unknown
  hint?: unknown
  retryable?: unknown
}

/** `{code, message, hint?, retryable}` from the host (DEV-90 shape), or a local failure (`status` 0). */
export class ServerExportError extends Error {
  readonly status: number
  readonly code: string
  readonly hint: string | null
  readonly retryable: boolean

  constructor(status: number, body: ServerExportErrorBody | null, fallback = '') {
    const message = typeof body?.message === 'string' && body.message.trim() ? body.message.trim() : fallback
    super(message)
    this.name = 'ServerExportError'
    this.status = status
    this.code = typeof body?.code === 'string' ? body.code : ''
    this.hint = typeof body?.hint === 'string' && body.hint.trim() ? body.hint.trim() : null
    this.retryable = typeof body?.retryable === 'boolean' ? body.retryable : status === 0 || status >= 500
  }
}

/** Turn whatever a failed fetch threw into the host's error shape (a non-JSON body keeps the status). */
export function serverExportError(status: number, body: unknown, fallback = ''): ServerExportError {
  const shape = body && typeof body === 'object' ? (body as ServerExportErrorBody) : null
  return new ServerExportError(status, shape, fallback)
}

const CONTROL_OR_SEPARATOR = /[\u0000-\u001f\u007f\\/]/g

function cleanFilename(name: string): string {
  return name.replace(CONTROL_OR_SEPARATOR, '-').trim()
}

/**
 * The saved filename from `Content-Disposition`. `filename*` (RFC 5987,
 * UTF-8) is authoritative; the ASCII `filename` is the fallback; the caller's
 * name is the last resort when the header is missing or malformed.
 */
export function filenameFromDisposition(header: string | null | undefined, fallback: string): string {
  const value = header ?? ''
  const star = /filename\*\s*=\s*([^;]+)/i.exec(value)
  if (star?.[1]) {
    // charset'language'percent-encoded-value — the charset and language tags are optional.
    const raw = star[1].trim().replace(/^"|"$/g, '').replace(/^[^']*'[^']*'/, '')
    try {
      const decoded = cleanFilename(decodeURIComponent(raw))
      if (decoded) return decoded
    } catch {
      // Malformed percent-encoding: the ASCII filename below is still readable.
    }
  }
  const quoted = /filename\s*=\s*"([^"]*)"/i.exec(value)
  const bare = quoted?.[1] ?? /filename\s*=\s*([^;]+)/i.exec(value)?.[1]
  const name = bare ? cleanFilename(bare.trim().replace(/^"|"$/g, '')) : ''
  return name || fallback
}
