<script setup lang="ts">
/** Says why a hosted or config-backed integration can't connect here, and what the learner can use instead. */
defineProps<{
  title: string
  description: string
  limit: 'hosted' | 'config'
}>()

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
    <p class="text-[14px] leading-relaxed text-text-body">
      {{ t(`selfhosted.m4.integrations.limit.${limit}`) }}
    </p>
    <p class="mt-2 text-[14px] leading-relaxed text-text-muted">
      {{ t(`selfhosted.m4.integrations.limit.${limit}Alt`) }}
    </p>
    <template #footer>
      <UiBtn
        variant="primary"
        autofocus
        @click="open = false"
      >
        {{ t('common.close') }}
      </UiBtn>
    </template>
  </UiModal>
</template>
