<script setup lang="ts">
/** A pill switch: the same button[role="switch"] Preferences has always used (§7.1). */
withDefaults(
  defineProps<{
    labelledby?: string
    label?: string
    disabled?: boolean
  }>(),
  { disabled: false },
)

const on = defineModel<boolean>({ default: false })
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="on"
    :aria-labelledby="labelledby"
    :aria-label="label"
    :disabled="disabled"
    :class="[
      'relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:outline-none',
      on ? 'bg-leaf' : 'bg-[rgb(var(--wash-rgb)/0.12)]',
      disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer',
    ]"
    @click="on = !on"
  >
    <span
      class="absolute top-1 left-1 size-5 rounded-full bg-white shadow-[0_1px_3px_rgb(70_50_20/0.25)] transition-transform motion-reduce:transition-none"
      :class="on ? 'translate-x-5' : ''"
    />
  </button>
</template>
