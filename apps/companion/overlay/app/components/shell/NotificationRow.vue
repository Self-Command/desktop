<script setup lang="ts">
import type { Notification as ActivityNotification } from '~/types/api'

/** One row of the Activity panel: unread dot, title, relative time and body; a click marks it read. */
defineProps<{ notification: ActivityNotification }>()
const emit = defineEmits<{ read: [ActivityNotification] }>()
</script>

<template>
  <li>
    <button
      type="button"
      class="flex w-full cursor-pointer items-start gap-3 rounded-[12px] px-2.5 py-2.5 text-left transition-colors hover:bg-surface-mute"
      @click="emit('read', notification)"
    >
      <span
        :class="[
          'mt-1.5 size-1.5 shrink-0 rounded-full',
          notification.read_at ? 'bg-border-dashed' : 'bg-brand',
        ]"
      />
      <span class="min-w-0 flex-1">
        <span class="flex items-baseline justify-between gap-3">
          <span
            :class="[
              'truncate text-[13.5px] font-medium',
              notification.read_at ? 'text-text-muted' : 'text-text',
            ]"
            >{{ notification.title }}</span
          >
          <span class="num shrink-0 text-[11px] text-text-ghost">{{ fmtRelative(notification.created_at) }}</span>
        </span>
        <span
          v-if="notification.body"
          class="mt-0.5 block text-[12.5px] leading-relaxed text-text-muted"
          >{{ notification.body }}</span
        >
      </span>
    </button>
  </li>
</template>
