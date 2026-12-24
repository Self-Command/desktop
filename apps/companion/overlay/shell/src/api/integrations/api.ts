// The third-party integration routes: Classroom status/connect/sync, YouTube playlist import, MCP connections and
// manual Sync now. Network calls run outside the store transaction; the routes that only touch local rows answer
// inside the handler's transaction. Every failure carries the shared vocabulary from `errors.ts`.
import { publicFetch } from '../ask/public-fetch.ts'
import { deleteRow, wire } from '../rows.ts'
// `Invalid` is rethrown so the handler's standard 422 `{ message, errors }` shape answers bad field values.
import { Invalid, UUID } from '../rules.ts'
import { empty, message, ok } from '../respond.ts'
import { wireTime, type Row, type Store } from '../store.ts'
import { classroomConnect, classroomNotConfigured, classroomStatus, syncClassroom, type ClassroomSource } from './classroom.ts'
import { disconnectMcp, mcpConnections } from './connections.ts'
import { classifyFailure, failureResponse, IntegrationError } from './errors.ts'
import { importYouTubePlaylist } from './youtube.ts'

export interface IntegrationOptions {
  /** Optional YouTube Data API v3 key (`BILIMIND_YOUTUBE_API_KEY`). Absent: playlist import says 503. */
  youtubeApiKey?: string
  /** Optional Classroom source. This build ships no Google OAuth client, so production reports `available:false`. */
  classroom?: ClassroomSource
  /** Tests only: stand in for the SSRF-guarded fetcher. */
  fetch?: typeof fetch
  /** Tests only: a virtual clock. */
  now?: () => number
  /** Tests only: shorten upstream timeouts. */
  timeoutMs?: number
}

export interface IntegrationNotice {
  kind: string
  action: string
  outcome: string
  [key: string]: unknown
}

export interface IntegrationsApi {
  /** Routes that await an upstream call, run before the handler's synchronous transaction. */
  early(req: Request, method: string, path: string): Promise<Response | null>
  /** Local-only routes, run inside the handler's transaction. Null when the path is not ours. */
  answer(method: string, path: string, params: URLSearchParams, input: Record<string, unknown>, origin: string): Response | null
}

export function integrationsApi(store: Store, options: IntegrationOptions & { observe?: (event: IntegrationNotice) => void } = {}): IntegrationsApi {
  const observe = options.observe ?? (() => undefined)
  const now = options.now ?? (() => Date.now())
  const fetchImpl = options.fetch ?? publicFetch
  const source = options.classroom
  const syncing = new Set<string>()

  const note = (event: IntegrationNotice) => {
    try { observe(event) } catch { /* logging must never fail the request */ }
  }

  function markError(row: Row, error: IntegrationError): void {
    try {
      store.tx(() => {
        const current = store.get('connections', row.id)
        if (!current) return
        store.put('connections', {
          ...current,
          status: 'error',
          error: error.message.slice(0, 2000),
          meta: {
            ...(current.meta && typeof current.meta === 'object' ? current.meta : {}),
            last_error_code: error.code,
            last_error_at: wireTime(now()),
          },
        })
      })
    } catch { /* recording the failure must not hide the original error */ }
  }

  async function syncFor(row: Row, action: 'classroom.sync' | 'connections.sync'): Promise<Response> {
    const started = Date.now()
    const kind = typeof row.kind === 'string' ? row.kind : 'unknown'
    const fail = (error: IntegrationError): Response => {
      note({ kind: 'integrations', action, outcome: 'error', connection_kind: kind, code: error.code, duration_ms: Date.now() - started })
      return failureResponse(error)
    }

    if (syncing.has(row.id)) {
      return fail(new IntegrationError('sync_in_progress', 'A sync is already running for this connection. Try again in a moment.'))
    }
    if (kind === 'ics') {
      // Calendar links are DEV-89's ingest route; this endpoint never touches them.
      return fail(new IntegrationError('unsupported', 'Calendar links are refreshed by importing the calendar link again.'))
    }
    if (kind !== 'classroom') {
      if (kind === 'moodle') {
        const error = new IntegrationError('not_configured', 'Moodle sign-in is not set up on this instance. Connect Moodle again when it is available.')
        markError(row, error)
        return fail(error)
      }
      return fail(new IntegrationError('unsupported', 'This kind of connection does not sync.'))
    }
    if (!source) {
      const error = classroomNotConfigured()
      markError(row, error)
      return fail(error)
    }

    syncing.add(row.id)
    try {
      const result = await syncClassroom(store, row, source, { now, ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}) })
      note({
        kind: 'integrations', action, outcome: 'ok', connection_kind: kind,
        courses: result.courses, deadlines: result.deadlines, moved: result.moved,
        duration_ms: Date.now() - started,
      })
      return ok({
        connection: wire('connections', result.connection),
        courses: result.courses,
        deadlines: result.deadlines,
        moved: result.moved,
      })
    } catch (error) {
      // Source failures are already mapped; anything else is our own bug and belongs in the 500 path.
      if (error instanceof IntegrationError) return fail(error)
      throw error
    } finally {
      syncing.delete(row.id)
    }
  }

  async function importYouTube(req: Request): Promise<Response> {
    const started = Date.now()
    let input: Record<string, unknown>
    try {
      const text = await req.text()
      const parsed = text ? JSON.parse(text) : {}
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object')
      input = parsed as Record<string, unknown>
    } catch {
      note({ kind: 'integrations', action: 'youtube.import', outcome: 'blocked', code: 'invalid_url', duration_ms: Date.now() - started })
      return failureResponse(new IntegrationError('invalid_url', 'That request could not be read.', { errors: { url: ['That request could not be read.'] } }))
    }
    try {
      const result = await importYouTubePlaylist(store, input, {
        ...(options.youtubeApiKey ? { apiKey: options.youtubeApiKey } : {}),
        fetch: fetchImpl,
        ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      })
      note({
        kind: 'integrations', action: 'youtube.import', outcome: 'ok',
        items: result.items.length, created: result.created, updated: result.updated, unchanged: result.unchanged,
        duration_ms: Date.now() - started,
      })
      return ok(result)
    } catch (error) {
      if (error instanceof Invalid) {
        note({ kind: 'integrations', action: 'youtube.import', outcome: 'blocked', code: 'invalid_input', duration_ms: Date.now() - started })
        throw error
      }
      const failure = classifyFailure(error, 'YouTube did not answer. Try again in a minute.')
      const refused = failure.code === 'invalid_url' || failure.code === 'refused' || failure.code === 'not_found'
      note({ kind: 'integrations', action: 'youtube.import', outcome: refused ? 'blocked' : 'error', code: failure.code, duration_ms: Date.now() - started })
      return failureResponse(failure)
    }
  }

  async function syncForConnection(action: 'classroom.sync' | 'connections.sync', id?: string): Promise<Response> {
    if (id !== undefined) {
      const row = UUID.test(id) ? store.get('connections', id) : null
      if (!row) {
        const error = new IntegrationError('not_found', 'Connection not found.')
        note({ kind: 'integrations', action, outcome: 'error', code: error.code })
        return failureResponse(error)
      }
      return syncFor(row, action)
    }
    const row = store.live('connections').find((candidate) => candidate.kind === 'classroom') ?? null
    if (!row) {
      const error = new IntegrationError('not_connected', 'Google Classroom is not connected. Connect it first.')
      note({ kind: 'integrations', action, outcome: 'error', connection_kind: 'classroom', code: error.code })
      return failureResponse(error)
    }
    return syncFor(row, action)
  }

  /** `DELETE /companion/connections/:id` for a Classroom connection: best-effort revoke, then remove the row. */
  async function disconnectConnection(id: string): Promise<Response | null> {
    if (!UUID.test(id)) return null
    const row = store.get('connections', id)
    if (!row || row.kind !== 'classroom') return null
    let revoked = false
    if (source?.revoke) {
      try {
        await source.revoke()
        revoked = true
      } catch { /* a failed revoke must not keep the local intent to stop syncing */ }
    }
    store.tx(() => {
      const current = store.get('connections', id)
      if (current) deleteRow(store, 'connections', current)
    })
    note({ kind: 'integrations', action: 'connections.disconnect', outcome: 'ok', connection_kind: 'classroom', revoked })
    return empty()
  }

  return {
    async early(req, method, path) {
      if (method === 'POST' && path === '/companion/imports/youtube') return importYouTube(req)
      if (method === 'POST' && path === '/companion/imports/classroom/sync') {
        await req.text().catch(() => '')
        return syncForConnection('classroom.sync')
      }
      const sync = path.match(/^\/companion\/connections\/([^/]+)\/sync$/)
      if (sync && method === 'POST') {
        await req.text().catch(() => '')
        return syncForConnection('connections.sync', sync[1]!)
      }
      const remove = path.match(/^\/companion\/connections\/([^/]+)$/)
      if (remove && method === 'DELETE') return disconnectConnection(remove[1]!)
      return null
    },

    answer(method, path, _params, _input, origin) {
      if (method === 'GET' && path === '/companion/imports/classroom') {
        return ok(classroomStatus(store, Boolean(source)))
      }
      if (method === 'POST' && path === '/companion/imports/classroom/connect') {
        try {
          const made = classroomConnect(store, source, origin, now())
          note({ kind: 'integrations', action: 'classroom.connect', outcome: 'ok' })
          return ok(made)
        } catch (error) {
          if (!(error instanceof IntegrationError)) throw error
          note({ kind: 'integrations', action: 'classroom.connect', outcome: error.code === 'not_configured' ? 'blocked' : 'error', code: error.code })
          return failureResponse(error)
        }
      }
      if (method === 'GET' && path === '/companion/mcp/connections') {
        return ok(mcpConnections(store))
      }
      const mcp = path.match(/^\/companion\/mcp\/connections\/([^/]+)$/)
      if (mcp && method === 'DELETE') {
        try {
          disconnectMcp(store, mcp[1]!)
          note({ kind: 'integrations', action: 'mcp.disconnect', outcome: 'ok' })
          return empty()
        } catch (error) {
          if (!(error instanceof IntegrationError)) throw error
          note({ kind: 'integrations', action: 'mcp.disconnect', outcome: 'error', code: error.code })
          return failureResponse(error)
        }
      }
      return null
    },
  }
}
