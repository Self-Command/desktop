/**
 * The AI service's extra abilities — reading images (vision), narration (TTS), speech to text
 * (STT) and drawing illustrations — read once from `GET /api/capabilities` and shared by every
 * gate and the settings block.
 *
 * "Not set up here" is a state, not an error: blocks ask `gate(id)` and show a reason plus the
 * way to settings instead of firing a request that can only fail. If the read itself fails the
 * gate answers `unknown` and the block keeps its official interaction — the server stays the
 * authority, and a flaky status read never turns into a fake "not configured".
 */
import { reactive } from 'vue'
import { toApiError } from '~/composables/useApi'

export type CapabilityId = 'vision' | 'tts' | 'stt' | 'image_generation'
export type CapabilityStatus = 'ready' | 'disabled' | 'not_configured' | 'unavailable'

export interface VoiceOption {
  value: string
  label: string
  language?: string
}

export interface CapabilityView {
  id: CapabilityId
  label?: string
  enabled: boolean
  configured: boolean
  status: CapabilityStatus
  reason: string | null
  message: string | null
  hint: string | null
  model: string | null
  editable: boolean
  switch: { route: string; label: string } | null
  config?: {
    model?: string
    voice?: string
    voices?: VoiceOption[]
    language?: string
    size?: string
    price_usd?: number
    auto?: boolean
  }
}

export interface CapabilitiesPayload {
  provider?: { active?: string | null; label?: string | null; configured?: boolean } | null
  capabilities?: Partial<Record<CapabilityId | 'research', CapabilityView>>
}

export type CapabilityGate =
  | { state: 'ready' }
  | { state: 'blocked'; capability: CapabilityView }
  | { state: 'unknown' }

export interface CapabilityFailure {
  /** A sentence for the learner: the server's own words, or the caller's fallback. */
  message: string
  retryable: boolean
  capability: string | null
  code: string | null
  status: number
  switch: { route: string; label: string } | null
}

const state = reactive<{
  loaded: boolean
  loading: boolean
  error: string | null
  provider: CapabilitiesPayload['provider'] | null
  capabilities: Partial<Record<CapabilityId, CapabilityView>>
}>({
  loaded: false,
  loading: false,
  error: null,
  provider: null,
  capabilities: {},
})

function apply(payload: CapabilitiesPayload | null | undefined): void {
  const capabilities = payload?.capabilities ?? {}
  const next: Partial<Record<CapabilityId, CapabilityView>> = {}
  for (const id of ['vision', 'tts', 'stt', 'image_generation'] as const) {
    const view = capabilities[id]
    if (view && typeof view === 'object') next[id] = { ...view, id }
  }
  state.provider = payload?.provider ?? null
  state.capabilities = next
}

let inflight: Promise<void> | null = null

export function useCapabilities() {
  const api = useApi()

  /** Read the capability state once; a second call shares the first request. */
  function ensure(force = false): Promise<void> {
    if (state.loaded && !force) return Promise.resolve()
    if (inflight) return inflight
    state.loading = true
    state.error = null
    inflight = (async () => {
      try {
        const payload = await api.get<CapabilitiesPayload>('/capabilities')
        apply(payload)
        state.loaded = true
      } catch (raw) {
        const failure = toApiError(raw)
        state.error = failure.message || 'Capabilities did not load.'
      } finally {
        state.loading = false
        inflight = null
      }
    })()
    return inflight
  }

  /** Save one capability's switches. Throws `ApiError` so the caller can keep the switch rolled back. */
  async function update(id: CapabilityId, patch: Record<string, unknown>): Promise<void> {
    const payload = await api.put<CapabilitiesPayload>('/capabilities', { [id]: patch })
    apply(payload)
    state.loaded = true
    state.error = null
  }

  function capability(id: CapabilityId): CapabilityView | null {
    return state.capabilities[id] ?? null
  }

  /**
   * What a block should do: render the official interaction (`ready`), show the reason and the
   * way to Settings (`blocked`), or keep the official interaction because we do not know
   * (`unknown` — the read failed, or the server did not list this ability).
   */
  function gate(id: CapabilityId): CapabilityGate {
    if (!state.loaded) return { state: 'unknown' }
    const view = state.capabilities[id]
    if (!view) return { state: 'unknown' }
    if (view.status === 'ready') return { state: 'ready' }
    return { state: 'blocked', capability: view }
  }

  return { state, ensure, update, capability, gate }
}

function isGenericNotFound(message: string): boolean {
  return /^not found\.?$/i.test(message.trim())
}

/**
 * Normalise a failed voice / transcription / illustration call. The server answers an
 * unconfigured ability with 503 `capability_not_configured` and a real sentence; a 502/504
 * carries `retryable`. A bare 404 ("Not found.") is an unmerged or missing route, never a
 * sentence for a learner, so the caller's fallback is used instead.
 */
export function capabilityFailure(
  error: unknown,
  fallback: string,
  fallbackSwitch: { route: string; label: string } | null = null,
): CapabilityFailure {
  const failure = toApiError(error)
  const body = (failure.data && typeof failure.data === 'object' ? failure.data : null) as {
    message?: unknown
    code?: unknown
    capability?: unknown
    retryable?: unknown
    switch?: unknown
  } | null

  const raw = typeof body?.message === 'string' ? body.message.trim() : ''
  const message = raw && !isGenericNotFound(raw) ? raw : fallback

  const sw =
    body?.switch && typeof body.switch === 'object'
      && typeof (body.switch as { route?: unknown }).route === 'string'
      ? (body.switch as { route: string; label?: string })
      : null

  const retryable =
    typeof body?.retryable === 'boolean'
      ? body.retryable
      : failure.status === 0 || (failure.status >= 500 && failure.status !== 503)

  return {
    message,
    retryable,
    capability: typeof body?.capability === 'string' ? body.capability : null,
    code: typeof body?.code === 'string' ? body.code : null,
    status: failure.status,
    switch: sw && typeof sw.route === 'string' ? { route: sw.route, label: sw.label ?? '' } : fallbackSwitch,
  }
}

/** The i18n key for a capability: `image_generation` is called `image` in the copy. */
export function capabilityKey(id: CapabilityId): 'vision' | 'tts' | 'stt' | 'image' {
  return id === 'image_generation' ? 'image' : id
}
