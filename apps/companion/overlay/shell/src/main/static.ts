// Serving the SPA from disk, shared by the Electron protocol handler and the Node web host. No Electron here: the
// same resolveInside/MIME/CSP/cache rules answer app://bilimind on the desktop and http(s):// on the web.
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, resolve } from 'node:path'

export const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  // instantiateStreaming refuses anything else
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
}

/**
 * Origins the page may talk to beyond its own, read from the SPA's baked runtime config. The API is this origin, so
 * normally none. Each http(s) origin also allows its ws(s) twin.
 */
export function connectOrigins(shellHtml: string, extra: string[] = []): string[] {
  const config = shellHtml.match(/window\.__NUXT__\.config=(\{[\s\S]*?\})<\/script>/)?.[1] ?? ''
  const found = new Set<string>()
  for (const [url] of config.matchAll(/(?:https?|wss?):\/\/[^"'\s,}]+/g)) {
    try {
      const u = new URL(url)
      found.add(u.origin)
      if (u.protocol === 'http:' || u.protocol === 'https:') found.add(u.origin.replace(/^http/, 'ws'))
    } catch { /* not a URL */ }
  }
  for (const o of extra) if (o) found.add(o)
  return [...found]
}

/**
 * The page's policy. Inline scripts are allowed by hash only (the shell carries three: the import map, the
 * `has-js` flag and the runtime config), never 'unsafe-inline'. Styles keep 'unsafe-inline' because Vue, TipTap
 * and the board engine all set inline styles. Images may come from any https host (a pasted link's picture);
 * everything else stays on this origin and the configured API.
 */
export function contentSecurityPolicy(html: string, connect: string[]): string {
  const hashes = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(([, attrs, body]) => body?.trim() && !/\bsrc=/i.test(attrs!) && !/type=["']?application\/(?:ld\+)?json/i.test(attrs!))
    .map(([, , body]) => `'sha256-${createHash('sha256').update(body!).digest('base64')}'`)
  const api = connect.join(' ')
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' ${hashes.join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https: ${api}`.trim(),
    "font-src 'self' data:",
    `media-src 'self' data: blob: ${api}`.trim(),
    `connect-src 'self' data: blob: ${api}`.trim(),
    "worker-src 'self' blob:",
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

/** The file under `root` for a request path, or null when the path escapes it. */
export function resolveInside(root: string, pathname: string): string | null {
  let decoded: string
  try { decoded = decodeURIComponent(pathname) } catch { return null }
  if (decoded.includes('\0')) return null
  const file = resolve(root, '.' + (decoded.startsWith('/') ? decoded : '/' + decoded))
  const rel = relative(root, file)
  if (rel.startsWith('..') || isAbsolute(rel)) return null
  return file
}

async function isFile(p: string): Promise<boolean> {
  try { return (await stat(p)).isFile() } catch { return false }
}

/** The SPA directory has no 200.html: the web build (or `pnpm spa`) has not run yet. */
export const MISSING_SPA = 'The web interface is not built. Run: BILIMIND_API_BASE=/api pnpm --filter @bilimind/companion spa'

/**
 * One static request for the SPA: a real file under `root`, or `200.html` for a client-side route; a missing asset
 * (anything with a known MIME extension) is a 404, never the shell, so a stale chunk fails loudly.
 */
export async function serveStatic(root: string, request: { method: string; pathname: string }, extraConnect: string[] = []): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 })

  async function html(file: string): Promise<Response> {
    let body: string
    try { body = await readFile(file, 'utf8') } catch { return new Response(MISSING_SPA, { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } }) }
    const csp = contentSecurityPolicy(body, connectOrigins(body, extraConnect))
    return new Response(body, {
      headers: {
        'content-type': MIME['.html']!,
        'content-security-policy': csp,
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff',
      },
    })
  }

  const file = resolveInside(root, request.pathname)
  if (!file) return new Response('Not found', { status: 404 })
  const ext = extname(file).toLowerCase()

  if (await isFile(file)) {
    if (ext === '.html') return html(file)
    const body = await readFile(file)
    return new Response(body, {
      headers: {
        'content-type': MIME[ext] ?? 'application/octet-stream',
        // hashed build assets never change under the same name
        'cache-control': request.pathname.startsWith('/_nuxt/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        'x-content-type-options': 'nosniff',
      },
    })
  }
  // `/app/courses/42` is a route; `/_nuxt/gone.js` is a missing file
  if (ext !== '.html' && MIME[ext]) return new Response('Not found', { status: 404 })
  return html(join(root, '200.html'))
}
