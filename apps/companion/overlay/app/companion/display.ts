// UI-only display helpers for the settings the learner can change (DEV-58):
// the active goal's time zone and the date format. `time.ts` stays plain (the
// web host bundles it without Vue), so a change bumps `displayRevision`, which
// app.vue uses as the layout's key to re-render every date label at once.
import { ref } from 'vue'
import type { Goal } from '~/companion/types'

/** Incremented whenever the time zone or date format changes. */
export const displayRevision = ref(0)

export function refreshDisplay(): void {
  displayRevision.value += 1
}

/** The goal whose zone "today" is read on: a term goal first, like the host's `zoneFor()`. */
export function activeGoalOf(goals: Goal[]): Goal | null {
  return goals
    .filter((g) => g.status === 'active')
    .sort((a, b) => Number(b.kind === 'term') - Number(a.kind === 'term') || String(a.created_at).localeCompare(String(b.created_at)))[0] ?? null
}

export function isZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: value })
    return true
  } catch {
    return false
  }
}

/** Every zone the browser knows, with the current one first when it is an older alias it left out. */
export function zoneList(current: string): string[] {
  let all: string[] = []
  try {
    all = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
  } catch {
    all = []
  }
  if (isZone(current) && !all.includes(current)) return [current, ...all]
  return all.length ? all : [current || 'UTC']
}
