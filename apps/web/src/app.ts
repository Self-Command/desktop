// The web host: one Node process answering the companion SPA from disk and every /api/* route through the same
// createApi() the desktop runs in-process. This file owns only what Electron used to: the HTTP listener, the
// single-user sign-in, the data root, the server Vault, the egress guard, and the local acceptance log.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { observeLlm } from '@bilimind/engine/llm'
import { createApi, me, type IntegrationOptions } from '../../companion/merged/shell/src/api/handler.ts'
import type { FolderDeps } from '../../companion/merged/shell/src/api/lessons/folder.ts'
import { serveStatic } from '../../companion/merged/shell/src/main/static.ts'
import { createAcceptanceLog, type AcceptanceLog } from './log.ts'
import { bearerToken, createAuth, loadPassword, LoginLimiter, type PasswordConfig } from './auth.ts'
import { createVault, loadMasterKey, type MasterKey } from './vault.ts'
import { installEgressGuard } from './egress.ts'
import { webFolderDeps } from './folders.ts'
import { toRequest, writeResponse } from './http.ts'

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
  /** Tests only: a virtual clock for session expiry. */
  now?: () => number
  /** Offline course export: explicit built player template and object-image folder (default: env or repo/image layout). */
  templatePath?: string
  assetsDir?: string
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
const MEDIA_PATH = /^\/(?:companion-files\/[^/]+|attachments\/[^/]+\/file)$/
/** The read-only calendar feed: a calendar client has no session, the random token in the path is its only key. */
const FEED_PATH = /^\/companion\/feed\/[^/]{1,200}\.ics$/
const FEED_PATH_REDACT = /(\/api\/companion\/feed\/)[^/]+(\.ics)$/
const HOST_HEADER = /^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$/

/** Never write a feed token to a log line. */
function redactFeedPath(pathname: string): string {
  return pathname.replace(FEED_PATH_REDACT, '$1<redacted>$2')
}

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
  const spaDir = resolve(options.spaDir)
  const host = options.host ?? '127.0.0.1'
  const port = options.port ?? 3000
  const userName = options.userName ?? 'You'
  const version = options.version ?? '0.0.0'
  const trustProxy = options.trustProxy ?? false
  const cspConnect = options.cspConnect ?? []
  const accessLog = options.accessLog ?? false
  const warn = options.warn ?? ((message: string) => console.warn(`[bilimind-web] ${message}`))

  for (const dir of [dataDir, configDir, join(dataDir, 'files'), join(dataDir, 'backups'), join(dataDir, 'logs')]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
  }
  // Engine fallbacks that call loadConfig() must stay inside the data root and never pick the BiliMind free service.
  process.env.BILIMIND_HOME = configDir
  process.env.BILIMIND_FREE = '0'

  const master = loadMasterKey(options.masterKey, dataDir)
  const vault = createVault(master.key)
  if (!vault.available) warn('no master key (BILIMIND_MASTER_KEY or data/master.key): keys.json stays 0600 plaintext and Settings says so.')

  const password = loadPassword({ envHash: options.passwordHash, envPassword: options.password, file: join(dataDir, 'auth.json'), warn })
  if (!password) warn('no password configured: POST /api/auth/login answers 503 until BILIMIND_PASSWORD_HASH or BILIMIND_PASSWORD is set.')

  const ledgerPath = join(configDir, 'ledger.jsonl')
  const log = createAcceptanceLog(join(dataDir, 'logs', 'acceptance.jsonl'))

  const guardedFetch = installEgressGuard((blockedHost) => {
    log.record({ kind: 'server', action: 'egress_blocked', outcome: 'blocked', host: blockedHost })
  })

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

  const api = createApi({
    dataDir,
    configDir,
    userName,
    vault,
    fallbackFetch: guardedFetch,
    observe: (event) => { log.record(event) },
    folders,
    ...(options.seedStarter !== undefined ? { seedStarter: options.seedStarter } : {}),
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
      const request = toRequest(req, controller.signal, base)

      // The read-only calendar feed is the one authenticated-by-token route: GET/HEAD only, no session needed.
      if ((method === 'GET' || method === 'HEAD') && FEED_PATH.test(apiPath)) {
        const response = await api.handle(request)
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
          const text = await request.text()
          input = text ? JSON.parse(text) : null
        } catch { input = null }
        const outcome = auth.login(input, clientKey(req, trustProxy))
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

      const bearer = bearerToken(request.headers.get('authorization'))
      // Media tags and download links cannot carry an Authorization header, so the session cookie is accepted for the
      // two read-only file routes — never for another route and never for a write.
      const cookie = !bearer && (method === 'GET' || method === 'HEAD') && MEDIA_PATH.test(apiPath) ? sessionCookie(req.headers.cookie) : null
      const token = bearer ?? cookie
      if (!token || !auth.verify(token)) {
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
        auth.revoke(token)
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

      const response = await api.handle(request)
      status = response.status
      await writeResponse(res, response, method)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const safePath = redactFeedPath(pathname)
      if (!req.destroyed) log.record({ kind: 'error', action: 'request', outcome: 'error', message, path: safePath })
      if (!res.headersSent) {
        status = 500
        await sendJson(res, method, 500, { message: 'Something went wrong on this computer.' }).catch(() => undefined)
      } else {
        res.destroy()
      }
      if (accessLog) console.error(JSON.stringify({ ts: new Date().toISOString(), level: 'error', msg: 'request failed', request_id: requestId, method, path: safePath, error: message.slice(0, 300) }))
    } finally {
      if (accessLog) console.log(JSON.stringify({ ts: new Date().toISOString(), level: 'info', msg: 'request', request_id: requestId, method, path: redactFeedPath(pathname), status, duration_ms: Date.now() - started }))
    }
  }

  const server = createServer((req, res) => { void handle(req, res) })
  server.requestTimeout = 600_000
  server.headersTimeout = 60_000
  server.keepAliveTimeout = 65_000

  const pruneTimer = setInterval(() => { try { auth.prune() } catch { /* best effort */ } }, 3_600_000)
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
    log.record({ kind: 'server', action: 'start', outcome: 'ok', version, port: actualPort, vault_encrypted: vault.available })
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
    api.close()
  }

  return {
    server,
    get port() { return actualPort },
    get url() { return `http://${hostForUrl}:${actualPort}` },
    api,
    log,
    auth,
    vault: { available: vault.available, source: master.source },
    passwordSource: password?.source ?? null,
    listen,
    close,
  }
}
