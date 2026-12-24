<script setup lang="ts">
/**
 * Where a date stands, in a few words beside its source: "Official",
 * "Heard in class, not official", "Shared in a chat, not official", "Set by
 * you".
 *
 * Overlay difference (DEV-58): the exported today.json never shipped
 * `confidence.own/heard/shared`, so a hand-added source rendered the raw key
 * `today.confidence.own`. Those three strings live in the overlay-only
 * `selfhosted` area; the exported file stays untouched.
 */
import type { Confidence } from '~/companion/types'

const props = defineProps<{ value: Confidence; label?: string }>()

const { t } = useI18n()
const KEYS = {
  official: 'today.confidence.official',
  heard: 'selfhosted.confidence.heard',
  shared: 'selfhosted.confidence.shared',
  own: 'selfhosted.confidence.own',
} as const
</script>

<template>
  <span
    class="text-[13.5px] font-medium"
    :class="props.value === 'official' ? 'text-success-text' : 'text-text-muted'"
  >{{ label ?? t(KEYS[props.value]) }}</span>
</template>
