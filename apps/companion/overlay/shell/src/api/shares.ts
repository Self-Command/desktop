// Read-only course share links on a single-user instance.
//
// The hosted app shares a course into a class (members, copies, a feed). A single-user instance has no class: a
// link opens the course read-only to whoever holds the token, the only member is the owner, and the multi-user
// actions (join, leave, share with class) answer with one plain single-user refusal. Codes are 192-bit random
// tokens in the path — the same bearer-less shape as the calendar feed — with a default 30-day expiry and
// immediate revocation.
import { randomBytes, randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'
import { serveFile } from './files.ts'
import { byPosition, blockWire, isLive, publicAssessmentWire, RETIRED } from './lessons/wire.ts'
import { logoFile, logoResponse, LOGO_ICON } from './logos.ts'
import { SHARE_TOKEN_MISS_HEADER } from './redact.ts'
import { json, notFound, ok } from './respond.ts'
import { Invalid, UUID } from './rules.ts'
import { wireTime, type Row, type Store } from './store.ts'

const DAY = 86_400_000
const DEFAULT_DAYS = 30
const MAX_DAYS = 365
const CODE_SHAPE = /^[A-Za-z0-9_-]{32}$/
const PUBLIC_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
}

export type Observe = (event: { kind: string; action: string; outcome: string; [key: string]: unknown }) => void

export interface SharesDeps {
  userName: string
  filesDir: string
  now?: () => number
  observe?: Observe
}

export interface ShareRow {
  id: string
  subject_id: string
  code: string
  created_at: string
  expires_at: string | null
  rotated_at: string | null
  revoked_at: string | null
}

type ShareState = 'active' | 'expired' | 'revoked'

const firstWord = (name: string): string => name.trim().split(/\s+/)[0] || 'You'

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  return parts.slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join('')
}

const publicJson = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify({ data }), { status, headers: PUBLIC_HEADERS })
/** `tokenMiss` marks a dead or unknown share token; the host strips the header and counts it as a failed guess. */
const publicNotFound = (tokenMiss = false): Response =>
  new Response(JSON.stringify({ message: 'Not found.' }), {
    status: 404,
    headers: { ...PUBLIC_HEADERS, ...(tokenMiss ? { [SHARE_TOKEN_MISS_HEADER]: '1' } : {}) },
  })
const singleUser = (message: string, status = 403): Response =>
  new Response(JSON.stringify({ code: 'single_user', message }), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })

function expiryFrom(input: Record<string, any>, now: number): string | null {
  const raw = input?.expires_in_days
  if (raw === undefined) return wireTime(now + DEFAULT_DAYS * DAY)
  if (raw === null) return null
  if (!Number.isInteger(raw) || raw < 1 || raw > MAX_DAYS) {
    throw new Invalid({ expires_in_days: [`Send a whole number of days from 1 to ${MAX_DAYS}, or null for no expiry.`] })
  }
  return wireTime(now + raw * DAY)
}

const timeOf = (value: unknown): number => (typeof value === 'string' ? Date.parse(value) || Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER)
const byId = (a: Row, b: Row): number => String(a.id).localeCompare(String(b.id))

export function sharesApi(store: Store, deps: SharesDeps) {
  const clock = deps.now ?? (() => Date.now())
  const filesDir = deps.filesDir
  const note: Observe = (event) => {
    try { deps.observe?.(event) } catch { /* logging must never fail the request */ }
  }
  const db = store.db
  const COLUMNS = 'id, subject_id, code, created_at, expires_at, rotated_at, revoked_at'
  const byIdStmt = db.prepare(`SELECT ${COLUMNS} FROM course_shares WHERE id = ?`)
  const byCodeStmt = db.prepare(`SELECT ${COLUMNS} FROM course_shares WHERE code = ?`)
  const liveStmt = db.prepare(`SELECT ${COLUMNS} FROM course_shares WHERE subject_id = ? AND revoked_at IS NULL`)
  const insertStmt = db.prepare('INSERT INTO course_shares (id, subject_id, code, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
  const rotateStmt = db.prepare('UPDATE course_shares SET code = ?, expires_at = ?, rotated_at = ? WHERE id = ?')
  const revokeStmt = db.prepare('UPDATE course_shares SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')

  const displayName = (): string => {
    const stored = store.getMeta<{ name?: string }>('user')?.name
    return typeof stored === 'string' && stored.trim() ? stored.trim() : deps.userName
  }
  const shareUrl = (origin: string, code: string): string => `${origin.replace(/\/+$/, '')}/shared/${code}`
  const stateOf = (row: ShareRow, now: number): ShareState =>
    row.revoked_at ? 'revoked' : row.expires_at && Date.parse(row.expires_at) <= now ? 'expired' : 'active'

  function freshCode(): string {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = randomBytes(24).toString('base64url')
      if (!byCodeStmt.get(code)) return code
    }
    throw new Error('Could not mint a share code.')
  }

  function viewOf(subject: Row, row: ShareRow, origin: string) {
    const name = displayName()
    return {
      id: row.id,
      code: row.code,
      url: shareUrl(origin, row.code),
      title: String(subject.title ?? ''),
      subject_id: subject.id,
      role: 'owner' as const,
      members_count: 1,
      limit: null,
      friends: false,
      members: [{ name, initials: initialsOf(name), hue: 0, you: true, role: 'owner' as const, progress: null }],
      feed: [] as unknown[],
      class: null,
      read_only: true,
      single_user: true,
      created_at: row.created_at,
      expires_at: row.expires_at,
    }
  }

  /** A live, unexpired, unrevoked share and its live course — the only thing a public token may open. */
  function liveShareByCode(rawCode: string): { row: ShareRow; subject: Row } | { reason: 'token' | 'expired' | 'revoked' | 'course' } {
    if (!CODE_SHAPE.test(rawCode)) return { reason: 'token' }
    const row = byCodeStmt.get(rawCode) as ShareRow | undefined
    if (!row) return { reason: 'token' }
    const state = stateOf(row, clock())
    if (state === 'revoked') return { reason: 'revoked' }
    if (state === 'expired') return { reason: 'expired' }
    const subject = store.get('subjects', row.subject_id)
    if (!subject) return { reason: 'course' }
    return { row, subject }
  }

  function createOrGet(subjectId: string, input: Record<string, any>, origin: string): Response {
    const subject = UUID.test(subjectId) ? store.get('subjects', subjectId) : null
    if (!subject) return notFound('Course not found.')
    const now = clock()
    // Validate the request before the idempotent return: a bad expiry is a 422 even when a link already exists.
    const expiresAt = expiryFrom(input, now)
    const live = liveStmt.get(subjectId) as ShareRow | undefined
    if (live) {
      if (stateOf(live, now) === 'active') {
        if (subject.share_id !== live.id) store.put('subjects', { ...subject, share_id: live.id })
        note({ kind: 'shares', action: 'create', outcome: 'ok', reused: true })
        return ok(viewOf(subject, live, origin))
      }
      revokeStmt.run(wireTime(now), live.id)
    }
    const created = wireTime(now)
    const code = freshCode()
    const id = randomUUID()
    insertStmt.run(id, subject.id, code, created, expiresAt)
    const row: ShareRow = { id, subject_id: subject.id, code, created_at: created, expires_at: expiresAt, rotated_at: null, revoked_at: null }
    store.put('subjects', { ...subject, share_id: id })
    note({ kind: 'shares', action: 'create', outcome: 'ok', reused: false, expires: expiresAt !== null })
    return ok(viewOf(subject, row, origin))
  }

  function view(shareId: string, origin: string): Response {
    if (!UUID.test(shareId)) return notFound('Share not found.')
    const row = byIdStmt.get(shareId) as ShareRow | undefined
    if (!row) return notFound('Share not found.')
    const subject = store.get('subjects', row.subject_id)
    if (!subject) return notFound('Share not found.')
    const state = stateOf(row, clock())
    if (state === 'revoked') return json({ code: 'share_revoked', message: 'This share link was revoked.' }, 410)
    if (state === 'expired') {
      // The link is dead; stop the panel from loading it again. A new link is one POST away.
      if (subject.share_id === row.id) store.put('subjects', { ...subject, share_id: null })
      return json({ code: 'share_expired', message: 'This share link has expired.' }, 410)
    }
    note({ kind: 'shares', action: 'read', outcome: 'ok' })
    return ok(viewOf(subject, row, origin))
  }

  function rotate(shareId: string, input: Record<string, any>, origin: string): Response {
    if (!UUID.test(shareId)) return notFound('Share not found.')
    const row = byIdStmt.get(shareId) as ShareRow | undefined
    if (!row) return notFound('Share not found.')
    const subject = store.get('subjects', row.subject_id)
    if (!subject) return notFound('Share not found.')
    if (row.revoked_at) return json({ code: 'share_revoked', message: 'This share link was revoked. Make a new link from the course.' }, 410)
    const now = clock()
    const expiresAt = expiryFrom(input, now)
    const code = freshCode()
    const rotatedAt = wireTime(now)
    rotateStmt.run(code, expiresAt, rotatedAt, shareId)
    if (subject.share_id !== shareId) store.put('subjects', { ...subject, share_id: shareId })
    note({ kind: 'shares', action: 'rotate', outcome: 'ok' })
    return ok(viewOf(subject, { ...row, code, expires_at: expiresAt, rotated_at: rotatedAt }, origin))
  }

  function revoke(shareId: string): Response {
    if (!UUID.test(shareId)) return notFound('Share not found.')
    const row = byIdStmt.get(shareId) as ShareRow | undefined
    if (!row) return notFound('Share not found.')
    if (!row.revoked_at) {
      revokeStmt.run(wireTime(clock()), shareId)
      note({ kind: 'shares', action: 'revoke', outcome: 'ok' })
    }
    const subject = store.get('subjects', row.subject_id)
    if (subject && subject.share_id === shareId) store.put('subjects', { ...subject, share_id: null })
    return new Response(null, { status: 204 })
  }

  function joinShare(rawCode: string): Response {
    const found = liveShareByCode(rawCode)
    if ('reason' in found) {
      note({ kind: 'shares', action: 'join.refused', outcome: 'error', reason: found.reason })
      return notFound('Not found.')
    }
    note({ kind: 'shares', action: 'join.refused', outcome: 'blocked', reason: 'single_user' })
    return singleUser('This is a single-user instance. The link opens the course read-only; there is no class to join.')
  }

  /** join/leave/items/cards exist in the hosted contract; with no other members they answer one refusal. */
  function refuseMulti(shareId: string, op: 'membership' | 'items' | 'cards', text: string): Response {
    if (!UUID.test(shareId)) return notFound('Share not found.')
    const row = byIdStmt.get(shareId) as ShareRow | undefined
    if (!row) return notFound('Share not found.')
    if (!store.get('subjects', row.subject_id)) return notFound('Share not found.')
    const state = stateOf(row, clock())
    if (state === 'revoked') return json({ code: 'share_revoked', message: 'This share link was revoked.' }, 410)
    if (state === 'expired') return json({ code: 'share_expired', message: 'This share link has expired.' }, 410)
    note({ kind: 'shares', action: 'single_user.action', outcome: 'blocked', op })
    return singleUser(text)
  }

  function leave(shareId: string): Response {
    return refuseMulti(shareId, 'membership', 'The owner is the only member of a course on this single-user instance.')
  }

  function shareItem(shareId: string, _input: Record<string, any>): Response {
    return refuseMulti(shareId, 'items', 'Sharing with a class needs other members; this is a single-user instance. Share the read-only link instead.')
  }

  function shareCards(shareId: string, _input: Record<string, any>): Response {
    return refuseMulti(shareId, 'cards', 'Sending cards to a class needs other members; this is a single-user instance. Share the read-only link instead.')
  }

  /** `GET /public/shares/:code`: the card the share page and a chat preview read, plus the course's read-only outline. */
  function publicCard(rawCode: string, origin: string): Response {
    const found = liveShareByCode(rawCode)
    if ('reason' in found) {
      note({ kind: 'shares', action: 'public.read', outcome: 'error', reason: found.reason })
      return publicNotFound(true)
    }
    const { row, subject } = found
    const topics = store.live('topics').filter((t) => t.subject_id === subject.id).sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0) || byId(a, b))
    const deadlines = store.live('deadlines').filter((d) => d.subject_id === subject.id && d.status !== 'cancelled').sort((a, b) => timeOf(a.due_at) - timeOf(b.due_at) || byId(a, b))
    const sessions = store.live('sessions').filter((s) => s.subject_id === subject.id).sort((a, b) => timeOf(a.starts_at) - timeOf(b.starts_at) || byId(a, b))
    const materials = store.live('items').filter((i) => i.subject_id === subject.id && i.meta?.path).sort((a, b) => timeOf(a.created_at) - timeOf(b.created_at) || byId(a, b))
    // The generated lessons live on a course record linked to this subject; read it without creating one.
    const course = (subject.generated_course_id ? store.rec('course', Number(subject.generated_course_id)) : null)
      ?? store.recs('course').find((c) => c.settings?.companion_subject_id === subject.id)
      ?? null
    const nodesByTopic = new Map((course ? store.recs('node', course.id) : []).filter((n) => n.topic_id).map((n) => [String(n.topic_id), n]))
    const lessonsOf = (topic: Row) => {
      const node = nodesByTopic.get(String(topic.id))
      if (!node) return []
      const blocks = store.recs('block', node.id).filter((b) => b.position !== RETIRED).sort(byPosition)
      const assessments = store.recs('assessment', node.id).filter(isLive).sort(byPosition)
      return [{
        id: node.id,
        key: node.key,
        title: node.title,
        summary: node.summary ?? null,
        status: node.status,
        position: node.position ?? 0,
        blocks: blocks.map((b) => blockWire(b)),
        assessments: assessments.map(publicAssessmentWire),
      }]
    }
    const icon = typeof subject.icon === 'string' && subject.icon ? subject.icon : null
    const logo = icon && LOGO_ICON.test(icon) ? `${origin.replace(/\/+$/, '')}/api/public/shares/${row.code}/logo` : null
    const card = {
      code: row.code,
      title: String(subject.title ?? ''),
      course_code: subject.code ?? null,
      color: subject.color ?? 'c8',
      by: firstWord(displayName()),
      topics: topics.length,
      files: materials.length,
      dates: deadlines.length,
      members: 1,
      url: shareUrl(origin, row.code),
      read_only: true,
      expires_at: row.expires_at,
      logo_url: logo,
      course: {
        title: String(subject.title ?? ''),
        code: subject.code ?? null,
        color: subject.color ?? 'c8',
        icon,
        lecturer: subject.lecturer ?? null,
        format: subject.format ?? 'weeks',
        updated_at: subject.updated_at ?? row.created_at,
        topics: topics.map((t) => ({
          id: t.id,
          parent_id: t.parent_id ?? null,
          title: t.title,
          summary: t.summary ?? null,
          position: t.position ?? 0,
          lessons: lessonsOf(t),
        })),
        deadlines: deadlines.map((d) => ({ id: d.id, title: d.title, kind: d.kind, due_at: d.due_at ?? null, weight_pct: d.weight_pct ?? null, status: d.status })),
        sessions: sessions.map((s) => ({ id: s.id, title: s.title, starts_at: s.starts_at, ends_at: s.ends_at, location: s.location ?? null, cancelled: Boolean(s.cancelled) })),
        materials: materials.map((i) => ({
          id: i.id,
          title: i.title ?? '',
          kind: i.kind,
          mime: i.meta?.mime ?? null,
          size: i.meta?.size ?? null,
          created_at: i.created_at,
          url: `/api/public/shares/${row.code}/files/${i.id}`,
        })),
      },
    }
    note({ kind: 'shares', action: 'public.read', outcome: 'ok', topics: topics.length, deadlines: deadlines.length, files: materials.length })
    return publicJson(card)
  }

  function publicLogo(rawCode: string): Response {
    const found = liveShareByCode(rawCode)
    if ('reason' in found) {
      note({ kind: 'logo', action: 'read', outcome: 'error', via: 'share', reason: found.reason })
      return publicNotFound(true)
    }
    const match = String(found.subject.icon ?? '').match(LOGO_ICON)
    if (!match) {
      note({ kind: 'logo', action: 'read', outcome: 'error', via: 'share', reason: 'none' })
      return publicNotFound()
    }
    const file = logoFile(filesDir, match[1]!)
    if (!file) {
      note({ kind: 'logo', action: 'read', outcome: 'error', via: 'share', reason: 'missing' })
      return publicNotFound()
    }
    note({ kind: 'logo', action: 'read', outcome: 'ok', via: 'share' })
    return logoResponse(file, { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
  }

  function publicFile(rawCode: string, itemId: string, range: string | null): Response {
    const found = liveShareByCode(rawCode)
    if ('reason' in found) {
      note({ kind: 'shares', action: 'public.file', outcome: 'error', reason: found.reason })
      return publicNotFound(true)
    }
    if (!UUID.test(itemId)) return publicNotFound()
    const item = store.get('items', itemId)
    if (!item || item.subject_id !== found.subject.id || !item.meta?.path) return publicNotFound()
    const response = serveFile(join(filesDir, basename(String(item.meta.path))), item, range)
    if (response.status === 404) {
      note({ kind: 'shares', action: 'public.file', outcome: 'error', reason: 'file' })
      return publicNotFound()
    }
    response.headers.set('cache-control', 'no-store')
    response.headers.set('referrer-policy', 'no-referrer')
    response.headers.set('x-content-type-options', 'nosniff')
    note({ kind: 'shares', action: 'public.file', outcome: 'ok' })
    return response
  }

  return { createOrGet, view, rotate, revoke, join: joinShare, leave, shareItem, shareCards, publicCard, publicLogo, publicFile }
}
