<script setup lang="ts">
import type { Notification as ActivityNotification } from '~/types/api'

/**
 * The body of the Activity modal: skeleton, the U3 unavailable state, the N1/N2 empty states, or the list
 * with an inline error bar when a later poll fails (spec §8, §10).
 */
defineProps<{
  notifications: ActivityNotification[]
  loaded: boolean
  failed: boolean
  allOff: boolean
}>()

const emit = defineEmits<{
  retry: []
  read: [ActivityNotification]
  openSettings: []
}>()

const { t } = useI18n()
</script>

<template>
  <UiEmptyState
    v-if="!loaded && failed"
    icon="alert"
    tone="danger"
    size="inline"
    :title="t('selfhosted.activity.error')"
    :description="t('selfhosted.activity.errorHint')"
  >
    <UiBtn
      variant="primary"
      size="sm"
      @click="emit('retry')"
    >
      {{ t('common.retry') }}
    </UiBtn>
  </UiEmptyState>

  <div
    v-else-if="!loaded"
    class="flex flex-col gap-3 py-2"
  >
    <UiSkeleton
      v-for="i in 3"
      :key="i"
      h="2.5rem"
      rounded="md"
    />
  </div>

  <template v-else>
    <div
      v-if="failed"
      class="mb-3 flex items-center justify-between gap-3 rounded-[12px] bg-danger-soft px-3 py-2 shadow-[inset_0_0_0_1px_var(--danger-line)]"
      role="alert"
    >
      <p class="text-[13px] leading-snug text-danger-text">
        {{ t('selfhosted.activity.error') }}
      </p>
      <UiBtn
        variant="secondary"
        size="sm"
        class="shrink-0"
        @click="emit('retry')"
      >
        {{ t('common.retry') }}
      </UiBtn>
    </div>

    <UiEmptyState
      v-if="notifications.length === 0"
      icon="inbox"
      size="inline"
      :title="t('shell.nothingYet')"
      :description="allOff ? t('selfhosted.activity.remindersOff') : t('shell.nothingYetHint')"
    >
      <UiBtn
        v-if="allOff"
        variant="primary"
        size="sm"
        @click="emit('openSettings')"
      >
        {{ t('selfhosted.activity.openReminderSettings') }}
      </UiBtn>
    </UiEmptyState>

    <ul
      v-else
      class="om-scroll -mx-1 flex max-h-[52vh] flex-col gap-0.5 overflow-y-auto"
    >
      <ShellNotificationRow
        v-for="notification in notifications"
        :key="notification.id"
        :notification="notification"
        @read="emit('read', $event)"
      />
    </ul>
  </template>
</template>
