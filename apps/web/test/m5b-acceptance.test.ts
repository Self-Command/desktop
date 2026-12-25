// M5 acceptance B (DEV-121) on the self-hosted web host — API-level guards for the hosted-only capabilities
// (AC-CRT-13, AC-AI-12/14/15/16, AC-HOST-07..11) plus the data lifecycle, cross-device consistency and long-running
// operations (AC-DATA-01/02/05, AC-HOST-01).
// Every request goes through the real web host (createWebHost -> createApi -> SQLite store) against a local
// OpenAI-compatible fake provider: no external calls, no spend. Browser-level checks live in e2e-m5b.mjs.
//
// Round 2 (DEV-121 on main a7f6c57, after DEV-123): the nine `it.fails` guards from round 1 are promoted to plain
// `it` against the DEV-123 contract v1 — capability switches, /api/audio/*, /api/speech/*, /api/blocks/:id/illustration,
// vision reads, and exam + illustration enabled at runtime by the web host. No `it.fails` guards remain here.
// Round 3 / final (main 50f28c2b, after DEV-124 + DEV-125): adds the AC-AI-15 transcript persistence/search/re-transcribe
// chain and the AC-HOST-11 share-link lifecycle (public card, rotate, revoke, single-user join refusal).
import { createRequire } from 'node:module'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { DISABLED_TYPES, ENABLED_TYPES, disabledBlockTypes, enabledBlockTypes, isEnabledType } from '@bilimind/core'
import { NEEDS_VOICE } from '../../companion/merged/shell/src/api/lessons/writer.ts'
import { SCHEMA_VERSION } from '../../companion/merged/shell/src/api/store.ts'
import { fakeProvider, inPieces, type FakeReply, type FakeRoutes } from '../../companion/test/fake-provider.ts'
import { call, KEY, login, parseEvents, PNG, startHost, type Running } from './helpers.ts'

const here = dirname(fileURLToPath(import.meta.url))
const Y = createRequire(join(here, '..', '..', 'companion', 'package.json'))('yjs') as any

const running: Running[] = []
const providers: { close(): Promise<unknown> }[] = []
afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
  while (providers.length) await providers.pop()!.close()
}, 30_000)

const api = (h: Running, token: string, method: string, path: string, body?: unknown) => call(h.base, method, path, { token, body })
const uuid = () => crypto.randomUUID()
const wire = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, '+00:00')
const mb = (bytes: Uint8Array) => `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`

const PROPOSAL = {
  title: 'M5 Course', kind: 'self', summary: 'A course for the M5 acceptance run.',
  finish: { kind: 'none', label: null, date: null }, minutes_per_week: 90,
  units: [{ title: 'Unit 1', topics: [{ title: 'Topic A', summary: 'About topic A.' }, { title: 'Topic B', summary: 'About topic B.' }] }],
  deadlines: [],
}

const MANDATORY = [
  { type: 'explainer', payload: { markdown: 'Essere pairs with verbs of motion.' } },
  { type: 'diagram', payload: { format: 'mermaid', source: 'flowchart TD\n  A[Verb] --> B[Essere]', caption: 'Which helper', alt_text: 'A verb splits into essere or avere' } },
  { type: 'analogy', payload: { markdown: 'Essere is a mirror.', breaks_down_when: 'Avere verbs do not mirror.' } },
]

const QUIZ = {
  type: 'quiz', payload: { intro: 'Check it.' }, assessments: [
    { kind: 'mcq', prompt: 'Which helper does andare take?', bloom: 'apply', grader: 'deterministic', options: [{ id: 'a', text: 'avere' }, { id: 'b', text: 'essere' }], answer_key: { correct_option_ids: ['b'] }, max_score: 100, explanation: 'Andare is a motion verb, so it takes essere.' },
  ],
}

const LESSON = { blocks: [...MANDATORY, QUIZ] }

// The eight hosted-only block types of AC-CRT-13, each with a payload the schema accepts when it is enabled.
const HOSTED_EIGHT = [
  { type: 'audio', payload: { script_markdown: 'Listen to this passage.', duration_estimate_s: 12, language: 'en' } },
  { type: 'speaking', payload: { intro_markdown: 'Say each phrase.', language: 'en', items: [{ text: 'Good morning' }, { text: 'Thank you' }] } },
  { type: 'dialogue', payload: { scenario_markdown: 'Order a coffee.', language: 'en', ai_role: 'barista', learner_role: 'customer', goal: 'Order a coffee', opening_line: 'What can I get you?' } },
  { type: 'illustration', payload: { subject: 'a verb splitting in two', alt_text: 'A verb splits into essere and avere.', intent: 'depiction' } },
  { type: 'annotated_media', payload: { media: { resource_id: 1, title: 'Helper verbs', url: 'https://example.org/helpers.png', kind: 'image', provider: 'local', provider_id: null, embeddable: false, domain: 'example.org', duration_s: null, duration_label: null, language: 'en', license: null, attribution: null, thumbnail: null }, alt_text: 'A labelled diagram of helper verbs.', hotspots: [{ x_pct: 20, y_pct: 30, label: 'Essere', detail: 'Motion verbs.' }] } },
  { type: 'video', payload: { items: [{ resource_id: 2, title: 'Passato prossimo', url: 'https://example.org/watch?v=1', kind: 'video', provider: 'youtube', provider_id: 'abc123', embeddable: true, domain: 'example.org', duration_s: 180, duration_label: '3:00', language: 'en', license: null, attribution: null, thumbnail: null }] } },
  { type: 'resource', payload: { items: [{ resource_id: 3, title: 'Italian grammar reference', url: 'https://example.org/grammar', kind: 'article', provider: 'web', provider_id: null, embeddable: false, domain: 'example.org', duration_s: null, duration_label: null, language: 'en', license: null, attribution: null, thumbnail: null }], note: 'Read after the lesson.' } },
  { type: 'exam', payload: { intro: 'Midterm check.', time_limit_minutes: 20, assessment_ids: [] } },
]
const HOSTED_EIGHT_TYPES = HOSTED_EIGHT.map((b) => b.type)

const LESSON_WITH_HOSTED = { blocks: [...MANDATORY, ...HOSTED_EIGHT] }
// The three voice types are inside the schema enum (audio/speaking/dialogue); the other five are not.
const LESSON_WITH_VOICE = { blocks: [...MANDATORY, ...HOSTED_EIGHT.filter((b) => ['audio', 'speaking', 'dialogue'].includes(b.type))] }

const CUSTOM_KEY = 'self-hosted-test-key'
const IMAGE_PRICE = 0.0387

/** A minimal but real-looking PNG: signature + IHDR, which is all the size reader and magic sniff need. */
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
/** An mp3 with an ID3v2 header and one MPEG-1 Layer III frame header. */
const MP3 = Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]), Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(1606)])

const EXAM_BLOCK = {
  type: 'exam', payload: { intro: 'Midterm check.', time_limit_minutes: 20 },
  assessments: [{ kind: 'mcq', prompt: 'Which helper does andare take?', bloom: 'apply', grader: 'deterministic', options: [{ id: 'a', text: 'avere' }, { id: 'b', text: 'essere' }], answer_key: { correct_option_ids: ['b'] }, max_score: 100 }],
}
const LESSON_WITH_EXAM = { blocks: [...MANDATORY, EXAM_BLOCK] }
const VOICE_AND_ILLUSTRATION_TYPES = ['audio', 'speaking', 'dialogue', 'illustration']
// The audio normaliser requires a script of at least 20 words.
const LONG_AUDIO_SCRIPT = 'Essere pairs with verbs of motion, and the past participle agrees with the subject in number and gender when essere is the helper verb.'
const LESSON_WITH_VOICE_AND_ILLUSTRATION = { blocks: [...MANDATORY, ...HOSTED_EIGHT.filter((b) => VOICE_AND_ILLUSTRATION_TYPES.includes(b.type)).map((b) => b.type === 'audio' ? { ...b, payload: { ...b.payload, script_markdown: LONG_AUDIO_SCRIPT } } : b)] }

const TIMETABLE_FACT = { type: 'deadline.create', course_code: 'CSC2103', course_title: 'Data Structures', kind: 'final', title: 'Final exam', when: { day: 14, month: 12, year: 2026, time: '09:00' }, location: 'Hall B', evidence: 'CSC2103 Data Structures 14/12/2026 09:00 Hall B' }

const defaultRoutes = (): FakeRoutes => ({
  speech: () => ({ audio: MP3, contentType: 'audio/mpeg' }),
  transcription: ({ fields, file }) => ({ json: { text: file ? `heard ${file.name} (${file.bytes.length} bytes) in ${fields.language ?? 'auto'}` : 'heard nothing' } }),
  image: () => ({ json: { data: [{ b64_json: IMAGE_B64 }] } }),
})

function replyFor(overrides: {
  lesson?: () => FakeReply; chat?: () => FakeReply; classify?: () => FakeReply
  dialogue?: () => unknown; coach?: () => unknown; facts?: () => unknown[]; describe?: () => string
} = {}) {
  return (body: any): FakeReply => {
    const system = String(body.messages?.[0]?.content ?? '')
    const user = String(body.messages?.at(-1)?.content ?? '')
    if (system.includes('You read one image for a student')) return { pieces: [overrides.describe?.() ?? 'A photographed timetable: CSC2103 Data Structures final exam on 14/12/2026 at 09:00 in Hall B.'] }
    if (system.includes('You are a role-play partner')) return { pieces: [JSON.stringify(overrides.dialogue?.() ?? { reply: 'Ciao! What would you like?', correction: null, goal_met: false })] }
    if (system.includes('You are a pronunciation coach')) return { pieces: [JSON.stringify(overrides.coach?.() ?? { tip: 'Stress the first syllable.' })] }
    if (system.includes('You read one thing a university student received')) return { pieces: [JSON.stringify({ facts: overrides.facts?.() ?? [] })] }
    if (system.includes('You turn what a learner gives you')) return { pieces: inPieces(JSON.stringify(PROPOSAL)) }
    if (system.includes('You classify one lesson')) return overrides.classify?.() ?? { pieces: [JSON.stringify({ archetype: 'conceptual' })] }
    if (system.includes('exacting but generous teacher')) return { pieces: [JSON.stringify({ score: 80, passed: true, feedback: 'Good.' })] }
    if (system.includes('You check one answer') || system.includes('higher_order') || system.includes('one question that asks more')) return { pieces: [JSON.stringify({ assessments: [] })] }
    if (user.includes('ARCHETYPE:')) return overrides.lesson?.() ?? { pieces: inPieces(JSON.stringify(LESSON), 40) }
    if (system.includes('You are BiliMind')) return overrides.chat?.() ?? { pieces: inPieces('Here is a short answer from your material.') }
    return { pieces: ['Ok.'] }
  }
}

async function start(overrides: Parameters<typeof replyFor>[0] = {}, hostOverrides: Parameters<typeof startHost>[0] = {}, opts: { routes?: FakeRoutes; custom?: boolean } = {}) {
  const provider = await fakeProvider(replyFor(overrides), opts.routes)
  providers.push(provider)
  const h = await startHost({ providerBaseUrl: provider.url, ...hostOverrides })
  running.push(h)
  const token = await login(h.base)
  const cred = opts.custom
    ? await api(h, token, 'POST', '/api/credentials', { provider: 'custom', base_url: provider.url, models: { fast: 'vision-llm', smart: 'vision-llm' }, key: CUSTOM_KEY })
    : await api(h, token, 'POST', '/api/credentials', { provider: 'deepseek', key: KEY })
  expect(cred.status, cred.text).toBe(201)
  return { h, token, provider }
}

async function ask(h: Running, token: string, body: Record<string, unknown> = {}) {
  const res = await fetch(`${h.base}/api/companion/ask`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, accept: 'text/event-stream' },
    body: JSON.stringify({ scope: 'everything', context: { kind: 'everything' }, ...body }),
  })
  const text = await res.text()
  return { status: res.status, events: res.headers.get('content-type')?.includes('event-stream') ? parseEvents(text) : [], text }
}

async function seedCourse(h: Running, token: string) {
  const created = await api(h, token, 'POST', '/api/companion/courses', { proposal: PROPOSAL })
  expect(created.status, created.text).toBe(201)
  const topics = ((await api(h, token, 'GET', '/api/companion/topics')).json.data as any[]).filter((t) => t.subject_id === created.json.data.subject_id)
  return { subjectId: created.json.data.subject_id as string, topics }
}

async function expandTopic(h: Running, token: string, topicId: string) {
  const bridge = await api(h, token, 'POST', `/api/companion/topics/${topicId}/lesson`)
  expect(bridge.status, bridge.text).toBe(200)
  const expanded = await api(h, token, 'POST', `/api/courses/${bridge.json.data.course_id}/expand`, { node_ids: [bridge.json.data.node_id] })
  expect(expanded.status, expanded.text).toBe(202)
  await h.host.api.settled()
  return bridge.json.data as { course_id: number; node_id: number }
}

async function makeLesson(h: Running, token: string) {
  const { subjectId, topics } = await seedCourse(h, token)
  const bridge = await expandTopic(h, token, topics.find((t) => t.title === 'Topic A').id)
  const node = (await api(h, token, 'GET', `/api/nodes/${bridge.node_id}`)).json.data
  return { subjectId, topics, bridge, node }
}

function uploadForm(name: string, bytes: Uint8Array, type: string, field = 'file') {
  const form = new FormData()
  form.append(field, new File([Uint8Array.from(bytes)], name, { type }))
  return form
}

const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.from('fake wav body for the persistence test')])

function yjsUpdate(text: string): string {
  const doc = new Y.Doc()
  doc.getText('text').insert(0, text)
  return Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64')
}

/* ---------- AC-CRT-13: the remaining 8 hosted block types ---------- */

describe('AC-CRT-13 hosted block types (audio, speaking, dialogue, illustration, annotated_media, video, resource, exam)', () => {
  it('web host catalog: exam and illustration are enabled at runtime; the three research-only types stay closed; voice blocks follow capabilities', () => {
    // Core's static default (the desktop 22-type baseline) is unchanged by the web host's runtime opt-in.
    expect(ENABLED_TYPES).toHaveLength(22)
    expect(DISABLED_TYPES).toEqual(['illustration', 'annotated_media', 'video', 'resource', 'exam'])
    expect([...NEEDS_VOICE].sort()).toEqual(['audio', 'dialogue', 'speaking'])
    // helpers.ts imports apps/web/src/app.ts, which calls enableBlockTypes(['exam', 'illustration']) for this build.
    expect(enabledBlockTypes()).toEqual(expect.arrayContaining(['exam', 'illustration']))
    expect(disabledBlockTypes()).toEqual(['annotated_media', 'video', 'resource'])
    expect(isEnabledType('exam')).toBe(true)
    expect(isEnabledType('illustration')).toBe(true)
    expect(isEnabledType('annotated_media')).toBe(false)
    expect(isEnabledType('video')).toBe(false)
    expect(isEnabledType('resource')).toBe(false)
  })

  it('text-only service: the three voice types are filtered out of the written lesson and the lesson stays complete, not an empty shell', async () => {
    const { h, token } = await start({ lesson: () => ({ pieces: inPieces(JSON.stringify(LESSON_WITH_VOICE), 200) }) })
    const { node } = await makeLesson(h, token)
    expect(node.status, node.failure_reason).toBe('ready')
    const types = node.blocks.map((b: any) => b.type)
    expect(types).toContain('explainer')
    expect(types.filter((t: string) => HOSTED_EIGHT_TYPES.includes(t))).toEqual([])
    // The lesson is complete, not an empty shell: every block kept carries a real payload.
    for (const block of node.blocks) {
      expect(block.payload && Object.keys(block.payload).length, `block ${block.type} has an empty payload`).toBeGreaterThan(0)
    }
    expect(types).toEqual(['explainer', 'diagram', 'analogy'])
  })

  it('a reply naming a research-only type (annotated_media/video/resource) is refused by the response schema, so those three never reach a lesson', async () => {
    const { h, token } = await start({ lesson: () => ({ pieces: inPieces(JSON.stringify(LESSON_WITH_HOSTED), 200) }) })
    const { node } = await makeLesson(h, token)
    expect(node.status).toBe('failed')
    expect(node.failure_reason).toMatch(/shape BiliMind could not use|valid JSON/i)
    expect(node.blocks).toEqual([])
  })

  it('AC-CRT-13 (DEV-123 promoted): the no-service exam block is generated with its payload and assessment when the model writes it', async () => {
    const { h, token } = await start({ lesson: () => ({ pieces: inPieces(JSON.stringify(LESSON_WITH_EXAM), 200) }) })
    const { node } = await makeLesson(h, token)
    expect(node.status, node.failure_reason).toBe('ready')
    const exam = node.blocks.find((b: any) => b.type === 'exam')
    expect(exam).toBeTruthy()
    expect(exam.payload).toMatchObject({ intro: 'Midterm check.', time_limit_minutes: 20 })
    expect(exam.payload.assessment_ids).toHaveLength(1)
    const linked = (node.assessments as any[]).find((a) => a.block_id === exam.id)
    expect(linked).toMatchObject({ kind: 'mcq', prompt: 'Which helper does andare take?' })
    // No dead/empty blocks: every block kept carries a real payload.
    for (const block of node.blocks) expect(block.payload && Object.keys(block.payload).length).toBeGreaterThan(0)
  })

  it('AC-CRT-13 (DEV-123 promoted): the writer accepts voice and illustration blocks only when their capability is configured', async () => {
    const { h, token } = await start({ lesson: () => ({ pieces: inPieces(JSON.stringify(LESSON_WITH_VOICE_AND_ILLUSTRATION), 200) }) }, {}, { custom: true, routes: defaultRoutes() })
    // Q3 default for a custom vision service: TTS / STT / image generation are off, so the same reply keeps no voice block.
    const off = await makeLesson(h, token)
    expect(off.node.status, off.node.failure_reason).toBe('ready')
    const offTypes = off.node.blocks.map((b: any) => b.type)
    expect(offTypes).not.toEqual(expect.arrayContaining(['audio', 'speaking', 'dialogue']))
    expect(offTypes).toContain('illustration')

    // Switch TTS + STT on: audio/dialogue need TTS; speaking needs TTS + STT.
    const put = await api(h, token, 'PUT', '/api/capabilities', { tts: { enabled: true }, stt: { enabled: true } })
    expect(put.status, put.text).toBe(200)
    const on = await makeLesson(h, token)
    expect(on.node.status, on.node.failure_reason).toBe('ready')
    const types = on.node.blocks.map((b: any) => b.type)
    expect(types).toEqual(expect.arrayContaining(['audio', 'speaking', 'dialogue', 'illustration']))
    expect(on.node.blocks.find((b: any) => b.type === 'audio').payload).toMatchObject({ script_markdown: LONG_AUDIO_SCRIPT, language: 'en' })
    expect(on.node.blocks.find((b: any) => b.type === 'speaking').payload.items).toHaveLength(2)
    expect(on.node.blocks.find((b: any) => b.type === 'dialogue').payload).toMatchObject({ scenario_markdown: 'Order a coffee.', ai_role: 'barista', learner_role: 'customer' })
    expect(on.node.blocks.find((b: any) => b.type === 'illustration').payload).toMatchObject({ subject: 'a verb splitting in two', alt_text: 'A verb splits into essere and avere.', intent: 'depiction' })
    // The research-only three are still never generated.
    expect(types.filter((t: string) => ['annotated_media', 'video', 'resource'].includes(t))).toEqual([])
  })
})

/* ---------- AC-AI-12 / AC-AI-14 / AC-AI-15 / AC-HOST-07..09: unconfigured capability contract ---------- */

describe('AC-AI-12 / AC-AI-14 / AC-AI-15 / AC-HOST-07..09 hosted voice, speech and illustration endpoints', () => {
  it('probe on M5-A (DEV-123): every runtime endpoint is routed and answers its structured contract, not a bare 404', async () => {
    const { h, token, provider } = await start()
    // TTS / STT are unconfigured on a text-only preset: a structured 503 with a reason, retryable:false and the
    // settings switch — never a fake clip or transcript, and never an upstream call.
    for (const [method, path, body] of [
      ['GET', '/api/audio/voices'],
      ['POST', '/api/audio/tts', { text: 'Hello', language: 'en' }],
    ] as [string, string, unknown?][]) {
      const res = await api(h, token, method, path, body)
      expect(res.status, `${method} ${path}`).toBe(503)
      expect(res.json, `${method} ${path}`).toMatchObject({ code: 'capability_not_configured', capability: 'tts', retryable: false, switch: { route: '/app/settings?section=keys' } })
      expect(res.json.message, `${method} ${path}`).toMatch(/turned off|not configured|text-only/i)
    }
    // The multipart route runs before the JSON body reader (early route), so it answers 503 rather than 400.
    const transcribed = await api(h, token, 'POST', '/api/speech/transcribe', uploadForm('speech.webm', WAV, 'audio/wav', 'audio'))
    expect(transcribed.status, 'POST /api/speech/transcribe').toBe(503)
    expect(transcribed.json, 'POST /api/speech/transcribe').toMatchObject({ code: 'capability_not_configured', capability: 'stt', retryable: false, switch: { route: '/app/settings?section=keys' } })

    // The text-model speech routes and the illustration trigger are routed: they answer their own contracts.
    const coach = await api(h, token, 'POST', '/api/speech/coach', { text: 'Hello', language: 'en' })
    expect(coach.status, 'POST /api/speech/coach').toBe(422)
    expect(coach.json.errors, 'POST /api/speech/coach').toMatchObject({ target: expect.any(Array), heard: expect.any(Array) })
    const dialogue = await api(h, token, 'POST', '/api/speech/dialogue', { text: 'Hello', node_id: 1, block_id: 1, history: [] })
    expect(dialogue.status, 'POST /api/speech/dialogue').toBe(404)
    expect(dialogue.json, 'POST /api/speech/dialogue').toEqual({ message: 'Block not found.' })
    const illustration = await api(h, token, 'POST', '/api/blocks/1/illustration', {})
    expect(illustration.status, 'POST /api/blocks/1/illustration').toBe(404)
    expect(illustration.json, 'POST /api/blocks/1/illustration').toEqual({ message: 'Not found.' })
    expect(provider.requests, 'none of the unconfigured probes may reach the provider').toHaveLength(0)
  })

  it('AC-AI-14 (DEV-123 promoted): TTS answers a structured unconfigured error by default, and real cached audio once enabled', async () => {
    let speechMode: 'ok' | 'down' = 'ok'
    const routes: FakeRoutes = { ...defaultRoutes(), speech: () => (speechMode === 'down' ? { status: 500, error: 'down' } : { audio: MP3, contentType: 'audio/mpeg' }) }
    const { h, token, provider } = await start({}, {}, { custom: true, routes })
    const speechCalls = () => provider.requests.filter((r) => r.path?.endsWith('/audio/speech'))

    // Default (Q3): TTS is off -> structured 503 with a reason and the settings switch; no fake voice list, no upstream call.
    // Contract v1 §1: an unconfigured capability is `retryable:false` — the actionable path is the switch, not a blind retry
    // (round 1's guard expected retryable:true; rewritten here to the final contract).
    const voicesOff = await api(h, token, 'GET', '/api/audio/voices')
    expect(voicesOff.status).toBe(503)
    expect(voicesOff.json).toMatchObject({ code: 'capability_not_configured', capability: 'tts', reason: 'disabled', retryable: false, switch: { route: '/app/settings?section=keys' } })
    expect(voicesOff.json.message).toMatch(/turned off|not configured/i)
    const ttsOff = await api(h, token, 'POST', '/api/audio/tts', { text: 'Hello there.', language: 'en' })
    expect(ttsOff.status).toBe(503)
    expect(ttsOff.json).toMatchObject({ code: 'capability_not_configured', capability: 'tts', retryable: false })
    expect(ttsOff.json.switch?.route).toBe('/app/settings?section=keys')
    expect(speechCalls()).toHaveLength(0)

    // Switch TTS on: voices, synthesis, clip fetch (Bearer + session cookie) and the content-hash cache all work.
    expect((await api(h, token, 'PUT', '/api/capabilities', { tts: { enabled: true } })).status).toBe(200)
    const voices = await api(h, token, 'GET', '/api/audio/voices')
    expect(voices.status, voices.text).toBe(200)
    expect((voices.json.voices as any[]).map((v) => v.value)).toEqual(expect.arrayContaining(['alloy', 'nova']))

    const first = await api(h, token, 'POST', '/api/audio/tts', { text: 'Hello there.', language: 'en' })
    expect(first.status, first.text).toBe(200)
    expect(first.json.data).toMatchObject({ voice: 'alloy', cached: false })
    expect(first.json.data.url).toMatch(/^\/api\/audio\/clips\/[a-f0-9]{64}\.mp3$/)
    expect(first.json.data.seconds).toBeGreaterThan(0)
    expect(speechCalls()).toHaveLength(1)
    expect(speechCalls()[0].body).toMatchObject({ model: 'tts-1', input: 'Hello there.', voice: 'alloy' })
    expect(speechCalls()[0].authorization).toBe(`Bearer ${CUSTOM_KEY}`)

    const clip = await fetch(`${h.base}${first.json.data.url}`, { headers: { authorization: `Bearer ${token}` } })
    expect(clip.status).toBe(200)
    expect(clip.headers.get('content-type')).toBe('audio/mpeg')
    expect(Buffer.from(await clip.arrayBuffer()).equals(MP3)).toBe(true)
    // A media tag cannot send a Bearer header: the web session cookie is accepted for the clip route.
    const cookieName = ['bilimind', 'token'].join('_')
    const cookieClip = await fetch(`${h.base}${first.json.data.url}`, { headers: { cookie: `${cookieName}=${token}` } })
    expect(cookieClip.status).toBe(200)

    const again = await api(h, token, 'POST', '/api/audio/tts', { text: 'Hello there.', language: 'en' })
    expect(again.json.data).toMatchObject({ cached: true, url: first.json.data.url, voice: 'alloy' })
    expect(speechCalls()).toHaveLength(1)
    expect((await api(h, token, 'POST', '/api/audio/tts', {})).status).toBe(422)

    // An upstream failure is a structured 502 with retryable:true, and the same text succeeds once the service recovers.
    speechMode = 'down'
    const failed = await api(h, token, 'POST', '/api/audio/tts', { text: 'Another line.' })
    expect(failed.status).toBe(502)
    expect(failed.json).toMatchObject({ code: 'upstream_error', capability: 'tts', retryable: true })
    speechMode = 'ok'
    const retried = await api(h, token, 'POST', '/api/audio/tts', { text: 'Another line.' })
    expect(retried.status, retried.text).toBe(200)
    expect(retried.json.data.cached).toBe(false)
  })

  it('AC-AI-15 (DEV-123 promoted): transcribe answers a structured unconfigured error by default and a real cached transcript once STT is enabled', async () => {
    const { h, token, provider } = await start({}, {}, { custom: true, routes: defaultRoutes() })
    const calls = () => provider.requests.filter((r) => r.path?.endsWith('/audio/transcriptions'))

    const off = await api(h, token, 'POST', '/api/speech/transcribe', uploadForm('speech.wav', WAV, 'audio/wav', 'audio'))
    expect(off.status).toBe(503)
    expect(off.json).toMatchObject({ code: 'capability_not_configured', capability: 'stt', reason: 'disabled', retryable: false, switch: { route: '/app/settings?section=keys' } })
    expect(calls()).toHaveLength(0)

    expect((await api(h, token, 'PUT', '/api/capabilities', { stt: { enabled: true } })).status).toBe(200)
    const form = () => uploadForm('speech.wav', WAV, 'audio/wav', 'audio')
    const first = await api(h, token, 'POST', '/api/speech/transcribe', form())
    expect(first.status, first.text).toBe(200)
    expect(first.json.data).toMatchObject({ text: `heard speech.wav (${WAV.length} bytes) in auto`, cached: false })
    expect(calls()).toHaveLength(1)
    expect(calls()[0].body.fields).toMatchObject({ model: 'whisper-1', response_format: 'json' })
    expect(calls()[0].body.file).toMatchObject({ name: 'speech.wav' })
    // Same audio -> cached result, no second upstream call.
    const second = await api(h, token, 'POST', '/api/speech/transcribe', form())
    expect(second.json.data).toMatchObject({ cached: true, text: first.json.data.text })
    expect(calls()).toHaveLength(1)
    // An empty recording is a validation error, never a fabricated transcript.
    const empty = new FormData()
    empty.set('audio', new File([], 'empty.webm', { type: 'audio/webm' }))
    expect((await call(h.base, 'POST', '/api/speech/transcribe', { token, body: empty })).status).toBe(422)

    // ---- AC-AI-15 on the web: the transcript is saved on the recording item, searchable, and re-transcribable ----
    // A web recording is an uploaded audio file turned into a recording item; its transcript lives in
    // `meta.transcript` and its text in `preview` (what search indexes).
    const upload = await api(h, token, 'POST', '/api/companion/items/upload', uploadForm('lecture.wav', WAV, 'audio/wav'))
    expect(upload.status, upload.text).toBe(201)
    const recId = upload.json.data.id as string
    const oldText = 'Old transcript: chlorophyll absorbs light in the thylakoid membrane.'
    const saved = await api(h, token, 'PATCH', `/api/companion/items/${recId}`, {
      kind: 'recording', title: 'Biology lecture recording',
      meta: { ...upload.json.data.meta, duration_s: 42, transcribed_s: 42, transcript: [{ start: 0, end: 42, text: oldText }] },
      preview: oldText,
    })
    expect(saved.status, saved.text).toBe(200)
    expect(saved.json.data).toMatchObject({ kind: 'recording', preview: oldText, meta: { transcript: [{ text: oldText }] } })
    // Reopening the item shows the saved transcript.
    const reopened = await api(h, token, 'GET', `/api/companion/items/${recId}`)
    expect(reopened.json.data.meta.transcript[0].text).toBe(oldText)
    // Search finds the phrase that exists only in the transcript preview.
    const hitOld = await api(h, token, 'GET', '/api/search?q=thylakoid')
    expect(hitOld.status).toBe(200)
    expect(JSON.stringify(hitOld.json.data.groups)).toContain('Biology lecture recording')

    // Re-transcribe a changed recording: different audio bytes miss the content cache and produce a new transcript;
    // replacing meta.transcript + preview makes the new text searchable and the old phrase stop matching.
    const WAV_2 = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.from('second recording body, different bytes')])
    const again = await api(h, token, 'POST', '/api/speech/transcribe', uploadForm('lecture-2.wav', WAV_2, 'audio/wav', 'audio'))
    expect(again.status, again.text).toBe(200)
    expect(again.json.data).toMatchObject({ text: `heard lecture-2.wav (${WAV_2.length} bytes) in auto`, cached: false })
    const againText = again.json.data.text as string
    const replaced = await api(h, token, 'PATCH', `/api/companion/items/${recId}`, {
      meta: { ...reopened.json.data.meta, duration_s: 42, transcribed_s: 42, transcript: [{ start: 0, end: 42, text: againText }] },
      preview: againText,
    })
    expect(replaced.status, replaced.text).toBe(200)
    const after = (await api(h, token, 'GET', `/api/companion/items/${recId}`)).json.data
    expect(after.meta.transcript).toEqual([{ start: 0, end: 42, text: againText }])
    expect(after.preview).toBe(againText)
    const hitNew = await api(h, token, 'GET', '/api/search?q=auto')
    expect(JSON.stringify(hitNew.json.data.groups)).toContain('Biology lecture recording')
    const hitOldGone = await api(h, token, 'GET', '/api/search?q=thylakoid')
    expect(JSON.stringify(hitOldGone.json.data.groups)).not.toContain('Biology lecture recording')
  })

  it('AC-AI-14 (DEV-123 promoted): coach and role-play dialogue use the configured text model and return their shapes', async () => {
    const { h, token, provider } = await start({
      dialogue: () => ({ reply: 'Ciao! What would you like?', correction: 'Use "un caffè".', goal_met: false }),
      coach: () => ({ tip: 'Stress the first syllable.' }),
    })
    const { bridge, node } = await makeLesson(h, token)
    const existing = node.blocks.map((b: any) => ({ id: b.id, type: b.type, payload: b.payload, source_material_ids: b.source_material_ids ?? null }))
    const patched = await api(h, token, 'PATCH', `/api/nodes/${bridge.node_id}`, { blocks: [...existing, HOSTED_EIGHT.find((b) => b.type === 'dialogue')!] })
    expect(patched.status, patched.text).toBe(200)
    const blockId = patched.json.data.blocks.find((b: any) => b.type === 'dialogue').id

    const coach = await api(h, token, 'POST', '/api/speech/coach', { target: 'Good morning', heard: 'good morning', language: 'en' })
    expect(coach.status, coach.text).toBe(200)
    expect(coach.json.data).toMatchObject({ tip: 'Stress the first syllable.' })

    const reply = await api(h, token, 'POST', '/api/speech/dialogue', { node_id: bridge.node_id, block_id: blockId, text: 'A coffee, please.', history: [{ role: 'assistant', content: 'What can I get you?' }] })
    expect(reply.status, reply.text).toBe(200)
    expect(reply.json.data).toEqual({ reply: 'Ciao! What would you like?', correction: 'Use "un caffè".', goal_met: false })
    const call = provider.requests.find((r) => String(r.body?.messages?.[0]?.content).includes('role-play partner'))!
    expect(String(call.body.messages[0].content)).toContain('Order a coffee.')
    expect(String(call.body.messages[0].content)).toContain('barista')
    const turn = String(call.body.messages.at(-1).content)
    expect(turn).toContain('A coffee, please.')
    expect(turn).toContain('What can I get you?')

    // A block that is not a dialogue (or does not exist) is a plain 404.
    const notDialogue = await api(h, token, 'POST', '/api/speech/dialogue', { block_id: node.blocks[0].id, text: 'Hi' })
    expect(notDialogue.status).toBe(404)
    expect(notDialogue.json).toEqual({ message: 'Block not found.' })
  })

  it('AC-AI-12 (DEV-123 promoted): an illustration block without image generation returns unavailable/disabled with a reason and allowance, and calls no image endpoint', async () => {
    const { h, token, provider } = await start({}, {}, { custom: true, routes: defaultRoutes() })
    const { bridge, node } = await makeLesson(h, token)
    const existing = node.blocks.map((b: any) => ({ id: b.id, type: b.type, payload: b.payload, source_material_ids: b.source_material_ids ?? null }))
    const patched = await api(h, token, 'PATCH', `/api/nodes/${bridge.node_id}`, { blocks: [...existing, HOSTED_EIGHT.find((b) => b.type === 'illustration')!] })
    expect(patched.status, patched.text).toBe(200)
    const blockId = patched.json.data.blocks.find((b: any) => b.type === 'illustration').id

    const res = await api(h, token, 'POST', `/api/blocks/${blockId}/illustration`, {})
    expect(res.status, res.text).toBe(200)
    expect(res.json).toMatchObject({
      state: 'unavailable', reason: 'disabled',
      allowance: { course_used: 0, course_limit: null, month_used: 0, week_spend_usd: 0, using_own_key: true },
    })
    expect(res.json.message).toMatch(/image generation/i)
    expect(provider.requests.filter((r) => r.path?.endsWith('/images/generations'))).toHaveLength(0)
    // A block that is not an illustration is a plain 404 (not part of the state machine).
    const explainer = patched.json.data.blocks.find((b: any) => b.type === 'explainer')
    expect((await api(h, token, 'POST', `/api/blocks/${explainer.id}/illustration`, {})).status).toBe(404)
  })

  it('AC-AI-12 / AC-HOST-08 (DEV-123 promoted): with image generation enabled the picture is generated once, stored, hydrated and billed', async () => {
    const { h, token, provider } = await start({}, {}, { custom: true, routes: defaultRoutes() })
    expect((await api(h, token, 'PUT', '/api/capabilities', { image_generation: { enabled: true } })).status).toBe(200)
    const { bridge, node } = await makeLesson(h, token)
    const existing = node.blocks.map((b: any) => ({ id: b.id, type: b.type, payload: b.payload, source_material_ids: b.source_material_ids ?? null }))
    const patched = await api(h, token, 'PATCH', `/api/nodes/${bridge.node_id}`, { blocks: [...existing, HOSTED_EIGHT.find((b) => b.type === 'illustration')!] })
    const blockId = patched.json.data.blocks.find((b: any) => b.type === 'illustration').id

    const started = await api(h, token, 'POST', `/api/blocks/${blockId}/illustration`, {})
    expect(started.status, started.text).toBe(200)
    expect(['generating', 'ready']).toContain(started.json.state)
    let polled: any = started.json
    await expect.poll(async () => { polled = (await api(h, token, 'POST', `/api/blocks/${blockId}/illustration`, {})).json; return polled.state }, { timeout: 8000 }).toBe('ready')
    expect(polled).toMatchObject({ state: 'ready', width: 1024, height: 1024 })
    expect(polled.url).toMatch(new RegExp(`^/api/illustration-files/${blockId}\\.png$`))
    expect(polled.allowance).toMatchObject({ course_used: 1, month_used: 1 })
    expect(polled.allowance.week_spend_usd).toBeCloseTo(IMAGE_PRICE, 4)

    const imageCalls = provider.requests.filter((r) => r.path?.endsWith('/images/generations'))
    expect(imageCalls).toHaveLength(1)
    expect(imageCalls[0].body).toMatchObject({ model: 'gpt-image-1', size: '1024x1024', n: 1 })
    expect(imageCalls[0].body.prompt).toContain('a verb splitting in two')
    expect(imageCalls[0].authorization).toBe(`Bearer ${CUSTOM_KEY}`)

    const img = await fetch(`${h.base}${polled.url}`, { headers: { authorization: `Bearer ${token}` } })
    expect(img.status).toBe(200)
    expect(img.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await img.arrayBuffer()).equals(IMAGE)).toBe(true)

    const after = (await api(h, token, 'GET', `/api/nodes/${bridge.node_id}`)).json.data
    const block = after.blocks.find((b: any) => b.id === blockId)
    expect(block.payload.image).toMatchObject({ state: 'ready', width: 1024, height: 1024 })
    expect(block.payload.image.url).toContain(`/api/illustration-files/${blockId}.png`)

    // Asking again is a ready answer with no second provider call (the result is kept).
    const again = await api(h, token, 'POST', `/api/blocks/${blockId}/illustration`, {})
    expect(again.json).toMatchObject({ state: 'ready' })
    expect(provider.requests.filter((r) => r.path?.endsWith('/images/generations'))).toHaveLength(1)
  })
})

/* ---------- AC-AI-16 / AC-HOST-10: image and multimedia understanding ---------- */

describe('AC-AI-16 / AC-HOST-10 image understanding with the configured model service', () => {
  it('vision-capable provider: an attached image reaches the model as an image_url content part and the answer is saved', async () => {
    const { h, token, provider } = await start({ chat: () => ({ pieces: ['The image shows a blue square.'] }) })
    const uploaded = await api(h, token, 'POST', '/api/companion/items/upload', uploadForm('diagram.png', PNG, 'image/png'))
    expect(uploaded.status, uploaded.text).toBe(201)
    expect(uploaded.json.data.kind).toBe('photo')

    const before = provider.requests.length
    const asked = await ask(h, token, {
      message: 'What is in this image?',
      attachments: [{ kind: 'file', item_id: uploaded.json.data.id, label: 'diagram.png', mime: 'image/png' }],
    })
    expect(asked.status).toBe(200)
    const done = asked.events.find((e) => e.event === 'done')
    expect(done, JSON.stringify(asked.events)).toBeTruthy()
    expect(provider.requests.length).toBeGreaterThan(before)

    const sent = provider.requests.at(-1)!.body
    const user = (sent.messages as any[]).find((m) => m.role === 'user')
    expect(Array.isArray(user.content), 'the user turn must carry content parts, not only text').toBe(true)
    const image = (user.content as any[]).find((p) => p.type === 'image_url')
    expect(image?.image_url?.url).toBe(mb(PNG))

    const thread = await api(h, token, 'GET', `/api/companion/ask/threads/${done!.data.thread_id}`)
    expect(thread.status).toBe(200)
    const messages = thread.json.data.messages as any[]
    expect(messages.some((m) => m.role === 'user' && JSON.stringify(m).includes('diagram.png'))).toBe(true)
    expect(messages.some((m) => m.role === 'assistant' && JSON.stringify(m).includes('blue square'))).toBe(true)
  })

  it('text-only provider: an image attachment is refused with unsupported_capability, retryable and the settings path; a retry succeeds', async () => {
    let refuse = true
    const { h, token } = await start({
      chat: () => (refuse
        ? { status: 400, error: 'Invalid content part: image_url is not supported by this text-only model' }
        : { pieces: ['Now I can see the blue square.'] }),
    })
    const uploaded = await api(h, token, 'POST', '/api/companion/items/upload', uploadForm('diagram.png', PNG, 'image/png'))
    const attachment = [{ kind: 'file', item_id: uploaded.json.data.id, label: 'diagram.png', mime: 'image/png' }]

    const asked = await ask(h, token, { message: 'What is in this image?', attachments: attachment })
    const error = asked.events.find((e) => e.event === 'error')
    expect(error, JSON.stringify(asked.events)).toBeTruthy()
    expect(error!.data).toMatchObject({
      category: 'unsupported_capability', retryable: true, capability: 'image',
      switch: { route: '/app/settings?section=keys' },
    })
    expect(error!.data.message).toMatch(/can't read images/i)
    expect(error!.data.message).toMatch(/Switch to a model/i)
    expect(error!.data.message).toMatch(/Try again/i)
    expect(asked.events.some((e) => e.event === 'done')).toBe(false)

    refuse = false
    const retried = await ask(h, token, { message: 'What is in this image?', attachments: attachment })
    expect(retried.events.some((e) => e.event === 'done')).toBe(true)
  })

  it('text-only service: timetable photo import refuses an image with a structured vision reason (no fake reading)', async () => {
    const { h, token, provider } = await start()
    const res = await api(h, token, 'POST', '/api/companion/ingest/file', uploadForm('timetable.png', PNG, 'image/png'))
    expect(res.status).toBe(422)
    expect(res.json).toMatchObject({ code: 'capability_not_configured', capability: 'vision', reason: 'photo_reading_off', retryable: false })
    expect(res.json.message).toMatch(/vision/i)
    expect(res.json.switch?.route).toBe('/app/settings?section=keys')
    expect(provider.requests).toHaveLength(0)
  })

  it('AC-AI-16 / AC-HOST-10 (DEV-123 promoted): timetable photo import reads an image with a vision-capable provider and returns signals; switching vision off refuses it', async () => {
    const { h, token, provider } = await start({ facts: () => [TIMETABLE_FACT] }, {}, { custom: true, routes: defaultRoutes() })
    expect((await api(h, token, 'POST', '/api/companion/subjects', { title: 'Data Structures', code: 'CSC2103' })).status).toBe(201)
    const res = await api(h, token, 'POST', '/api/companion/ingest/file', uploadForm('timetable.png', PNG, 'image/png'))
    expect(res.status, res.text).toBe(200)
    expect(res.json.data).toHaveLength(1)
    expect(res.json.data[0]).toMatchObject({ channel: 'photo', confidence: 'own' })
    expect(res.json.data[0].facts[0]).toMatchObject({ type: 'deadline.create', evidence: TIMETABLE_FACT.evidence })
    expect(res.json.data[0].facts[0].payload).toMatchObject({ kind: 'final', title: 'Final exam', location: 'Hall B' })
    expect(res.json.data[0].facts[0].payload.due_at).toContain('2026-12-14T')

    const visionCall = provider.requests.find((r) => String(r.body?.messages?.[0]?.content).includes('You read one thing a university student received'))!
    expect(String(visionCall.body.messages[0].content)).toContain('PHOTO OF A TIMETABLE')
    const content = visionCall.body.messages.at(-1).content as any[]
    expect(Array.isArray(content)).toBe(true)
    expect(content[0]).toMatchObject({ type: 'text' })
    expect(content[1]).toEqual({ type: 'image_url', image_url: { url: mb(PNG) } })

    // Explicitly switching vision off turns the same photo into the structured refusal before any provider call.
    expect((await api(h, token, 'PUT', '/api/capabilities', { vision: { enabled: false } })).status).toBe(200)
    const before = provider.requests.length
    const refused = await api(h, token, 'POST', '/api/companion/ingest/file', uploadForm('timetable.png', PNG, 'image/png'))
    expect(refused.status).toBe(422)
    expect(refused.json).toMatchObject({ code: 'capability_not_configured', capability: 'vision', retryable: false })
    expect(provider.requests.length).toBe(before)
  })
})

/* ---------- AC-DATA-01 / AC-DATA-02 shared: every object class, written and read back ---------- */

async function seedAll(h: Running, token: string) {
  // Settings and preferences.
  const profile = await api(h, token, 'PATCH', '/api/auth/profile', {
    name: 'Ada Lovelace', locale: 'es',
    preferences: { theme: 'dark', reading: { text_size: 105 }, companion: { reminders: { plan: false } } },
  })
  expect(profile.status, profile.text).toBe(200)

  // Course, lesson, content block, assessment, answer and score.
  const { subjectId, bridge, node } = await makeLesson(h, token)
  const mcq = node.assessments.find((a: any) => a.kind === 'mcq')
  expect(mcq).toBeTruthy()
  const attempt = await api(h, token, 'POST', `/api/assessments/${mcq.id}/attempt`, { response: { option_id: 'b' } })
  expect(attempt.status, attempt.text).toBe(201)
  expect(attempt.json.data).toMatchObject({ score: 100, passed: true })
  const progress = await api(h, token, 'POST', `/api/nodes/${bridge.node_id}/progress`, { state: 'completed', time_spent_seconds: 420 })
  expect(progress.status).toBe(200)

  // Note + document, whiteboard + document, annotation.
  const noteId = uuid()
  expect((await api(h, token, 'POST', '/api/companion/items', { id: noteId, kind: 'page', title: 'M5 Note', subject_id: subjectId, source: 'made' })).status).toBe(201)
  const noteUpdate = uuid()
  const noteBytes = yjsUpdate('Note body that must survive the restart.')
  expect((await api(h, token, 'POST', `/api/companion/items/${noteId}/updates`, { id: noteUpdate, update: noteBytes })).status).toBe(201)
  const boardId = uuid()
  expect((await api(h, token, 'POST', '/api/companion/items', { id: boardId, kind: 'board', title: 'M5 Board', subject_id: subjectId, source: 'made' })).status).toBe(201)
  const boardUpdate = uuid()
  const boardBytes = yjsUpdate('Board content that must survive the restart.')
  expect((await api(h, token, 'POST', `/api/companion/items/${boardId}/updates`, { id: boardUpdate, update: boardBytes })).status).toBe(201)
  const annotationUuid = uuid()
  const annotated = await api(h, token, 'PUT', `/api/nodes/${bridge.node_id}/annotations`, {
    annotations: [{ uuid: annotationUuid, kind: 'note', block_id: node.blocks[0].id, anchor: { start: 0, end: 10 }, data: { text: 'Remember this.' } }],
  })
  expect(annotated.status, annotated.text).toBe(200)

  // Flashcard + review.
  const cardId = uuid()
  const card = await api(h, token, 'POST', '/api/companion/cards', { id: cardId, subject_id: subjectId, front: 'andare', back: 'to go', due_at: wire(Date.now() - 60_000) })
  expect(card.status, card.text).toBe(201)
  const reviewedAt = wire(Date.now())
  const dueAt = wire(Date.now() + 86_400_000)
  const review = await api(h, token, 'POST', `/api/companion/cards/${cardId}/review`, {
    id: uuid(), rating: 3, fsrs: { due: dueAt, stability: 2.5, difficulty: 5, elapsed_days: 0, scheduled_days: 1, learning_steps: 0, reps: 1, lapses: 0, state: 2 }, due_at: dueAt, reviewed_at: reviewedAt,
  })
  expect(review.status, review.text).toBe(200)

  // Chat thread and messages.
  const asked = await ask(h, token, { message: 'Remember this chat message.' })
  const done = asked.events.find((e) => e.event === 'done')
  expect(done, JSON.stringify(asked.events)).toBeTruthy()
  const threadId = done!.data.thread_id as string

  // Files, attachments and a recording.
  const uploaded = await api(h, token, 'POST', '/api/companion/items/upload', uploadForm('diagram.png', PNG, 'image/png'))
  expect(uploaded.status, uploaded.text).toBe(201)
  const attachment = await api(h, token, 'POST', `/api/nodes/${bridge.node_id}/attachments`, uploadForm('handout.png', PNG, 'image/png'))
  expect(attachment.status, attachment.text).toBe(201)
  const audioUpload = await api(h, token, 'POST', '/api/companion/items/upload', uploadForm('voice-memo.wav', WAV, 'audio/wav'))
  expect(audioUpload.status, audioUpload.text).toBe(201)
  const recording = await api(h, token, 'PATCH', `/api/companion/items/${audioUpload.json.data.id}`, {
    kind: 'recording', title: 'Voice memo recording', meta: { ...audioUpload.json.data.meta, duration_s: 12 },
  })
  expect(recording.status, recording.text).toBe(200)
  expect(recording.json.data.kind).toBe('recording')

  return {
    subjectId, bridge, node, mcqId: mcq.id as number,
    noteId, noteUpdate, noteBytes, boardId, boardUpdate,
    annotationUuid, cardId, reviewedAt, dueAt, threadId,
    uploadedId: uploaded.json.data.id as string, attachmentUuid: attachment.json.data.uuid as string, recordingId: audioUpload.json.data.id as string,
  }
}

async function assertAll(base: string, token: string, o: Awaited<ReturnType<typeof seedAll>>, step: string) {
  const get = (path: string) => call(base, 'GET', path, { token })
  const me = await get('/api/auth/me')
  expect(me.json.user, step).toMatchObject({ name: 'Ada Lovelace', locale: 'es' })
  expect(me.json.user.preferences, step).toMatchObject({ theme: 'dark', reading: { text_size: 105 }, companion: { reminders: { plan: false } } })

  expect((await get(`/api/courses/${o.bridge.course_id}`)).status, step).toBe(200)
  const node = (await get(`/api/nodes/${o.bridge.node_id}`)).json.data
  expect(node.progress, step).toMatchObject({ state: 'completed', time_spent_seconds: 420 })
  expect(node.blocks.length, step).toBeGreaterThanOrEqual(3)
  const mcq = (node.assessments as any[]).find((a) => a.id === o.mcqId)
  expect(mcq.attempts, step).toHaveLength(1)
  expect(mcq.attempts[0], step).toMatchObject({ score: 100, passed: true })
  expect(mcq.attempt_summary, step).toMatchObject({ count: 1, best_score: 100, passed: true })
  expect((await get(`/api/nodes/${o.bridge.node_id}/annotations`)).json.data.map((a: any) => a.uuid), step).toEqual([o.annotationUuid])

  const note = (await get('/api/companion/items?kind=page')).json.data.find((i: any) => i.id === o.noteId)
  expect(note, step).toMatchObject({ title: 'M5 Note' })
  const noteDoc = (await get(`/api/companion/items/${o.noteId}/doc`)).json.data
  expect(noteDoc.updates.map((u: any) => u.id), step).toEqual([o.noteUpdate])
  expect(noteDoc.updates[0].update, step).toBe(o.noteBytes)
  const board = (await get('/api/companion/items?kind=board')).json.data.find((i: any) => i.id === o.boardId)
  expect(board, step).toMatchObject({ title: 'M5 Board' })
  const boardDoc = (await get(`/api/companion/items/${o.boardId}/doc`)).json.data
  expect(boardDoc.updates.map((u: any) => u.id), step).toEqual([o.boardUpdate])

  const card = (await get('/api/companion/cards')).json.data.find((c: any) => c.id === o.cardId)
  expect(card, step).toMatchObject({ front: 'andare', back: 'to go', last_review_at: o.reviewedAt })
  expect(Date.parse(card.due_at), step).toBe(Date.parse(o.dueAt))

  const thread = await get(`/api/companion/ask/threads/${o.threadId}`)
  expect(thread.status, step).toBe(200)
  expect((thread.json.data.messages as any[]).map((m) => m.role), step).toEqual(['user', 'assistant'])

  const photo = (await get('/api/companion/items?kind=photo')).json.data.find((i: any) => i.id === o.uploadedId)
  expect(photo, step).toMatchObject({ title: 'diagram.png' })
  const fileBytes = await fetch(`${base}/api/companion-files/${o.uploadedId}`, { headers: { authorization: `Bearer ${token}` } })
  expect(fileBytes.status, step).toBe(200)
  expect(Buffer.from(await fileBytes.arrayBuffer()).equals(PNG), step).toBe(true)
  const attachments = (await get(`/api/nodes/${o.bridge.node_id}/attachments`)).json.data
  expect(attachments.map((a: any) => a.name), step).toEqual(['handout.png'])
  const attachmentBytes = await fetch(`${base}/api/attachments/${o.attachmentUuid}/file`, { headers: { authorization: `Bearer ${token}` } })
  expect(attachmentBytes.status, step).toBe(200)
  expect(Buffer.from(await attachmentBytes.arrayBuffer()).equals(PNG), step).toBe(true)
  const recording = (await get('/api/companion/items?kind=recording')).json.data.find((i: any) => i.id === o.recordingId)
  expect(recording, step).toMatchObject({ title: 'Voice memo recording', kind: 'recording', meta: { duration_s: 12, mime: 'audio/wav' } })
  const recBytes = await fetch(`${base}/api/companion-files/${o.recordingId}`, { headers: { authorization: `Bearer ${token}` } })
  expect(recBytes.status, step).toBe(200)
  expect(Buffer.from(await recBytes.arrayBuffer()).equals(WAV), step).toBe(true)
}

/* ---------- AC-DATA-01: every learner object is stored and survives a restart ---------- */

describe('AC-DATA-01 object persistence', () => {
  it('every object class is stored in the self-hosted data root and survives a restart', async () => {
    const { h, token, provider } = await start()
    const objects = await seedAll(h, token)
    await h.close()
    const reopened = await startHost({ dir: h.dir, providerBaseUrl: provider.url })
    running.push(reopened)
    const token2 = await login(reopened.base)
    await assertAll(reopened.base, token2, objects, 'after restart')

    // The storage itself: one SQLite database plus the files folder in the self-hosted data root.
    const dbPath = join(h.dir, 'data', 'companion.db')
    expect(existsSync(dbPath)).toBe(true)
    const db = new DatabaseSync(dbPath, { readOnly: true })
    try {
      const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n
      expect(count("SELECT count(*) AS n FROM records WHERE kind = 'course'")).toBeGreaterThanOrEqual(1)
      expect(count("SELECT count(*) AS n FROM records WHERE kind = 'node'")).toBeGreaterThanOrEqual(1)
      expect(count("SELECT count(*) AS n FROM records WHERE kind = 'block'")).toBeGreaterThanOrEqual(3)
      expect(count("SELECT count(*) AS n FROM records WHERE kind = 'assessment'")).toBeGreaterThanOrEqual(1)
      expect(count("SELECT count(*) AS n FROM records WHERE kind = 'attempt'")).toBe(1)
      expect(count("SELECT count(*) AS n FROM records WHERE kind = 'annotation'")).toBe(1)
      expect(count("SELECT count(*) AS n FROM records WHERE kind = 'attachment'")).toBe(1)
      expect(count('SELECT count(*) AS n FROM rows')).toBeGreaterThanOrEqual(4)
      expect(count("SELECT count(*) AS n FROM rows WHERE collection = 'cards' AND deleted = 0")).toBe(1)
      expect(count('SELECT count(*) AS n FROM card_reviews')).toBe(1)
      expect(count('SELECT count(*) AS n FROM threads')).toBe(1)
      expect(count('SELECT count(*) AS n FROM messages')).toBe(2)
      expect(count('SELECT count(*) AS n FROM item_updates')).toBe(2)
      expect(count("SELECT count(*) AS n FROM meta WHERE key = 'user'")).toBe(1)
    } finally { db.close() }
    const files = readdirSync(join(h.dir, 'data', 'files'))
    expect(files.length).toBeGreaterThanOrEqual(3)
  }, 40_000)
})

/* ---------- AC-DATA-02: lifecycle matrix ---------- */

describe('AC-DATA-02 lifecycle matrix', () => {
  it('every object class survives write -> read -> re-login -> logout/login -> restart -> upgrade (unversioned schema migration)', async () => {
    const { h, token, provider } = await start()
    const objects = await seedAll(h, token)
    // Step 1: same session (page refresh reads the server again).
    await assertAll(h.base, token, objects, 'after write')
    // Step 2: browser reopened -> fresh sign-in (new session, no client state).
    const tokenB = await login(h.base)
    await assertAll(h.base, tokenB, objects, 'after re-login')
    // Step 3: sign out, sign in again.
    expect((await api(h, tokenB, 'POST', '/api/auth/logout')).status).toBe(204)
    expect((await api(h, tokenB, 'GET', '/api/auth/me')).status).toBe(401)
    const tokenC = await login(h.base)
    await assertAll(h.base, tokenC, objects, 'after logout/login')
    // Step 4: restart the service.
    await h.close()
    const restarted = await startHost({ dir: h.dir, providerBaseUrl: provider.url })
    running.push(restarted)
    const tokenD = await login(restarted.base)
    await assertAll(restarted.base, tokenD, objects, 'after restart')
    // Step 5: upgrade a data root from before schema versioning (user_version 0) -> migration runs and data stays.
    await restarted.close()
    const db = new DatabaseSync(join(h.dir, 'data', 'companion.db'))
    db.exec('PRAGMA user_version = 0')
    db.close()
    const upgraded = await startHost({ dir: h.dir, providerBaseUrl: provider.url })
    running.push(upgraded)
    const tokenE = await login(upgraded.base)
    await assertAll(upgraded.base, tokenE, objects, 'after upgrade migration')
    const live = new DatabaseSync(join(h.dir, 'data', 'companion.db'), { readOnly: true })
    try { expect(live.prepare('PRAGMA user_version').get()).toEqual({ user_version: SCHEMA_VERSION }) } finally { live.close() }
    const backups = readdirSync(join(h.dir, 'data', 'backups'))
    expect(backups.some((name) => /^pre-migration-v0-.*\.db$/.test(name))).toBe(true)
    const events = (await api(upgraded, tokenE, 'GET', '/api/logs?limit=1000')).json.data.events as any[]
    expect(events.some((e) => e.kind === 'migration' && e.action === 'schema' && e.outcome === 'ok' && e.from === 0 && e.to === SCHEMA_VERSION)).toBe(true)
  }, 60_000)
})

/* ---------- AC-HOST-11: README "Not here" checklist probes ---------- */

describe('AC-HOST-11 README "Not here" checklist probes on current main', () => {
  it('search, calendar-link ingest, backups and the course share link answer; hosted class/organisation routes stay absent', async () => {
    const { h, token } = await start()
    // 7) search across everything: the API answers with the four official groups.
    const search = await api(h, token, 'GET', '/api/search?q=memory')
    expect(search.status).toBe(200)
    expect((search.json.data.groups as any[]).map((g) => g.key)).toEqual(['courses', 'lessons', 'content', 'materials'])

    // 5) timetable links: a calendar feed imports into real courses/slots/deadlines.
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//M5B//Timetable//EN', 'X-WR-CALNAME:M5B Timetable',
      'BEGIN:VEVENT', 'UID:m5b-lec-1', 'SUMMARY:M5B Lecture 1', 'CATEGORIES:M5B Maths',
      'DTSTART:20261228T090000Z', 'DTEND:20261228T110000Z', 'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n')
    const ingest = await api(h, token, 'POST', '/api/companion/ingest/ics', { ics_text: ics })
    expect(ingest.status, ingest.text).toBe(200)
    expect(ingest.json.data.connection).toMatchObject({ kind: 'ics', label: 'M5B Timetable', status: 'ok' })
    expect((await api(h, token, 'GET', '/api/companion/subjects')).json.data.some((s: any) => s.title === 'M5B Maths')).toBe(true)

    // 8) backups: the full backup job contract answers (see m4b-acceptance.test.ts for the full round-trip).
    const backup = await api(h, token, 'POST', '/api/data/backup', {})
    expect(backup.status, backup.text).toBe(202)
    expect(backup.json.data).toMatchObject({ kind: 'backup', state: 'running' })

    // 3) classes: the single-user share link is real (DEV-124); the hosted-only class, organisation and team
    // collections stay absent, and the class/institution pages themselves belong to DEV-122/125.
    const { subjectId } = await seedCourse(h, token)
    const share = await api(h, token, 'POST', `/api/companion/subjects/${subjectId}/share`, {})
    expect(share.status, share.text).toBe(200)
    expect(share.json.data).toMatchObject({ subject_id: subjectId, role: 'owner', members_count: 1, single_user: true })
    expect(share.json.data.members).toHaveLength(1)
    for (const path of ['/api/companion/classes', '/api/companion/orgs', '/api/companion/teams']) {
      expect((await api(h, token, 'GET', path)).status, path).toBe(404)
    }

    // Share-link lifecycle (DEV-124): public read-only card without a session; joining is refused; rotate kills the
    // old code; revoke kills the new one.
    const code = share.json.data.code as string
    const sharedId = share.json.data.id as string
    const publicCard = await call(h.base, 'GET', `/api/public/shares/${code}`)
    expect(publicCard.status, publicCard.text).toBe(200)
    expect(publicCard.json.data).toMatchObject({ code, read_only: true, members: 1 })
    expect(publicCard.json.data.course.title).toBe('M5 Course')
    const join = await api(h, token, 'POST', `/api/companion/shares/join/${code}`, {})
    expect(join.status).toBe(403)
    expect(join.json).toMatchObject({ code: 'single_user' })
    const rotated = await api(h, token, 'POST', `/api/companion/shares/${sharedId}/code`, {})
    expect(rotated.status, rotated.text).toBe(200)
    expect(rotated.json.data.code).not.toBe(code)
    expect((await call(h.base, 'GET', `/api/public/shares/${code}`)).status).toBe(404)
    expect((await call(h.base, 'GET', `/api/public/shares/${rotated.json.data.code}`)).status).toBe(200)
    expect((await api(h, token, 'DELETE', `/api/companion/shares/${sharedId}`)).status).toBe(204)
    expect((await call(h.base, 'GET', `/api/public/shares/${rotated.json.data.code}`)).status).toBe(404)
  })
})

/* ---------- AC-DATA-05: long-running operations ---------- */

describe('AC-DATA-05 long-running operations', () => {
  it('lesson generation shows a live draft while writing, a failure gives a reason, a retry completes and results are kept', async () => {
    let fail = false
    const pieces = inPieces(JSON.stringify(LESSON), 140)
    const { h, token } = await start({
      lesson: () => (fail ? { status: 500, error: 'writer down' } : { pieces, thinking: ['Planning the lesson'], delayMs: 25 }),
    })
    const { topics } = await seedCourse(h, token)
    const topicA = topics.find((t) => t.title === 'Topic A')
    const bridge = await api(h, token, 'POST', `/api/companion/topics/${topicA.id}/lesson`)
    expect(bridge.status).toBe(200)
    const expanded = await api(h, token, 'POST', `/api/courses/${bridge.json.data.course_id}/expand`, { node_ids: [bridge.json.data.node_id] })
    expect(expanded.status, expanded.text).toBe(202)

    // While the writer streams, the node reports a live draft (note / thinking / partial blocks), not a blank spinner.
    let sawDraft = false
    let sawWriting = false
    const deadline = Date.now() + 5_000
    while (Date.now() < deadline) {
      const node = (await api(h, token, 'GET', `/api/nodes/${bridge.json.data.node_id}`)).json.data
      if (node.status === 'queued' || node.status === 'generating') {
        sawWriting = true
        if (node.draft && (node.draft.note || node.draft.thinking || (node.draft.blocks ?? []).length)) sawDraft = true
      }
      if (node.status === 'ready') break
      await new Promise((r) => setTimeout(r, 40))
    }
    expect(sawWriting, 'a 202 expand must expose queued/generating status while the model streams').toBe(true)
    expect(sawDraft, 'the node must expose draft progress (note/thinking/blocks) while generating').toBe(true)
    await h.host.api.settled()
    const ready = (await api(h, token, 'GET', `/api/nodes/${bridge.json.data.node_id}`)).json.data
    expect(ready.status).toBe('ready')
    expect(ready.blocks.length).toBeGreaterThanOrEqual(3)

    // A failed write says why and can be retried; the completed lesson above is untouched.
    fail = true
    const topicB = topics.find((t) => t.title === 'Topic B')
    const bridgeB = await api(h, token, 'POST', `/api/companion/topics/${topicB.id}/lesson`)
    const failedExpand = await api(h, token, 'POST', `/api/courses/${bridgeB.json.data.course_id}/expand`, { node_ids: [bridgeB.json.data.node_id] })
    expect(failedExpand.status).toBe(202)
    await h.host.api.settled()
    const failed = (await api(h, token, 'GET', `/api/nodes/${bridgeB.json.data.node_id}`)).json.data
    expect(failed.status).toBe('failed')
    expect(failed.failure_reason).toBeTruthy()
    expect(failed.blocks).toEqual([])

    fail = false
    const retried = await api(h, token, 'POST', `/api/courses/${bridgeB.json.data.course_id}/expand`, { node_ids: [bridgeB.json.data.node_id] })
    expect(retried.status).toBe(202)
    await h.host.api.settled()
    const retriedNode = (await api(h, token, 'GET', `/api/nodes/${bridgeB.json.data.node_id}`)).json.data
    expect(retriedNode.status).toBe('ready')
    expect(retriedNode.blocks.length).toBeGreaterThanOrEqual(3)
    const stillReady = (await api(h, token, 'GET', `/api/nodes/${bridge.json.data.node_id}`)).json.data
    expect(stillReady.status).toBe('ready')
    expect(stillReady.blocks.length).toBe(ready.blocks.length)
  }, 30_000)

  it('AI chat streams status and deltas; a provider failure is a retryable error event and the retry is saved', async () => {
    let fail = true
    const { h, token } = await start({
      chat: () => (fail ? { status: 500, error: 'provider down' } : { pieces: inPieces('Here is the answer, streamed.', 5), delayMs: 8 }),
    })
    const failed = await ask(h, token, { message: 'Explain essere.' })
    const failure = failed.events.find((e) => e.event === 'error')
    expect(failure, JSON.stringify(failed.events)).toBeTruthy()
    expect(failure!.data.retryable).toBe(true)
    expect(failure!.data.message).toBeTruthy()
    expect(failed.events.some((e) => e.event === 'done')).toBe(false)

    fail = false
    const ok = await ask(h, token, { message: 'Explain essere.' })
    const names = ok.events.map((e) => e.event)
    expect(names[0]).toBe('start')
    expect(names).toContain('delta')
    expect(names.at(-1)).toBe('done')
    const done = ok.events.at(-1)!.data
    expect(done.message.text).toContain('Here is the answer')
    const thread = await api(h, token, 'GET', `/api/companion/ask/threads/${done.thread_id}`)
    expect((thread.json.data.messages as any[]).some((m) => m.role === 'assistant' && JSON.stringify(m).includes('Here is the answer'))).toBe(true)
  })

  it('AC-DATA-05 (DEV-123 promoted): transcription is a cached one-shot result; illustration exposes generating progress, reports failure, and a retry succeeds', async () => {
    let imageMode: 'fail' | 'ok' = 'fail'
    const routes: FakeRoutes = {
      ...defaultRoutes(),
      image: () => (imageMode === 'fail' ? { status: 500, error: 'boom' } : { json: { data: [{ b64_json: IMAGE_B64 }] } }),
    }
    const { h, token, provider } = await start({}, {}, { custom: true, routes })
    expect((await api(h, token, 'PUT', '/api/capabilities', { stt: { enabled: true }, image_generation: { enabled: true } })).status).toBe(200)

    // Transcription: one-shot result (DEV-122 Q4 answer: {text, language, cached}, no invented progress), cached on the same audio.
    const form = () => uploadForm('speech.wav', WAV, 'audio/wav', 'audio')
    const first = await api(h, token, 'POST', '/api/speech/transcribe', form())
    expect(first.status, first.text).toBe(200)
    expect(first.json.data).toMatchObject({ text: `heard speech.wav (${WAV.length} bytes) in auto`, cached: false })
    const second = await api(h, token, 'POST', '/api/speech/transcribe', form())
    expect(second.json.data).toMatchObject({ cached: true, text: first.json.data.text })
    expect(provider.requests.filter((r) => r.path?.endsWith('/audio/transcriptions'))).toHaveLength(1)

    // Illustration: generating -> honest failure with a reason -> a fresh POST is the owner's Try again -> ready; the result is kept.
    const { bridge, node } = await makeLesson(h, token)
    const existing = node.blocks.map((b: any) => ({ id: b.id, type: b.type, payload: b.payload, source_material_ids: b.source_material_ids ?? null }))
    const patched = await api(h, token, 'PATCH', `/api/nodes/${bridge.node_id}`, { blocks: [...existing, HOSTED_EIGHT.find((b) => b.type === 'illustration')!] })
    const blockId = patched.json.data.blocks.find((b: any) => b.type === 'illustration').id
    const started = await api(h, token, 'POST', `/api/blocks/${blockId}/illustration`, {})
    expect(started.status).toBe(200)
    expect(['generating', 'ready', 'unavailable']).toContain(started.json.state)
    let failed: any = null
    await expect.poll(async () => { failed = (await api(h, token, 'POST', `/api/blocks/${blockId}/illustration`, {})).json; return failed.state }, { timeout: 8000 }).toBe('unavailable')
    expect(failed).toMatchObject({ state: 'unavailable', reason: 'generation_failed' })
    expect(failed.message).toMatch(/image generation|problem|did not|failed/i)

    const imageCalls = () => provider.requests.filter((r) => r.path?.endsWith('/images/generations'))
    // The failed attempt may be retried by the bounded upstream retry: count what it actually sent before the retry.
    const callsWhileFailing = imageCalls().length
    expect(callsWhileFailing).toBeGreaterThanOrEqual(1)
    imageMode = 'ok'
    const retried = await api(h, token, 'POST', `/api/blocks/${blockId}/illustration`, {})
    expect(['generating', 'ready']).toContain(retried.json.state)
    let ready: any = null
    await expect.poll(async () => { ready = (await api(h, token, 'POST', `/api/blocks/${blockId}/illustration`, {})).json; return ready.state }, { timeout: 8000 }).toBe('ready')
    expect(ready.url).toContain(`/api/illustration-files/${blockId}.png`)
    expect(imageCalls().length).toBe(callsWhileFailing + 1)
    // The finished result is not lost: asking again stays ready without another provider call.
    const kept = await api(h, token, 'POST', `/api/blocks/${blockId}/illustration`, {})
    expect(kept.json.state).toBe('ready')
    expect(imageCalls().length).toBe(callsWhileFailing + 1)
  })

  /* ---------- AC-HOST-01: cross-device consistency ---------- */

  describe('AC-HOST-01 cross-device consistency', () => {
    it('two sessions see the same data and progress; concurrent writes converge without duplicates or lost fields', async () => {
      const { h, token: tokenA } = await start()
      const tokenB = await login(h.base) // a second device signs in to the same instance
      const { subjectId, bridge } = await makeLesson(h, tokenA)
      const today = new Date().toISOString().slice(0, 10)

      // Device A writes; device B reads the same row.
      const noteId = uuid()
      expect((await api(h, tokenA, 'POST', '/api/companion/items', { id: noteId, kind: 'page', title: 'Shared note', subject_id: subjectId, source: 'made' })).status).toBe(201)
      expect((await api(h, tokenB, 'GET', `/api/companion/items/${noteId}`)).json.data.title).toBe('Shared note')

      // Concurrent different-field edits: B pins while A renames; neither field is lost.
      const [renamed, pinned] = await Promise.all([
        api(h, tokenA, 'PATCH', `/api/companion/items/${noteId}`, { title: 'Renamed on A' }),
        api(h, tokenB, 'PATCH', `/api/companion/items/${noteId}`, { pinned: true }),
      ])
      expect(renamed.status).toBe(200)
      expect(pinned.status).toBe(200)
      for (const tok of [tokenA, tokenB]) {
        const row = (await api(h, tok, 'GET', `/api/companion/items/${noteId}`)).json.data
        expect(row).toMatchObject({ title: 'Renamed on A', pinned: true })
      }

      // Concurrent same-field edits: last write wins, one row, both devices read the same final title (R4 ruling).
      await Promise.all([
        api(h, tokenA, 'PATCH', `/api/companion/items/${noteId}`, { title: 'Title from A' }),
        api(h, tokenB, 'PATCH', `/api/companion/items/${noteId}`, { title: 'Title from B' }),
      ])
      const finalA = (await api(h, tokenA, 'GET', `/api/companion/items/${noteId}`)).json.data
      const finalB = (await api(h, tokenB, 'GET', `/api/companion/items/${noteId}`)).json.data
      expect(['Title from A', 'Title from B']).toContain(finalA.title)
      expect(finalB.title).toBe(finalA.title)
      const rows = (await api(h, tokenA, 'GET', '/api/companion/items?kind=page')).json.data.filter((i: any) => i.id === noteId)
      expect(rows).toHaveLength(1)

      // Concurrent creates from both devices: both tasks exist, no duplicates.
      const taskA = uuid()
      const taskB = uuid()
      await Promise.all([
        api(h, tokenA, 'POST', '/api/companion/plan-tasks', { id: taskA, date: today, kind: 'own', title: 'Task from A', minutes: 10, subject_id: subjectId, position: 1 }),
        api(h, tokenB, 'POST', '/api/companion/plan-tasks', { id: taskB, date: today, kind: 'own', title: 'Task from B', minutes: 10, subject_id: subjectId, position: 2 }),
      ])
      const tasks = (await api(h, tokenA, 'GET', '/api/companion/plan-tasks')).json.data as any[]
      expect(tasks.filter((t) => t.id === taskA)).toHaveLength(1)
      expect(tasks.filter((t) => t.id === taskB)).toHaveLength(1)

      // Study time from two devices is summed on the lesson; the completed state is shared.
      expect((await api(h, tokenA, 'POST', `/api/nodes/${bridge.node_id}/progress`, { time_spent_seconds: 120 })).json.data).toMatchObject({ time_spent_seconds: 120 })
      expect((await api(h, tokenB, 'POST', `/api/nodes/${bridge.node_id}/progress`, { state: 'completed', time_spent_seconds: 300 })).json.data).toMatchObject({ state: 'completed', time_spent_seconds: 420 })
      const nodeA = (await api(h, tokenA, 'GET', `/api/nodes/${bridge.node_id}`)).json.data
      const nodeB = (await api(h, tokenB, 'GET', `/api/nodes/${bridge.node_id}`)).json.data
      expect(nodeA.progress).toEqual(nodeB.progress)
      expect(nodeA.progress).toMatchObject({ state: 'completed', time_spent_seconds: 420 })

      // Documents: concurrent updates from both devices are both kept; a third sign-in sees the same document.
      const pageId = uuid()
      await api(h, tokenA, 'POST', '/api/companion/items', { id: pageId, kind: 'page', title: 'Shared doc', source: 'made' })
      const updateA = uuid()
      const updateB = uuid()
      const docs = await Promise.all([
        api(h, tokenA, 'POST', `/api/companion/items/${pageId}/updates`, { id: updateA, update: yjsUpdate('From device A.') }),
        api(h, tokenB, 'POST', `/api/companion/items/${pageId}/updates`, { id: updateB, update: yjsUpdate('From device B.') }),
      ])
      expect(docs.every((d) => d.status === 201)).toBe(true)
      const tokenC = await login(h.base)
      const doc = (await api(h, tokenC, 'GET', `/api/companion/items/${pageId}/doc`)).json.data
      expect(doc.updates.map((u: any) => u.id).sort()).toEqual([updateA, updateB].sort())

      // Settings changed on one device are what the other reads.
      expect((await api(h, tokenA, 'PATCH', '/api/auth/profile', { locale: 'fr' })).status).toBe(200)
      expect((await api(h, tokenB, 'GET', '/api/auth/me')).json.user.locale).toBe('fr')

      // The change feed returns the same rows to both devices after a cursor taken before the writes.
      const stamp = (await api(h, tokenA, 'GET', '/api/companion/bootstrap')).json.data.server_time
      await api(h, tokenA, 'POST', '/api/companion/deadlines', { subject_id: subjectId, kind: 'quiz', title: 'Cross-device deadline', due_at: wire(Date.now() + 86_400_000) })
      const changesA = (await api(h, tokenA, 'GET', `/api/companion/changes?since=${encodeURIComponent(stamp)}`)).json.data
      const changesB = (await api(h, tokenB, 'GET', `/api/companion/changes?since=${encodeURIComponent(stamp)}`)).json.data
      expect(changesA.deadlines.some((d: any) => d.title === 'Cross-device deadline')).toBe(true)
      expect(changesB.deadlines.some((d: any) => d.title === 'Cross-device deadline')).toBe(true)
    })
  })
})
