<script setup lang="ts">
/** A 6px status dot and one line of explanation under the control it describes (spec §10). */
withDefaults(
  defineProps<{
    text: string
    tone?: 'muted' | 'ok' | 'warn' | 'danger'
  }>(),
  { tone: 'muted' },
)

const dots: Record<'muted' | 'ok' | 'warn' | 'danger', string> = {
  muted: 'bg-text-faint',
  ok: 'bg-success-bright',
  warn: 'bg-warn-bright',
  danger: 'bg-danger-bright',
}
</script>

<template>
  <p
    role="status"
    class="flex items-start gap-2 text-[13px] leading-[1.55] text-text-muted"
  >
    <span
      :class="['mt-[7px] size-1.5 shrink-0 rounded-full', dots[tone]]"
      aria-hidden="true"
    />
    <span>{{ text }}</span>
  </p>
</template>
