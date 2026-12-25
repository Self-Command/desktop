<script setup lang="ts">
/** The chat's "connect your school" door: a photo or PDF works here; what needs a hosted service says so. */
import type { ConnectKind } from '~/companion/create'

const props = defineProps<{ kind: ConnectKind | null }>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()

const open = computed({
  get: () => props.kind !== null,
  set: (value) => {
    if (!value) emit('close')
  },
})
</script>

<template>
  <UiModal
    v-model:open="open"
    :title="kind === 'photo' ? t('selfhosted.m5.vision.connectTitle') : t('selfhosted.m5.vision.connectElsewhereTitle')"
    size="md"
  >
    <CompanionCreatePhotoImport v-if="kind === 'photo'" />
    <div
      v-else
      class="grid justify-items-start gap-4"
    >
      <p class="text-[15px] leading-relaxed text-text-body">
        {{ t('selfhosted.m5.vision.connectElsewhere') }}
      </p>
      <UiBtn
        variant="secondary"
        to="/app/settings?section=integrations"
      >
        {{ t('selfhosted.m5.vision.openIntegrations') }}
      </UiBtn>
    </div>
  </UiModal>
</template>
