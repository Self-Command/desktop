// Lesson illustrations, drawn on demand by the active OpenAI-compatible image service. Every picture costs real
// money, so this module is built around not spending it twice: one generation per block at a time, a subject hash so
// an edited prompt redraws and an unchanged one never does, the file + metadata kept under files/illustrations, the
// cost written to the shared ledger and the day's cap checked before a call. Unconfigured means "disabled" with a
// reason — the block still teaches with its alt_text.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { EngineConfig } from '@bilimind/engine/contracts'
import { readLedger, recordSpend, spentToday } from '@bilimind/engine/ledger'
import type { KeyState } from './ask/asker.ts'
import { IMAGE_PRICE_USD, type Capabilities } from './capabilities.ts'
import { HttpFailure, json, message } from './respond.ts'
import type { Rec, Store } from './store.ts'
import { writeFileAtomic } from './storage.ts'
import { authHeaders, fetchWithRetry, transportFailure, upstreamFailure, upstreamDetail } from './upstream.ts'

const MAX_IMAGE_BYTES = 15 * 1024 * 1024
const EXT_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }
const RETRY_AFTER_S = 3
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6
const usd = (n: number): string => `$${Math.round(n * 10_000) / 10_000}`
const sha = (text: string): string => createHash('sha256').update(text).digest('hex')

interface IllustrationMeta {
  version: 1
  block_id: number
  node_id: number | null
  course_id: number | null
  subject_hash: string
  file: string
  mime: string
  width: number | null
  height: number | null
  model: string
  cost_usd: number
  created_at: string
}

const INTENT_TEXT: Record<string, string> = {
  depiction: 'show what this looks like',
  contrast: 'put the right case beside the mistaken one',
  scene: 'show the whole arrangement, wide',
  metaphor: 'draw the everyday object the idea is compared to, never the idea itself',
}

/** The house prompt: the model writes what to draw, never words inside the picture (labels are real DOM text). */
export function illustrationPrompt(payload: Record<string, unknown>): string {
  const subject = String(payload.subject ?? '').trim()
  const intent = INTENT_TEXT[String(payload.intent ?? 'depiction')] ?? INTENT_TEXT.depiction
  const alt = typeof payload.alt_text === 'string' ? payload.alt_text.trim() : ''
  return [
    'Draw one clean educational illustration for a lesson. Flat, clear, well-composed, square.',
    'Rules: draw NO text, NO letters, NO numbers, NO labels and NO watermark anywhere in the picture — any words are overlaid by the app as real text.',
    'No photorealism. No real named people, no logos, no trademarks.',
    `Purpose: ${intent}.`,
    `Subject: ${subject}`,
    ...(alt ? [`It must help teach: ${alt}`] : []),
  ].join('\n')
}

export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) {
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue }
      const marker = b[i + 1]!
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue }
      if (marker === 0xd9 || marker === 0xda) break
      const len = b.readUInt16BE(i + 2)
      if (len < 2) break
      const sof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
      if (sof) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) }
      i += 2 + len
    }
    return null
  }
  if (b.length >= 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = b.toString('ascii', 12, 16)
    if (chunk === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) }
    if (chunk === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff }
    if (chunk === 'VP8L' && b.length >= 25) {
      const bits = b.readUInt32LE(21)
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
    }
  }
  return null
}

function imageKind(bytes: Uint8Array, mime: string): { ext: string; mime: string } | null {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return { ext: 'png', mime: 'image/png' }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' }
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' }
  const lower = mime.toLowerCase()
  if (lower === 'image/png') return { ext: 'png', mime: 'image/png' }
  if (lower === 'image/jpeg' || lower === 'image/jpg') return { ext: 'jpg', mime: 'image/jpeg' }
  if (lower === 'image/webp') return { ext: 'webp', mime: 'image/webp' }
  return null
}

const normCourse = (p: string): string => {
  const r = resolve(p).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? r.toLowerCase() : r
}

export interface IllustrationDeps {
  capabilities: Capabilities
  key: () => KeyState
  store: Store
  filesDir: string
  dataDir: string
  configDir: string
  note?: (event: { kind: string; action: string; outcome: string; [key: string]: unknown }) => void
  now?: () => number
}

export function createIllustration(deps: IllustrationDeps) {
  const dir = join(deps.filesDir, 'illustrations')
  const note = deps.note ?? (() => undefined)
  const now = deps.now ?? (() => Date.now())
  const inFlight = new Map<number, true>()
  const failures = new Map<number, { at: number; message: string; reason: string; served: boolean }>()

  const ensureDir = () => mkdirSync(dir, { recursive: true, mode: 0o700 })
  const metaPath = (id: number) => join(dir, `${id}.json`)

  function readMeta(id: number): IllustrationMeta | null {
    try {
      const meta = JSON.parse(readFileSync(metaPath(id), 'utf8')) as IllustrationMeta
      if (!meta || typeof meta.file !== 'string' || !existsSync(join(dir, meta.file))) return null
      return meta
    } catch { return null }
  }

  const ledgerConfig = (): EngineConfig => {
    const key = deps.key()
    if (key.state === 'ok') return key.config
    // An allowance read without a key still reads the ledger the CLI shares.
    return { ledgerPath: join(deps.configDir, 'ledger.jsonl'), caps: { runUsd: 1, dayUsd: 2 } } as unknown as EngineConfig
  }

  function allowanceOf(courseId: number | null) {
    const cfg = ledgerConfig()
    const entries = readLedger(cfg)
    const at = now()
    const month = new Date(at).toISOString().slice(0, 7)
    const weekAgo = at - 7 * 86_400_000
    const courseFolder = courseId !== null ? normCourse(join(deps.dataDir, 'courses', String(courseId))) : null
    const drawn = entries.filter((e) => e.cmd === 'illustration' && !e.cached)
    return {
      course_used: courseFolder ? drawn.filter((e) => e.course && normCourse(e.course) === courseFolder).length : 0,
      course_limit: null as number | null,
      month_used: drawn.filter((e) => typeof e.ts === 'string' && e.ts.slice(0, 7) === month).length,
      month_limit: null as number | null,
      week_spend_usd: round6(drawn.filter((e) => typeof e.ts === 'string' && Date.parse(e.ts) >= weekAgo).reduce((n, e) => n + (Number(e.cost_usd) || 0), 0)),
      week_budget_usd: null as number | null,
      using_own_key: true,
    }
  }

  const fileUrl = (id: number, meta: IllustrationMeta) => `/api/illustration-files/${id}.${meta.file.split('.').pop()}`

  /** What the block wire merges into `payload.image` at read time; null when no picture exists. */
  function imageOf(blockId: number) {
    const meta = readMeta(blockId)
    return meta ? { state: 'ready' as const, url: fileUrl(blockId, meta), width: meta.width, height: meta.height } : null
  }

  async function generate(blockId: number, node: Rec | null, course: Rec | null, meta: { hash: string; prompt: string; model: string; priceUsd: number; size: string; config: EngineConfig }) {
    const started = Date.now()
    const fail = (reason: string, text: string) => {
      failures.set(blockId, { at: now(), reason, message: text, served: false })
      note({ kind: 'ai', action: 'illustration', outcome: 'error', block_id: blockId, reason, message: text.slice(0, 200), duration_ms: Date.now() - started })
    }
    try {
      const url = `${meta.config.baseUrl}/images/generations`
      const send = (withFormat: boolean) => fetchWithRetry(url, {
        method: 'POST',
        headers: authHeaders(meta.config),
        body: JSON.stringify({ model: meta.model, prompt: meta.prompt, n: 1, size: meta.size, ...(withFormat ? { response_format: 'b64_json' } : {}) }),
      }, { timeoutMs: 180_000, attempts: 2 })
      let { response, error } = await send(true)
      if (response && response.status === 400) {
        const detail = await response.text().catch(() => '')
        if (/response[_ ]?format|b64_json/i.test(detail)) ({ response, error } = await send(false))
        else { fail('generation_failed', `Your AI service refused the image request: ${upstreamDetail(detail) || 'HTTP 400'}`); return }
      }
      if (!response) {
        const transport = transportFailure('image_generation', error, 'image generation')
        fail('generation_failed', String(transport.body.message))
        return
      }
      if (!response.ok) {
        const detail = await response.text().catch(() => '')
        const failure = upstreamFailure('image_generation', response.status, detail, 'image generation')
        fail(response.status === 429 || response.status >= 500 ? 'generation_failed' : 'provider_halted', String(failure.body.message))
        return
      }
      let body: { data?: { b64_json?: unknown; url?: unknown }[]; usage?: { cost?: unknown } }
      try { body = await response.json() as typeof body } catch {
        fail('generation_failed', 'Your AI service answered the image request but not with JSON.')
        return
      }
      const first = Array.isArray(body.data) ? body.data[0] : undefined
      let bytes: Buffer | null = null
      let mime = ''
      if (first && typeof first.b64_json === 'string' && first.b64_json.trim()) {
        bytes = Buffer.from(first.b64_json.trim(), 'base64')
      } else if (first && typeof first.url === 'string' && /^https?:\/\//i.test(first.url)) {
        try {
          const fetched = await fetch(first.url, { signal: AbortSignal.timeout(30_000) })
          if (fetched.ok) {
            mime = (fetched.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
            const buf = Buffer.from(await fetched.arrayBuffer())
            if (buf.length <= MAX_IMAGE_BYTES) bytes = buf
          }
        } catch { bytes = null }
      }
      if (!bytes || !bytes.length) { fail('generation_failed', 'Your AI service returned no picture for this illustration. Try again.'); return }
      if (bytes.length > MAX_IMAGE_BYTES) { fail('generation_failed', 'The picture came back larger than 15 MB and was not saved.'); return }
      const kind = imageKind(bytes, mime)
      if (!kind) { fail('generation_failed', 'Your AI service answered the image request, but not with a PNG, JPEG or WebP picture.'); return }
      const size = imageSize(bytes)
      ensureDir()
      const filename = `${blockId}.${kind.ext}`
      const target = join(dir, filename)
      writeFileAtomic(target, bytes, { mode: 0o600 })
      for (const other of Object.keys(EXT_MIME)) {
        if (other !== kind.ext) { try { rmSync(join(dir, `${blockId}.${other}`), { force: true }) } catch { /* best effort */ } }
      }
      const reported = typeof body.usage?.cost === 'number' && Number.isFinite(body.usage.cost) && body.usage.cost >= 0 ? body.usage.cost : null
      const cost = round6(reported ?? meta.priceUsd)
      const record: IllustrationMeta = {
        version: 1, block_id: blockId, node_id: node?.id ?? null, course_id: course?.id ?? null, subject_hash: meta.hash,
        file: filename, mime: kind.mime, width: size?.width ?? null, height: size?.height ?? null, model: meta.model,
        cost_usd: cost, created_at: new Date(now()).toISOString(),
      }
      writeFileAtomic(metaPath(blockId), `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 })
      try {
        recordSpend(ledgerConfig(), {
          ts: new Date(now()).toISOString(),
          course: course ? join(deps.dataDir, 'courses', String(course.id)) : '',
          cmd: 'illustration', provider: meta.config.provider, model: meta.model,
          prompt_tokens: 0, completion_tokens: 0, cost_usd: cost, cached: false,
        })
      } catch (error) {
        note({ kind: 'ai', action: 'illustration', outcome: 'error', block_id: blockId, reason: 'ledger_write', message: error instanceof Error ? error.message.slice(0, 160) : String(error) })
      }
      failures.delete(blockId)
      note({ kind: 'ai', action: 'illustration', outcome: 'ok', block_id: blockId, provider: meta.config.provider, model: meta.model, cost_usd: cost, duration_ms: Date.now() - started })
    } catch (error) {
      const failure = error instanceof HttpFailure ? String(error.body.message) : `Drawing the illustration failed: ${error instanceof Error ? error.message.slice(0, 200) : String(error)}. Try again.`
      fail('generation_failed', failure)
    }
  }

  async function trigger(blockId: number): Promise<Response> {
    const block = deps.store.rec('block', blockId)
    if (!block || block.type !== 'illustration') return message('Not found.', 404)
    const node = deps.store.rec('node', block.node_id)
    const course = node ? deps.store.rec('course', node.course_id) : null
    const courseId = course?.id ?? null
    const allowance = allowanceOf(courseId)
    const payload = (block.payload ?? {}) as Record<string, unknown>
    const subject = typeof payload.subject === 'string' ? payload.subject.trim() : ''
    if (!subject) {
      return json({ state: 'unavailable', reason: 'no_subject', message: 'This illustration has no subject to draw. Regenerate the lesson to rebuild it.', allowance })
    }
    const hash = sha(`${subject}|${String(payload.intent ?? 'depiction')}|${String(payload.alt_text ?? '')}`)
    const existing = readMeta(blockId)
    if (existing && existing.subject_hash === hash) {
      return json({ state: 'ready', url: fileUrl(blockId, existing), width: existing.width, height: existing.height, allowance })
    }
    const outcome = deps.capabilities.resolve('image_generation')
    if (!outcome.ok) {
      return json({ state: 'unavailable', reason: 'disabled', message: `${String(outcome.error.body.message)} The lesson shows the written description instead.`, allowance })
    }
    if (inFlight.has(blockId)) return json({ state: 'generating', retry_after: RETRY_AFTER_S, allowance })
    // A recorded failure is answered once (that is the poll that ends the spinner). The next POST is the owner's
    // "Try again" — or a reopened lesson — and starts one fresh attempt.
    const failed = failures.get(blockId)
    if (failed && !failed.served) {
      failed.served = true
      return json({ state: 'unavailable', reason: failed.reason, message: failed.message, allowance })
    }
    failures.delete(blockId)

    const { config, model } = outcome.value
    const priceUsd = deps.capabilities.config().image_generation.price_usd ?? IMAGE_PRICE_USD
    const caps = config.caps
    const today = spentToday(config, new Date(now()))
    if (today + priceUsd > caps.dayUsd) {
      return json({
        state: 'unavailable', reason: 'plan_cap',
        message: `Drawing this picture would cross today's spending limit: ${usd(today)} is already spent today, the limit is ${usd(caps.dayUsd)}, and this picture costs ${usd(priceUsd)}. Raise the daily limit in Settings → Spending, or wait until it resets at midnight UTC.`,
        allowance,
      })
    }
    inFlight.set(blockId, true)
    const size = deps.capabilities.config().image_generation.size || deps.capabilities.defaults().imageSize
    void generate(blockId, node, course, { hash, prompt: illustrationPrompt(payload), model, priceUsd, size, config })
      .finally(() => { inFlight.delete(blockId) })
    return json({ state: 'generating', retry_after: RETRY_AFTER_S, allowance })
  }

  function serveFile(name: string): Response {
    const match = name.match(/^(\d+)\.(png|jpg|jpeg|webp)$/)
    if (!match) return message('Not found.', 404)
    const ext = match[2] === 'jpeg' ? 'jpg' : match[2]!
    const meta = readMeta(Number(match[1]))
    if (!meta || meta.file !== `${match[1]}.${ext}`) return message('Not found.', 404)
    let bytes: Buffer
    try { bytes = readFileSync(join(dir, meta.file)) } catch { return message('Not found.', 404) }
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'content-type': EXT_MIME[ext] ?? meta.mime,
        'content-length': String(bytes.length),
        'cache-control': 'private, max-age=86400',
        'x-content-type-options': 'nosniff',
      },
    })
  }

  async function early(_req: Request, method: string, path: string): Promise<Response | null> {
    const triggerMatch = path.match(/^\/blocks\/(\d+)\/illustration$/)
    if (triggerMatch && method === 'POST') return trigger(Number(triggerMatch[1]))
    const fileMatch = path.match(/^\/illustration-files\/([^/]+)$/)
    if (fileMatch && (method === 'GET' || method === 'HEAD')) {
      const response = serveFile(fileMatch[1]!)
      return method === 'HEAD' ? new Response(null, { status: response.status, headers: response.headers }) : response
    }
    return null
  }

  return { early, imageOf, readMeta, inFlight: (id: number) => inFlight.has(id) }
}

export type Illustration = ReturnType<typeof createIllustration>
