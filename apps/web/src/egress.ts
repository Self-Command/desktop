// The self-hosted boundary: this host never calls BiliMind's own services. The guard wraps the one fetch the engine
// and the API use, so no code path — including the engine's free-provider preset — can reach those hosts.
export function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  return host === 'bilimind.com' || host.endsWith('.bilimind.com')
}

const GUARDED = Symbol.for('bilimind.egress-guard')
type GuardedFetch = typeof fetch & { [GUARDED]?: boolean }

function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}

export function createEgressFetch(onBlocked?: (host: string, url: string) => void, base: typeof fetch = fetch): typeof fetch {
  const guarded = (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]): Promise<Response> => {
    let url: URL | null = null
    try { url = new URL(urlOf(input)) } catch { /* not a URL: let fetch reject it */ }
    if (url && isBlockedHost(url.hostname)) {
      try { onBlocked?.(url.hostname, url.toString()) } catch { /* the log must never change the refusal */ }
      return Promise.reject(new TypeError(`This self-hosted instance does not call ${url.hostname}.`))
    }
    return base(input, init)
  }
  ;(guarded as GuardedFetch)[GUARDED] = true
  return guarded as typeof fetch
}

let installedBase: typeof fetch | null = null

/** Install the guard on globalThis.fetch (the engine calls the global) and return it. Safe to call more than once. */
export function installEgressGuard(onBlocked?: (host: string, url: string) => void): typeof fetch {
  const current = globalThis.fetch as GuardedFetch
  if (!current?.[GUARDED]) installedBase = globalThis.fetch
  const guarded = createEgressFetch(onBlocked, installedBase ?? globalThis.fetch)
  globalThis.fetch = guarded
  return guarded
}
