// M2 acceptance A (DEV-45) on the self-hosted web host — API-level end-to-end guards for the course library,
// course creation and lesson generation (AC-HOME-02, CRS-01/02/04-08, CRT-01-03/05-12, AI-04-06).
// Every request goes through the real web host (createWebHost -> createApi -> SQLite store) against a local
// OpenAI-compatible fake provider: no external calls, no spend.
import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fakeProvider, inPieces, type FakeReply } from '../../companion/test/fake-provider.ts'
import { call, KEY, login, parseEvents, PNG, startHost, type Running } from './helpers.ts'
import { makePdf, makePptx } from '../../../packages/engine/test/wp1-helpers.ts'

const running: Running[] = []
const providers: { close(): Promise<unknown> }[] = []
afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
  while (providers.length) await providers.pop()!.close()
}, 20_000)

const PROPOSAL = {
  title: 'Italian to B1',
  kind: 'self',
  summary: 'You will hold a conversation in Italian.',
  finish: { kind: 'date', label: 'B1', date: null },
  minutes_per_week: 150,
  units: [
    { title: 'Getting started', topics: [{ title: 'Passato prossimo with essere', summary: 'Past tense with essere.' }, { title: 'Ordering food', summary: 'At the table.' }] },
    { title: 'Moving on', topics: [{ title: 'Giving directions', summary: 'Left, right, straight on.' }] },
  ],
  deadlines: [],
}

// A generated lesson holds at most 12 blocks (expandSchema.blocks.maxItems), so the 19 enabled non-voice
// types are spread over lessons; every lesson carries the conceptual archetype's mandatory trio.
const MANDATORY = [
  { type: 'explainer', payload: { markdown: 'Essere pairs with verbs of motion.' } },
  { type: 'diagram', payload: { format: 'mermaid', source: 'flowchart TD\n  A[Verb] --> B[Essere]', caption: 'Which helper', alt_text: 'A verb splits into essere or avere' } },
  { type: 'analogy', payload: { markdown: 'Essere is a mirror.', breaks_down_when: 'Avere verbs do not mirror.' } },
]

const LESSON_A = { blocks: [
  MANDATORY[0],
  { type: 'key_points', payload: { points: ['Essere takes motion verbs', 'Avere takes most others', 'The participle agrees'] } },
  { type: 'example', payload: { title: 'Andare', markdown: 'Sono andato a Roma — I went to Rome.' } },
  MANDATORY[2],
  { type: 'walkthrough', payload: { intro: 'Choose the helper.', steps: [
    { n: 1, title: 'Spot the verb', detail_markdown: 'Find the main verb.' },
    { n: 2, title: 'Ask if it is motion', detail_markdown: 'Motion usually takes essere.' },
    { n: 3, title: 'Match the participle', detail_markdown: 'Agree it with the subject.' },
  ] } },
  { type: 'checklist', payload: { title: 'Before the exam', items: [{ text: 'List ten motion verbs' }, { text: 'Write five sentences' }, { text: 'Check agreements' }] } },
  { type: 'project', payload: { title: 'My day', brief_markdown: 'Write six sentences about your day.', deliverables: ['Six sentences'] } },
  MANDATORY[1],
  { type: 'timeline', payload: { events: [
    { when: '1990', title: 'First', detail: 'First event.' },
    { when: '2000', title: 'Second', detail: 'Second event.' },
    { when: '2010', title: 'Third', detail: 'Third event.' },
  ] } },
  { type: 'comparison', payload: { intro: 'Helpers side by side', axes: ['Takes', 'Agrees'], items: [
    { name: 'Essere', values: ['motion verbs', 'with the subject'], best_for: 'Movement' },
    { name: 'Avere', values: ['most verbs', 'with nothing'], best_for: 'The rest' },
  ] } },
  { type: 'reference_table', payload: { title: 'Helpers', columns: ['Verb', 'Helper'], rows: [['andare', 'essere'], ['mangiare', 'avere']] } },
  { type: 'flashcards', payload: { cards: [{ front: 'andare', back: 'to go (essere)' }, { front: 'mangiare', back: 'to eat (avere)' }] } },
] }

const LESSON_B = { blocks: [
  MANDATORY[0],
  MANDATORY[1],
  MANDATORY[2],
  { type: 'scenario', payload: { setup_markdown: 'You are telling a friend about yesterday.', steps: [
    { id: 's1', prompt: 'Pick the sentence.', options: [
      { id: 'a', text: 'Sono andato al parco.', outcome_markdown: 'Right.', correct: true },
      { id: 'b', text: 'Ho andato al parco.', outcome_markdown: 'Not with andare.', correct: false },
    ] },
  ] } },
  { type: 'worked_example', payload: { problem_markdown: 'Complete: Io ___ andato.', steps: [
    { expression: 'andare', explanation: 'Motion verb.' },
    { expression: 'essere', explanation: 'So the helper is essere.' },
  ], answer: 'sono', common_mistakes: ['Using ho'] } },
  { type: 'playground', payload: { inputs: [{ key: 'miles', label: 'Miles', min: 0, max: 100, step: 1, default: 5 }], formula_js: 'function compute(i) { return i.miles * 1.6; }', output_label: 'Kilometres', guidance_markdown: 'Try a few values.' } },
  { type: 'quiz', payload: { intro: 'Check it.' }, assessments: [
    { kind: 'mcq', prompt: 'Which helper does andare take?', bloom: 'apply', grader: 'deterministic', options: [{ id: 'a', text: 'avere' }, { id: 'b', text: 'essere' }], answer_key: { correct_option_ids: ['b'] }, max_score: 100 },
  ] },
  { type: 'misconception', payload: { belief: 'All past tense uses avere.', why_it_seems_right: 'Most verbs do.', what_is_true: 'Motion verbs take essere.', tell: 'If the verb is motion, check essere.' } },
  { type: 'reflection', payload: { prompt: 'Which verb will you check first?' } },
] }

const LESSON_C = { blocks: [
  ...MANDATORY,
  { type: 'code', payload: { mode: 'function', language: 'javascript', starter_code: 'function add(a, b) { return a + b; }', instructions_markdown: 'Return the sum.', tests: [{ name: 'adds', call: 'add(1, 2)', expect: 3 }] } },
] }

const ALL_BLOCK_TYPES = [
  'explainer', 'key_points', 'example', 'analogy', 'walkthrough', 'checklist', 'project', 'diagram', 'timeline',
  'comparison', 'reference_table', 'flashcards', 'scenario', 'worked_example', 'playground', 'quiz', 'misconception', 'reflection', 'code',
]

function lessonFor(user: string) {
  if (user.includes('- Title: Ordering food')) return LESSON_B
  if (user.includes('- Title: Giving directions')) return LESSON_C
  return LESSON_A
}

function replyFor(overrides: Partial<Record<string, () => FakeReply>> = {}) {
  return (body: any): FakeReply => {
    const system = String(body.messages[0].content)
    const user = String(body.messages.at(-1).content)
    if (system.includes('You turn what a learner gives you')) return overrides.propose?.() ?? { pieces: inPieces(JSON.stringify(PROPOSAL)) }
    if (system.includes('You classify one lesson')) return overrides.classify?.() ?? { pieces: [JSON.stringify({ archetype: 'conceptual' })] }
    if (system.includes('exacting but generous teacher')) return overrides.mark?.() ?? { pieces: [JSON.stringify({ score: 80, passed: true, feedback: 'Good.' })] }
    if (system.includes('You check one answer') || system.includes('higher_order') || system.includes('one question that asks more')) return { pieces: [JSON.stringify({ assessments: [] })] }
    if (user.includes('THE PART TO REWRITE')) return overrides.rewrite?.() ?? { pieces: [JSON.stringify({ blocks: [{ type: 'analogy', payload: { markdown: 'A new mirror.', breaks_down_when: 'Never quite.' } }] })] }
    if (user.includes('ARCHETYPE:')) return overrides.lesson?.() ?? { pieces: inPieces(JSON.stringify(lessonFor(user)), 40), thinking: ['Which verbs'] }
    if (system.includes('You read one thing a university student received')) return overrides.signals?.() ?? { pieces: [JSON.stringify({ facts: [] })] }
    if (system.includes('You are BiliMind')) return overrides.chat?.() ?? { pieces: inPieces('Here is a short answer from your material.') }
    return overrides.chat?.() ?? { pieces: ['Ok.'] }
  }
}

async function start(overrides?: Parameters<typeof replyFor>[0], hostOverrides: Parameters<typeof startHost>[0] = {}) {
  const provider = await fakeProvider(replyFor(overrides))
  providers.push(provider)
  const h = await startHost({ providerBaseUrl: provider.url, ...hostOverrides })
  running.push(h)
  const token = await login(h.base)
  const cred = await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: KEY } })
  expect(cred.status).toBe(201)
  return { h, token, provider }
}

type H = Running
const api = (h: H, token: string, method: string, path: string, body?: unknown) => call(h.base, method, path, { token, body })

async function ask(h: H, token: string, body: Record<string, unknown>) {
  const res = await fetch(`${h.base}/api/companion/ask`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, accept: 'text/event-stream' },
    body: JSON.stringify({ scope: 'everything', context: { kind: 'everything' }, ...body }),
  })
  const text = await res.text()
  return { status: res.status, events: res.headers.get('content-type')?.includes('event-stream') ? parseEvents(text) : [], text }
}

async function lessonOf(h: H, token: string, topicTitle: string) {
  const asked = await ask(h, token, { message: 'I want Italian to B1', intent: 'course' })
  const done = asked.events.find((e) => e.event === 'done')!.data
  const created = await api(h, token, 'POST', '/api/companion/courses', { proposal: done.message.proposal.proposal, message_id: done.message.id })
  const topics = (await api(h, token, 'GET', '/api/companion/topics')).json.data.filter((t: any) => t.subject_id === created.json.data.subject_id)
  const topic = topics.find((t: any) => t.title === topicTitle)
  const bridge = await api(h, token, 'POST', `/api/companion/topics/${topic.id}/lesson`)
  return { subjectId: created.json.data.subject_id as string, topic, bridge: bridge.json.data as { course_id: number; node_id: number } }
}

async function expand(h: H, token: string, bridge: { course_id: number; node_id: number }) {
  const res = await api(h, token, 'POST', `/api/courses/${bridge.course_id}/expand`, { node_ids: [bridge.node_id] })
  expect(res.status).toBe(202)
  await h.host.api.settled()
  return (await api(h, token, 'GET', `/api/nodes/${bridge.node_id}`)).json.data
}

describe('M2-A course creation and plan (CRT-01, CRT-02, AI-05)', () => {
  it('a chat proposal creates a real course only when confirmed; unconfirmed drafts never reach the library', async () => {
    const { h, token } = await start()
    const before = (await api(h, token, 'GET', '/api/companion/subjects')).json.data
    expect(before).toHaveLength(0)

    const asked = await ask(h, token, { message: 'I want Italian to B1', intent: 'course' })
    const events = asked.events
    expect(events.filter((e) => e.event === 'proposal').at(-1)!.data.state).toBe('ready')
    expect(events.filter((e) => e.event === 'status').map((e) => e.data.step?.key)).toEqual(expect.arrayContaining(['path', 'pace']))
    // The draft is visible in the chat, but no course exists yet.
    expect((await api(h, token, 'GET', '/api/companion/subjects')).json.data).toHaveLength(0)

    const done = events.find((e) => e.event === 'done')!.data
    const proposal = done.message.proposal.proposal
    expect(proposal.title).toBe('Italian to B1')
    expect(proposal.units).toHaveLength(2)

    const created = await api(h, token, 'POST', '/api/companion/courses', { proposal, message_id: done.message.id })
    expect(created.status).toBe(201)
    const subjects = (await api(h, token, 'GET', '/api/companion/subjects')).json.data
    expect(subjects.map((s: any) => s.title)).toEqual(['Italian to B1'])
    expect(subjects[0].format).toBe('path')

    // Confirming again with the same message is the same course, not a second one.
    const again = await api(h, token, 'POST', '/api/companion/courses', { proposal, message_id: done.message.id })
    expect(again.status).toBe(200)
    expect(again.json.data.subject_id).toBe(created.json.data.subject_id)
    expect((await api(h, token, 'GET', '/api/companion/subjects')).json.data).toHaveLength(1)
  })

  it('revising the draft sends the draft and the change back to the model, and the new path replaces it', async () => {
    const changed = { ...PROPOSAL, title: 'Italian to B2', units: [{ title: 'Fast track', topics: [{ title: 'Subjunctive basics', summary: 'Congiuntivo.' }] }] }
    let revisions = 0
    const { h, token, provider } = await start({
      propose: () => {
        revisions++
        return { pieces: inPieces(JSON.stringify(revisions === 1 ? PROPOSAL : changed)) }
      },
      chat: () => ({ pieces: inPieces('Let me revise that draft.\n```actions\n[{"type":"propose_course","revise":true,"change":"Make it B2 and one unit"}]\n```') }),
    })
    const asked = await ask(h, token, { message: 'I want Italian to B1', intent: 'course' })
    const done = asked.events.find((e) => e.event === 'done')!.data
    const second = await ask(h, token, { thread_id: done.thread_id, message: 'Make it B2 and shorter: one unit' })
    const last = second.events.find((e) => e.event === 'done')!.data
    expect(last.message.proposal.proposal.title).toBe('Italian to B2')
    expect(last.message.proposal.proposal.units).toHaveLength(1)
    // The model was shown the open draft and asked for the change.
    const proposeCall = provider.requests.filter((r) => String(r.body.messages[0].content).includes('You turn what a learner gives you')).at(-1)!
    const user = String(proposeCall.body.messages.at(-1).content)
    expect(user).toContain('THE CURRENT DRAFT')
    expect(user).toContain('Italian to B1')
    expect(user).toContain('THE CHANGE THEY ASKED FOR')
    expect(user).toContain('Make it B2')
    // Creating from the revised draft makes one course with the revised path.
    const created = await api(h, token, 'POST', '/api/companion/courses', { proposal: last.message.proposal.proposal })
    expect(created.status).toBe(201)
    const topics = (await api(h, token, 'GET', '/api/companion/topics')).json.data.filter((t: any) => t.subject_id === created.json.data.subject_id)
    expect(topics.map((t: any) => t.title)).toEqual(expect.arrayContaining(['Fast track', 'Subjunctive basics']))
  })

  it('the generated plan and pace follow the parameters: the learner sentence reaches the model and weekly time changes the pace', async () => {
    const base = { ...PROPOSAL, finish: { kind: 'date', label: 'B1', date: '2027-03-01' }, units: [{ title: 'U', topics: [{ title: 'T1' }, { title: 'T2' }, { title: 'T3' }, { title: 'T4' }] }] }
    const run = async (minutes: number) => {
      const proposal = { ...base, title: `Italian ${minutes}`, minutes_per_week: minutes }
      const p = await fakeProvider(replyFor({ propose: () => ({ pieces: inPieces(JSON.stringify(proposal)) }) }))
      providers.push(p)
      const hh = await startHost({ providerBaseUrl: p.url })
      running.push(hh)
      const tk = await login(hh.base)
      await call(hh.base, 'POST', '/api/credentials', { token: tk, body: { provider: 'deepseek', key: KEY } })
      const sentence = `I am a beginner and want Italian to B1 by 1 March 2027, I can study ${minutes} minutes a week`
      const r = await ask(hh, tk, { message: sentence, intent: 'course' })
      const user = String(p.requests.filter((q) => String(q.body.messages[0].content).includes('You turn what a learner gives you')).at(-1)!.body.messages.at(-1).content)
      const steps = r.events.filter((e) => e.event === 'status').map((e) => e.data.step?.label ?? '')
      return { user, sentence, steps, proposal: r.events.find((e) => e.event === 'done')!.data.message.proposal.proposal }
    }
    const a = await run(120)
    const b = await run(300)
    // The sentence (goal + level + deadline + weekly time) is what the model is given.
    expect(a.user).toContain(`WHAT THE LEARNER WROTE\n${a.sentence}`)
    expect(a.user).toContain('TODAY:')
    // The pace step changes with the weekly time; the draft's path follows the model output.
    const pace = (r: typeof a) => r.steps.find((l) => /min a week/.test(l))
    expect(pace(a)).toContain('5 × 25 min a week')
    expect(pace(b)).toContain('12 × 25 min a week')
    expect(a.proposal.units[0].topics).toHaveLength(4)
    expect(b.proposal.units[0].topics).toHaveLength(4)
  })
})

describe('M2-A lesson generation, blocks, editing and history (CRT-06/07/08/11/12, AI-06, CRS-08)', () => {
  it('generates every enabled non-voice block type across lessons and delivers their data intact', async () => {
    const { h, token } = await start()
    const nodes: any[] = []
    for (const title of ['Passato prossimo with essere', 'Ordering food', 'Giving directions']) {
      const { bridge } = await lessonOf(h, token, title)
      const node = await expand(h, token, bridge)
      expect(node.failure_reason, title).toBeNull()
      expect(node.status, title).toBe('ready')
      nodes.push(node)
    }
    const byType = new Map<string, any>()
    for (const node of nodes) for (const block of node.blocks) byType.set(block.type, block)
    // 19 types = ENABLED_TYPES (22) minus the voice types (audio, speaking, dialogue).
    const missing = ALL_BLOCK_TYPES.filter((t) => !byType.has(t))
    expect(missing).toEqual([])
    expect([...byType.keys()].filter((t) => ['audio', 'speaking', 'dialogue'].includes(t))).toEqual([])
    // Payloads arrive intact; interactive blocks carry their question.
    expect(byType.get('explainer').payload.markdown).toBe('Essere pairs with verbs of motion.')
    const quizNode = nodes.find((n) => n.blocks.some((b: any) => b.type === 'quiz'))
    const quiz = quizNode.blocks.find((b: any) => b.type === 'quiz')
    expect(quiz.payload.assessment_ids).toHaveLength(1)
    expect(quizNode.assessments.map((a: any) => a.kind)).toContain('mcq')
    // Answer keys never reach the page.
    for (const node of nodes) expect(JSON.stringify(node)).not.toContain('correct_option_ids')
  }, 30_000)

  // Regression guard for defect D-1 (fixed in PR #24, 8cc601d): chat-created courses allow code without being
  // pushed to write it, so a code block the model returns is kept.
  it('generates a code block in a course created from chat (D-1 guard)', async () => {
    const { h, token } = await start()
    const { bridge } = await lessonOf(h, token, 'Giving directions')
    const course = (await api(h, token, 'GET', `/api/courses/${bridge.course_id}`)).json.data
    expect(course.allows_code).toBe(true)
    const node = await expand(h, token, bridge)
    expect(node.blocks.map((b: any) => b.type)).toContain('code')
    expect(node.blocks.find((b: any) => b.type === 'code').payload.instructions_markdown).toBe('Return the sum.')
  })

  it('a voice block the model returns is dropped, never stored', async () => {
    const withVoice = { blocks: [...MANDATORY, { type: 'speaking', payload: { language: 'it', items: [{ text: 'Ciao' }, { text: 'Buongiorno' }] } }] }
    const { h, token } = await start({ lesson: () => ({ pieces: [JSON.stringify(withVoice)] }) })
    const { bridge } = await lessonOf(h, token, 'Passato prossimo with essere')
    const node = await expand(h, token, bridge)
    expect(node.status).toBe('ready')
    expect(node.blocks.map((b: any) => b.type)).not.toContain('speaking')
    expect(node.blocks).toHaveLength(MANDATORY.length)
  }, 20_000)

  it('rewriting one block changes only that block, records history, and the old version can be restored', async () => {
    const { h, token } = await start()
    const { bridge } = await lessonOf(h, token, 'Passato prossimo with essere')
    const node = await expand(h, token, bridge)
    const analogy = node.blocks.find((b: any) => b.type === 'analogy')
    const othersBefore = node.blocks.filter((b: any) => b.id !== analogy.id).map((b: any) => ({ id: b.id, type: b.type, payload: b.payload }))

    const started = await api(h, token, 'POST', `/api/nodes/${node.id}/blocks/${analogy.id}/rewrite`, { instruction: 'simpler' })
    expect(started.status).toBe(202)
    await h.host.api.settled()
    const after = (await api(h, token, 'GET', `/api/nodes/${node.id}`)).json.data
    expect(after.blocks.find((b: any) => b.id === analogy.id).payload.markdown).toBe('A new mirror.')
    expect(after.blocks.filter((b: any) => b.id !== analogy.id).map((b: any) => ({ id: b.id, type: b.type, payload: b.payload }))).toEqual(othersBefore)

    const revisions = (await api(h, token, 'GET', `/api/nodes/${node.id}/revisions`)).json.data
    expect(revisions[0].cause).toBe('rewritten')
    expect(revisions[0].summary).toContain('simpler')
    const detail = (await api(h, token, 'GET', `/api/revisions/${revisions[0].id}`)).json.data
    expect(detail.changes.counts.changed).toBeGreaterThan(0)
    const generated = revisions.find((r: any) => r.cause === 'generated')

    const restored = await api(h, token, 'POST', `/api/revisions/${generated.id}/restore`)
    expect(restored.status).toBe(200)
    const back = (await api(h, token, 'GET', `/api/nodes/${node.id}`)).json.data
    expect(back.blocks.find((b: any) => b.id === analogy.id).payload.markdown).toBe('Essere is a mirror.')
  })

  it('lesson attachments and annotations persist and can be downloaded after a restart', async () => {
    const provider = await fakeProvider(replyFor())
    providers.push(provider)
    const h = await startHost({ providerBaseUrl: provider.url })
    running.push(h)
    const token = await login(h.base)
    await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: KEY } })
    const asked = await ask(h, token, { message: 'I want Italian', intent: 'course' })
    const done = asked.events.find((e) => e.event === 'done')!.data
    const created = await call(h.base, 'POST', '/api/companion/courses', { token, body: { proposal: done.message.proposal.proposal, message_id: done.message.id } })
    const topics = (await call(h.base, 'GET', '/api/companion/topics', { token })).json.data.filter((t: any) => t.subject_id === created.json.data.subject_id)
    const topic = topics.find((t: any) => t.title === 'Passato prossimo with essere')
    const bridge = (await call(h.base, 'POST', `/api/companion/topics/${topic.id}/lesson`, { token })).json.data
    await call(h.base, 'POST', `/api/courses/${bridge.course_id}/expand`, { token, body: { node_ids: [bridge.node_id] } })
    await h.host.api.settled()
    const node = (await call(h.base, 'GET', `/api/nodes/${bridge.node_id}`, { token })).json.data

    const form = new FormData()
    form.set('file', new File([PNG as unknown as BlobPart], 'diagram.png', { type: 'image/png' }))
    form.set('caption', 'A photo from class')
    const attached = await call(h.base, 'POST', `/api/nodes/${bridge.node_id}/attachments`, { token, body: form })
    expect(attached.status).toBe(201)
    expect(attached.json.data).toMatchObject({ name: 'diagram.png', mime: 'image/png', caption: 'A photo from class' })
    const uuid = crypto.randomUUID()
    const annotations = await call(h.base, 'PUT', `/api/nodes/${bridge.node_id}/annotations`, {
      token,
      body: { annotations: [{ uuid, block_id: node.blocks[0].id, kind: 'highlight', anchor: { from: 0, to: 5 }, data: { color: 'yellow' } }] },
    })
    expect(annotations.status).toBe(200)
    expect(annotations.json.data).toHaveLength(1)

    await h.close()
    const reopened = await startHost({ dir: h.dir, providerBaseUrl: provider.url })
    running.push(reopened)
    const token2 = await login(reopened.base)
    const after = (await call(reopened.base, 'GET', `/api/nodes/${bridge.node_id}`, { token: token2 })).json.data
    expect(after.attachments).toHaveLength(1)
    expect(after.attachments[0]).toMatchObject({ uuid: attached.json.data.uuid, name: 'diagram.png', caption: 'A photo from class' })
    const file = await call(reopened.base, 'GET', `/api/attachments/${attached.json.data.uuid}/file`, { token: token2 })
    expect(file.status).toBe(200)
    expect(file.headers.get('content-type')).toBe('image/png')
    const savedAnnotations = (await call(reopened.base, 'GET', `/api/nodes/${bridge.node_id}/annotations`, { token: token2 })).json.data
    expect(savedAnnotations).toHaveLength(1)
    expect(savedAnnotations[0]).toMatchObject({ uuid, kind: 'highlight', block_id: node.blocks[0].id })
    expect((await call(reopened.base, 'DELETE', `/api/annotations/${uuid}`, { token: token2 })).status).toBe(204)
  }, 30_000)

  it('editing the lesson by hand is an optimistic lock and shows the diff in history', async () => {
    const { h, token } = await start()
    const { bridge } = await lessonOf(h, token, 'Passato prossimo with essere')
    const node = await expand(h, token, bridge)
    const blocks = node.blocks.map((b: any) => ({ id: b.id, type: b.type, payload: b.payload }))
    blocks[0].payload = { ...blocks[0].payload, markdown: 'Edited by hand.' }
    const saved = await api(h, token, 'PATCH', `/api/nodes/${node.id}`, { blocks, base_revision_id: node.current_revision_id, title: 'Edited title' })
    expect(saved.status).toBe(200)
    expect(saved.json.data.title).toBe('Edited title')
    const stale = await api(h, token, 'PATCH', `/api/nodes/${node.id}`, { title: 'Other', base_revision_id: node.current_revision_id })
    expect(stale.status).toBe(409)
    const revisions = (await api(h, token, 'GET', `/api/nodes/${node.id}/revisions`)).json.data
    expect(revisions[0].cause).toBe('edited')
    expect(revisions[0].summary).toContain('explainer')
  })

  it('regenerating a lesson keeps the old revision in history and answered questions as history', async () => {
    const { h, token } = await start()
    const { bridge } = await lessonOf(h, token, 'Ordering food')
    const node = await expand(h, token, bridge)
    const mcq = node.assessments.find((a: any) => a.kind === 'mcq')
    const tried = await api(h, token, 'POST', `/api/assessments/${mcq.id}/attempt`, { response: { option_id: 'b' } })
    expect(tried.status).toBe(201)
    expect(tried.json.data.passed).toBe(true)

    const regen = await api(h, token, 'POST', `/api/nodes/${node.id}/regenerate`, { instruction: 'shorter' })
    expect(regen.status).toBe(202)
    await h.host.api.settled()
    const after = (await api(h, token, 'GET', `/api/nodes/${node.id}`)).json.data
    expect(after.status).toBe('ready')
    expect(after.assessments.map((a: any) => a.id)).not.toContain(mcq.id)
    expect((await api(h, token, 'GET', `/api/assessments/${mcq.id}/attempts`)).json.meta.count).toBe(1)
    const revisions = (await api(h, token, 'GET', `/api/nodes/${node.id}/revisions`)).json.data
    expect(revisions[0].cause).toBe('regenerated')
  }, 20_000)

  it('a failed generation says why, can be retried, and a failed regenerate keeps the lesson', async () => {
    let fail = true
    const { h, token } = await start({ lesson: () => (fail ? { status: 401 } : { pieces: [JSON.stringify(LESSON_A)] }) })
    const { bridge } = await lessonOf(h, token, 'Passato prossimo with essere')
    await api(h, token, 'POST', `/api/courses/${bridge.course_id}/expand`, { node_ids: [bridge.node_id] })
    await h.host.api.settled()
    const failed = (await api(h, token, 'GET', `/api/nodes/${bridge.node_id}`)).json.data
    expect(failed.status).toBe('failed')
    expect(failed.failure_reason).toBeTruthy()

    fail = false
    const retry = await api(h, token, 'POST', `/api/courses/${bridge.course_id}/expand`, { node_ids: [bridge.node_id] })
    expect(retry.status).toBe(202)
    await h.host.api.settled()
    const ready = (await api(h, token, 'GET', `/api/nodes/${bridge.node_id}`)).json.data
    expect(ready.status).toBe('ready')
    expect(ready.blocks.length).toBe(LESSON_A.blocks.length)

    fail = true
    expect((await api(h, token, 'POST', `/api/nodes/${bridge.node_id}/regenerate`, { instruction: 'shorter' })).status).toBe(202)
    await h.host.api.settled()
    const kept = (await api(h, token, 'GET', `/api/nodes/${bridge.node_id}`)).json.data
    expect(kept.status).toBe('ready')
    expect(kept.blocks.length).toBe(LESSON_A.blocks.length)
    expect(kept.failure_reason).toBeTruthy()
  }, 30_000)

  it('an interrupted generation is recovered after a restart and can be retried without corruption', async () => {
    let delay = true
    const provider = await fakeProvider((body: any) => {
      const user = String(body.messages.at(-1)?.content ?? '')
      if (user.includes('ARCHETYPE:')) return delay ? { pieces: inPieces(JSON.stringify(LESSON_B), 400), delayMs: 40 } : { pieces: [JSON.stringify(LESSON_B)] }
      return replyFor()(body)
    })
    providers.push(provider)
    const h = await startHost({ providerBaseUrl: provider.url })
    running.push(h)
    const token = await login(h.base)
    await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: KEY } })
    const asked = await ask(h, token, { message: 'I want Italian', intent: 'course' })
    const done = asked.events.find((e) => e.event === 'done')!.data
    const created = await call(h.base, 'POST', '/api/companion/courses', { token, body: { proposal: done.message.proposal.proposal } })
    const topics = (await call(h.base, 'GET', '/api/companion/topics', { token })).json.data.filter((t: any) => t.subject_id === created.json.data.subject_id)
    const topic = topics.find((t: any) => t.title === 'Ordering food')
    const bridge = (await call(h.base, 'POST', `/api/companion/topics/${topic.id}/lesson`, { token })).json.data
    const expandRes = await call(h.base, 'POST', `/api/courses/${bridge.course_id}/expand`, { token, body: { node_ids: [bridge.node_id] } })
    expect(expandRes.status).toBe(202)
    // Kill the host mid-write (the provider is still streaming).
    await new Promise((r) => setTimeout(r, 150))
    await h.close()

    const reopened = await startHost({ dir: h.dir, providerBaseUrl: provider.url })
    running.push(reopened)
    const token2 = await login(reopened.base)
    const recovered = (await call(reopened.base, 'GET', `/api/nodes/${bridge.node_id}`, { token: token2 })).json.data
    expect(['stub', 'queued']).toContain(recovered.status)
    // The lesson is intact (no half-written blocks) and can be generated again.
    delay = false
    const retried = await call(reopened.base, 'POST', `/api/courses/${bridge.course_id}/expand`, { token: token2, body: { node_ids: [bridge.node_id] } })
    expect(retried.status).toBe(202)
    await reopened.host.api.settled()
    const ready = (await call(reopened.base, 'GET', `/api/nodes/${bridge.node_id}`, { token: token2 })).json.data
    expect(ready.status).toBe('ready')
    expect(ready.blocks.length).toBe(LESSON_B.blocks.length)
    const course = (await call(reopened.base, 'GET', `/api/courses/${bridge.course_id}`, { token: token2 })).json.data
    expect(course.nodes.find((n: any) => n.id === bridge.node_id)).toBeTruthy()
  }, 30_000)
})

describe('M2-A course management and progress (CRS-02/04/05/06/07/08, CRT-10)', () => {
  it('creates a course from scratch, edits fields, groups, archives/restores and deletes it cleanly', async () => {
    const { h, token } = await start()
    const subject = await api(h, token, 'POST', '/api/companion/subjects', { title: 'Linear algebra', format: 'path', source: 'manual' })
    expect(subject.status).toBe(201)
    const id = subject.json.data.id
    expect((await api(h, token, 'GET', '/api/companion/subjects')).json.data.map((s: any) => s.title)).toContain('Linear algebra')

    const edited = await api(h, token, 'PATCH', `/api/companion/subjects/${id}`, { title: 'Linear algebra I', color: 'mth', group_name: 'Year 2' })
    expect(edited.status).toBe(200)
    expect(edited.json.data).toMatchObject({ title: 'Linear algebra I', color: 'mth', group_name: 'Year 2' })
    const persisted = (await api(h, token, 'GET', '/api/companion/subjects')).json.data.find((s: any) => s.id === id)
    expect(persisted.title).toBe('Linear algebra I')

    const archived = await api(h, token, 'PATCH', `/api/companion/subjects/${id}`, { archived_at: new Date().toISOString() })
    expect(archived.status).toBe(200)
    expect(archived.json.data.archived_at).toBeTruthy()
    expect((await api(h, token, 'GET', '/api/companion/bootstrap')).json.data.subjects.find((s: any) => s.id === id).archived_at).toBeTruthy()
    const restored = await api(h, token, 'PATCH', `/api/companion/subjects/${id}`, { archived_at: null })
    expect(restored.json.data.archived_at).toBeNull()

    expect((await api(h, token, 'DELETE', `/api/companion/subjects/${id}`)).status).toBe(204)
    expect((await api(h, token, 'GET', '/api/companion/subjects')).json.data.find((s: any) => s.id === id)).toBeUndefined()
  })

  it('course path status marks and lesson progress/time persist across reload, re-login and host restart', async () => {
    const provider = await fakeProvider(replyFor())
    providers.push(provider)
    const h = await startHost({ providerBaseUrl: provider.url })
    running.push(h)
    const token = await login(h.base)
    await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: KEY } })

    const asked = await ask(h, token, { message: 'I want Italian', intent: 'course' })
    const done = asked.events.find((e) => e.event === 'done')!.data
    const created = await call(h.base, 'POST', '/api/companion/courses', { token, body: { proposal: done.message.proposal.proposal, message_id: done.message.id } })
    const topics = (await call(h.base, 'GET', '/api/companion/topics', { token })).json.data.filter((t: any) => t.subject_id === created.json.data.subject_id)
    const topic = topics.find((t: any) => t.title === 'Passato prossimo with essere')
    const bridge = (await call(h.base, 'POST', `/api/companion/topics/${topic.id}/lesson`, { token })).json.data
    await call(h.base, 'POST', `/api/courses/${bridge.course_id}/expand`, { token, body: { node_ids: [bridge.node_id] } })
    await h.host.api.settled()

    const marked = await call(h.base, 'POST', `/api/nodes/${bridge.node_id}/progress`, { token, body: { state: 'completed', time_spent_seconds: 420 } })
    expect(marked.status).toBe(200)
    expect(marked.json.data).toMatchObject({ state: 'completed', time_spent_seconds: 420 })
    expect(marked.json.data.completed_at).toBeTruthy()
    // Skipping another lesson is its own visible status.
    const secondTopic = topics.find((t: any) => t.title === 'Ordering food')
    const second = (await call(h.base, 'POST', `/api/companion/topics/${secondTopic.id}/lesson`, { token })).json.data
    const skipped = await call(h.base, 'POST', `/api/nodes/${second.node_id}/progress`, { token, body: { state: 'skipped' } })
    expect(skipped.json.data.state).toBe('skipped')

    // Re-login and a full host restart keep both statuses and the time spent.
    const token2 = await login(h.base)
    expect((await call(h.base, 'GET', `/api/nodes/${bridge.node_id}`, { token: token2 })).json.data.progress).toMatchObject({ state: 'completed', time_spent_seconds: 420 })
    await h.close()
    const reopened = await startHost({ dir: h.dir, providerBaseUrl: provider.url })
    running.push(reopened)
    const token3 = await login(reopened.base)
    const after = (await call(reopened.base, 'GET', `/api/nodes/${bridge.node_id}`, { token: token3 })).json.data
    expect(after.progress).toMatchObject({ state: 'completed', time_spent_seconds: 420 })
    expect((await call(reopened.base, 'GET', `/api/nodes/${second.node_id}`, { token: token3 })).json.data.progress.state).toBe('skipped')
    const course = (await call(reopened.base, 'GET', `/api/courses/${bridge.course_id}`, { token: token3 })).json.data
    expect(course.nodes.find((n: any) => n.id === bridge.node_id).progress.state).toBe('completed')
  }, 30_000)

  it('a completed lesson marks the course path state and shows in the course view', async () => {
    const { h, token } = await start()
    const { bridge, topic } = await lessonOf(h, token, 'Ordering food')
    const node = await expand(h, token, bridge)
    const mcq = node.assessments.find((a: any) => a.kind === 'mcq')
    await api(h, token, 'POST', `/api/assessments/${mcq.id}/attempt`, { response: { option_id: 'b' } })
    const done = (await api(h, token, 'GET', `/api/nodes/${node.id}`)).json.data
    expect(done.progress.state).toBe('completed')
    const course = (await api(h, token, 'GET', `/api/courses/${bridge.course_id}`)).json.data
    const row = course.nodes.find((n: any) => n.id === node.id)
    expect(row.progress.state).toBe('completed')
    expect(row.title).toBe(topic.title)
    // The path keeps the official study order and a time estimate per step (AC-CRS-02).
    const subtopics = course.nodes.filter((n: any) => n.track === 'subtopic').sort((a: any, b: any) => a.layer - b.layer || a.position - b.position)
    expect(subtopics.map((n: any) => n.title)).toEqual(['Passato prossimo with essere', 'Ordering food', 'Giving directions'])
    expect(subtopics.every((n: any) => n.estimated_minutes > 0)).toBe(true)
  })
})

describe('M2-A materials, extraction and Today (CRT-03, AI-04, HOME-02)', () => {
  const fileForm = (bytes: Uint8Array | Buffer, name: string, type: string) => {
    const form = new FormData()
    form.set('file', new File([bytes as unknown as BlobPart], name, { type }))
    return form
  }

  it('uploads parseable material types, reads them when proposing, and refuses unreadable types with a reason', async () => {
    const provider = await fakeProvider(replyFor())
    providers.push(provider)
    const h = await startHost({ providerBaseUrl: provider.url })
    running.push(h)
    const token = await login(h.base)
    await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: KEY } })

    const upload = async (bytes: Uint8Array | Buffer, name: string, type: string) => call(h.base, 'POST', '/api/companion/items/upload', { token, body: fileForm(bytes, name, type) })

    const pdf = await upload(makePdf([{ lines: ['Hash tables resolve collisions with chaining.'] }]), 'lecture.pdf', 'application/pdf')
    expect(pdf.status).toBe(201)
    const md = await upload(Buffer.from('# Trees\n\nA binary search tree keeps order.\n'), 'notes.md', 'text/markdown')
    expect(md.status).toBe(201)
    const txt = await upload(Buffer.from('Stacks are last in first out.\n'), 'stacks.txt', 'text/plain')
    expect(txt.status).toBe(201)
    const pptx = await upload(makePptx(), 'deck.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation')
    expect(pptx.status).toBe(201)

    let docx: any = null
    try {
      const bytes = readFileSync(join(process.cwd(), 'showcase', 'sources', 'boba-day-one', 'mutiara-tea-bar-SOP.docx'))
      docx = await upload(bytes, 'sop.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      expect(docx.status).toBe(201)
    } catch { /* fixture absent in a trimmed checkout */ }

    // HTML is accepted through server-side text extraction: stored as plain text, never as markup (R5).
    const html = await upload(Buffer.from('<!doctype html><html><body><script>alert(1)</script><p>Graphs connect nodes with edges.</p></body></html>'), 'page.html', 'text/html')
    expect(html.status).toBe(201)
    expect(html.json.data).toMatchObject({ kind: 'file', title: 'page.html', meta: { mime: 'text/plain', source_mime: 'text/html', extracted: true } })
    // Images, audio, video and unsupported office sheets upload as attachments but cannot be read by a text model.
    const png = await upload(PNG, 'photo.png', 'image/png')
    expect(png.status).toBe(201)
    const audio = await upload(Buffer.concat([Buffer.from('ID3'), Buffer.from('fake mp3 body')]), 'clip.mp3', 'audio/mpeg')
    expect(audio.status).toBe(201)
    const video = await upload(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('fake webm')]), 'clip.webm', 'video/webm')
    expect(video.status).toBe(201)
    const xlsx = await upload(Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('fake xlsx body')]), 'sheet.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(xlsx.status).toBe(201)

    // Proposing from readable material reads the text; the source list records what was read.
    const readable = [pdf, md, txt, pptx, ...(docx ? [docx] : []), html].map((r: any) => r.json.data.id as string)
    const proposed = await call(h.base, 'POST', '/api/companion/courses/propose', { token, body: { text: 'Make a course from these notes', item_ids: readable } })
    expect(proposed.status).toBe(200)
    const userPrompt = String(provider.requests.filter((r) => String(r.body.messages[0].content).includes('You turn what a learner gives you')).at(-1)!.body.messages.at(-1).content)
    expect(userPrompt).toContain('Hash tables resolve collisions')
    expect(userPrompt).toContain('binary search tree')
    expect(userPrompt).toContain('Stacks are last in first out')
    expect(userPrompt).toContain('Graphs connect nodes with edges')
    expect(userPrompt).not.toContain('alert(1)')
    expect(userPrompt).toContain('Hash functions')
    if (docx) expect(userPrompt).toContain('Mutiara')
    const sources = proposed.json.data.sources
    for (const id of readable) expect(sources.find((s: any) => s.item_id === id).read).toBe(true)

    // An unreadable-only attachment is refused with an explicit message, not a silent empty course.
    const imageOnly = await call(h.base, 'POST', '/api/companion/courses/propose', { token, body: { item_ids: [png.json.data.id] } })
    expect(imageOnly.status).toBe(422)
    expect(imageOnly.json.errors.item_ids[0]).toMatch(/couldn't read anything/i)
    // An unreadable file alongside a sentence is listed as not read, and the course is still drafted.
    const mixed = await call(h.base, 'POST', '/api/companion/courses/propose', { token, body: { text: 'Teach me from this', item_ids: [png.json.data.id, audio.json.data.id, video.json.data.id, xlsx.json.data.id] } })
    expect(mixed.status).toBe(200)
    for (const item of [png, audio, video, xlsx]) expect(mixed.json.data.sources.find((s: any) => s.item_id === item.json.data.id)).toMatchObject({ read: false })
  })

  it('extracts a date from pasted text only after the user confirms: the suggestion is pending, apply creates the deadline', async () => {
    const fact = {
      type: 'deadline.create',
      title: 'Midterm exam',
      kind: 'midterm',
      course_code: null,
      course_title: null,
      when: { year: 2027, month: 1, day: 15, time: '09:00' },
      scope: null,
      weight_pct: 30,
      location: 'Hall A',
      evidence: 'Midterm exam on 15 January 2027 at 9:00 in Hall A',
    }
    const { h, token } = await start({ signals: () => ({ pieces: [JSON.stringify({ facts: [fact] })] }) })
    const subject = await api(h, token, 'POST', '/api/companion/subjects', { title: 'Databases', code: 'DB101', format: 'path' })
    const res = await api(h, token, 'POST', '/api/companion/ingest/text', { text: 'Announcement: Midterm exam on 15 January 2027 at 9:00 in Hall A. It counts for 30%.', channel: 'manual', subject_id: subject.json.data.id })
    expect(res.status).toBe(200)
    expect(res.json.data).toHaveLength(1)
    expect(res.json.data[0].status).toBe('pending')
    const signalId = res.json.data[0].id
    // Nothing is written to deadlines until the user confirms.
    expect((await api(h, token, 'GET', '/api/companion/deadlines')).json.data.filter((d: any) => d.subject_id === subject.json.data.id)).toHaveLength(0)

    const applied = await api(h, token, 'POST', `/api/companion/signals/${signalId}/apply`, {})
    expect(applied.status).toBe(200)
    expect(applied.json.data.deadlines).toHaveLength(1)
    expect(applied.json.data.deadlines[0]).toMatchObject({ title: 'Midterm exam', kind: 'midterm', weight_pct: 30 })
    const deadlines = (await api(h, token, 'GET', '/api/companion/deadlines')).json.data.filter((d: any) => d.subject_id === subject.json.data.id)
    expect(deadlines).toHaveLength(1)
    expect(deadlines[0].sources[0].evidence).toContain('Midterm exam on 15 January 2027')
    // The Today view counts the pending inbox, and the deadline's due-soon list once it is near.
    expect((await api(h, token, 'GET', '/api/companion/today')).json.data.inbox_count).toBe(0)
  })

  // Regression guard for defect D-2 (fixed in PR #24, 8cc601d): a chat course made from uploads builds grounding
  // chunks from its attached files, the writer prompt carries MATERIAL EXCERPTS, and returned citations are kept.
  it('a course made from an uploaded PDF grounds its lessons in the material and keeps citations (D-2 guard)', async () => {
    const cited = { blocks: LESSON_A.blocks.map((b, i) => (i === 0 ? { ...b, source_material_ids: [1] } : b)) }
    const rewritten = { blocks: [{ type: 'explainer', payload: { markdown: 'Hash tables chain their collisions.' }, source_material_ids: [1] }] }
    const provider = await fakeProvider(replyFor({
      lesson: () => ({ pieces: [JSON.stringify(cited)] }),
      rewrite: () => ({ pieces: [JSON.stringify(rewritten)] }),
    }))
    providers.push(provider)
    const h = await startHost({ providerBaseUrl: provider.url })
    running.push(h)
    const token = await login(h.base)
    await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: KEY } })
    const form = new FormData()
    form.set('file', new File([makePdf([{ lines: ['Hash tables resolve collisions with chaining.'] }]) as unknown as BlobPart], 'lecture.pdf', { type: 'application/pdf' }))
    const pdf = (await call(h.base, 'POST', '/api/companion/items/upload', { token, body: form })).json.data
    const proposed = await api(h, token, 'POST', '/api/companion/courses/propose', { text: 'Make a course from this lecture', item_ids: [pdf.id] })
    expect(proposed.status).toBe(200)
    expect(proposed.json.data.sources.find((s: any) => s.item_id === pdf.id).read).toBe(true)
    const created = await api(h, token, 'POST', '/api/companion/courses', { proposal: proposed.json.data, item_ids: [pdf.id] })
    expect(created.status).toBe(201)
    const topics = (await api(h, token, 'GET', '/api/companion/topics')).json.data.filter((t: any) => t.subject_id === created.json.data.subject_id)
    const topic = topics.find((t: any) => t.parent_id)
    const bridge = (await api(h, token, 'POST', `/api/companion/topics/${topic.id}/lesson`)).json.data
    const expanded = await api(h, token, 'POST', `/api/courses/${bridge.course_id}/expand`, { node_ids: [bridge.node_id] })
    expect(expanded.status).toBe(202)
    await h.host.api.settled()
    const node = (await api(h, token, 'GET', `/api/nodes/${bridge.node_id}`)).json.data
    expect(node.status).toBe('ready')
    // The prompt was grounded in the uploaded PDF and the returned citation was kept on the block.
    const expandPrompt = String(provider.requests.filter((r) => String(r.body.messages.at(-1).content).includes('ARCHETYPE:')).at(-1)!.body.messages.at(-1).content)
    expect(expandPrompt).toContain('MATERIAL EXCERPTS')
    expect(expandPrompt).toContain('Hash tables resolve collisions with chaining.')
    expect(node.blocks[0].source_material_ids).toEqual([1])

    // A rewritten block is grounded in the same material and keeps the citation (AC-CRT-08 / AC-CRT-09).
    const explainer = node.blocks.find((b: any) => b.type === 'explainer')
    const rewrite = await api(h, token, 'POST', `/api/nodes/${node.id}/blocks/${explainer.id}/rewrite`, { instruction: 'shorter' })
    expect(rewrite.status).toBe(202)
    await h.host.api.settled()
    const rewritePrompt = String(provider.requests.filter((r) => String(r.body.messages.at(-1).content).includes('THE PART TO REWRITE')).at(-1)!.body.messages.at(-1).content)
    expect(rewritePrompt).toContain('MATERIAL EXCERPTS')
    const after = (await api(h, token, 'GET', `/api/nodes/${node.id}`)).json.data
    const rewrittenBlock = after.blocks.find((b: any) => b.id === explainer.id)
    expect(rewrittenBlock.payload.markdown).toBe('Hash tables chain their collisions.')
    expect(rewrittenBlock.source_material_ids).toEqual([1])
  }, 30_000)

  it('reads an exam timetable PDF: extracts the exam for the student course and needs confirmation', async () => {
    const row = '15/01/2027 09:00 DB101 Databases Hall A'
    const { h, token } = await start({
      signals: () => ({ pieces: [JSON.stringify({ facts: [{ type: 'deadline.create', course_code: 'DB101', course_title: 'Databases', title: 'Final exam', kind: 'final', when: { day: 15, month: 1, year: 2027, time: '09:00' }, location: 'Hall A', weight_pct: 50, evidence: row }] })] }),
    })
    const subject = await api(h, token, 'POST', '/api/companion/subjects', { title: 'Databases', code: 'DB101', format: 'path' })
    const pdf = makePdf([{ lines: ['Exam timetable', 'Date Time Code Course Venue', row] }])
    const form = new FormData()
    form.set('file', new File([pdf as unknown as BlobPart], 'timetable.pdf', { type: 'application/pdf' }))
    form.set('subject_id', subject.json.data.id)
    const res = await call(h.base, 'POST', '/api/companion/ingest/file', { token, body: form })
    expect(res.status).toBe(200)
    expect(res.json.data).toHaveLength(1)
    expect(res.json.data[0].status).toBe('pending')
    expect(res.json.data[0].facts[0].payload).toMatchObject({ kind: 'final', title: 'Final exam', weight_pct: 50, location: 'Hall A' })
    // Still nothing written until the learner confirms.
    expect((await api(h, token, 'GET', '/api/companion/deadlines')).json.data.filter((d: any) => d.subject_id === subject.json.data.id)).toHaveLength(0)
    const applied = await api(h, token, 'POST', `/api/companion/signals/${res.json.data[0].id}/apply`, {})
    expect(applied.status).toBe(200)
    expect(applied.json.data.deadlines).toHaveLength(1)
    expect(applied.json.data.deadlines[0]).toMatchObject({ title: 'Final exam', kind: 'final' })
  })

  it('Today reflects a created, completed and postponed task on refresh', async () => {
    const { h, token } = await start()
    const today = new Date()
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    const subject = await api(h, token, 'POST', '/api/companion/subjects', { title: 'Databases', format: 'path' })

    const created = await api(h, token, 'POST', '/api/companion/plan-tasks', { date, subject_id: subject.json.data.id, kind: 'own', title: 'Revise joins', minutes: 25 })
    expect(created.status).toBe(201)
    const id = created.json.data.id
    let view = (await api(h, token, 'GET', `/api/companion/today?date=${date}`)).json.data
    expect(view.plan.tasks.map((t: any) => t.title)).toContain('Revise joins')
    expect(view.plan.tasks.find((t: any) => t.id === id).done_at).toBeNull()

    const doneAt = new Date().toISOString()
    const completed = await api(h, token, 'PATCH', `/api/companion/plan-tasks/${id}`, { done_at: doneAt })
    expect(completed.status).toBe(200)
    view = (await api(h, token, 'GET', `/api/companion/today?date=${date}`)).json.data
    expect(view.plan.tasks.find((t: any) => t.id === id).done_at).toBeTruthy()

    // Postpone the task to tomorrow: it leaves today's plan and lands on tomorrow's.
    const tomorrow = new Date(today.getTime() + 86_400_000)
    const nextDate = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`
    const moved = await api(h, token, 'PATCH', `/api/companion/plan-tasks/${id}`, { date: nextDate })
    expect(moved.status).toBe(200)
    view = (await api(h, token, 'GET', `/api/companion/today?date=${date}`)).json.data
    expect(view.plan.tasks.find((t: any) => t.id === id)).toBeUndefined()
    const next = (await api(h, token, 'GET', `/api/companion/today?date=${nextDate}`)).json.data
    expect(next.plan.tasks.find((t: any) => t.id === id).title).toBe('Revise joins')

    // A deadline due soon shows in Today's due list.
    const exam = await api(h, token, 'POST', '/api/companion/deadlines', { subject_id: subject.json.data.id, kind: 'quiz', title: 'Quiz 1', due_at: new Date(Date.now() + 2 * 86_400_000).toISOString() })
    expect(exam.status).toBe(201)
    view = (await api(h, token, 'GET', `/api/companion/today?date=${date}`)).json.data
    expect(view.due_soon.map((d: any) => d.deadline.title)).toContain('Quiz 1')
  })
})
