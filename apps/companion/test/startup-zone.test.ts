import { describe, expect, it } from 'vitest'
import { isZone, startupZone, zoneGoalOf } from '../merged/app/companion/startup-zone.ts'

const goal = (timezone: string, extra: Record<string, unknown> = {}) => ({
  kind: 'self',
  status: 'active',
  timezone,
  created_at: '2026-12-01T00:00:00Z',
  ...extra,
})

describe('startupZone', () => {
  it('uses the saved preference when there is no active goal (DEV-77)', () => {
    expect(startupZone([], 'Pacific/Kiritimati', 'Asia/Shanghai')).toBe('Pacific/Kiritimati')
  })

  it('prefers an active goal over the saved preference', () => {
    expect(startupZone([goal('Europe/Lisbon')], 'Pacific/Kiritimati', 'Asia/Shanghai')).toBe('Europe/Lisbon')
  })

  it('picks a term goal before a self-study goal, as the host does', () => {
    const goals = [goal('Europe/Lisbon'), goal('Pacific/Kiritimati', { kind: 'term' })]
    expect(zoneGoalOf(goals)?.timezone).toBe('Pacific/Kiritimati')
    expect(startupZone(goals, 'Asia/Shanghai', 'UTC')).toBe('Pacific/Kiritimati')
  })

  it('ignores finished goals', () => {
    const goals = [goal('Europe/Lisbon', { status: 'completed' })]
    expect(startupZone(goals, 'Pacific/Kiritimati', 'Asia/Shanghai')).toBe('Pacific/Kiritimati')
  })

  it('ignores an invalid saved zone and falls back to the device', () => {
    expect(startupZone([], 'Not/AZone', 'Asia/Shanghai')).toBe('Asia/Shanghai')
    expect(startupZone([], '', 'Asia/Shanghai')).toBe('Asia/Shanghai')
    expect(startupZone([], null, 'Asia/Shanghai')).toBe('Asia/Shanghai')
  })

  it('falls back to the saved zone when the goal carries an invalid zone', () => {
    expect(startupZone([goal('Not/AZone')], 'Pacific/Kiritimati', 'Asia/Shanghai')).toBe('Pacific/Kiritimati')
  })

  it('accepts only real IANA zones', () => {
    expect(isZone('Pacific/Kiritimati')).toBe(true)
    expect(isZone('UTC')).toBe(true)
    expect(isZone('Not/AZone')).toBe(false)
    expect(isZone(undefined)).toBe(false)
  })
})
