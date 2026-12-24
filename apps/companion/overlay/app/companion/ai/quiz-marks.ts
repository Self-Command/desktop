/**
 * The server's record of a chat quiz's marks. `messageWire` adds `marks`, the
 * `score` they imply and `answered_at` to every quiz action, so a reload, the
 * chat opened from history and another device all read the same answers; an
 * older message, or one stored before this, reads as unanswered.
 *
 * Pure helpers: the component sends the marks (`PUT /companion/ask/messages/
 * :messageId/quiz`), and reads what comes back with the same normalisation.
 */
import type { AiAction } from './types'

export type QuizMark = 'got' | 'missed'

export interface QuizScore {
  got: number
  total: number
}

export interface QuizState {
  marks: QuizMark[]
  score: QuizScore
  answered_at: string | null
}

function marksFrom(raw: unknown, total: number): QuizMark[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((m): m is QuizMark => m === 'got' || m === 'missed').slice(0, Math.max(0, total))
}

function countOf(raw: unknown, max: number): number | null {
  return Number.isInteger(raw) && (raw as number) >= 0 && (raw as number) <= max ? (raw as number) : null
}

/** The quiz state a wire object carries; `fallbackTotal` is the quiz's question count when no score was sent. */
export function quizStateFrom(raw: unknown, fallbackTotal = 0): QuizState {
  const r = raw && typeof raw === 'object' ? (raw as { marks?: unknown; score?: unknown; answered_at?: unknown }) : {}
  const s = r.score && typeof r.score === 'object' ? (r.score as { got?: unknown; total?: unknown }) : null
  const total = countOf(s?.total, Number.MAX_SAFE_INTEGER) ?? Math.max(0, fallbackTotal)
  const marks = marksFrom(r.marks, total)
  const got = countOf(s?.got, total) ?? marks.filter((m) => m === 'got').length
  return {
    marks,
    score: { got, total },
    answered_at: typeof r.answered_at === 'string' ? r.answered_at : null,
  }
}

/** A stored quiz action as the server sends it (older messages carry no marks fields). */
export function quizStateOf(action: AiAction): QuizState {
  const total = action.type === 'quiz' ? action.questions.length : 0
  return quizStateFrom(action, total)
}
