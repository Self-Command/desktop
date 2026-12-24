// Node ↔ WHATWG Fetch: an IncomingMessage becomes a Request the companion API already knows how to answer, and a
// Response is written back without buffering — SSE chunks leave as they arrive, and a client that disconnects cancels
// the response stream (which is what aborts the provider call in `handler.ts` ask()).
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'

const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding',
  'upgrade', 'expect', 'host', 'content-length',
])

export function toRequest(req: IncomingMessage, signal: AbortSignal, base = 'http://localhost'): Request {
  const method = (req.method ?? 'GET').toUpperCase()
  const url = new URL(req.url ?? '/', base)
  const headers = new Headers()
  for (let i = 0; i + 1 < req.rawHeaders.length; i += 2) {
    const name = req.rawHeaders[i]!
    if (HOP_BY_HOP.has(name.toLowerCase())) continue
    try { headers.append(name, req.rawHeaders[i + 1]!) } catch { /* an invalid header is skipped, not fatal */ }
  }
  const init: RequestInit & { duplex?: 'half' } = { method, headers, signal }
  if (method !== 'GET' && method !== 'HEAD') {
    init.body = Readable.toWeb(req) as unknown as ReadableStream<Uint8Array>
    init.duplex = 'half'
  }
  return new Request(url, init)
}

export async function writeResponse(res: ServerResponse, response: Response, method = 'GET'): Promise<void> {
  res.statusCode = response.status
  if (response.statusText) res.statusMessage = response.statusText
  const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []
  for (const [name, value] of response.headers) {
    if (name.toLowerCase() === 'set-cookie') continue
    res.setHeader(name, value)
  }
  if (cookies.length) res.setHeader('set-cookie', cookies)

  const streaming = (response.headers.get('content-type') ?? '').includes('text/event-stream')
  res.socket?.setNoDelay(true)
  if (streaming) {
    if (!res.hasHeader('cache-control')) res.setHeader('cache-control', 'no-cache')
    // A reverse proxy must not sit on the stream.
    res.setHeader('x-accel-buffering', 'no')
    res.flushHeaders()
  }

  const body = response.body
  if (!body || method === 'HEAD' || response.status === 204 || response.status === 304) {
    if (body) await body.cancel().catch(() => undefined)
    res.end()
    return
  }

  const reader = body.getReader()
  let gone = false
  const onClose = () => {
    if (!res.writableEnded) {
      gone = true
      void reader.cancel().catch(() => undefined)
    }
  }
  res.on('close', onClose)
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done || gone || res.destroyed) break
      if (value && value.byteLength) {
        if (!res.write(value)) {
          await new Promise<void>((resolve) => {
            const wake = () => { res.off('drain', wake); res.off('close', wake); resolve() }
            res.once('drain', wake)
            res.once('close', wake)
          })
        }
      }
    }
  } finally {
    res.off('close', onClose)
    await reader.cancel().catch(() => undefined)
    if (!res.writableEnded) res.end()
  }
}
