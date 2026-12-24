import { afterEach, describe, expect, it, vi } from 'vitest'

function memory(): Storage {
  const data = new Map<string, string>()
  return {
    get length() { return data.size },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  }
}

async function fresh() {
  vi.resetModules()
  return import('../merged/app/companion/ai/quiz-marks.ts')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('quiz marks kept on this device', () => {
  it('keeps each quiz card\'s marks apart and reads them back after a reload', async () => {
    vi.stubGlobal('localStorage', memory())
    const quiz = await fresh()
    quiz.rememberQuizMarks('msg-a:0', ['got', 'missed'])
    expect(quiz.quizMarksFor('msg-a:0')).toEqual(['got', 'missed'])
    expect(quiz.quizMarksFor('msg-a:1')).toBeNull()

    const reloaded = await fresh()
    expect(reloaded.quizMarksFor('msg-a:0')).toEqual(['got', 'missed'])
  })

  it('clears one card\'s marks on Again and leaves the others', async () => {
    vi.stubGlobal('localStorage', memory())
    const quiz = await fresh()
    quiz.rememberQuizMarks('msg-a:0', ['got'])
    quiz.rememberQuizMarks('msg-b:0', ['missed'])
    quiz.rememberQuizMarks('msg-a:0', [])
    expect(quiz.quizMarksFor('msg-a:0')).toBeNull()
    expect(quiz.quizMarksFor('msg-b:0')).toEqual(['missed'])
  })

  it('ignores malformed stored data', async () => {
    const storage = memory()
    storage.setItem('bm:ai-quiz', JSON.stringify({ good: ['got'], bad: ['maybe'], odd: 'x' }))
    vi.stubGlobal('localStorage', storage)
    const quiz = await fresh()
    expect(quiz.quizMarksFor('good')).toEqual(['got'])
    expect(quiz.quizMarksFor('bad')).toBeNull()
    expect(quiz.quizMarksFor('odd')).toBeNull()
  })

  it('holds marks in memory when storage is unavailable, and ignores a null key', async () => {
    vi.stubGlobal('localStorage', undefined)
    const quiz = await fresh()
    expect(() => quiz.rememberQuizMarks('msg-a:0', ['got'])).not.toThrow()
    expect(quiz.quizMarksFor('msg-a:0')).toEqual(['got'])
    quiz.rememberQuizMarks(null, ['missed'])
    expect(quiz.quizMarksFor(null)).toBeNull()
  })
})
