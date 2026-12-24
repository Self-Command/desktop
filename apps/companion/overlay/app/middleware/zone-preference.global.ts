/**
 * Keep the screens on the zone saved in Settings when no active goal names one
 * (DEV-77), the same way the host's `zoneFor()` does.
 *
 * The store loads its rows under `/app` and sets the zone from the active goal
 * alone, falling back to the device. Watching here, on the first companion
 * route, re-applies the saved zone synchronously as the store becomes ready —
 * before the first screen draws and before a page computing `dayKey()` after
 * `await c.load()` reads it. Public pages never start the companion store.
 */
import { watch } from 'vue'
import { useAuth } from '~/composables/useAuth'
import { useCompanion } from '~/companion/store'
import { browserZone, setZone } from '~/companion/time'
import { startupZone } from '~/companion/startup-zone'

let started = false

export default defineNuxtRouteMiddleware((to) => {
  if (started || import.meta.server || !to.path.startsWith('/app')) return
  started = true

  const auth = useAuth()
  const companion = useCompanion()

  const apply = (): void => {
    const prefs = auth.user.value?.preferences?.companion as { timezone?: unknown } | undefined
    setZone(startupZone(companion.goals.value, prefs?.timezone, browserZone()))
  }

  // `sync` so the zone is set the moment the store marks itself ready, inside
  // `load()` — a default (pre-flush) watcher could run after a render, and
  // `currentZone()` is not reactive, so a label drawn in between would stay on
  // the device's zone.
  watch(
    [() => companion.status.ready, () => auth.user.value?.preferences, () => companion.goals.value],
    apply,
    { immediate: true, flush: 'sync' },
  )
})
