<script setup lang="ts">
/**
 * YouTube: a video or playlist link brought in through `POST /companion/imports/youtube`.
 * The endpoint is the real one (DEV-94): without a configured YouTube API key it answers
 * 503 `not_configured`, which is shown as-is with a retry and a way to use Notes instead.
 */
import { toApiError } from '~/composables/useApi'
import { useCompanion } from '~/companion/store'
import { storageFailureText } from '~/companion/storage-error'
import type { Item } from '~/companion/types'

interface YouTubeImportResult {
  page: Item
  items: Item[]
  created: number
  updated: number
  unchanged: number
}

defineProps<{ title: string; description: string }>()

const open = defineModel<boolean>('open', { default: false })
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const c = useCompanion()

const url = ref('')
const busy = ref(false)
const error = ref<string | null>(null)
const errorCode = ref('')
const result = ref<YouTubeImportResult | null>(null)

watch(open, (now) => {
  if (now) return
  url.value = ''
  busy.value = false
  error.value = null
  errorCode.value = ''
  result.value = null
})

async function submit(): Promise<void> {
  if (busy.value) return
  const value = url.value.trim()
  if (!/^https?:\/\//i.test(value)) {
    errorCode.value = 'invalid_url'
    error.value = t('integrations.link.bad')
    return
  }
  busy.value = true
  error.value = null
  errorCode.value = ''
  result.value = null
  try {
    const res = await api.post<YouTubeImportResult>('/companion/imports/youtube', { url: value })
    c.rows.items[res.page.id] = res.page
    for (const item of res.items ?? []) c.rows.items[item.id] = item
    result.value = res
    url.value = ''
    toast.success({
      title: t('selfhosted.m4.integrations.youtubeDone'),
      body: t('selfhosted.m4.integrations.youtubeCounts', {
        created: res.created ?? 0,
        updated: res.updated ?? 0,
        unchanged: res.unchanged ?? 0,
      }),
    })
  } catch (raw) {
    const apiError = toApiError(raw)
    if (apiError.status === 401) return
    const body = apiError.data as { code?: string } | null
    errorCode.value = typeof body?.code === 'string' ? body.code : ''
    error.value = storageFailureText(raw) ?? apiError.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UiModal
    v-model:open="open"
    :title="title"
    :description="description"
    size="md"
  >
    <form
      class="grid gap-3"
      novalidate
      @submit.prevent="submit"
    >
      <p class="text-[13.5px] leading-relaxed text-text-muted">
        {{ t('selfhosted.m4.integrations.youtubeNote') }}
      </p>
      <div class="flex w-full flex-col gap-1.5">
        <label
          for="cp-youtube-url"
          class="text-[13px] font-semibold text-text-dim"
        >{{ t('integrations.link.label') }}</label>
        <input
          id="cp-youtube-url"
          v-model="url"
          type="url"
          inputmode="url"
          autocomplete="off"
          :placeholder="t('integrations.hub.youtubeEx')"
          :disabled="busy"
          class="h-11 w-full min-w-0 rounded-[14px] border border-border-field bg-surface px-3.5 text-[14px] outline-none placeholder:text-text-faint focus:border-brand focus:ring-3 focus:ring-brand-line disabled:opacity-55"
        >
      </div>

      <p
        v-if="error"
        role="alert"
        class="flex items-start gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[12.5px] text-danger-text"
      >
        <UiIcon
          name="alert"
          :size="14"
          class="mt-px shrink-0"
        />
        <span class="min-w-0 flex-1 break-words">
          {{ error }}
          <template v-if="errorCode === 'not_configured'">
            {{ t('selfhosted.m4.integrations.limit.hostedAlt') }}
          </template>
        </span>
      </p>

      <p
        v-if="result"
        role="status"
        class="rounded-[12px] border border-border-rule bg-surface-mute px-3 py-2 text-[13px] leading-relaxed text-text-body"
      >
        {{ t('selfhosted.m4.integrations.youtubeCounts', {
          created: result.created ?? 0,
          updated: result.updated ?? 0,
          unchanged: result.unchanged ?? 0,
        }) }}
        <NuxtLink
          :to="`/app/notes/${result.page.id}`"
          class="ml-1 font-semibold text-brand hover:underline"
          @click="open = false"
        >
          {{ t('selfhosted.m4.integrations.openPage') }}
        </NuxtLink>
      </p>

      <div class="mt-1 flex flex-wrap items-center gap-2">
        <UiBtn
          type="submit"
          variant="primary"
          icon="video"
          :loading="busy"
          :disabled="busy || !url.trim()"
        >
          {{ t('integrations.act.addVideo') }}
        </UiBtn>
        <UiBtn
          v-if="error"
          variant="danger"
          size="sm"
          :disabled="busy"
          @click="submit"
        >
          {{ t('common.retry') }}
        </UiBtn>
        <UiBtn
          variant="ghost"
          @click="open = false"
        >
          {{ t('common.close') }}
        </UiBtn>
      </div>
    </form>
  </UiModal>
</template>
