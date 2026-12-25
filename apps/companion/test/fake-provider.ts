// An OpenAI-compatible provider on localhost, so nothing here ever spends real money. `reply` decides the answer to
// each call from what was asked; `requests` keeps every body it was sent. `routes` answers the non-chat endpoints the
// M5 capabilities call (/audio/speech, /audio/transcriptions, /images/generations); without them those answer 404,
// which is exactly what a text-only service does.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface FakeReply {
  /** Sent one piece at a time, as a streaming model does. */
  pieces?: string[]
  /** Sent instead: an error status. */
  status?: number
  /** Sent as the error body's `error.message` (default "fake failure"). */
  error?: string
  /** Waits before a non-streamed answer, or between streamed pieces, to leave time to see or interrupt it. */
  delayMs?: number
  /** Sent first, as a reasoning model's thinking. */
  thinking?: string[]
}

export interface FakeRoutes {
  /** POST /audio/speech. */
  speech?: (body: any) => { audio?: Uint8Array; contentType?: string; status?: number; error?: string; delayMs?: number }
  /** POST /audio/transcriptions; `file` is the uploaded recording. */
  transcription?: (input: { fields: Record<string, string>; file: { name: string; type: string; bytes: Buffer } | null }) => { json?: unknown; text?: string; contentType?: string; status?: number; error?: string }
  /** POST /images/generations. */
  image?: (body: any) => { json?: unknown; status?: number; error?: string }
}

export async function fakeProvider(reply: (body: any) => FakeReply, routes: FakeRoutes = {}) {
  // Kept as `any[]` so existing tests can index `requests[0].body` without narrowing; each entry carries `path`.
  const requests: any[] = []
  let dropped = 0
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c) => { chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)) })
    req.on('end', async () => {
      const raw = Buffer.concat(chunks)
      const path = (req.url ?? '/').split('?')[0]!
      const bearer = req.headers.authorization
      const sendError = (status: number, error: string) => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: error } }))
      }

      // A custom base URL usually ends in /v1, so the endpoints match on their suffix.
      const endpoint = path.replace(/\/+$/, '')
      const is = (name: string) => endpoint.endsWith(name)

      if (is('/audio/speech') && routes.speech) {
        const body = raw.length ? JSON.parse(raw.toString('utf8')) : {}
        requests.push({ body, authorization: bearer, path })
        const out = routes.speech(body)
        if (out.delayMs) await new Promise((r) => setTimeout(r, out.delayMs))
        if (out.status) return sendError(out.status, out.error ?? 'fake failure')
        const audio = Buffer.from(out.audio ?? Buffer.from('ID3fake-mp3-body'))
        res.writeHead(200, { 'content-type': out.contentType ?? 'audio/mpeg', 'content-length': String(audio.length) })
        res.end(audio)
        return
      }
      if (is('/audio/transcriptions') && routes.transcription) {
        const form = await new Request('http://fake/', { method: 'POST', headers: { 'content-type': String(req.headers['content-type'] ?? '') }, body: raw }).formData().catch(() => null)
        const fields: Record<string, string> = {}
        let file: { name: string; type: string; bytes: Buffer } | null = null
        for (const [k, v] of form?.entries() ?? []) {
          if (typeof v === 'string') fields[k] = v
          else file = { name: v.name, type: v.type, bytes: Buffer.from(await v.arrayBuffer()) }
        }
        requests.push({ body: { fields, file: file ? { name: file.name, type: file.type, bytes: file.bytes.length } : null }, authorization: bearer, path })
        const out = routes.transcription({ fields, file })
        if (out.status) return sendError(out.status, out.error ?? 'fake failure')
        if (out.json !== undefined) {
          res.writeHead(200, { 'content-type': out.contentType ?? 'application/json' })
          res.end(JSON.stringify(out.json))
          return
        }
        res.writeHead(200, { 'content-type': out.contentType ?? 'text/plain' })
        res.end(out.text ?? '')
        return
      }
      if (is('/images/generations') && routes.image) {
        const body = raw.length ? JSON.parse(raw.toString('utf8')) : {}
        requests.push({ body, authorization: bearer, path })
        const out = routes.image(body)
        if (out.status) return sendError(out.status, out.error ?? 'fake failure')
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify(out.json ?? {}))
        return
      }
      if (!is('/chat/completions')) {
        sendError(404, 'not found')
        return
      }

      // The budget check asks for a balance; a provider that won't say leaves the caps to do the work.
      if (!raw.length) {
        res.writeHead(404)
        res.end()
        return
      }
      const body = JSON.parse(raw.toString('utf8'))
      requests.push({ body, authorization: bearer, path })
      const out = reply(body)
      if (out.status) return sendError(out.status, out.error ?? 'fake failure')
      if (!body.stream) {
        if (out.delayMs) await new Promise((r) => setTimeout(r, out.delayMs))
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ choices: [{ message: { content: (out.pieces ?? []).join('') }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 8 } }))
        return
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      let gone = false
      res.on('close', () => { if (!res.writableFinished) { gone = true; dropped++ } })
      for (const thought of out.thinking ?? []) {
        if (gone) return
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: thought } }] })}\n\n`)
        await new Promise((r) => setTimeout(r, out.delayMs ?? 0))
      }
      for (const piece of out.pieces ?? []) {
        if (gone) return
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`)
        await new Promise((r) => setTimeout(r, out.delayMs ?? 0))
      }
      if (gone) return
      res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 8 } })}\n\n`)
      res.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return {
    requests,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    /** How many replies were cut off because the app stopped reading. */
    dropped: () => dropped,
    close: () => new Promise((r) => server.close(r)),
  }
}

/** Cut a reply into small pieces, the way the fence and the words really arrive. */
export const inPieces = (text: string, size = 7) => text.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? []
