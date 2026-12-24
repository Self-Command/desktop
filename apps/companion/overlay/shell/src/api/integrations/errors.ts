// Shared failure vocabulary for the third-party integration routes. Upstream auth failures map to 502/503, never
// 401/403: the SPA treats 401 as an expired session and redirects to /login, which would hide the real cause.
import { json } from '../respond.ts'

export type IntegrationCode =
  | 'not_configured' | 'not_connected' | 'sync_in_progress' | 'unsupported'
  | 'invalid_url' | 'refused' | 'not_found'
  | 'unauthorized' | 'auth_failed' | 'token_expired' | 'forbidden'
  | 'rate_limited' | 'service_unavailable' | 'network' | 'timeout'

const STATUS: Record<IntegrationCode, number> = {
  not_configured: 503,
  not_connected: 409,
  sync_in_progress: 409,
  unsupported: 409,
  invalid_url: 422,
  refused: 422,
  not_found: 404,
  unauthorized: 502,
  auth_failed: 502,
  token_expired: 502,
  forbidden: 502,
  rate_limited: 503,
  service_unavailable: 502,
  network: 502,
  timeout: 504,
}

/** Whether trying the same action again later (or after reconnecting) can succeed. */
const RETRYABLE: Record<IntegrationCode, boolean> = {
  not_configured: true,
  not_connected: true,
  sync_in_progress: true,
  unsupported: false,
  invalid_url: false,
  refused: false,
  not_found: false,
  unauthorized: true,
  auth_failed: true,
  token_expired: true,
  forbidden: true,
  rate_limited: true,
  service_unavailable: true,
  network: true,
  timeout: true,
}

export interface IntegrationErrorOptions {
  errors?: Record<string, string[]>
  /** Extra, non-sensitive fields for the caller (e.g. `required_config`). */
  extra?: Record<string, unknown>
}

export class IntegrationError extends Error {
  readonly code: IntegrationCode
  readonly status: number
  readonly retryable: boolean
  readonly errors?: Record<string, string[]>
  readonly extra?: Record<string, unknown>

  constructor(code: IntegrationCode, message: string, options: IntegrationErrorOptions = {}) {
    super(message)
    this.name = 'IntegrationError'
    this.code = code
    this.status = STATUS[code]
    this.retryable = RETRYABLE[code]
    this.errors = options.errors
    this.extra = options.extra
  }
}

/** Turn whatever a source or fetcher threw into the shared vocabulary. Unknown failures are retryable upstream errors. */
export function classifyFailure(error: unknown, fallback: string): IntegrationError {
  if (error instanceof IntegrationError) return error
  const name = error instanceof Error ? error.name : ''
  const text = error instanceof Error ? error.message : ''
  if (name === 'AbortError' || name === 'TimeoutError') {
    return new IntegrationError('timeout', 'The service took too long to answer. Try again in a minute.')
  }
  if (/private network/i.test(text) || /Only web links can be read/i.test(text)) {
    return new IntegrationError('refused', 'That address is on a private network and cannot be reached.')
  }
  if (error instanceof TypeError) {
    return new IntegrationError('network', 'The service could not be reached. Check the connection and try again.')
  }
  return new IntegrationError('service_unavailable', fallback)
}

/** The one error shape these routes return: `message` for every client, `code`/`retryable` for the UI and tests. */
export function failureResponse(error: IntegrationError): Response {
  return json({
    message: error.message,
    code: error.code,
    retryable: error.retryable,
    ...(error.errors ? { errors: error.errors } : {}),
    ...(error.extra ?? {}),
  }, error.status)
}
