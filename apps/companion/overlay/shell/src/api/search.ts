// `GET /search`: one query across the learner's own library — courses, lessons, lesson content blocks and
// materials/notes. A SQLite FTS5 table answers with bm25 ranking; when FTS5 is unavailable (or fails) a plain scan
// answers instead and the response says so (`retrieval: 'like'`, `degraded: true`). The index is derived: it is
// rebuilt lazily whenever the store's mutation counter moves, so a search never sees stale rows.
import { lessonDigest } from '@bilimind/engine/prompts/expand'
import { blockLabel } from './lessons/wire.ts'
import { Invalid } from './rules.ts'
import type { Rec, Row, Store } from './store.ts'

export const GROUP_KEYS = ['courses', 'lessons', 'content', 'materials'] as const
export type SearchGroupKey = (typeof GROUP_KEYS)[number]
export type SearchHitKind = 'course' | 'node' | 'block' | 'material'

const GROUP_META: Record<SearchGroupKey, { label: string; kind: SearchHitKind }> = {
  courses: { label: 'Courses', kind: 'course' },
  lessons: { label: 'Lessons', kind: 'node' },
  content: { label: 'Content', kind: 'block' },
  materials: { label: 'Materials', kind: 'material' },
}

const HL_OPEN = '\uE000'
const HL_CLOSE = '\uE001'
const MAX_MATCHES = 1000
const MAX_BODY = 20_000

const NOISE_KEYS = /^(id|.*_id|answer_key|answer_keys|correct_answer.*|correct_option.*|solution.*|rubric|grading.*|source_material_ids|svg|html|code_language|urls?|image_url|media)$/i

interface IndexedDoc {
  key: string
  kind: SearchHitKind
  subjectId: string
  /** Plain title shown in the row. */
  title: string
  /** Searchable title and aliases (for ranking and highlight fallback). */
  titleText: string
  /** Searchable secondary text (summary, block prose, preview, code/lecturer). */
  body: string
  hit: {
    context: string
    url: string | null
    course?: { id: number | null; subject_id: string; title: string; path: string | null }
    node?: { id: number; key: string; title: string; status: string }
    block?: { id: number; type: string; type_label: string }
    material?: { id: string; kind: string; title: string; course_id: string | null; item_kind: string }
  }
}

interface IndexState {
  builtAt: number
  docs: IndexedDoc[]
  fts: 'ok' | 'failed'
}

// Per-store so two stores in one process (tests) never share an index. Entries hold no handles: the store owns the db.
const states = new WeakMap<Store, IndexState>()

function clean(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[\uE000\uE001]/g, '').replace(/\s+/g, ' ').trim() : ''
}

function collectText(value: unknown, out: string[] = [], depth = 0): string {
  if (depth > 8 || out.length > 400) return out.join(' ')
  if (typeof value === 'string') {
    const s = clean(value)
    if (s && s.length <= 4000 && !/^data:/i.test(s)) out.push(s)
    return out.join(' ')
  }
  if (Array.isArray(value)) {
    for (const item of value) collectText(item, out, depth + 1)
    return out.join(' ')
  }
  if (value && typeof value === 'object') {
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      if (NOISE_KEYS.test(key)) continue
      collectText(inner, out, depth + 1)
    }
  }
  return out.join(' ')
}

/** Plain prose of a lesson block: the engine's curated digest where it knows the type, else every non-noise string. */
export function blockText(type: string, payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  let digest = ''
  try {
    digest = lessonDigest([{ type, payload: payload as Record<string, unknown> }]).replace(/^##[^\n]*\n?/, '').trim()
  } catch { digest = '' }
  const text = digest || collectText(payload)
  return text.slice(0, MAX_BODY)
}

interface ParsedQuery {
  phrases: string[]
  terms: string[]
}

/** Quoted phrases are kept as written; bare tokens are split on whitespace, trimmed of edge punctuation, and need 2+ chars. */
export function parseQuery(raw: string): ParsedQuery {
  const phrases: string[] = []
  const rest = raw.replace(/"([^"]+)"/g, (_all, phrase: string) => { phrases.push(phrase.trim()); return ' ' })
  const terms: string[] = []
  for (const piece of rest.split(/\s+/u)) {
    const token = piece.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '')
    if ([...token].length >= 2) terms.push(token)
  }
  return { phrases: phrases.filter((p) => p.length > 0), terms: [...new Set(terms)] }
}

const CJK_RUN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu
const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

/**
 * CJK runs have no word spaces, so FTS would index "线性代数基础" as one token and miss a mid-run query like "代数".
 * Splitting each CJK character into its own token lets a phrase query match any substring, as the scan path does.
 */
function ftsText(value: string): string {
  return value.replace(CJK_RUN, (run) => ` ${[...run].join(' ')} `).replace(/\s+/g, ' ').trim()
}

function materialKind(kind: string): string {
  switch (kind) {
    case 'photo': return 'image'
    case 'link': return 'url'
    case 'recording': return 'video'
    case 'file': return 'file'
    default: return 'text'
  }
}

function buildDocs(store: Store): IndexedDoc[] {
  const docs: IndexedDoc[] = []
  const subjects = store.live('subjects')
  const subjectById = new Map(subjects.map((s) => [s.id, s]))
  const topics = store.live('topics')
  const nodes = store.recs('node')
  const nodeById = new Map(nodes.map((n) => [n.id, n]))

  // course record → companion course, by the two columns that link the worlds (lessons.ts, lessons/path.ts)
  const courseSubject = new Map<number, Row>()
  for (const subject of subjects) {
    if (Number.isInteger(subject.generated_course_id)) courseSubject.set(Number(subject.generated_course_id), subject)
  }
  for (const course of store.recs('course')) {
    const marker = course.settings?.companion_subject_id
    if (typeof marker === 'string' && subjectById.has(marker)) courseSubject.set(Number(course.id), subjectById.get(marker)!)
  }
  const nodeTopic = new Map<number, Row>()
  for (const topic of topics) if (Number.isInteger(topic.node_id)) nodeTopic.set(Number(topic.node_id), topic)

  // 1. Courses (companion subjects).
  for (const subject of subjects) {
    const title = clean(subject.title)
    if (!title) continue
    const code = clean(subject.code)
    const lecturer = clean(subject.lecturer)
    const path = `/app/courses/${subject.id}`
    const aliases = [code, lecturer].filter(Boolean).join(' · ')
    docs.push({
      key: `course:${subject.id}`,
      kind: 'course',
      subjectId: subject.id,
      title,
      titleText: title,
      body: aliases,
      hit: {
        context: code || 'Course',
        url: path,
        course: { id: Number.isInteger(subject.generated_course_id) ? Number(subject.generated_course_id) : null, subject_id: subject.id, title, path },
      },
    })
  }

  const subjectOfNode = (node: Rec): { subject: Row; topic?: Row } | null => {
    const topic = nodeTopic.get(node.id)
    if (topic) {
      const subject = subjectById.get(topic.subject_id)
      if (subject) return { subject, topic }
    }
    const subject = courseSubject.get(Number(node.course_id))
    return subject ? { subject } : null
  }

  // 2. Lessons: companion topics (with or without a written node) plus written nodes no topic owns.
  const seenNode = new Set<number>()
  for (const topic of topics) {
    const subject = subjectById.get(topic.subject_id)
    if (!subject) continue
    const node = Number.isInteger(topic.node_id) ? nodeById.get(Number(topic.node_id)) : undefined
    if (node) seenNode.add(node.id)
    const title = clean(topic.title)
    if (!title) continue
    const summary = [clean(topic.summary), clean(node?.summary)].filter(Boolean).join('\n')
    const status = node ? String(node.status ?? 'stub') : 'stub'
    docs.push({
      key: `node:topic:${topic.id}`,
      kind: 'node',
      subjectId: subject.id,
      title,
      titleText: title,
      body: summary,
      hit: {
        context: clean(subject.title) || 'Course',
        url: node ? `/app/courses/${subject.id}?open=lesson:${node.id}` : `/app/courses/${subject.id}?open=topic:${topic.id}`,
        course: { id: Number.isInteger(subject.generated_course_id) ? Number(subject.generated_course_id) : null, subject_id: subject.id, title: clean(subject.title), path: `/app/courses/${subject.id}` },
        node: { id: node ? node.id : 0, key: node ? String(node.key ?? node.id) : `topic-${topic.id.slice(-8)}`, title, status },
      },
    })
  }
  for (const node of nodes) {
    if (seenNode.has(node.id)) continue
    const link = subjectOfNode(node)
    if (!link) continue
    const title = clean(node.title)
    if (!title) continue
    docs.push({
      key: `node:${node.id}`,
      kind: 'node',
      subjectId: link.subject.id,
      title,
      titleText: title,
      body: clean(node.summary),
      hit: {
        context: clean(link.subject.title) || 'Course',
        url: `/app/courses/${link.subject.id}?open=lesson:${node.id}`,
        course: { id: Number.isInteger(link.subject.generated_course_id) ? Number(link.subject.generated_course_id) : null, subject_id: link.subject.id, title: clean(link.subject.title), path: `/app/courses/${link.subject.id}` },
        node: { id: node.id, key: String(node.key ?? node.id), title, status: String(node.status ?? 'stub') },
      },
    })
  }

  // 3. Content blocks of every reachable written lesson.
  for (const node of nodes) {
    const link = subjectOfNode(node)
    if (!link) continue
    const lessonTitle = clean(node.title) || 'Lesson'
    const nodeKey = String(node.key ?? node.id)
    const course = { id: Number.isInteger(link.subject.generated_course_id) ? Number(link.subject.generated_course_id) : null, subject_id: link.subject.id, title: clean(link.subject.title), path: `/app/courses/${link.subject.id}` }
    for (const block of store.recs('block', node.id)) {
      const text = blockText(String(block.type ?? ''), block.payload)
      if (!text) continue
      docs.push({
        key: `block:${block.id}`,
        kind: 'block',
        subjectId: link.subject.id,
        title: lessonTitle,
        titleText: lessonTitle,
        body: text,
        hit: {
          context: clean(link.subject.title) || 'Course',
          url: `/app/courses/${link.subject.id}?open=lesson:${node.id}#block-${block.id}`,
          course,
          node: { id: node.id, key: nodeKey, title: lessonTitle, status: String(node.status ?? 'stub') },
          block: { id: Number(block.id), type: String(block.type ?? ''), type_label: blockLabel(String(block.type ?? '')) },
        },
      })
    }
  }

  // 4. Materials and notes (items): pages, boards, files, recordings, photos, links.
  for (const item of store.live('items')) {
    const title = clean(item.title) || 'Untitled note'
    const preview = clean(item.preview)
    const subject = item.subject_id && subjectById.has(item.subject_id) ? subjectById.get(item.subject_id)! : null
    const subjectId = subject ? subject.id : ''
    const url = subject && (item.kind === 'page' || item.kind === 'board')
      ? `/app/courses/${subject.id}?open=${item.kind === 'page' ? 'note' : 'board'}:${item.id}`
      : `/app/notes/${item.id}`
    docs.push({
      key: `material:${item.id}`,
      kind: 'material',
      subjectId,
      title,
      titleText: title,
      body: preview,
      hit: {
        context: subject ? clean(subject.title) : 'My notes',
        url,
        material: { id: String(item.id), kind: materialKind(String(item.kind ?? '')), title, course_id: subject ? subject.id : null, item_kind: String(item.kind ?? '') },
      },
    })
  }
  return docs
}

function ensureIndex(store: Store, disableFts: boolean): IndexState {
  const cached = states.get(store)
  if (cached && cached.builtAt === store.mutations()) return cached
  const docs = buildDocs(store)
  let fts: 'ok' | 'failed' = 'ok'
  if (disableFts) {
    fts = 'failed'
  } else {
    try {
      store.db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS companion_search USING fts5(key UNINDEXED, kind UNINDEXED, subject_id UNINDEXED, title, body, tokenize = 'unicode61 remove_diacritics 2')`)
      store.db.exec('DELETE FROM companion_search')
      const insert = store.db.prepare('INSERT INTO companion_search (key, kind, subject_id, title, body) VALUES (?, ?, ?, ?, ?)')
      for (const doc of docs) insert.run(doc.key, doc.kind, doc.subjectId, ftsText(doc.titleText), ftsText(doc.body))
    } catch {
      fts = 'failed'
      try { store.db.exec('DROP TABLE IF EXISTS companion_search') } catch { /* the index stays absent; the scan answers */ }
    }
  }
  const state: IndexState = { builtAt: store.mutations(), docs, fts }
  states.set(store, state)
  return state
}

interface Ranked {
  doc: IndexedDoc
  score: number
}

function ftsSearch(store: Store, state: IndexState, parsed: ParsedQuery, subjectId: string | null): Ranked[] {
  const byKey = new Map(state.docs.map((d) => [d.key, d]))
  const parts = [
    ...parsed.phrases.map((p) => `"${ftsText(p).replace(/"/g, '""')}"`),
    ...parsed.terms.map((t) => `"${ftsText(t).replace(/"/g, '""')}"*`),
  ]
  if (!parts.length) return []
  const match = parts.join(' AND ')
  const rows = (subjectId
    ? store.db.prepare('SELECT key, bm25(companion_search, 0, 0, 0, 8.0, 1.0) AS rank FROM companion_search WHERE companion_search MATCH ? AND subject_id = ? ORDER BY rank LIMIT ?').all(match, subjectId, MAX_MATCHES)
    : store.db.prepare('SELECT key, bm25(companion_search, 0, 0, 0, 8.0, 1.0) AS rank FROM companion_search WHERE companion_search MATCH ? ORDER BY rank LIMIT ?').all(match, MAX_MATCHES)) as { key: string; rank: number }[]
  const cjkNeedles = [...parsed.phrases, ...parsed.terms].filter((s) => CJK_CHAR.test(s)).map((s) => s.toLowerCase())
  const out: Ranked[] = []
  for (const row of rows) {
    const doc = byKey.get(String(row.key))
    if (!doc) continue
    // FTS phrase matching ignores separators between tokens; keep the literal substring rule the scan path uses.
    if (cjkNeedles.some((n) => !doc.titleText.toLowerCase().includes(n) && !doc.body.toLowerCase().includes(n))) continue
    out.push({ doc, score: -Number(row.rank) })
  }
  return out
}

function scanSearch(state: IndexState, parsed: ParsedQuery, subjectId: string | null): Ranked[] {
  const needles = [...parsed.phrases, ...parsed.terms].map((s) => s.toLowerCase())
  if (!needles.length) return []
  const out: Ranked[] = []
  for (const doc of state.docs) {
    if (subjectId !== null && doc.subjectId !== subjectId) continue
    const title = doc.titleText.toLowerCase()
    const body = doc.body.toLowerCase()
    if (!needles.every((n) => title.includes(n) || body.includes(n))) continue
    let score = 0
    for (const n of needles) {
      score += countOf(title, n) * 8 + countOf(body, n)
    }
    out.push({ doc, score })
  }
  return out.sort((a, b) => b.score - a.score || a.doc.key.localeCompare(b.doc.key))
}

function countOf(haystack: string, needle: string): number {
  if (!needle) return 0
  let count = 0
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + needle.length)) count++
  return count
}

interface Span { start: number; end: number }

function spansOf(text: string, needles: string[]): Span[] {
  const lower = text.toLowerCase()
  const found: Span[] = []
  for (const needle of needles) {
    const term = needle.toLowerCase()
    if (!term) continue
    for (let at = lower.indexOf(term); at >= 0; at = lower.indexOf(term, at + Math.max(1, term.length))) {
      found.push({ start: at, end: at + term.length })
    }
  }
  return found
}

/** A short window of `source` around the first match, every match wrapped in the private-use highlight markers. */
function highlightWindow(source: string, needles: string[], max = 160): string {
  const text = clean(source)
  if (!text) return ''
  const spans = spansOf(text, needles).sort((a, b) => a.start - b.start)
  if (!spans.length) return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`
  const first = spans[0]!
  let start = 0
  let end = text.length
  if (text.length > max) {
    start = Math.max(0, first.start - Math.floor(max / 3))
    end = Math.min(text.length, start + max)
    if (end - start < max) start = Math.max(0, end - max)
    if (start > 0) {
      const space = text.indexOf(' ', start)
      if (space >= 0 && space < first.start) start = space + 1
    }
    if (end < text.length) {
      const space = text.lastIndexOf(' ', end)
      if (space > first.end) end = space
    }
  }
  const slice = text.slice(start, end)
  const relative = spans
    .filter((s) => s.end > start && s.start < end)
    .map((s) => ({ start: Math.max(0, s.start - start), end: Math.min(slice.length, s.end - start) }))
    .sort((a, b) => a.start - b.start)
  const merged: Span[] = []
  for (const span of relative) {
    const last = merged[merged.length - 1]
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end)
    else merged.push({ ...span })
  }
  let out = ''
  let at = 0
  for (const span of merged) {
    out += slice.slice(at, span.start) + HL_OPEN + slice.slice(span.start, span.end) + HL_CLOSE
    at = span.end
  }
  out += slice.slice(at)
  return `${start > 0 ? '…' : ''}${out}${end < text.length ? '…' : ''}`
}

function snippetFor(doc: IndexedDoc, needles: string[]): string {
  const candidates = [doc.body, doc.titleText].filter(Boolean)
  const picked = candidates.find((text) => spansOf(clean(text), needles).length > 0) ?? candidates[0] ?? ''
  return highlightWindow(picked, needles)
}

function hitFor(doc: IndexedDoc, needles: string[]) {
  const snippet = snippetFor(doc, needles)
  const base = { id: doc.key, kind: doc.kind, title: doc.title, context: doc.hit.context, snippet, url: doc.hit.url }
  switch (doc.kind) {
    case 'course': return { ...base, course: doc.hit.course ?? null, node: null, block: null, material: null }
    case 'node': return { ...base, course: doc.hit.course ?? null, node: doc.hit.node ?? null, block: null, material: null }
    case 'block': return { ...base, course: doc.hit.course ?? null, node: doc.hit.node ?? null, block: doc.hit.block ?? null, material: null }
    default: return { ...base, course: null, node: null, block: null, material: doc.hit.material ?? null }
  }
}

export interface SearchOptions {
  /** The scoped course row, already checked by the caller; null means everything. */
  course?: Row | null
  /** Tests only: force the scan path to exercise the degraded ladder. */
  disableFts?: boolean
}

export function searchStore(store: Store, params: URLSearchParams, options: SearchOptions = {}) {
  const started = Date.now()
  const query = (params.get('q') ?? '').trim()
  const course = options.course ?? null
  const focusedKey = params.get('in')
  if (focusedKey !== null && !(GROUP_KEYS as readonly string[]).includes(focusedKey)) {
    throw new Invalid({ in: ['Use one of: courses, lessons, content, materials.'] })
  }
  const focused = focusedKey !== null
  const limitRaw = Number(params.get('limit') ?? '')
  const limit = Number.isFinite(limitRaw) && limitRaw >= 1 ? Math.min(50, Math.trunc(limitRaw)) : focused ? 20 : 8
  const parsed = parseQuery(query)
  const scope = { course_id: course ? String(course.id) : null, course_title: course ? clean(course.title) || null : null }

  if (!parsed.terms.length && !parsed.phrases.length) {
    return { query, scope, retrieval: 'none' as const, degraded: false, took_ms: Date.now() - started, groups: [] }
  }

  const state = ensureIndex(store, options.disableFts === true)
  let ranked: Ranked[]
  let retrieval: 'fts' | 'like' = 'fts'
  let degraded = false
  const subjectId = course ? String(course.id) : null
  if (state.fts === 'ok') {
    try {
      ranked = ftsSearch(store, state, parsed, subjectId)
    } catch {
      state.fts = 'failed'
      ranked = scanSearch(state, parsed, subjectId)
      retrieval = 'like'
      degraded = true
    }
  } else {
    ranked = scanSearch(state, parsed, subjectId)
    retrieval = 'like'
    degraded = true
  }

  const needles = [...parsed.phrases, ...parsed.terms]
  const buckets: Record<SearchGroupKey, ReturnType<typeof hitFor>[]> = { courses: [], lessons: [], content: [], materials: [] }
  for (const { doc } of ranked) {
    const group = doc.kind === 'course' ? 'courses' : doc.kind === 'node' ? 'lessons' : doc.kind === 'block' ? 'content' : 'materials'
    buckets[group].push(hitFor(doc, needles))
  }
  const groups = GROUP_KEYS.map((key) => {
    const all = buckets[key]
    const results = all.slice(0, limit)
    return {
      key,
      label: GROUP_META[key].label,
      results,
      has_more: all.length > results.length,
      total: focused ? all.length : null,
    }
  })
  return {
    query,
    scope,
    retrieval,
    degraded,
    took_ms: Date.now() - started,
    groups: focused ? groups.filter((g) => g.key === focusedKey) : groups,
  }
}
