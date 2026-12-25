<script setup lang="ts">
/**
 * "Delete Final?": say what goes with it before anything happens, the way
 * deleting a course does. Confirming removes the deadline row on the server;
 * Today, Due, the calendar and the course's Deadlines view all read the same
 * store and update at once.
 */
import type { Deadline } from '~/companion/types'
import { useCompanion } from '~/companion/store'
import { storageFailureText } from '~/companion/storage-error'

const props = defineProps<{ deadline: Deadline | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ deleted: [Deadline] }>()

const c = useCompanion()
const toast = useToast()
const { t } = useI18n()
const deleting = ref(false)

async function remove(): Promise<void> {
  const d = props.deadline
  if (!d || deleting.value) return
  deleting.value = true
  try {
    await c.remove('deadlines', d.id)
    toast.success({ title: t('selfhosted.deadline.deleted', { title: d.title }) })
    open.value = false
    emit('deleted', d)
  } catch (error) {
    const storage = storageFailureText(error)
    const message = t('selfhosted.deadline.errDelete')
    toast.error(storage ? { title: message, body: storage } : message)
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <UiModal
    v-model:open="open"
    :title="deadline ? t('selfhosted.deadline.deleteTitle', { title: deadline.title }) : ''"
    size="compact"
  >
    <p class="text-[14.5px] leading-relaxed text-text-body">
      {{ t('selfhosted.deadline.deleteBody') }}
    </p>
    <template #footer>
      <UiBtn
        variant="ghost"
        :disabled="deleting"
        @click="open = false"
      >
        {{ t('selfhosted.deadline.keep') }}
      </UiBtn>
      <UiBtn
        variant="danger"
        icon="trash"
        :loading="deleting"
        @click="remove"
      >
        {{ deadline ? t('selfhosted.deadline.deleteConfirm', { title: deadline.title }) : '' }}
      </UiBtn>
    </template>
  </UiModal>
</template>
