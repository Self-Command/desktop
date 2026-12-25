// Reading images with the active vision-capable provider: timetable photos and photo materials for a course draft.
// The description is cached per item version so one picture is read once; a text-only service is refused with a
// structured reason (and a switch target) before any call is made. Chat attachments keep their own path in
// asker/media.ts, where the model's refusal is mapped to unsupported_capability.
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { BilimindError } from '@bilimind/engine/contracts'
import { decodeJsonObject, streamChat, validateSchema, type JsonSchema } from '@bilimind/engine/llm'
import type { KeyState } from './ask/asker.ts'
import type { Capabilities } from './capabilities.ts'
import { HttpFailure } from './respond.ts'
import type { Row, Store } from './store.ts'
import { failureFromEngine } from './upstream.ts'

/** Same ceiling as a chat image part; a photo over this is refused before the provider is called. */
export const MAX_VISION_BYTES = 8 * 1024 * 1024

const PHOTO_DESCRIBE_SYSTEM = `You read one image for a student's study app and return its text content in plain words.
Transcribe every readable word, number, formula and label exactly (slides, a whiteboard, handwritten notes, a timetable, a screenshot).
For a diagram, chart or photograph, describe what it shows and the relationships between its parts.
Keep the original language. Return plain text only: no preamble, no markdown fences, no invented details; say "No readable text." if there is none.`

export const PHOTO_UNAVAILABLE_PHOTO_TEXT = "Reading a photo needs a vision-capable model, and your active AI service is treated as text-only. Switch to a vision model in Settings → AI key (or enable Reading images for a service that supports it), or upload a PDF of the timetable instead."

export interface VisionDeps {
  capabilities: Capabilities
  key: () => KeyState
  store: Store
  filesDir: string
  fallbackFetch?: typeof fetch
  note?: (event: { kind: string; action: string; outcome: string; [key: string]: unknown }) => void
}

export function dataUrl(bytes: Uint8Array, mime: string): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`
}

export function createVision(deps: VisionDeps) {
  function resolved() {
    const outcome = deps.capabilities.resolve('vision')
    if (!outcome.ok) throw outcome.error
    return outcome.value
  }

  const ready = (): boolean => deps.capabilities.ready('vision')

  /** The structured reason a photo read is refused, shaped for the ingest route's 422 body. */
  function unavailable() {
    const st = deps.capabilities.status().capabilities.vision
    return {
      code: 'capability_not_configured',
      capability: 'vision',
      reason: 'photo_reading_off',
      cause: st.reason ?? 'disabled',
      message: st.status === 'not_configured' && st.reason !== 'no_provider' ? PHOTO_UNAVAILABLE_PHOTO_TEXT : (st.message ?? PHOTO_UNAVAILABLE_PHOTO_TEXT),
      ...(st.switch ? { switch: st.switch } : {}),
      retryable: false,
    }
  }

  async function askImage(input: { system: string; user: string; image: string; stage: string; model?: string; maxTokens?: number; signal?: AbortSignal }): Promise<string> {
    const { config, model } = resolved()
    try {
      const out = await streamChat(config, {
        stage: input.stage,
        messages: [
          { role: 'system', content: input.system },
          { role: 'user', content: [{ type: 'text', text: input.user }, { type: 'image_url', image_url: { url: input.image } }] },
        ],
        model: input.model ?? model,
        temperature: 0.2,
        maxTokens: input.maxTokens ?? 2048,
        fast: true,
        ...(input.signal ? { signal: input.signal } : {}),
        ...(deps.fallbackFetch ? { fallbackFetch: deps.fallbackFetch } : {}),
        onDelta: () => undefined,
      })
      return out.text
    } catch (error) {
      if (error instanceof HttpFailure) throw error
      if (error instanceof BilimindError) throw failureFromEngine('vision', error, 'image reading')
      throw error
    }
  }

  async function askJson<T>(input: { system: string; user: string; image: string; stage: string; schema: JsonSchema; model?: string; maxTokens?: number }): Promise<T> {
    const text = await askImage({ ...input, maxTokens: input.maxTokens ?? 4096 })
    const decoded = decodeJsonObject(text)
    const problems = decoded === null ? ['not a JSON object'] : validateSchema(decoded, input.schema)
    if (decoded === null || problems.length) {
      throw new HttpFailure(502, {
        code: 'upstream_error', message: 'The model did not answer with the structure image reading needs. Try again, or switch to a model that supports images.', capability: 'vision', category: 'invalid_response', retryable: true,
        switch: { route: '/app/settings?section=keys', label: 'AI service settings' },
      })
    }
    return decoded as T
  }

  /** A plain-text reading of one stored image item, cached per file version. Null when unreadable or vision is off. */
  async function describeItem(item: Row): Promise<string | null> {
    if (!ready()) return null
    const stored = item.meta?.path
    const mime = String(item.meta?.mime ?? '').toLowerCase()
    if (typeof stored !== 'string' || !stored || !mime.startsWith('image/')) return null
    const key = `vision:${item.id}:${item.meta?.size ?? ''}`
    const cached = deps.store.getMeta<string>(key)
    if (typeof cached === 'string' && cached.trim()) return cached
    let bytes: Buffer
    try {
      bytes = readFileSync(join(deps.filesDir, basename(stored)))
    } catch { return null }
    if (!bytes.length || bytes.length > MAX_VISION_BYTES) return null
    try {
      const text = (await askImage({
        system: PHOTO_DESCRIBE_SYSTEM,
        user: 'Describe this image and transcribe its readable text.',
        image: dataUrl(bytes, mime),
        stage: 'vision_describe',
        maxTokens: 2048,
      })).trim()
      if (!text) return null
      const clipped = text.slice(0, 8000)
      deps.store.setMeta(key, clipped)
      deps.note?.({ kind: 'ai', action: 'vision_describe', outcome: 'ok', item_id: item.id, chars: clipped.length })
      return clipped
    } catch (error) {
      deps.note?.({ kind: 'ai', action: 'vision_describe', outcome: 'error', item_id: item.id, message: error instanceof Error ? error.message.slice(0, 200) : String(error) })
      return null
    }
  }

  return { ready, unavailable, askImage, askJson, describeItem }
}

export type Vision = ReturnType<typeof createVision>
