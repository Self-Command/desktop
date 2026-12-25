// Shared plumbing for the voice / image / vision calls that go to the active OpenAI-compatible provider: one
// classification of upstream failures into structured error bodies, one bounded retry with backoff, and headers
// built from the active credential (never a BiliMind host — the egress guard blocks those).
import { BilimindError } from '@bilimind/engine/contracts'
import type { EngineConfig } from '@bilimind/engine/contracts'
import { redact } from '@bilimind/engine/config'
import { providerHeaders } from '@bilimind/engine/llm'
import type { CapabilityId } from './capabilities.ts'
import { HttpFailure } from './respond.ts'

export const UPSTREAM_TIMEOUT_MS = 120_000
const MAX_ATTEMPTS = 3
const backoff = (attempt: number): Promise<void> => new Promise((r) => setTimeout(r, 250 * 2 ** (attempt - 1)))

export function authHeaders(cfg: EngineConfig, json = true): Record<string, string> {
  const headers = providerHeaders(cfg)
  if (!json) delete headers['Content-Type']
  return headers
}

/** The `{ error: { message } }` text of an upstream error body, redacted and short. */
export function upstreamDetail(body: string): string {
  try {
    const message = (JSON.parse(body) as { error?: { message?: unknown } })?.error?.message
    if (typeof message === 'string') return redact(message).replace(/\s+/g, ' ').trim().slice(0, 160)
  } catch { /* not JSON */ }
  return redact(body).replace(/\s+/g, ' ').trim().slice(0, 160)
}

const SWITCH = { route: '/app/settings?section=keys', label: 'AI service settings' }

/**
 * One upstream HTTP failure, as the structured body the client can act on. `what` names the service in words
 * ("speech synthesis", "image generation") so the message reads like a person wrote it.
 */
export function upstreamFailure(capability: CapabilityId | 'ai_text', status: number, detail: string, what: string): HttpFailure {
  const said = upstreamDetail(detail)
  const ok = (code: string, category: string, message: string, retryable: boolean, hint?: string): HttpFailure =>
    new HttpFailure(502, { code, message, capability, category, retryable, ...(hint ? { hint } : {}), switch: SWITCH })
  if (status === 401 || status === 403) return ok('upstream_error', 'auth', `Your AI service did not accept the key (${status}) while calling ${what}. Check the key in Settings.`, false)
  if (status === 402) return ok('upstream_error', 'balance', `Your AI service balance is empty (402) while calling ${what}. Top it up in Settings.`, false)
  if (status === 429) return ok('upstream_error', 'rate_limit', `Your AI service is busy right now (429) while calling ${what}. Try again in a minute.`, true)
  if (status === 404 || status === 405) return ok('upstream_error', 'unsupported_capability', `Your active AI service does not offer ${what} (the endpoint answered ${status}). Add an OpenAI-compatible service that supports it, then enable this capability in Settings.`, false, 'The endpoint is derived from your active AI service base URL; change or add a service in Settings → AI key.')
  if (status >= 500) return ok('upstream_error', 'provider_error', `Your AI service had a problem while calling ${what} (HTTP ${status}${said ? `: ${said}` : ''}). Try again in a minute.`, true)
  return ok('upstream_error', 'provider_error', `Your AI service refused ${what} (HTTP ${status}${said ? `: ${said}` : ''}).`, false)
}

/** A failed call to a model through callJson/streamChat, in the same structured envelope. */
export function failureFromEngine(capability: CapabilityId | 'ai_text', error: unknown, what: string): HttpFailure {
  if (error instanceof HttpFailure) return error
  if (error instanceof BilimindError) {
    const category = error.category ?? (/cap|would cross/i.test(error.message) ? 'budget' : 'provider_error')
    if (category === 'budget' || /\bcap\b|would cross/i.test(error.message)) {
      return new HttpFailure(503, {
        code: 'capability_budget', message: `${error.message} You can change the limit in Settings, under Spending.`,
        capability, reason: 'budget', retryable: false, switch: { route: '/app/settings?section=spending', label: 'Spending settings' },
      })
    }
    return new HttpFailure(502, {
      code: 'upstream_error', message: error.message, capability, category,
      retryable: error.details?.retryable ?? (category === 'rate_limit' || category === 'timeout' || category === 'network' || category === 'provider_error' || category === 'empty_answer' || category === 'interrupted'),
      hint: error.hint, switch: SWITCH,
    })
  }
  return new HttpFailure(502, { code: 'upstream_error', message: `${what} did not answer. Try again in a minute.`, capability, category: 'provider_error', retryable: true, switch: SWITCH })
}

export interface CallOptions {
  timeoutMs?: number
  attempts?: number
  signal?: AbortSignal
  fetch?: typeof fetch
}

/**
 * One fetch with a timeout and bounded retries (network errors, 429 and 5xx only — a 4xx is the answer, not a
 * hiccup). Returns the final Response, including a failed one, so callers classify it once.
 */
export async function fetchWithRetry(url: string, init: RequestInit, opts: CallOptions = {}): Promise<{ response: Response | null; error: unknown }> {
  const doFetch = opts.fetch ?? fetch
  const attempts = Math.max(1, opts.attempts ?? MAX_ATTEMPTS)
  const timeoutMs = opts.timeoutMs ?? UPSTREAM_TIMEOUT_MS
  let lastError: unknown = null
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const timeout = AbortSignal.timeout(timeoutMs)
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout
    try {
      const response = await doFetch(url, { ...init, signal })
      if (response.status === 429 || response.status >= 500) {
        if (attempt < attempts) {
          try { await response.body?.cancel() } catch { /* nothing to drain */ }
          const retryAfter = Number(response.headers.get('retry-after'))
          if (response.status === 429 && retryAfter > 0) await new Promise((r) => setTimeout(r, Math.min(10_000, retryAfter * 1000)))
          else await backoff(attempt)
          continue
        }
      }
      return { response, error: null }
    } catch (error) {
      lastError = error
      if (opts.signal?.aborted) return { response: null, error }
      if (attempt < attempts) { await backoff(attempt); continue }
    }
  }
  return { response: null, error: lastError }
}

/** Map a fetch that came back empty-handed into the timeout or network failure. */
export function transportFailure(capability: CapabilityId | 'ai_text', error: unknown, what: string): HttpFailure {
  const name = (error as { name?: string; code?: string })?.name ?? ''
  const code = (error as { code?: string })?.code ?? ''
  if (name === 'TimeoutError' || name === 'AbortError' || /TIMEOUT/i.test(code)) {
    return new HttpFailure(504, { code: 'upstream_timeout', message: `Your AI service took too long to answer while calling ${what}. Try again in a minute.`, capability, category: 'timeout', retryable: true, switch: SWITCH })
  }
  return new HttpFailure(502, { code: 'upstream_error', message: `Could not reach your AI service while calling ${what}. Check the connection and try again.`, capability, category: 'network', retryable: true, hint: error instanceof Error ? error.message.slice(0, 120) : undefined, switch: SWITCH })
}
