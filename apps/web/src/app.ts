// The web host: one Node process answering the companion SPA from disk and every /api/* route through the same
// createApi() the desktop runs in-process. This file owns only what Electron used to: the HTTP listener, the
// single-user sign-in, the data root, the server Vault, the egress guard, and the local acceptance log.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { observeLlm } from '@bilimind/engine/llm'
import { enableBlockTypes } from '@bilimind/core'
import { createApi, me, type IntegrationOptions } from '../../companion/merged/shell/src/api/handler.ts'
import type { FolderDeps } from '../../companion/merged/shell/src/api/lessons/folder.ts'
import { serveStatic } from '../../companion/merged/shell/src/main/static.ts'
import { classifyStorageError } from '../../companion/merged/shell/src/api/storage.ts'
import { MigrationFailedError, SCHEMA_VERSION, SchemaTooNewError, schemaVersionOf, type Migration } from '../../companion/merged/shell/src/api/store.ts'
import { createAcceptanceLog, type AcceptanceLog } from './log.ts'
import { bearerToken, createAuth, loadPassword, LoginLimiter, type PasswordConfig } from './auth.ts'
import { createVault, loadMasterKey, type MasterKey } from './vault.ts'
import { installEgressGuard } from './egress.ts'
import { webFolderDeps } from './folders.ts'
import { toRequest, writeResponse } from './http.ts'
import { snapshotDatabase } from './backup.ts'
import { createDataApi, type DataFaults } from './data-api.ts'
import { toHttpFailure } from './errors.ts'
import { isPublicSharePath, PublicShareLimiter } from './public-limit.ts'
import { releaseHostLock, writeHostLock } from './lock.ts'
import { utcStamp } from './util.ts'
import { redactSecretPath, SHARE_TOKEN_MISS_HEADER } from '../../companion/merged/shell/src/api/redact.ts'

export { redactSecretPath }

export interface WebHostOptions {
  dataDir: string
  spaDir: string
  configDir?: string
  host?: string
  port?: number
  userName?: string
  password?: string
  passwordHash?: string
  masterKey?: string
  trustProxy?: boolean
  cspConnect?: string[]
  version?: string
  seedStarter?: boolean
  /** Tests only: an OpenAI-compatible provider on localhost. Never read from the environment. */
  providerBaseUrl?: string
  /** Third-party integrations: optional YouTube key, a Classroom source, test fetch. */
  integrations?: IntegrationOptions
  /** Tests only: stand in for the SSRF-guarded fetcher used by link previews and calendar imports. */
  unfurlFetch?: typeof fetch
  /** Tests only: force the search scan path to exercise the degraded ladder. */
  disableFts?: boolean
  /** One JSON access line per request on stdout. Off in tests. */
  accessLog?: boolean
  warn?: (message: string) => void
  /** Tests only: a limiter with a virtual clock. */
  limiter?: LoginLimiter
  /** Tests only: a public-share rate limiter with a virtual clock. */
  publicShareLimiter?: PublicShareLimiter
  /** Tests only: a virtual clock for session expiry, share expiry and public-share rate limits. */
  now?: () => number
  /** Offline course export: explicit built player template and object-image folder (default: env or repo/image layout). */
  templatePath?: string
  assetsDir?: string
  /** Tests only: a different migration list, to exercise an upgrade or a failed migration. */
  migrations?: Migration[]
  /** How many in-app backups to keep in data/backups (default BILIMIND_BACKUP_KEEP or 7). */
  backupKeep?: number
  /** Upload limit for restore archives in bytes (default BILIMIND_RESTORE_MAX_BYTES or 2 GiB). */
  restoreMaxBytes?: number
  /** Tests only: fault injection for restore failure paths. */
  faults?: DataFaults
  /** Read-only server import root; defaults to BILIMIND_IMPORT_ROOT (null/'' = not configured). */
  importRoot?: string | null
  /** Built folder worker; defaults to folder-worker.cjs beside this module. */
  folderWorker?: string
  /** Tests only: override part of the web host's folder dialog/import/build host. */
  folders?: Partial<FolderDeps>
}

export interface WebHost {
  server: Server
  port: number
  url: string
  api: ReturnType<typeof createApi>
  log: AcceptanceLog
  auth: ReturnType<typeof createAuth>
  vault: { available: boolean; source: MasterKey['source'] }
  passwordSource: PasswordConfig['source'] | null
  listen(): Promise<void>
  close(): Promise<void>
}

/** Public API routes answered before the Bearer check. Everything else under /api/ needs a session. */
const SINGLE_USER_REFUSALS: Record<string, string> = {
  '/auth/register': 'This is a single-user instance. Sign-ups are disabled.',
  '/auth/forgot-password': 'This is a single-user instance. Reset the password on the server instead.',
  '/auth/reset-password': 'This is a single-user instance. Reset the password on the server instead.',
}

/** The SPA's session cookie (see `AUTH_COOKIE` in the companion SPA). */
const AUTH_COOKIE = 'bilimind_token'
/** File routes a browser loads directly (img, video, iframe, a[download]): a cookie session may read these only. */
const MEDIA_PATH = /^\/(?:companion-files\/[^/]+|attachments\/[^/]+\/file|companion-logos\/[0-9a-f]{28}|audio\/clips\/[a-f0-9]{64}\.mp3|illustration-files\/\d+\.(?:png|jpg|jpeg|webp))$/
/** The read-only calendar feed: a calendar client has no session, the random token in the path is its only key. */
const FEED_PATH = /^\/companion\/feed\/[^/]{1,200}\.ics$/
const HOST_HEADER = /^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$/
/** Headers every bearer-less public share response carries, including its 405 and 429 answers. */
const PUBLIC_SHARE_HEADERS: Record<string, string> = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }

// The web build enables the two Phase-2 block types that need no external research stage (RFC-0001: exam and
// illustration); audio/speaking/dialogue stay governed by the writer's TTS/STT capability check. Desktop and the
// engine's default fixtures keep the 22-type baseline.
enableBlockTypes(['exam', 'illustration'])
export const WEB_ENABLED_BLOCK_TYPES = ['exam', 'illustration'] as const

function forwardedFirst(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value
  const first = raw?.split(',')[0]?.trim()
  return first && first.length <= 255 ? first : null
}

/**
 * The origin the browser used for this request, so links the API hands back (file_url, attachment urls) resolve on
 * this host. Falls back to the address the listener reported when the Host header is absent or unusable.
 */
function publicBase(req: IncomingMessage, trustProxy: boolean, fallback: string): string {
  if (trustProxy) {
    const proto = forwardedFirst(req.headers['x-forwarded-proto'])?.toLowerCase()
    const host = forwardedFirst(req.headers['x-forwarded-host']) ?? req.headers.host
    if (host && HOST_HEADER.test(host)) return `${proto === 'https' ? 'https' : 'http'}://${host}`
  }
  const host = req.headers.host
  if (host && HOST_HEADER.test(host)) return `http://${host}`
  return fallback
}

function sessionCookie(header: string | undefined): string | null {
  if (!header) return null
  for (const part of header.split(';')) {
    const at = part.indexOf('=')
    if (at < 0 || part.slice(0, at).trim() !== AUTH_COOKIE) continue
    const raw = part.slice(at + 1).trim()
    if (!raw) return null
    try { return decodeURIComponent(raw) } catch { return null }
  }
  return null
}

function clientKey(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const header = req.headers['x-forwarded-for']
    const first = (Array.isArray(header) ? header[0] : header)?.split(',')[0]?.trim()
    if (first && first.length <= 64) return first
  }
  return req.socket.remoteAddress ?? 'unknown'
}

function requestIdOf(req: IncomingMessage): string {
  const raw = req.headers['x-request-id']
  const value = Array.isArray(raw) ? raw[0] : raw
  return typeof value === 'string' && /^[A-Za-z0-9._-]{8,128}$/.test(value) ? value : randomUUID()
}

async function sendJson(res: ServerResponse, method: string, status: number, body: unknown, headers: Record<string, string> = {}): Promise<void> {
  const payload = JSON.stringify(body)
  const all: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  }
  for (const [name, value] of Object.entries(all)) res.setHeader(name, value)
  res.statusCode = status
  if (method === 'HEAD') { res.end(); return }
  res.end(payload)
}

export function createWebHost(options: WebHostOptions): WebHost {
  const dataDir = resolve(options.dataDir)
  const configDir = resolve(options.configDir ?? join(dataDir, 'config'))
  const backupsDir = join(dataDir, 'backups')
  const spaDir = resolve(options.spaDir)
  const host = options.host ?? '127.0.0.1'
  const port = options.port ?? 3000
  const userName = options.userName ?? 'You'
  const version = options.version ?? '0.0.0'
  const trustProxy = options.trustProxy ?? false
  const cspConnect = options.cspConnect ?? []
  const accessLog = options.accessLog ?? false
  const warn = options.warn ?? ((message: string) => console.warn(`[bilimind-web] ${message}`))

  for (const dir of [dataDir, configDir, join(dataDir, 'files'), backupsDir, join(dataDir, 'logs')]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
  }
  // Engine fallbacks that call loadConfig() must stay inside the data root and never pick the BiliMind free service.
  process.env.BILIMIND_HOME = configDir
  process.env.BILIMIND_FREE = '0'

  const log = createAcceptanceLog(join(dataDir, 'logs', 'acceptance.jsonl'))
  const ledgerPath = join(configDir, 'ledger.jsonl')

  const migrations = options.migrations
  const targetSchema = migrations ? migrations.reduce((max, step) => Math.max(max, step.version), 0) : SCHEMA_VERSION
  type Mounted = { api: ReturnType<typeof createApi>; auth: ReturnType<typeof createAuth> }
  let mounted: Mounted
  let mount: (seed: boolean | undefined) => Mounted
  let master: MasterKey = { key: null, source: 'none' }
  let vault = createVault(null)
  let password: PasswordConfig | null = null
  let guardedFetch: typeof fetch = fetch
  let preMigrationSnapshot: string | null = null
  let existingVersion: number | null = null

  writeHostLock(dataDir)
  try {
    // The store migrates the schema when it opens. A pending migration gets a consistent snapshot first; if that
    // snapshot cannot be written the upgrade stops here, before the database is touched.
    const dbPath = join(dataDir, 'companion.db')
    existingVersion = schemaVersionOf(dbPath)
    if (existingVersion !== null && existingVersion > targetSchema) throw new SchemaTooNewError(existingVersion, targetSchema)
    if (existingVersion !== null && existingVersion < targetSchema) {
      const stamp = utcStamp()
      let name = `pre-migration-v${existingVersion}-${stamp}.db`
      for (let n = 2; existsSync(join(backupsDir, name)); n += 1) name = `pre-migration-v${existingVersion}-${stamp}-${n}.db`
      try {
        snapshotDatabase(dbPath, join(backupsDir, name))
      } catch (error) {
        log.record({ kind: 'backup', action: 'pre-migration', outcome: 'error', message: error instanceof Error ? error.message : String(error) })
        throw error
      }
      preMigrationSnapshot = name
      log.record({ kind: 'backup', action: 'pre-migration', outcome: 'ok', from_schema: existingVersion, to_schema: targetSchema, file: name })
    }

    master = loadMasterKey(options.masterKey, dataDir)
    vault = createVault(master.key)
    if (!vault.available) warn('no master key (BILIMIND_MASTER_KEY or data/master.key): keys.json stays 0600 plaintext and Settings says so.')

    password = loadPassword({ envHash: options.passwordHash, envPassword: options.password, file: join(dataDir, 'auth.json'), warn })
    if (!password) warn('no password configured: POST /api/auth/login answers 503 until BILIMIND_PASSWORD_HASH or BILIMIND_PASSWORD is set.')

    guardedFetch = installEgressGuard((blockedHost) => {
      log.record({ kind: 'server', action: 'egress_blocked', outcome: 'blocked', host: blockedHost })
    })
  } catch (error) {
    releaseHostLock(dataDir)
    throw error
  }

  observeLlm((observation) => {
    const event: { kind: string; action: string; outcome: string; [key: string]: unknown } = {
      kind: 'ai',
      action: observation.stage,
      outcome: observation.ok ? 'ok' : observation.blocked ? 'blocked' : 'error',
      provider: observation.provider,
      model: observation.model,
    }
    if (observation.cached !== undefined) event.cached = observation.cached
    if (observation.cost_usd !== undefined) event.cost_usd = observation.cost_usd
    if (observation.prompt_tokens !== undefined) event.prompt_tokens = observation.prompt_tokens
    if (observation.completion_tokens !== undefined) event.completion_tokens = observation.completion_tokens
    if (observation.duration_ms !== undefined) event.duration_ms = observation.duration_ms
    if (observation.category) event.category = observation.category
    if (observation.message) event.message = observation.message
    log.record(event)
  })

  const importRoot = options.importRoot !== undefined ? options.importRoot : (process.env.BILIMIND_IMPORT_ROOT ?? null)
  const workerPath = options.folderWorker ?? join(dirname(fileURLToPath(import.meta.url)), 'folder-worker.cjs')
  const folders: FolderDeps = {
    ...webFolderDeps({ importRoot, dataDir, configDir, workerPath, warn }),
    ...(options.folders ?? {}),
  }

  mount = (seed: boolean | undefined): Mounted => {
    const api = createApi({
      dataDir,
      configDir,
      userName,
      vault,
      fallbackFetch: guardedFetch,
      observe: (event) => {
        const path = (event as { path?: unknown }).path
        log.record(typeof path === 'string' ? { ...event, path: redactSecretPath(path) } : event)
      },
      folders,
      ...(migrations ? { migrations } : {}),
      ...(seed !== undefined ? { seedStarter: seed } : options.seedStarter !== undefined ? { seedStarter: options.seedStarter } : {}),
      ...(options.providerBaseUrl ? { baseUrl: options.providerBaseUrl } : {}),
      ...(options.integrations ? { integrations: options.integrations } : {}),
      ...(options.unfurlFetch ? { unfurlFetch: options.unfurlFetch } : {}),
      ...(options.disableFts ? { disableFts: true } : {}),
      ...(options.now ? { now: options.now } : {}),
      ...(options.templatePath || options.assetsDir
        ? { offline: { ...(options.templatePath ? { templatePath: options.templatePath } : {}), ...(options.assetsDir ? { assetsDir: options.assetsDir } : {}) } }
        : {}),
    })
    const auth = createAuth({
      db: api.store.db,
      password,
      me: () => me(api.store, userName) as unknown as Record<string, unknown>,
      ...(options.limiter ? { limiter: options.limiter } : {}),
      ...(options.now ? { now: options.now } : {}),
    })
    return { api, auth }
  }

  try {
    mounted = mount(options.seedStarter)
  } catch (error) {
    releaseHostLock(dataDir)
    if (error instanceof MigrationFailedError) {
      log.record({ kind: 'migration', action: 'schema', outcome: 'error', message: error.message, version: error.version, from: error.from })
      const wrapped = new Error(`${error.message} Pre-migration snapshot: ${preMigrationSnapshot ? `backups/${preMigrationSnapshot}` : 'none'}.`) as Error & { code?: string; hint?: string }
      wrapped.code = 'migration_failed'
      wrapped.hint = error.hint
      throw wrapped
    }
    log.record({ kind: 'migration', action: 'schema', outcome: 'error', message: error instanceof Error ? error.message : String(error) })
    throw error
  }
  if (preMigrationSnapshot) log.record({ kind: 'migration', action: 'schema', outcome: 'ok', from: existingVersion, to: targetSchema, snapshot: preMigrationSnapshot })

  const dataApi = createDataApi({
    dataDir,
    configDir,
    backupsDir,
    version,
    schemaVersion: targetSchema,
    ...(migrations ? { migrations } : {}),
    ...(options.backupKeep !== undefined ? { keep: options.backupKeep } : {}),
    ...(options.restoreMaxBytes !== undefined ? { maxRestoreBytes: options.restoreMaxBytes } : {}),
    ...(options.faults ? { faults: options.faults } : {}),
    log,
    db: () => mounted.api.store.db,
    closeStore: () => { mounted.api.close() },
    openStore: (opts) => { mounted = mount(opts?.seed === false ? false : options.seedStarter) },
    invalidateStore: () => { mounted.api.store.invalidate() },
    sessionOf: (token) => (token ? mounted.auth.verify(token) : null),
  })
  const publicLimiter = options.publicShareLimiter ?? new PublicShareLimiter({}, options.now ?? (() => Date.now()))

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const started = Date.now()
    const requestId = requestIdOf(req)
    res.setHeader('x-request-id', requestId)
    const method = (req.method ?? 'GET').toUpperCase()
    const url = new URL(req.url ?? '/', 'http://localhost')
    const pathname = url.pathname
    let status = 500
    try {
      const isApi = pathname === '/api' || pathname.startsWith('/api/')
      if (!isApi) {
        const response = await serveStatic(spaDir, { method, pathname }, cspConnect)
        status = response.status
        await writeResponse(res, response, method)
        return
      }

      const apiPath = pathname.replace(/^\/api/, '').replace(/\/+$/, '') || '/'
      if (apiPath === '/health') {
        if (method !== 'GET' && method !== 'HEAD') {
          status = 405
          await sendJson(res, method, 405, { message: 'Method not allowed.' })
          return
        }
        status = 200
        await sendJson(res, method, 200, { ok: true, version, time: new Date().toISOString() })
        return
      }

      const controller = new AbortController()
      res.on('close', () => { if (!res.writableEnded) controller.abort() })
      const base = publicBase(req, trustProxy, `http://${hostForUrl}:${actualPort}`)
      // Built lazily: the data routes read the raw request stream themselves (restore uploads can be large).
      let request: Request | null = null
      const webRequest = (): Request => (request ??= toRequest(req, controller.signal, base))

      // The read-only calendar feed is the one authenticated-by-token route: GET/HEAD only, no session needed.
      if ((method === 'GET' || method === 'HEAD') && FEED_PATH.test(apiPath)) {
        const response = await mounted.api.handle(webRequest())
        status = response.status
        await writeResponse(res, response, method)
        return
      }

      // A shared course's public page reads by token alone (no session): GET/HEAD only, always rate-limited.
      if (isPublicSharePath(apiPath)) {
        if (method !== 'GET' && method !== 'HEAD') {
          status = 405
          await sendJson(res, method, 405, { message: 'Method not allowed.' }, PUBLIC_SHARE_HEADERS)
          return
        }
        const key = clientKey(req, trustProxy)
        const verdict = publicLimiter.check(key)
        if (!verdict.allowed) {
          const retry = verdict.retryAfter ?? 1
          status = 429
          await sendJson(res, method, 429, {
            message: `Too many requests. Wait ${retry} second${retry === 1 ? '' : 's'} and try again.`,
            retry_after: retry,
          }, { 'retry-after': String(retry), ...PUBLIC_SHARE_HEADERS })
          return
        }
        const response = await mounted.api.handle(webRequest())
        // Only a dead/unknown token counts as a failed guess; a valid link's missing file or logo does not.
        const tokenMiss = response.headers.get(SHARE_TOKEN_MISS_HEADER) === '1'
        if (tokenMiss) response.headers.delete(SHARE_TOKEN_MISS_HEADER)
        if (tokenMiss) publicLimiter.fail(key)
        else if (response.status < 500) publicLimiter.succeed(key)
        status = response.status
        await writeResponse(res, response, method)
        return
      }

      if (apiPath === '/auth/login') {
        if (method !== 'POST') {
          status = 405
          await sendJson(res, method, 405, { message: 'Method not allowed.' })
          return
        }
        let input: unknown = null
        try {
          const text = await webRequest().text()
          input = text ? JSON.parse(text) : null
        } catch { input = null }
        const outcome = mounted.auth.login(input, clientKey(req, trustProxy))
        if (outcome.event) log.record({ kind: 'auth', action: 'login', outcome: outcome.event.outcome })
        status = outcome.status
        await sendJson(res, method, outcome.status, outcome.body, outcome.headers)
        return
      }

      const refusal = SINGLE_USER_REFUSALS[apiPath]
      if (refusal) {
        status = 403
        await sendJson(res, method, 403, { message: refusal })
        return
      }

      const bearer = bearerToken(req.headers.authorization ?? null)
      // Media tags and download links cannot carry an Authorization header, so the session cookie is accepted for the
      // two read-only file routes — never for another route and never for a write.
      const cookie = !bearer && (method === 'GET' || method === 'HEAD') && MEDIA_PATH.test(apiPath) ? sessionCookie(req.headers.cookie) : null
      const token = bearer ?? cookie
      const session = token ? mounted.auth.verify(token) : null
      if (!token || !session) {
        status = 401
        await sendJson(res, method, 401, { message: 'Sign in to continue.' }, { 'www-authenticate': 'Bearer' })
        return
      }

      if (apiPath === '/auth/logout') {
        if (method !== 'POST') {
          status = 405
          await sendJson(res, method, 405, { message: 'Method not allowed.' })
          return
        }
        mounted.auth.revoke(token)
        log.record({ kind: 'auth', action: 'logout', outcome: 'ok' })
        status = 204
        await writeResponse(res, new Response(null, { status: 204 }), method)
        return
      }

      if (apiPath === '/logs') {
        if (method !== 'GET') {
          status = 405
          await sendJson(res, method, 405, { message: 'Method not allowed.' })
          return
        }
        const since = url.searchParams.get('since') || undefined
        if (since && Number.isNaN(Date.parse(since))) {
          status = 400
          await sendJson(res, method, 400, { message: 'since must be an RFC3339 time.' })
          return
        }
        const kind = url.searchParams.get('kind') || undefined
        const limitRaw = Number(url.searchParams.get('limit') ?? 100)
        const limit = Number.isFinite(limitRaw) ? Math.min(1000, Math.max(1, Math.trunc(limitRaw))) : 100
        const { events, total } = log.query({ ...(kind ? { kind } : {}), ...(since ? { since } : {}), limit })
        status = 200
        await sendJson(res, method, 200, { data: { generated_at: new Date().toISOString(), summary: log.summary(ledgerPath), total, events } })
        return
      }

      if (apiPath === '/logs/export') {
        if (method !== 'GET') {
          status = 405
          await sendJson(res, method, 405, { message: 'Method not allowed.' })
          return
        }
        const format = url.searchParams.get('format') === 'json' ? 'json' : 'jsonl'
        const exported = log.export(format, ledgerPath)
        status = 200
        await writeResponse(res, new Response(exported.body, {
          status: 200,
          headers: {
            'content-type': exported.contentType,
            'content-disposition': `attachment; filename="${exported.filename}"`,
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          },
        }), method)
        return
      }

      if (apiPath === '/data' || apiPath.startsWith('/data/')) {
        const dataResponse = await dataApi.handle(req, method, apiPath, token)
        if (dataResponse) {
          status = dataResponse.status
          await writeResponse(res, dataResponse, method)
          return
        }
      }

      if (apiPath === '/jobs' || apiPath.startsWith('/jobs/')) {
        const jobsResponse = dataApi.handleJobLedger(method, apiPath, url.searchParams)
        if (jobsResponse) {
          status = jobsResponse.status
          await writeResponse(res, jobsResponse, method)
          return
        }
      }

      const response = await mounted.api.handle(webRequest())
      status = response.status
      await writeResponse(res, response, method)
    } catch (error) {
      const failure = toHttpFailure(error)
      const message = error instanceof Error ? error.message : String(error)
      const safePath = redactSecretPath(pathname)
      const storage = classifyStorageError(error)
      if (storage) log.record({ kind: 'storage', action: 'request', outcome: 'error', code: storage.code, path: safePath, message })
      else if (failure.status >= 500 && !req.destroyed) log.record({ kind: 'error', action: 'request', outcome: 'error', message, path: safePath })
      if (!res.headersSent) {
        status = failure.status
        await sendJson(res, method, failure.status, failure.body).catch(() => undefined)
      } else {
        res.destroy()
      }
      if (accessLog) console.error(JSON.stringify({ ts: new Date().toISOString(), level: 'error', msg: 'request failed', request_id: requestId, method, path: safePath, error: message.slice(0, 300) }))
    } finally {
      if (accessLog) console.log(JSON.stringify({ ts: new Date().toISOString(), level: 'info', msg: 'request', request_id: requestId, method, path: redactSecretPath(pathname), status, duration_ms: Date.now() - started }))
    }
  }

  const server = createServer((req, res) => { void handle(req, res) })
  server.requestTimeout = 600_000
  server.headersTimeout = 60_000
  server.keepAliveTimeout = 65_000

  const pruneTimer = setInterval(() => { try { mounted.auth.prune() } catch { /* best effort */ } }, 3_600_000)
  pruneTimer.unref()

  let listening = false
  let actualPort = port
  let closed = false

  const hostForUrl = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host

  async function listen(): Promise<void> {
    if (listening) return
    await new Promise<void>((resolveListen, reject) => {
      const onError = (error: Error) => { server.off('listening', onListening); reject(error) }
      const onListening = () => { server.off('error', onError); resolveListen() }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(port, host)
    })
    listening = true
    const address = server.address() as AddressInfo | null
    if (address && typeof address === 'object') actualPort = address.port
    log.record({ kind: 'server', action: 'start', outcome: 'ok', version, port: actualPort, vault_encrypted: vault.available, schema_version: targetSchema })
  }

  async function close(): Promise<void> {
    if (closed) return
    closed = true
    clearInterval(pruneTimer)
    if (listening) log.record({ kind: 'server', action: 'stop', outcome: 'ok' })
    await new Promise<void>((resolveClose) => {
      server.close(() => resolveClose())
      server.closeAllConnections?.()
    })
    observeLlm(null)
    mounted.api.close()
    releaseHostLock(dataDir)
  }

  return {
    server,
    get port() { return actualPort },
    get url() { return `http://${hostForUrl}:${actualPort}` },
    get api() { return mounted.api },
    log,
    get auth() { return mounted.auth },
    vault: { available: vault.available, source: master.source },
    passwordSource: password?.source ?? null,
    listen,
    close,
  }
}
