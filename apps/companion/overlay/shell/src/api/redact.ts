// Helpers shared by the companion API and the web host for bearer-less routes. Secret path segments (the calendar
// feed token, a public share token, a join code) must never reach a log line, wherever the log is written; and the
// public share handler marks a token-level 404 so the host can rate-limit invalid tokens without counting a valid
// link's missing subresource.
export const SHARE_TOKEN_MISS_HEADER = 'x-bilimind-share-miss'

/** Redacts secret segments from a path, with or without the `/api` prefix. */
export function redactSecretPath(pathname: string): string {
  return pathname
    .replace(/(\/companion\/feed\/)[^/]+(\.ics)$/, '$1<redacted>$2')
    .replace(/(\/public\/shares\/)[^/]+/, '$1<redacted>')
    .replace(/(\/companion\/shares\/join\/)[^/]+/, '$1<redacted>')
}
