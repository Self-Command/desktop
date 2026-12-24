/**
 * What the learner has marked in a chat quiz, kept on this device so a
 * finished quiz opens on its score after a reload or when the chat is opened
 * again from history, and an unfinished one picks up at its next question.
 * Keyed by the answer's server id and the card's place in it, the way
 * `made.ts` keys an action card, so two quizzes in one chat never share
 * marks. "Again" clears the entry. The newest 300 are kept.
 */
import { ref } from 'vue'

export type QuizMark = 'got' | 'missed'

const KEY = 'bm:ai-quiz'
const LIMIT = 300

function store(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function read(): Record<string, QuizMark[]> {
  try {
    const raw = store()?.getItem(KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : {}
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, QuizMark[]> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(value) && value.every((m) => m === 'got' || m === 'missed')) out[key] = value as QuizMark[]
    }
    return out
  } catch {
    return {}
  }
}

const all = ref<Record<string, QuizMark[]>>(read())

export function quizMarksFor(key: string | null | undefined): QuizMark[] | null {
  return key ? all.value[key] ?? null : null
}

export function rememberQuizMarks(key: string | null | undefined, marks: QuizMark[]): void {
  if (!key) return
  const next = { ...all.value }
  if (marks.length) next[key] = [...marks]
  else delete next[key]
  all.value = Object.fromEntries(Object.entries(next).slice(-LIMIT))
  try {
    store()?.setItem(KEY, JSON.stringify(all.value))
  } catch {
    // Private mode: it holds until the tab closes.
  }
}
