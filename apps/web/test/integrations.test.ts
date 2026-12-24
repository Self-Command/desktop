import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { call, login, startHost, type Running } from './helpers.ts'

const running: Running[] = []
async function host(overrides: Parameters<typeof startHost>[0] = {}): Promise<Running> {
  const started = await startHost(overrides)
  running.push(started)
  return started
}
afterEach(async () => { while (running.length) await running.pop()!.cleanup() })

const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const PLAYLIST = 'https://www.youtube.com/playlist?list=PLabcdefghijklmnop'

describe('M4 third-party integration routes on the web host (AC-SRC-07/09/10/11/12)', () => {
  it('answers the routes the exported SPA calls, behind the session gate', async () => {
    const h = await host()
    // Session gate still applies to every new route.
    expect((await call(h.base, 'GET', '/api/companion/imports/classroom')).status).toBe(401)
    expect((await call(h.base, 'GET', '/api/companion/mcp/connections')).status).toBe(401)
    expect((await call(h.base, 'POST', '/api/companion/imports/youtube', { body: { url: PLAYLIST } })).status).toBe(401)

    const token = await login(h.base)
    const classroom = await call(h.base, 'GET', '/api/companion/imports/classroom', { token })
    expect(classroom.status).toBe(200)
    expect(classroom.json.data).toEqual({ available: false, connected: false, courses: 0, last_synced_at: null, error: null })

    const connect = await call(h.base, 'POST', '/api/companion/imports/classroom/connect', { token, body: {} })
    expect(connect.status).toBe(503)
    expect(connect.json).toMatchObject({ code: 'not_configured', retryable: true })
    expect(connect.json.message).toMatch(/not set up/i)

    const mcp = await call(h.base, 'GET', '/api/companion/mcp/connections', { token })
    expect(mcp.status).toBe(200)
    expect(mcp.json.data).toEqual([])

    const sync = await call(h.base, 'POST', '/api/companion/imports/classroom/sync', { token, body: {} })
    expect(sync.status).toBe(409)
    expect(sync.json.code).toBe('not_connected')

    // YouTube without a key is honest about what is missing; an invalid link is still refused as invalid.
    const unconfigured = await call(h.base, 'POST', '/api/companion/imports/youtube', { token, body: { url: PLAYLIST } })
    expect(unconfigured.status).toBe(503)
    expect(unconfigured.json.code).toBe('not_configured')
    const refused = await call(h.base, 'POST', '/api/companion/imports/youtube', { token, body: { url: 'http://127.0.0.1/playlist?list=PLabcdefghijklmnop' } })
    expect(refused.status).toBe(422)
    expect(refused.json.code).toBe('refused')
  })

  it('imports a playlist through the configured key, dedupes, and logs without secrets', async () => {
    const fetcher = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/playlists')) return jsonRes({ items: [{ snippet: { title: 'Algebra playlist', channelTitle: 'Ada Channel' } }] })
      if (url.pathname.endsWith('/playlistItems')) {
        return jsonRes({
          items: [
            { snippet: { title: 'Lesson one', position: 0, resourceId: { videoId: 'vid00000001' } }, contentDetails: { videoId: 'vid00000001' } },
            { snippet: { title: 'Lesson two', position: 1, resourceId: { videoId: 'vid00000002' } }, contentDetails: { videoId: 'vid00000002' } },
          ],
        })
      }
      return jsonRes({}, 404)
    }) as typeof fetch
    const h = await host({ integrations: { youtubeApiKey: 'host-secret-key', fetch: fetcher } })
    const token = await login(h.base)

    const first = await call(h.base, 'POST', '/api/companion/imports/youtube', { token, body: { url: PLAYLIST } })
    expect(first.status).toBe(200)
    expect(first.json.data).toMatchObject({ created: 2, updated: 0, unchanged: 0 })
    expect(first.json.data.page).toMatchObject({ kind: 'page', title: 'Algebra playlist', source_ref: 'youtube:playlist:PLabcdefghijklmnop' })

    const second = await call(h.base, 'POST', '/api/companion/imports/youtube', { token, body: { url: PLAYLIST } })
    expect(second.status).toBe(200)
    expect(second.json.data).toMatchObject({ created: 0, updated: 0, unchanged: 2 })
    expect(second.json.data.page.id).toBe(first.json.data.page.id)

    const logs = await call(h.base, 'GET', '/api/logs?kind=integrations', { token })
    expect(logs.status).toBe(200)
    expect(logs.json.data.events.map((event: any) => event.action)).toEqual(['youtube.import', 'youtube.import'])
    // Newest event first: the second import created nothing.
    expect(logs.json.data.events.map((event: any) => event.created)).toEqual([0, 2])
    expect(logs.json.data.events[1]).toMatchObject({ kind: 'integrations', action: 'youtube.import', outcome: 'ok', created: 2 })

    const raw = readFileSync(join(h.dataDir, 'logs', 'acceptance.jsonl'), 'utf8')
    expect(raw).not.toContain('host-secret-key')
    expect(raw).not.toContain('PLabcdefghijklmnop')
    expect(raw).not.toContain('youtube.com')
  })
})
