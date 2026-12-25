export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
export const ok = (data: unknown, status = 200) => json({ data }, status)
export const empty = () => new Response(null, { status: 204 })
export const message = (text: string, status: number) => json({ message: text }, status)
export const notFound = (text = 'Not found.') => message(text, 404)

/** A failure whose cause is upstream (network, timeout, a provider's 5xx): the handler answers with `status` + message. */
export class UpstreamError extends Error {
  constructor(message: string, public status: number = 502) {
    super(message)
    this.name = 'UpstreamError'
  }
}

/** A route's own structured error body (capability switches, upstream media calls): answered verbatim with `status`. */
export class HttpFailure extends Error {
  constructor(public status: number, public body: Record<string, unknown>) {
    super(String(body.message ?? 'Request failed.'))
    this.name = 'HttpFailure'
  }
}
