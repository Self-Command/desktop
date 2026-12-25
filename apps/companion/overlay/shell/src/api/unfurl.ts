// `POST /companion/links/unfurl`: what a web link is — title, picture, summary, and (for the apps the SPA can frame)
// an embed URL. Fetching goes through the SSRF guard (`publicFetch`): no loopback, private range, metadata address or
// BiliMind host, checked in the connection's own DNS lookup on every redirect. The parser is a pure function over a
// bounded slice of HTML; nothing here executes or renders remote markup.
import { isIP } from 'node:net'
import { isBiliMindHost, isPrivateAddress, publicFetchFollowing } from './ask/public-fetch.ts'
import { UpstreamError } from './respond.ts'

export const UNFURL_MAX_URL = 2000
export const UNFURL_MAX_BYTES = 512 * 1024
const UNFURL_TIMEOUT_MS = 8000
const TEXT_CAP = 500

export class UnfurlError extends UpstreamError {
  constructor(message: string, status: 422 | 502) {
    super(message, status)
    this.name = 'UnfurlError'
  }
}

export interface LinkPreviewData {
  url: string
  title: string | null
  provider: string | null
  thumbnail: string | null
  embed_url: string | null
  description: string | null
  excerpt: string | null
  site_name: string | null
  type: string | null
}

/** Hosts the SPA's `embedOf` is allowed to frame (must match `EMBED_HOSTS` in companion/imports/links.ts). */
const EMBED_HOSTS = new Set([
  'www.youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com', 'www.loom.com',
  'www.figma.com', 'embed.figma.com', 'www.canva.com', 'docs.google.com',
])

/** Rejects anything that is not a public http(s) link, before a socket is opened. */
export function assertPublicHttpUrl(raw: unknown): URL {
  if (typeof raw !== 'string') throw new UnfurlError('That link is not valid.', 422)
  const text = raw.trim()
  if (!text || text.length > UNFURL_MAX_URL) throw new UnfurlError('That link is not valid.', 422)
  let parsed: URL
  try { parsed = new URL(text) } catch { throw new UnfurlError('That link is not valid.', 422) }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new UnfurlError('Only web links can be previewed.', 422)
  const host = parsed.hostname.replace(/^\[|\]$/g, '')
  if (isBiliMindHost(host)) throw new UnfurlError("This self-hosted instance does not call BiliMind's own services.", 422)
  if (isIP(host) ? isPrivateAddress(host) : host === 'localhost' || host.endsWith('.localhost')) {
    throw new UnfurlError('That link is on a private or local network.', 422)
  }
  return parsed
}

/** The host only — safe to log; the path and query of a link may carry tokens. */
export function hostOf(raw: unknown): string {
  try { return new URL(String(raw)).hostname.toLowerCase().slice(0, 120) } catch { return '' }
}

function youtubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  let id: string | null = null
  if (host === 'youtu.be') id = url.pathname.split('/').filter(Boolean)[0] ?? null
  else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    const parts = url.pathname.split('/').filter(Boolean)
    if (parts[0] === 'watch') id = url.searchParams.get('v')
    else if (['shorts', 'embed', 'live', 'v'].includes(parts[0] ?? '')) id = parts[1] ?? null
  }
  return id && /^[A-Za-z0-9_-]{6,64}$/.test(id) ? id : null
}

function providerOf(url: URL): { provider: string | null; embed: string | null } {
  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com') {
    const id = youtubeId(url)
    return { provider: 'YouTube', embed: id ? `https://www.youtube-nocookie.com/embed/${id}` : null }
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = url.pathname.match(/\/(?:video\/)?(\d{6,})/)
    return { provider: 'Vimeo', embed: m ? `https://player.vimeo.com/video/${m[1]}` : null }
  }
  if (host === 'loom.com') {
    const m = url.pathname.match(/\/share\/([A-Za-z0-9]+)/)
    return { provider: 'Loom', embed: m ? `https://www.loom.com/embed/${m[1]}` : null }
  }
  if (host === 'figma.com') return { provider: 'Figma', embed: null }
  if (host === 'canva.com') return { provider: 'Canva', embed: null }
  if (host === 'docs.google.com') {
    const m = url.pathname.match(/^\/(document|presentation|spreadsheets)\/d\/([A-Za-z0-9_-]+)/)
    if (m) {
      const label = m[1] === 'document' ? 'Google Docs' : m[1] === 'presentation' ? 'Google Slides' : 'Google Sheets'
      return { provider: label, embed: `https://docs.google.com/${m[1]}/d/${m[2]}/preview` }
    }
  }
  return { provider: null, embed: null }
}

function safeEmbed(raw: string | null): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' && EMBED_HOSTS.has(u.hostname.toLowerCase()) ? u.toString() : null
  } catch { return null }
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', copy: '©', reg: '®', trade: '™',
}

function decodeEntities(raw: string): string {
  return raw.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] === '#') {
      const point = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : ''
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? all
  })
}

function text(value: unknown, cap: number): string | null {
  if (typeof value !== 'string') return null
  const clean = decodeEntities(value).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  if (!clean) return null
  return clean.length > cap ? `${clean.slice(0, cap - 1).trimEnd()}…` : clean
}

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {}
  const inner = tag.replace(/^<\s*[a-z0-9:-]+/i, '').replace(/\/?>$/, '')
  const re = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  for (let m = re.exec(inner); m; m = re.exec(inner)) {
    out[m[1]!.toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? ''
  }
  return out
}

function absoluteHttp(raw: string | null | undefined, base: URL): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw.trim(), base)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return u.toString().length <= 2000 ? u.toString() : null
  } catch { return null }
}

/**
 * Read a link preview from HTML. Pure: the caller has already decided the URL and fetched a bounded body.
 * OG tags first, then Twitter cards, then `<title>` / meta description; the body's first paragraphs give `excerpt`.
 */
export function parseLinkPreview(html: string, pageUrl: string): LinkPreviewData {
  let page: URL
  try { page = new URL(pageUrl) } catch { page = new URL('https://invalid.local/') }
  // `<base href>` only moves relative resource URLs; the preview's `url` stays the page's final URL.
  let resourceBase = page
  const baseTag = html.match(/<base\b[^>]*>/i)
  if (baseTag) {
    const href = absoluteHttp(attributes(baseTag[0]).href, page)
    if (href) { try { resourceBase = new URL(href) } catch { /* keep the page URL */ } }
  }

  const meta: Record<string, string> = {}
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attributes(match[0])
    const key = (attrs.property || attrs.name || attrs.itemprop || '').toLowerCase()
    const content = attrs.content
    if (key && content && !(key in meta)) meta[key] = content
  }
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = attributes(match[0])
    if ((attrs.rel ?? '').toLowerCase().split(/\s+/).includes('canonical') && attrs.href && !('canonical' in meta)) meta.canonical = attrs.href
  }

  const titleTag = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  const first = (...values: (string | undefined | null)[]): string | null => values.find((v) => typeof v === 'string' && v.trim() !== '') ?? null
  const title = text(first(meta['og:title'], meta['twitter:title'], meta.title, titleTag), 300)
  const description = text(first(meta['og:description'], meta['twitter:description'], meta.description), TEXT_CAP)
  const siteName = text(first(meta['og:site_name'], meta['application-name']), 120)
  const type = text(first(meta['og:type']), 60)
  const imageRaw = first(meta['og:image:secure_url'], meta['og:image'], meta['twitter:image'], meta['twitter:image:src'])
  const { provider, embed } = providerOf(page)
  let thumbnail = absoluteHttp(imageRaw, resourceBase)
  if (!thumbnail && provider === 'YouTube') {
    const id = youtubeId(page)
    if (id) thumbnail = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
  }

  const body = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
  const paragraphs: string[] = []
  let excerpt = ''
  for (const match of body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const piece = text(match[1], 1000)
    if (!piece || piece.length < 20) continue
    paragraphs.push(piece)
    excerpt = paragraphs.join(' ')
    if (excerpt.length >= TEXT_CAP) break
  }
  if (!excerpt) {
    const stripped = text(body.replace(/<[^>]*>/g, ' '), TEXT_CAP)
    excerpt = stripped ?? ''
  }
  const finalExcerpt = excerpt ? (excerpt.length > TEXT_CAP ? `${excerpt.slice(0, TEXT_CAP - 1).trimEnd()}…` : excerpt) : null

  return {
    url: page.toString(),
    title,
    provider,
    thumbnail,
    embed_url: safeEmbed(embed),
    description,
    excerpt: finalExcerpt,
    site_name: siteName,
    type,
  }
}

async function readCapped(res: Response, limit: number): Promise<string> {
  if (!res.body) return ''
  const reader = res.body.getReader()
  const chunks: Buffer[] = []
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      const take = Math.min(value.byteLength, limit - size)
      if (take > 0) { chunks.push(Buffer.from(value.subarray(0, take))); size += take }
      if (size >= limit) break
    }
  } finally {
    reader.cancel().catch(() => undefined)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function failureOf(error: unknown): UnfurlError {
  const message = error instanceof Error ? error.message : String(error)
  if (/is on a private network|Redirects? too many|redirects too many|Only web links|does not call/i.test(message)) {
    return new UnfurlError(
      /does not call/i.test(message) ? "This self-hosted instance does not call BiliMind's own services."
        : /redirects too many/i.test(message) ? 'That link redirects too many times.'
          : /Only web links/i.test(message) ? 'Only web links can be previewed.'
            : 'That link is on a private or local network.',
      422,
    )
  }
  if (error instanceof Error && error.name === 'TimeoutError') return new UnfurlError('That link took too long to answer.', 502)
  return new UnfurlError('That link could not be reached.', 502)
}

export interface UnfurlDeps {
  /** Tests only: stand in for the SSRF-guarded fetcher. */
  fetch?: typeof fetch
}

/** Fetch and read one link's preview. 422 = refused/invalid (never retry); 502 = upstream/transient (retry later). */
export async function unfurlLink(rawUrl: unknown, deps: UnfurlDeps = {}): Promise<LinkPreviewData> {
  const requestUrl = assertPublicHttpUrl(rawUrl)
  const init: RequestInit = {
    method: 'GET',
    headers: {
      Accept: 'text/html, application/xhtml+xml;q=0.9, */*;q=0.5',
      'User-Agent': 'BiliMind/1.1 (self-hosted link preview)',
    },
    signal: AbortSignal.timeout(UNFURL_TIMEOUT_MS),
  }
  let res: Response
  let finalUrl = requestUrl.toString()
  try {
    if (deps.fetch) {
      res = await deps.fetch(requestUrl.toString(), init)
      finalUrl = res.url || requestUrl.toString()
    } else {
      const out = await publicFetchFollowing(requestUrl.toString(), init)
      res = out.res
      finalUrl = out.url
    }
  } catch (error) {
    throw failureOf(error)
  }
  // The final hop must also pass: a redirect can land on a private or BiliMind host, and a stubbed fetcher may not guard.
  try { assertPublicHttpUrl(finalUrl) } catch (error) {
    if (error instanceof UnfurlError) throw error
    throw new UnfurlError('That link redirects somewhere it should not.', 422)
  }
  if (res.status >= 500) throw new UnfurlError(`That link's site answered with HTTP ${res.status}.`, 502)
  if (!res.ok) throw new UnfurlError(`That link could not be read (HTTP ${res.status}).`, 422)
  const contentType = (res.headers.get('content-type') ?? '').toLowerCase()
  if (contentType && !contentType.includes('html') && !contentType.includes('xhtml')) {
    throw new UnfurlError('Only web pages can be previewed.', 422)
  }
  let html: string
  try { html = await readCapped(res, UNFURL_MAX_BYTES) } catch {
    throw new UnfurlError('That link could not be read.', 502)
  }
  if (!/html/i.test(contentType) && !/^\s*(?:<!doctype\s+html|<html|<head|<body|<meta|<title)/i.test(html)) {
    throw new UnfurlError('Only web pages can be previewed.', 422)
  }
  return parseLinkPreview(html, finalUrl)
}
