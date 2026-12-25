/**
 * Downloads of the host's server-side exports (`/api/companion/export/*`).
 *
 * They need the bearer token, so they cannot be plain links: fetch carries the
 * header, the body comes back as a Blob, and only a complete, correctly typed
 * response is handed to `platform.saveFile`. A 401 clears the session and sends
 * the learner to sign in again, as `downloadBackup` does for `/api/data/*`.
 */
import { AUTH_COOKIE, authCookieOptions } from '~/composables/useApi'
import {
  BAD_EXPORT_RESPONSE,
  SERVER_EXPORT_TYPES,
  ServerExportError,
  filenameFromDisposition,
  serverExportPath,
  serverExportError,
  type ServerExportKind,
} from './server-export'

export interface ServerExportFile {
  blob: Blob
  name: string
}

export function useServerExport() {
  const api = useApi()
  const auth = useAuth()
  const route = useRoute()
  const token = useCookie<string | null>(AUTH_COOKIE, authCookieOptions())

  async function download(kind: ServerExportKind, subjectId: string | undefined, fallbackName: string): Promise<ServerExportFile> {
    const value = token.value
    let response: Response
    try {
      response = await fetch(api.url(serverExportPath(kind, subjectId)), {
        method: 'GET',
        headers: value ? { Authorization: `Bearer ${value}` } : undefined,
        cache: 'no-store',
      })
    } catch {
      throw new ServerExportError(0, null)
    }

    if (response.status === 401) {
      auth.clear()
      await navigateTo({ path: '/login', query: { next: route.fullPath } })
      throw new ServerExportError(401, null)
    }

    if (!response.ok) {
      let body: unknown = null
      try {
        body = await response.json()
      } catch {
        body = null
      }
      throw serverExportError(response.status, body)
    }

    const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
    if (!contentType.startsWith(SERVER_EXPORT_TYPES[kind])) {
      throw new ServerExportError(response.status, { code: BAD_EXPORT_RESPONSE })
    }

    let blob: Blob
    try {
      blob = await response.blob()
    } catch {
      throw new ServerExportError(0, null)
    }
    if (!blob.size) throw new ServerExportError(response.status, { code: BAD_EXPORT_RESPONSE })

    return { blob, name: filenameFromDisposition(response.headers.get('content-disposition'), fallbackName) }
  }

  return {
    offlineCourse(subjectId: string, fallbackName: string): Promise<ServerExportFile> {
      return download('offline', subjectId, fallbackName)
    },

    /** One course when `subjectId` is given; every course (and unassigned rows) when omitted. */
    calendar(subjectId: string | undefined, fallbackName: string): Promise<ServerExportFile> {
      return download('calendar', subjectId, fallbackName)
    },
  }
}
