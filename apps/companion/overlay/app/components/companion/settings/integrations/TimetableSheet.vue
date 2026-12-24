<script setup lang="ts">
/** The timetable link sheet: wraps the exported ICS form so the form and its wording stay official. */
defineProps<{ title: string; description: string }>()

const open = defineModel<boolean>('open', { default: false })
const { t } = useI18n()
</script>

<template>
  <UiModal
    v-model:open="open"
    :title="title"
    :description="description"
    size="md"
  >
    <p class="mb-4 text-[13.5px] leading-relaxed text-text-muted">
      {{ t('selfhosted.m4.integrations.sheetNote') }}
    </p>
    <CompanionCreateIcsForm />
  </UiModal>
</template>
