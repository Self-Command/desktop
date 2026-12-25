// Rate guard for the bearer-less public share routes. A share token is the only credential there, so the boundary
// caps requests per client, locks a client after repeated invalid tokens and locks everyone if guesses keep coming.
const DEFAULT_WINDOW_MS = 60_000
const DEFAULT_LIMIT = 60
const DEFAULT_FAIL_THRESHOLD = 10
const DEFAULT_FAIL_WINDOW_MS = 5 * 60_000
const DEFAULT_FAIL_LOCK_MS = 5 * 60_000
const DEFAULT_GLOBAL_THRESHOLD = 100
const DEFAULT_GLOBAL_WINDOW_MS = 5 * 60_000
const DEFAULT_GLOBAL_LOCK_MS = 60_000
const MAX_KEYS = 10_000

export interface PublicShareLimiterOptions {
  windowMs?: number
  limit?: number
  failThreshold?: number
  failWindowMs?: number
  failLockMs?: number
  globalFailThreshold?: number
  globalFailWindowMs?: number
  globalLockMs?: number
}

export interface PublicShareVerdict {
  allowed: boolean
  /** Seconds to wait before retrying; present only when refused. */
  retryAfter?: number
}

interface FailureEntry {
  count: number
  windowStart: number
  lockedUntil: number
}

export class PublicShareLimiter {
  private readonly o: Required<PublicShareLimiterOptions>
  private readonly now: () => number
  private readonly windows = new Map<string, number[]>()
  private readonly failures = new Map<string, FailureEntry>()
  private globalFailures: number[] = []
  private globalUntil = 0

  constructor(options: PublicShareLimiterOptions = {}, now: () => number = () => Date.now()) {
    this.o = {
      windowMs: options.windowMs ?? DEFAULT_WINDOW_MS,
      limit: options.limit ?? DEFAULT_LIMIT,
      failThreshold: options.failThreshold ?? DEFAULT_FAIL_THRESHOLD,
      failWindowMs: options.failWindowMs ?? DEFAULT_FAIL_WINDOW_MS,
      failLockMs: options.failLockMs ?? DEFAULT_FAIL_LOCK_MS,
      globalFailThreshold: options.globalFailThreshold ?? DEFAULT_GLOBAL_THRESHOLD,
      globalFailWindowMs: options.globalFailWindowMs ?? DEFAULT_GLOBAL_WINDOW_MS,
      globalLockMs: options.globalLockMs ?? DEFAULT_GLOBAL_LOCK_MS,
    }
    this.now = now
  }

  /** Counts this request; returns whether it may proceed and, if not, how many seconds to wait. */
  check(key: string): PublicShareVerdict {
    const t = this.now()
    if (this.globalUntil > t) return { allowed: false, retryAfter: Math.ceil((this.globalUntil - t) / 1000) }
    const failure = this.failures.get(key)
    if (failure && failure.lockedUntil > t) return { allowed: false, retryAfter: Math.ceil((failure.lockedUntil - t) / 1000) }
    const recent = (this.windows.get(key) ?? []).filter((at) => t - at < this.o.windowMs)
    if (recent.length >= this.o.limit) {
      this.windows.set(key, recent)
      return { allowed: false, retryAfter: Math.max(1, Math.ceil((recent[0]! + this.o.windowMs - t) / 1000)) }
    }
    recent.push(t)
    this.windows.set(key, recent)
    if (this.windows.size > MAX_KEYS) this.prune(t)
    return { allowed: true }
  }

  /** A valid answer: forget this client's failed guesses. */
  succeed(key: string): void {
    this.failures.delete(key)
  }

  /** A 404 on a public share route: count it toward this client's lock and the global ceiling. */
  fail(key: string): void {
    const t = this.now()
    this.globalFailures = this.globalFailures.filter((at) => t - at < this.o.globalFailWindowMs)
    this.globalFailures.push(t)
    if (this.globalFailures.length >= this.o.globalFailThreshold) {
      this.globalUntil = t + this.o.globalLockMs
      this.globalFailures = []
    }
    let entry = this.failures.get(key)
    if (!entry || t - entry.windowStart > this.o.failWindowMs) entry = { count: 0, windowStart: t, lockedUntil: 0 }
    entry.count += 1
    if (entry.count >= this.o.failThreshold) entry.lockedUntil = t + this.o.failLockMs
    this.failures.set(key, entry)
    if (this.failures.size > MAX_KEYS) this.prune(t)
  }

  private prune(t: number): void {
    for (const [key, at] of this.windows) {
      if (!at.some((stamp) => t - stamp < this.o.windowMs)) this.windows.delete(key)
    }
    for (const [key, entry] of this.failures) {
      if (t - entry.windowStart > this.o.failWindowMs && entry.lockedUntil <= t) this.failures.delete(key)
    }
  }
}

/** `/public/shares/<token>`, `/logo` and `/files/<itemId>`: the only routes answered before the Bearer check. */
export function isPublicSharePath(apiPath: string): boolean {
  return /^\/public\/shares\/[^/]{1,200}(?:\/logo|\/files\/[^/]{1,200})?$/.test(apiPath)
}
