<script setup lang="ts">
/**
 * Two things are installed here rather than in a layout, and both for the same
 * reason: they have to behave identically on `/today`, `/library`, `/materials`
 * and inside the course workspace, and those are three different layouts that
 * otherwise share nothing.
 *
 *  - The search palette and its ⌘K. Mounted unconditionally, because it is
 *    wrapped in `<ClientOnly>` and renders nothing until something opens it —
 *    gating it on the session instead would make the server and the client
 *    disagree about how many nodes are here. The hotkey does the signed-out
 *    check itself, so a visitor on the marketing pages cannot summon it.
 *  - The `#block-{id}` anchor, so a link into one paragraph of one lesson lands
 *    on that paragraph however it was arrived at.
 *
 * Overlay differences (DEV-58): the saved date format follows the signed-in
 * account (`preferences.companion.date_format`), and `displayRevision` keys
 * the layout so a time zone or date format change in Settings re-renders every
 * date label at once.
 *
 * Overlay differences (DEV-99): the global search palette and its ⌘K are
 * mounted here again (DEV-97 R7), as the hosted app did before the desktop cut
 * them; the companion layout keeps `/` for its quick-launch palette.
 */
import { setDateFormat, currentDateFormat, dateFormatOf } from '~/companion/time'
import { displayRevision } from '~/companion/display'
import { useAuth } from '~/composables/useAuth'

useBlockAnchor()
useSearchHotkey()

const auth = useAuth()
const layoutKey = computed(() => displayRevision.value)

watchEffect(() => {
  if (!auth.user.value) return
  const companion = auth.user.value.preferences?.companion as { date_format?: string } | undefined
  const next = dateFormatOf(companion?.date_format) ?? 'dmy'
  if (next === currentDateFormat()) return
  setDateFormat(next)
  displayRevision.value += 1
})
</script>

<template>
  <div>
    <NuxtRouteAnnouncer />
    <NuxtLayout :key="layoutKey">
      <NuxtPage />
    </NuxtLayout>
    <ShellSearchPalette />
    <UiToast />
  </div>
</template>
