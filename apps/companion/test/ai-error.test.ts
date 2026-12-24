import { describe, expect, it } from 'vitest'
import { errorInfoOf } from '../merged/app/companion/ai/error.ts'

describe('SSE error fields', () => {
  it('reads the contract fields of unsupported_capability', () => {
    const info = errorInfoOf({
      message: 'deepseek-flash does not support images.',
      category: 'unsupported_capability',
      retryable: true,
      capability: 'image',
      capabilities: ['text'],
      provider: 'deepseek',
      model: 'deepseek-flash',
      switch: { route: '/app/settings?section=keys', label: 'Switch AI model' },
    })
    expect(info).toEqual({
      category: 'unsupported_capability',
      retryable: true,
      capability: 'image',
      capabilities: ['text'],
      provider: 'deepseek',
      model: 'deepseek-flash',
      switch: { route: '/app/settings?section=keys', label: 'Switch AI model' },
    })
  })

  it('leaves every field empty when an older server sends only a message', () => {
    expect(errorInfoOf({ message: 'Something went wrong.' })).toEqual({
      category: null,
      retryable: null,
      capability: null,
      capabilities: null,
      provider: null,
      model: null,
      switch: null,
    })
    expect(errorInfoOf('plain text').category).toBeNull()
    expect(errorInfoOf(null).retryable).toBeNull()
  })

  it('keeps only an in-app switch link and drops malformed extras', () => {
    expect(errorInfoOf({ category: 'unsupported_capability', switch: { route: 'https://evil.example', label: 'Go' } }).switch).toBeNull()
    expect(errorInfoOf({ switch: { route: '//evil.example', label: 'Go' } }).switch).toBeNull()
    expect(errorInfoOf({ switch: { route: '/app/settings', label: '  ' } }).switch).toBeNull()
    expect(errorInfoOf({ retryable: 'yes', capabilities: ['image', '', 7, ' audio '] })).toMatchObject({
      retryable: null,
      capabilities: ['image', 'audio'],
    })
  })
})
