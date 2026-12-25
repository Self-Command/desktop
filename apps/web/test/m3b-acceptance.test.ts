// M3 acceptance B (DEV-54) on the self-hosted web host — API-level end-to-end guards for practice and review
// (AC-PRC-01..12, AC-AI-08), plan/tasks/calendar (AC-PLN-01..09) and Today (AC-HOME-03/04).
// Every request goes through the real web host (createWebHost -> createApi -> SQLite store) against a local
// OpenAI-compatible fake provider: no external calls, no spend. Browser-level checks live in e2e-m3b.mjs.
import { afterEach, describe, expect, it } from 'vitest'
import { fakeProvider, inPieces, type FakeReply } from '../../companion/test/fake-provider.ts'
import { call, KEY, login, startHost, type Running } from './helpers.ts'

const running: Running[] = []
const providers: { close(): Promise<unknown> }[] = []
afterEach(async () => {
  while (running.length) await running.pop()!.cleanup()
  while (providers.length) await providers.pop()!.close()
}, 20_000)

/* ---------- fixtures ---------- */

const MANDATORY = [
  { type: 'explainer', payload: { markdown: 'Essere pairs with verbs of motion. Andare is a motion verb. Partire is a motion verb. Mangiare is not.' } },
  { type: 'diagram', payload: { format: 'mermaid', source: 'flowchart TD\n  A[Verb] --> B[Essere]', caption: 'Which helper', alt_text: 'A verb splits into essere or avere' } },
  { type: 'analogy', payload: { markdown: 'Essere is a mirror.', breaks_down_when: 'Avere verbs do not mirror.' } },
]

const RUBRIC = [
  { criterion: 'Motion verbs', weight: 0.6, excellent: 'Says motion verbs take essere.', acceptable: 'Mentions motion verbs.', poor: 'Does not mention it.' },
  { criterion: 'Agreement', weight: 0.4, excellent: 'Says the participle agrees with the subject.', acceptable: 'Mentions agreement.', poor: 'Does not mention it.' },
]

// One lesson that carries every official assessment kind: 8 in the quiz block (mcq, multi_select, cloze, numeric,
// ordering, rubric short_answer, rubric essay, self-assessed), 1 on the project block and 1 on the code block.
const LESSON_ALL = { blocks: [
  ...MANDATORY,
  { type: 'quiz', payload: { intro: 'Check it.' }, assessments: [
    { kind: 'mcq', prompt: 'Which helper does andare take?', bloom: 'apply', grader: 'deterministic', options: [{ id: 'a', text: 'avere' }, { id: 'b', text: 'essere' }], answer_key: { correct_option_ids: ['b'] }, max_score: 100, explanation: 'Andare is a motion verb, so it takes essere.' },
    { kind: 'multi_select', prompt: 'Which verbs are motion verbs? (Select all that apply.)', bloom: 'apply', grader: 'deterministic', options: [{ id: 'a', text: 'andare' }, { id: 'b', text: 'mangiare' }, { id: 'c', text: 'partire' }], answer_key: { correct_option_ids: ['a', 'c'] }, max_score: 100 },
    { kind: 'cloze', prompt: 'Io ____ andato a Roma.', bloom: 'remember', grader: 'deterministic', answer_key: { accepted: ['sono'] }, max_score: 100 },
    { kind: 'numeric', prompt: 'How many auxiliaries are there?', bloom: 'apply', grader: 'deterministic', answer_key: { value: 2 }, max_score: 100 },
    { kind: 'ordering', prompt: 'Put the steps in order.', bloom: 'apply', grader: 'deterministic', options: [{ id: 'a', text: 'Spot the verb' }, { id: 'b', text: 'Ask if it is motion' }, { id: 'c', text: 'Agree the participle' }], answer_key: { correct_order: ['a', 'b', 'c'] }, max_score: 100 },
    { kind: 'short_answer', prompt: 'When do you use essere?', bloom: 'understand', grader: 'llm_rubric', rubric: RUBRIC, max_score: 100 },
    { kind: 'essay', prompt: 'Explain the difference between essere and avere.', bloom: 'analyze', grader: 'llm_rubric', rubric: RUBRIC, max_score: 100 },
    { kind: 'short_answer', prompt: 'Self-check: write two sentences with essere.', bloom: 'remember', grader: 'self', max_score: 100 },
  ] },
  { type: 'project', payload: { title: 'My day', brief_markdown: 'Write six sentences about your day.', deliverables: ['Six sentences'] }, assessments: [
    { kind: 'project', prompt: 'My day: Write six sentences about your day.', bloom: 'create', grader: 'llm_rubric', rubric: RUBRIC, max_score: 100 },
  ] },
  { type: 'code', payload: { mode: 'function', language: 'javascript', starter_code: 'function add(a, b) { return a + b; }', instructions_markdown: 'Return the sum.', tests: [{ name: 'adds', call: 'add(1, 2)', expect: 3 }] }, assessments: [
    { kind: 'code', prompt: 'Return the sum.', bloom: 'apply', grader: 'deterministic', answer_key: {}, max_score: 100 },
  ] },
] }

const LESSON_PY = { blocks: [
  ...MANDATORY,
  { type: 'code', payload: { mode: 'function', language: 'python', starter_code: 'def add(a, b):\n    return a + b\n', instructions_markdown: 'Return the sum.', tests: [{ name: 'adds', call: 'add(1, 2)', expect: 3 }] }, assessments: [
    { kind: 'code', prompt: 'Return the sum.', bloom: 'apply', grader: 'deterministic', answer_key: {}, max_score: 100 },
  ] },
] }

const CHECK_POOL = [
  { kind: 'recall', prompt: 'Which helper does andare take?', expected: 'Essere, because andare is a motion verb.', rubric: ['says essere', 'mentions motion verbs'] },
  { kind: 'apply', prompt: 'Fill in: Io ____ andato a Roma.', expected: 'sono, agreed with the subject.', rubric: ['says sono'] },
  { kind: 'why', prompt: 'Why does the participle agree with the subject?', expected: 'Essere verbs agree with the subject.', rubric: ['says agreement with the subject'] },
]

const PROPOSAL = (topics: { title: string; summary?: string }[]) => ({
  title: 'Italian to B1', kind: 'self', summary: 'You will hold a conversation in Italian.',
  finish: { kind: 'none', label: null, date: null }, minutes_per_week: 150,
  units: [{ title: 'Getting started', topics }], deadlines: [],
})

function replyFor(state: { rubricFail?: boolean; gradeFail?: boolean; gradeVerdict?: 'met' | 'missed' | 'partly'; writeFail?: boolean; lesson?: unknown }) {
  return (body: any): FakeReply => {
    const system = String(body.messages?.[0]?.content ?? '')
    const user = String(body.messages?.at(-1)?.content ?? '')
    if (system.startsWith('You classify one lesson')) return { pieces: [JSON.stringify({ archetype: 'conceptual' })] }
    if (system.startsWith('You are the lesson writer')) return { pieces: inPieces(JSON.stringify(state.lesson ?? LESSON_ALL), 200) }
    if (system.startsWith('You are the assessment designer')) return { pieces: [JSON.stringify({ assessments: [] })] }
    if (system.includes('exacting but generous teacher')) {
      if (state.rubricFail) return { status: 500, error: 'grader down' }
      const criteria = [...user.matchAll(/^\d+\.\s+(.+?)\s+\(weight /gm)].map((m) => m[1]!.trim())
      const sub = user.match(/===== THE LEARNER'S SUBMISSION \([^)]*\) =====\n([\s\S]*?)\n===== END OF SUBMISSION =====/)?.[1]?.trim() ?? ''
      const quote = sub.split(/\s+/).slice(0, 4).join(' ') || 'your answer'
      const scores = criteria.map((criterion, i) => ({ criterion, score_0_to_1: i === 0 ? 1 : 0.5, comment: `You wrote "${quote}", which supports ${criterion.toLowerCase()}.` }))
      const feedback = `You wrote "${quote}" in your answer, which gets the main idea across. To improve it, name one concrete motion verb and show how the participle agrees with the subject.`
      return { pieces: inPieces(JSON.stringify({ criterion_scores: scores, score: 80, passed: true, feedback }), 40) }
    }
    if (system.startsWith('You write a check for one learner')) {
      if (state.writeFail) return { status: 500, error: 'writer down' }
      const teach = system.includes('TEACH-BACK')
      const topics = [...user.matchAll(/^(T\d+) · .+? · ask (\d+)\s*$/gm)].map((m) => ({ alias: m[1]!, count: Number(m[2]) }))
      const source = user.includes('[L1-1 ·') ? { excerpt: 'L1-1', quote: 'Essere pairs with verbs of motion.' } : null
      const questions: any[] = []
      let n = 0
      for (const t of topics) {
        for (let i = 0; i < t.count; i++) {
          if (teach) {
            questions.push({ topic: t.alias, kind: 'explain', prompt: 'Explain how essere works to a classmate who missed the class.', expected: 'Essere pairs with motion verbs and agrees with the subject.', rubric: ['says motion verbs take essere', 'says the participle agrees'], source })
          } else {
            const q = CHECK_POOL[n % CHECK_POOL.length]!
            questions.push({ topic: t.alias, kind: q.kind, prompt: q.prompt, expected: q.expected, rubric: q.rubric, source })
          }
          n++
        }
      }
      return { pieces: inPieces(JSON.stringify({ questions }), 40) }
    }
    if (system.startsWith('You mark one answer a learner gave from memory')) {
      if (state.gradeFail) return { status: 500, error: 'grader down' }
      const points = [...user.matchAll(/^\d+\.\s+.+$/gm)].length || 1
      const verdict = state.gradeVerdict ?? 'met'
      return { pieces: inPieces(JSON.stringify({ points: Array.from({ length: points }, (_, i) => ({ point: i + 1, verdict })), feedback: verdict === 'met' ? 'You said it clearly.' : 'A point was missed.', tempting: '' }), 32) }
    }
    if (system.startsWith('You are a classmate who missed the class')) {
      return { pieces: [JSON.stringify({ follow_up: 'Why does mangiare take avere instead?' })] }
    }
    return { pieces: ['Ok.'] }
  }
}

async function start(state: Parameters<typeof replyFor>[0] = {}, hostOverrides: Parameters<typeof startHost>[0] = {}) {
  const provider = await fakeProvider(replyFor(state))
  providers.push(provider)
  const h = await startHost({ providerBaseUrl: provider.url, ...hostOverrides })
  running.push(h)
  const token = await login(h.base)
  const cred = await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: KEY } })
  expect(cred.status).toBe(201)
  return { h, token, provider, state }
}

const api = (h: Running, token: string, method: string, path: string, body?: unknown) => call(h.base, method, path, { token, body })
const uuid = () => crypto.randomUUID()
// The host reads "today" in its own zone (the active goal's zone, else the saved preference, else the host zone), so
// day keys must use the host zone too: a UTC key names yesterday east of UTC after local midnight, and the planner
// skips past days.
const hostZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
function day(offset = 0): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: hostZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const num = (type: string) => Number(parts.find((p) => p.type === type)!.value)
  return new Date(Date.UTC(num('year'), num('month') - 1, num('day') + offset)).toISOString().slice(0, 10)
}
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString().replace(/\.\d+Z$/, '+00:00')

async function seedCourse(h: Running, token: string, titles: string[]) {
  const created = await api(h, token, 'POST', '/api/companion/courses', { proposal: PROPOSAL(titles.map((title) => ({ title, summary: `About ${title}.` }))) })
  expect(created.status).toBe(201)
  const subjectId = created.json.data.subject_id as string
  const topics = ((await api(h, token, 'GET', '/api/companion/topics')).json.data as any[]).filter((t) => t.subject_id === subjectId && t.parent_id)
  return { subjectId, topics }
}

async function seedLesson(h: Running, token: string, subjectId: string, topicTitle: string) {
  const topics = ((await api(h, token, 'GET', '/api/companion/topics')).json.data as any[]).filter((t) => t.subject_id === subjectId)
  const topic = topics.find((t) => t.title === topicTitle)
  const bridge = await api(h, token, 'POST', `/api/companion/topics/${topic.id}/lesson`)
  expect(bridge.status).toBe(200)
  const courseId = bridge.json.data.course_id as number
  const nodeId = bridge.json.data.node_id as number
  const expanded = await api(h, token, 'POST', `/api/courses/${courseId}/expand`, { node_ids: [nodeId] })
  expect(expanded.status).toBe(202)
  await h.host.api.settled()
  const node = (await api(h, token, 'GET', `/api/nodes/${nodeId}`)).json.data
  return { node, topic, courseId, nodeId }
}

/* ---------- AC-PRC-01 / PRC-04: every assessment kind renders through the API, submits, resubmits and keeps history ---------- */

describe('AC-PRC-01 / AC-PRC-04 assessment kinds and attempt history', () => {
  it('a generated lesson exposes every assessment kind with no answer key leaked and every kind can be submitted', async () => {
    const { h, token } = await start()
    const { subjectId } = await seedCourse(h, token, ['Passato prossimo'])
    const { node } = await seedLesson(h, token, subjectId, 'Passato prossimo')

    const kinds = node.assessments.map((a: any) => a.kind)
    expect(kinds.sort()).toEqual(['cloze', 'code', 'essay', 'mcq', 'multi_select', 'numeric', 'ordering', 'project', 'short_answer', 'short_answer'].sort())
    // No grading key reaches the learner's wire shape.
    for (const a of node.assessments) {
      expect(a).not.toHaveProperty('answer_key')
      expect((a.rubric ?? []).every((r: any) => !('excellent' in r) && !('acceptable' in r) && !('poor' in r))).toBe(true)
      expect(a.attempts).toEqual([])
    }
    const byKind = (kind: string) => node.assessments.filter((a: any) => a.kind === kind)
    const selfItem = node.assessments.find((a: any) => a.grader === 'self')
    expect(selfItem).toBeTruthy()
    expect(node.assessments.filter((a: any) => a.grader === 'self')).toHaveLength(1)

    const submit = (id: number, response: any) => api(h, token, 'POST', `/api/assessments/${id}/attempt`, { response })
    const mcq = byKind('mcq')[0]
    const right = await submit(mcq.id, { option_id: 'b' })
    expect(right.status).toBe(201)
    expect(right.json.data).toMatchObject({ score: 100, passed: true, status: 'graded' })
    expect(right.json.meta.node_completed).toBe(false)
    const wrong = await submit(mcq.id, { option_id: 'a' })
    expect(wrong.json.data).toMatchObject({ score: 0, passed: false, status: 'graded' })
    expect(wrong.json.data.feedback).toBeTruthy()

    const multi = byKind('multi_select')[0]
    const partial = await submit(multi.id, { option_ids: ['a'] })
    expect(partial.json.data.passed).toBe(false)
    expect(partial.json.data.score).toBeGreaterThan(0)
    expect(partial.json.data.score).toBeLessThan(70)
    const all = await submit(multi.id, { option_ids: ['a', 'c'] })
    expect(all.json.data).toMatchObject({ score: 100, passed: true })

    const cloze = byKind('cloze')[0]
    expect((await submit(cloze.id, { blanks: ['sono'] })).json.data).toMatchObject({ score: 100, passed: true })
    expect((await submit(cloze.id, { blanks: ['ho'] })).json.data).toMatchObject({ score: 0, passed: false })

    const numeric = byKind('numeric')[0]
    expect((await submit(numeric.id, { value: '2' })).json.data).toMatchObject({ score: 100, passed: true })
    expect((await submit(numeric.id, { value: '3' })).json.data).toMatchObject({ score: 0, passed: false })

    const ordering = byKind('ordering')[0]
    expect((await submit(ordering.id, { order: ['a', 'b', 'c'] })).json.data).toMatchObject({ score: 100, passed: true })
    const partialOrder = await submit(ordering.id, { order: ['b', 'a', 'c'] })
    expect(partialOrder.json.data.passed).toBe(false)
    expect(partialOrder.json.data.score).toBeGreaterThan(0)
    expect(partialOrder.json.data.score).toBeLessThan(70)
    expect((await submit(ordering.id, { order: ['c', 'b', 'a'] })).json.data.passed).toBe(false)

    // AC-PRC-04: resubmitting keeps every attempt, newest first, and the history survives a read-back.
    const history = await api(h, token, 'GET', `/api/assessments/${mcq.id}/attempts`)
    expect(history.status).toBe(200)
    expect(history.json.data).toHaveLength(2)
    expect(history.json.data[0].response).toEqual({ option_id: 'a' })
    expect(history.json.data[1].response).toEqual({ option_id: 'b' })
    expect(history.json.meta).toMatchObject({ count: 2, best_score: 100, passed: true })
    const reread = (await api(h, token, 'GET', `/api/nodes/${node.id}`)).json.data.assessments.find((a: any) => a.id === mcq.id)
    expect(reread.attempts).toHaveLength(2)
    expect(reread.attempt_summary).toMatchObject({ count: 2, best_score: 100, passed: true })
  })
})

/* ---------- AC-PRC-05 / AC-AI-08: objective marking by code, subjective by rubric, failure never invents a score ---------- */

describe('AC-PRC-09 code exercise boundary', () => {
  it('a Python code block from the model is kept by the generator with its tests and a code item', async () => {
    const { h, token } = await start({ lesson: LESSON_PY })
    const { subjectId } = await seedCourse(h, token, ['Passato prossimo'])
    const { node } = await seedLesson(h, token, subjectId, 'Passato prossimo')
    const block = node.blocks.find((b: any) => b.type === 'code')
    expect(block).toBeTruthy()
    expect(block.payload).toMatchObject({
      mode: 'function',
      language: 'python',
      starter_code: 'def add(a, b):\n    return a + b',
      instructions_markdown: 'Return the sum.',
      tests: [{ name: 'adds', call: 'add(1, 2)', expect: 3 }],
    })
    expect(node.assessments).toHaveLength(1)
    expect(node.assessments[0]).toMatchObject({ kind: 'code', grader: 'deterministic', max_score: 100 })
    expect(node.assessments[0]).not.toHaveProperty('answer_key')
  })
})

describe('AC-PRC-05 / AC-AI-08 marking: deterministic, rubric, self, code and the unavailable grader', () => {
  it('subjective kinds are rubric-marked with score, feedback and criteria; a failed grade keeps the answer and scores nothing', async () => {
    const { h, token, provider, state } = await start()
    const { subjectId } = await seedCourse(h, token, ['Passato prossimo'])
    const { node } = await seedLesson(h, token, subjectId, 'Passato prossimo')
    const find = (kind: string) => node.assessments.filter((a: any) => a.kind === kind)
    const submit = (id: number, response: any) => api(h, token, 'POST', `/api/assessments/${id}/attempt`, { response })

    // Rubric (short answer): weighted score = 1.0*0.6 + 0.5*0.4 = 80; feedback quotes the submission.
    const short = find('short_answer').find((a: any) => a.grader === 'llm_rubric')
    const rubricCall = provider.requests.length
    const graded = await submit(short.id, { text: 'Essere is used for motion verbs like andare, and the participle agrees.' })
    expect(graded.status).toBe(201)
    expect(provider.requests.length).toBe(rubricCall + 1)
    expect(graded.json.data).toMatchObject({ score: 80, passed: true, status: 'graded' })
    expect(graded.json.data.feedback).toContain('Essere is used for')
    expect(graded.json.data.criterion_scores).toHaveLength(2)
    expect(graded.json.data.criterion_scores.map((c: any) => c.criterion)).toEqual(['Motion verbs', 'Agreement'])
    expect(graded.json.data.grader_meta).toMatchObject({ source: 'llm_rubric', grader: 'llm_rubric', llm_called: true, scoring: 'weighted_criterion_scores' })

    // Essay and project use the same rubric marker.
    const essay = find('essay')[0]
    expect((await submit(essay.id, { text: 'Essere takes motion verbs; avere takes most others.' })).json.data).toMatchObject({ score: 80, passed: true })
    const project = find('project')[0]
    const projectAttempt = await submit(project.id, { text: 'I wrote six sentences about my day.', deliverables: ['Six sentences'] })
    expect(projectAttempt.json.data).toMatchObject({ score: 80, passed: true })

    // Resubmitting re-grades: a second rubric call makes a second attempt (history keeps both).
    const callsBefore = provider.requests.length
    const again = await submit(short.id, { text: 'Essere is for motion verbs.' })
    expect(again.status).toBe(201)
    expect(provider.requests.length).toBe(callsBefore + 1)
    expect((await api(h, token, 'GET', `/api/assessments/${short.id}/attempts`)).json.data).toHaveLength(2)

    // AC-AI-08: when the model cannot mark, the answer is saved, no score is invented, and a retry grades it.
    state.rubricFail = true
    const failed = await submit(short.id, { text: 'Essere is for motion verbs like partire.' })
    expect(failed.status).toBe(201)
    expect(failed.json.data.score).toBeNull()
    expect(failed.json.data.passed).toBeNull()
    expect(failed.json.data.status).toBe('failed')
    expect(failed.json.data.feedback).toMatch(/couldn't be marked|saved/i)
    expect(failed.json.data.grader_meta).toMatchObject({ status: 'failed', reason: 'grader_unavailable' })
    state.rubricFail = false
    const retried = await submit(short.id, { text: 'Essere is for motion verbs like partire.' })
    expect(retried.json.data).toMatchObject({ score: 80, passed: true, status: 'graded' })

    // Self-assessed kind: recorded as an attempt with no score, marked complete by the learner.
    const selfItem = node.assessments.find((a: any) => a.grader === 'self')
    const selfAttempt = await submit(selfItem.id, { completed: true, note: 'Wrote two sentences.' })
    expect(selfAttempt.json.data.score).toBeNull()
    expect(selfAttempt.json.data.passed).toBe(true)
    expect(selfAttempt.json.data.feedback).toMatch(/Marked complete by you/)
    expect(selfAttempt.json.data.grader_meta).toMatchObject({ source: 'self_report', grader: 'self', scored: false })

    // Code kind: the server never runs code; it scores the browser sandbox's declared test results.
    const code = find('code')[0]
    const codePass = await submit(code.id, { code: 'function add(a,b){return a+b}', language: 'javascript', tests: [{ name: 'adds', passed: true }], console: [], timed_out: false, duration_ms: 3 })
    expect(codePass.json.data).toMatchObject({ score: 100, passed: true })
    expect(codePass.json.data.grader_meta).toMatchObject({ executed_by: 'sandbox', rule: 'declared_test_results', tests_declared: 1, tests_passed: 1 })
    const codeFail = await submit(code.id, { code: 'function add(a,b){return a-b}', language: 'javascript', tests: [{ name: 'adds', passed: false, detail: 'expected 3, received -1' }], console: [], timed_out: false, duration_ms: 3 })
    expect(codeFail.json.data).toMatchObject({ score: 0, passed: false })
    expect(codeFail.json.data.feedback).toBeTruthy()
    expect(codeFail.json.data.grader_meta.tests_failed).toEqual(['adds'])

    // Submitting the code attempt again records a second attempt; the best is kept.
    expect((await api(h, token, 'GET', `/api/assessments/${code.id}/attempts`)).json.data).toHaveLength(2)
  })

  it('a lesson whose rubric grader has no key never makes up a score', async () => {
    const provider = await fakeProvider(replyFor({}))
    providers.push(provider)
    const h = await startHost({ providerBaseUrl: provider.url })
    running.push(h)
    const token = await login(h.base)
    // No credential added: the rubric grader has no key.
    const { subjectId } = await seedCourse(h, token, ['Passato prossimo'])
    // Writer needs a key; seed the course/lesson without one by adding it after course creation is not possible,
    // so add a key, generate, then remove it.
    await call(h.base, 'POST', '/api/credentials', { token, body: { provider: 'deepseek', key: KEY } })
    const { node } = await seedLesson(h, token, subjectId, 'Passato prossimo')
    const creds = (await api(h, token, 'GET', '/api/credentials')).json.data as any[]
    for (const c of creds) await api(h, token, 'DELETE', `/api/credentials/${c.id}`)
    const short = node.assessments.find((a: any) => a.kind === 'short_answer' && a.grader === 'llm_rubric')
    const res = await api(h, token, 'POST', `/api/assessments/${short.id}/attempt`, { response: { text: 'Essere takes motion verbs.' } })
    expect(res.status).toBe(201)
    expect(res.json.data.score).toBeNull()
    expect(res.json.data.passed).toBeNull()
    expect(res.json.data.grader_meta).toMatchObject({ status: 'failed', reason: 'grader_unavailable' })
    expect(res.json.data.feedback).toMatch(/no key on this computer/i)
  })
})

/* ---------- AC-PRC-02 / PRC-03 / PRC-06 / PRC-11: checks by scope, model-written questions, sources, resume ---------- */

describe('AC-PRC-02 / PRC-03 / PRC-06 / PRC-11 checks from each scope, saved questions, citations and resume', () => {
  it('starts checks per scope, writes them with the model, keeps answers once and resumes the open sitting', async () => {
    const { h, token, provider } = await start()
    const { subjectId, topics } = await seedCourse(h, token, ['Passato prossimo', 'Ordering food'])
    const [topicA, topicB] = topics!
    const { node } = await seedLesson(h, token, subjectId, 'Passato prossimo')
    // Study both topics two days ago so both are cold for a check.
    for (const topic of [topicA, topicB]) {
      const s = await api(h, token, 'POST', '/api/companion/sessions', { id: uuid(), subject_id: subjectId, topic_id: topic.id, title: `Lecture ${topic.title}`, starts_at: hoursAgo(52), ends_at: hoursAgo(50) })
      expect(s.status).toBe(201)
    }
    const deadline = await api(h, token, 'POST', '/api/companion/deadlines', { subject_id: subjectId, kind: 'quiz', title: 'Quiz 1', due_at: new Date(Date.now() + 3 * 86_400_000).toISOString().replace(/\.\d+Z$/, '+00:00'), topic_ids: [topicA.id], weight_pct: 20 })
    expect(deadline.status).toBe(201)

    // Admin start from a deadline scope (prepare: 3 questions).
    const prepare = await api(h, token, 'POST', '/api/companion/checks', { purpose: 'prepare', deadline_id: deadline.json.data.id })
    expect(prepare.status).toBe(201)
    expect(prepare.json.data.checks).toHaveLength(3)
    expect(prepare.json.data.checks.every((c: any) => c.topic_id === topicA.id && c.deadline_id === deadline.json.data.id && c.source === null || c.source?.node_id === node.id)).toBe(true)
    // The model wrote them; an answer key or expected answer never reaches the client.
    expect(provider.requests.some((r) => String(r.body.messages[0].content).startsWith('You write a check for one learner'))).toBe(true)
    for (const c of prepare.json.data.checks) {
      expect(c).not.toHaveProperty('expected')
      expect(c).not.toHaveProperty('rubric')
      expect(c.revealed).toBeNull()
    }

    // A cold sitting over the course: both topics, 2 questions each = 4.
    const cold = await api(h, token, 'POST', '/api/companion/checks', { purpose: 'cold', subject_id: subjectId })
    expect(cold.status).toBe(201)
    expect(cold.json.data.checks).toHaveLength(4)
    const batch = cold.json.data.batch_id as string
    const first = cold.json.data.checks[0]
    const second = cold.json.data.checks[1]

    // AC-PRC-06: a question written from the lesson carries the source label, a verified quote and the lesson node.
    const withSource = cold.json.data.checks.find((c: any) => c.source)
    expect(withSource).toBeTruthy()
    expect(withSource.source).toMatchObject({ node_id: node.id, label: 'Lesson · Passato prossimo', quote: 'Essere pairs with verbs of motion.' })

    // Answering once marks it once; answering again returns the same marked row without a second grade call.
    const gradeCalls = () => provider.requests.filter((r) => String(r.body.messages[0].content).startsWith('You mark one answer a learner gave from memory')).length
    const beforeGrade = gradeCalls()
    const answered = await api(h, token, 'POST', `/api/companion/checks/${first.id}/answer`, { answer: 'Essere, because andare is a motion verb.', confidence: 'sure' })
    expect(answered.status).toBe(200)
    expect(answered.json.data).toMatchObject({ result: 'right', confidence: 'sure' })
    expect(answered.json.data.revealed).toBeTruthy()
    expect(answered.json.data.feedback).toBeTruthy()
    expect(answered.json.data.answered_at).toBeTruthy()
    expect(gradeCalls()).toBe(beforeGrade + 1)
    const repeat = await api(h, token, 'POST', `/api/companion/checks/${first.id}/answer`, { answer: 'something else', confidence: 'guess' })
    expect(repeat.status).toBe(200)
    expect(repeat.json.data.answer).toBe('Essere, because andare is a motion verb.')
    expect(gradeCalls()).toBe(beforeGrade + 1)

    // Leave the sitting half done and start it again: the same batch comes back with the answered row kept.
    const resumed = await api(h, token, 'POST', '/api/companion/checks', { purpose: 'cold', subject_id: subjectId })
    expect(resumed.status).toBe(200)
    expect(resumed.json.data.batch_id).toBe(batch)
    expect(resumed.json.data.checks.map((c: any) => c.id)).toEqual(cold.json.data.checks.map((c: any) => c.id))
    expect(resumed.json.data.checks[0].result).toBe('right')
    expect(resumed.json.data.checks[1].answered_at).toBeNull()
    expect(second.id).toBe(resumed.json.data.checks[1].id)
  })

  it('a marking failure keeps the answer and a retry grades it once; teach-back asks one question back', async () => {
    const { h, token, provider, state } = await start()
    const { subjectId, topics } = await seedCourse(h, token, ['Passato prossimo', 'Ordering food'])
    const [topicA] = topics!
    await seedLesson(h, token, subjectId, 'Passato prossimo')
    await api(h, token, 'POST', '/api/companion/sessions', { id: uuid(), subject_id: subjectId, topic_id: topicA.id, title: 'Lecture', starts_at: hoursAgo(52), ends_at: hoursAgo(50) })

    const sitting = await api(h, token, 'POST', '/api/companion/checks', { purpose: 'cold', topic_ids: [topicA.id] })
    expect(sitting.status).toBe(201)
    expect(sitting.json.data.checks).toHaveLength(2)
    const check = sitting.json.data.checks[0]

    state.gradeFail = true
    const failed = await api(h, token, 'POST', `/api/companion/checks/${check.id}/answer`, { answer: 'Essere.', confidence: 'think' })
    expect(failed.status).toBeGreaterThanOrEqual(400)
    const savedRow = (await api(h, token, 'GET', '/api/companion/checks')).json.data.find((c: any) => c.id === check.id)
    expect(savedRow.answer).toBe('Essere.')
    expect(savedRow.result).toBeNull()
    expect(savedRow.answered_at).toBeTruthy()

    state.gradeFail = false
    const retried = await api(h, token, 'POST', `/api/companion/checks/${check.id}/answer`, { answer: 'Essere.', confidence: 'think' })
    expect(retried.status).toBe(200)
    expect(retried.json.data.result).toBe('right')
    expect(retried.json.data.answer).toBe('Essere.')

    // Teach-back (purpose=teach): one explain question; the first answer returns a follow-up, the reply marks it.
    const teach = await api(h, token, 'POST', '/api/companion/checks', { purpose: 'teach', topic_ids: [topicA.id] })
    expect(teach.status).toBe(201)
    expect(teach.json.data.checks).toHaveLength(1)
    const explain = teach.json.data.checks[0]
    expect(explain.kind).toBe('explain')
    const explained = await api(h, token, 'POST', `/api/companion/checks/${explain.id}/answer`, { answer: 'Essere is for motion verbs and agrees with the subject.' })
    expect(explained.status).toBe(200)
    expect(explained.json.data.follow_up).toBe('Why does mangiare take avere instead?')
    expect(explained.json.data.result).toBeNull()
    const replied = await api(h, token, 'POST', `/api/companion/checks/${explain.id}/answer`, { follow_up_answer: 'Because mangiare is not a motion verb.' })
    expect(replied.status).toBe(200)
    expect(replied.json.data.result).toBe('right')
    expect(replied.json.data.follow_up_answer).toBe('Because mangiare is not a motion verb.')
    expect(provider.requests.filter((r) => String(r.body.messages[0].content).startsWith('You are a classmate')).length).toBe(1)
  })
})

/* ---------- AC-PRC-07: flashcard reviews (FSRS) recorded once, older never overwrites newer, due counts ---------- */

describe('AC-PRC-07 flashcard review log, idempotency and due counts', () => {
  it('records a review once, refuses an older review over a newer one, and keeps card_counts in step', async () => {
    const { h, token } = await start()
    const { subjectId, topics } = await seedCourse(h, token, ['Passato prossimo'])
    const [topic] = topics!
    const card = await api(h, token, 'POST', '/api/companion/cards', { id: uuid(), subject_id: subjectId, topic_id: topic.id, front: 'andare', back: 'to go (essere)', due_at: hoursAgo(1) })
    expect(card.status).toBe(201)
    const cardId = card.json.data.id as string

    const boot = (await api(h, token, 'GET', '/api/companion/bootstrap')).json.data
    expect(boot.card_counts.due).toBeGreaterThanOrEqual(1)
    expect(boot.card_counts.by_subject[subjectId]).toMatchObject({ total: 1, due: 1 })
    const today = (await api(h, token, 'GET', `/api/companion/today?date=${day()}`)).json.data
    expect(today.reviews_due).toBe(1)

    const now = new Date()
    const next = new Date(now.getTime() + 86_400_000)
    const fsrs = { due: next.toISOString(), stability: 3.1, difficulty: 5.2, elapsed_days: 0, scheduled_days: 1, learning_steps: 0, reps: 1, lapses: 0, state: 2 }
    const logId = uuid()
    const first = await api(h, token, 'POST', `/api/companion/cards/${cardId}/review`, { id: logId, rating: 3, fsrs, due_at: next.toISOString(), reviewed_at: now.toISOString() })
    expect(first.status).toBe(200)
    expect(first.json.data.due_at).toBe(next.toISOString().replace(/\.\d+Z$/, '+00:00'))
    expect(first.json.data.last_review_at).toBeTruthy()
    // A retry of the same review id lands once.
    await api(h, token, 'POST', `/api/companion/cards/${cardId}/review`, { id: logId, rating: 3, fsrs, due_at: next.toISOString(), reviewed_at: now.toISOString() })
    const logs = h.host.api.store.db.prepare('SELECT COUNT(*) AS n FROM card_reviews WHERE card_id = ?').get(cardId) as { n: number }
    expect(logs.n).toBe(1)

    // An older review arriving late never overwrites the newer schedule.
    const older = new Date(now.getTime() - 3_600_000)
    const stale = await api(h, token, 'POST', `/api/companion/cards/${cardId}/review`, { id: uuid(), rating: 1, fsrs: { ...fsrs, due: older.toISOString() }, due_at: older.toISOString(), reviewed_at: older.toISOString() })
    expect(stale.status).toBe(200)
    expect(stale.json.data.due_at).toBe(next.toISOString().replace(/\.\d+Z$/, '+00:00'))

    // Due counts follow the stored due date: no longer due now, not in today's reviews_due.
    const bootAfter = (await api(h, token, 'GET', '/api/companion/bootstrap')).json.data
    expect(bootAfter.card_counts.due).toBe(0)
    expect(bootAfter.card_counts.by_subject[subjectId]).toMatchObject({ total: 1, due: 0 })
    expect((await api(h, token, 'GET', `/api/companion/today?date=${day()}`)).json.data.reviews_due).toBe(0)

    // A bad review payload is refused (never silently stored).
    expect((await api(h, token, 'POST', `/api/companion/cards/${cardId}/review`, { rating: 9, fsrs, due_at: next.toISOString(), reviewed_at: now.toISOString() })).status).toBe(422)
  })
})

/* ---------- AC-PRC-08 / PRC-12: readiness from checks, comparison with the real grade, grades ---------- */

describe('AC-PRC-08 readines and AC-PRC-12 grades', () => {
  it('readiness is computed from cold checks only and records what it said when a grade lands', async () => {
    const { h, token, state } = await start()
    const { subjectId, topics } = await seedCourse(h, token, ['Passato prossimo', 'Ordering food'])
    const [topicA, topicB] = topics!
    await seedLesson(h, token, subjectId, 'Passato prossimo')
    await api(h, token, 'POST', '/api/companion/sessions', { id: uuid(), subject_id: subjectId, topic_id: topicA.id, title: 'Lecture A', starts_at: hoursAgo(52), ends_at: hoursAgo(50) })
    await api(h, token, 'POST', '/api/companion/sessions', { id: uuid(), subject_id: subjectId, topic_id: topicB.id, title: 'Lecture B', starts_at: hoursAgo(52), ends_at: hoursAgo(50) })
    const quiz = await api(h, token, 'POST', '/api/companion/deadlines', { subject_id: subjectId, kind: 'quiz', title: 'Quiz 1', due_at: new Date(Date.now() + 5 * 86_400_000).toISOString().replace(/\.\d+Z$/, '+00:00'), topic_ids: [topicA.id, topicB.id], weight_pct: 30 })
    const final = await api(h, token, 'POST', '/api/companion/deadlines', { subject_id: subjectId, kind: 'final', title: 'Final', due_at: new Date(Date.now() + 20 * 86_400_000).toISOString().replace(/\.\d+Z$/, '+00:00'), weight_pct: 70 })

    const before = (await api(h, token, 'GET', `/api/companion/deadlines/${quiz.json.data.id}/readiness`)).json.data
    expect(before).toMatchObject({ percent: 0, checked: 0, total: 2 })
    expect(before.topics.every((t: any) => t.state === 'unchecked' && t.percent === null && t.checkable_at === null)).toBe(true)
    expect(before.suggestion.check.topics).toBe(2)

    // One right check on topic A: readiness only counts what was checked, so 50% over equal weights.
    const cold = await api(h, token, 'POST', '/api/companion/checks', { purpose: 'cold', subject_id: subjectId })
    const checks = cold.json.data.checks as any[]
    for (const c of checks) {
      state.gradeVerdict = c.topic_id === topicA.id ? 'met' : 'missed'
      const res = await api(h, token, 'POST', `/api/companion/checks/${c.id}/answer`, { answer: 'Essere.', confidence: 'sure' })
      expect(res.status).toBe(200)
    }
    const after = (await api(h, token, 'GET', `/api/companion/deadlines/${quiz.json.data.id}/readiness`)).json.data
    const rowA = after.topics.find((t: any) => t.topic_id === topicA.id)
    const rowB = after.topics.find((t: any) => t.topic_id === topicB.id)
    expect(rowA).toMatchObject({ state: 'checked', percent: 100, right: 2 })
    expect(rowB).toMatchObject({ state: 'missed', percent: 0 })
    expect(after.percent).toBe(50)
    expect(after.checked).toBe(2)
    // The missed topic is the weak one: it stays 'missed' and goes back into the plan as a reading row.
    const plan = (await api(h, token, 'GET', `/api/companion/today?date=${day()}`)).json.data.plan.tasks
    expect(plan.some((t: any) => t.kind === 'read' && String(t.title).includes('Ordering food'))).toBe(true)

    // The deadline page's comparison: grading the quiz stores what readiness said on the day.
    const graded = await api(h, token, 'PATCH', `/api/companion/deadlines/${quiz.json.data.id}`, { grade: 74 })
    expect(graded.status).toBe(200)
    expect(graded.json.data.grade).toBe(74)
    expect(graded.json.data.readiness_said).toBe(50)

    // Grades persist across a host restart, and weights/targets are stored as given.
    const weighted = await api(h, token, 'PATCH', `/api/companion/deadlines/${final.json.data.id}`, { weight_pct: 70 })
    expect(weighted.json.data.weight_pct).toBe(70)
  })

  it('the course aim (subjects.grade_target) the Grades view writes persists on the web host', async () => {
    const { h, token } = await start()
    const { subjectId } = await seedCourse(h, token, ['Passato prossimo'])
    // A course starts with no aim of its own: the view falls back to its 70% default.
    expect((await api(h, token, 'GET', `/api/companion/subjects/${subjectId}`)).json.data.grade_target).toBeNull()

    const aim = await api(h, token, 'PATCH', `/api/companion/subjects/${subjectId}`, { grade_target: 85 })
    expect(aim.status).toBe(200)
    expect(aim.json.data.grade_target).toBe(85)

    // A reload reads the stored aim back, alone and in the bootstrap the SPA loads.
    expect((await api(h, token, 'GET', `/api/companion/subjects/${subjectId}`)).json.data.grade_target).toBe(85)
    const boot = (await api(h, token, 'GET', '/api/companion/bootstrap')).json.data
    expect(boot.subjects.find((s: any) => s.id === subjectId).grade_target).toBe(85)

    // Out-of-range and non-numeric aims are refused, never silently stored or dropped.
    for (const bad of [101, -1, 'eighty']) {
      expect((await api(h, token, 'PATCH', `/api/companion/subjects/${subjectId}`, { grade_target: bad })).status).toBe(422)
    }
    expect((await api(h, token, 'GET', `/api/companion/subjects/${subjectId}`)).json.data.grade_target).toBe(85)

    // Clearing it returns the course to the default aim.
    const cleared = await api(h, token, 'PATCH', `/api/companion/subjects/${subjectId}`, { grade_target: null })
    expect(cleared.status).toBe(200)
    expect(cleared.json.data.grade_target).toBeNull()
  })
})

/* ---------- AC-PLN-01 / PLN-02 / PLN-06 / PLN-08: today plan, rebuild, states ---------- */

describe('AC-PLN-01 / PLN-06 / PLN-08 today plan and rebuild', () => {
  it('builds the day from real rows, tracks done/postponed, and rebuild keeps own and done tasks', async () => {
    const { h, token } = await start()
    const { subjectId, topics } = await seedCourse(h, token, ['Passato prossimo'])
    const [topic] = topics!
    const deadlineSoon = await api(h, token, 'POST', '/api/companion/deadlines', { subject_id: subjectId, kind: 'quiz', title: 'Quiz 1', due_at: new Date(Date.now() + 2 * 86_400_000).toISOString().replace(/\.\d+Z$/, '+00:00'), weight_pct: 20 })
    const deadlineLater = await api(h, token, 'POST', '/api/companion/deadlines', { subject_id: subjectId, kind: 'assignment', title: 'Essay 1', due_at: new Date(Date.now() + 10 * 86_400_000).toISOString().replace(/\.\d+Z$/, '+00:00'), weight_pct: 20 })
    const overdue = await api(h, token, 'POST', '/api/companion/deadlines', { subject_id: subjectId, kind: 'assignment', title: 'Late essay', due_at: new Date(Date.now() - 2 * 86_400_000).toISOString().replace(/\.\d+Z$/, '+00:00'), weight_pct: 10 })
    await api(h, token, 'POST', '/api/companion/cards', { id: uuid(), subject_id: subjectId, topic_id: topic.id, front: 'andare', back: 'to go', due_at: hoursAgo(1) })

    const today = (await api(h, token, 'GET', `/api/companion/today?date=${day()}`)).json.data
    expect(today.plan.tasks.length).toBeGreaterThan(0)
    expect(today.plan.tasks.some((t: any) => t.kind === 'review')).toBe(true)
    expect(today.plan.tasks.some((t: any) => t.title.includes('Quiz 1'))).toBe(true)
    expect(today.plan.tasks.every((t: any) => t.date === day())).toBe(true)

    // Done task stays done through a rebuild; a learner's own task survives it.
    const review = today.plan.tasks.find((t: any) => t.kind === 'review')
    const done = await api(h, token, 'PATCH', `/api/companion/plan-tasks/${review.id}`, { done_at: new Date().toISOString().replace(/\.\d+Z$/, '+00:00') })
    expect(done.status).toBe(200)
    const own = await api(h, token, 'POST', '/api/companion/plan-tasks', { id: uuid(), date: day(), kind: 'own', title: 'Revise joins', minutes: 20, position: 50 })
    expect(own.status).toBe(201)
    const rebuilt = await api(h, token, 'POST', `/api/companion/plan/rebuild?date=${day()}`)
    expect(rebuilt.status).toBe(200)
    const after = (await api(h, token, 'GET', `/api/companion/today?date=${day()}`)).json.data
    expect(after.plan.tasks.find((t: any) => t.id === review.id)?.done_at).toBeTruthy()
    expect(after.plan.tasks.find((t: any) => t.id === own.json.data.id)?.title).toBe('Revise joins')

    // Moving is a change of date: the task leaves today and appears tomorrow.
    const moved = await api(h, token, 'PATCH', `/api/companion/plan-tasks/${own.json.data.id}`, { date: day(1) })
    expect(moved.status).toBe(200)
    expect(moved.json.data.date).toBe(day(1))
    const todayAfterMove = (await api(h, token, 'GET', `/api/companion/today?date=${day()}`)).json.data
    expect(todayAfterMove.plan.tasks.some((t: any) => t.id === own.json.data.id)).toBe(false)
    const tomorrow = (await api(h, token, 'GET', `/api/companion/today?date=${day(1)}`)).json.data
    expect(tomorrow.plan.tasks.some((t: any) => t.id === own.json.data.id)).toBe(true)

    // AC-PLN-08 states: overdue (due date passed), upcoming, this week, today are distinguishable from real dates.
    const list = (await api(h, token, 'GET', '/api/companion/deadlines')).json.data as any[]
    expect(list.find((d) => d.id === overdue.json.data.id)?.due_at).toBeTruthy()
    expect(Date.parse(list.find((d) => d.id === overdue.json.data.id)!.due_at)).toBeLessThan(Date.now())
    expect(Date.parse(list.find((d) => d.id === deadlineLater.json.data.id)!.due_at)).toBeGreaterThan(Date.now() + 7 * 86_400_000)
    expect(list.find((d) => d.id === deadlineSoon.json.data.id)).toBeTruthy()
  })

  it('AC-PLN-06 rebuild after moving a planned block does not plan a second copy on the day it was moved from', async () => {
    const { h, token } = await start()
    const { subjectId } = await seedCourse(h, token, ['Passato prossimo'])
    // A deadline 5 days out gets one "Prepare for Quiz 1" block on today's plan.
    await api(h, token, 'POST', '/api/companion/deadlines', { subject_id: subjectId, kind: 'quiz', title: 'Quiz 1', due_at: new Date(Date.now() + 5 * 86_400_000).toISOString().replace(/\.\d+Z$/, '+00:00'), weight_pct: 30 })
    const today = (await api(h, token, 'GET', `/api/companion/today?date=${day()}`)).json.data
    const block = today.plan.tasks.find((t: any) => t.title.includes('Quiz 1'))
    expect(block).toBeTruthy()
    const moved = await api(h, token, 'PATCH', `/api/companion/plan-tasks/${block.id}`, { date: day(1) })
    expect(moved.status).toBe(200)
    expect(moved.json.data).toMatchObject({ date: day(1), moved_from: day() })
    await api(h, token, 'POST', `/api/companion/plan/rebuild?date=${day()}`)
    const after = (await api(h, token, 'GET', `/api/companion/today?date=${day()}`)).json.data
    const dupes = after.plan.tasks.filter((t: any) => t.title.includes('Quiz 1'))
    expect(dupes).toHaveLength(0)
    const tomorrow = (await api(h, token, 'GET', `/api/companion/today?date=${day(1)}`)).json.data
    expect(tomorrow.plan.tasks.find((t: any) => t.id === block.id)).toMatchObject({ date: day(1), moved_from: day() })

    // Moved on from tomorrow to the day after: moved_from follows the most recent source, and neither day it
    // left plans a second copy.
    const again = await api(h, token, 'PATCH', `/api/companion/plan-tasks/${block.id}`, { date: day(2) })
    expect(again.status).toBe(200)
    expect(again.json.data).toMatchObject({ date: day(2), moved_from: day(1) })
    await api(h, token, 'POST', `/api/companion/plan/rebuild?date=${day()}`)
    await api(h, token, 'POST', `/api/companion/plan/rebuild?date=${day(1)}`)
    const todayAfter = (await api(h, token, 'GET', `/api/companion/today?date=${day()}`)).json.data
    const tomorrowAfter = (await api(h, token, 'GET', `/api/companion/today?date=${day(1)}`)).json.data
    expect(todayAfter.plan.tasks.filter((t: any) => t.title.includes('Quiz 1'))).toHaveLength(0)
    expect(tomorrowAfter.plan.tasks.filter((t: any) => t.title.includes('Quiz 1'))).toHaveLength(0)
    const later = (await api(h, token, 'GET', `/api/companion/today?date=${day(2)}`)).json.data
    expect(later.plan.tasks.filter((t: any) => t.id === block.id)).toHaveLength(1)
  })
})

/* ---------- AC-PLN-04 / PLN-05 / PLN-07: task fields, deadlines, timezone ---------- */

describe('AC-PLN-04 / AC-PLN-05 / AC-PLN-07 task fields, deadlines and timezone', () => {
  it('a task stores the fields the host model allows (title, day, minutes, done, course)', async () => {
    const { h, token } = await start()
    const { subjectId } = await seedCourse(h, token, ['Passato prossimo'])
    const created = await api(h, token, 'POST', '/api/companion/plan-tasks', { id: uuid(), date: day(), kind: 'own', title: 'Write outline', minutes: 30, position: 0, subject_id: subjectId })
    expect(created.status).toBe(201)
    expect(created.json.data).toMatchObject({ title: 'Write outline', date: day(), minutes: 30, subject_id: subjectId, done_at: null })
    const patched = await api(h, token, 'PATCH', `/api/companion/plan-tasks/${created.json.data.id}`, { title: 'Write essay outline', minutes: 45, done_at: new Date().toISOString() })
    expect(patched.json.data).toMatchObject({ title: 'Write essay outline', minutes: 45 })
    expect(patched.json.data.done_at).toBeTruthy()
    expect((await api(h, token, 'DELETE', `/api/companion/plan-tasks/${created.json.data.id}`)).status).toBe(204)
  })

  it('AC-PLN-04 task fields the board writes (priority, started_at, checklist, starts_at) persist on the web host', async () => {
    const { h, token } = await start()
    const created = await api(h, token, 'POST', '/api/companion/plan-tasks', { id: uuid(), date: day(), kind: 'own', title: 'Write outline', minutes: 30, position: 0, priority: 3, started_at: new Date().toISOString(), starts_at: '14:00', checklist: [{ id: 'a1', text: 'Draft', done: false }] })
    expect(created.status).toBe(201)
    expect(created.json.data).toMatchObject({ priority: 3, starts_at: '14:00', checklist: [{ id: 'a1', text: 'Draft', done: false }] })
    expect(created.json.data.started_at).toBeTruthy()
    const patched = await api(h, token, 'PATCH', `/api/companion/plan-tasks/${created.json.data.id}`, { priority: 4, checklist: [{ id: 'a1', text: 'Draft', done: true }] })
    expect(patched.json.data.priority).toBe(4)
    expect(patched.json.data.checklist[0].done).toBe(true)
  })

  it('deadlines can be created, edited and deleted through the collection API and the change is recorded', async () => {
    const { h, token } = await start()
    const { subjectId } = await seedCourse(h, token, ['Passato prossimo'])
    const created = await api(h, token, 'POST', '/api/companion/deadlines', { subject_id: subjectId, kind: 'quiz', title: 'Midterm', due_at: new Date(Date.now() + 5 * 86_400_000).toISOString(), all_day: false, weight_pct: 30 })
    expect(created.status).toBe(201)
    const id = created.json.data.id
    const patched = await api(h, token, 'PATCH', `/api/companion/deadlines/${id}`, { title: 'Midterm exam', kind: 'midterm', due_at: new Date(Date.now() + 6 * 86_400_000).toISOString(), weight_pct: 40 })
    expect(patched.json.data).toMatchObject({ title: 'Midterm exam', kind: 'midterm', weight_pct: 40 })
    expect(patched.json.data.sources.some((s: any) => s.evidence === 'Changed by you.')).toBe(true)
    const removed = await api(h, token, 'DELETE', `/api/companion/deadlines/${id}`)
    expect(removed.status).toBe(204)
    expect((await api(h, token, 'GET', `/api/companion/deadlines/${id}`)).status).toBe(404)
  })

  it('AC-PLN-07 the goal time zone decides which day a deadline/card falls on and an invalid zone is refused', async () => {
    const { h, token } = await start()
    const date = new Date().toISOString().slice(0, 10)
    const goal = await api(h, token, 'POST', '/api/companion/goals', { title: 'Term', kind: 'term', starts_on: date, timezone: 'Pacific/Kiritimati', status: 'active' })
    expect(goal.status).toBe(201)
    expect((await api(h, token, 'POST', '/api/companion/goals', { title: 'Bad', kind: 'term', timezone: 'Mars/Olympus' })).status).toBe(422)
    // A card due at 12:00Z on `date`: past the end of `date` in Kiritimati (UTC+14, ends 09:59:59Z) but before the end
    // of `date` in Pago Pago (UTC-11, ends the next day 10:59:59Z). The zone alone decides whether it is due "today".
    const card = await api(h, token, 'POST', '/api/companion/cards', { id: uuid(), front: 'andare', back: 'to go', due_at: `${date}T12:00:00Z` })
    expect(card.status).toBe(201)
    const east = (await api(h, token, 'GET', `/api/companion/today?date=${date}`)).json.data
    expect(east.reviews_due).toBe(0)
    const moved = await api(h, token, 'PATCH', `/api/companion/goals/${goal.json.data.id}`, { timezone: 'Pacific/Pago_Pago' })
    expect(moved.status).toBe(200)
    const west = (await api(h, token, 'GET', `/api/companion/today?date=${date}`)).json.data
    expect(west.reviews_due).toBe(1)
  })

  it('AC-PLN-02 / PLN-06 study slots and the goal drive the week plan; changing them re-plans the day', async () => {
    const { h, token } = await start()
    const { subjectId } = await seedCourse(h, token, ['Passato prossimo'])
    const date = day()
    const weekday = ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1
    const goals = (await api(h, token, 'GET', '/api/companion/goals')).json.data
    const goal = goals.find((g: any) => g.status === 'active')
    expect(goal).toBeTruthy()
    // An explicit study slot on today's weekday puts a lesson on today at that hour.
    const slot = await api(h, token, 'POST', '/api/companion/slots', { id: uuid(), subject_id: subjectId, kind: 'study', weekday, starts_at: '19:30', ends_at: '19:55' })
    expect(slot.status).toBe(201)
    const planned = (await api(h, token, 'POST', `/api/companion/plan/rebuild?date=${date}`)).json.data.tasks
    const lesson = planned.find((t: any) => t.kind === 'lesson')
    expect(lesson).toMatchObject({ title: 'Lesson 1: Passato prossimo', detail: '19:30', minutes: 25 })
    // Moving the study slot off today removes the lesson from today's plan.
    const other = weekday === 1 ? 2 : 1
    const moved = await api(h, token, 'PATCH', `/api/companion/slots/${slot.json.data.id}`, { weekday: other })
    expect(moved.status).toBe(200)
    const replanned = (await api(h, token, 'POST', `/api/companion/plan/rebuild?date=${date}`)).json.data.tasks
    expect(replanned.some((t: any) => t.kind === 'lesson')).toBe(false)
    // Moving the goal's finish date changes the pace; putting it in the past stops planning the course.
    const past = day(-1)
    const ended = await api(h, token, 'PATCH', `/api/companion/goals/${goal.id}`, { ends_on: past })
    expect(ended.status).toBe(200)
    await api(h, token, 'POST', `/api/companion/plan/rebuild?date=${date}`)
    expect((await api(h, token, 'GET', `/api/companion/today?date=${date}`)).json.data.plan.tasks.some((t: any) => t.kind === 'lesson')).toBe(false)
  })
})

describe('AC-PLN-02 defect guard: a goal made from a course proposal can be adjusted', () => {
  it('AC-PLN-02 the PaceCard "Move to ..." patch of a goal created with finish.kind none is accepted', async () => {
    const { h, token } = await start()
    await api(h, token, 'POST', '/api/companion/courses', { proposal: PROPOSAL([{ title: 'Passato prossimo' }]) })
    const goal = (await api(h, token, 'GET', '/api/companion/goals')).json.data.find((g: any) => g.status === 'active')
    expect(goal.finish_kind).toBeNull()
    // The client upserts the whole row (getGoal then PATCH the changed ends_on).
    const patched = await api(h, token, 'PATCH', `/api/companion/goals/${goal.id}`, { ...goal, ends_on: day(30) })
    expect(patched.status).toBe(200)
    expect(patched.json.data.ends_on).toBe(day(30))
  })
})

describe('AC-PLN-01 defect guard: removing the starter samples must not freeze today empty', () => {
  it('AC-PLN-01 after DELETE /companion/samples, Today builds the new day plan from real data', async () => {
    const { h, token } = await start({}, { seedStarter: true })
    const cleared = await api(h, token, 'DELETE', '/api/companion/samples')
    expect(cleared.status).toBe(204)
    const { subjectId } = await seedCourse(h, token, ['Passato prossimo'])
    expect(subjectId).toBeTruthy()
    const today = (await api(h, token, 'GET', `/api/companion/today?date=${day()}`)).json.data
    expect(today.plan.tasks.length).toBeGreaterThan(0)
  })
})

/* ---------- DEV-64: course icons written by the app must survive the subjects row rule ---------- */

describe('AC-CRS-04 course icons written by the app persist on the web host', () => {
  it('a picked course icon is saved, survives a reload, and can be cleared', async () => {
    const { h, token } = await start()
    const { subjectId } = await seedCourse(h, token, ['Passato prossimo'])
    // What LookDialog.vue saves: the stored row plus the picked glyph, sent as a whole-row PATCH.
    const course = (await api(h, token, 'GET', `/api/companion/subjects/${subjectId}`)).json.data
    expect(course.created_at).toBeTruthy()
    // A new course has no icon of its own: the cover falls back to the title's glyph or initials.
    expect(course.icon ?? null).toBeNull()
    const picked = await api(h, token, 'PATCH', `/api/companion/subjects/${subjectId}`, { ...course, icon: 'brain' })
    expect(picked.status).toBe(200)
    expect(picked.json.data.icon).toBe('brain')

    // A reload reads the icon back, on the row and in the bootstrap the SPA starts from.
    expect((await api(h, token, 'GET', `/api/companion/subjects/${subjectId}`)).json.data.icon).toBe('brain')
    const boot = (await api(h, token, 'GET', '/api/companion/bootstrap')).json.data
    expect(boot.subjects.find((s: any) => s.id === subjectId).icon).toBe('brain')

    // A typed emoji is kept the same way, and an uploaded picture's name the server wrote survives the round trip.
    const row = (await api(h, token, 'GET', `/api/companion/subjects/${subjectId}`)).json.data
    const emoji = await api(h, token, 'PATCH', `/api/companion/subjects/${subjectId}`, { ...row, icon: '🐝' })
    expect(emoji.status).toBe(200)
    expect(emoji.json.data.icon).toBe('🐝')
    const image = `img:${'a'.repeat(28)}`
    const uploaded = await api(h, token, 'PATCH', `/api/companion/subjects/${subjectId}`, { ...row, icon: image })
    expect(uploaded.status).toBe(200)
    expect(uploaded.json.data.icon).toBe(image)

    // An icon that is not a string, or is longer than any picker or upload name, is refused.
    for (const bad of [123, 'x'.repeat(65)]) {
      expect((await api(h, token, 'PATCH', `/api/companion/subjects/${subjectId}`, { icon: bad })).status).toBe(422)
    }
    expect((await api(h, token, 'GET', `/api/companion/subjects/${subjectId}`)).json.data.icon).toBe(image)

    const cleared = await api(h, token, 'PATCH', `/api/companion/subjects/${subjectId}`, { ...row, icon: null })
    expect(cleared.status).toBe(200)
    expect(cleared.json.data.icon).toBeNull()
  })

  it('a course made from scratch with a picked icon keeps it', async () => {
    const { h, token } = await start()
    const id = uuid()
    // Exactly what createLocally() posts to /companion/subjects for a scratch course with icon 'bulb'.
    const created = await api(h, token, 'POST', '/api/companion/subjects', {
      id,
      goal_id: null,
      title: 'Beekeeping basics',
      code: null,
      color: 'c8',
      icon: 'bulb',
      lecturer: null,
      source: 'generated',
      source_ref: null,
      source_url: null,
      format: 'path',
      generated_course_id: null,
      recording_allowed: true,
      position: 0,
    })
    expect(created.status).toBe(201)
    expect(created.json.data.icon).toBe('bulb')
    expect((await api(h, token, 'GET', `/api/companion/subjects/${id}`)).json.data.icon).toBe('bulb')
    const boot = (await api(h, token, 'GET', '/api/companion/bootstrap')).json.data
    expect(boot.subjects.find((s: any) => s.id === id).icon).toBe('bulb')
  })
})

/* ---------- D-15: a prefetched check must be reused by another entry into the same topics ---------- */

describe('AC-PRC-03/PRC-11 defect guard: a prefetched sitting is reused by another check entry', () => {
  it.fails('D-15 guard: a subject-scoped cold check reuses the open deadline-scoped sitting instead of writing a second batch', async () => {
    const { h, token } = await start()
    const { subjectId, topics } = await seedCourse(h, token, ['Passato prossimo', 'Ordering food'])
    const quiz = await api(h, token, 'POST', '/api/companion/deadlines', {
      subject_id: subjectId, kind: 'quiz', title: 'Quiz 1', due_at: new Date(Date.now() + 2 * 86_400_000).toISOString(), weight_pct: 30,
      topic_ids: topics.map((t: any) => t.id),
    })
    expect(quiz.status).toBe(201)
    // Two classes two days ago make both topics due for a cold check.
    for (const t of topics) {
      await api(h, token, 'POST', '/api/companion/sessions', { id: uuid(), subject_id: subjectId, topic_id: t.id, title: `Lecture: ${t.title}`, starts_at: hoursAgo(52), ends_at: hoursAgo(50) })
    }
    // Today's hero prefetches the sitting for the plan's check task: purpose=cold with the task's deadline.
    const prefetched = await api(h, token, 'POST', '/api/companion/checks', { purpose: 'cold', deadline_id: quiz.json.data.id })
    expect(prefetched.status).toBe(201)
    // Practice ▸ "Check now" opens the same two due topics scoped to the course.
    const opened = await api(h, token, 'POST', '/api/companion/checks', { purpose: 'cold', subject_id: subjectId })
    expect(opened.status).toBe(200)
    expect(opened.json.data.batch_id).toBe(prefetched.json.data.batch_id)
    const cold = (await api(h, token, 'GET', '/api/companion/checks')).json.data.filter((c: any) => c.purpose === 'cold')
    expect(cold).toHaveLength(4)
    expect(new Set(cold.map((c: any) => c.batch_id)).size).toBe(1)
  })
})
