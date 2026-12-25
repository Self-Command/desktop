<script setup lang="ts">
/**
 * The public read-only page behind a share link (`/shared/<code>`, and `/join/<code>` with a
 * single-user note). It reads `GET /api/public/shares/:code` with no session: the token in the
 * path is the credential. Nothing here can edit, join or pay — there are no members, no feed
 * and no account controls, and a dead or unknown link answers with one honest "not available".
 */
import type { Assessment, Block } from '~/types/api'
import type { Subject } from '~/companion/types'
import { cardLine } from '~/companion/shares'
import { toApiError } from '~/composables/useApi'
import BlockRenderer from '~/components/blocks/BlockRenderer.vue'
import BlockShell from '~/components/blocks/BlockShell.vue'
import CompanionCourseCover from '~/components/companion/course/Cover.vue'
import CompanionSelfhostedNotice from './Notice.vue'

const props = withDefaults(
  defineProps<{
    code: string
    joinNotice?: boolean
  }>(),
  { joinNotice: false },
)

interface PublicLesson {
  id: number
  title: string
  summary?: string | null
  blocks?: Block[]
  assessments?: Assessment[]
}

interface PublicTopic {
  id: string
  title: string
  summary?: string | null
  lessons?: PublicLesson[]
}

interface PublicDeadline {
  id: string
  title: string
  kind?: string
  due_at?: string | null
}

interface PublicMaterial {
  id: string
  title: string
  mime?: string | null
  size?: number | null
  url?: string | null
}

interface PublicCourse {
  title: string
  code?: string | null
  color?: string | null
  icon?: string | null
  lecturer?: string | null
  format?: string | null
  updated_at?: string | null
  topics?: PublicTopic[]
  deadlines?: PublicDeadline[]
  materials?: PublicMaterial[]
}

interface PublicShare {
  code: string
  title: string
  course_code?: string | null
  color?: string | null
  by?: string | null
  topics?: number
  files?: number
  dates?: number
  url?: string
  read_only?: boolean
  expires_at?: string | null
  logo_url?: string | null
  course?: PublicCourse | null
}

const { t } = useI18n()
const api = useApi()
const auth = useAuth()
useAppTheme()

const loading = ref(true)
const share = ref<PublicShare | null>(null)
const failure = ref<{ kind: 'unavailable' | 'rateLimited' | 'failed'; message: string } | null>(null)

const title = computed(() => share.value?.title || share.value?.course?.title || '')
const course = computed(() => share.value?.course ?? null)
const topics = computed(() => course.value?.topics ?? [])
const deadlines = computed(() => course.value?.deadlines ?? [])
const materials = computed(() => course.value?.materials ?? [])

const coverSubject = computed<Subject | null>(() => {
  const c = course.value
  if (!c) return null
  return {
    id: '',
    title: c.title,
    code: c.code ?? null,
    color: c.color ?? 'c8',
    lecturer: c.lecturer ?? null,
    source: 'public',
    source_ref: null,
    source_url: null,
    format: c.format === 'path' ? 'path' : 'weeks',
    generated_course_id: null,
    recording_allowed: false,
    position: 0,
    archived_at: null,
    group_name: null,
    try_first: false,
    goal_id: null,
    icon: c.icon ?? null,
    updated_at: c.updated_at ?? undefined,
  } as unknown as Subject
})

/** `cardLine` from the official share client; it formats the counts under the title. */
const line = computed(() => {
  const s = share.value
  if (!s) return ''
  return cardLine({ topics: s.topics ?? topics.value.length, files: s.files ?? materials.value.length, dates: s.dates ?? deadlines.value.length })
})

function formatSize(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** The voice blocks keep their words on a read-only page; their audio/recording controls need a session. */
function readOnlyKind(type: string): 'audio' | 'speaking' | 'dialogue' | null {
  return type === 'audio' || type === 'speaking' || type === 'dialogue' ? type : null
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function payloadOf(block: Block): Record<string, any> {
  return (block.payload ?? {}) as Record<string, any>
}

useHead({
  title: () => (title.value ? `${title.value} · BiliMind` : 'BiliMind'),
  meta: [{ name: 'robots', content: 'noindex' }],
})

async function load(): Promise<void> {
  loading.value = true
  failure.value = null
  try {
    share.value = await api.get<PublicShare>(`/public/shares/${encodeURIComponent(props.code)}`)
  } catch (raw) {
    const error = toApiError(raw)
    share.value = null
    if (error.status === 404 || error.status === 410) failure.value = { kind: 'unavailable', message: '' }
    else if (error.status === 429) failure.value = { kind: 'rateLimited', message: '' }
    else failure.value = { kind: 'failed', message: error.message || t('selfhosted.m5.share.failedBody') }
  } finally {
    loading.value = false
  }
}

watch(() => props.code, () => void load(), { immediate: true })
</script>

<template>
  <div class="flex min-h-dvh flex-col bg-bg text-text">
    <header class="flex h-[52px] items-center justify-between gap-2 border-b border-border-rule bg-surface px-4">
      <span class="flex items-center gap-2">
        <UiBrandMark class="size-7" />
        <span class="font-display text-[17px] font-semibold tracking-[-0.02em]">BiliMind</span>
      </span>
      <UiBadge
        tone="outline"
        size="xs"
      >
        {{ t('selfhosted.m5.share.badge') }}
      </UiBadge>
    </header>

    <main class="flex-1">
      <!-- Loading: skeleton shape of the page, announced once. -->
      <div
        v-if="loading"
        class="mx-auto w-full max-w-[760px] px-4 py-7 sm:px-6 min-[900px]:py-10"
        role="status"
      >
        <span class="sr-only">{{ t('selfhosted.m5.share.loading') }}</span>
        <div
          class="grid gap-3"
          aria-hidden="true"
        >
          <UiSkeleton class="h-8 w-2/3 rounded-xl" />
          <UiSkeleton class="h-4 w-40 rounded-full" />
          <UiSkeleton class="mt-4 h-24 w-full rounded-xl" />
          <UiSkeleton class="h-16 w-full rounded-xl" />
        </div>
      </div>

      <!-- A dead, replaced or unknown link: one message for all three. -->
      <div
        v-else-if="failure?.kind === 'unavailable'"
        class="mx-auto w-full max-w-[760px] px-4 py-7 sm:px-6 min-[900px]:py-10"
      >
        <UiCard
          pad="lg"
          class="mx-auto mt-10 w-full max-w-[460px] text-center"
        >
          <span
            class="mx-auto grid size-11 place-items-center rounded-[14px] bg-surface-sunken text-text-soft"
            aria-hidden="true"
          >
            <UiIcon
              name="lock"
              :size="18"
            />
          </span>
          <h1 class="t-head mt-4 text-[22px]">
            {{ t('selfhosted.m5.share.unavailableTitle') }}
          </h1>
          <p class="mt-2 text-[14px] leading-relaxed text-text-muted">
            {{ t('selfhosted.m5.share.unavailableBody') }}
          </p>
          <UiBtn
            variant="primary"
            size="lg"
            to="/"
            class="mt-5 max-sm:w-full"
          >
            {{ t('selfhosted.m5.share.goHome') }}
          </UiBtn>
        </UiCard>
      </div>

      <div
        v-else-if="failure?.kind === 'rateLimited'"
        class="mx-auto w-full max-w-[760px] px-4 py-7 sm:px-6 min-[900px]:py-10"
      >
        <UiCard
          pad="lg"
          class="mx-auto mt-10 w-full max-w-[460px] text-center"
        >
          <span
            class="mx-auto grid size-11 place-items-center rounded-[14px] bg-surface-sunken text-text-soft"
            aria-hidden="true"
          >
            <UiIcon
              name="clock"
              :size="18"
            />
          </span>
          <h1 class="t-head mt-4 text-[22px]">
            {{ t('selfhosted.m5.share.unavailableTitle') }}
          </h1>
          <p class="mt-2 text-[14px] leading-relaxed text-text-muted">
            {{ t('selfhosted.m5.share.rateLimited') }}
          </p>
          <UiBtn
            variant="primary"
            size="lg"
            to="/"
            class="mt-5 max-sm:w-full"
          >
            {{ t('selfhosted.m5.share.goHome') }}
          </UiBtn>
        </UiCard>
      </div>

      <!-- A real failure: retry, and do not pretend the link is dead. -->
      <div
        v-else-if="failure"
        class="mx-auto w-full max-w-[760px] px-4 py-7 sm:px-6 min-[900px]:py-10"
      >
        <UiCard
          pad="lg"
          role="alert"
          class="mx-auto mt-10 w-full max-w-[460px] text-center"
        >
          <h1 class="t-head text-[22px]">
            {{ t('selfhosted.m5.share.failedTitle') }}
          </h1>
          <p class="mt-2 text-[14px] leading-relaxed text-text-muted">
            {{ failure.message || t('selfhosted.m5.share.failedBody') }}
          </p>
          <UiBtn
            variant="primary"
            size="lg"
            class="mt-5 max-sm:w-full"
            @click="load"
          >
            {{ t('common.retry') }}
          </UiBtn>
        </UiCard>
      </div>

      <div
        v-else-if="share"
        class="mx-auto w-full max-w-[760px] px-4 py-7 sm:px-6 min-[900px]:py-10"
      >
        <div class="flex items-start gap-3">
          <img
            v-if="share.logo_url"
            :src="share.logo_url"
            alt=""
            class="size-11 shrink-0 rounded-[12px] object-cover"
          >
          <CompanionCourseCover
            v-else-if="coverSubject"
            :subject="coverSubject"
            size="sm"
            :px="44"
          />
          <div class="min-w-0">
            <h1 class="t-head text-[28px] break-words min-[900px]:text-[36px]">
              {{ title || t('selfhosted.m5.share.untitled') }}
            </h1>
            <p class="mt-2 text-[14px] text-text-muted">
              <template v-if="share.by">
                {{ t('selfhosted.m5.share.by', { name: share.by }) }} ·
              </template>
              {{ line }}
            </p>
          </div>
        </div>

        <div
          v-if="joinNotice"
          class="mt-4 rounded-[12px] border border-border-rule bg-surface-mute px-3.5 py-2.5 text-[13px] leading-relaxed text-text-muted"
        >
          {{ t('selfhosted.m5.share.joinNotice') }}
        </div>

        <hr class="my-7 border-border-rule">

        <!-- Topics & lessons -->
        <section aria-labelledby="shared-topics">
          <h2
            id="shared-topics"
            class="t-head text-[19px]"
          >
            {{ t('selfhosted.m5.share.topicsTitle') }}
          </h2>

          <p
            v-if="!topics.length"
            class="mt-3 text-[14px] text-text-muted"
          >
            {{ t('selfhosted.m5.share.emptyCourse') }}
          </p>

          <ul
            v-else
            class="mt-3 divide-y divide-border-rule border-y border-border-rule"
          >
            <li
              v-for="topic in topics"
              :key="topic.id"
              class="py-4"
            >
              <h3 class="text-[15px] font-semibold break-words text-text">
                {{ topic.title }}
              </h3>
              <p
                v-if="topic.summary"
                class="mt-1 text-[14px] leading-relaxed text-text-muted"
              >
                {{ topic.summary }}
              </p>

              <ul
                v-if="topic.lessons?.length"
                class="mt-2 grid gap-3"
              >
                <li
                  v-for="lesson in topic.lessons"
                  :key="lesson.id"
                  class="min-w-0"
                >
                  <h4 class="text-[14px] font-semibold break-words text-text-body">
                    {{ lesson.title }}
                  </h4>
                  <p
                    v-if="lesson.summary"
                    class="mt-0.5 text-[13px] leading-relaxed text-text-muted"
                  >
                    {{ lesson.summary }}
                  </p>

                  <div
                    v-if="lesson.blocks?.length || lesson.assessments?.length"
                    class="mt-3 grid min-w-0 gap-4"
                  >
                    <template
                      v-for="block in lesson.blocks ?? []"
                      :key="block.id"
                    >
                      <BlockShell
                        v-if="readOnlyKind(block.type)"
                        :type="block.type"
                        :source-material-ids="block.source_material_ids"
                      >
                        <template v-if="block.type === 'audio'">
                          <p
                            v-if="payloadOf(block).script_markdown"
                            class="text-[14.5px] leading-relaxed whitespace-pre-line text-text-body"
                          >
                            {{ payloadOf(block).script_markdown }}
                          </p>
                        </template>

                        <template v-else-if="block.type === 'speaking'">
                          <p
                            v-if="payloadOf(block).intro_markdown"
                            class="mb-3 text-[14px] leading-relaxed whitespace-pre-line text-text-soft"
                          >
                            {{ payloadOf(block).intro_markdown }}
                          </p>
                          <ul class="grid gap-2">
                            <li
                              v-for="(item, index) in (payloadOf(block).items ?? [])"
                              :key="index"
                              class="rounded-[12px] bg-surface-mute px-3.5 py-2.5"
                            >
                              <p class="font-display text-[15px] leading-snug font-semibold">
                                {{ item.text }}
                              </p>
                              <p
                                v-if="item.translation"
                                class="mt-1 text-[12.5px] text-text-muted"
                              >
                                {{ item.translation }}
                              </p>
                              <p
                                v-if="item.phonetic"
                                class="mt-0.5 text-[12px] text-brand"
                              >
                                /{{ item.phonetic }}/
                              </p>
                            </li>
                          </ul>
                        </template>

                        <template v-else-if="block.type === 'dialogue'">
                          <p
                            v-if="payloadOf(block).scenario_markdown"
                            class="text-[14px] leading-relaxed whitespace-pre-line text-text-body"
                          >
                            {{ payloadOf(block).scenario_markdown }}
                          </p>
                          <p
                            v-if="payloadOf(block).goal"
                            class="mt-2 text-[13px] text-text-muted"
                          >
                            Goal: {{ payloadOf(block).goal }}
                          </p>
                        </template>
                      </BlockShell>

                      <BlockRenderer
                        v-else
                        :block="block"
                        :assessments="lesson.assessments ?? []"
                        readonly
                      />
                    </template>
                  </div>
                </li>
              </ul>
            </li>
          </ul>
        </section>

        <!-- Dates -->
        <section
          class="mt-8"
          aria-labelledby="shared-dates"
        >
          <h2
            id="shared-dates"
            class="t-head text-[19px]"
          >
            {{ t('selfhosted.m5.share.datesTitle') }}
          </h2>
          <p
            v-if="!deadlines.length"
            class="mt-3 text-[14px] text-text-muted"
          >
            {{ t('selfhosted.m5.share.noDates') }}
          </p>
          <ul
            v-else
            class="mt-3 divide-y divide-border-rule border-y border-border-rule"
          >
            <li
              v-for="deadline in deadlines"
              :key="deadline.id"
              class="flex items-baseline justify-between gap-3 py-3"
            >
              <span class="min-w-0 text-[14px] break-words text-text-body">{{ deadline.title }}</span>
              <span class="num shrink-0 text-[13px] text-text-muted">{{ fmtDate(deadline.due_at) }}</span>
            </li>
          </ul>
        </section>

        <!-- Files -->
        <section
          class="mt-8"
          aria-labelledby="shared-files"
        >
          <h2
            id="shared-files"
            class="t-head text-[19px]"
          >
            {{ t('selfhosted.m5.share.materialsTitle') }}
          </h2>
          <p
            v-if="!materials.length"
            class="mt-3 text-[14px] text-text-muted"
          >
            {{ t('selfhosted.m5.share.noMaterials') }}
          </p>
          <ul
            v-else
            class="mt-3 divide-y divide-border-rule border-y border-border-rule"
          >
            <li
              v-for="material in materials"
              :key="material.id"
              class="flex items-center gap-2 py-3 text-[14px] text-text-body"
            >
              <UiIcon
                name="file"
                :size="14"
                class="shrink-0 text-text-muted"
              />
              <a
                v-if="material.url"
                :href="material.url"
                target="_blank"
                rel="noopener noreferrer"
                class="min-w-0 flex-1 truncate underline-offset-4 hover:underline"
              >{{ material.title }}</a>
              <span
                v-else
                class="min-w-0 flex-1 truncate"
              >{{ material.title }}</span>
              <span
                v-if="formatSize(material.size)"
                class="num ml-auto shrink-0 text-[12.5px] text-text-muted"
              >{{ formatSize(material.size) }}</span>
            </li>
          </ul>
        </section>
      </div>
    </main>

    <footer class="mx-auto w-full max-w-[760px] border-t border-border-rule px-4 py-5 text-[12.5px] leading-relaxed text-text-muted sm:px-6">
      <p>{{ t('selfhosted.m5.share.readOnlyNote') }}</p>
      <div class="mt-3">
        <CompanionSelfhostedNotice compact />
      </div>
      <p class="mt-3">
        <NuxtLink
          :to="auth.isAuthenticated.value ? '/app' : '/login'"
          class="font-medium text-text underline underline-offset-4 hover:no-underline"
        >
          {{ t('selfhosted.m5.share.backToApp') }}
        </NuxtLink>
      </p>
    </footer>
  </div>
</template>
