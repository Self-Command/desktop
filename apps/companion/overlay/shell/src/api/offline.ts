// Offline single-file course page (AC-EXP-03): the companion course → the player's course.json, pasted into the
// built player template with its object images inlined, so the one HTML file opens from disk with the server gone.
// Read-only: every request reads the current rows and writes nothing.
import {
  ARCHETYPES, BLOCK_TYPES, CARRIES_ASSESSMENTS, CODE_LANGUAGES, ENABLED_TYPES, MARKS, PAYLOAD_SCHEMAS, AssessmentItemSchema, CourseBlockSchema,
  courseJsonForHtml, injectCourse, isEnabledType, validateCourse,
} from '@bilimind/core'
import type { BlockType } from '@bilimind/core'
import { normaliseItem } from '@bilimind/engine/normalise/assessment'
import { normalisePayload } from '@bilimind/engine/normalise/blocks'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { UUID } from './rules.ts'
import { RETIRED, byPlace, byPosition } from './lessons/wire.ts'
import { wireTime, type Raw, type Rec, type Store } from './store.ts'
import { validZone, zoneFor } from './zone.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROUTE = '/companion/export/course-offline.html'
const EXAM_KINDS = new Set(['exam', 'final', 'midterm'])
const DAY = /^\d{4}-\d{2}-\d{2}$/

export interface OfflineExportOptions {
  /** Built player template (`packages/player/dist/player.html`); default: env or repository layout. */
  templatePath?: string
  /** Folder holding `obj-*.webp`; default: beside the template's skill folder. */
  assetsDir?: string
}

type Note = (event: { kind: string; action: string; outcome: string; [key: string]: unknown }) => void

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  })

const failure = (status: number, code: string, message: string, extra: { hint?: string; retryable?: boolean; errors?: Record<string, string[]> } = {}): Response =>
  json(status, { code, message, ...(extra.hint ? { hint: extra.hint } : {}), retryable: extra.retryable ?? false, ...(extra.errors ? { errors: extra.errors } : {}) })

const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | null =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value) ? value as T : null

const textOf = (value: unknown, max = 2000): string => (typeof value === 'string' ? value.trim().slice(0, max) : '')

function ymdIn(ms: number, zone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(ms)
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
    return `${get('year')}-${get('month')}-${get('day')}`
  } catch {
    return new Date(ms).toISOString().slice(0, 10)
  }
}

/** Same cleaning the SPA's `fileName()` applies; Windows refuses reserved names whatever the extension. */
function safeName(title: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 100)
    .trim()
  if (!cleaned) return 'Course'
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleaned) ? `${cleaned}_` : cleaned
}

/** RFC 5987 header: `filename*` is authoritative, `filename` is the ASCII fallback (non-ASCII runs become `-`). */
export function offlineDisposition(title: string): string {
  const scope = safeName(title)
  const full = `${scope} – offline.html`
  const asciiScope = scope.replace(/[^\x20-\x7e]+/g, '-').replace(/-{2,}/g, '-').replace(/^[\s.-]+|[\s.-]+$/g, '') || 'Course'
  const ascii = `${asciiScope} - offline.html`
  const encoded = encodeURIComponent(full).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`
}

// ---------- companion rows -> course.json ----------

function clozeInput(a: Rec): Raw {
  if (a.kind !== 'cloze') return a
  const key = a.answer_key && typeof a.answer_key === 'object' ? a.answer_key as Raw : {}
  if (key.accepted !== undefined || key.answers !== undefined || key.answer !== undefined || !Array.isArray(key.blanks)) return a
  const flat = (key.blanks as unknown[]).flatMap((b) => (Array.isArray(b) ? b : b && typeof b === 'object' && Array.isArray((b as Raw).accepted) ? (b as Raw).accepted as unknown[] : [b]))
  const accepted = flat.filter((x): x is string | number => typeof x === 'string' || typeof x === 'number').map(String)
  return { ...a, answer_key: { ...key, accepted } }
}

function mapAssessments(store: Store, node: Rec, block: Rec, ids: Map<number, string>): Raw[] {
  const out: Raw[] = []
  const rows = store.recs('assessment', node.id).filter((a) => a.block_id === block.id && a.position !== RETIRED).sort(byPosition)
  for (const row of rows) {
    const normalised = normaliseItem(clozeInput(row)).item
    if (!normalised) continue
    const id = ids.get(row.id) ?? `q${ids.size + 1}`
    ids.set(row.id, id)
    const item = { id, ...normalised }
    if (AssessmentItemSchema.safeParse(item).success) out.push(item)
  }
  return out
}

function mapBlockPayload(type: BlockType, raw: unknown, language: string): unknown | null {
  const direct = PAYLOAD_SCHEMAS[type].safeParse(raw)
  if (direct.success) return raw
  const repaired = normalisePayload(type, raw, { language }).payload
  return repaired && PAYLOAD_SCHEMAS[type].safeParse(repaired).success ? repaired : null
}

interface MappedNode {
  node: Rec
  id: string
  blocks: Raw[]
  formats: string[]
}

function isDay(value: unknown): value is string {
  return typeof value === 'string' && DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
}

/** The player contract for a companion course. Returns null when the course has no written lesson to show. */
export function buildOfflineCourse(store: Store, subject: Raw, course: Rec | null, now = Date.now()): Raw | null {
  const zone = zoneFor(store)
  const language = textOf(course?.language, 20) || 'en'
  const goalRow = subject.goal_id ? store.get('goals', String(subject.goal_id)) : null

  // Written lessons: nodes with at least one block that survives validation.
  const nodes = course ? store.recs('node', course.id).sort(byPlace) : []
  const mapped: MappedNode[] = []
  const usedIds = new Set<string>()
  for (const node of nodes) {
    const baseId = textOf(node.key, 200) || `lesson_${node.id}`
    let id = baseId
    for (let n = 2; usedIds.has(id); n++) id = `${baseId}_${n}`
    const blocks: Raw[] = []
    const assessIds = new Map<number, string>()
    for (const raw of store.recs('block', node.id).sort(byPosition)) {
      const type = raw.type
      if (!isEnabledType(type)) continue
      const payload = mapBlockPayload(type, raw.payload ?? {}, language)
      if (payload === null) continue
      const carries = CARRIES_ASSESSMENTS.includes(type as BlockType)
      const assessments = carries ? mapAssessments(store, node, raw, assessIds) : []
      const title = typeof (payload as Raw).title === 'string' && (payload as Raw).title.trim() ? String((payload as Raw).title).trim() : null
      const block = { id: `b${blocks.length + 1}`, type, title, cites: [], payload, assessments }
      if (CourseBlockSchema.safeParse(block).success) blocks.push(block)
    }
    if (!blocks.length) continue
    usedIds.add(id)
    const planned = Array.isArray(node.planned_block_types) ? node.planned_block_types : []
    const types = [...new Set([...blocks.map((b) => b.type as string), ...planned.filter((t: unknown) => isEnabledType(t))])]
    mapped.push({ node, id, blocks, formats: types.filter((t) => (BLOCK_TYPES as readonly string[]).includes(t)) })
  }
  if (!mapped.length) return null

  const byNodeId = new Map(mapped.map((m) => [m.node.id as number, m]))
  const parentOf = (m: MappedNode): MappedNode | null => {
    const pid = Number(m.node.branch_of_node_id)
    return Number.isInteger(pid) && pid !== m.node.id ? byNodeId.get(pid) ?? null : null
  }
  const topOf = (m: MappedNode): MappedNode => {
    let cur = m
    const seen = new Set<number>([cur.node.id as number])
    for (let p = parentOf(cur); p && !seen.has(p.node.id as number); p = parentOf(p)) {
      seen.add(p.node.id as number)
      cur = p
    }
    return cur
  }
  const childrenOf = new Map<number, MappedNode[]>()
  for (const m of mapped) {
    const top = topOf(m)
    if (top === m) continue
    const list = childrenOf.get(top.node.id as number) ?? []
    list.push(m)
    childrenOf.set(top.node.id as number, list)
  }

  // Plan tasks for this subject: days, lesson days and review counts.
  const topics = new Map(store.live('topics').filter((t) => t.subject_id === subject.id).map((t) => [t.id, t]))
  const nodeLesson = new Map(mapped.map((m) => [m.node.id as number, m.id]))
  const tasks = store.live('plan-tasks').filter((t) => t.subject_id === subject.id && isDay(t.date))
  const lessonDay = new Map<number, string>()
  const planByDate = new Map<string, { lessons: Set<string>; reviews: number; minutes: number }>()
  for (const task of tasks) {
    const date = task.date as string
    const day = planByDate.get(date) ?? { lessons: new Set<string>(), reviews: 0, minutes: 0 }
    const minutes = Number(task.minutes)
    day.minutes += Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : 0
    if (task.kind === 'review') day.reviews += 1
    const topic = task.topic_id ? topics.get(String(task.topic_id)) : null
    const nodeId = Number(topic?.node_id)
    const lessonId = Number.isInteger(nodeId) ? nodeLesson.get(nodeId) : undefined
    if (lessonId) {
      day.lessons.add(lessonId)
      const first = lessonDay.get(nodeId)
      if (!first || date < first) lessonDay.set(nodeId, date)
    }
    planByDate.set(date, day)
  }

  // Goal and the nearest upcoming exam.
  const deadline = isDay(goalRow?.ends_on) ? goalRow.ends_on as string : null
  const exams = store.live('deadlines')
    .filter((d) => d.subject_id === subject.id && EXAM_KINDS.has(String(d.kind)) && d.status === 'upcoming' && typeof d.due_at === 'string' && !Number.isNaN(Date.parse(d.due_at)) && Date.parse(d.due_at) >= now)
    .sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at))
  const exam = exams[0] ?? null
  const examAt = exam ? wireTime(Date.parse(exam.due_at)) : null
  const examDate = exam ? ymdIn(Date.parse(exam.due_at), zone) : null
  if (examDate) {
    const day = planByDate.get(examDate) ?? { lessons: new Set<string>(), reviews: 0, minutes: 0 }
    planByDate.set(examDate, day)
  }

  const lessonIds = new Set(mapped.map((m) => m.id))
  const goalMinutes = Number(goalRow?.minutes_per_session)
  const title = textOf(subject.title, 200) || textOf(course?.title, 200) || 'Course'
  const goalText = (textOf(course?.goal, 140) || textOf(goalRow?.title, 140) || title).slice(0, 140)
  const goalZone = validZone(goalRow?.timezone) ? String(goalRow!.timezone) : zone
  const builtAt = wireTime(now)
  const codeLanguage = oneOf(course?.code_language, CODE_LANGUAGES)

  const path: Raw[] = []
  const topNodes = mapped.filter((m) => topOf(m) === m)
  topNodes.forEach((m, index) => {
    const children = childrenOf.get(m.node.id as number) ?? []
    const summary = textOf(m.node.summary, 4000)
    const topic: Raw = {
      id: m.id,
      step: index + 1,
      title: textOf(m.node.title, 300) || m.id,
      section: textOf(m.node.section, 200) || null,
      lesson: m.id,
      minutes: Math.max(0, Math.round(Number(m.node.estimated_minutes) || 0)),
      note: textOf(m.node.note, 2000) || null,
      ...(summary ? { summary } : {}),
      archetype: oneOf(m.node.archetype, ARCHETYPES) ?? 'conceptual',
      formats: m.formats,
      weight: null,
      cut: false,
      cut_reason: null,
      items: children.map((c) => ({
        id: c.id,
        title: textOf(c.node.title, 300) || c.id,
        mark: oneOf(c.node.mark, MARKS),
        lesson: c.id,
        group: textOf(c.node.group, 200) || null,
        minutes: Math.max(0, Math.round(Number(c.node.estimated_minutes) || 0)),
      })),
    }
    path.push(topic)
  })

  const lessons: Raw[] = mapped.map((m, index) => {
    const parent = topOf(m) === m ? null : topOf(m).id
    const day = lessonDay.get(m.node.id as number) ?? null
    return {
      id: m.id,
      n: index + 1,
      title: textOf(m.node.title, 300) || m.id,
      summary: textOf(m.node.summary, 4000),
      archetype: oneOf(m.node.archetype, ARCHETYPES) ?? 'conceptual',
      minutes: Math.max(1, Math.round(Number(m.node.estimated_minutes) || 10)),
      track: m.node.track === 'subtopic' ? 'subtopic' : 'core',
      parent: parent && lessonIds.has(parent) ? parent : null,
      mark: oneOf(m.node.mark, MARKS),
      section: textOf(m.node.section, 200) || null,
      day: isDay(day) ? day : null,
      formats: m.formats,
      ...(m.node.thin === true ? { thin: true } : {}),
      blocks: m.blocks,
      narration: null,
    }
  })

  const days = [...planByDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, day]) => ({
      date,
      lessons: [...day.lessons].filter((id) => lessonIds.has(id)),
      reviews: day.reviews,
      minutes: day.minutes,
      ...(date === examDate ? { exam: true } : {}),
    }))
  const usedMinutes = days.reduce((sum, d) => sum + d.minutes, 0)

  const totalBlocks = mapped.reduce((sum, m) => sum + m.blocks.length, 0)
  const totalQuestions = mapped.reduce((sum, m) => sum + m.blocks.reduce((n, b) => n + (Array.isArray(b.assessments) ? b.assessments.length : 0), 0), 0)
  const cards = store.live('cards').filter((c) => c.subject_id === subject.id && !c.suspended).length
  const totalMinutes = lessons.reduce((sum, l) => sum + Number(l.minutes), 0)
  const further = (Array.isArray(course?.further) ? course!.further as Raw[] : [])
    .filter((f) => f && typeof f.title === 'string' && f.title.trim() && typeof f.topic === 'string' && f.topic.trim())
    .map((f) => ({ title: f.title.trim(), topic: f.topic.trim(), ...(typeof f.after_key === 'string' && f.after_key.trim() ? { after_key: f.after_key.trim() } : {}) }))

  return {
    schema: 'bilimind.course/1',
    id: `c-${subject.id}`,
    title,
    lede: goalText,
    skin: 'cobalt',
    object: 'img/obj-book.webp',
    chips: ['i-book'],
    language,
    built_at: builtAt,
    allows_code: Boolean(course?.allows_code ?? true),
    code_language: codeLanguage,
    attribution: 'Offline copy exported from your BiliMind library.',
    goal: {
      sentence: goalText,
      exam_at: examAt,
      deadline,
      minutes_per_day: Number.isFinite(goalMinutes) && goalMinutes > 0 ? Math.round(goalMinutes) : 30,
      audience: 'student',
      assumptions: [],
      timezone: goalZone,
    },
    plan: { days, weights: [], cut: [], capacity_min: usedMinutes, used_min: usedMinutes, warnings: [] },
    path,
    further,
    lessons,
    narration: null,
    receipts: {
      files: 0, pages: 0, steps: path.length, lessons: lessons.length, agents: 0,
      checks: { run: 0, passed: 0, repaired: 0, flagged: 0 },
      tests: { run: 0, passed: 0 },
      code_fixed: 0, quiz_checked: 0, quiz_items: totalQuestions, blocks: totalBlocks, items: totalQuestions,
      rejected: 0, rewritten: 0, labels: { beyond_slides: 0 },
      narration_min: 0, cards, minutes: totalMinutes, cost_usd: 0, credits: null, wall_ms: 0,
      log: [], excluded: [],
    },
    sources: [],
    exports: [],
    review: { generated_at: builtAt, cards: [] },
  }
}

// ---------- template + assets ----------

function findUp(rel: string, from = HERE, levels = 8): string | null {
  let dir = from
  for (let i = 0; i < levels; i++) {
    const candidate = join(dir, rel)
    if (existsSync(candidate)) return candidate
    const up = dirname(dir)
    if (up === dir) break
    dir = up
  }
  return null
}

function validTemplate(file: string): string | null {
  try {
    if (!existsSync(file) || !statSync(file).isFile()) return null
    return readFileSync(file, 'utf8').includes('__BM_COURSE__') ? resolve(file) : null
  } catch { return null }
}

function resolveTemplate(explicit?: string): string | null {
  const direct = explicit ?? process.env.BILIMIND_TEMPLATE
  if (direct) return validTemplate(direct)
  for (const candidate of [
    join(HERE, 'templates', 'player.html'),
    findUp(join('skills', 'bilimind', 'templates', 'player.html')),
    findUp(join('packages', 'player', 'dist', 'player.html')),
  ].filter((p): p is string => Boolean(p))) {
    const found = validTemplate(candidate)
    if (found) return found
  }
  return null
}

function resolveAssetsDir(templateFile: string, explicit?: string): string | null {
  const hasObjects = (candidate: string): string | null => {
    try {
      return existsSync(candidate) && readdirSync(candidate).some((name) => /^obj-[a-z0-9-]+\.webp$/i.test(name)) ? resolve(candidate) : null
    } catch { return null }
  }
  const direct = explicit ?? process.env.BILIMIND_ASSETS
  if (direct) return hasObjects(direct)
  const dir = dirname(templateFile)
  for (const candidate of [
    join(dir, 'assets'),
    join(dir, '..', 'assets'),
    join(dir, 'img'),
    findUp(join('skills', 'bilimind', 'assets')),
    findUp(join('packages', 'player', 'public', 'img')),
  ].filter((p): p is string => Boolean(p))) {
    const found = hasObjects(candidate)
    if (found) return found
  }
  return null
}

function inlineAssets(assetsDir: string): Record<string, string> {
  const map: Record<string, string> = {}
  for (const name of readdirSync(assetsDir).filter((n) => /^obj-[a-z0-9-]+\.webp$/i.test(n)).sort()) {
    map[`img/${name}`] = `data:image/webp;base64,${readFileSync(join(assetsDir, name)).toString('base64')}`
  }
  return map
}

/** Put the course JSON and the inlined object images into the template; throws when the template is not a player. */
export function renderOfflineHtml(templateHtml: string, course: unknown, assets: Record<string, string>): string {
  const withCourse = injectCourse(templateHtml, course)
  const tag = `<script id="bm-assets" type="application/json">${courseJsonForHtml(assets)}</script>`
  const re = /(<script id="bm-course" type="application\/json">[\s\S]*?<\/script>)/
  if (!re.test(withCourse)) throw new Error('player template has no bm-course script tag')
  return withCourse.replace(re, (_match, script: string) => `${script}\n    ${tag}`)
}

// ---------- route ----------

export function offlineExport(store: Store, method: string, path: string, params: URLSearchParams, options: OfflineExportOptions = {}, observe?: Note): Response | null {
  if (path !== ROUTE) return null
  const note = (event: { outcome: string; [key: string]: unknown }) => {
    try { observe?.({ kind: 'export', action: 'course.offline', ...event }) } catch { /* logging must never fail the export */ }
  }
  if (method !== 'GET' && method !== 'HEAD') {
    return json(405, { code: 'method_not_allowed', message: 'Method not allowed.', retryable: false }, { allow: 'GET, HEAD' })
  }

  const subjectParam = params.get('subject_id')
  const courseParam = params.get('course_id')
  if (subjectParam && courseParam && subjectParam !== courseParam) {
    note({ outcome: 'error', reason: 'invalid' })
    return failure(422, 'invalid_request', 'course_id and subject_id must match.', { errors: { course_id: ['course_id and subject_id must match.'] } })
  }
  const id = subjectParam || courseParam
  if (!id) {
    note({ outcome: 'error', reason: 'invalid' })
    return failure(422, 'invalid_request', 'subject_id is required.', { errors: { subject_id: ['The subject_id query parameter is required.'] } })
  }
  const subject = UUID.test(id) ? store.get('subjects', id) : null
  if (!subject) {
    note({ outcome: 'error', reason: 'course' })
    return failure(404, 'course_not_found', 'Course not found.')
  }

  const templateFile = resolveTemplate(options.templatePath)
  const assetsDir = templateFile ? resolveAssetsDir(templateFile, options.assetsDir) : null
  if (!templateFile || !assetsDir) {
    note({ outcome: 'error', reason: 'template' })
    return failure(503, 'export_unavailable', 'The offline course player is not installed on this server.', { hint: 'Set BILIMIND_TEMPLATE and BILIMIND_ASSETS to a built player, or reinstall the image.' })
  }

  try {
    const course = subject.generated_course_id != null ? store.rec('course', Number(subject.generated_course_id)) : null
    const linked = course ?? store.recs('course').find((c) => c.settings?.companion_subject_id === subject.id) ?? null
    const payload = buildOfflineCourse(store, subject, linked, Date.now())
    if (!payload) {
      note({ outcome: 'error', reason: 'empty' })
      return failure(422, 'course_empty', 'This course has no written lessons to export yet.', { hint: 'Write or generate at least one lesson in this course, then export again.' })
    }
    const checked = validateCourse(payload)
    if (!checked.ok) throw new Error(`offline course.json failed validation: ${checked.errors.slice(0, 3).join('; ')}`)
    const templateHtml = readFileSync(templateFile, 'utf8')
    const html = renderOfflineHtml(templateHtml, payload, inlineAssets(assetsDir))
    const bytes = Buffer.from(html, 'utf8')
    const lessons = Array.isArray(payload.lessons) ? payload.lessons.length : 0
    const blocks = (Array.isArray(payload.lessons) ? payload.lessons : []).reduce((n: number, l: Raw) => n + (Array.isArray(l.blocks) ? l.blocks.length : 0), 0)
    note({ outcome: 'ok', lessons, blocks, bytes: bytes.byteLength })
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-disposition': offlineDisposition(textOf(subject.title, 200) || textOf(linked?.title, 200) || 'Course'),
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'content-length': String(bytes.byteLength),
      },
    })
  } catch (error) {
    note({ outcome: 'error', reason: 'render', message: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300) })
    return json(500, { message: 'Something went wrong on this computer.' })
  }
}
