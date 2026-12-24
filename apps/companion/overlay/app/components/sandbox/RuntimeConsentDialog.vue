<script setup lang="ts">
import type { RunLang } from '~/composables/useWasmSandbox'
import { LANG_MARKS } from '~/composables/useCodeExercise'
import { RUNTIME_DOWNLOAD_SOURCE, runtimeSizeKey } from '~/composables/useRuntimeConsent'

/**
 * The runtime consent gate as a modal — for the one sandbox surface with no
 * output panel to host the inline card: a code block on an editable page.
 *
 * "Not now" is the default focus: a download only happens after an explicit
 * click, and dismissing the dialog (Escape, backdrop, close) is also a "not now".
 */
const { t } = useI18n()
const props = defineProps<{ lang: RunLang }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ allow: []; deny: [] }>()

const mark = computed(() => LANG_MARKS[props.lang])
const sizeKey = computed(() => runtimeSizeKey(props.lang))
const size = computed(() => (sizeKey.value ? t(sizeKey.value) : ''))

const confirmed = ref(false)
function allow(): void {
  confirmed.value = true
  emit('allow')
  open.value = false
}
function deny(): void {
  confirmed.value = true
  emit('deny')
  open.value = false
}

watch(open, (isOpen) => {
  if (isOpen) {
    confirmed.value = false
    return
  }
  if (!confirmed.value) emit('deny')
  confirmed.value = false
})
</script>

<template>
  <UiModal
    v-model:open="open"
    :title="t('selfhosted.sandbox.consentTitle', { lang: mark.label })"
    size="compact"
  >
    <div class="grid gap-3 text-[14px] leading-relaxed text-text-body">
      <p>
        {{ t('selfhosted.sandbox.consentBody', { lang: mark.label, source: RUNTIME_DOWNLOAD_SOURCE }) }}
      </p>
      <p
        v-if="size"
        class="text-[13px] text-text-muted"
      >
        {{ size }}
      </p>
    </div>
    <template #footer>
      <UiBtn
        variant="ghost"
        autofocus
        @click="deny"
      >
        {{ t('selfhosted.sandbox.consentDeny') }}
      </UiBtn>
      <UiBtn
        variant="primary"
        icon="download"
        @click="allow"
      >
        {{ t('selfhosted.sandbox.consentAllow') }}
      </UiBtn>
    </template>
  </UiModal>
</template>
