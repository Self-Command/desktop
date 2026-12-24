<script setup lang="ts">
/** Quizlet: the paste flow lives in the exported Quizlet modal, opened from here. */
defineProps<{ title: string; description: string }>()

const open = defineModel<boolean>('open', { default: false })
const quizletOpen = ref(false)
const { t } = useI18n()

watch(open, (now) => {
  if (!now) quizletOpen.value = false
})
</script>

<template>
  <UiModal
    v-model:open="open"
    :title="title"
    :description="description"
    size="md"
  >
    <p class="text-[14px] leading-relaxed text-text-body">
      {{ t('selfhosted.m4.integrations.quizletNote') }}
    </p>
    <div class="mt-4">
      <UiBtn
        variant="primary"
        icon="cards"
        @click="quizletOpen = true"
      >
        {{ t('integrations.act.pasteSet') }}
      </UiBtn>
    </div>
    <CompanionImportsQuizletModal
      v-model:open="quizletOpen"
      :subject-id="null"
    />
  </UiModal>
</template>
