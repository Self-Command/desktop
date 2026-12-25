<script setup lang="ts">
/**
 * A course's share panel on a single-user instance: one read-only link, no class.
 *
 * Same card and data as the exported panel (`shares.ts`), but the words say what is true here
 * — anyone with the link can read the course, and nobody can join or edit it — and a failed
 * load says so with a retry instead of looking like "no link yet". `New link…` and
 * `Turn off sharing…` ask first, because both break the link that was already sent.
 */
import type { Subject } from '~/companion/types'
import {
  newShareLink,
  shareCourse,
  shareView,
  type CourseShareView,
  type ShareFace,
} from '~/companion/shares'
import { toApiError } from '~/composables/useApi'

const props = defineProps<{ subject: Subject }>()

const { t } = useI18n()
const api = useApi()
const toast = useToast()

const view = ref<CourseShareView | null>(null)
const loading = ref(false)
const loadError = ref<string | null>(null)
const busy = ref(false)

/** A class this course belongs to (a hosted institution's share); never set on a single-user data set. */
const klass = computed(() => (view.value as { group?: { id: string; name: string } | null } | null)?.group ?? null)
const canInvite = computed(() => !klass.value || Boolean(view.value?.code))

const copyBtn = useTemplateRef<{ $el?: HTMLElement } | null>('copyBtn')

const HUES = ['leaf', 'sky', 'apricot', 'lilac', 'rose', 'butter']
const faceStyle = (f: ShareFace) => ({
  background: `var(--${HUES[f.hue % 6]}-soft)`,
  color: `var(--${HUES[f.hue % 6]}-ink)`,
})

async function load(): Promise<void> {
  loadError.value = null
  if (!props.subject.share_id) {
    view.value = null
    loading.value = false
    return
  }
  loading.value = true
  try {
    view.value = await shareView(props.subject.share_id)
  } catch (raw) {
    const error = toApiError(raw)
    if (error.status === 401) return
    // A revoked or expired link is the server's "sharing is off" answer, not a failed load.
    if (error.status === 404 || error.status === 410) {
      view.value = null
      return
    }
    view.value = null
    loadError.value = error.message || t('selfhosted.m5.class.loadFailed')
  } finally {
    loading.value = false
  }
}

watch(() => [props.subject.id, props.subject.share_id], () => void load(), { immediate: true })

/* -- Copy -------------------------------------------------------------------- */

async function copyLink(url: string): Promise<void> {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('no clipboard')
    await navigator.clipboard.writeText(url)
    toast.success({
      title: t('selfhosted.m5.class.copied', { url: url.replace(/^https?:\/\//, '') }),
      body: t('selfhosted.m5.class.copiedBody'),
    })
  } catch {
    toast.error({ title: t('selfhosted.m5.class.copyDenied') })
  }
}

async function invite(): Promise<void> {
  if (busy.value) return
  busy.value = true
  try {
    const created = await shareCourse(props.subject.id)
    view.value = created
    await copyLink(created.url)
    await nextTick()
    copyBtn.value?.$el?.focus()
  } catch (raw) {
    const error = toApiError(raw)
    if (error.status === 401) return
    if (error.status === 422) toast.error({ title: error.message })
    else {
      toast.error({
        title: t('selfhosted.m5.class.linkFailed'),
        body: t('selfhosted.m5.class.checkConnection'),
      })
    }
  } finally {
    busy.value = false
  }
}

/* -- External share links ---------------------------------------------------- */

const sendTo = computed(() => {
  const url = view.value?.url
  if (!url) return []
  const text = t('selfhosted.m5.class.shareText', { title: props.subject.title })
  return [
    { name: 'Telegram', href: `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}` },
    { name: 'WhatsApp', href: `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}` },
  ]
})

/* -- New link / turn off (confirm first) ------------------------------------- */

type DialogKind = 'new' | 'off'

const dialog = ref<DialogKind | null>(null)
const dialogBusy = ref(false)
const dialogError = ref<string | null>(null)
let dialogTrigger: HTMLElement | null = null

const dialogOpen = computed({
  get: () => dialog.value !== null,
  set: (open: boolean) => {
    if (!open) closeDialog()
  },
})

const dialogTitle = computed(() =>
  dialog.value === 'new' ? t('selfhosted.m5.class.newLinkTitle') : t('selfhosted.m5.class.turnOffTitle'),
)
const dialogBody = computed(() =>
  dialog.value === 'new' ? t('selfhosted.m5.class.newLinkBody') : t('selfhosted.m5.class.turnOffBody'),
)
const dialogKeep = computed(() =>
  dialog.value === 'new' ? t('selfhosted.m5.class.newLinkKeep') : t('selfhosted.m5.class.turnOffKeep'),
)
const dialogConfirm = computed(() =>
  dialog.value === 'new' ? t('selfhosted.m5.class.newLinkConfirm') : t('selfhosted.m5.class.turnOffConfirm'),
)

function openDialog(kind: DialogKind, event: Event): void {
  dialogTrigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  dialogError.value = null
  dialog.value = kind
}

function closeDialog(): void {
  dialog.value = null
  const trigger = dialogTrigger
  dialogTrigger = null
  void nextTick(() => trigger?.focus({ preventScroll: true }))
}

async function confirmNew(): Promise<void> {
  const current = view.value
  if (!current || dialogBusy.value) return
  dialogBusy.value = true
  dialogError.value = null
  let ok = false
  try {
    view.value = await newShareLink(current.id)
    ok = true
  } catch (raw) {
    const error = toApiError(raw)
    if (error.status !== 401) dialogError.value = t('selfhosted.m5.class.newLinkFailed')
  } finally {
    dialogBusy.value = false
  }
  if (!ok) return
  closeDialog()
  toast.success({ title: t('selfhosted.m5.class.newLinkMade') })
  await nextTick()
  copyBtn.value?.$el?.focus()
}

async function confirmOff(): Promise<void> {
  const current = view.value
  if (!current || dialogBusy.value) return
  dialogBusy.value = true
  dialogError.value = null
  let ok = false
  try {
    await api.del(`/companion/shares/${current.id}`)
    ok = true
  } catch (raw) {
    const error = toApiError(raw)
    if (error.status !== 401) dialogError.value = t('selfhosted.m5.class.turnOffFailed')
  } finally {
    dialogBusy.value = false
  }
  if (!ok) return
  closeDialog()
  view.value = null
  toast.success({ title: t('selfhosted.m5.class.turnedOff') })
}

function confirmAction(): void {
  if (dialog.value === 'new') void confirmNew()
  else if (dialog.value === 'off') void confirmOff()
}
</script>

<template>
  <section class="rounded-[18px] bg-surface p-5 shadow-card ring-1 ring-border">
    <!-- Loading a link that exists: two quiet lines so the card keeps its height. -->
    <div
      v-if="loading && !view && !loadError"
      role="status"
    >
      <span class="sr-only">{{ t('common.loading') }}</span>
      <div
        class="grid gap-2.5"
        aria-hidden="true"
      >
        <UiSkeleton class="h-4 w-40 rounded-full" />
        <UiSkeleton class="h-3 w-56 max-w-full rounded-full" />
      </div>
    </div>

    <!-- The link did not load. Never dressed up as "no link yet". -->
    <div
      v-else-if="loadError"
      role="alert"
      class="grid justify-items-start gap-2"
    >
      <p class="text-[15px] font-semibold text-text">
        {{ t('selfhosted.m5.class.loadFailed') }}
      </p>
      <p class="text-[13.5px] leading-relaxed text-text-muted">
        {{ t('selfhosted.m5.class.loadFailedBody') }}
      </p>
      <p class="text-[13px] break-words text-text-muted">
        {{ loadError }}
      </p>
      <UiBtn
        variant="secondary"
        size="sm"
        class="max-sm:min-h-11"
        @click="load"
      >
        {{ t('common.retry') }}
      </UiBtn>
    </div>

    <!-- No link yet. -->
    <div
      v-else-if="!view"
      class="flex flex-wrap items-center gap-3"
    >
      <div class="min-w-0 flex-1">
        <h2 class="text-[15px] font-semibold text-text">
          {{ t('selfhosted.m5.class.title') }}
        </h2>
        <p class="mt-0.5 text-[13.5px] leading-relaxed text-text-soft">
          {{ t('selfhosted.m5.class.hint') }}
        </p>
      </div>
      <UiBtn
        v-if="canInvite"
        variant="primary"
        size="sm"
        icon="users"
        class="shrink-0 max-sm:min-h-11 max-sm:w-full"
        :loading="busy"
        @click="invite"
      >
        {{ t('selfhosted.m5.class.createLink') }}
      </UiBtn>
    </div>

    <!-- A live read-only link. -->
    <template v-else>
      <div class="flex flex-wrap items-start gap-3">
        <div class="min-w-0 flex-1">
          <h2 class="text-[15px] font-semibold text-text">
            {{ t('selfhosted.m5.class.sharedTitle') }}
          </h2>
          <p class="mt-0.5 text-[13.5px] leading-relaxed text-text-soft">
            {{ t('selfhosted.m5.class.sharedSub') }}
          </p>
        </div>
        <div
          v-if="view.members.length > 1"
          class="flex -space-x-1.5"
          aria-hidden="true"
        >
          <span
            v-for="f in view.members.slice(0, 5)"
            :key="f.initials + f.name"
            class="grid size-7 place-items-center rounded-full text-[11px] font-semibold ring-2 ring-surface"
            :style="faceStyle(f)"
          >{{ f.initials }}</span>
        </div>
        <UiBtn
          ref="copyBtn"
          variant="secondary"
          size="sm"
          icon="link"
          class="shrink-0 max-sm:min-h-11 max-sm:w-full"
          @click="copyLink(view.url)"
        >
          {{ t('selfhosted.m5.class.copyLink') }}
        </UiBtn>
      </div>

      <p class="num mt-3 text-[12.5px] break-all text-text-muted">
        <span class="sr-only">{{ t('selfhosted.m5.class.linkLabel') }}: </span>{{ view.url }}
      </p>

      <p
        v-if="sendTo.length"
        class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13.5px] text-text-muted"
      >
        {{ t('shell.sendGroup') }}
        <a
          v-for="app in sendTo"
          :key="app.name"
          :href="app.href"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex min-h-11 items-center gap-1.5 font-semibold text-text-soft hover:text-text hover:underline sm:min-h-0"
        >
          <UiIcon
            name="external"
            :size="13"
          />
          {{ app.name }}
        </a>
      </p>

      <NuxtLink
        v-if="klass"
        :to="`/app/class/${klass.id}`"
        class="mt-3 inline-flex items-center gap-1 text-[14px] font-semibold text-brand hover:underline hover:underline-offset-4"
      >
        {{ t('shell.openClass', { name: klass.name }) }}
        <UiIcon
          name="chevron-right"
          :size="15"
        />
      </NuxtLink>

      <div class="mt-3 flex flex-wrap gap-2 border-t border-border-rule pt-3">
        <UiBtn
          variant="ghost"
          size="sm"
          class="max-sm:min-h-11"
          @click="openDialog('new', $event)"
        >
          {{ t('selfhosted.m5.class.newLink') }}
        </UiBtn>
        <UiBtn
          variant="ghost"
          size="sm"
          class="max-sm:min-h-11"
          @click="openDialog('off', $event)"
        >
          {{ t('selfhosted.m5.class.turnOff') }}
        </UiBtn>
      </div>
    </template>

    <UiModal
      v-model:open="dialogOpen"
      persistent
      size="compact"
      :title="dialogTitle"
    >
      <div class="grid gap-3">
        <p class="text-[14.5px] leading-relaxed text-text-body">
          {{ dialogBody }}
        </p>
        <p
          v-if="dialogError"
          role="alert"
          class="text-[13px] font-medium text-danger-text"
        >
          {{ dialogError }}
        </p>
      </div>
      <template #footer>
        <UiBtn
          variant="primary"
          :disabled="dialogBusy"
          autofocus
          @click="closeDialog"
        >
          {{ dialogKeep }}
        </UiBtn>
        <UiBtn
          variant="danger"
          :loading="dialogBusy"
          @click="confirmAction"
        >
          {{ dialogConfirm }}
        </UiBtn>
      </template>
    </UiModal>
  </section>
</template>
