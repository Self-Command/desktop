<script setup lang="ts">
import { AUTH_COOKIE, authCookieOptions, toApiError } from '~/composables/useApi'

/**
 * Settings → Local logs: what this instance did (AI requests, spending, backups, account changes),
 * kept on this server only. Reads `GET /api/logs`; export downloads `GET /api/logs/export` with a
 * Bearer header because a plain link would not carry the session token.
 */
interface LogEvent {
  id: string
  at: string
  kind: string
  action: string
  outcome: string
  provider?: string
  model?: string
  cost_usd?: number
  message?: string
}

interface LogsResponse {
  generated_at: string
  total?: number
  events?: LogEvent[]
}

const PAGE_SIZE = 50
const MAX_LIMIT = 1000

const { t, te } = useI18n()
const api = useApi()
const route = useRoute()
const toast = useToast()
const auth = useAuth()

const events = ref<LogEvent[]>([])
const total = ref(0)
const limit = ref(PAGE_SIZE)
const loading = ref(true)
const loadingMore = ref(false)
const loadError = ref('')
const moreError = ref(false)
const exporting = ref(false)
const exportError = ref('')

let controller: AbortController | null = null

const hasMore = computed(() => events.value.length < total.value && events.value.length < MAX_LIMIT)

const CATEGORY: Record<string, string> = {
  ai: 'ai',
  auth: 'account',
  backup: 'backup',
  restore: 'backup',
  server: 'system',
  egress: 'system',
  error: 'system',
}

function categoryKey(row: LogEvent): string {
  if (row.kind === 'config') return row.action.startsWith('spending.') ? 'spend' : 'account'
  return CATEGORY[row.kind] ?? 'system'
}

function categoryLabel(row: LogEvent): string {
  return t(`selfhosted.logs.cat.${categoryKey(row)}`)
}

function actionTitle(row: LogEvent): string {
  const slug = row.action.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '')
  const key = `selfhosted.logs.action.${slug}`
  if (slug && te(key)) return t(key)
  const words = row.action.replace(/[._-]+/g, ' ').trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : categoryLabel(row)
}

function modelLine(row: LogEvent): string {
  return [row.provider, row.model].filter(Boolean).join(' · ')
}

function when(at: string): string {
  return fmtDate(at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function money(usd: number): string {
  if (!Number.isFinite(usd)) return '—'
  if (usd > 0 && usd < 0.01) return '<$0.01'
  return fmtMoney(Math.round(usd * 100), 'USD')
}

async function load(): Promise<void> {
  controller?.abort()
  const mine = new AbortController()
  controller = mine
  loading.value = true
  loadError.value = ''
  try {
    const res = await api.get<LogsResponse>('/logs', { query: { limit: limit.value }, signal: mine.signal })
    if (controller !== mine) return
    events.value = Array.isArray(res.events) ? res.events : []
    total.value = typeof res.total === 'number' ? res.total : events.value.length
  } catch (error) {
    if (controller !== mine) return
    if (toApiError(error).status === 401) return
    loadError.value = toApiError(error).message || t('selfhosted.logs.loadFailed')
  } finally {
    if (controller === mine) loading.value = false
  }
}

async function loadMore(): Promise<void> {
  if (loadingMore.value || !hasMore.value) return
  loadingMore.value = true
  moreError.value = false
  const nextLimit = Math.min(MAX_LIMIT, limit.value + PAGE_SIZE)
  try {
    const res = await api.get<LogsResponse>('/logs', { query: { limit: nextLimit } })
    events.value = Array.isArray(res.events) ? res.events : events.value
    total.value = typeof res.total === 'number' ? res.total : total.value
    limit.value = nextLimit
  } catch (error) {
    if (toApiError(error).status === 401) return
    moreError.value = true
  } finally {
    loadingMore.value = false
  }
}

function filenameOf(header: string | null): string | null {
  if (!header) return null
  const match = /filename="([^"]+)"/.exec(header)
  return match?.[1] ?? null
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function exportLogs(): Promise<void> {
  if (exporting.value || !events.value.length) return
  exporting.value = true
  exportError.value = ''
  try {
    const token = useCookie<string | null>(AUTH_COOKIE, authCookieOptions()).value ?? null
    const response = await fetch(`${api.url('/logs/export')}?format=jsonl`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      cache: 'no-store',
    })
    if (response.status === 401) {
      auth.clear()
      await navigateTo({ path: '/login', query: { next: route.fullPath } })
      return
    }
    if (!response.ok) throw new Error(`export failed: ${response.status}`)
    const blob = await response.blob()
    const filename = filenameOf(response.headers.get('content-disposition'))
      ?? `bilimind-logs-${new Date().toISOString().slice(0, 10)}.jsonl`
    downloadBlob(blob, filename)
    toast.success(t('selfhosted.logs.exported'))
  } catch {
    exportError.value = t('selfhosted.logs.exportFailed')
    toast.error(t('selfhosted.logs.exportFailed'))
  } finally {
    exporting.value = false
  }
}

onMounted(() => void load())
onBeforeUnmount(() => controller?.abort())
</script>

<template>
  <section>
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="t-head text-[19px]">
          {{ t('selfhosted.logs.tab') }}
        </h2>
        <p class="mt-1 max-w-[60ch] text-[14px] leading-relaxed text-text-muted">
          {{ t('selfhosted.logs.intro') }}
        </p>
        <p class="mt-1 text-[12.5px] leading-relaxed text-text-muted">
          {{ t('selfhosted.logs.privacy') }}
        </p>
      </div>
      <UiBtn
        variant="secondary"
        size="lg"
        icon="download"
        :loading="exporting"
        :disabled="loading || !events.length"
        class="w-full sm:w-auto"
        @click="exportLogs"
      >
        {{ t('selfhosted.logs.export') }}
      </UiBtn>
    </div>

    <p
      v-if="exportError"
      role="alert"
      class="mt-3 flex items-start gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[12.5px] text-danger-text"
    >
      <UiIcon
        name="alert"
        :size="14"
        class="mt-0.5 shrink-0"
      />
      <span>{{ exportError }}</span>
    </p>

    <div
      v-if="loading"
      class="mt-4"
      role="status"
    >
      <span class="sr-only">{{ t('common.loading') }}</span>
      <div
        class="grid gap-3"
        aria-hidden="true"
      >
        <UiSkeleton
          v-for="i in 4"
          :key="i"
          h="3rem"
          rounded="xl"
        />
      </div>
    </div>

    <div
      v-else-if="loadError"
      role="alert"
      class="mt-6 flex flex-col items-center gap-2 rounded-[22px] bg-surface px-6 py-10 text-center"
    >
      <p class="t-head text-[16px]">
        {{ t('selfhosted.logs.loadFailed') }}
      </p>
      <p class="text-[13.5px] text-text-muted">
        {{ loadError }}
      </p>
      <UiBtn
        variant="primary"
        size="lg"
        class="mt-2"
        @click="load"
      >
        {{ t('common.retry') }}
      </UiBtn>
    </div>

    <UiEmptyState
      v-else-if="!events.length"
      icon="list"
      :title="t('selfhosted.logs.emptyTitle')"
      :description="t('selfhosted.logs.emptyBody')"
      size="page"
      class="mt-4"
    />

    <ul
      v-else
      class="mt-4 divide-y divide-border-rule border-y border-border-rule"
    >
      <li
        v-for="row in events"
        :key="row.id"
        class="grid gap-1 py-3.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline sm:gap-4"
      >
        <div class="min-w-0">
          <p class="text-[14px] font-medium break-words text-text">
            {{ actionTitle(row) }}
          </p>
          <p class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-text-muted">
            <span
              class="num"
              :title="row.at"
            >{{ when(row.at) }}</span>
            <span aria-hidden="true">·</span>
            <span>{{ categoryLabel(row) }}</span>
            <template v-if="modelLine(row)">
              <span aria-hidden="true">·</span>
              <span class="break-words">{{ modelLine(row) }}</span>
            </template>
          </p>
          <p
            v-if="row.message"
            class="mt-1 text-[12.5px] break-words text-text-muted"
          >
            {{ row.message }}
          </p>
        </div>
        <div class="flex items-center gap-2 sm:justify-end">
          <UiBadge
            v-if="row.outcome === 'error'"
            size="xs"
            tone="danger"
            icon="alert"
          >
            {{ t('selfhosted.logs.failed') }}
          </UiBadge>
          <UiBadge
            v-else-if="row.outcome === 'blocked'"
            size="xs"
            tone="neutral"
          >
            {{ t('selfhosted.logs.blocked') }}
          </UiBadge>
          <span
            v-if="typeof row.cost_usd === 'number'"
            class="num text-[13px] text-text"
          >{{ money(row.cost_usd) }}</span>
        </div>
      </li>
    </ul>

    <div
      v-if="!loading && !loadError && moreError"
      role="alert"
      class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[12.5px] text-danger-text"
    >
      <span>{{ t('selfhosted.logs.loadMoreFailed') }}</span>
      <UiBtn
        variant="danger"
        size="sm"
        @click="loadMore"
      >
        {{ t('common.retry') }}
      </UiBtn>
    </div>

    <div
      v-if="!loading && !loadError && hasMore && !moreError"
      class="mt-4 flex justify-center"
    >
      <UiBtn
        variant="ghost"
        size="lg"
        :loading="loadingMore"
        @click="loadMore"
      >
        {{ t('selfhosted.logs.loadMore') }}
      </UiBtn>
    </div>
  </section>
</template>
