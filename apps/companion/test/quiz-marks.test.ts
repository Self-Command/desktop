import { describe, expect, it } from 'vitest'
import { quizStateFrom, quizStateOf } from '../merged/app/companion/ai/quiz-marks.ts'

const quiz = (extra: Record<string, unknown> = {}) => ({
  type: 'quiz',
  subject_id: null,
  questions: [{ q: 'Q1', a: 'A1' }, { q: 'Q2', a: 'A2' }],
  ...extra,
}) as Parameters<typeof quizStateOf>[0]

describe('the quiz state the server sends with an action', () => {
  it('reads an older message with no marks fields as unanswered', () => {
    expect(quizStateOf(quiz())).toEqual({ marks: [], score: { got: 0, total: 2 }, answered_at: null })
  })

  it('keeps the marks, score and answered_at of a stored quiz', () => {
    const action = quiz({ marks: ['got', 'missed'], score: { got: 1, total: 2 }, answered_at: '2026-12-23T14:30:02+00:00' })
    expect(quizStateOf(action)).toEqual({
      marks: ['got', 'missed'],
      score: { got: 1, total: 2 },
      answered_at: '2026-12-23T14:30:02+00:00',
    })
  })

  it('counts the score itself when the server sent marks without one', () => {
    expect(quizStateOf(quiz({ marks: ['got', 'got'] }))).toEqual({ marks: ['got', 'got'], score: { got: 2, total: 2 }, answered_at: null })
  })

  it('drops unknown marks, marks past the last question and a score out of range', () => {
    expect(quizStateOf(quiz({ marks: ['got', 'maybe', 'missed'], score: { got: 9, total: 2 } }))).toEqual({
      marks: ['got', 'missed'],
      score: { got: 1, total: 2 },
      answered_at: null,
    })
    expect(quizStateOf(quiz({ marks: ['got', 'missed', 'got'] })).marks).toEqual(['got', 'missed'])
  })

  it('treats a non-quiz action as empty', () => {
    expect(quizStateOf({ type: 'open', to: '/app', label: 'Open' })).toEqual({ marks: [], score: { got: 0, total: 0 }, answered_at: null })
  })
})

describe('the PUT response', () => {
  it('reads back the cleared quiz after Again', () => {
    expect(quizStateFrom({ message_id: 'm1', action_index: 0, marks: [], score: { got: 0, total: 2 }, answered_at: null }, 2)).toEqual({
      marks: [],
      score: { got: 0, total: 2 },
      answered_at: null,
    })
  })

  it('falls back to the question count when the reply carries no score', () => {
    expect(quizStateFrom({ marks: ['missed'] }, 2)).toEqual({ marks: ['missed'], score: { got: 0, total: 2 }, answered_at: null })
  })
})
