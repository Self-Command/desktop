<script setup lang="ts">
/** ChatGPT / Claude: shows the real connector state; a hosted connector can't be added here, an existing one can be removed. */
interface McpRow {
  id: string
  name: string
}

defineProps<{
  title: string
  description: string
  connection: McpRow | null
  busy?: boolean
  error?: string | null
}>()

const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ disconnect: [] }>()
const { t } = useI18n()
</script>

<template>
  <UiModal
    v-model:open="open"
    :title="title"
    :description="description"
    size="md"
  >
    <template v-if="connection">
      <UiStatusLine
        tone="ok"
        :text="t('integrations.connectedTo', { name: connection.name || title })"
      />
      <p class="mt-2 text-[14px] leading-relaxed text-text-muted">
        {{ t('selfhosted.m4.integrations.mcpConnected') }}
      </p>
      <p
        v-if="error"
        role="alert"
        class="mt-3 flex items-start gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[12.5px] text-danger-text"
      >
        <UiIcon
          name="alert"
          :size="14"
          class="mt-px shrink-0"
        />
        <span class="min-w-0 break-words">{{ error }}</span>
      </p>
    </template>
    <template v-else>
      <p class="text-[14px] leading-relaxed text-text-body">
        {{ t('selfhosted.m4.integrations.limit.hosted') }}
      </p>
      <p class="mt-2 text-[14px] leading-relaxed text-text-muted">
        {{ t('selfhosted.m4.integrations.limit.hostedAlt') }}
      </p>
    </template>

    <template #footer>
      <template v-if="connection">
        <UiBtn
          variant="ghost"
          @click="open = false"
        >
          {{ t('common.close') }}
        </UiBtn>
        <UiBtn
          variant="danger"
          :loading="busy"
          :disabled="busy"
          @click="emit('disconnect')"
        >
          {{ t('selfhosted.m4.integrations.disconnect') }}
        </UiBtn>
      </template>
      <UiBtn
        v-else
        variant="primary"
        autofocus
        @click="open = false"
      >
        {{ t('common.close') }}
      </UiBtn>
    </template>
  </UiModal>
</template>
