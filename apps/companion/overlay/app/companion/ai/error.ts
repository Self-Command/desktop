/**
 * The fields a failed answer's SSE `error` event (or JSON error body) carries
 * beside `message`. Older servers send `message` alone, so every field is
 * optional and nothing here invents one.
 */
import type { AiErrorCategory, AiErrorInfo } from './types'

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function errorInfoOf(raw: unknown): AiErrorInfo {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const sw = body.switch && typeof body.switch === 'object' ? (body.switch as Record<string, unknown>) : null
  const route = sw ? text(sw.route) : null
  const label = sw ? text(sw.label) : null
  const capabilities = Array.isArray(body.capabilities)
    ? body.capabilities.map(text).filter((c): c is string => Boolean(c))
    : []
  return {
    category: text(body.category) as AiErrorCategory | null,
    retryable: typeof body.retryable === 'boolean' ? body.retryable : null,
    capability: text(body.capability),
    capabilities: capabilities.length ? capabilities : null,
    provider: text(body.provider),
    model: text(body.model),
    // A switch is an in-app route the server names; anything else is not a link to draw.
    switch: route && label && /^\/(?!\/)/.test(route) ? { route, label } : null,
  }
}
