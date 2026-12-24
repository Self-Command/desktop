/**
 * Which time zone the screens start on (DEV-77).
 *
 * The host's `zoneFor()` reads the active goal, then the zone saved in Settings
 * (`preferences.companion.timezone`), then the device's. The companion store
 * only knows the first and the last; this fills the middle in at startup so a
 * reload of any screen keeps the learner's chosen zone with no active goal.
 */

export interface ZoneGoal {
  kind?: string | null
  status?: string | null
  timezone?: string | null
  created_at?: string | null
}

/** An IANA zone `Intl` accepts; other values must not reach `setZone()`. */
export function isZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: value })
    return true
  } catch {
    return false
  }
}

/** The active goal whose zone counts: a term goal before a self-study goal, as the host's `zoneFor()` picks. */
export function zoneGoalOf(goals: readonly ZoneGoal[]): ZoneGoal | null {
  return (
    goals
      .filter((goal) => goal.status === 'active')
      .sort(
        (a, b) =>
          Number(b.kind === 'term') - Number(a.kind === 'term') ||
          String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')),
      )[0] ?? null
  )
}

/** Active goal → the zone saved in Settings → this device's, the same order as the host's `zoneFor()`. */
export function startupZone(goals: readonly ZoneGoal[], saved: unknown, device: string): string {
  const goal = zoneGoalOf(goals)
  if (isZone(goal?.timezone)) return goal.timezone
  if (isZone(saved)) return saved
  return device
}
