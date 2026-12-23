// app://bilimind/: the companion SPA served from disk, and its API from `api/handler.ts` on the same origin.
//
// A privileged standard scheme rather than file://, because the SPA is built for an origin root: its assets are
// absolute (`/_nuxt/…`), its router needs real paths (`/app/courses/42`), and localStorage, IndexedDB, fetch and
// code caching all want a proper origin. Unknown paths fall back to `200.html`, the shell `nuxt generate` writes for
// client-side routes; a missing *asset* is a 404, never the shell, so a stale chunk fails loudly instead of being
// parsed as HTML.
//
// Cookies do NOT work on this origin (`document.cookie` stays empty on a standard secure custom scheme), so the
// preload installs a small cookie store for the page instead; see preload.ts.
import { protocol } from 'electron'
import { serveStatic } from './static.ts'

export { connectOrigins, contentSecurityPolicy, MIME, resolveInside } from './static.ts'

export const SCHEME = 'app'
export const HOST = 'bilimind'
export const ORIGIN = `${SCHEME}://${HOST}`

/** Must run before `app.ready`. */
export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([{
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, codeCache: true, stream: true },
  }])
}

export function serveSpa(root: string, api: (request: Request) => Promise<Response>, extraConnect: string[] = []): void {
  // The shell is read once per HTML response (it is tiny); the CSP is derived from it each time so a rebuilt SPA
  // in dev never runs under a stale hash.
  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url)
    if (url.host !== HOST) return new Response('Not found', { status: 404 })
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return api(request)
    return serveStatic(root, { method: request.method, pathname: url.pathname }, extraConnect)
  })
}
