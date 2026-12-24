<script setup lang="ts">
/** The Google Calendar subscription sheet: wraps the exported calendar component unchanged. */
defineProps<{ title: string; description: string }>()

const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <UiModal
    v-model:open="open"
    :title="title"
    :description="description"
    size="md"
  >
    <CompanionSettingsCalendar />
  </UiModal>
</template>
