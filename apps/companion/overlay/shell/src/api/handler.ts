// The /api contract the SPA already speaks, answered in-process: one (Request) => Response, handed to the app://
// protocol by main. No port, so nothing else on this computer can reach it. Same shapes as the hosted API.
import { BilimindError } from '@bilimind/engine/contracts'
import { mkdirSync, unlinkSync } from 'node:fs'
import { basename, join } from 'node:path'
import { computeReadiness } from '../../../app/companion/readiness.ts'
import { currentZone, dayKey, setZone, shiftDay } from '../../../app/companion/time.ts'
import { createAsker, readInput } from './ask/asker.ts'
import { materialReader } from './ask/material.ts'
import { calendarApi } from './calendar.ts'
import { createCapabilities } from './capabilities.ts'
import { credentials, type Vault } from './credentials.ts'
import { proofApi } from './proof/routes.ts'
import { folderBuilds, type FolderDeps } from './lessons/folder.ts'
import { chunksForCourse } from './lessons/grounding.ts'
import { ACCEPTED, cleanName, MAX_UPLOAD_BYTES, serveFile, sniff } from './files.ts'
import { extractHtml } from './html.ts'
import { createIllustration } from './illustration.ts'
import { lessonApi } from './lessons/routes.ts'
import { createWriter } from './lessons/writer.ts'
import { NOTION_PICKER_UNAVAILABLE, importNotionZip, notionStatus } from './imports/notion.ts'
import { integrationsApi, type IntegrationOptions } from './integrations/api.ts'
import { reconcileInterruptedJobs } from './jobs.ts'
import { LOGO_MAX_BYTES, logoKind, logosApi } from './logos.ts'
import { listNotifications, markRead } from './notifications.ts'
import { offlineExport, type OfflineExportOptions } from './offline.ts'
import { redactSecretPath } from './redact.ts'
import { empty, HttpFailure, json, message, notFound, ok, UpstreamError } from './respond.ts'
import { removeStarterKit, seedStarterKit } from './starter.ts'
import { setCaps, spendView } from './spend.ts'
import { searchStore } from './search.ts'
import { sharesApi } from './shares.ts'
import { singleUserView } from './single-user.ts'
import { rebuild } from './planner.ts'
import { Invalid, UUID } from './rules.ts'
import { createRow, deleteRow, instantOf, isWritable, listRows, updateRow, validated, wire, worldOf } from './rows.ts'
import { ORIGIN } from './origin.ts'
import { classifyStorageError, writeFileAtomic } from './storage.ts'
import { COLLECTIONS, openStore, wireTime, type Collection, type Migration, type Row, type Store } from './store.ts'
import { todayView } from './today.ts'
import { unfurlLink, hostOf } from './unfurl.ts'
import { usageView } from './usage.ts'
import { createVision } from './vision.ts'
import { createVoice } from './voice.ts'
import { zoneFor } from './zone.ts'

const MAX_UPDATE_BYTES = 2_000_000
const OVERLAP_MS = 5000
const WEEK = 7 * 86_400_000
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

export { json }

export type { IntegrationOptions }

export interface ApiOptions {
  /** Where the database and uploaded files live. */
  dataDir: string
  /** The folder of the settings file the CLI shares, and the spend ledger. */
  configDir: string
  userName: string
  vault: Vault
  /** A provider's address other than its own, for the tests' fake one. */
  baseUrl?: string
  /** Tried once when a provider's certificate doesn't verify. */
  fallbackFetch?: typeof fetch
  /** False in tests, which want an empty world. */
  seedStarter?: boolean
  /** The folder dialog and the pipeline that runs in a process of its own. Absent, building from a folder says so. */
  folders?: FolderDeps
  /** Offline course page export: where the built player template and its object images live. */
  offline?: OfflineExportOptions
  /** Local acceptance log: key operations only, never keys, passwords or request bodies. */
  observe?: (event: { kind: string; action: string; outcome: string; [key: string]: unknown }) => void
  /** Third-party integrations: optional YouTube key, a Classroom source, test fetch. Absent means nothing configured. */
  integrations?: IntegrationOptions
  /** Tests only: stand in for the SSRF-guarded fetcher used by link previews and calendar imports. */
  unfurlFetch?: typeof fetch
  /** Tests only: force the search scan path to exercise the degraded ladder. */
  disableFts?: boolean
  /** Tests only: a virtual clock for calendar feeds/imports. */
  now?: () => number
  /** Tests only: a different migration list, to exercise an upgrade or a failed migration. */
  migrations?: Migration[]
}

// ---------- the one local user ----------

interface LocalUser {
  id: number
  name: string
  email: string
  has_password: boolean
  locale: string
  avatar_url: string | null
  preferences: Record<string, any>
  current_organization_id: number
}

function userOf(store: Store, name: string): LocalUser {
  return store.getMeta<LocalUser>('user') ?? { id: 1, name, email: '', has_password: false, locale: 'en', avatar_url: null, preferences: {}, current_organization_id: 1 }
}

export function me(store: Store, name: string) {
  return {
    user: userOf(store, name),
    organization: { id: 1, name: 'This computer', slug: null, type: 'individual', is_owner: true, is_current: true, role: 'owner', plan: 'local' },
    subscription: { status: 'active', plan: 'local', plan_label: 'Local', interval: null, is_active: true },
  }
}

const REMINDER_KEYS = ['plan', 'deadlines', 'reviews', 'browser'] as const

const isPlain = (value: unknown): value is Record<string, any> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** Only the four known switches take boolean values; unknown keys and non-booleans keep what was saved. */
function mergeReminders(previous: unknown, patch: Record<string, any>): unknown {
  const next: Record<string, any> = isPlain(previous) ? { ...previous } : {}
  for (const key of REMINDER_KEYS) if (typeof patch[key] === 'boolean') next[key] = patch[key]
  return next
}

/** `reading`, `companion` and `companion.reminders` merge key by key, so turning one switch never resets another; the rest replaces. */
function updateProfile(store: Store, name: string, input: Record<string, any>, note?: NonNullable<ApiOptions['observe']>) {
  // Avatar pictures are not supported on this self-hosted instance: only `null` (no avatar) is a no-op. Anything
  // else is refused before any field is written, so a request never gets a false 200.
  if (input.avatar_url !== undefined && input.avatar_url !== null) {
    note?.({ kind: 'prefs', action: 'profile.avatar_url', outcome: 'blocked' })
    throw new Invalid({ avatar_url: ['The avatar_url field is invalid.'] })
  }
  const user = userOf(store, name)
  if (!isPlain(user.preferences)) user.preferences = {}
  if (typeof input.name === 'string' && input.name.trim() && input.name.length <= 120) user.name = input.name.trim()
  if (typeof input.locale === 'string' && input.locale && input.locale.length <= 12) user.locale = input.locale
  const prefs = input.preferences
  let reminders = false
  if (isPlain(prefs)) {
    for (const [key, value] of Object.entries(prefs)) {
      const mergeable = (key === 'reading' || key === 'companion') && isPlain(value)
      if (mergeable && key === 'companion' && 'reminders' in value) {
        const previous = isPlain(user.preferences.companion) ? user.preferences.companion : {}
        const { reminders: patch, ...rest } = value
        user.preferences.companion = {
          ...previous,
          ...rest,
          reminders: isPlain(patch) ? mergeReminders(previous.reminders, patch) : previous.reminders,
        }
        if (isPlain(patch)) reminders = true
      } else {
        user.preferences[key] = mergeable ? { ...user.preferences[key], ...value } : value
      }
    }
  }
  store.setMeta('user', user)
  if (reminders) note?.({ kind: 'prefs', action: 'reminders.update', outcome: 'ok' })
  return me(store, name)
}

// ---------- snapshots ----------

const SNAPSHOT_KEYS: [string, Collection][] = [
  ['goals', 'goals'], ['subjects', 'subjects'], ['slots', 'slots'], ['sessions', 'sessions'], ['topics', 'topics'],
  ['deadlines', 'deadlines'], ['items', 'items'], ['cards', 'cards'], ['plan_tasks', 'plan-tasks'], ['signals', 'signals'],
  ['connections', 'connections'], ['checks', 'checks'],
]

function cardCounts(store: Store, now: number) {
  const by: Record<string, { total: number; due: number }> = {}
  const notebook = { total: 0, due: 0 }
  for (const card of store.live('cards')) {
    if (card.suspended) continue
    const counts = card.subject_id ? (by[card.subject_id] ??= { total: 0, due: 0 }) : notebook
    counts.total++
    if (Date.parse(card.due_at) <= now) counts.due++
  }
  const sum = (key: 'total' | 'due') => Object.values(by).reduce((n, c) => n + c[key], 0) + notebook[key]
  return { total: sum('total'), due: sum('due'), by_subject: by, notebook }
}

const serverTime = (at: number) => new Date(at).toISOString().replace('Z', '+00:00')

/** Bounded where a table grows without limit: classes 8 weeks back to 16 ahead, tasks 21 days back to 7 ahead, signals pending or from 30 days, due cards. */
function bootstrap(store: Store, origin = ORIGIN) {
  const now = Date.now()
  const today = dayKey(now)
  const keep: Partial<Record<Collection, (row: Row) => boolean>> = {
    sessions: (s) => Date.parse(s.starts_at) >= now - 8 * WEEK && Date.parse(s.starts_at) <= now + 16 * WEEK,
    'plan-tasks': (t) => t.date >= shiftDay(today, -21) && t.date <= shiftDay(today, 7),
    signals: (s) => s.status === 'pending' || Date.parse(s.updated_at) >= now - 30 * 86_400_000,
    cards: (c) => !c.suspended && Date.parse(c.due_at) <= now,
    checks: (c) => !c.answered_at || Date.parse(c.asked_at) >= now - 60 * 86_400_000,
  }
  const out: Record<string, unknown> = {}
  for (const [key, collection] of SNAPSHOT_KEYS) {
    const rows = store.live(collection)
    const filter = keep[collection]
    out[key] = (filter ? rows.filter(filter) : rows).map((r) => wire(collection, r, origin))
  }
  return { ...out, card_counts: cardCounts(store, now), server_time: serverTime(now) }
}

function changes(store: Store, since: number, origin = ORIGIN) {
  const now = Date.now()
  const out: Record<string, unknown> = {}
  // Reach a little past the cursor, as the hosted API does; the client upserts what it gets twice.
  for (const [key, collection] of SNAPSHOT_KEYS) out[key] = store.changedSince(collection, since - OVERLAP_MS).map((r) => wire(collection, r, origin))
  return { ...out, card_counts: cardCounts(store, now), server_time: serverTime(now) }
}

function dateParam(params: URLSearchParams): string {
  const date = params.get('date')
  if (!date) return dayKey(Date.now())
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
    throw new Invalid({ date: ['Give the date as YYYY-MM-DD.'] })
  }
  return date
}

// ---------- the handler ----------
const PROVIDER_ERROR_CATEGORIES = new Set(['auth', 'balance', 'rate_limit', 'provider_error', 'content_refusal', 'timeout', 'network', 'empty_answer', 'interrupted', 'unsupported_capability'])

/**
 * The origin the client reached this request on: `app://bilimind` on the desktop, the public URL on the web host.
 * Links handed back (file_url, attachment urls) are built on it, so media tags load them from the same origin.
 */
function requestOrigin(req: Request): string {
  try {
    const url = new URL(req.url)
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin
    if (url.protocol === 'app:' && url.host === 'bilimind') return ORIGIN
  } catch { /* use the desktop origin */ }
  return ORIGIN
}

export function createApi(options: ApiOptions) {
  mkdirSync(options.dataDir, { recursive: true })
  const filesDir = join(options.dataDir, 'files')
  mkdirSync(filesDir, { recursive: true })
  const store = openStore(join(options.dataDir, 'companion.db'), options.migrations ? { migrations: options.migrations } : {})
  const keys = credentials(options.dataDir, options.configDir, options.vault, options.baseUrl)
  const note = (event: { kind: string; action: string; outcome: string; [key: string]: unknown }) => {
    try { options.observe?.(event) } catch { /* logging must never fail the operation */ }
  }
  // A job still marked running belonged to a process that is gone (a restart, or a backup restored into this
  // instance): it becomes a failed job that says what happened and how to retry.
  const interrupted = store.tx(() => reconcileInterruptedJobs(store.db))
  if (interrupted.count) note({ kind: 'jobs', action: 'interrupt', outcome: 'ok', count: interrupted.count, kinds: interrupted.kinds })
  const capabilities = createCapabilities({ configDir: options.configDir, key: () => keys.keyState(), note })
  const vision = createVision({ capabilities, key: () => keys.keyState(), store, filesDir, note, ...(options.fallbackFetch ? { fallbackFetch: options.fallbackFetch } : {}) })
  const illustration = createIllustration({ capabilities, key: () => keys.keyState(), store, filesDir, dataDir: options.dataDir, configDir: options.configDir, note, ...(options.now ? { now: options.now } : {}) })
  const calendar = calendarApi(store, {
    observe: note,
    ...(options.unfurlFetch ? { fetch: options.unfurlFetch } : {}),
    ...(options.now ? { now: options.now } : {}),
  })
  const name = options.userName
  const reader = materialReader(store, filesDir, undefined, { describe: (item) => vision.describeItem(item), canDescribe: () => vision.ready() })
  const folders = folderBuilds(store, { dataDir: options.dataDir, filesDir, zone: () => zoneFor(store), uploadsDir: join(options.dataDir, 'imports'), observe: note, voiceAllowed: (type) => capabilities.voiceBlockAllowed(type), ...(options.folders ? { host: options.folders } : {}) })
  const asker = createAsker(store, reader, {
    key: () => keys.keyState(),
    zone: () => {
      const zone = zoneFor(store)
      setZone(zone)
      return zone
    },
    tryFirstEverywhere: () => userOf(store, name).preferences.companion?.try_first === true,
    fallbackFetch: options.fallbackFetch,
    draftLedger: () => join(options.dataDir, 'drafts', crypto.randomUUID()),
    folders,
    chatImages: () => ({ allowed: capabilities.chatImagesAllowed(), model: capabilities.visionModelOverride() }),
  })
  const writer = createWriter(store, { key: () => keys.keyState(), dataDir: options.dataDir, fallbackFetch: options.fallbackFetch, voiceAllowed: (type) => capabilities.voiceBlockAllowed(type), chunksFor: (course, node) => chunksForCourse(store, reader, course, node) })
  const lessons = lessonApi(store, filesDir, writer, { key: () => keys.keyState(), dataDir: options.dataDir, fallbackFetch: options.fallbackFetch, reader, zone: () => {
    const zone = zoneFor(store)
    setZone(zone)
    return zone
  }, imageFor: (blockId) => illustration.imageOf(blockId) })
  const proof = proofApi(store, { key: () => keys.keyState(), fallbackFetch: options.fallbackFetch, reader, dataDir: options.dataDir, vision })
  const voice = createVoice({ capabilities, key: () => keys.keyState(), store, filesDir, note, ...(options.fallbackFetch ? { fallbackFetch: options.fallbackFetch } : {}) })
  const shares = sharesApi(store, { userName: name, filesDir, observe: note, ...(options.now ? { now: options.now } : {}) })
  const logos = logosApi(store, { filesDir, observe: note })

  // A new computer gets the sample to look around in. Once: removing it stays removed.
  if (options.seedStarter !== false && !store.getMeta('starter_seeded')) {
    store.tx(() => {
      store.setMeta('starter_seeded', true)
      setZone(zoneFor(store))
      seedStarterKit(store)
    })
  }

  const integrations = integrationsApi(store, { observe: note, ...options.integrations })
  /** A row of the collection, or the 404 the hosted API gives for one that isn't there. */
  function byId(collection: Collection, id: string, what = 'Not found.'): Row | Response {
    if (!UUID.test(id)) return notFound(what)
    return store.get(collection, id) ?? notFound(what)
  }

  async function route(req: Request, url: URL, path: string, origin = ORIGIN): Promise<Response> {
    const method = req.method
    const params = url.searchParams

    // Files first: the only route with a body that isn't JSON, and the only streams.
    if (method === 'POST' && path === '/companion/items/upload') return uploadItem(req, origin)
    if (method === 'POST' && path === '/companion/imports/notion') return notionZip(req)
    if (method === 'POST' && path === '/companion/ask') return ask(req)
    if (method === 'POST' && path === '/companion/links/unfurl') return unfurl(req)
    if (method === 'POST' && path === '/companion/ingest/ics') return calendar.ingest(req)
    if (method === 'POST' && path === '/companion/folders/pick') return pickFolder(req)
    if (method === 'POST' && path === '/companion/folders/upload') return uploadFolder(req)
    if (method === 'GET' && path === '/companion/folders/server') return ok(await folders.browse(params.get('path') ?? ''))
    const logoUpload = path.match(/^\/companion\/subjects\/([^/]+)\/logo$/)
    if (logoUpload && method === 'POST') return uploadLogo(req, logoUpload[1]!)
    const logoRead = path.match(/^\/companion-logos\/([0-9a-f]{28})$/)
    if (logoRead && (method === 'GET' || method === 'HEAD')) return logos.read(logoRead[1]!)
    const publicShare = path.match(/^\/public\/shares\/([^/]+)(?:\/(logo|files\/([^/]+)))?$/)
    if (publicShare) {
      if (method !== 'GET' && method !== 'HEAD') {
        return new Response(JSON.stringify({ code: 'method_not_allowed', message: 'Method not allowed.', retryable: false }), {
          status: 405,
          headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' },
        })
      }
      if (publicShare[2] === 'logo') return shares.publicLogo(publicShare[1]!)
      if (publicShare[2]) return shares.publicFile(publicShare[1]!, publicShare[3]!, req.headers.get('range'))
      return shares.publicCard(publicShare[1]!, origin)
    }
    const offline = offlineExport(store, method, path, params, options.offline ?? {}, note)
    if (offline) return offline
    const proved = await proof.early(req, method, path)
    if (proved) return proved
    const early = await lessons.early(req, method, path, origin)
    if (early) return early
    const integrated = await integrations.early(req, method, path)
    if (integrated) return integrated
    const spoken = await voice.early(req, method, path)
    if (spoken) return spoken
    const drawn = await illustration.early(req, method, path)
    if (drawn) return drawn
    const fileMatch = path.match(/^\/companion-files\/([^/]+)$/)
    if (fileMatch && (method === 'GET' || method === 'HEAD')) {
      const item = byId('items', fileMatch[1]!, 'That file is no longer here.')
      if (item instanceof Response) return item
      if (!item.meta?.path) return notFound('That file is no longer here.')
      // Only the name: `meta` is client-writable, and this must never reach outside the files folder.
      return serveFile(join(filesDir, basename(String(item.meta.path))), item, req.headers.get('range'))
    }

    let input: Record<string, any> = {}
    if (method !== 'GET' && method !== 'HEAD') {
      const text = await req.text()
      if (text) {
        try {
          input = JSON.parse(text) as Record<string, any>
        } catch {
          return message('That request could not be read.', 400)
        }
      }
    }

    // From here everything is synchronous, in one transaction.
    return store.tx(() => {
      setZone(zoneFor(store))
      return answer(method, path, params, input, origin)
    })
  }

  /**
   * The body is read and the question written first, so a bad one is still a status. After that the answer streams
   * outside any transaction, because it awaits the model; a reply that stops being read aborts the provider's call.
   */
  async function ask(req: Request): Promise<Response> {
    let body: Record<string, any>
    try {
      body = JSON.parse(await req.text()) as Record<string, any>
    } catch {
      return message('That question could not be read.', 400)
    }
    const input = readInput(store, body)
    const thread = input.threadId ? asker.threadOf(input.threadId) : null
    if (input.threadId && !thread) return notFound('Thread not found.')
    const turn = store.tx(() => asker.begin(input, thread))

    const stop = new AbortController()
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const emit = (event: string, data: unknown) => {
          if (stop.signal.aborted) return
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
        }
        emit('start', { thread_id: turn.thread.id, message_id: turn.answerId })
        asker.answer(turn, {
          status: (text) => emit('status', { text }),
          delta: (text) => emit('delta', { text }),
          making: (actions) => emit('making', { actions }),
          proposal: (state) => emit('proposal', state),
          step: (key, label, state) => emit('status', { text: label, step: { key, label, state } }),
        }, stop.signal).then((answer) => {
          emit('done', { thread_id: turn.thread.id, message: asker.messageWire(answer) })
        }).catch((error: unknown) => {
          if (stop.signal.aborted) return
          if (!(error instanceof BilimindError)) console.error('ask', error)
          const failure: { category: string; retryable: boolean; [key: string]: unknown } = error instanceof BilimindError
            ? { category: error.category ?? 'provider_error', retryable: error.details?.retryable ?? true }
            : { category: 'internal', retryable: true }
          if (error instanceof BilimindError) {
            for (const key of ['capability', 'capabilities', 'provider', 'model', 'switch'] as const) {
              if (error.details?.[key] !== undefined) failure[key] = error.details[key]
            }
          }
          // The chat's own day-cap guard runs before any provider call, so no model call was observed to fail.
          // Provider-call failures are already logged by observeLlm (with category); note only the ones that never
          // reached the model, so one failure is one log event.
          if (error instanceof BilimindError) {
            const blocked = /\bcap\b|would cross/i.test(error.message)
            if (blocked || !PROVIDER_ERROR_CATEGORIES.has(failure.category)) {
              note({ kind: 'ai', action: 'companion_ask', outcome: blocked ? 'blocked' : 'error', ...failure, ...(blocked ? { message: error.message } : {}) })
            }
          }
          emit('error', {
            message: error instanceof BilimindError ? error.message : "That answer didn't come through. Try again in a minute.",
            ...failure,
          })
        }).finally(() => {
          if (!stop.signal.aborted) controller.close()
        })
      },
      cancel() {
        stop.abort()
      },
    })
    return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } })
  }

  async function uploadItem(req: Request, origin = ORIGIN): Promise<Response> {
    let form: FormData
    try {
      form = await req.formData()
    } catch {
      throw new Invalid({ file: ['The file field is required.'] })
    }
    const file = form.get('file')
    if (!(file instanceof File)) throw new Invalid({ file: ['The file field is required.'] })
    if (file.size > MAX_UPLOAD_BYTES) throw new Invalid({ file: ['That file is over the 50 MB limit.'] })
    const bytes = Buffer.from(await file.arrayBuffer())
    const kind = sniff(bytes, file.name)
    if (!kind) throw new Invalid({ file: [ACCEPTED] })
    // HTML is stored only as its extracted text: the raw page never reaches disk or a response.
    const html = kind.mime === 'text/html'
    const extracted = html ? extractHtml(bytes) : null
    if (extracted && !extracted.ok) throw new Invalid({ file: [extracted.reason] })
    const body = extracted?.ok ? Buffer.from(extracted.text, 'utf8') : bytes
    const storedAs = html ? { mime: 'text/plain', extension: 'txt' } : kind

    return store.tx(() => {
      const refOf = (field: string, collection: Collection) => {
        const id = form.get(field)
        if (typeof id !== 'string' || !id) return null
        const row = UUID.test(id) ? store.get(collection, id) : null
        if (!row) throw new Invalid({ [field]: [`The selected ${field} is invalid.`] })
        return row
      }
      const subject = refOf('subject_id', 'subjects')
      const session = refOf('session_id', 'sessions')
      const topic = refOf('topic_id', 'topics')
      const id = crypto.randomUUID()
      const stored = `${id}.${storedAs.extension}`
      const path = join(filesDir, stored)
      // Written in full before the row, so a failed write leaves no row and no half file; a failed row removes the file.
      writeFileAtomic(path, body)
      // Filed only where the learner said; a class without a course is a suggestion, never a filing.
      const suggested = !subject && session ? session.subject_id : null
      let item: Row
      try {
        item = createRow(store, 'items', {
          id,
          subject_id: subject?.id ?? null,
          session_id: session?.id ?? null,
          topic_id: topic?.id ?? null,
          kind: storedAs.mime.startsWith('image/') ? 'photo' : 'file',
          title: cleanName(file.name, kind.extension),
          meta: {
            path: stored,
            mime: storedAs.mime,
            size: body.length,
            ...(html ? { source_mime: kind.mime, extracted: true } : {}),
            ...(suggested ? { suggested_subject_id: suggested } : {}),
          },
          source: 'made',
        })
      } catch (error) {
        try { unlinkSync(path) } catch { /* the row failure is the one to report */ }
        throw error
      }
      return ok(wire('items', item, origin), 201)
    })
  }

  /** `POST /companion/links/unfurl`: read a public web page's title, picture, summary and embed URL. */
  async function unfurl(req: Request): Promise<Response> {
    let body: Record<string, any>
    try {
      const text = await req.text()
      body = text ? JSON.parse(text) as Record<string, any> : {}
    } catch {
      throw new Invalid({ url: ['That request could not be read.'] })
    }
    const started = Date.now()
    const host = hostOf(body?.url)
    try {
      const preview = await unfurlLink(body?.url, options.unfurlFetch ? { fetch: options.unfurlFetch } : {})
      note({ kind: 'links', action: 'unfurl', outcome: 'ok', provider: preview.provider, host, duration_ms: Date.now() - started })
      return ok(preview)
    } catch (error) {
      const status = error instanceof UpstreamError ? error.status : 500
      note({ kind: 'links', action: 'unfurl', outcome: status === 422 ? 'blocked' : 'error', host, status, duration_ms: Date.now() - started })
      throw error
    }
  }

  /** The Notion export zip: one form field `file`, an optional `subject_id` where the pages go. */
  async function notionZip(req: Request): Promise<Response> {
    let form: FormData
    try {
      form = await req.formData()
    } catch {
      throw new Invalid({ file: ['The file field is required.'] })
    }
    const file = form.get('file')
    if (!(file instanceof File)) throw new Invalid({ file: ['The file field is required.'] })
    if (file.size > MAX_UPLOAD_BYTES) throw new Invalid({ file: ['That file is over the 50 MB limit.'] })
    const subjectField = form.get('subject_id')
    const subjectId = typeof subjectField === 'string' && subjectField ? subjectField : null
    const bytes = new Uint8Array(await file.arrayBuffer())
    return store.tx(() => ok(importNotionZip(store, bytes, subjectId)))
  }

  /** Pick a folder: the desktop dialog, or the server import root by relative path on the web host. */
  async function pickFolder(req: Request): Promise<Response> {
    let input: Record<string, any> = {}
    try {
      const text = await req.text()
      if (text) {
        const parsed = JSON.parse(text) as unknown
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return message('That request could not be read.', 400)
        input = parsed as Record<string, any>
      }
    } catch {
      return message('That request could not be read.', 400)
    }
    if ('path' in input && typeof input.path !== 'string') throw new Invalid({ path: ['The path field is invalid.'] }, 'path_invalid')
    return ok(await folders.pick(typeof input.path === 'string' ? input.path : undefined))
  }

  /** Upload a folder as a zip: validated and unpacked into the imports folder, then handed back as a folder token. */
  async function uploadFolder(req: Request): Promise<Response> {
    let form: FormData
    try {
      form = await req.formData()
    } catch {
      throw new Invalid({ file: ['The file field is required.'] }, 'file_required')
    }
    const file = form.get('file')
    if (!(file instanceof File)) throw new Invalid({ file: ['The file field is required.'] }, 'file_required')
    const title = form.get('title')
    return ok(await folders.upload(file, typeof title === 'string' ? title : undefined), 201)
  }

  /** A course's own cover picture: PNG, JPEG or WebP up to 2 MB, stored beside the uploaded files. */
  async function uploadLogo(req: Request, subjectId: string): Promise<Response> {
    let form: FormData
    try {
      form = await req.formData()
    } catch {
      throw new Invalid({ file: ['The file field is required.'] })
    }
    const file = form.get('file')
    if (!(file instanceof File)) throw new Invalid({ file: ['The file field is required.'] })
    if (file.size > LOGO_MAX_BYTES) throw new Invalid({ file: ['That picture is over the 2 MB limit. Pick a smaller one.'] })
    const bytes = Buffer.from(await file.arrayBuffer())
    const kind = logoKind(file.name, bytes)
    return store.tx(() => logos.save(subjectId, bytes, kind))
  }

  function answer(method: string, path: string, params: URLSearchParams, input: Record<string, any>, origin = ORIGIN): Response {
    const zone = currentZone()
    const key = `${method} ${path}`

    // The calendar feed is a route under /api a calendar client reads without a session: the token in the path is its only key.
    const feedToken = calendar.feedTokenPath(path)
    if (feedToken && (method === 'GET' || method === 'HEAD')) return calendar.feedResponse(feedToken)
    // Calendar export: the same events as the feed, as a one-off attachment for a signed-in session.
    if (path === '/companion/export/calendar.ics') {
      if (method === 'GET' || method === 'HEAD') return calendar.exportResponse(params)
      return json({ code: 'method_not_allowed', message: 'Method not allowed.', retryable: false }, 405)
    }

    // The local user and the stubs that make the hosted app's account screens stand down.
    if (key === 'GET /auth/me') return json(me(store, name))
    if (key === 'GET /capabilities') return ok(capabilities.status())
    if (key === 'PUT /capabilities') return ok(capabilities.update(input))
    if (key === 'PATCH /auth/profile') return json(updateProfile(store, name, input, note))
    if (key === 'POST /auth/logout') return empty()
    if (key === 'GET /allowance') {
      const meter = (m: string) => ({ meter: m, metered: false, plan_limit: null, plan_used: 0, plan_remaining: 0, topup_remaining: 0, remaining: null, percent_used: 0, unmetered: true })
      return ok({ lessons: meter('node_expansion'), illustrations: meter('illustration'), packs: [] })
    }
    if (key === 'GET /search') {
      const rawCourse = params.get('course_id')
      let course: Row | null = null
      if (rawCourse) {
        course = UUID.test(rawCourse) ? store.get('subjects', rawCourse) : null
        if (!course) return notFound('Course not found.')
      }
      const found = searchStore(store, params, { course, ...(options.disableFts ? { disableFts: true } : {}) })
      const results = found.groups.reduce((sum, group) => sum + group.results.length, 0)
      note({ kind: 'search', action: 'query', outcome: 'ok', groups: found.groups.length, results, took_ms: found.took_ms, degraded: found.degraded, retrieval: found.retrieval })
      return ok(found)
    }
    if (key === 'GET /companion/usage') return ok(usageView(options.configDir, options.now ? options.now() : Date.now()))
    if (key === 'GET /companion/feed') return ok({ url: calendar.feedUrl(origin) })
    if (key === 'POST /companion/feed') return ok({ url: calendar.rotateFeed(origin) })
    if (key === 'GET /notifications') return ok(listNotifications(store, Date.now(), note))
    const readMatch = path.match(/^\/notifications\/([^/]+)\/read$/)
    if (readMatch && method === 'POST') {
      const raw = readMatch[1]!
      const id = /^\d+$/.test(raw) ? Number(raw) : NaN
      const found = Number.isSafeInteger(id) ? markRead(store, id, Date.now()) : null
      return found ? ok(found) : notFound('Notification not found.')
    }

    // Single-user surfaces and read-only share links (DEV-124): real single-user state, honest refusals.
    if (key === 'GET /companion/single-user') return ok(singleUserView(me(store, name)))
    if (key === 'POST /billing/topup') {
      note({ kind: 'billing', action: 'topup', outcome: 'blocked' })
      return json({ code: 'single_user', message: 'This is a self-hosted single-user instance. There are no plans, top-ups or credits to buy; you pay your model provider directly.' }, 403)
    }
    const shareCreate = path.match(/^\/companion\/subjects\/([^/]+)\/share$/)
    if (shareCreate && method === 'POST') return shares.createOrGet(shareCreate[1]!, input, origin)
    const shareJoin = path.match(/^\/companion\/shares\/join\/([^/]+)$/)
    if (shareJoin && method === 'POST') return shares.join(shareJoin[1]!)
    const shareAction = path.match(/^\/companion\/shares\/([^/]+)\/(code|items|cards|membership)$/)
    if (shareAction) {
      const id = shareAction[1]!
      const action = shareAction[2]!
      if (action === 'code' && method === 'POST') return shares.rotate(id, input, origin)
      if (action === 'items' && method === 'POST') return shares.shareItem(id, input)
      if (action === 'cards' && method === 'POST') return shares.shareCards(id, input)
      if (action === 'membership' && method === 'DELETE') return shares.leave(id)
      return message('Method not allowed.', 405)
    }
    const shareOne = path.match(/^\/companion\/shares\/([^/]+)$/)
    if (shareOne) {
      if (method === 'GET') return shares.view(shareOne[1]!, origin)
      if (method === 'DELETE') return shares.revoke(shareOne[1]!)
      return message('Method not allowed.', 405)
    }
    if (key === 'GET /companion/imports/notion') return ok(notionStatus())
    if (path.startsWith('/companion/imports/notion/')) return message(NOTION_PICKER_UNAVAILABLE, 503)
    const integration = integrations.answer(method, path, params, input, origin)
    if (integration) return integration
    if (key === 'GET /companion/ask/threads') return ok(asker.threads())
    const quizMark = path.match(/^\/companion\/ask\/messages\/([^/]+)\/quiz$/)
    if (quizMark && method === 'PUT') {
      const marked = asker.markQuiz(quizMark[1]!, input)
      if (marked.ok) return ok(marked.wire)
      return notFound(marked.missing === 'message' ? 'Message not found.' : 'Quiz not found.')
    }
    const thread = path.match(/^\/companion\/ask\/threads\/([^/]+)$/)
    if (thread) {
      const id = thread[1]!
      if (method === 'GET') {
        const found = asker.thread(id)
        return found ? ok(found) : notFound('Thread not found.')
      }
      if (method === 'PATCH') {
        const renamed = asker.rename(id, input.title)
        return renamed ? ok(renamed) : notFound('Thread not found.')
      }
      if (method === 'DELETE') return asker.remove(id) ? empty() : notFound('Thread not found.')
    }
    if (key === 'GET /companion/checks/writing') return ok(proof.writing())
    if (key === 'DELETE /companion/samples') {
      removeStarterKit(store)
      return empty()
    }
    if (key === 'GET /companion/spending') return ok({ ...spendView(store, keys.keyState(), options.configDir, options.now ? options.now() : Date.now()), building_from_folder: folders.running() })
    if (key === 'GET /companion/folders/status') return ok(folders.status())
    if (key === 'DELETE /companion/folders/build') return folders.stop() ? empty() : notFound('Nothing is being built.')
    if (key === 'PUT /companion/spending/caps') {
      const caps = setCaps(options.configDir, input)
      note({ kind: 'config', action: 'spending.caps', outcome: 'ok', run_usd: caps.run_usd, day_usd: caps.day_usd })
      return ok(caps)
    }
    const lesson = lessons.answer(method, path, params, input, origin)
    if (lesson) return lesson

    if (key === 'GET /credentials') return ok(keys.list())
    if (key === 'GET /credentials/storage') return ok(keys.storage())
    if (key === 'POST /credentials') {
      const added = keys.add(input)
      note({ kind: 'config', action: 'credential.add', outcome: 'ok', provider: added.provider, last_four: added.last_four })
      return ok(added, 201)
    }
    const credential = path.match(/^\/credentials\/(\d+)(\/activate)?$/)
    if (credential) {
      const id = Number(credential[1])
      const provider = keys.list().find((c) => c.id === id)?.provider
      if (method === 'POST' && credential[2]) {
        const activated = keys.activate(id)
        if (activated) note({ kind: 'config', action: 'credential.activate', outcome: 'ok', provider })
        return activated ? ok(keys.list().find((c) => c.id === id)) : notFound()
      }
      if (method === 'DELETE' && !credential[2]) {
        const removed = keys.remove(id)
        if (removed) note({ kind: 'config', action: 'credential.remove', outcome: 'ok', provider })
        return removed ? empty() : notFound()
      }
    }

    // The plan and Today.
    if (key === 'GET /companion/bootstrap') return ok(bootstrap(store, origin))
    if (key === 'GET /companion/changes') {
      const since = instantOf(params.get('since') ?? '')
      if (since === null) throw new Invalid({ since: ['Send the server_time of your last bootstrap or changes call.'] })
      return ok(changes(store, since, origin))
    }
    if (key === 'GET /companion/today') return ok(todayView(store, dateParam(params), zone))
    if (key === 'POST /companion/plan/rebuild') {
      const date = dateParam(params)
      const tasks = rebuild(store, date)
      return ok({ date, minutes: tasks.reduce((sum, t) => sum + t.minutes, 0), tasks })
    }

    const deadline = path.match(/^\/companion\/deadlines\/([^/]+)\/(readiness|class)$/)
    if (deadline && method === 'GET') {
      const row = byId('deadlines', deadline[1]!, 'Deadline not found.')
      if (row instanceof Response) return row
      if (deadline[2] === 'readiness') return ok(computeReadiness(row as never, worldOf(store) as never, Date.now()))
      // No classmates on one computer: the screen shows nothing about a class.
      return ok({ possible: false, members: 0, shown: false, preparing: null, readiness_median: null, hardest: [], sharing: false, invite: { title: '', text: '', url: '' } })
    }

    const dismiss = path.match(/^\/companion\/signals\/([^/]+)\/dismiss$/)
    if (dismiss && method === 'POST') {
      const signal = byId('signals', dismiss[1]!, 'Signal not found.')
      if (signal instanceof Response) return signal
      if (signal.status === 'applied' || signal.status === 'auto') return message('This was already applied.', 409)
      return ok(store.put('signals', { ...signal, status: 'dismissed' }))
    }

    const review = path.match(/^\/companion\/cards\/([^/]+)\/review$/)
    if (review && method === 'POST') return reviewCard(review[1]!, input)

    const doc = path.match(/^\/companion\/items\/([^/]+)\/(doc|updates)$/)
    if (doc) {
      const item = byId('items', doc[1]!, 'Item not found.')
      if (item instanceof Response) return item
      if (doc[2] === 'doc' && method === 'GET') return ok(documentOf(item))
      if (doc[2] === 'updates' && method === 'POST') return pushUpdate(item, input)
    }

    // The generic collections last, so the named routes above win.
    const row = path.match(/^\/companion\/([a-z-]+)(?:\/([^/]+))?$/)
    const written = method === 'POST' && (row?.[2] || row?.[1] === 'checks')
    if (row && (COLLECTIONS as readonly string[]).includes(row[1]!) && !written) {
      return collection(method, row[1] as Collection, row[2], params, input, origin)
    }

    return notFound('Not found.')
  }

  function collection(method: string, name: Collection, id: string | undefined, params: URLSearchParams, input: Record<string, any>, origin = ORIGIN): Response {
    if (method === 'GET') {
      if (!id) return ok(listRows(store, name, params, origin))
      const row = byId(name, id)
      return row instanceof Response ? row : ok(wire(name, row, origin))
    }
    if (!isWritable(name)) return message('Method not allowed.', 405)

    if (method === 'POST' && !id) {
      // The client mints ids so it can create offline, and an offline client retries: an id already here is the
      // update it now is. A deleted one is refused, because quietly bringing back what was removed is worse than asking.
      const existing = typeof input.id === 'string' && UUID.test(input.id) ? store.find(name, input.id) : null
      if (existing?.deleted_at) return message('This was deleted.', 409)
      if (existing) return ok(wire(name, updateRow(store, name, existing, validated(store, name, input, false)), origin))
      return ok(wire(name, createRow(store, name, validated(store, name, input, true)), origin), 201)
    }
    if (!id) return message('Method not allowed.', 405)

    const row = byId(name, id)
    if (row instanceof Response) return row
    if (method === 'PATCH') return ok(wire(name, updateRow(store, name, row, validated(store, name, input, false)), origin))
    if (method === 'DELETE') {
      deleteRow(store, name, row)
      return empty()
    }
    return message('Method not allowed.', 405)
  }

  /** The device scheduled it with ts-fsrs; this keeps the result and the log. A retry lands once, and an older review never overwrites a newer one. */
  function reviewCard(id: string, input: Record<string, any>): Response {
    const card = byId('cards', id, 'Card not found.')
    if (card instanceof Response) return card
    const errors: Record<string, string[]> = {}
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 4) errors.rating = ['The rating field is invalid.']
    if (!input.fsrs || typeof input.fsrs !== 'object') errors.fsrs = ['The fsrs field is required.']
    for (const field of ['due_at', 'reviewed_at']) if (typeof input[field] !== 'string' || Number.isNaN(Date.parse(input[field]))) errors[field] = [`The ${field} field is invalid.`]
    if (input.id != null && !(typeof input.id === 'string' && UUID.test(input.id))) errors.id = ['The id field must be a valid UUID.']
    if (Object.keys(errors).length) throw new Invalid(errors)

    const logId = (input.id as string | null | undefined) ?? crypto.randomUUID()
    const logged = store.db.prepare('SELECT 1 FROM card_reviews WHERE id = ? AND card_id = ?').get(logId, id)
    if (logged) return ok(wire('cards', card))
    store.db.prepare('INSERT INTO card_reviews (id, card_id, rating, reviewed_at, fsrs_before) VALUES (?, ?, ?, ?, ?)')
      .run(logId, id, input.rating, wireTime(input.reviewed_at), JSON.stringify(card.fsrs))
    if (!card.last_review_at || Date.parse(input.reviewed_at) >= Date.parse(card.last_review_at)) {
      return ok(wire('cards', store.put('cards', { ...card, fsrs: input.fsrs, due_at: wireTime(input.due_at), last_review_at: wireTime(input.reviewed_at) })))
    }
    return ok(wire('cards', card))
  }

  /** Snapshot plus every update since. The API never decodes Yjs: applying them all is correct in any order, with duplicates. */
  function documentOf(item: Row) {
    const snapshot = store.db.prepare('SELECT snapshot FROM item_snapshots WHERE item_id = ?').get(item.id) as { snapshot: string | null } | undefined
    const updates = store.db.prepare('SELECT id, body, created_at FROM item_updates WHERE item_id = ? ORDER BY seq').all(item.id) as { id: string; body: string; created_at: string }[]
    return { snapshot: snapshot?.snapshot ?? null, updates: updates.map((u) => ({ id: u.id, update: u.body, created_at: u.created_at })) }
  }

  function pushUpdate(item: Row, input: Record<string, any>): Response {
    if (typeof input.update !== 'string' || !input.update || input.update.length > MAX_UPDATE_BYTES || !BASE64.test(input.update)) throw new Invalid({ update: ['The update field is invalid.'] })
    if (input.id != null && !(typeof input.id === 'string' && UUID.test(input.id))) throw new Invalid({ id: ['The id field must be a valid UUID.'] })
    if (item.kind !== 'page' && item.kind !== 'board') throw new Invalid({ update: ['Only pages and boards have documents.'] })
    const id = (input.id as string | null | undefined) ?? crypto.randomUUID()
    const existing = store.db.prepare('SELECT id, body, created_at FROM item_updates WHERE id = ? AND item_id = ?').get(id, item.id) as { id: string; body: string; created_at: string } | undefined
    if (existing) return ok({ id: existing.id, update: existing.body, created_at: existing.created_at }, 201)
    const createdAt = wireTime(Date.now())
    store.db.prepare('INSERT INTO item_updates (id, item_id, body, created_at) VALUES (?, ?, ?, ?)').run(id, item.id, input.update, createdAt)
    // The page's row moves too, so `/changes` says this document has something new.
    store.put('items', item)
    return ok({ id, update: input.update, created_at: createdAt }, 201)
  }

  return {
    store,
    capabilities,

    async handle(req: Request): Promise<Response> {
      const url = new URL(req.url)
      const path = url.pathname.replace(/^\/api/, '').replace(/\/+$/, '') || '/'
      try {
        return await route(req, url, path, requestOrigin(req))
      } catch (error) {
        if (error instanceof HttpFailure) return json(error.body, error.status)
        if (error instanceof Invalid) return json({ message: error.message, errors: error.errors, ...(error.code ? { code: error.code } : {}) }, 422)
        const safePath = redactSecretPath(path)
        const storage = classifyStorageError(error)
        if (storage) {
          note({ kind: 'storage', action: 'api', outcome: 'error', code: storage.code, path: safePath, method: req.method })
          return json({ code: storage.code, message: storage.message, hint: storage.hint, retryable: storage.retryable }, storage.status)
        }
        if (error instanceof UpstreamError) return message(error.message, error.status)
        const detail = error instanceof Error ? redactSecretPath(error.stack ?? error.message) : String(error)
        console.error('api', req.method, safePath, detail)
        return message('Something went wrong on this computer.', 500)
      }
    },


    /** Let lessons being written finish, for tests. */
    settled: () => writer.settled(),

    close: () => { folders.stop(); store.close() },
  }
}
