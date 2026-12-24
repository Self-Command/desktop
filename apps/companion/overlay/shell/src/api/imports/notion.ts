// Bringing Notion in, server side: the zip export door of `/app/notion` (see `app/companion/imports/notion.ts` for
// the client contract). A Notion "Markdown & CSV" export zip holds each page as a `.md` file and each database as a
// `.csv`; pages become ordinary pages (`meta.seed_html`, the same seed a Moodle or starter page uses), and a table
// that looks like assignments becomes one pending signal whose facts wait on Today until the learner says yes.
// Nothing is fetched from Notion, and nothing outside the zip is read.
import { createHash } from 'node:crypto'
import { strFromU8, unzipSync } from 'fflate'
import { markdownToHtml, markdownToText } from '../../../../app/companion/imports/markdown.ts'
import { createRow, wire } from '../rows.ts'
import { Invalid, UUID } from '../rules.ts'
import { wireTime, type Row, type Store } from '../store.ts'
import { localInstant, zoneFor } from '../zone.ts'

export interface NotionImportResult {
  items: Row[]
  signals: Row[]
  pages: number
  unchanged: number
  deadlines: number
  tables_left: number
}

const MAX_ENTRIES = 5000
const MAX_PAGES = 500
const MAX_ROWS = 2000
const MAX_PAGE_CHARS = 300_000
const MAX_ENTRY_BYTES = 2_000_000
const MAX_TOTAL_BYTES = 64 * 1024 * 1024
const MAX_FACTS = 50
const MAX_TITLE = 500
const DEADLINE_KINDS = ['assignment', 'quiz', 'lab', 'midterm', 'final', 'exam', 'project', 'presentation', 'milestone', 'other']
const NOTION_ID = /\s([0-9a-f]{32})$/i
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/

/** The page picker needs a Notion app on the server (`NOTION_CLIENT_ID`). This instance has none; the zip door works. */
export function notionStatus(): { available: boolean; connected: boolean; workspace: string | null } {
  return { available: false, connected: false, workspace: null }
}

export const NOTION_PICKER_UNAVAILABLE = 'Notion sign-in is not set up on this instance. Use the export .zip instead.'

function normalPath(name: string): string {
  return name
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/')
}

function hashPath(path: string): string {
  return createHash('sha1').update(path).digest('hex')
}

/** A stable reference for one page across imports: the Notion page id when the file carries one, else its path. */
function refOf(path: string): string {
  const stem = path.replace(/\.md$/i, '')
  const base = stem.split('/').pop() ?? stem
  const hit = NOTION_ID.exec(base)
  if (hit) return `notion:${hit[1]!.toLowerCase()}`
  return `zip:${hashPath(stem)}`
}

function displayName(path: string): string {
  const base = (path.split('/').pop() ?? path).replace(/\.(md|csv)$/i, '')
  return base.replace(NOTION_ID, '').trim() || base
}

function titleOf(path: string, markdown: string): string {
  const front = FRONTMATTER.exec(markdown)
  if (front) {
    const named = front[1]!.match(/^title:\s*["']?(.+?)["']?\s*$/m)
    if (named?.[1]?.trim()) return named[1].trim().slice(0, MAX_TITLE)
  }
  const base = (path.split('/').pop() ?? path).replace(/\.md$/i, '')
  return (base.replace(NOTION_ID, '').trim() || 'Untitled').slice(0, MAX_TITLE)
}

function bodyOf(markdown: string): string {
  const text = markdown.replace(FRONTMATTER, '')
  return text.length > MAX_PAGE_CHARS ? text.slice(0, MAX_PAGE_CHARS) : text
}

const ZIP_SIGNATURE = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)

function readZip(bytes: Uint8Array): Record<string, Uint8Array> {
  if (!ZIP_SIGNATURE(bytes)) throw new Invalid({ file: ['That file is not a Notion export .zip.'] })
  let seen = 0
  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(bytes, {
      filter(file) {
        const path = normalPath(file.name)
        if (!path || path.endsWith('/')) return false
        if (path.startsWith('__MACOSX/') || path.split('/').some((part) => part.startsWith('.'))) return false
        if (!/\.(md|csv)$/i.test(path)) return false
        if (file.originalSize > MAX_ENTRY_BYTES) return false
        return ++seen <= MAX_ENTRIES
      },
    })
  } catch {
    throw new Invalid({ file: ['That file is not a readable .zip.'] })
  }
  const total = Object.values(entries).reduce((sum, data) => sum + data.length, 0)
  if (total > MAX_TOTAL_BYTES) throw new Invalid({ file: ['That zip is too large to bring in.'] })
  return entries
}

/** RFC 4180: quoted fields, doubled quotes, CRLF or LF, a BOM at the start. */
function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const flush = () => {
    row.push(cell)
    cell = ''
    if (row.some((value) => value.trim() !== '')) rows.push(row)
    row = []
  }
  for (let i = 0; i < source.length && rows.length < MAX_ROWS; i++) {
    const ch = source[i]!
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i++
      flush()
    } else cell += ch
  }
  if (rows.length < MAX_ROWS && (cell !== '' || row.length)) flush()
  return rows
}

const pad = (n: number) => String(n).padStart(2, '0')

/** A date cell as `YYYY-MM-DD`: ISO first, then Notion's US `M/D/YYYY`, then a written date ("November 5, 2026"). */
function dayOf(raw: string): string | null {
  const s = raw.trim()
  if (!s) return null
  let year: number, month: number, day: number
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/)
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (iso) {
    year = Number(iso[1])
    month = Number(iso[2])
    day = Number(iso[3])
  } else if (us) {
    month = Number(us[1])
    day = Number(us[2])
    year = Number(us[3])
  } else {
    const at = Date.parse(s)
    if (Number.isNaN(at)) return null
    const date = new Date(at)
    year = date.getFullYear()
    month = date.getMonth() + 1
    day = date.getDate()
  }
  const check = new Date(Date.UTC(year, month - 1, day))
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null
  return `${year}-${pad(month)}-${pad(day)}`
}

function kindOf(raw: string): string {
  const value = raw.trim().toLowerCase()
  if (DEADLINE_KINDS.includes(value)) return value
  for (const kind of ['midterm', 'final', 'exam', 'quiz', 'lab', 'project', 'presentation', 'milestone']) {
    if (value.includes(kind)) return kind
  }
  return 'assignment'
}

function pickColumn(header: string[], exact: RegExp, loose: RegExp): number {
  const names = header.map((cell) => cell.trim().toLowerCase())
  const exactHit = names.findIndex((name) => exact.test(name))
  return exactHit >= 0 ? exactHit : names.findIndex((name) => loose.test(name))
}

interface FactDraft {
  type: 'deadline.create'
  subject_guess: { id: string | null; title: string | null; code: string | null }
  target_id: null
  payload: { title: string; kind: string; due_at: string; all_day: true }
  evidence: string
  at_seconds: null
}

/** Rows of one CSV as deadline facts, or null when the table is not an assignments table. */
function assignmentsOf(text: string, path: string, subject: Row | null, zone: string): FactDraft[] | null {
  const rows = parseCsv(text)
  const header = rows[0]
  if (!header) return null
  const titleCol = pickColumn(header, /^(name|title|assignment|assignment name|task|task name|item|item name|assessment|homework|project|todo|to-do)$/, /name|title|assignment|task/)
  const dueCol = pickColumn(header, /^(due|due date|due_date|deadline|deadline date|submission date|date|when|due by|due on)$/, /due|deadline/)
  const kindCol = pickColumn(header, /^(type|kind)$/, /^$/)
  if (titleCol < 0 || dueCol < 0 || titleCol === dueCol) return null
  const table = displayName(path)
  const facts: FactDraft[] = []
  for (const row of rows.slice(1)) {
    if (facts.length >= MAX_FACTS) break
    const title = (row[titleCol] ?? '').trim().slice(0, 300)
    const rawDue = (row[dueCol] ?? '').trim()
    if (!title || !rawDue) continue
    const day = dayOf(rawDue)
    if (!day) continue
    const kind = kindCol >= 0 ? kindOf(row[kindCol] ?? '') : 'assignment'
    facts.push({
      type: 'deadline.create',
      subject_guess: { id: subject?.id ?? null, title: subject?.title ?? null, code: subject?.code ?? null },
      target_id: null,
      payload: { title, kind, due_at: wireTime(localInstant(day, '23:59', zone)), all_day: true },
      evidence: `${table}: ${title} — due ${rawDue}`.slice(0, 200),
      at_seconds: null,
    })
  }
  return facts
}

/**
 * Bring in one Notion (or Obsidian vault) export zip. Runs in the caller's transaction: every page and the one
 * assignments signal land together, or nothing does. A page whose ref is already here (live, or deleted since) is
 * left untouched and counted in `unchanged`, so importing the same export twice adds nothing.
 */
export function importNotionZip(store: Store, bytes: Uint8Array, subjectId: string | null): NotionImportResult {
  const entries = readZip(bytes)
  let subject: Row | null = null
  if (subjectId) {
    subject = UUID.test(subjectId) ? store.get('subjects', subjectId) : null
    if (!subject) throw new Invalid({ subject_id: ['The selected subject_id is invalid.'] })
  }
  const zone = zoneFor(store)
  const existing = new Map<string, Row>()
  for (const row of store.changedSince('items', 0)) {
    if (row.source === 'import' && typeof row.source_ref === 'string') existing.set(row.source_ref, row)
  }

  // Parents before children: a Notion subpage lives in a folder named after its parent's file stem.
  const pageKeys = Object.keys(entries).filter((path) => /\.md$/i.test(path)).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))

  const refs = new Map<string, string>()
  for (const path of pageKeys) refs.set(path.replace(/\.md$/i, ''), refOf(path))

  const ids = new Map<string, string>()
  for (const path of pageKeys) {
    const ref = refs.get(path.replace(/\.md$/i, ''))!
    const seen = existing.get(ref)
    if (seen) ids.set(ref, seen.id)
  }
  let fresh = 0
  for (const path of pageKeys) {
    const ref = refs.get(path.replace(/\.md$/i, ''))!
    if (ids.has(ref)) continue
    if (fresh >= MAX_PAGES) break
    ids.set(ref, crypto.randomUUID())
    fresh++
  }

  const positions = new Map<string, number>()
  const nextPosition = (parentId: string | null): number => {
    const group = `${subject?.id ?? ''}/${parentId ?? ''}`
    const cached = positions.get(group)
    if (cached !== undefined) {
      positions.set(group, cached + 1)
      return cached
    }
    let max = -1
    for (const item of store.live('items')) {
      if ((item.subject_id ?? null) === (subject?.id ?? null) && (item.parent_id ?? null) === parentId) max = Math.max(max, Number(item.position) || 0)
    }
    positions.set(group, max + 2)
    return max + 1
  }

  const items: Row[] = []
  let pages = 0
  let unchanged = 0
  const created = new Set<string>()
  for (const path of pageKeys) {
    const stem = path.replace(/\.md$/i, '')
    const ref = refs.get(stem)!
    const already = existing.get(ref)
    if (already) {
      unchanged++
      continue
    }
    const id = ids.get(ref)
    if (!id || created.has(id)) continue
    const markdown = strFromU8(entries[path]!)
    const parentStem = stem.includes('/') ? stem.slice(0, stem.lastIndexOf('/')) : ''
    const parentRef = parentStem ? refs.get(parentStem) : undefined
    let parentId = parentRef ? (ids.get(parentRef) ?? null) : null
    if (parentId === id) parentId = null
    const html = markdownToHtml(bodyOf(markdown)).trim()
    const preview = markdownToText(bodyOf(markdown), 240) || null
    const row = createRow(store, 'items', {
      id,
      subject_id: subject?.id ?? null,
      session_id: null,
      topic_id: null,
      parent_id: parentId,
      kind: 'page',
      title: titleOf(path, markdown),
      preview,
      meta: { template: 'blank', props: { fresh: true }, ...(html ? { seed_html: html } : {}) },
      source: 'import',
      source_ref: ref,
      position: nextPosition(parentId),
      pinned: false,
    })
    items.push(wire('items', row))
    created.add(id)
    pages++
  }

  const signals: Row[] = []
  let deadlines = 0
  let tablesLeft = 0
  for (const path of Object.keys(entries).filter((key) => /\.csv$/i.test(key)).sort()) {
    const facts = assignmentsOf(strFromU8(entries[path]!), path, subject, zone)
    if (!facts?.length) {
      tablesLeft++
      continue
    }
    const excerpt = facts.map((fact) => fact.evidence).join('\n').slice(0, 20_000)
    // The same table brought in again is already waiting on Today (or was applied or dismissed there).
    if (store.live('signals').some((signal) => signal.channel === 'import' && signal.raw_excerpt === excerpt)) continue
    const row = createRow(store, 'signals', {
      channel: 'import',
      raw_excerpt: excerpt,
      item_id: null,
      at_seconds: null,
      subject_id: subject?.id ?? null,
      facts,
      confidence: 'heard',
      status: 'pending',
    })
    signals.push(wire('signals', row))
    deadlines += facts.length
  }

  return { items, signals, pages, unchanged, deadlines, tables_left: tablesLeft }
}
