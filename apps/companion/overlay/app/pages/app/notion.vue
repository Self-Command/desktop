<script setup lang="ts">
/**
 * Bring in your Notion: where Notes' "+ → From Notion" and a course's "+ New → From Notion…" land.
 *
 * The official page has two doors (the client contract is `companion/imports/notion.ts`): a Notion export .zip
 * (Markdown & CSV), read by this instance's own API, and Notion's page picker, offered only when the server has a
 * Notion app configured. Pages come in as pages where "Goes in" says; an assignments table comes in as deadlines
 * waiting on Today, and none is added to the calendar until the learner confirms the signal there.
 */
import type { NotionImport, NotionPage, NotionStatus } from '~/companion/imports/notion'
import {
  MAX_PICKED,
  connectNotion,
  importNotionPages,
  importNotionZip,
  importWords,
  notionPages,
  notionStatus,
} from '~/companion/imports/notion'
import { useCompanion } from '~/companion/store'
import { storageFailureText } from '~/companion/storage-error'
import { toApiError } from '~/composables/useApi'

definePageMeta({ layout: 'companion' })

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const store = useCompanion()

useHead({ title: () => t('settings.notion.title') })

const status = ref<NotionStatus | null>(null)
const wanted = ref('')
const zipInput = useTemplateRef<HTMLInputElement | null>('zipInput')
const busy = ref<'zip' | 'connect' | 'pages' | 'bring' | null>(null)
const error = ref<string | null>(null)
const detail = ref<string | null>(null)
const result = ref<{ done: NotionImport; place: string; to: string } | null>(null)
const pages = ref<NotionPage[]>([])
const pagesLoaded = ref(false)
const picked = ref<string[]>([])

const courses = computed(() => store.shelf.value)
/** The course in `?subject=`, or My notes; an id that is not a live course of theirs falls back to My notes. */
const placeId = computed<string>({
  get: () => (wanted.value && store.get('subjects', wanted.value) ? wanted.value : ''),
  set: (value) => { wanted.value = value ?? '' },
})
const subject = computed(() => (placeId.value ? store.get('subjects', placeId.value) : null))
const place = computed(() => subject.value?.title ?? t('settings.notion.myNotes'))
const openTo = computed(() => (subject.value ? `/app/courses/${subject.value.id}` : '/app/notes'))
const available = computed(() => status.value?.available === true)
const connected = computed(() => status.value?.connected === true)
const workspace = computed(() => status.value?.workspace || t('settings.notion.yourNotion'))
const allPicked = computed(() => picked.value.length >= MAX_PICKED)
const bringLabel = computed(() =>
  picked.value.length ? t('settings.notion.bring', picked.value.length) : t('settings.notion.bringNone'),
)

function edited(at: string): string {
  const date = new Date(at)
  return Number.isNaN(date.getTime())
    ? at
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

function clearOutcome(): void {
  error.value = null
  detail.value = null
  result.value = null
}

function fail(message: string, why: unknown): void {
  const note = why !== null && why !== undefined ? (storageFailureText(why) ?? toApiError(why).message) : null
  error.value = message
  detail.value = note && note !== message ? note : null
}

async function loadStatus(): Promise<void> {
  try {
    status.value = await notionStatus()
  } catch {
    status.value = null
  }
}

async function loadPages(): Promise<void> {
  busy.value = 'pages'
  try {
    pages.value = await notionPages()
    pagesLoaded.value = true
  } catch (why) {
    fail(t('settings.notion.errPages'), why)
  } finally {
    busy.value = null
  }
}

onMounted(async () => {
  const raw = route.query.subject
  wanted.value = typeof raw === 'string' ? raw : ''
  await loadStatus()
  if (!connected.value) return
  await loadPages()
  if (route.query.connected !== undefined) {
    const { connected: _connected, ...rest } = route.query
    void router.replace({ query: rest })
  }
})

/* -- From an export ---------------------------------------------------------- */

function pickZip(): void {
  if (busy.value) return
  zipInput.value?.click()
}

async function onZip(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  // Cleared so choosing the same file again still fires `change`.
  input.value = ''
  if (!file || busy.value) return
  clearOutcome()
  busy.value = 'zip'
  const into = place.value
  const to = openTo.value
  try {
    const done = await importNotionZip(store, file, subject.value?.id ?? null)
    result.value = { done, place: into, to }
  } catch (why) {
    fail(t('settings.notion.errZip'), why)
  } finally {
    busy.value = null
  }
}

/* -- Pick pages in Notion ---------------------------------------------------- */

async function connect(): Promise<void> {
  if (busy.value) return
  clearOutcome()
  busy.value = 'connect'
  try {
    await connectNotion(subject.value?.id ?? null)
  } catch (why) {
    fail(t('settings.notion.errFailed'), why)
    busy.value = null
  }
  // A page that leaves for Notion never reaches the line above; its busy state goes with it.
}

async function bring(): Promise<void> {
  if (busy.value || !picked.value.length) return
  clearOutcome()
  busy.value = 'bring'
  const chosen = pages.value.filter((page) => picked.value.includes(page.id))
  const into = place.value
  const to = openTo.value
  try {
    const done = await importNotionPages(store, chosen, subject.value?.id ?? null)
    result.value = { done, place: into, to }
    picked.value = []
    pages.value = await notionPages().catch(() => pages.value)
  } catch (why) {
    fail(t('settings.notion.errImport'), why)
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <div class="mx-auto w-full max-w-[720px] px-5 py-8 min-[900px]:py-10">
    <h1 class="t-head text-[28px] min-[900px]:text-[36px]">
      {{ t('settings.notion.heading') }}
    </h1>
    <p class="mt-3 max-w-[60ch] text-[15px] leading-relaxed text-text-body">
      {{ t('settings.notion.intro') }}
    </p>

    <div class="mt-6 flex flex-wrap items-center gap-3">
      <label
        for="notion-place"
        class="text-[13px] font-medium text-text-muted"
      >{{ t('settings.notion.goesIn') }}</label>
      <select
        id="notion-place"
        v-model="placeId"
        class="h-10 min-w-[200px] rounded-[10px] border border-border-field bg-surface px-3 text-[14px] text-text outline-none focus:border-brand focus:ring-3 focus:ring-brand-line"
      >
        <option value="">
          {{ t('settings.notion.myNotes') }}
        </option>
        <option
          v-for="course in courses"
          :key="course.id"
          :value="course.id"
        >
          {{ course.title }}
        </option>
      </select>
    </div>

    <section
      aria-labelledby="notion-export"
      class="mt-8"
    >
      <h2
        id="notion-export"
        class="font-display text-[17px] font-semibold text-text"
      >
        {{ t('settings.notion.exportTitle') }}
      </h2>
      <ol class="mt-2 grid list-decimal gap-1 pl-5 text-[14.5px] leading-relaxed text-text-body marker:text-text-faint">
        <li>{{ t('settings.notion.step1') }}</li>
        <li>{{ t('settings.notion.step2') }}</li>
        <li>{{ t('settings.notion.step3') }}</li>
      </ol>
      <div class="mt-4">
        <input
          ref="zipInput"
          type="file"
          accept=".zip,application/zip"
          class="sr-only"
          tabindex="-1"
          aria-hidden="true"
          @change="onZip"
        >
        <UiBtn
          variant="primary"
          :loading="busy === 'zip'"
          :disabled="busy !== null"
          @click="pickZip"
        >
          {{ t('settings.notion.chooseZip') }}
        </UiBtn>
      </div>

      <p
        v-if="error"
        role="alert"
        class="mt-4 flex items-start gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[13px] leading-relaxed text-danger-text"
      >
        <UiIcon
          name="alert"
          :size="14"
          class="mt-0.5 shrink-0"
        />
        <span>
          {{ error }}
          <span
            v-if="detail"
            class="mt-0.5 block text-[12px] opacity-80"
          >{{ detail }}</span>
        </span>
      </p>

      <div
        v-if="result"
        role="status"
        aria-live="polite"
        class="mt-4 grid gap-3 rounded-[14px] border border-border-rule bg-surface-mute px-4 py-3.5"
      >
        <p class="text-[14.5px] leading-relaxed text-text">
          {{ importWords(result.done, result.place) }}
        </p>
        <div class="flex flex-wrap gap-2">
          <UiBtn
            variant="secondary"
            size="sm"
            :to="result.to"
          >
            {{ t('settings.notion.open', { place: result.place }) }}
          </UiBtn>
          <UiBtn
            v-if="result.done.deadlines"
            variant="ghost"
            size="sm"
            to="/app"
          >
            {{ t('settings.notion.checkDeadlines') }}
          </UiBtn>
        </div>
      </div>
    </section>

    <section
      v-if="available"
      aria-labelledby="notion-pick"
      class="mt-10"
    >
      <h2
        id="notion-pick"
        class="font-display text-[17px] font-semibold text-text"
      >
        {{ t('settings.notion.pickTitle') }}
      </h2>
      <template v-if="!connected">
        <p class="mt-2 max-w-[60ch] text-[14.5px] leading-relaxed text-text-body">
          {{ t('settings.notion.askShare') }}
        </p>
        <UiBtn
          class="mt-4"
          variant="secondary"
          :loading="busy === 'connect'"
          :disabled="busy !== null"
          @click="connect"
        >
          {{ t('settings.notion.connect') }}
        </UiBtn>
      </template>
      <template v-else>
        <p class="mt-2 max-w-[60ch] text-[14.5px] leading-relaxed text-text-body">
          {{ t('settings.notion.sharedFrom', { workspace, max: MAX_PICKED }) }}
        </p>
        <fieldset class="mt-3">
          <legend class="sr-only">
            {{ t('settings.notion.pickTitle') }}
          </legend>
          <p
            v-if="!pagesLoaded && busy === 'pages'"
            role="status"
            class="rounded-[12px] border border-border-rule bg-surface-mute px-3.5 py-2.5 text-[13.5px] text-text-muted"
          >
            {{ t('settings.notion.pickTitle') }}…
          </p>
          <p
            v-else-if="!pages.length"
            class="rounded-[12px] border border-border-rule bg-surface-mute px-3.5 py-2.5 text-[13.5px] leading-relaxed text-text-body"
          >
            {{ t('settings.notion.nothingShared') }}
          </p>
          <ul
            v-else
            class="divide-y divide-border-rule overflow-hidden rounded-[14px] border border-border-rule bg-surface"
          >
            <li
              v-for="page in pages"
              :key="page.id"
            >
              <label class="flex cursor-pointer items-center gap-3 px-3.5 py-2.5 text-[14px] text-text transition-colors hover:bg-surface-mute">
                <input
                  v-model="picked"
                  type="checkbox"
                  class="size-4 shrink-0 accent-brand"
                  :value="page.id"
                  :disabled="!picked.includes(page.id) && allPicked"
                >
                <span class="grid size-7 shrink-0 place-items-center rounded-[8px] bg-surface-sunken text-[15px]">
                  <template v-if="page.icon">
                    {{ page.icon }}
                  </template>
                  <CompanionIcon
                    v-else
                    name="page"
                    :size="15"
                  />
                </span>
                <span class="min-w-0 flex-1 truncate">{{ page.title }}</span>
                <span
                  v-if="page.edited_at"
                  class="shrink-0 text-[12px] text-text-faint"
                >{{ t('settings.notion.edited', { when: edited(page.edited_at) }) }}</span>
              </label>
            </li>
          </ul>
        </fieldset>
        <div class="mt-4 flex flex-wrap gap-2">
          <UiBtn
            variant="primary"
            :loading="busy === 'bring'"
            :disabled="busy !== null || !picked.length"
            @click="bring"
          >
            {{ bringLabel }}
          </UiBtn>
          <UiBtn
            variant="ghost"
            :disabled="busy !== null"
            @click="connect"
          >
            {{ t('settings.notion.changeShared') }}
          </UiBtn>
        </div>
      </template>
    </section>
  </div>
</template>
