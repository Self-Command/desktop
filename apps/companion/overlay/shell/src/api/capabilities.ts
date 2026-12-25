// Capability switches for the voice, image and vision services. Every one is off or unconfigured by default, reuses
// the active provider's OpenAI-compatible endpoint (no second credential to store or rotate), and answers an
// unavailable capability with one structured failure instead of pretending to work. Vision's `enabled: null` is
// "auto": on for the Operator's own custom service, off for the text-only presets until switched on.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { providerLabel } from '@bilimind/engine/config'
import type { EngineConfig } from '@bilimind/engine/contracts'
import type { KeyState } from './ask/asker.ts'
import { HttpFailure } from './respond.ts'
import { Invalid } from './rules.ts'
import { writeFileAtomic } from './storage.ts'

export type CapabilityId = 'vision' | 'tts' | 'stt' | 'image_generation'
export type CapabilityStatusValue = 'ready' | 'disabled' | 'not_configured' | 'unavailable'

export interface VoiceOption { value: string; label: string; language?: string }

interface StoredConfig {
  vision: { enabled: boolean | null; model: string }
  tts: { enabled: boolean; model: string; voice: string; voices: VoiceOption[] }
  stt: { enabled: boolean; model: string; language: string }
  image_generation: { enabled: boolean; model: string; size: string; price_usd: number | null }
}

const LABEL: Record<CapabilityId, string> = {
  vision: 'Reading images',
  tts: 'Speech synthesis (TTS)',
  stt: 'Speech transcription (STT)',
  image_generation: 'Image generation',
}
export const IMAGE_PRICE_USD = 0.0387
export const DEFAULT_VOICES: VoiceOption[] = [
  { value: 'alloy', label: 'Alloy', language: 'en' },
  { value: 'echo', label: 'Echo', language: 'en' },
  { value: 'fable', label: 'Fable', language: 'en' },
  { value: 'onyx', label: 'Onyx', language: 'en' },
  { value: 'nova', label: 'Nova', language: 'en' },
  { value: 'shimmer', label: 'Shimmer', language: 'en' },
]
const TTS_MODEL = 'tts-1'
const STT_MODEL = 'whisper-1'
const IMAGE_MODEL = 'gpt-image-1'
const IMAGE_SIZE = '1024x1024'
const NEEDS_ENDPOINT: Record<Exclude<CapabilityId, 'vision'>, string> = {
  tts: 'speech synthesis (/audio/speech)',
  stt: 'speech transcription (/audio/transcriptions)',
  image_generation: 'image generation (/images/generations)',
}
const SETTINGS_SWITCH = { route: '/app/settings?section=keys', label: 'AI service settings' }
const SPENDING_SWITCH = { route: '/app/settings?section=spending', label: 'Spending settings' }

const MODEL_ID = /^[^\s\u0000-\u001f\u007f]{1,200}$/
const SHORT = /^[^\s\u0000-\u001f\u007f]{1,64}$/

const isPlain = (value: unknown): value is Record<string, any> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

function defaults(): StoredConfig {
  return {
    vision: { enabled: null, model: '' },
    tts: { enabled: false, model: '', voice: '', voices: [] },
    stt: { enabled: false, model: '', language: '' },
    image_generation: { enabled: false, model: '', size: '', price_usd: null },
  }
}

function pick(existing: unknown): StoredConfig {
  const base = defaults()
  if (!isPlain(existing)) return base
  const v = isPlain(existing.vision) ? existing.vision : {}
  base.vision = { enabled: typeof v.enabled === 'boolean' ? v.enabled : null, model: typeof v.model === 'string' ? v.model : '' }
  const t = isPlain(existing.tts) ? existing.tts : {}
  base.tts = {
    enabled: t.enabled === true,
    model: typeof t.model === 'string' ? t.model : '',
    voice: typeof t.voice === 'string' ? t.voice : '',
    voices: Array.isArray(t.voices) ? t.voices.filter((r): r is VoiceOption => isPlain(r) && typeof r.value === 'string' && typeof r.label === 'string').map((r) => ({ value: r.value, label: r.label, ...(typeof r.language === 'string' && r.language ? { language: r.language } : {}) })) : [],
  }
  const s = isPlain(existing.stt) ? existing.stt : {}
  base.stt = { enabled: s.enabled === true, model: typeof s.model === 'string' ? s.model : '', language: typeof s.language === 'string' ? s.language : '' }
  const i = isPlain(existing.image_generation) ? existing.image_generation : {}
  base.image_generation = {
    enabled: i.enabled === true,
    model: typeof i.model === 'string' ? i.model : '',
    size: typeof i.size === 'string' ? i.size : '',
    price_usd: typeof i.price_usd === 'number' && Number.isFinite(i.price_usd) && i.price_usd >= 0 ? i.price_usd : null,
  }
  return base
}

export interface ResolvedCapability {
  id: CapabilityId
  config: EngineConfig
  model: string
}

export interface CapabilityDeps {
  configDir: string
  key: () => KeyState
  note?: (event: { kind: string; action: string; outcome: string; [key: string]: unknown }) => void
}

export function createCapabilities(deps: CapabilityDeps) {
  const file = join(deps.configDir, 'capabilities.json')

  function read(): StoredConfig {
    if (!existsSync(file)) return defaults()
    try { return pick(JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))) } catch { return defaults() }
  }

  function write(data: StoredConfig): void {
    writeFileAtomic(file, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 })
  }

  /** Whether the switch is on (vision's `null` means auto: on for a custom service). */
  const storedEnabled = (id: CapabilityId, cfg: StoredConfig, key: KeyState): boolean => {
    if (key.state !== 'ok') return false
    if (id === 'vision') return cfg.vision.enabled === null ? key.config.provider === 'custom' : cfg.vision.enabled
    return cfg[id].enabled
  }
  /** The capability the host will actually use: a text-only preset never counts as enabling TTS/STT/image generation. */
  const effectiveEnabled = (id: CapabilityId, cfg: StoredConfig, key: KeyState): boolean =>
    storedEnabled(id, cfg, key) && (id === 'vision' || (key.state === 'ok' && key.config.provider === 'custom'))

  const modelFor = (id: CapabilityId, cfg: StoredConfig, key: KeyState): string | null => {
    if (key.state !== 'ok') return null
    if (id === 'vision') return cfg.vision.model || key.config.models.fast
    if (id === 'tts') return cfg.tts.model || TTS_MODEL
    if (id === 'stt') return cfg.stt.model || STT_MODEL
    return cfg.image_generation.model || IMAGE_MODEL
  }

  const failure = (id: CapabilityId, reason: string, message: string, opts: { hint?: string; status?: number; retryable?: boolean; switch?: { route: string; label: string } | null } = {}): HttpFailure =>
    new HttpFailure(opts.status ?? 503, {
      code: reason === 'budget' ? 'capability_budget' : 'capability_not_configured',
      message,
      capability: id,
      reason,
      ...(opts.hint ? { hint: opts.hint } : {}),
      retryable: opts.retryable ?? false,
      ...(opts.switch === null ? {} : { switch: opts.switch ?? SETTINGS_SWITCH }),
    })

  function statusOf(id: CapabilityId, cfg: StoredConfig, key: KeyState) {
    const label = LABEL[id]
    const configured = key.state === 'ok'
    const stored = storedEnabled(id, cfg, key)
    const enabled = effectiveEnabled(id, cfg, key)
    const provider = key.state === 'ok' ? providerLabel(key.config.provider) : null
    let status: CapabilityStatusValue = 'ready'
    let reason: string | null = null
    let message: string | null = null
    let hint: string | null = null
    let sw: { route: string; label: string } | null = null
    if (!configured) {
      status = 'not_configured'
      reason = 'no_provider'
      message = `No AI service is configured yet, so ${label.toLowerCase()} cannot run. Add an OpenAI-compatible service in Settings first.`
      hint = 'Settings → AI key: add a DeepSeek, OpenRouter or custom key.'
      sw = SETTINGS_SWITCH
    } else if (id === 'vision' && cfg.vision.enabled === null && key.state === 'ok' && key.config.provider !== 'custom') {
      // Auto on a preset: the model may be text-only. The model's own refusal is mapped to unsupported_capability.
      status = 'not_configured'
      reason = 'text_only_provider'
      message = `Your active AI service (${provider}) is treated as text-only by default. Enable image reading in Settings once you have picked a vision-capable model, or switch to a custom service that supports images.`
      hint = 'Settings → AI key: choose a model or service that reads images, then turn on Reading images.'
      sw = SETTINGS_SWITCH
    } else if (!stored) {
      status = 'disabled'
      reason = 'disabled'
      message = `${label} is turned off here. Turn it on in Settings to use it.`
      sw = SETTINGS_SWITCH
    } else if (id !== 'vision' && key.state === 'ok' && key.config.provider !== 'custom') {
      // The presets are text-only providers: TTS, STT and image generation never report ready for them, even
      // when their switch was set — the endpoint would 404 and the writer would emit dead voice blocks.
      status = 'not_configured'
      reason = 'text_only_provider'
      message = `${label} needs a service that offers ${NEEDS_ENDPOINT[id]}; your active AI service (${provider}) is treated as text-only. Switch to a custom service that supports it, then enable ${label} in Settings.`
      hint = 'Settings → AI key: add a custom OpenAI-compatible service that offers this capability.'
      sw = SETTINGS_SWITCH
    }
    return {
      id,
      label,
      enabled,
      configured,
      status,
      reason,
      message,
      hint,
      model: status === 'ready' ? modelFor(id, cfg, key) : null,
      editable: true,
      switch: sw,
      ...(id === 'tts' ? { config: { model: cfg.tts.model || TTS_MODEL, voice: cfg.tts.voice || DEFAULT_VOICES[0]!.value, voices: cfg.tts.voices.length ? cfg.tts.voices : DEFAULT_VOICES } } : {}),
      ...(id === 'stt' ? { config: { model: cfg.stt.model || STT_MODEL, language: cfg.stt.language || '' } } : {}),
      ...(id === 'image_generation' ? { config: { model: cfg.image_generation.model || IMAGE_MODEL, size: cfg.image_generation.size || IMAGE_SIZE, price_usd: cfg.image_generation.price_usd ?? IMAGE_PRICE_USD } } : {}),
      ...(id === 'vision' ? { config: { model: cfg.vision.model || '', auto: cfg.vision.enabled === null } } : {}),
    }
  }

  function status() {
    const cfg = read()
    const key = deps.key()
    return {
      provider: {
        active: key.state === 'ok' ? key.config.provider : null,
        label: key.state === 'ok' ? providerLabel(key.config.provider) : null,
        configured: key.state === 'ok',
      },
      capabilities: {
        vision: statusOf('vision', cfg, key),
        tts: statusOf('tts', cfg, key),
        stt: statusOf('stt', cfg, key),
        image_generation: statusOf('image_generation', cfg, key),
        research: {
          id: 'research',
          label: 'External research (web, video, image sources)',
          enabled: false,
          configured: false,
          status: 'unavailable',
          reason: 'not_supported',
          message: 'This self-hosted build runs no external research stage, so annotated image, video and resource blocks are not generated.',
          hint: null,
          model: null,
          editable: false,
          switch: null,
        },
      },
    }
  }

  function update(input: Record<string, unknown>) {
    const errors: Record<string, string[]> = {}
    const fail = (field: string, why: string) => { (errors[field] ??= []).push(why) }
    const data = read()
    if (!isPlain(input)) throw new Invalid({ body: ['Send the capabilities to change as a JSON object.'] })
    const changed: string[] = []

    if ('vision' in input) {
      if (!isPlain(input.vision)) fail('vision', 'Send an object with enabled and model.')
      else {
        const v = input.vision
        if ('enabled' in v) {
          if (v.enabled === null || typeof v.enabled === 'boolean') { data.vision.enabled = v.enabled; changed.push('vision.enabled') }
          else fail('vision.enabled', 'Send true, false, or null for automatic.')
        }
        if ('model' in v) {
          if (v.model === null || (typeof v.model === 'string' && (v.model.trim() === '' || MODEL_ID.test(v.model.trim())))) { data.vision.model = typeof v.model === 'string' ? v.model.trim() : ''; changed.push('vision.model') }
          else fail('vision.model', 'That vision model id is not valid.')
        }
      }
    }
    if ('tts' in input) {
      if (!isPlain(input.tts)) fail('tts', 'Send an object with the TTS fields.')
      else {
        const t = input.tts
        if ('enabled' in t) { if (typeof t.enabled === 'boolean') { data.tts.enabled = t.enabled; changed.push('tts.enabled') } else fail('tts.enabled', 'Send true or false.') }
        if ('model' in t) { if (typeof t.model === 'string' && (t.model.trim() === '' || MODEL_ID.test(t.model.trim()))) { data.tts.model = t.model.trim(); changed.push('tts.model') } else fail('tts.model', 'That TTS model id is not valid.') }
        if ('voice' in t) { if (typeof t.voice === 'string' && (t.voice.trim() === '' || SHORT.test(t.voice.trim()))) { data.tts.voice = t.voice.trim(); changed.push('tts.voice') } else fail('tts.voice', 'That voice id is not valid.') }
        if ('voices' in t) {
          if (!Array.isArray(t.voices) || t.voices.length > 50) fail('tts.voices', 'Send up to 50 voices as [{ value, label, language? }].')
          else {
            const voices: VoiceOption[] = []
            for (const [i, row] of t.voices.entries()) {
              if (!isPlain(row) || typeof row.value !== 'string' || !SHORT.test(row.value) || typeof row.label !== 'string' || !row.label.trim() || row.label.length > 80) { fail(`tts.voices.${i}`, 'Each voice needs value (1-64 chars) and label (1-80 chars).'); continue }
              const language = typeof row.language === 'string' && row.language.length <= 16 ? row.language : undefined
              voices.push({ value: row.value, label: row.label.trim(), ...(language ? { language } : {}) })
            }
            data.tts.voices = voices
            changed.push('tts.voices')
          }
        }
      }
    }
    if ('stt' in input) {
      if (!isPlain(input.stt)) fail('stt', 'Send an object with the STT fields.')
      else {
        const s = input.stt
        if ('enabled' in s) { if (typeof s.enabled === 'boolean') { data.stt.enabled = s.enabled; changed.push('stt.enabled') } else fail('stt.enabled', 'Send true or false.') }
        if ('model' in s) { if (typeof s.model === 'string' && (s.model.trim() === '' || MODEL_ID.test(s.model.trim()))) { data.stt.model = s.model.trim(); changed.push('stt.model') } else fail('stt.model', 'That STT model id is not valid.') }
        if ('language' in s) { if (s.language === null || (typeof s.language === 'string' && s.language.length <= 16)) { data.stt.language = typeof s.language === 'string' ? s.language.trim() : ''; changed.push('stt.language') } else fail('stt.language', 'That language tag is not valid.') }
      }
    }
    if ('image_generation' in input) {
      if (!isPlain(input.image_generation)) fail('image_generation', 'Send an object with the image generation fields.')
      else {
        const g = input.image_generation
        if ('enabled' in g) { if (typeof g.enabled === 'boolean') { data.image_generation.enabled = g.enabled; changed.push('image_generation.enabled') } else fail('image_generation.enabled', 'Send true or false.') }
        if ('model' in g) { if (typeof g.model === 'string' && (g.model.trim() === '' || MODEL_ID.test(g.model.trim()))) { data.image_generation.model = g.model.trim(); changed.push('image_generation.model') } else fail('image_generation.model', 'That image model id is not valid.') }
        if ('size' in g) { if (typeof g.size === 'string' && (g.size.trim() === '' || /^\d{2,4}x\d{2,4}$/.test(g.size.trim()))) { data.image_generation.size = g.size.trim(); changed.push('image_generation.size') } else fail('image_generation.size', 'Send a size like 1024x1024.') }
        if ('price_usd' in g) { if (g.price_usd === null || (typeof g.price_usd === 'number' && Number.isFinite(g.price_usd) && g.price_usd >= 0 && g.price_usd <= 10)) { data.image_generation.price_usd = typeof g.price_usd === 'number' ? g.price_usd : null; changed.push('image_generation.price_usd') } else fail('image_generation.price_usd', 'Send a price between 0 and 10 USD per image.') }
      }
    }
    if (Object.keys(errors).length) throw new Invalid(errors)
    write(data)
    deps.note?.({ kind: 'config', action: 'capabilities.update', outcome: 'ok', changed })
    return status()
  }

  /** Resolve a capability for a call: a ready one, or the structured failure the route answers with. */
  function resolve(id: CapabilityId): { ok: true; value: ResolvedCapability } | { ok: false; error: HttpFailure } {
    const cfg = read()
    const key = deps.key()
    const st = statusOf(id, cfg, key)
    if (st.status !== 'ready' || key.state !== 'ok') {
      return { ok: false, error: failure(id, st.reason ?? 'disabled', st.message ?? `${LABEL[id]} is not ready.`, { hint: st.hint ?? undefined }) }
    }
    return { ok: true, value: { id, config: key.config, model: modelFor(id, cfg, key)! } }
  }

  const ready = (id: CapabilityId): boolean => {
    const cfg = read()
    const key = deps.key()
    if (key.state !== 'ok' || !effectiveEnabled(id, cfg, key)) return false
    if (id === 'vision' && key.config.provider !== 'custom' && cfg.vision.enabled !== true) return false
    return true
  }

  /** Voice blocks are only written when their service is ready: no service means no block, never a dead one. */
  function voiceBlockAllowed(type: string): boolean {
    if (type === 'audio' || type === 'dialogue') return ready('tts')
    if (type === 'speaking') return ready('tts') && ready('stt')
    return false
  }

  return {
    status,
    update,
    resolve,
    ready,
    voiceBlockAllowed,
    /** Chat sends images through the model unless the Operator switched vision off explicitly. */
    chatImagesAllowed: (): boolean => read().vision.enabled !== false,
    /** Only an explicitly named vision model overrides the chat's own model; auto keeps the configured one. */
    visionModelOverride: (): string | null => read().vision.model.trim() || null,
    config: read,
    failure,
    switches: { settings: SETTINGS_SWITCH, spending: SPENDING_SWITCH },
    ttsVoices: (): VoiceOption[] => {
      const cfg = read()
      return cfg.tts.voices.length ? cfg.tts.voices : DEFAULT_VOICES
    },
    defaults: () => ({ ttsModel: TTS_MODEL, sttModel: STT_MODEL, imageModel: IMAGE_MODEL, imageSize: IMAGE_SIZE }),
  }
}

export type Capabilities = ReturnType<typeof createCapabilities>
