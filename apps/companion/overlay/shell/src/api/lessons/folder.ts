// Building a course from a folder, in the chat: the older pipeline, which runs for a long while in a process of its own
// (ingest, outline, write, re-solve every auto-marked answer against the files, build), then lands in the database as
// an ordinary course. The Checker's report comes with it, as a file in the course. The folder comes only from the
// app's own dialog on the desktop, or from an uploaded zip / the read-only server import root on the web host: the chat
// holds a token for it, never a path it could have been handed.
import { createHash } from 'node:crypto'
import { NEEDS_VOICE } from './writer.ts'
import { BilimindError, type EngineConfig } from '@bilimind/engine/contracts'
import { readIngest } from '@bilimind/engine/ingest/index'
import { lessonSources, teachingChunks } from '@bilimind/engine/prompts/context'
import type { Chunk } from '@bilimind/core'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { dayKey } from '../../../../app/companion/time.ts'
import { cleanName } from '../files.ts'
import { newJob, saveJob, updateJob } from '../jobs.ts'
import { createRow } from '../rows.ts'
import { Invalid } from '../rules.ts'
import { wireTime, type Raw, type Rec, type Store } from '../store.ts'
import { replaceContent, type WrittenBlock } from './blocks.ts'
import { extractFolderZip, failureOf, folderFileName, MAX_FOLDER_ZIP_BYTES } from './folder-archive.ts'
import { countReadable, sourceMapFor, symlinkIn, type FolderOrigin, type FolderSource } from './folder-sources.ts'
import { planned } from './path.ts'
import { record } from './revisions.ts'

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const MAX_IMPORT_AGE_MS = 24 * 60 * 60 * 1000
const SOURCE_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
  html: 'text/html',
  htm: 'text/html',
}

export interface ServerDir {
  name: string
  path: string
  files: number
}

export interface ServerListing {
  available: boolean
  reason: string | null
  path: string | null
  title: string | null
  files: number
  dirs: ServerDir[]
  parent: string | null
}

export interface FolderSelection {
  id: string
  title: string
  files: number
  source: FolderOrigin
  path?: string
  ignored?: number
  bytes?: number
}

export interface FolderDeps {
  /** The system's folder dialog (desktop). */
  pick(title?: string): Promise<string | null>
  /** The web host's read-only server folder under BILIMIND_IMPORT_ROOT, by relative path ('' = root). */
  pickAt?(relativePath: string): Promise<string | null>
  /** List one directory under the server import root. */
  browse?(relativePath: string): Promise<ServerListing>
  /** Run the pipeline to the end. Rejects with what went wrong. */
  build(input: { src: string; sentence: string; outRoot: string; config: EngineConfig; progress: (text: string) => void }): Promise<{ course: string; sources?: FolderSource[] }>
  /** Kill a running build. */
  stop(): void
}

interface PickedFolder {
  dir: string
  title: string
  origin: FolderOrigin
  /** Selected path under the server import root (server origin only). */
  prefix: string
}

const cleanTitle = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null
  const value = raw.replace(/[\x00-\x1f\x7f]/g, '').replace(/\s+/g, ' ').trim()
  return value ? value.slice(0, 120) : null
}

export interface ImportedBuilt {
  subject: Raw
  report: Raw | null
  course: Rec
}

/** What's in a built course goes in as an ordinary one: a goal, a path of topics, lessons with their questions. */
export function importBuilt(store: Store, built: Raw, folder: string, zone: string, filesDir: string, sources?: FolderSource[], voiceAllowed?: (type: string) => boolean): ImportedBuilt {
  const today = dayKey(Date.now())
  const goalIn: Raw = built.goal ?? {}
  const minutes = Number(goalIn.minutes_per_day) > 0 ? Number(goalIn.minutes_per_day) : 45
  const ends = typeof goalIn.deadline === 'string' && goalIn.deadline > today ? goalIn.deadline : null
  const goal = createRow(store, 'goals', {
    title: String(built.title).slice(0, 200),
    kind: 'self',
    starts_on: today,
    ends_on: ends,
    finish_kind: goalIn.exam_at ? 'exam' : ends ? 'date' : null,
    finish_label: goalIn.exam_at ? 'Exam' : null,
    sessions_per_week: 7,
    minutes_per_session: minutes,
    timezone: zone,
    status: 'active',
  })
  const used = store.live('subjects').map((s) => s.color)
  const subject = createRow(store, 'subjects', {
    goal_id: goal.id,
    title: String(built.title).slice(0, 200),
    color: ['db', 'net', 'prg', 'mth', 'seg', 'eng', 'ita'].find((c) => !used.includes(c)) ?? 'c8',
    source: 'import',
    format: 'path',
    position: Math.max(-1, ...store.live('subjects').map((s) => Number(s.position) || 0)) + 1,
  })
  const course = store.add('course', null, {
    uuid: crypto.randomUUID(),
    slug: null,
    title: String(built.title).slice(0, 200),
    topic: String(goalIn.sentence ?? built.title),
    language: built.language ?? 'en',
    allows_code: Boolean(built.allows_code),
    code_language: built.code_language ?? null,
    level: null,
    goal: goalIn.sentence ?? null,
    minutes_per_week: null,
    source_type: 'materials',
    status: 'ready',
    further: built.further ?? [],
    settings: { formats_preferred: [], depth: 'standard', include_code: Boolean(built.allows_code), companion_subject_id: subject.id },
    folder,
    ...(sources?.length ? { source_origin: sources[0]!.origin } : {}),
    built_cost_usd: Number(built.receipts?.cost_usd) || 0,
    checks: built.receipts?.checks ?? null,
  })
  store.put('subjects', { ...subject, generated_course_id: course.id })

  let ingestFiles: Raw[] = []
  try { ingestFiles = (readIngest(folder)?.files ?? []) as Raw[] } catch { ingestFiles = [] }
  const materialByFile = new Map<string, number>()
  ingestFiles.forEach((f, i) => {
    const id = Number(f.material_id) > 0 ? Number(f.material_id) : i + 1
    const name = String(f.name ?? '')
    if (!name) return
    materialByFile.set(`sources/${name}`, id)
    materialByFile.set(name, id)
  })
  for (const [i, s] of ((built.sources ?? []) as Raw[]).entries()) {
    const file = String(s.file ?? '')
    if (!file) continue
    const tagged = /^s(\d+)$/.exec(String(s.id ?? ''))
    const id = tagged ? Number(tagged[1]) : i + 1
    if (!materialByFile.has(file)) materialByFile.set(file, id)
  }

  const lessons = new Map<string, Raw>((built.lessons ?? []).map((l: Raw) => [l.id, l]))
  const places: Raw[] = built.path?.length ? built.path : (built.lessons ?? []).map((l: Raw) => ({ id: l.id, title: l.title, summary: l.summary, lesson: l.id, minutes: l.minutes, archetype: l.archetype, section: l.section }))
  const writeLesson = (node: Rec, lesson: Raw) => {
    const blocks: WrittenBlock[] = (lesson.blocks as Raw[]).filter((b) => !NEEDS_VOICE.has(String(b.type)) || voiceAllowed?.(String(b.type)) === true).map((b) => {
      // A block's sources by which file, so its chip counts them: the quotes themselves are in the report.
      const cites = (Array.isArray(b.cites) ? b.cites : []) as Raw[]
      const files: string[] = [...new Set(cites.map((c) => String(c?.file ?? '')))]
      const materialIds: number[] = []
      files.forEach((file, i) => {
        const id = materialByFile.get(file) ?? materialByFile.get(file.replace(/^sources\//, '')) ?? (materialByFile.size ? undefined : i + 1)
        if (typeof id === 'number' && !materialIds.includes(id)) materialIds.push(id)
      })
      const titled = b.title && b.type === 'explainer' ? { ...b.payload, markdown: `## ${b.title}\n\n${b.payload.markdown ?? ''}` } : b.payload
      return {
        type: b.type,
        payload: titled,
        source_material_ids: materialIds.length ? materialIds : null,
        assessments: (b.assessments ?? []).map((a: Raw) => ({ kind: a.kind, prompt: a.prompt, options: a.options ?? null, answer_key: a.answer_key ?? null, rubric: a.rubric ?? null, grader: a.grader ?? 'deterministic', max_score: a.max_score ?? 100, bloom: a.bloom, explanation: a.explanation, verdict: a.verdict ?? null })),
      }
    })
    replaceContent(store, node, blocks)
    record(store, store.rec('node', node.id)!, 'generated')
  }
  const place = (entry: Raw, layer: number, position: number, parent: { topic: Raw; node: Rec } | null) => {
    const lesson = entry.lesson ? lessons.get(entry.lesson) : null
    const topic = createRow(store, 'topics', { subject_id: subject.id, parent_id: parent?.topic.id ?? null, title: String(entry.title).slice(0, 300), summary: entry.summary ?? lesson?.summary ?? null, position, source: 'extracted' })
    const archetype = lesson?.archetype ?? entry.archetype ?? null
    const node = store.add('node', course.id, {
      course_id: course.id,
      key: String(entry.id),
      title: String(lesson?.title ?? entry.title),
      summary: lesson?.summary ?? entry.summary ?? null,
      concept_key: String(entry.title),
      archetype,
      planned_block_types: archetype ? planned(archetype) : [],
      track: parent ? 'subtopic' : 'core',
      branch_of_node_id: parent?.node.id ?? null,
      mark: entry.mark ?? null,
      group: entry.group ?? null,
      section: parent ? null : entry.section ?? null,
      note: entry.note ?? null,
      layer,
      position: parent ? position + 1 : 0,
      estimated_minutes: Number(lesson?.minutes ?? entry.minutes) > 0 ? Number(lesson?.minutes ?? entry.minutes) : minutes,
      status: lesson ? 'ready' : 'stub',
      topic_id: topic.id,
    })
    store.put('topics', { ...store.get('topics', topic.id)!, node_id: node.id })
    if (lesson) writeLesson(node, lesson)
    return { topic, node }
  }
  let previous: string | null = null
  places.forEach((entry: Raw, layer: number) => {
    // A chapter heading once, on the step that opens it.
    const section = entry.section && entry.section !== previous ? entry.section : null
    previous = entry.section ?? previous
    const step = place({ ...entry, section }, layer, layer, null)
    ;(entry.items ?? []).forEach((item: Raw, position: number) => place(item, layer, position, step))
  })

  if (goalIn.exam_at && Date.parse(goalIn.exam_at) > Date.now()) {
    createRow(store, 'deadlines', {
      subject_id: subject.id,
      kind: 'exam',
      title: 'Exam',
      due_at: wireTime(goalIn.exam_at),
      all_day: false,
      confidence: 'own',
      status: 'upcoming',
      sources: [{ kind: 'user', confidence: 'own', evidence: `"${String(goalIn.sentence ?? '').slice(0, 300)}"` }],
      topic_ids: [],
    })
  }

  let report: Raw | null = null
  const from = join(folder, 'REPORT.md')
  if (existsSync(from)) {
    const id = crypto.randomUUID()
    const stored = `${id}.md`
    copyFileSync(from, join(filesDir, stored))
    report = createRow(store, 'items', {
      id,
      subject_id: subject.id,
      kind: 'file',
      title: `What was checked in ${String(built.title).slice(0, 200)}.md`,
      preview: readFileSync(from, 'utf8').slice(0, 4000),
      meta: { path: stored, mime: 'text/markdown', size: statSync(from).size },
      source: 'made',
    })
  }

  // Each readable source the build ingested keeps a link back to the file it came from (zip path or import root path).
  if (sources?.length) {
    const byName = new Map(sources.map((s) => [s.name, s]))
    const byPath = new Map(sources.map((s) => [s.path, s]))
    const materials = ingestFiles.length
      ? ingestFiles.map((f, i) => ({
        material_id: Number(f.material_id) > 0 ? Number(f.material_id) : i + 1,
        name: String(f.name ?? ''),
        title: typeof f.title === 'string' ? f.title : null,
        kind: typeof f.kind === 'string' ? f.kind : null,
        role: typeof f.role === 'string' ? f.role : null,
        pages: typeof f.pages === 'number' ? f.pages : null,
        words: typeof f.words === 'number' ? f.words : null,
      }))
      : ((built.sources ?? []) as Raw[]).map((s, i) => {
        const tagged = /^s(\d+)$/.exec(String(s.id ?? ''))
        return {
          material_id: tagged ? Number(tagged[1]) : i + 1,
          name: String(s.file ?? '').replace(/^sources\//, ''),
          title: typeof s.title === 'string' ? s.title : null,
          kind: typeof s.kind === 'string' ? s.kind : null,
          role: typeof s.role === 'string' ? s.role : null,
          pages: typeof s.pages === 'number' ? s.pages : null,
          words: null as number | null,
        }
      })
    for (const material of materials) {
      const name = material.name
      if (!name || name !== basename(name) || name === '.' || name === '..') continue
      const map = byName.get(name) ?? byPath.get(name)
      if (!map) continue
      const from = join(folder, 'sources', name)
      if (!existsSync(from)) continue
      let data: Buffer
      try { data = readFileSync(from) } catch { continue }
      const id = crypto.randomUUID()
      const ext = extname(name).slice(1).toLowerCase() || 'bin'
      const stored = `${id}.${ext}`
      try { copyFileSync(from, join(filesDir, stored)) } catch { continue }
      const original = map.path
      createRow(store, 'items', {
        id,
        subject_id: subject.id,
        session_id: null,
        topic_id: null,
        parent_id: null,
        kind: 'file',
        title: cleanName(basename(original), ext).slice(0, 500),
        preview: null,
        meta: {
          path: stored,
          mime: SOURCE_MIME[ext] ?? 'application/octet-stream',
          size: data.byteLength,
          sha256: createHash('sha256').update(data).digest('hex'),
          material_id: material.material_id,
          original_path: original,
          origin: map.origin,
          source_name: name,
          source_title: material.title,
          source_kind: material.kind,
          source_role: material.role,
          pages: material.pages,
          words: material.words,
        },
        source: 'import',
        source_ref: `${map.origin}:${original}`.slice(0, 500),
        position: material.material_id,
        pinned: false,
      })
    }
  }
  return { subject: store.get('subjects', subject.id)!, report, course }
}

/** A later lesson of a folder's course reads the same files the first ones did. */
export function chunksForLesson(course: Rec, node: Rec): Chunk[] {
  if (!course.folder) return []
  try {
    const pool = teachingChunks(readIngest(course.folder))
    return pool.length ? lessonSources(pool, { title: node.title, summary: node.summary ?? undefined, concept_key: node.concept_key ?? undefined }).chunks : []
  } catch {
    return []
  }
}

function pruneImports(dir: string, keep: Set<string>): void {
  let names: string[]
  try { names = readdirSync(dir) } catch { return }
  const cutoff = Date.now() - MAX_IMPORT_AGE_MS
  for (const name of names) {
    if (keep.has(join(dir, name))) continue
    const abs = join(dir, name)
    try {
      if (statSync(abs).mtimeMs > cutoff) continue
      rmSync(abs, { recursive: true, force: true })
    } catch { /* best effort */ }
  }
}

/** `a/b/` -> `a/b`; null when the value is absolute, traverses, or carries characters a relative path cannot. */
function normalizeRelative(raw: string): string | null {
  if (raw === '') return ''
  if (raw.includes('\\') || raw.includes('\0') || /[\x00-\x1f\x7f]/.test(raw) || raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) return null
  const value = raw.replace(/\/+$/, '')
  if (!value) return null
  const parts = value.split('/')
  if (parts.some((part) => !part || part === '.' || part === '..')) return null
  return parts.join('/')
}

export function folderBuilds(store: Store, deps: {
  dataDir: string
  filesDir: string
  zone: () => string
  host?: FolderDeps
  uploadsDir?: string
  observe?: (event: { kind: string; action: string; outcome: string; [key: string]: unknown }) => void
  voiceAllowed?: (type: string) => boolean
}) {
  const picked = new Map<string, PickedFolder>()
  const uploadsDir = deps.uploadsDir ?? join(deps.dataDir, 'imports')
  let running = false
  let building: { id: string; title: string } | null = null
  let cancelled = false

  const unavailable: ServerListing = {
    available: false,
    reason: 'Server folder browsing is not available on this host.',
    path: null,
    title: null,
    files: 0,
    dirs: [],
    parent: null,
  }

  return {
    running: () => running,

    status() {
      return { running, building }
    },

    stop(): boolean {
      if (!running || !deps.host) return false
      cancelled = true
      deps.host.stop()
      deps.observe?.({ kind: 'folder', action: 'cancel', outcome: 'ok' })
      return true
    },

    async pick(relativePath?: string): Promise<FolderSelection | null> {
      const server = Boolean(deps.host?.pickAt)
      let folder: string | null
      let prefix = ''
      if (server) {
        const rel = normalizeRelative(relativePath ?? '')
        if (rel === null) throw new Invalid({ path: ['That folder path is not valid.'] }, 'path_invalid')
        folder = await deps.host!.pickAt!(rel)
        prefix = rel
      } else {
        folder = (await deps.host?.pick()) ?? null
      }
      if (!folder) {
        deps.observe?.({ kind: 'folder', action: 'pick', outcome: 'blocked', reason: 'unavailable' })
        return null
      }
      const origin: FolderOrigin = server ? 'server' : 'desktop'
      const token = crypto.randomUUID()
      const title = basename(folder) || 'folder'
      const files = countReadable(folder)
      picked.set(token, { dir: folder, title, origin, prefix })
      deps.observe?.({ kind: 'folder', action: 'pick', outcome: 'ok', source: origin, files })
      return { id: `folder:${token}`, title, files, source: origin, ...(origin === 'server' ? { path: prefix } : {}) }
    },

    async browse(relativePath?: string): Promise<ServerListing> {
      if (!deps.host?.browse) return unavailable
      const rel = normalizeRelative(relativePath ?? '')
      if (rel === null) throw new Invalid({ path: ['That folder path is not valid.'] }, 'path_invalid')
      return deps.host.browse(rel)
    },

    async upload(file: File, title?: string): Promise<FolderSelection> {
      if (file.size > MAX_FOLDER_ZIP_BYTES) {
        deps.observe?.({ kind: 'folder', action: 'upload', outcome: 'blocked', code: 'too_large' })
        throw new Invalid({ file: ['That file is over the 50 MB limit.'] }, 'too_large')
      }
      const bytes = new Uint8Array(await file.arrayBuffer())
      mkdirSync(uploadsDir, { recursive: true, mode: 0o700 })
      pruneImports(uploadsDir, new Set([...picked.values()].map((entry) => entry.dir)))
      const token = crypto.randomUUID()
      const dir = join(uploadsDir, token)
      let extracted: ReturnType<typeof extractFolderZip>
      try {
        extracted = extractFolderZip(bytes, dir)
      } catch (error) {
        const failure = failureOf(error)
        deps.observe?.({ kind: 'folder', action: 'upload', outcome: 'blocked', code: failure.code, bytes: file.size })
        throw error
      }
      const display = cleanTitle(title) ?? cleanTitle(folderFileName(file.name)) ?? 'folder'
      picked.set(token, { dir, title: display, origin: 'upload', prefix: '' })
      deps.observe?.({ kind: 'folder', action: 'upload', outcome: 'ok', files: extracted.entries.length, ignored: extracted.ignored, bytes: file.size })
      return { id: `folder:${token}`, title: display, files: extracted.entries.length, ignored: extracted.ignored, bytes: file.size, source: 'upload' }
    },

    /** Runs to its end whether or not anyone is still watching: leaving the chat doesn't stop it, and its cap bounds it. */
    async build(id: string, message: string, config: EngineConfig, progress: (text: string) => void): Promise<{ text: string; actions: Raw[] }> {
      const entry = picked.get(id)
      const say = (text: string) => ({ text, actions: [] })
      if (!deps.host) return say("Building from a folder isn't available here.")
      if (!entry) return say('That folder needs picking again: I only remember one until the app closes.')
      if (running) return say("I'm already building a course from a folder. One at a time: the next can start when it's finished.")
      if (!countReadable(entry.dir)) return say(`I couldn't find anything to read in ${entry.title}. PDFs, slides, documents and text files all work.`)
      if (entry.origin === 'server' && symlinkIn(entry.dir)) return say("I couldn't start building that course. The folder contains a symbolic link, which is not allowed.")
      running = true
      building = { id: `folder:${id}`, title: entry.title }
      cancelled = false
      const started = Date.now()
      const startedIn = store.epoch()
      const job = newJob('folder.build', 'building', { detail: { title: entry.title, origin: entry.origin } })
      saveJob(store.db, job)
      progress(`Reading ${entry.title}. This takes several minutes, and it keeps going if you leave this chat.`)
      try {
        const out = await deps.host.build({
          src: entry.dir,
          sentence: message.trim() || `Build a course from what's in ${entry.title}.`,
          outRoot: join(deps.dataDir, 'built'),
          config,
          progress,
        })
        // The data was wiped or restored while the worker ran: the build belongs to a world that is gone.
        if (store.epoch() !== startedIn) throw new BilimindError('The data was cleared or restored while the build was running.')
        const built = JSON.parse(readFileSync(join(out.course, 'course.json'), 'utf8')) as Raw
        let sourceMap = out.sources
        if (!sourceMap && (entry.origin === 'upload' || entry.origin === 'server')) {
          try { sourceMap = sourceMapFor(entry.dir, entry.origin, entry.prefix) } catch { sourceMap = undefined }
        }
        const { subject, report, course } = store.tx(() => importBuilt(store, built, out.course, deps.zone(), deps.filesDir, sourceMap, deps.voiceAllowed))
        job.state = 'done'
        job.phase = 'done'
        job.finished_at = new Date().toISOString()
        job.result = { course_id: course.id, subject_id: subject.id }
        updateJob(store.db, job)
        const r = built.receipts ?? {}
        deps.observe?.({ kind: 'folder', action: 'build', outcome: 'ok', course_id: course.id, source: entry.origin, lessons: Number(r.lessons ?? built.lessons?.length ?? 0), cost_usd: Number(r.cost_usd) || 0, duration_ms: Date.now() - started })
        const lines = [
          `**${built.title}** is ready: ${count(r.lessons ?? built.lessons?.length ?? 0, 'lesson')} from ${count(r.files ?? 0, 'file')}.`,
          r.quiz_items ? `I checked ${r.quiz_checked ?? 0} of its ${r.quiz_items} auto-marked answers against your files${r.rejected ? `, threw out ${r.rejected} they contradicted` : ''}${r.rewritten ? ` and rewrote ${r.rewritten}` : ''}.` : null,
          typeof r.cost_usd === 'number' ? `It cost $${r.cost_usd.toFixed(2)} on your key.` : null,
        ]
        return {
          text: lines.filter(Boolean).join(' '),
          actions: [
            { type: 'open', to: `/app/courses/${subject.id}`, label: 'Open the course' },
            ...(report ? [{ type: 'open', to: `/app/notes/${report.id}`, label: 'See what was checked' }] : []),
          ],
        }
      } catch (error) {
        deps.observe?.({ kind: 'folder', action: 'build', outcome: 'error', source: entry.origin, duration_ms: Date.now() - started })
        const reason = (error instanceof Error && error.message ? error.message : 'The build stopped before it finished.').slice(0, 500)
        if (store.epoch() === startedIn) {
          job.state = 'failed'
          job.finished_at = new Date().toISOString()
          job.error = cancelled
            ? { code: 'cancelled', message: 'The build was cancelled.', retryable: true }
            : { code: 'build_failed', message: reason, retryable: true }
          updateJob(store.db, job)
        }
        if (error instanceof BilimindError && error.message) return say(`I couldn't finish building that course. ${error.message}`)
        console.error('folder build', error)
        return say("I couldn't finish building that course. Whatever it spent is in Settings, under Spending.")
      } finally {
        running = false
        building = null
        cancelled = false
      }
    },
  }
}
