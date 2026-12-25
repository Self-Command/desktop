// M5 server A (DEV-123): capability switches, TTS/STT/coach/dialogue, illustrations, vision and the eight Phase-2
// block types. Every upstream call goes to a local fake OpenAI-compatible provider — no external traffic, no spend.
import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { enabledBlockTypes, isEnabledType } from '@bilimind/core'
import { fakeProvider, inPieces, type FakeReply, type FakeRoutes } from '../../companion/test/fake-provider.ts'
import { call, KEY, login, parseEvents, PNG, startHost, type Running } from './helpers.ts'

const running: Running[] = []
const providers: { close(): Promise<unknown> }[] = []
afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
  while (providers.length) await providers.pop()!.close()
}, 20_000)

const CUSTOM_KEY = 'self-hosted-test-key'
const IMAGE_PRICE = 0.0387

/** A minimal but real-looking PNG: signature + IHDR, which is all the size reader needs. */
function pngHeader(width = 1024, height = 1024): Buffer {
  const b = Buffer.alloc(24)
  b.writeUInt32BE(0x89504e47, 0)
  b.writeUInt32BE(0x0d0a1a0a, 4)
  b.writeUInt32BE(13, 8)
  b.write('IHDR', 12, 'ascii')
  b.writeUInt32BE(width, 16)
  b.writeUInt32BE(height, 20)
  return b
}
const IMAGE = pngHeader()
const IMAGE_B64 = IMAGE.toString('base64')

/** An mp3 with an ID3v2 header and one MPEG-1 Layer III 128 kbps frame header. */
const MP3 = Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]), Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(1606)])

const PROPOSAL = {
  title: 'Photosynthesis',
  kind: 'self',
  summary: 'You will explain how plants make sugars from light.',
  finish: { kind: 'date', label: 'Term', date: null },
  minutes_per_week: 120,
  units: [{ title: 'Light reactions', topics: [{ title: 'Chloroplasts', summary: 'Where light is captured.' }] }],
  deadlines: [],
}

const LESSON = {
  blocks: [
    { type: 'explainer', payload: { markdown: 'Chloroplasts capture light energy and store it as chemical energy in glucose.' } },
    { type: 'diagram', payload: { format: 'mermaid', source: 'flowchart TD\n  A[Light] --> B[Chloroplast]', caption: 'Where it happens', alt_text: 'Light enters the chloroplast' } },
    { type: 'analogy', payload: { markdown: 'A chloroplast is a solar kitchen.', breaks_down_when: 'Kitchens do not release oxygen.' } },
    {
      type: 'exam',
      payload: { intro: 'Check what stuck.', time_limit_minutes: 20 },
      assessments: [{ kind: 'mcq', prompt: 'Which organelle captures light energy?', bloom: 'apply', grader: 'deterministic', options: [{ id: 'a', text: 'Chloroplast' }, { id: 'b', text: 'Nucleus' }], answer_key: { correct_option_ids: ['a'] }, max_score: 100 }],
    },
    {
      type: 'illustration',
      payload: { subject: 'A labelled cross-section of a plant cell', alt_text: 'A plant cell with a rigid wall, green chloroplasts and a large vacuole.', caption: 'Plant cell', intent: 'depiction', points: [{ x_pct: 15, y_pct: 30, label: 'Cell wall', detail: 'The rigid outer layer' }] },
    },
    { type: 'audio', payload: { script_markdown: 'Photosynthesis turns light energy into chemical energy stored in glucose molecules, and it releases oxygen into the air as a byproduct of the light reactions.', language: 'en' } },
    { type: 'speaking', payload: { language: 'en', items: [{ text: 'Chlorophyll', phonetic: 'KLOR-oh-fil' }, { text: 'Glucose', phonetic: 'GLOO-kohs' }] } },
    { type: 'dialogue', payload: { scenario_markdown: 'You are explaining photosynthesis to a friend.', language: 'en', ai_role: 'curious friend', learner_role: 'tutor', goal: 'Explain how light becomes sugar.' } },
  ],
}

interface Overrides {
  describe?: string
  facts?: () => unknown[]
  dialogue?: () => unknown
}
function replyFor(over: Overrides = {}) {
  return (body: any): FakeReply => {
    const system = String(body.messages[0].content)
    const user = String(body.messages.at(-1).content)
    if (system.includes('You read one image for a student')) return { pieces: [over.describe ?? 'A photographed slide: chloroplasts capture light energy and release oxygen.'] }
    if (system.includes('You are a role-play partner')) return { pieces: [JSON.stringify(over.dialogue?.() ?? { reply: 'Saya nak nasi lemak, berapa harga?', correction: null, goal_met: false })] }
    if (system.includes('You are a pronunciation coach')) return { pieces: [JSON.stringify({ tip: 'Stress the first syllable: KLOR-oh-fil.' })] }
    if (system.includes('You turn what a learner gives you')) return { pieces: inPieces(JSON.stringify(PROPOSAL)) }
    if (system.includes('You classify one lesson')) return { pieces: [JSON.stringify({ archetype: 'conceptual' })] }
    if (system.includes('You read one thing a university student received')) return { pieces: [JSON.stringify({ facts: over.facts?.() ?? [] })] }
    if (system.includes('higher_order') || system.includes('one question that asks more')) return { pieces: [JSON.stringify({ assessments: [] })] }
    if (user.includes('ARCHETYPE:')) return { pieces: inPieces(JSON.stringify(LESSON), 60) }
    if (system.includes('You are BiliMind')) return { pieces: inPieces('A short answer.') }
    return { pieces: ['Ok.'] }
  }
}

const defaultRoutes = (): FakeRoutes => ({
  speech: () => ({ audio: MP3, contentType: 'audio/mpeg' }),
  transcription: ({ fields, file }) => ({ json: { text: file ? `heard ${file.name} (${file.bytes.length} bytes) in ${fields.language ?? 'auto'}` : 'heard nothing' } }),
  image: () => ({ json: { data: [{ b64_json: IMAGE_B64 }] } }),
})

async function start(over: Overrides = {}, options: { routes?: FakeRoutes; preset?: boolean } = {}) {
  const provider = await fakeProvider(replyFor(over), options.routes ?? defaultRoutes())
  providers.push(provider)
  const h = await startHost({ providerBaseUrl: provider.url })
  running.push(h)
  const token = await login(h.base)
  const cred = options.preset
    ? await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: KEY } })
    : await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'custom', base_url: provider.url, models: { fast: 'vision-llm', smart: 'vision-llm' }, key: CUSTOM_KEY } })
  expect(cred.status).toBe(201)
  const api = (method: string, path: string, body?: unknown) => call(h.base, method, path, { token, body })
  return { h, token, provider, api }
}

function seedIllustration(h: Running): { courseId: number; nodeId: number; blockId: number; cardsId: number } {
  const store = h.host.api.store
  return store.tx(() => {
    const course = store.add('course', null, { title: 'Biology', language: 'en', allows_code: false, status: 'ready', settings: {} })
    const node = store.add('node', course.id, {
      course_id: course.id, key: 'cells', title: 'Cells', summary: 'Plant cells', concept_key: 'cells', status: 'ready', layer: 0, position: 0, track: 'core', estimated_minutes: 20,
      progress: { state: 'available', time_spent_seconds: 0, completed_at: null, last_seen_at: null },
    })
    const block = store.add('block', node.id, {
      node_id: node.id, position: 0, type: 'illustration', source_material_ids: null,
      payload: { subject: 'A plant cell cross-section', alt_text: 'A plant cell with wall, chloroplasts and vacuole.', intent: 'depiction', caption: 'Plant cell', points: [{ x_pct: 20, y_pct: 30, label: 'Cell wall', detail: 'Rigid outer layer' }] },
    })
    const cards = store.add('block', node.id, { node_id: node.id, position: 1, type: 'explainer', source_material_ids: null, payload: { markdown: 'A cell.' } })
    return { courseId: course.id, nodeId: node.id, blockId: block.id, cardsId: cards.id }
  })
}

// ============================================================ 1. capability switches

describe('capabilities: defaults, switches and structured reasons', () => {
  it('reports each capability with its default state: custom service reads images, TTS/STT/image generation off', async () => {
    const { api } = await start()
    const res = await api('GET', '/api/capabilities')
    expect(res.status).toBe(200)
    const caps = res.json.data.capabilities
    expect(res.json.data.provider).toMatchObject({ active: 'custom', configured: true })
    expect(caps.vision).toMatchObject({ enabled: true, configured: true, status: 'ready', editable: true })
    expect(caps.vision.model).toBe('vision-llm')
    expect(caps.tts).toMatchObject({ enabled: false, configured: true, status: 'disabled', reason: 'disabled' })
    expect(caps.stt).toMatchObject({ enabled: false, status: 'disabled' })
    expect(caps.image_generation).toMatchObject({ enabled: false, status: 'disabled', config: { price_usd: IMAGE_PRICE } })
    expect(caps.research).toMatchObject({ status: 'unavailable', reason: 'not_supported', editable: false })
  })

  it('a text-only preset reports vision as not configured until it is switched on; no key reports not_configured', async () => {
    const preset = await start({}, { preset: true })
    const before = (await preset.api('GET', '/api/capabilities')).json.data.capabilities
    expect(before.vision).toMatchObject({ enabled: false, configured: true, status: 'not_configured', reason: 'text_only_provider' })
    expect(before.vision.message).toMatch(/vision-capable|text-only/i)
    const on = await preset.api('PUT', '/api/capabilities', { vision: { enabled: true, model: 'vision-llm' } })
    expect(on.status).toBe(200)
    expect(on.json.data.capabilities.vision).toMatchObject({ enabled: true, status: 'ready', model: 'vision-llm' })

    const bare = await startHost()
    running.push(bare)
    const token = await login(bare.base)
    const none = await call(bare.base, 'GET', '/api/capabilities', { token })
    expect(none.json.data.capabilities.tts).toMatchObject({ enabled: false, configured: false, status: 'not_configured', reason: 'no_provider' })
    expect(none.json.data.capabilities.vision).toMatchObject({ status: 'not_configured', reason: 'no_provider' })
  })

  it('validates PUT /api/capabilities and persists the switches', async () => {
    const { api } = await start()
    const bad = await api('PUT', '/api/capabilities', { tts: { enabled: 'yes' }, image_generation: { size: 'huge' } })
    expect(bad.status).toBe(422)
    expect(bad.json.errors['tts.enabled']).toBeTruthy()
    expect(bad.json.errors['image_generation.size']).toBeTruthy()

    const ok = await api('PUT', '/api/capabilities', { tts: { enabled: true, voice: 'nova' }, stt: { enabled: true, language: 'en' } })
    expect(ok.status).toBe(200)
    expect(ok.json.data.capabilities.tts).toMatchObject({ enabled: true, status: 'ready', config: { model: 'tts-1', voice: 'nova' } })
    expect(ok.json.data.capabilities.stt).toMatchObject({ enabled: true, status: 'ready', config: { model: 'whisper-1', language: 'en' } })
    const again = await api('GET', '/api/capabilities')
    expect(again.json.data.capabilities.tts.enabled).toBe(true)
  })
})

// ============================================================ 2. TTS

describe('TTS: /audio/tts, /audio/voices, cached clips', () => {
  it('answers 503 capability_not_configured with a reason and a switch target until TTS is enabled', async () => {
    const { api, provider } = await start()
    const voices = await api('GET', '/api/audio/voices')
    expect(voices.status).toBe(503)
    expect(voices.json).toMatchObject({ code: 'capability_not_configured', capability: 'tts', reason: 'disabled', retryable: false })
    expect(voices.json.switch.route).toBe('/app/settings?section=keys')
    const tts = await api('POST', '/api/audio/tts', { text: 'Hello there.' })
    expect(tts.status).toBe(503)
    expect(tts.json.code).toBe('capability_not_configured')
    expect(tts.json.message).toMatch(/turned off|not configured|No AI service/i)
    expect(provider.requests.filter((r) => r.path === '/audio/speech')).toHaveLength(0)
  })

  it('synthesises once, caches the audio under files/, and serves it with content-type audio/mpeg', async () => {
    const { api, provider, h } = await start()
    await api('PUT', '/api/capabilities', { tts: { enabled: true } })
    const voices = await api('GET', '/api/audio/voices')
    expect(voices.status).toBe(200)
    expect(voices.json.voices.map((v: any) => v.value)).toContain('alloy')

    const first = await api('POST', '/api/audio/tts', { text: 'Chloroplasts capture light.', language: 'en' })
    expect(first.status).toBe(200)
    expect(first.json.data.cached).toBe(false)
    expect(first.json.data.url).toMatch(/\/api\/audio\/clips\/[a-f0-9]{64}\.mp3$/)
    expect(first.json.data.seconds).toBeGreaterThan(0)
    expect(first.json.data.voice).toBe('alloy')
    const speechCalls = provider.requests.filter((r) => r.path === '/audio/speech')
    expect(speechCalls).toHaveLength(1)
    expect(speechCalls[0]!.body).toMatchObject({ model: 'tts-1', input: 'Chloroplasts capture light.', voice: 'alloy' })
    expect(speechCalls[0]!.authorization).toBe(`Bearer ${CUSTOM_KEY}`)

    const clip = await fetch(`${h.base}${first.json.data.url}`, { headers: { authorization: `Bearer ${await login(h.base)}` } })
    expect(clip.status).toBe(200)
    expect(clip.headers.get('content-type')).toBe('audio/mpeg')
    expect(Buffer.from(await clip.arrayBuffer()).equals(MP3)).toBe(true)

    // A media tag cannot send a Bearer header: the session cookie is accepted for the clip route on the web host.
    const cookieName = ['bilimind', 'token'].join('_')
    const cookieClip = await fetch(`${h.base}${first.json.data.url}`, { headers: { cookie: `${cookieName}=${await login(h.base)}` } })
    expect(cookieClip.status).toBe(200)
    expect(cookieClip.headers.get('content-type')).toBe('audio/mpeg')

    // The same text + voice is served from the cache: no second provider call, cached flag true.
    const second = await api('POST', '/api/audio/tts', { text: 'Chloroplasts capture light.', language: 'en' })
    expect(second.json.data).toMatchObject({ cached: true, url: first.json.data.url, voice: 'alloy' })
    expect(provider.requests.filter((r) => r.path === '/audio/speech')).toHaveLength(1)

    // A different voice is a different clip.
    const other = await api('POST', '/api/audio/tts', { text: 'Chloroplasts capture light.', voice: 'nova' })
    expect(other.json.data.cached).toBe(false)
    expect(provider.requests.filter((r) => r.path === '/audio/speech')).toHaveLength(2)
    expect(provider.requests.filter((r) => r.path === '/audio/speech')[1]!.body.voice).toBe('nova')
  })

  it('reads a whole lesson by node_id, validates input, and maps upstream failures', async () => {
    let mode: 'ok' | 'notfound' | 'unauth' = 'ok'
    const routes: FakeRoutes = {
      speech: () => {
        if (mode === 'notfound') return { status: 404, error: 'not found' }
        if (mode === 'unauth') return { status: 401, error: 'bad key' }
        return { audio: MP3, contentType: 'audio/mpeg' }
      },
    }
    const { api, provider, h } = await start({}, { routes })
    await api('PUT', '/api/capabilities', { tts: { enabled: true } })
    const { nodeId } = seedIllustration(h)
    const spoken = await api('POST', '/api/audio/tts', { node_id: nodeId })
    expect(spoken.status).toBe(200)
    const input = provider.requests.find((r) => r.path === '/audio/speech')!.body.input as string
    expect(input).toContain('A plant cell cross-section')
    expect(input).toContain('A cell.')

    const missing = await api('POST', '/api/audio/tts', {})
    expect(missing.status).toBe(422)
    expect(missing.json.errors.text).toBeTruthy()
    expect((await api('POST', '/api/audio/tts', { node_id: 99999 })).status).toBe(404)
    expect((await api('POST', '/api/audio/tts', { text: 'x', voice: 'bad voice!' })).status).toBe(422)

    mode = 'notfound'
    const unsupported = await api('POST', '/api/audio/tts', { text: 'One more line.' })
    expect(unsupported.status).toBe(502)
    expect(unsupported.json).toMatchObject({ code: 'upstream_error', capability: 'tts', category: 'unsupported_capability', retryable: false })
    expect(unsupported.json.message).toMatch(/speech synthesis/i)

    mode = 'unauth'
    const auth = await api('POST', '/api/audio/tts', { text: 'Another line.' })
    expect(auth.status).toBe(502)
    expect(auth.json).toMatchObject({ category: 'auth', retryable: false })
  })
})

// ============================================================ 3. STT + coach + dialogue

describe('speech: transcribe, coach and role-play dialogue', () => {
  const audioForm = (bytes: Buffer, name = 'speech.webm', language?: string) => {
    const form = new FormData()
    form.set('audio', new File([new Uint8Array(bytes)], name, { type: 'audio/webm' }))
    if (language) form.set('language', language)
    return form
  }

  it('transcribe is 503 unconfigured; once enabled it forwards multipart to /audio/transcriptions and caches by content', async () => {
    const { api, provider, h, token } = await start()
    const off = await call(h.base, 'POST', '/api/speech/transcribe', { token, body: audioForm(Buffer.from('webm-bytes'), 'clip.webm', 'en') })
    expect(off.status).toBe(503)
    expect(off.json).toMatchObject({ code: 'capability_not_configured', capability: 'stt' })
    expect(provider.requests.filter((r) => r.path === '/audio/transcriptions')).toHaveLength(0)

    await api('PUT', '/api/capabilities', { stt: { enabled: true } })
    const first = await call(h.base, 'POST', '/api/speech/transcribe', { token, body: audioForm(Buffer.from('webm-bytes'), 'clip.webm', 'en') })
    expect(first.status).toBe(200)
    expect(first.json.data).toMatchObject({ text: 'heard clip.webm (10 bytes) in en', language: 'en', cached: false })
    const calls = provider.requests.filter((r) => r.path === '/audio/transcriptions')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.body.fields).toMatchObject({ model: 'whisper-1', language: 'en', response_format: 'json' })
    expect(calls[0]!.body.file).toMatchObject({ name: 'clip.webm' })

    const second = await call(h.base, 'POST', '/api/speech/transcribe', { token, body: audioForm(Buffer.from('webm-bytes'), 'clip.webm', 'en') })
    expect(second.json.data).toMatchObject({ cached: true, text: first.json.data.text })
    expect(provider.requests.filter((r) => r.path === '/audio/transcriptions')).toHaveLength(1)

    const empty = new FormData()
    empty.set('audio', new File([], 'empty.webm', { type: 'audio/webm' }))
    expect((await call(h.base, 'POST', '/api/speech/transcribe', { token, body: empty })).status).toBe(422)
    const noFile = await call(h.base, 'POST', '/api/speech/transcribe', { token, body: new FormData() })
    expect(noFile.status).toBe(422)
  })

  it('coach and dialogue use the text model and return their shapes; bad blocks 404', async () => {
    const { api, provider, h } = await start()
    const coach = await api('POST', '/api/speech/coach', { target: 'Chlorophyll', heard: 'chlorofeel', language: 'en' })
    expect(coach.status).toBe(200)
    expect(coach.json.data.tip).toMatch(/KLOR-oh-fil/)
    const coachCall = provider.requests.find((r) => String(r.body.messages?.[0]?.content).includes('pronunciation coach'))!
    expect(String(coachCall.body.messages.at(-1).content)).toContain('Chlorophyll')

    const { nodeId } = seedIllustration(h)
    const store = h.host.api.store
    const dialogueBlock = store.tx(() => store.add('block', nodeId, {
      node_id: nodeId, position: 2, type: 'dialogue', source_material_ids: null,
      payload: { scenario_markdown: 'You are ordering at a hawker stall.', language: 'ms', ai_role: 'vendor', learner_role: 'customer', goal: 'Order nasi lemak and ask the price.', opening_line: 'Nak makan apa?' },
    }))
    const reply = await api('POST', '/api/speech/dialogue', { node_id: nodeId, block_id: dialogueBlock.id, text: 'Saya nak nasi lemak', history: [{ role: 'assistant', content: 'Nak makan apa?' }] })
    expect(reply.status).toBe(200)
    expect(reply.json.data).toEqual({ reply: 'Saya nak nasi lemak, berapa harga?', correction: null, goal_met: false })
    const dialogueCall = provider.requests.find((r) => String(r.body.messages?.[0]?.content).includes('role-play partner'))!
    expect(String(dialogueCall.body.messages[0].content)).toContain('You are ordering at a hawker stall.')
    expect(String(dialogueCall.body.messages[0].content)).toContain('Order nasi lemak and ask the price.')
    expect(String(dialogueCall.body.messages.at(-1).content)).toContain('Partner: Nak makan apa?')
    expect(String(dialogueCall.body.messages.at(-1).content)).toContain('Learner: Saya nak nasi lemak')

    // A block that is not a dialogue, or does not exist, is a plain 404.
    expect((await api('POST', '/api/speech/dialogue', { block_id: 99999, text: 'Hi' })).status).toBe(404)
    expect((await api('POST', '/api/speech/dialogue', { block_id: 1, text: '' })).status).toBe(422)

    // No AI key at all: a structured 503 that names the missing text model.
    const bare = await startHost()
    running.push(bare)
    const token = await login(bare.base)
    const noKey = await call(bare.base, 'POST', '/api/speech/coach', { token, body: { target: 'a', heard: 'b' } })
    expect(noKey.status).toBe(503)
    expect(noKey.json).toMatchObject({ code: 'capability_not_configured', capability: 'ai_text', reason: 'no_provider' })
    expect(noKey.json.switch.route).toBe('/app/settings?section=keys')
  })
})

// ============================================================ 4. illustrations

describe('illustrations: trigger state machine, files, ledger, cap and retry', () => {
  it('is unavailable/disabled without spending when image generation is off; non-illustration blocks 404', async () => {
    const { api, provider, h } = await start()
    const { blockId, cardsId } = seedIllustration(h)
    const off = await api('POST', `/api/blocks/${blockId}/illustration`)
    expect(off.status).toBe(200)
    expect(off.json).toMatchObject({ state: 'unavailable', reason: 'disabled' })
    expect(off.json.message).toMatch(/Image generation/i)
    expect(off.json.allowance).toMatchObject({ course_used: 0, course_limit: null, month_used: 0, week_spend_usd: 0, using_own_key: true })
    expect(provider.requests.filter((r) => r.path === '/images/generations')).toHaveLength(0)
    expect((await api('POST', `/api/blocks/${cardsId}/illustration`)).status).toBe(404)
    expect((await api('POST', '/api/blocks/99999/illustration')).status).toBe(404)
  })

  it('generates, stores under files/, hydrates the block, writes the ledger and draws once', async () => {
    const { api, provider, h } = await start()
    await api('PUT', '/api/capabilities', { image_generation: { enabled: true } })
    const { blockId, nodeId } = seedIllustration(h)
    const started = await api('POST', `/api/blocks/${blockId}/illustration`)
    expect(started.status).toBe(200)
    expect(started.json).toMatchObject({ state: 'generating', retry_after: 3 })
    expect(started.json.allowance).toMatchObject({ course_used: 0 })

    let polled = started.json
    await expect.poll(async () => {
      polled = (await api('POST', `/api/blocks/${blockId}/illustration`)).json
      return polled.state
    }, { timeout: 8000 }).toBe('ready')
    expect(polled).toMatchObject({ state: 'ready', width: 1024, height: 1024 })
    expect(polled.url).toMatch(new RegExp(`/api/illustration-files/${blockId}\\.png$`))
    expect(polled.allowance).toMatchObject({ course_used: 1, month_used: 1 })
    expect(polled.allowance.week_spend_usd).toBeCloseTo(IMAGE_PRICE, 4)

    const imageCalls = provider.requests.filter((r) => r.path === '/images/generations')
    expect(imageCalls).toHaveLength(1)
    expect(imageCalls[0]!.body).toMatchObject({ model: 'gpt-image-1', size: '1024x1024', n: 1 })
    expect(imageCalls[0]!.body.prompt).toContain('NO text')
    expect(imageCalls[0]!.body.prompt).toContain('A plant cell cross-section')

    // The picture is served as image/png and the block read hydrates payload.image.
    const img = await fetch(`${h.base}${polled.url}`, { headers: { authorization: `Bearer ${await login(h.base)}` } })
    expect(img.status).toBe(200)
    expect(img.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await img.arrayBuffer()).equals(IMAGE)).toBe(true)
    const node = await api('GET', `/api/nodes/${nodeId}`)
    const block = node.json.data.blocks.find((b: any) => b.id === blockId)
    expect(block.payload.image).toMatchObject({ state: 'ready', width: 1024, height: 1024 })
    expect(block.payload.image.url).toContain(`/api/illustration-files/${blockId}.png`)

    // Asking again is a ready answer with no second provider call.
    const again = await api('POST', `/api/blocks/${blockId}/illustration`)
    expect(again.json).toMatchObject({ state: 'ready' })
    expect(provider.requests.filter((r) => r.path === '/images/generations')).toHaveLength(1)

    // The cost is in the shared ledger and the spending view.
    const ledger = readFileSync(join(h.dataDir, 'config', 'ledger.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    const entry = ledger.find((e) => e.cmd === 'illustration')
    expect(entry).toMatchObject({ provider: 'custom', model: 'gpt-image-1', cached: false })
    expect(entry.cost_usd).toBeCloseTo(IMAGE_PRICE, 6)
    const spending = await api('GET', '/api/companion/spending')
    expect(spending.json.data.recent[0].what).toBe('Drawing an illustration')
  })

  it('enforces the daily spending cap, reports failure honestly, and lets Try again succeed', async () => {
    let mode: 'fail' | 'ok' = 'fail'
    const routes: FakeRoutes = { image: () => (mode === 'fail' ? { status: 500, error: 'boom' } : { json: { data: [{ b64_json: IMAGE_B64 }] } }) }
    const { api, h } = await start({}, { routes })
    await api('PUT', '/api/capabilities', { image_generation: { enabled: true } })
    const { blockId } = seedIllustration(h)

    await api('POST', `/api/blocks/${blockId}/illustration`)
    let polled: any = null
    await expect.poll(async () => {
      polled = (await api('POST', `/api/blocks/${blockId}/illustration`)).json
      return polled.state
    }, { timeout: 8000 }).toBe('unavailable')
    expect(polled).toMatchObject({ state: 'unavailable', reason: 'generation_failed' })
    expect(polled.message).toMatch(/image generation|problem|did not/i)
    // A fresh POST is the owner's "Try again": the provider is healthy now, so it draws.
    mode = 'ok'
    const retry = await api('POST', `/api/blocks/${blockId}/illustration`)
    expect(retry.json.state).toBe('generating')
    await expect.poll(async () => (await api('POST', `/api/blocks/${blockId}/illustration`)).json.state, { timeout: 8000 }).toBe('ready')

    // A second block under a daily cap below the price is refused before any provider call.
    const store = h.host.api.store
    const block2 = store.tx(() => store.add('block', store.rec('block', blockId)!.node_id, {
      node_id: store.rec('block', blockId)!.node_id, position: 9, type: 'illustration', source_material_ids: null,
      payload: { subject: 'A chloroplast close-up', alt_text: 'A chloroplast with stacked thylakoids.', intent: 'depiction' },
    }))
    await api('PUT', '/api/companion/spending/caps', { run_usd: 1, day_usd: 0.01 })
    const capped = await api('POST', `/api/blocks/${block2.id}/illustration`)
    expect(capped.json).toMatchObject({ state: 'unavailable', reason: 'plan_cap' })
    // The message names the limit and the amount already spent the right way round (D-3).
    expect(capped.json.message).toContain('limit is $0.01')
    expect(capped.json.message).toContain('$0.0387 is already spent today')
    expect(capped.json.message).toContain('this picture costs $0.0387')
    expect(capped.json.message).toMatch(/spending limit/i)
  })

  it('reports no_subject for an illustration without one', async () => {
    const { api, h } = await start()
    await api('PUT', '/api/capabilities', { image_generation: { enabled: true } })
    const store = h.host.api.store
    const block = store.tx(() => {
      const course = store.add('course', null, { title: 'C', language: 'en', status: 'ready', settings: {} })
      const node = store.add('node', course.id, { course_id: course.id, key: 'k', title: 'K', status: 'ready', layer: 0, position: 0, track: 'core', estimated_minutes: 10 })
      return store.add('block', node.id, { node_id: node.id, position: 0, type: 'illustration', source_material_ids: null, payload: { alt_text: 'Only text.' } })
    })
    const res = await api('POST', `/api/blocks/${block.id}/illustration`)
    expect(res.json).toMatchObject({ state: 'unavailable', reason: 'no_subject' })
  })
})

// ============================================================ 5. vision

describe('vision: timetable photos, photo materials and chat gating', () => {
  const FACT = { type: 'deadline.create', course_code: 'CSC2103', course_title: 'Data Structures', kind: 'final', title: 'Final exam', when: { day: 14, month: 12, year: 2026, time: '09:00' }, location: 'Hall B', evidence: 'CSC2103 Data Structures 14/12/2026 09:00 Hall B' }

  it('a text-only preset refuses a timetable photo with a structured reason; a custom vision service reads it', async () => {
    // Text-only preset: unchanged refusal, now structured.
    const preset = await start({ facts: () => [FACT] }, { preset: true })
    const form = new FormData()
    form.set('file', new File([new Uint8Array(PNG)], 'timetable.png', { type: 'image/png' }))
    const refused = await call(preset.h.base, 'POST', '/api/companion/ingest/file', { token: preset.token, body: form })
    expect(refused.status).toBe(422)
    expect(refused.json).toMatchObject({ code: 'capability_not_configured', capability: 'vision', reason: 'photo_reading_off' })
    expect(refused.json.message).toMatch(/vision model/i)
    expect(preset.provider.requests).toHaveLength(0)

    // Custom (vision-capable) service: the photo is sent as an image_url part and the facts land as signals.
    const { api, provider, h } = await start({ facts: () => [FACT] })
    expect((await api('POST', '/api/companion/subjects', { title: 'Data Structures', code: 'CSC2103' })).status).toBe(201)
    const form2 = new FormData()
    form2.set('file', new File([new Uint8Array(PNG)], 'timetable.png', { type: 'image/png' }))
    const read = await api('POST', '/api/companion/ingest/file', form2)
    expect(read.status).toBe(200)
    expect(read.json.data).toHaveLength(1)
    expect(read.json.data[0]).toMatchObject({ channel: 'photo', confidence: 'own' })
    expect(read.json.data[0].facts[0]).toMatchObject({ type: 'deadline.create', evidence: FACT.evidence })
    expect(read.json.data[0].facts[0].payload).toMatchObject({ kind: 'final', title: 'Final exam', location: 'Hall B' })
    expect(read.json.data[0].facts[0].payload.due_at).toContain('2026-12-14T')

    const visionCall = provider.requests.find((r) => String(r.body.messages?.[0]?.content).includes('You read one thing a university student received'))!
    expect(String(visionCall.body.messages[0].content)).toContain('PHOTO OF A TIMETABLE')
    const content = visionCall.body.messages.at(-1).content
    expect(Array.isArray(content)).toBe(true)
    expect(content[0]).toMatchObject({ type: 'text' })
    expect(content[1]).toEqual({ type: 'image_url', image_url: { url: `data:image/png;base64,${PNG.toString('base64')}` } })
  })

  it('reads a photographed material when proposing a course from it', async () => {
    const { api, provider, h } = await start({ describe: 'Slide: the light reactions happen in the thylakoid membrane.' })
    const form = new FormData()
    form.set('file', new File([new Uint8Array(PNG)], 'slide.png', { type: 'image/png' }))
    const uploaded = await api('POST', '/api/companion/items/upload', form)
    expect(uploaded.status).toBe(201)
    expect(uploaded.json.data.kind).toBe('photo')
    const proposed = await api('POST', '/api/companion/courses/propose', { item_ids: [uploaded.json.data.id] })
    expect(proposed.status).toBe(200)
    expect(proposed.json.data.sources.find((s: any) => s.item_id === uploaded.json.data.id)).toMatchObject({ read: true })
    const describeCall = provider.requests.find((r) => String(r.body.messages?.[0]?.content).includes('You read one image for a student'))!
    expect(describeCall.body.messages.at(-1).content[1]).toMatchObject({ type: 'image_url' })
    const proposeCall = provider.requests.find((r) => String(r.body.messages?.[0]?.content).includes('You turn what a learner gives you'))!
    expect(String(proposeCall.body.messages.at(-1).content)).toContain('thylakoid membrane')
  })

  it('chat sends an image to the model; switching vision off blocks it before any call with unsupported_capability', async () => {
    const { api, provider, h } = await start()
    const upload = new FormData()
    upload.set('file', new File([new Uint8Array(PNG)], 'diagram.png', { type: 'image/png' }))
    const item = await api('POST', '/api/companion/items/upload', upload)
    const askOnce = async () => {
      const res = await fetch(`${h.base}/api/companion/ask`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${await login(h.base)}` },
        body: JSON.stringify({ message: 'What is in this picture?', attachments: [{ kind: 'file', item_id: item.json.data.id, label: 'diagram.png' }] }),
      })
      return parseEvents(await res.text())
    }
    const events = await askOnce()
    expect(events.find((e) => e.event === 'done')).toBeTruthy()
    const chatCall = provider.requests.find((r) => r.body.messages?.at(-1)?.content?.[1]?.type === 'image_url')!
    expect(chatCall.body.messages.at(-1).content[1].image_url.url).toBe(`data:image/png;base64,${PNG.toString('base64')}`)

    await api('PUT', '/api/capabilities', { vision: { enabled: false } })
    const before = provider.requests.length
    const offline = await askOnce()
    const error = offline.find((e) => e.event === 'error')!.data
    expect(error).toMatchObject({ category: 'unsupported_capability', capability: 'image', capabilities: ['image'], retryable: true })
    expect(error.switch).toMatchObject({ route: '/app/settings?section=keys' })
    expect(error.message).toMatch(/turned off|vision|image/i)
    expect(provider.requests.length).toBe(before)
  })
})

// ============================================================ 6. block types

describe('block types: exam and illustration enabled in the web build; voice blocks follow capabilities', () => {
  it('enables exam and illustration without changing the desktop baseline', () => {
    expect(enabledBlockTypes()).toEqual(expect.arrayContaining(['exam', 'illustration']))
    expect(isEnabledType('exam')).toBe(true)
    expect(isEnabledType('illustration')).toBe(true)
    expect(isEnabledType('annotated_media')).toBe(false)
    expect(isEnabledType('video')).toBe(false)
    expect(isEnabledType('resource')).toBe(false)
  })

  async function seedNode(h: Running, key: string) {
    const store = h.host.api.store
    return store.tx(() => {
      const course = store.add('course', null, { title: 'Biology', topic: 'Biology', language: 'en', allows_code: false, status: 'outlined', settings: {} })
      const node = store.add('node', course.id, {
        course_id: course.id, key, title: 'Photosynthesis', summary: 'How light becomes sugar.', concept_key: 'photosynthesis', status: 'stub', layer: 0, position: 0, track: 'core', estimated_minutes: 20,
      })
      return { courseId: course.id, nodeId: node.id }
    })
  }

  async function expand(api: (m: string, p: string, b?: unknown) => Promise<any>, h: Running, seeded: { courseId: number; nodeId: number }) {
    const res = await api('POST', `/api/courses/${seeded.courseId}/expand`, { node_ids: [seeded.nodeId] })
    expect(res.status).toBe(202)
    await h.host.api.settled()
    return (await api('GET', `/api/nodes/${seeded.nodeId}`)).json.data as { status: string; blocks: any[]; assessments: any[] }
  }

  it('writes exam and illustration blocks with valid payloads and assessments', async () => {
    const { api, h } = await start()
    const node = await expand(api, h, await seedNode(h, 'light'))
    expect(node.status).toBe('ready')
    const exam = node.blocks.find((b) => b.type === 'exam')
    expect(exam).toBeTruthy()
    expect(exam.payload).toMatchObject({ intro: 'Check what stuck.', time_limit_minutes: 20 })
    expect(exam.payload.assessment_ids).toHaveLength(1)
    expect(node.assessments.find((a: any) => a.block_id === exam.id)).toMatchObject({ kind: 'mcq', prompt: 'Which organelle captures light energy?' })
    const illustration = node.blocks.find((b) => b.type === 'illustration')
    expect(illustration.payload).toMatchObject({ subject: 'A labelled cross-section of a plant cell', intent: 'depiction' })
    expect(illustration.payload.points[0]).toMatchObject({ label: 'Cell wall' })
    // TTS/STT are off: no voice block is generated (no dead audio or speaking blocks).
    expect(node.blocks.map((b) => b.type)).not.toContain('audio')
    expect(node.blocks.map((b) => b.type)).not.toContain('speaking')
    expect(node.blocks.map((b) => b.type)).not.toContain('dialogue')
  })

  it('a text-only preset never reports TTS/STT/image generation ready, even switched on, and writes no voice blocks', async () => {
    const { api, h, token } = await start({}, { preset: true })
    const before = (await api('GET', '/api/capabilities')).json.data.capabilities
    for (const id of ['tts', 'stt', 'image_generation'] as const) expect(before[id]).toMatchObject({ enabled: false, status: 'disabled', reason: 'disabled' })
    const on = await api('PUT', '/api/capabilities', { tts: { enabled: true }, stt: { enabled: true }, image_generation: { enabled: true } })
    expect(on.status).toBe(200)
    for (const id of ['tts', 'stt', 'image_generation'] as const) {
      const cap = on.json.data.capabilities[id]
      expect(cap).toMatchObject({ enabled: false, configured: true, status: 'not_configured', reason: 'text_only_provider', model: null })
      expect(cap.message).toMatch(/text-only/i)
    }
    const voices = await api('GET', '/api/audio/voices')
    expect(voices.status).toBe(503)
    expect(voices.json).toMatchObject({ code: 'capability_not_configured', capability: 'tts', reason: 'text_only_provider', retryable: false })
    const tts = await api('POST', '/api/audio/tts', { text: 'Read this aloud.' })
    expect(tts.status).toBe(503)
    expect(tts.json).toMatchObject({ capability: 'tts', reason: 'text_only_provider' })
    const form = new FormData()
    form.set('audio', new File([new Uint8Array(Buffer.from('webm-bytes'))], 'clip.webm', { type: 'audio/webm' }))
    const trans = await call(h.base, 'POST', '/api/speech/transcribe', { token, body: form })
    expect(trans.status).toBe(503)
    expect(trans.json).toMatchObject({ code: 'capability_not_configured', capability: 'stt', reason: 'text_only_provider' })
    const { blockId } = seedIllustration(h)
    const draw = await api('POST', `/api/blocks/${blockId}/illustration`)
    expect(draw.status).toBe(200)
    expect(draw.json).toMatchObject({ state: 'unavailable', reason: 'disabled' })
    expect(draw.json.message).toMatch(/text-only/i)
    // The writer follows the same gate: no audio/speaking/dialogue block is emitted for a text-only service.
    const node = await expand(api, h, await seedNode(h, 'light'))
    expect(node.blocks.map((b) => b.type)).not.toContain('audio')
    expect(node.blocks.map((b) => b.type)).not.toContain('speaking')
    expect(node.blocks.map((b) => b.type)).not.toContain('dialogue')
  })

  it('generates audio/dialogue once TTS is configured and speaking only when STT is too', async () => {
    const { api, h } = await start()
    await api('PUT', '/api/capabilities', { tts: { enabled: true } })
    const ttsOnly = await expand(api, h, await seedNode(h, 'light'))
    expect(ttsOnly.blocks.map((b) => b.type)).toEqual(expect.arrayContaining(['audio', 'dialogue']))
    expect(ttsOnly.blocks.map((b) => b.type)).not.toContain('speaking')

    await api('PUT', '/api/capabilities', { stt: { enabled: true } })
    const both = await expand(api, h, await seedNode(h, 'light-2'))
    expect(both.blocks.map((b) => b.type)).toEqual(expect.arrayContaining(['audio', 'speaking', 'dialogue']))
    const speaking = both.blocks.find((b) => b.type === 'speaking')
    expect(speaking.payload.items).toHaveLength(2)
  })
})
