// YouTube playlists, server side: `POST /companion/imports/youtube`, the door `exported/app/companion/imports/links.ts`
// calls for a `/playlist?list=…` link. Playlist and video metadata come from the YouTube Data API v3 through the
// SSRF-guarded fetcher; without `BILIMIND_YOUTUBE_API_KEY` the route answers 503 and the client keeps the link as one
// ordinary link. The page is keyed by playlist id and each video by video id (`source_ref`), so importing the same
// playlist again updates in place and adds nothing twice.
import { isIP } from 'node:net'
import { isPrivateAddress, publicFetch } from '../ask/public-fetch.ts'
import { createRow, wire } from '../rows.ts'
import { UUID } from '../rules.ts'
import type { Row, Store } from '../store.ts'
import { IntegrationError, classifyFailure } from './errors.ts'

const MAX_URL = 2000
const MAX_VIDEOS = 200
const MAX_PAGES = 4
const MAX_TITLE = 500
const PLAYLIST_ID = /^[\w-]{12,64}$/
const YOUTUBE_HOSTS = new Set(['youtube.com', 'm.youtube.com', 'music.youtube.com'])
const API_BASE = 'https://www.googleapis.com/youtube/v3'

export const YOUTUBE_NOT_CONFIGURED =
  'YouTube playlist import is not set up on this instance. Add a YouTube Data API key (BILIMIND_YOUTUBE_API_KEY) to the server and try again, or save each video as a link.'

export interface YouTubeImportResult {
  page: Row
  items: Row[]
  created: number
  updated: number
  unchanged: number
}

export interface YouTubeDeps {
  apiKey?: string
  fetch?: typeof fetch
  timeoutMs?: number
}

interface PlaylistDraft {
  id: string
  title: string
  channel: string | null
  description: string | null
}

interface VideoDraft {
  id: string
  title: string
  thumbnail: string | null
}

function invalidUrl(message: string): IntegrationError {
  return new IntegrationError('invalid_url', message, { errors: { url: [message] } })
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  return isIP(host) ? isPrivateAddress(host) : false
}

/** The playlist id, by the same rule as the client's `playlistId()`; refuses private/local and non-YouTube links. */
export function youtubePlaylistId(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > MAX_URL) {
    throw invalidUrl('That doesn’t look like a YouTube playlist link. Use a link like https://www.youtube.com/playlist?list=…')
  }
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw invalidUrl('That doesn’t look like a link. It starts with https://')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw invalidUrl('Only web links can be imported. It starts with https://')
  }
  if (isPrivateHost(url.hostname)) {
    const message = 'That address is on a private network and cannot be imported.'
    throw new IntegrationError('refused', message, { errors: { url: [message] } })
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  if (!YOUTUBE_HOSTS.has(host)) throw invalidUrl('That isn’t a YouTube playlist link. Use a link like https://www.youtube.com/playlist?list=…')
  if (url.pathname.replace(/\/+$/, '') !== '/playlist') {
    throw invalidUrl('That YouTube link isn’t a playlist. Use a link like https://www.youtube.com/playlist?list=…')
  }
  const list = url.searchParams.get('list')
  if (!list || !PLAYLIST_ID.test(list) || list.startsWith('RD')) {
    throw invalidUrl('That YouTube playlist link has no playlist id BiliMind can import.')
  }
  return list
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function safeHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

function youtubeHttpError(status: number, reason: string): IntegrationError {
  if (status === 400 && (reason.includes('key') || reason.includes('invalid'))) {
    return new IntegrationError('auth_failed', 'YouTube did not accept the server’s API key. Check BILIMIND_YOUTUBE_API_KEY.')
  }
  if (status === 401) return new IntegrationError('auth_failed', 'YouTube did not accept the server’s API key. Check BILIMIND_YOUTUBE_API_KEY.')
  if (status === 403) {
    if (reason.includes('quota') || reason.includes('rate') || reason.includes('limit')) {
      return new IntegrationError('rate_limited', 'YouTube is busy right now. Try again in a minute.')
    }
    return new IntegrationError('auth_failed', 'YouTube did not accept the server’s API key. Check BILIMIND_YOUTUBE_API_KEY.')
  }
  if (status === 404) return new IntegrationError('not_found', 'That YouTube playlist is private or does not exist.')
  if (status === 429) return new IntegrationError('rate_limited', 'YouTube is busy right now. Try again in a minute.')
  return new IntegrationError('service_unavailable', 'YouTube did not answer. Try again in a minute.')
}

async function apiGet<T>(url: string, apiKey: string, fetcher: typeof fetch, signal: AbortSignal): Promise<T> {
  let res: Response
  try {
    // The key travels in a header, so it never appears in a URL, access log or trace.
    res = await fetcher(url, { method: 'GET', headers: { accept: 'application/json', 'x-goog-api-key': apiKey }, signal })
  } catch (error) {
    throw classifyFailure(error, 'YouTube did not answer. Try again in a minute.')
  }
  if (!res.ok) {
    let reason = ''
    try {
      const body = await res.json() as { error?: { status?: string; errors?: { reason?: string }[] } }
      reason = `${body?.error?.status ?? ''} ${(body?.error?.errors ?? []).map((entry) => entry?.reason ?? '').join(' ')}`.toLowerCase()
    } catch { /* the upstream body wasn't JSON */ }
    throw youtubeHttpError(res.status, reason)
  }
  try {
    return await res.json() as T
  } catch {
    throw new IntegrationError('service_unavailable', 'YouTube sent something unexpected. Try again in a minute.')
  }
}

const BAD_SUBJECT = 'The selected subject_id is invalid.'

function resolveSubject(store: Store, raw: unknown): Row | null {
  if (raw === undefined || raw === null || raw === '') return null
  if (typeof raw !== 'string' || !UUID.test(raw)) throw new IntegrationError('invalid_url', BAD_SUBJECT, { errors: { subject_id: [BAD_SUBJECT] } })
  const subject = store.get('subjects', raw)
  if (!subject) throw new IntegrationError('invalid_url', BAD_SUBJECT, { errors: { subject_id: [BAD_SUBJECT] } })
  return subject
}

async function readPlaylist(listId: string, apiKey: string, fetcher: typeof fetch, signal: AbortSignal): Promise<{ playlist: PlaylistDraft; videos: VideoDraft[] }> {
  const playlistBody = await apiGet<{ items?: { snippet?: { title?: string; channelTitle?: string; description?: string } }[] }>(
    `${API_BASE}/playlists?part=snippet&id=${encodeURIComponent(listId)}`,
    apiKey,
    fetcher,
    signal,
  )
  const snippet = playlistBody?.items?.[0]?.snippet
  if (!snippet) throw new IntegrationError('not_found', 'That YouTube playlist is private or does not exist.')
  const playlist: PlaylistDraft = {
    id: listId,
    title: cleanText(snippet.title, MAX_TITLE) || `YouTube playlist ${listId}`,
    channel: cleanText(snippet.channelTitle, 200) || null,
    description: cleanText(snippet.description, 5000) || null,
  }

  const videos: VideoDraft[] = []
  const seen = new Set<string>()
  let pageToken: string | undefined
  for (let page = 0; page < MAX_PAGES && videos.length < MAX_VIDEOS; page++) {
    const query = `part=snippet,contentDetails&maxResults=50&playlistId=${encodeURIComponent(listId)}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`
    const body = await apiGet<{ items?: any[]; nextPageToken?: string }>(`${API_BASE}/playlistItems?${query}`, apiKey, fetcher, signal)
    const rows = Array.isArray(body?.items) ? body.items : []
    for (const raw of rows) {
      if (videos.length >= MAX_VIDEOS) break
      const snippetOf = raw?.snippet ?? {}
      const videoId = typeof raw?.contentDetails?.videoId === 'string'
        ? raw.contentDetails.videoId
        : typeof snippetOf?.resourceId?.videoId === 'string' ? snippetOf.resourceId.videoId : ''
      if (!/^[\w-]{6,20}$/.test(videoId) || seen.has(videoId)) continue
      seen.add(videoId)
      const thumbs = snippetOf?.thumbnails ?? {}
      const thumbnail = safeHttpsUrl(thumbs?.high?.url ?? thumbs?.medium?.url ?? thumbs?.default?.url)
      videos.push({
        id: videoId,
        title: cleanText(snippetOf?.title, MAX_TITLE) || `YouTube video ${videoId}`,
        thumbnail,
      })
    }
    pageToken = typeof body?.nextPageToken === 'string' && body.nextPageToken ? body.nextPageToken : undefined
    if (!pageToken) break
  }
  return { playlist, videos }
}

export async function importYouTubePlaylist(store: Store, input: Record<string, unknown>, deps: YouTubeDeps = {}): Promise<YouTubeImportResult> {
  const listId = youtubePlaylistId(input?.url)
  const subject = resolveSubject(store, input?.subject_id)
  const apiKey = deps.apiKey?.trim()
  if (!apiKey) {
    throw new IntegrationError('not_configured', YOUTUBE_NOT_CONFIGURED, { extra: { required_config: ['BILIMIND_YOUTUBE_API_KEY'] } })
  }
  const fetcher = deps.fetch ?? publicFetch
  const signal = AbortSignal.timeout(deps.timeoutMs ?? 8000)
  const { playlist, videos } = await readPlaylist(listId, apiKey, fetcher, signal)

  return store.tx(() => {
    const live = store.live('items')
    const pageRef = `youtube:playlist:${playlist.id}`
    let page = live.find((row) => row.kind === 'page' && row.source_ref === pageRef) ?? null
    const subjectId = page ? (page.subject_id ?? null) : (subject?.id ?? null)
    const youtubeMeta = { playlist_id: playlist.id, channel: playlist.channel }
    if (page) {
      const meta = { ...(page.meta ?? {}), youtube: youtubeMeta }
      if (page.title !== playlist.title || (page.preview ?? null) !== playlist.description || page.meta?.youtube?.channel !== playlist.channel) {
        page = store.put('items', { ...page, title: playlist.title, preview: playlist.description, meta })
      }
    } else {
      const position = Math.max(-1, ...live.filter((row) => (row.subject_id ?? null) === subjectId && (row.parent_id ?? null) === null).map((row) => Number(row.position) || 0)) + 1
      page = createRow(store, 'items', {
        subject_id: subjectId,
        session_id: null,
        topic_id: null,
        parent_id: null,
        kind: 'page',
        title: playlist.title,
        preview: playlist.description,
        meta: { template: 'blank', props: { fresh: true }, youtube: youtubeMeta },
        source: 'import',
        source_ref: pageRef,
        position,
        pinned: false,
      })
    }

    const pageId = page.id
    const children = store.live('items').filter((row) => row.parent_id === pageId && typeof row.source_ref === 'string' && row.source_ref.startsWith('youtube:video:'))
    const byRef = new Map(children.map((row) => [row.source_ref as string, row]))
    let created = 0
    let updated = 0
    let unchanged = 0
    const refs = new Set<string>()
    videos.forEach((video, index) => {
      const ref = `youtube:video:${video.id}`
      refs.add(ref)
      const watchUrl = `https://www.youtube.com/watch?v=${video.id}`
      const link = {
        url: watchUrl,
        title: video.title,
        provider: 'YouTube',
        thumbnail: video.thumbnail,
        embed_url: `https://www.youtube-nocookie.com/embed/${video.id}`,
      }
      const existing = byRef.get(ref)
      if (existing) {
        const previous = existing.meta?.link ?? {}
        const linkChanged = previous.url !== link.url || previous.title !== link.title || previous.provider !== link.provider
          || (previous.thumbnail ?? null) !== link.thumbnail || previous.embed_url !== link.embed_url
        const moved = (existing.subject_id ?? null) !== subjectId || Number(existing.position) !== index
        if (existing.title !== video.title || linkChanged || moved) {
          const meta = { ...(existing.meta ?? {}), url: watchUrl, link }
          store.put('items', { ...existing, subject_id: subjectId, parent_id: pageId, title: video.title, preview: watchUrl, meta, position: index })
          updated++
        } else {
          unchanged++
        }
        return
      }
      createRow(store, 'items', {
        subject_id: subjectId,
        session_id: null,
        topic_id: null,
        parent_id: pageId,
        kind: 'link',
        title: video.title,
        preview: watchUrl,
        meta: { url: watchUrl, link },
        source: 'import',
        source_ref: ref,
        position: index,
        pinned: false,
      })
      created++
    })

    const items = store.live('items')
      .filter((row) => row.parent_id === pageId && refs.has(String(row.source_ref ?? '')))
      .sort((a, b) => Number(a.position) - Number(b.position) || String(a.id).localeCompare(String(b.id)))
      .map((row) => wire('items', row))
    return { page: wire('items', page!), items, created, updated, unchanged }
  })
}
