// Calendar subscription and ICS import.
//
// Feed: a bearer-less, read-only `.ics` URL whose only key is the random token in its path. Every GET renders from
// the live store (changes appear at once), "Make a new link" replaces the token (the old URL is refused at once), and
// nothing a calendar client does can write back. Tokens are never logged.
//
// Import: an `.ics` link (fetched through the SSRF guard) or pasted text becomes slots (weekly classes), sessions
// (concrete class meetings) and deadlines, filed under courses grouped by CATEGORIES / calendar name. Re-importing the
// same source updates by `source_ref` and never duplicates.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import { daysBetween, mondayOf, shiftDay, weekdayOf } from '../../../app/companion/time.ts'
import { isBiliMindHost, isPrivateAddress, publicFetchFollowing } from './ask/public-fetch.ts'
import { json, notFound, ok, UpstreamError } from './respond.ts'
import { createRow, wire } from './rows.ts'
import { Invalid, UUID } from './rules.ts'
import { wireTime, type Row, type Store } from './store.ts'
import { localInstant, validZone, zoneFor } from './zone.ts'

const DAY = 86_400_000
const MAX_ICS_TEXT = 2_000_000
const MAX_ICS_FETCH_BYTES = 1024 * 1024
const FEED_META = 'calendar_feed_token'
const TOKEN_PATH = /^\/companion\/feed\/([A-Za-z0-9_-]{32,128})\.ics$/
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{32,128}$/
const DEADLINE_WORDS = /\b(deadline|due|exam|midterm|final|assignment|quiz|test|submission|homework)\b|作业|截止|考试|测验|期末|期中/i

export interface CalendarDeps {
  /** Tests only: stand in for the SSRF-guarded fetcher. */
  fetch?: typeof fetch
  /** Tests only: clock. */
  now?: () => number
  observe?: (event: { kind: string; action: string; outcome: string; [key: string]: unknown }) => void
}

const shortHash = (value: string): string => createHash('sha256').update(value).digest('hex').slice(0, 16)

function isoOf(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null
  const at = Date.parse(value)
  return Number.isFinite(at) ? new Date(at).toISOString() : null
}

/** Wall-clock parts of an instant in an explicit IANA zone. */
function partsIn(ms: number, zone: string) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
  })
  const out: Record<string, string> = {}
  for (const part of fmt.formatToParts(new Date(ms))) out[part.type] = part.value
  const weekday: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }
  const hour = out.hour === '24' ? '00' : (out.hour ?? '00')
  return { dateKey: `${out.year}-${out.month}-${out.day}`, time: `${hour}:${out.minute}`, weekday: weekday[out.weekday ?? ''] ?? 1 }
}

// ---------------------------------------------------------------- feed (serialize)

function escapeIcs(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
}

function foldLine(line: string): string {
  if (Buffer.byteLength(line, 'utf8') <= 75) return line
  const chunks: string[] = []
  let current = ''
  let used = 0
  let limit = 75
  for (const ch of line) {
    const bytes = Buffer.byteLength(ch, 'utf8')
    if (used + bytes > limit) {
      chunks.push(current)
      current = ''
      used = 0
      limit = 74 // continuation lines start with one space, 75 octets in all
    }
    current += ch
    used += bytes
  }
  if (current) chunks.push(current)
  return chunks.join('\r\n ')
}

const icsUtc = (ms: number): string => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
const icsDate = (dateKey: string): string => dateKey.replace(/-/g, '')

interface FeedEvent {
  uid: string
  summary: string
  description: string | null
  location: string | null
  categories: string
  startMs: number | null
  endMs: number | null
  startDate: string | null
  endDate: string | null
  updatedAt: string | null
}

export interface FeedRenderOptions {
  /** One course's subject id: only rows filed under it. Absent: every course plus unfiled rows. */
  subjectId?: string | null
  /** X-WR-CALNAME; defaults to "BiliMind". */
  calName?: string
  /** Subscription hints (REFRESH-INTERVAL / X-PUBLISHED-TTL). Off for a one-off export. */
  subscribe?: boolean
}

export interface FeedCounts {
  classes: number
  deadlines: number
  tasks: number
}

/** The calendar's content: classes, deadlines and undone plan tasks from the live store. */
export function renderFeed(store: Store, now: number, zone = zoneFor(store), options: FeedRenderOptions = {}): { body: string; events: number; counts: FeedCounts } {
  const scope = options.subjectId ?? null
  const inScope = (subjectId: unknown): boolean => scope === null || subjectId === scope
  const counts: FeedCounts = { classes: 0, deadlines: 0, tasks: 0 }
  const subjects = new Map(store.live('subjects').map((s) => [s.id, s]))
  const headOf = (subjectId: unknown): string => {
    const subject = typeof subjectId === 'string' ? subjects.get(subjectId) : undefined
    return subject ? String(subject.code || subject.title || '').trim() : ''
  }
  const events: FeedEvent[] = []

  for (const s of store.live('sessions')) {
    if (s.cancelled || !inScope(s.subject_id)) continue
    const start = Date.parse(String(s.starts_at ?? ''))
    const end = Date.parse(String(s.ends_at ?? ''))
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue
    const subject = subjects.get(s.subject_id)
    events.push({
      uid: `session-${s.id}@bilimind`,
      summary: [headOf(s.subject_id), String(s.title ?? 'Class')].filter(Boolean).join(' · '),
      description: subject?.code ? String(subject.title ?? '') || null : null,
      location: typeof s.location === 'string' && s.location ? s.location : null,
      categories: 'Class',
      startMs: start, endMs: end, startDate: null, endDate: null, updatedAt: isoOf(s.updated_at),
    })
    counts.classes++
  }

  for (const d of store.live('deadlines')) {
    if (d.status === 'cancelled' || !inScope(d.subject_id)) continue
    const due = Date.parse(String(d.due_at ?? ''))
    if (!Number.isFinite(due)) continue
    const summary = [headOf(d.subject_id), String(d.title ?? 'Deadline')].filter(Boolean).join(' · ')
    const bits = [`Deadline · ${String(d.kind ?? 'other')}`]
    if (typeof d.weight_pct === 'number') bits.push(`${d.weight_pct}%`)
    if (typeof d.scope_note === 'string' && d.scope_note.trim()) bits.push(d.scope_note.trim())
    if (d.all_day) {
      const day = partsIn(due, zone).dateKey
      events.push({ uid: `deadline-${d.id}@bilimind`, summary, description: bits.join(' · '), location: d.location ?? null, categories: 'Deadline', startMs: null, endMs: null, startDate: day, endDate: shiftDay(day, 1), updatedAt: isoOf(d.updated_at) })
    } else {
      events.push({ uid: `deadline-${d.id}@bilimind`, summary, description: bits.join(' · '), location: d.location ?? null, categories: 'Deadline', startMs: due, endMs: due + 30 * 60_000, startDate: null, endDate: null, updatedAt: isoOf(d.updated_at) })
    }
    counts.deadlines++
  }

  const today = partsIn(now, zone).dateKey
  const from = shiftDay(today, -7)
  const to = shiftDay(today, 42)
  for (const t of store.live('plan-tasks')) {
    if (t.done_at || !inScope(t.subject_id)) continue
    const date = typeof t.date === 'string' ? t.date.slice(0, 10) : ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < from || date > to) continue
    const summary = [headOf(t.subject_id), String(t.title ?? 'Study')].filter(Boolean).join(' · ')
    const detail = typeof t.detail === 'string' && t.detail.trim() ? t.detail.trim() : null
    const minutes = Math.max(1, Number(t.minutes) || 30)
    const description = [detail, `Plan · ${minutes} min`].filter(Boolean).join(' · ')
    const clock = typeof t.starts_at === 'string' && /^\d{2}:\d{2}/.test(t.starts_at) ? t.starts_at.slice(0, 5) : null
    if (clock) {
      const start = localInstant(date, clock, zone)
      events.push({ uid: `task-${t.id}@bilimind`, summary, description, location: null, categories: 'Plan', startMs: start, endMs: start + minutes * 60_000, startDate: null, endDate: null, updatedAt: isoOf(t.updated_at) })
    } else {
      events.push({ uid: `task-${t.id}@bilimind`, summary, description, location: null, categories: 'Plan', startMs: null, endMs: null, startDate: date, endDate: shiftDay(date, 1), updatedAt: isoOf(t.updated_at) })
    }
    counts.tasks++
  }

  const stamp = Math.max(now, 0)
  const dtstamp = icsUtc(stamp)
  const sortKey = (e: FeedEvent): number => e.startMs ?? Date.parse(`${e.startDate ?? '1970-01-01'}T00:00:00Z`)
  events.sort((a, b) => sortKey(a) - sortKey(b) || a.uid.localeCompare(b.uid))

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//BiliMind//Self-hosted Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcs(options.calName ?? 'BiliMind')}`,
  ]
  if (options.subscribe !== false) lines.push('REFRESH-INTERVAL;VALUE=DURATION:PT15M', 'X-PUBLISHED-TTL:PT15M')
  for (const e of events) {
    const modified = e.updatedAt ? Date.parse(e.updatedAt) : NaN
    const seq = Number.isFinite(modified) ? Math.floor(modified / 1000) % 2147483647 : 0
    lines.push('BEGIN:VEVENT', `UID:${escapeIcs(e.uid)}`, `DTSTAMP:${dtstamp}`)
    if (e.startDate) {
      lines.push(`DTSTART;VALUE=DATE:${icsDate(e.startDate)}`, `DTEND;VALUE=DATE:${icsDate(e.endDate ?? shiftDay(e.startDate, 1))}`)
    } else {
      lines.push(`DTSTART:${icsUtc(e.startMs!)}`, `DTEND:${icsUtc(e.endMs!)}`)
    }
    lines.push(`SUMMARY:${escapeIcs(e.summary)}`)
    if (e.description) lines.push(`DESCRIPTION:${escapeIcs(e.description)}`)
    if (e.location) lines.push(`LOCATION:${escapeIcs(e.location)}`)
    if (e.categories) lines.push(`CATEGORIES:${escapeIcs(e.categories)}`)
    if (Number.isFinite(modified)) lines.push(`LAST-MODIFIED:${icsUtc(modified)}`)
    lines.push(`SEQUENCE:${seq}`, 'END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return { body: `${lines.map(foldLine).join('\r\n')}\r\n`, events: events.length, counts }
}

// ---------------------------------------------------------------- export (download)

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i

/** One title as a file name every system accepts; same rules as the SPA's export `fileName()`. */
export function fileTitle(title: string, fallback = 'Course'): string {
  const name = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 100)
    .trim()
  if (!name) return fallback
  return WINDOWS_RESERVED.test(name) ? `${name}_` : name
}

/** The UTF-8 file name and an ASCII stand-in for clients that ignore `filename*`. */
export function exportFileName(courseTitle: string | null): { name: string; ascii: string } {
  const title = courseTitle === null ? 'BiliMind' : fileTitle(courseTitle)
  const asciiTitle = title
    .replace(/[^\x20-\x7e]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/-+/g, '-')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
  const asciiBase = /[A-Za-z0-9]/.test(asciiTitle) ? asciiTitle : courseTitle === null ? 'BiliMind' : 'Course'
  return { name: `${title} – calendar.ics`, ascii: `${asciiBase} - calendar.ics` }
}

// ---------------------------------------------------------------- ICS parse

export interface ParsedDate {
  allDay: boolean
  dateKey: string
  time: string | null
  seconds: number
  ms: number
  zone: string | null
  anchor: 'date' | 'utc' | 'zone' | 'floating'
}

export interface ParsedRrule {
  freq: string
  interval: number
  byday: number[]
  untilDate: string | null
  untilMs: number | null
  count: number | null
}

export interface ParsedIcsEvent {
  uid: string
  summary: string
  description: string
  location: string
  categories: string[]
  status: string
  start: ParsedDate
  end: ParsedDate | null
  durationMinutes: number | null
  rrule: ParsedRrule | null
  /** `YYYY-MM-DD` dates excluded by EXDATE; a weekly occurrence on one of them is skipped. */
  exdates: string[]
}

export interface ParsedCalendar {
  name: string | null
  events: ParsedIcsEvent[]
}

function unescapeIcs(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_all, ch: string) => (ch === 'n' || ch === 'N' ? '\n' : ch))
}

function splitProperty(line: string): { name: string; params: Record<string, string>; value: string } | null {
  let quoted = false
  let colon = -1
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') quoted = !quoted
    else if (ch === ':' && !quoted) { colon = i; break }
  }
  if (colon < 0) return null
  const head = line.slice(0, colon)
  const value = line.slice(colon + 1)
  const parts = head.split(';')
  const name = (parts.shift() ?? '').trim().toUpperCase()
  if (!name) return null
  const params: Record<string, string> = {}
  for (const piece of parts) {
    const eq = piece.indexOf('=')
    if (eq < 0) continue
    params[piece.slice(0, eq).trim().toUpperCase()] = piece.slice(eq + 1).trim().replace(/^"|"$/g, '')
  }
  return { name, params, value }
}

function parseIcsDate(value: string, params: Record<string, string>, defaultZone: string): ParsedDate | null {
  const m = value.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/)
  if (!m) return null
  const dateKey = `${m[1]}-${m[2]}-${m[3]}`
  if (Number.isNaN(Date.parse(`${dateKey}T00:00:00Z`))) return null
  if (!m[4]) return { allDay: true, dateKey, time: null, seconds: 0, ms: localInstant(dateKey, '00:00', defaultZone), zone: defaultZone, anchor: 'date' }
  const time = `${m[4]}:${m[5]}`
  const seconds = Number(m[6] ?? '0')
  if (m[7]) {
    const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), seconds)
    return { allDay: false, dateKey, time, seconds, ms, zone: null, anchor: 'utc' }
  }
  const tzid = params.TZID
  if (tzid && validZone(tzid)) {
    return { allDay: false, dateKey, time, seconds, ms: localInstant(dateKey, time, tzid) + seconds * 1000, zone: tzid, anchor: 'zone' }
  }
  return { allDay: false, dateKey, time, seconds, ms: localInstant(dateKey, time, defaultZone) + seconds * 1000, zone: defaultZone, anchor: 'floating' }
}

function parseDurationMinutes(value: string): number | null {
  const m = value.trim().match(/^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i)
  if (!m) return null
  const minutes = Number(m[1] ?? 0) * 7 * 1440 + Number(m[2] ?? 0) * 1440 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0) + Math.ceil(Number(m[5] ?? 0) / 60)
  return minutes > 0 ? Math.min(minutes, 7 * 1440) : null
}

function parseRrule(value: string): ParsedRrule | null {
  const map: Record<string, string> = {}
  for (const piece of value.split(';')) {
    const eq = piece.indexOf('=')
    if (eq > 0) map[piece.slice(0, eq).trim().toUpperCase()] = piece.slice(eq + 1).trim()
  }
  const freq = (map.FREQ ?? '').toUpperCase()
  if (!freq) return null
  const interval = Math.max(1, Math.trunc(Number(map.INTERVAL ?? '1')) || 1)
  const dayCodes: Record<string, number> = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 }
  const byday = (map.BYDAY ?? '').split(',').map((s) => dayCodes[s.trim().toUpperCase().replace(/^[+-]?\d+/, '')] ?? 0).filter(Boolean)
  const until = map.UNTIL ? parseIcsDate(map.UNTIL, {}, 'UTC') : null
  const countRaw = Number(map.COUNT)
  const count = Number.isInteger(countRaw) && countRaw > 0 ? Math.min(500, countRaw) : null
  return {
    freq, interval, byday,
    untilDate: until?.dateKey ?? null,
    untilMs: until && !until.allDay ? until.ms : null,
    count,
  }
}

/** True only when the unfolded text opens with a `BEGIN:VCALENDAR` line; prose that mentions the name is not a calendar. */
function startsVcalendar(text: string): boolean {
  const unfolded = text.replace(/^\uFEFF/, '').replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '')
  const first = unfolded.split('\n').find((line) => line.trim() !== '')
  return first !== undefined && first.trim().toUpperCase() === 'BEGIN:VCALENDAR'
}

/** Parse an `.ics` calendar (unfolding, nested components ignored, cancelled events skipped). */
export function parseIcs(text: string, userZone: string): ParsedCalendar {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '').split('\n')
  let name: string | null = null
  let current: Record<string, { params: Record<string, string>; value: string }> | null = null
  let nested = 0
  const rawEvents: Record<string, { params: Record<string, string>; value: string }>[] = []

  for (const rawLine of lines) {
    const line = rawLine.trimEnd()
    if (!line) continue
    const upper = line.toUpperCase()
    if (upper === 'BEGIN:VEVENT') { current = {}; nested = 0; continue }
    if (upper === 'END:VEVENT') { if (current) rawEvents.push(current); current = null; nested = 0; continue }
    if (!current) {
      if (upper.startsWith('X-WR-CALNAME:') || upper.startsWith('X-WR-CALNAME;')) {
        const prop = splitProperty(line)
        const title = prop ? unescapeIcs(prop.value).replace(/\s+/g, ' ').trim().slice(0, 200) : ''
        if (title) name = title
      }
      continue
    }
    if (upper.startsWith('BEGIN:')) { nested++; continue }
    if (upper.startsWith('END:')) { if (nested > 0) nested--; continue }
    if (nested > 0) continue
    const prop = splitProperty(line)
    if (!prop) continue
    if (prop.name === 'CATEGORIES' && current.CATEGORIES) current.CATEGORIES = { ...current.CATEGORIES, value: `${current.CATEGORIES.value},${prop.value}` }
    else if (prop.name === 'EXDATE' && current.EXDATE) current.EXDATE = { ...current.EXDATE, value: `${current.EXDATE.value},${prop.value}` }
    else if (!(prop.name in current)) current[prop.name] = { params: prop.params, value: prop.value }
  }

  const events: ParsedIcsEvent[] = []
  for (const raw of rawEvents) {
    const status = raw.STATUS ? unescapeIcs(raw.STATUS.value).trim().toUpperCase() : ''
    if (status === 'CANCELLED') continue
    const start = raw.DTSTART ? parseIcsDate(raw.DTSTART.value, raw.DTSTART.params, userZone) : null
    if (!start) continue
    const end = raw.DTEND ? parseIcsDate(raw.DTEND.value, raw.DTEND.params, userZone) : null
    const exdates: string[] = []
    if (raw.EXDATE) {
      for (const part of raw.EXDATE.value.split(',')) {
        const excluded = parseIcsDate(part, raw.EXDATE.params, userZone)
        if (excluded) exdates.push(excluded.dateKey)
      }
    }
    const clean = (key: string, cap: number): string => (raw[key] ? unescapeIcs(raw[key]!.value).replace(/\s+/g, ' ').trim().slice(0, cap) : '')
    events.push({
      uid: raw.UID ? unescapeIcs(raw.UID.value).trim().slice(0, 240) : '',
      summary: clean('SUMMARY', 300),
      description: clean('DESCRIPTION', 2000),
      location: clean('LOCATION', 200),
      categories: raw.CATEGORIES ? unescapeIcs(raw.CATEGORIES.value).split(',').map((c) => c.trim()).filter(Boolean).slice(0, 8) : [],
      status,
      start,
      end,
      durationMinutes: raw.DURATION ? parseDurationMinutes(raw.DURATION.value) : null,
      rrule: raw.RRULE ? parseRrule(raw.RRULE.value) : null,
      exdates,
    })
  }
  return { name, events }
}

function durationOf(ev: ParsedIcsEvent): number {
  if (ev.durationMinutes && ev.durationMinutes > 0) return Math.min(ev.durationMinutes, 24 * 60)
  if (ev.end && !ev.end.allDay && ev.end.ms > ev.start.ms) return Math.min(24 * 60, Math.max(1, Math.round((ev.end.ms - ev.start.ms) / 60_000)))
  return 60
}

function deadlineKind(title: string): string {
  const t = title.toLowerCase()
  if (/\b(midterm|final|exam)\b|考试|期末|期中/.test(t)) return 'exam'
  if (/\bquiz\b|\btest\b|测验/.test(t)) return 'quiz'
  if (/\blab\b|实验/.test(t)) return 'lab'
  if (/\bproject\b/.test(t)) return 'project'
  if (/\bpresentation\b/.test(t)) return 'presentation'
  if (/\bassignment\b|\bhomework\b|\bdue\b|作业|截止/.test(t)) return 'assignment'
  return 'other'
}

function slotKind(summary: string): string {
  const t = summary.toLowerCase()
  if (/\blab\b|实验/.test(t)) return 'lab'
  if (/\btutorial\b|\bexercises?\b|\btut\b|习题/.test(t)) return 'tutorial'
  if (/\bseminar\b|研讨/.test(t)) return 'seminar'
  if (/\bstudy\b|自习/.test(t)) return 'study'
  if (/\blesson\b|课程/.test(t)) return 'lesson'
  return 'lecture'
}

function isDeadlineEvent(ev: ParsedIcsEvent): boolean {
  if (ev.start.allDay) {
    if (ev.categories.some((c) => /^(plan|class)$/i.test(c))) return false
    return true
  }
  if (ev.categories.some((c) => /(deadline|exam|assignment|due)/i.test(c))) return true
  return DEADLINE_WORDS.test(ev.summary)
}

interface WeeklySchedule {
  slots: { weekday: number; startsAt: string; endsAt: string; validFrom: string }[]
  occurrences: number[]
  validUntil: string | null
}

function weeklySchedule(ev: ParsedIcsEvent, userZone: string, nowMs: number): WeeklySchedule | null {
  const rrule = ev.rrule
  if (!rrule || rrule.freq !== 'WEEKLY' || rrule.interval !== 1 || ev.start.allDay) return null
  const start = ev.start
  const startDate = start.dateKey
  const days = rrule.byday.length ? [...new Set(rrule.byday)].sort((a, b) => a - b) : [weekdayOf(startDate)]
  const daySet = new Set(days)
  const today = partsIn(nowMs, userZone).dateKey
  const windowFrom = shiftDay(today, -14)
  const windowTo = shiftDay(today, 112)
  const hardEnd = [rrule.untilDate, windowTo, shiftDay(startDate, 3660)].filter((d): d is string => Boolean(d)).sort()[0]!
  const time = start.time ?? '09:00'
  const anchorZone = start.zone ?? userZone
  const duration = durationOf(ev)
  const msForDate = (dateKey: string): number => start.anchor === 'utc'
    ? start.ms + Math.round((Date.parse(`${dateKey}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / DAY) * DAY
    : localInstant(dateKey, time, anchorZone) + start.seconds * 1000

  const firstByDay = new Map<number, { ms: number; dateKey: string }>()
  const occurrences: number[] = []
  let counted = 0
  let last: { ms: number; dateKey: string } | null = null
  for (let date = startDate; date <= hardEnd && counted < 600; date = shiftDay(date, 1)) {
    const weekday = weekdayOf(date)
    if (!daySet.has(weekday)) continue
    const ms = msForDate(date)
    if (rrule.untilMs !== null && ms > rrule.untilMs) break
    counted++
    // RFC 5545: COUNT bounds the RRULE occurrences; EXDATE then removes start times from that set.
    if (!ev.exdates.includes(date)) {
      if (!firstByDay.has(weekday)) firstByDay.set(weekday, { ms, dateKey: date })
      last = { ms, dateKey: date }
      if (date >= windowFrom && date <= windowTo && occurrences.length < 200) occurrences.push(ms)
    }
    if (rrule.count !== null && counted >= rrule.count) break
  }

  const slots = [...firstByDay.values()].map((first) => {
    const local = partsIn(first.ms, userZone)
    const endLocal = partsIn(first.ms + duration * 60_000, userZone)
    return { weekday: local.weekday, startsAt: local.time, endsAt: endLocal.time, validFrom: local.dateKey }
  }).sort((a, b) => a.weekday - b.weekday)

  const bounded = rrule.count !== null || rrule.untilDate !== null
  return {
    slots,
    occurrences: occurrences.sort((a, b) => a - b),
    validUntil: bounded && last ? partsIn(last.ms, userZone).dateKey : null,
  }
}

/**
 * Recurrences a weekly slot row cannot express (DAILY, or WEEKLY every other week): expand to concrete class
 * meetings inside the same window, without inventing a weekly slot. Other frequencies are left alone.
 */
function expandOtherRecurrence(ev: ParsedIcsEvent, userZone: string, nowMs: number): number[] | null {
  const rrule = ev.rrule
  if (!rrule || ev.start.allDay || (rrule.freq !== 'DAILY' && rrule.freq !== 'WEEKLY')) return null
  const start = ev.start
  const startDate = start.dateKey
  const days = rrule.byday.length ? [...new Set(rrule.byday)].sort((a, b) => a - b) : [weekdayOf(startDate)]
  const daySet = new Set(days)
  const today = partsIn(nowMs, userZone).dateKey
  const windowFrom = shiftDay(today, -14)
  const windowTo = shiftDay(today, 112)
  const hardEnd = [rrule.untilDate, windowTo, shiftDay(startDate, 3660)].filter((d): d is string => Boolean(d)).sort()[0]!
  const time = start.time ?? '09:00'
  const anchorZone = start.zone ?? userZone
  const msForDate = (dateKey: string): number => start.anchor === 'utc'
    ? start.ms + Math.round((Date.parse(`${dateKey}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / DAY) * DAY
    : localInstant(dateKey, time, anchorZone) + start.seconds * 1000
  const startMonday = mondayOf(startDate)
  const out: number[] = []
  let counted = 0
  for (let date = startDate; date <= hardEnd && counted < 600 && out.length < 200; date = shiftDay(date, 1)) {
    if (rrule.freq === 'DAILY') {
      if (daysBetween(startDate, date) % rrule.interval !== 0) continue
    } else {
      if (!daySet.has(weekdayOf(date))) continue
      const weekIndex = Math.floor(daysBetween(startMonday, mondayOf(date)) / 7)
      if (weekIndex % rrule.interval !== 0) continue
    }
    const ms = msForDate(date)
    if (rrule.untilMs !== null && ms > rrule.untilMs) break
    counted++
    if (!ev.exdates.includes(date) && date >= windowFrom && date <= windowTo) out.push(ms)
    if (rrule.count !== null && counted >= rrule.count) break
  }
  return out.sort((a, b) => a - b)
}

// ---------------------------------------------------------------- feed token + routes

function readCapped(res: Response, limit: number): Promise<string> {
  if (!res.body) return Promise.resolve('')
  const reader = res.body.getReader()
  const chunks: Buffer[] = []
  let size = 0
  return (async () => {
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
  })()
}

function calendarUrl(raw: unknown): { fetchUrl: string; host: string } {
  const message = 'That calendar link is not valid.'
  if (typeof raw !== 'string') throw new Invalid({ url: [message] })
  const text = raw.trim()
  if (!text || text.length > 2000) throw new Invalid({ url: [message] })
  const withScheme = text.replace(/^webcal(s?):\/\//i, 'https://')
  let parsed: URL
  try { parsed = new URL(withScheme) } catch { throw new Invalid({ url: [message] }) }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Invalid({ url: ['That calendar link must start with https:// or webcal://.'] })
  const host = parsed.hostname.replace(/^\[|\]$/g, '')
  if (isBiliMindHost(host)) throw new Invalid({ url: ["This self-hosted instance does not call BiliMind's own services."] })
  if (isIP(host) ? isPrivateAddress(host) : host === 'localhost' || host.endsWith('.localhost')) {
    throw new Invalid({ url: ['That calendar link is on a private or local network.'] })
  }
  return { fetchUrl: parsed.toString(), host }
}

function finalUrlAllowed(raw: string): boolean {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    const host = u.hostname.replace(/^\[|\]$/g, '')
    if (isBiliMindHost(host)) return false
    if (isIP(host) ? isPrivateAddress(host) : host === 'localhost' || host.endsWith('.localhost')) return false
    return true
  } catch { return false }
}

function connectionLabel(host: string): string {
  return host.replace(/^www\./, '').slice(0, 200) || 'Calendar'
}

export function calendarApi(store: Store, deps: CalendarDeps = {}) {
  const clock = deps.now ?? (() => Date.now())
  const note = (event: { kind: string; action: string; outcome: string; [key: string]: unknown }) => {
    try { deps.observe?.(event) } catch { /* logging must never fail the request */ }
  }

  function currentToken(): string | null {
    const token = store.getMeta<unknown>(FEED_META)
    return typeof token === 'string' && TOKEN_SHAPE.test(token) ? token : null
  }

  function feedUrl(origin: string): string | null {
    const token = currentToken()
    return token ? `${origin.replace(/\/+$/, '')}/api/companion/feed/${token}.ics` : null
  }

  function rotateFeed(origin: string): string {
    const token = randomBytes(32).toString('base64url')
    store.setMeta(FEED_META, token)
    note({ kind: 'calendar', action: 'feed.rotate', outcome: 'ok' })
    return `${origin.replace(/\/+$/, '')}/api/companion/feed/${token}.ics`
  }

  function tokenMatches(candidate: string): boolean {
    const stored = currentToken()
    if (!stored || !TOKEN_SHAPE.test(candidate)) return false
    const a = Buffer.from(candidate, 'utf8')
    const b = Buffer.from(stored, 'utf8')
    return a.length === b.length && timingSafeEqual(a, b)
  }

  function feedResponse(candidate: string): Response {
    if (!tokenMatches(candidate)) {
      note({ kind: 'calendar', action: 'feed.read', outcome: 'error', reason: 'token' })
      return notFound('Not found.')
    }
    const { body, events } = renderFeed(store, clock(), zoneFor(store))
    note({ kind: 'calendar', action: 'feed.read', outcome: 'ok', events })
    return new Response(body, {
      status: 200,
      headers: {
        'content-type': 'text/calendar; charset=utf-8',
        'content-disposition': 'inline; filename="bilimind.ics"',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    })
  }

  /** `GET|HEAD /companion/export/calendar.ics`: the feed's events as a one-off downloadable file (needs a session). */
  function exportResponse(params: URLSearchParams): Response {
    const subjectParam = params.get('subject_id')
    const courseParam = params.get('course_id')
    if (subjectParam !== null && courseParam !== null && subjectParam !== courseParam) {
      note({ kind: 'export', action: 'calendar.ics', outcome: 'error', reason: 'scope' })
      const mismatch = ['course_id and subject_id must match.']
      return json({ code: 'invalid_request', message: mismatch[0], retryable: false, errors: { subject_id: mismatch, course_id: mismatch } }, 422)
    }
    const raw = subjectParam ?? courseParam
    let subject: Row | null = null
    if (raw !== null) {
      subject = UUID.test(raw) ? store.get('subjects', raw) : null
      if (!subject) {
        note({ kind: 'export', action: 'calendar.ics', outcome: 'error', reason: 'course' })
        return json({ code: 'course_not_found', message: 'Course not found.', retryable: false }, 404)
      }
    }
    const title = subject ? (String(subject.title ?? '').trim() || 'Course') : null
    const options: FeedRenderOptions = { subscribe: false }
    if (subject) {
      options.subjectId = subject.id
      options.calName = title ?? 'Course'
    }
    const { body, events, counts } = renderFeed(store, clock(), zoneFor(store), options)
    const file = exportFileName(title)
    note({ kind: 'export', action: 'calendar.ics', outcome: 'ok', scope: subject ? 'course' : 'all', events, ...counts })
    return new Response(body, {
      status: 200,
      headers: {
        'content-type': 'text/calendar; charset=utf-8',
        'content-disposition': `attachment; filename="${file.ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'content-length': String(Buffer.byteLength(body, 'utf8')),
      },
    })
  }

  function findConnection(importKey: string, url: string | null): Row | null {
    for (const c of store.live('connections')) {
      if (c.kind !== 'ics') continue
      if (c.meta?.import_key === importKey || (url && c.url === url)) return c
    }
    return null
  }

  function markConnectionError(target: { url: string | null; importKey: string; label: string }, errorMessage: string): void {
    store.tx(() => {
      const existing = findConnection(target.importKey, target.url)
      const meta = { ...(existing?.meta ?? {}), import_key: target.importKey }
      if (existing) store.put('connections', { ...existing, label: existing.label || target.label, status: 'error', error: errorMessage.slice(0, 2000), meta })
      else createRow(store, 'connections', { kind: 'ics', label: target.label, url: target.url, status: 'error', error: errorMessage.slice(0, 2000), meta })
    })
  }

  interface ImportSource {
    url: string | null
    importKey: string
    defaultLabel: string
    fetchedAt: number
    calendarName: string | null
  }

  function applyImport(source: ImportSource, calendar: ParsedCalendar, subjectId: string | null, zone: string, nowMs: number) {
    const existingConn = findConnection(source.importKey, source.url)
    const label = (source.calendarName || existingConn?.label || source.defaultLabel).slice(0, 200)
    const meta = { ...(existingConn?.meta ?? {}), import_key: source.importKey, events: calendar.events.length }
    const connection: Row = existingConn
      ? store.put('connections', { ...existingConn, kind: 'ics', label, url: source.url ?? existingConn.url ?? null, status: 'ok', last_synced_at: wireTime(source.fetchedAt), error: null, meta })
      : createRow(store, 'connections', { kind: 'ics', label, url: source.url, status: 'ok', last_synced_at: wireTime(source.fetchedAt), error: null, meta })
    const prefix = `ics:${connection.id}:`

    const fixedSubject = subjectId ? store.get('subjects', subjectId) : null
    const groupCache = new Map<string, Row>()
    const subjectFor = (groupKey: string): Row => {
      if (fixedSubject) return fixedSubject
      const title = (groupKey.trim() || 'Imported calendar').slice(0, 200)
      const cached = groupCache.get(title)
      if (cached) return cached
      const ref = `${prefix}subject:${shortHash(title)}`
      const found = store.live('subjects').find((s) => s.source_ref === ref) ?? null
      const row = found
        ? (found.title === title ? found : store.put('subjects', { ...found, title }))
        : createRow(store, 'subjects', { title, source: 'ics', source_ref: ref, format: 'weeks' })
      groupCache.set(title, row)
      return row
    }

    const existingSlots = new Map<string, Row>()
    const existingSessions = new Map<string, Row>()
    const existingDeadlines = new Map<string, Row>()
    for (const row of store.live('slots')) if (typeof row.source_ref === 'string' && row.source_ref.startsWith(prefix)) existingSlots.set(row.source_ref, row)
    for (const row of store.live('sessions')) if (typeof row.source_ref === 'string' && row.source_ref.startsWith(prefix)) existingSessions.set(row.source_ref, row)
    for (const row of store.live('deadlines')) if (typeof row.source_ref === 'string' && row.source_ref.startsWith(prefix)) existingDeadlines.set(row.source_ref, row)

    const created = { slots: 0, sessions: 0, deadlines: 0 }
    let updated = 0
    const differs = (row: Row, data: Record<string, unknown>) =>
      Object.entries(data).some(([key, value]) => JSON.stringify(row[key] ?? null) !== JSON.stringify(value ?? null))

    const upsertSlot = (ref: string, data: Record<string, unknown>): 'created' | 'updated' => {
      const prev = existingSlots.get(ref)
      if (!prev) {
        const row = createRow(store, 'slots', { ...data, source_ref: ref })
        existingSlots.set(ref, row)
        return 'created'
      }
      if (differs(prev, data)) existingSlots.set(ref, store.put('slots', { ...prev, ...data }))
      return 'updated'
    }

    const upsertSession = (ref: string, data: Record<string, unknown>): 'created' | 'updated' => {
      const prev = existingSessions.get(ref)
      if (!prev) {
        const row = createRow(store, 'sessions', { ...data, source_ref: ref, cancelled: false })
        existingSessions.set(ref, row)
        return 'created'
      }
      if (differs(prev, data)) existingSessions.set(ref, store.put('sessions', { ...prev, ...data }))
      return 'updated'
    }

    const upsertDeadline = (ref: string, data: Record<string, unknown>): 'created' | 'updated' => {
      const prev = existingDeadlines.get(ref)
      if (!prev) {
        const row = createRow(store, 'deadlines', {
          ...data,
          confidence: 'official',
          status: 'upcoming',
          source_ref: ref,
          sources: [{ kind: 'ics', confidence: 'official', evidence: `Imported from ${label}` }],
        })
        existingDeadlines.set(ref, row)
        return 'created'
      }
      if (differs(prev, data)) existingDeadlines.set(ref, store.put('deadlines', { ...prev, ...data }))
      return 'updated'
    }

    for (const ev of calendar.events) {
      const summary = (ev.summary || 'Event').slice(0, 300)
      const groupKey = ev.categories.find(Boolean) ?? calendar.name ?? source.defaultLabel
      const subject = subjectFor(groupKey)
      const uid = ev.uid || `auto:${shortHash(`${summary}|${ev.start.dateKey}|${ev.start.time ?? ''}`)}`
      const uidKey = shortHash(uid)
      const schedule = ev.rrule ? weeklySchedule(ev, zone, nowMs) : null

      if (ev.rrule) {
        if (schedule) {
          const firstByWeekday = new Map<number, string>()
          for (const slot of schedule.slots) {
            const ref = `${prefix}slot:${uidKey}:${slot.weekday}`
            const result = upsertSlot(ref, {
              subject_id: subject.id,
              kind: slotKind(summary),
              weekday: slot.weekday,
              starts_at: slot.startsAt,
              ends_at: slot.endsAt,
              location: ev.location || null,
              valid_from: slot.validFrom,
              valid_until: schedule.validUntil,
            })
            if (result === 'created') created.slots++
            else updated++
            const row = existingSlots.get(ref)
            if (row) firstByWeekday.set(slot.weekday, String(row.id))
          }
          const duration = durationOf(ev)
          for (const ms of schedule.occurrences) {
            const weekday = partsIn(ms, zone).weekday
            const ref = `${prefix}session:${uidKey}:${new Date(ms).toISOString()}`
            const result = upsertSession(ref, {
              subject_id: subject.id,
              slot_id: firstByWeekday.get(weekday) ?? null,
              title: summary,
              starts_at: wireTime(ms),
              ends_at: wireTime(ms + duration * 60_000),
              location: ev.location || null,
            })
            if (result === 'created') created.sessions++
            else updated++
          }
          continue
        }
        const expanded = expandOtherRecurrence(ev, zone, nowMs)
        if (!expanded) continue
        const duration = durationOf(ev)
        for (const ms of expanded) {
          const ref = `${prefix}session:${uidKey}:${new Date(ms).toISOString()}`
          const result = upsertSession(ref, {
            subject_id: subject.id,
            slot_id: null,
            title: summary,
            starts_at: wireTime(ms),
            ends_at: wireTime(ms + duration * 60_000),
            location: ev.location || null,
          })
          if (result === 'created') created.sessions++
          else updated++
        }
        continue
      }

      if (isDeadlineEvent(ev)) {
        const due = ev.start.allDay ? localInstant(ev.start.dateKey, '00:00', zone) : ev.start.ms
        const ref = `${prefix}deadline:${uidKey}`
        const result = upsertDeadline(ref, {
          subject_id: subject.id,
          kind: deadlineKind(summary),
          title: summary,
          due_at: wireTime(due),
          all_day: ev.start.allDay,
          location: ev.location || null,
          scope_note: ev.description ? ev.description.slice(0, 2000) : null,
        })
        if (result === 'created') created.deadlines++
        else updated++
        continue
      }

      if (ev.start.allDay) continue
      const startMs = ev.start.ms
      const endMs = startMs + durationOf(ev) * 60_000
      if (endMs < nowMs - DAY) continue
      const ref = `${prefix}session:${uidKey}`
      const result = upsertSession(ref, {
        subject_id: subject.id,
        slot_id: null,
        title: summary,
        starts_at: wireTime(startMs),
        ends_at: wireTime(endMs),
        location: ev.location || null,
      })
      if (result === 'created') created.sessions++
      else updated++
    }

    return { connection: wire('connections', connection), created, updated }
  }

  async function ingest(req: Request): Promise<Response> {
    let input: Record<string, any>
    try {
      const raw = await req.text()
      input = raw ? JSON.parse(raw) as Record<string, any> : {}
    } catch {
      throw new Invalid({ ics_text: ['That request could not be read.'] })
    }
    if (!input || typeof input !== 'object' || Array.isArray(input)) input = {}

    const hasUrl = input.url !== undefined && input.url !== null && input.url !== ''
    const hasText = input.ics_text !== undefined && input.ics_text !== null && input.ics_text !== ''
    if (hasUrl && hasText) throw new Invalid({ url: ['Send either a calendar link (url) or its .ics text (ics_text), not both.'] })
    if (!hasUrl && !hasText) throw new Invalid({ url: ['Send a calendar link (url) or its .ics text (ics_text).'] })

    let subjectId: string | null = null
    if (input.subject_id !== undefined && input.subject_id !== null && input.subject_id !== '') {
      if (typeof input.subject_id !== 'string' || !UUID.test(input.subject_id) || !store.get('subjects', input.subject_id)) {
        throw new Invalid({ subject_id: ['That course is not here.'] })
      }
      subjectId = input.subject_id
    }

    const zone = zoneFor(store)
    const nowMs = clock()
    let icsText: string
    let source: ImportSource
    let parsedText: ParsedCalendar | null = null

    if (hasUrl) {
      const { fetchUrl, host } = calendarUrl(input.url)
      const importKey = `url:${fetchUrl}`
      let res: Response
      let finalUrl = fetchUrl
      try {
        const init: RequestInit = {
          method: 'GET',
          headers: { Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.5', 'User-Agent': 'BiliMind/1.1 (self-hosted calendar)' },
          signal: AbortSignal.timeout(10_000),
        }
        if (deps.fetch) {
          res = await deps.fetch(fetchUrl, init)
          finalUrl = res.url || fetchUrl
        } else {
          const out = await publicFetchFollowing(fetchUrl, init)
          res = out.res
          finalUrl = out.url
        }
      } catch (error) {
        const raw = error instanceof Error ? error.message : String(error)
        const refused = /private network|does not call|redirects too many/i.test(raw)
        const friendly = /does not call/i.test(raw) ? "This self-hosted instance does not call BiliMind's own services."
          : /redirects too many/i.test(raw) ? 'That calendar link redirects too many times.'
            : /private network/i.test(raw) ? 'That calendar link is on a private or local network.'
              : 'That calendar link could not be reached.'
        markConnectionError({ url: fetchUrl, importKey, label: connectionLabel(host) }, friendly)
        note({ kind: 'calendar', action: 'ics.import', outcome: 'error', source: 'url', reason: refused ? 'refused' : 'network' })
        if (refused) throw new Invalid({ url: [friendly] })
        throw new UpstreamError(friendly, 502)
      }
      if (!finalUrlAllowed(finalUrl)) {
        markConnectionError({ url: fetchUrl, importKey, label: connectionLabel(host) }, 'That calendar link points somewhere it should not.')
        throw new Invalid({ url: ['That calendar link points somewhere it should not.'] })
      }
      if (res.status >= 500) {
        const friendly = `That calendar feed answered with HTTP ${res.status}. Try again in a minute.`
        markConnectionError({ url: fetchUrl, importKey, label: connectionLabel(host) }, friendly)
        note({ kind: 'calendar', action: 'ics.import', outcome: 'error', source: 'url', reason: 'upstream' })
        throw new UpstreamError(friendly, 502)
      }
      if (!res.ok) {
        const friendly = `That calendar link answered with HTTP ${res.status}.`
        markConnectionError({ url: fetchUrl, importKey, label: connectionLabel(host) }, friendly)
        throw new Invalid({ url: [friendly] })
      }
      let body: string
      try { body = await readCapped(res, MAX_ICS_FETCH_BYTES) } catch {
        const friendly = 'That calendar link could not be read.'
        markConnectionError({ url: fetchUrl, importKey, label: connectionLabel(host) }, friendly)
        throw new UpstreamError(friendly, 502)
      }
      if (!startsVcalendar(body)) {
        const friendly = 'That link is not a calendar (.ics) feed.'
        markConnectionError({ url: fetchUrl, importKey, label: connectionLabel(host) }, friendly)
        throw new Invalid({ url: [friendly] })
      }
      icsText = body
      source = { url: finalUrl, importKey, defaultLabel: connectionLabel(host), fetchedAt: nowMs, calendarName: null }
    } else {
      if (typeof input.ics_text !== 'string' || !input.ics_text.trim() || input.ics_text.length > MAX_ICS_TEXT) {
        throw new Invalid({ ics_text: ['Send the .ics text, up to 2,000,000 characters.'] })
      }
      if (!startsVcalendar(input.ics_text)) throw new Invalid({ ics_text: ['That text is not a calendar (.ics) file.'] })
      icsText = input.ics_text
      parsedText = parseIcs(icsText, zone)
      // Pasted text has no URL: a named calendar is the same source when pasted again after an edit.
      const importKey = parsedText.name ? `text-name:${shortHash(parsedText.name)}` : `text:${shortHash(icsText)}`
      source = { url: null, importKey, defaultLabel: parsedText.name ?? 'Imported calendar', fetchedAt: nowMs, calendarName: parsedText.name }
    }

    const calendar = parsedText ?? parseIcs(icsText, zone)
    source.calendarName = calendar.name
    const result = store.tx(() => applyImport(source, calendar, subjectId, zone, nowMs))
    note({ kind: 'calendar', action: 'ics.import', outcome: 'ok', source: hasUrl ? 'url' : 'text', slots: result.created.slots, sessions: result.created.sessions, deadlines: result.created.deadlines, updated: result.updated })
    return ok(result)
  }

  return {
    feedUrl,
    rotateFeed,
    feedResponse,
    exportResponse,
    ingest,
    /** Matches `GET|HEAD /companion/feed/<token>.ics` (the only unauthenticated route under /api). */
    feedTokenPath(path: string): string | null {
      const m = path.match(TOKEN_PATH)
      return m ? m[1]! : null
    },
    /** True for any `.ics` path under the feed, valid token or not: the host lets these reach the API for a clean 404. */
    isFeedPath(path: string): boolean {
      return /^\/companion\/feed\/[^/]{1,200}\.ics$/.test(path)
    },
  }
}
