<script setup lang="ts">
/**
 * Integrations: all 20 official entries in 7 groups, driven by `companion/integrations/catalog.ts`.
 * Each row states what it can really do on this instance and offers the one honest action:
 * a working connection (timetable, Google Calendar, Classroom, OpenRouter), an in-app flow
 * (Notion, Obsidian, Dropbox, YouTube, Khan Academy, Coursera, Quizlet), a real MCP
 * connector record when one exists, or a plain explanation when the connection runs
 * through BiliMind's hosted services.
 */
import type { MenuAction } from '~/components/ui/Menu.vue'
import { toApiError } from '~/composables/useApi'
import type { Credential } from '~/composables/useCredentials'
import { useCompanion } from '~/companion/store'
import { storageFailureText } from '~/companion/storage-error'
import type { Connection } from '~/companion/types'
import {
  DEEP_LINK_SHEETS,
  INTEGRATION_GROUPS,
  INTEGRATIONS,
  groupLabelKey,
  integrationNameKey,
  integrationWhatKey,
  type IntegrationEntry,
  type IntegrationGroupKey,
} from '~/companion/integrations/catalog'
import CalendarSheet from './integrations/CalendarSheet.vue'
import LimitSheet from './integrations/LimitSheet.vue'
import McpSheet from './integrations/McpSheet.vue'
import QuizletSheet from './integrations/QuizletSheet.vue'
import TimetableSheet from './integrations/TimetableSheet.vue'
import YouTubeSheet from './integrations/YouTubeSheet.vue'

interface ConnectionRow extends Connection {
  /** Derived read-only state added by the host (DEV-94 contract §3). */
  state?: string
}

interface ClassroomStatus {
  available: boolean
  connected: boolean
  courses: number
  last_synced_at: string | null
  error: string | null
}

interface ClassroomSyncResult {
  connection: Connection
  courses: number
  deadlines: number
  moved: number
}

interface McpConnection {
  id: string
  name: string
  connected_at: string
}

type CredentialRow = Credential & {
  base_url?: string | null
  models?: { fast: string; smart: string } | null
}

interface StatusView {
  tone: 'muted' | 'ok' | 'warn' | 'danger'
  text: string
}

interface DisconnectTarget {
  kind: 'connection' | 'mcp'
  id: string
  name: string
  refresh?: 'classroom'
}

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const api = useApi()
const toast = useToast()
const c = useCompanion()
const credentials = useCredentials()

const actionClass = 'max-sm:h-11 max-sm:px-5'

const timetableEntry = INTEGRATIONS.find((entry) => entry.key === 'timetable')!
const classroomEntry = INTEGRATIONS.find((entry) => entry.key === 'classroom')!

/* -- Directory filter -------------------------------------------------------- */

const query = ref('')
const group = ref<'all' | IntegrationGroupKey>('all')

function nameOf(entry: IntegrationEntry): string {
  return t(integrationNameKey(entry.key))
}

function whatOf(entry: IntegrationEntry): string {
  return t(integrationWhatKey(entry.key))
}

const searchMatched = computed(() => {
  const needle = query.value.trim().toLowerCase()
  if (!needle) return INTEGRATIONS
  return INTEGRATIONS.filter((entry) => {
    const name = t(integrationNameKey(entry.key)).toLowerCase()
    const what = t(integrationWhatKey(entry.key)).toLowerCase()
    return name.includes(needle) || what.includes(needle)
  })
})

const rows = computed(() =>
  group.value === 'all' ? searchMatched.value : searchMatched.value.filter((entry) => entry.group === group.value),
)

const groupOptions = computed(() => [
  { value: 'all' as const, label: t('integrations.all'), count: searchMatched.value.length },
  ...INTEGRATION_GROUPS.map((key) => ({
    value: key,
    label: t(groupLabelKey(key)),
    count: searchMatched.value.filter((entry) => entry.group === key).length,
  })),
])

const grouped = computed(() =>
  INTEGRATION_GROUPS.map((key) => ({ group: key, entries: rows.value.filter((entry) => entry.group === key) })).filter(
    (section) => section.entries.length > 0,
  ),
)

/* -- Live state sources ------------------------------------------------------ */

// Timetable (ics connection from the companion store).
const timetableConn = computed<ConnectionRow | null>(
  () => (c.connections.value as ConnectionRow[]).find((row) => row.kind === 'ics') ?? null,
)
const syncing = ref(false)
const timetableError = ref<string | null>(null)

// Google Classroom.
const classroom = ref<ClassroomStatus | null>(null)
const classroomLoading = ref(true)
const classroomBusy = ref<'connect' | 'sync' | null>(null)
const classroomError = ref<string | null>(null)
const classroomErrorScope = ref<'connect' | 'sync' | null>(null)
const classroomWaitingSignIn = ref(false)
const classroomConn = computed<ConnectionRow | null>(
  () => (c.connections.value as ConnectionRow[]).find((row) => row.kind === 'classroom') ?? null,
)

// Google Calendar subscription.
const feedUrl = ref<string | null>(null)
const feedLoading = ref(true)

// MCP connectors (ChatGPT / Claude).
const mcp = ref<McpConnection[] | null>(null)
const mcpLoading = ref(true)

// Credentials (OpenRouter / own key).
const credentialsReady = ref(false)
const activeCredential = computed<CredentialRow | null>(
  () => (credentials.items.value as CredentialRow[]).find((item) => item.active) ?? null,
)

function providerName(provider: string): string {
  if (provider === 'deepseek') return 'DeepSeek'
  if (provider === 'openrouter') return 'OpenRouter'
  if (provider === 'custom') return t('selfhosted.m4.provider.customBadge')
  return provider
}

function credentialLabel(credential: CredentialRow): string {
  return credential.label?.trim() || providerName(credential.provider)
}

function whenText(iso: string | null): string {
  return iso ? fmtDate(iso, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''
}

function connState(conn: ConnectionRow): string {
  if (conn.state) return conn.state
  if (conn.status === 'error') return 'stopped'
  if (conn.status === 'pending') return 'waiting'
  if (conn.kind === 'ics') return conn.last_synced_at ? 'workingChecked' : 'linkMade'
  return conn.last_synced_at ? 'workingChecked' : 'connected'
}

function mcpFor(key: string): McpConnection | null {
  const list = mcp.value ?? []
  const pattern = key === 'chatgpt' ? /chatgpt|openai/i : /claude|anthropic/i
  return list.find((row) => pattern.test(row.name) || row.name.toLowerCase() === key) ?? null
}

/* -- Row status -------------------------------------------------------------- */

function timetableStatus(): StatusView | null {
  if (!c.status.ready) return null
  const conn = timetableConn.value
  if (!conn) return { tone: 'muted', text: t('integrations.notConnected') }
  if (syncing.value) return { tone: 'muted', text: t('integrations.checking') }
  if (timetableError.value) return { tone: 'danger', text: t('integrations.hub.rowStopped', { error: timetableError.value }) }
  const state = connState(conn)
  if (state === 'stopped') {
    return {
      tone: 'danger',
      text: conn.error ? t('integrations.hub.rowStopped', { error: conn.error }) : t('integrations.hub.rowStoppedDefault'),
    }
  }
  if (state === 'waiting') return { tone: 'muted', text: t('integrations.waiting') }
  if (state === 'workingChecked') return { tone: 'ok', text: t('integrations.workingChecked', { when: whenText(conn.last_synced_at) }) }
  if (state === 'linkMade') return { tone: 'ok', text: t('integrations.linkMade') }
  if (state === 'connected') return { tone: 'ok', text: t('integrations.connected') }
  return { tone: 'muted', text: t('integrations.notConnected') }
}

function classroomStatus(): StatusView | null {
  if (classroomLoading.value) return null
  if (classroomBusy.value === 'sync') return { tone: 'muted', text: t('integrations.checking') }
  const state = classroom.value
  if (!state) return { tone: 'muted', text: t('selfhosted.m4.integrations.unavailable') }
  if (state.connected) {
    if (classroomError.value && classroomErrorScope.value === 'sync') {
      return { tone: 'danger', text: t('integrations.hub.rowStopped', { error: classroomError.value }) }
    }
    if (state.error) return { tone: 'danger', text: t('integrations.hub.rowStopped', { error: state.error }) }
    if (state.last_synced_at) return { tone: 'ok', text: t('integrations.workingChecked', { when: whenText(state.last_synced_at) }) }
    return { tone: 'muted', text: t('integrations.waiting') }
  }
  if (classroomWaitingSignIn.value) return { tone: 'muted', text: t('selfhosted.m4.integrations.classroomConnectStarted') }
  if (!state.available) return { tone: 'muted', text: t('selfhosted.m4.integrations.unavailable') }
  return { tone: 'muted', text: t('integrations.notConnected') }
}

function calendarStatus(): StatusView | null {
  if (feedLoading.value) return null
  return feedUrl.value
    ? { tone: 'ok', text: t('integrations.linkMade') }
    : { tone: 'muted', text: t('integrations.notSetUp') }
}

function openRouterStatus(): StatusView | null {
  if (!credentialsReady.value) return null
  const active = activeCredential.value
  if (!active) return { tone: 'muted', text: t('integrations.notConnected') }
  return { tone: 'ok', text: t('integrations.connectedTo', { name: credentialLabel(active) }) }
}

function mcpStatus(entry: IntegrationEntry): StatusView | null {
  if (mcpLoading.value) return null
  const conn = mcpFor(entry.key)
  if (conn) return { tone: 'ok', text: t('integrations.connectedTo', { name: conn.name || nameOf(entry) }) }
  return { tone: 'muted', text: t('selfhosted.m4.integrations.unavailable') }
}

function statusFor(entry: IntegrationEntry): StatusView | null {
  if (entry.key === 'timetable') return timetableStatus()
  if (entry.key === 'classroom') return classroomStatus()
  if (entry.key === 'googlecalendar') return calendarStatus()
  if (entry.key === 'openrouter') return openRouterStatus()
  if (entry.action === 'mcp') return mcpStatus(entry)
  if (entry.tier === 'browser') return { tone: 'muted', text: t('integrations.inBrowser') }
  return { tone: 'muted', text: t('selfhosted.m4.integrations.unavailable') }
}

/* -- Loading ----------------------------------------------------------------- */

async function loadFeed(): Promise<void> {
  try {
    const res = await api.get<{ url: string | null }>('/companion/feed')
    feedUrl.value = res?.url ?? null
  } catch {
    feedUrl.value = null
  } finally {
    feedLoading.value = false
  }
}

async function loadClassroom(): Promise<void> {
  classroomLoading.value = true
  try {
    classroom.value = await api.get<ClassroomStatus>('/companion/imports/classroom')
  } catch {
    classroom.value = null
  } finally {
    classroomLoading.value = false
  }
}

async function loadMcp(): Promise<void> {
  mcpLoading.value = true
  try {
    const list = await api.get<McpConnection[]>('/companion/mcp/connections')
    mcp.value = Array.isArray(list) ? list : []
  } catch {
    mcp.value = []
  } finally {
    mcpLoading.value = false
  }
}

onMounted(() => {
  void credentials.load().finally(() => { credentialsReady.value = true })
  void loadFeed()
  void loadClassroom()
  void loadMcp()
  applyDeepLink()
})

/* -- Sheets and deep links --------------------------------------------------- */

const sheetKey = ref<string | null>(null)
let lastTrigger: HTMLElement | null = null

const activeEntry = computed<IntegrationEntry | null>(() =>
  sheetKey.value ? (INTEGRATIONS.find((entry) => entry.key === sheetKey.value) ?? null) : null,
)

const sheetOpen = computed<boolean>({
  get: () => activeEntry.value !== null,
  set: (value) => {
    if (!value) closeSheet()
  },
})

/** Open a deep-linked sheet after mount so the modal's focus and scroll lock run. */
function applyDeepLink(): void {
  const value = route.query.open
  if (route.query.section === 'integrations' && typeof value === 'string' && DEEP_LINK_SHEETS.includes(value)) {
    sheetKey.value = value
  }
}

function openSheet(key: string, event?: Event): void {
  const target = event?.currentTarget
  if (target instanceof HTMLElement) lastTrigger = target
  sheetKey.value = key
}

function closeSheet(): void {
  if (sheetKey.value === null) return
  sheetKey.value = null
  if (typeof route.query.open === 'string') {
    const next = { ...route.query }
    delete next.open
    void router.replace({ query: next })
  }
  void loadFeed()
  nextTick(() => lastTrigger?.focus())
}

watch(
  () => route.query.open,
  (value) => {
    if (route.query.section !== 'integrations') return
    if (typeof value === 'string' && DEEP_LINK_SHEETS.includes(value) && sheetKey.value !== value) {
      sheetKey.value = value
    }
  },
)

/* -- Actions ----------------------------------------------------------------- */

function goTo(path: string): void {
  void navigateTo(path)
}

function goToKeys(): void {
  void navigateTo({ path: '/app/settings', query: { section: 'keys' } })
}

async function syncTimetable(): Promise<void> {
  const conn = timetableConn.value
  if (!conn?.url || syncing.value) return
  syncing.value = true
  timetableError.value = null
  const name = nameOf(timetableEntry)
  try {
    const result = await c.repo().ingestIcs({ url: conn.url })
    c.rows.connections[result.connection.id] = result.connection
    await c.sync()
    const made = result.created.slots + result.created.sessions + result.created.deadlines
    const body = result.updated > 0 && made === 0
      ? t('integrations.imp.upToDate', { n: result.updated }, result.updated)
      : undefined
    toast.success({ title: t('selfhosted.m4.integrations.syncDone', { name }), ...(body ? { body } : {}) })
  } catch (raw) {
    const apiError = toApiError(raw)
    if (apiError.status === 401) return
    const storage = storageFailureText(raw)
    timetableError.value = storage ?? (apiError.message || t('integrations.hub.rowStoppedDefault'))
    const fallback = t('selfhosted.m4.integrations.syncFailed', { name })
    toast.error(storage ? { title: fallback, body: storage } : fallback)
  } finally {
    syncing.value = false
  }
}

async function connectClassroom(): Promise<void> {
  if (classroomBusy.value) return
  classroomBusy.value = 'connect'
  classroomError.value = null
  classroomErrorScope.value = null
  classroomWaitingSignIn.value = false
  try {
    const res = await api.post<{ url: string }>('/companion/imports/classroom/connect')
    classroomBusy.value = null
    if (res?.url) {
      classroomWaitingSignIn.value = true
      window.open(res.url, '_blank', 'noopener,noreferrer')
    }
    await loadClassroom()
  } catch (raw) {
    const apiError = toApiError(raw)
    if (apiError.status === 401) return
    const storage = storageFailureText(raw)
    classroomError.value = storage ?? (apiError.message || t('integrations.hub.classroomFailed'))
    classroomErrorScope.value = 'connect'
    const fallback = t('integrations.hub.classroomFailed')
    toast.error(storage ? { title: fallback, body: storage } : fallback)
  } finally {
    classroomBusy.value = null
  }
}

async function syncClassroom(): Promise<void> {
  if (classroomBusy.value) return
  classroomBusy.value = 'sync'
  classroomError.value = null
  classroomErrorScope.value = null
  classroomWaitingSignIn.value = false
  const name = nameOf(classroomEntry)
  try {
    const res = await api.post<ClassroomSyncResult>('/companion/imports/classroom/sync')
    if (res?.connection) c.rows.connections[res.connection.id] = res.connection
    await c.sync()
    await loadClassroom()
    toast.success(t('selfhosted.m4.integrations.syncDone', { name }))
  } catch (raw) {
    const apiError = toApiError(raw)
    if (apiError.status === 401) return
    const storage = storageFailureText(raw)
    classroomError.value = storage ?? (apiError.message || t('integrations.hub.rowStoppedDefault'))
    classroomErrorScope.value = 'sync'
    const fallback = t('selfhosted.m4.integrations.syncFailed', { name })
    toast.error(storage ? { title: fallback, body: storage } : fallback)
  } finally {
    classroomBusy.value = null
  }
}

/* -- Disconnect -------------------------------------------------------------- */

const disconnectTarget = ref<DisconnectTarget | null>(null)
const disconnectBusy = ref(false)
const disconnectError = ref<string | null>(null)

const disconnectOpen = computed<boolean>({
  get: () => disconnectTarget.value !== null,
  set: (value) => {
    if (!value) closeDisconnect()
  },
})

const disconnectTitle = computed(() =>
  disconnectTarget.value ? t('selfhosted.m4.integrations.disconnectTitle', { name: disconnectTarget.value.name }) : '',
)
const disconnectBody = computed(() =>
  disconnectTarget.value ? t('selfhosted.m4.integrations.disconnectBody', { name: disconnectTarget.value.name }) : '',
)

function rememberTrigger(event?: Event): void {
  const target = event?.currentTarget
  if (target instanceof HTMLElement) lastTrigger = target
}

function askDisconnectConnection(conn: Connection, name: string, refresh?: 'classroom'): void {
  disconnectError.value = null
  disconnectTarget.value = { kind: 'connection', id: conn.id, name, ...(refresh ? { refresh } : {}) }
}

function askDisconnectMcp(entry: IntegrationEntry, conn: McpConnection, event?: Event): void {
  rememberTrigger(event)
  disconnectError.value = null
  disconnectTarget.value = { kind: 'mcp', id: conn.id, name: conn.name || nameOf(entry) }
}

function askDisconnectMcpByEntry(entry: IntegrationEntry, event?: Event): void {
  const conn = mcpFor(entry.key)
  if (conn) askDisconnectMcp(entry, conn, event)
}

function onMcpDisconnect(entry: IntegrationEntry): void {
  const conn = mcpFor(entry.key)
  if (!conn) return
  sheetKey.value = null
  if (typeof route.query.open === 'string') {
    const next = { ...route.query }
    delete next.open
    void router.replace({ query: next })
  }
  disconnectError.value = null
  disconnectTarget.value = { kind: 'mcp', id: conn.id, name: conn.name || nameOf(entry) }
}

function closeDisconnect(): void {
  if (disconnectBusy.value) return
  disconnectTarget.value = null
  disconnectError.value = null
  nextTick(() => lastTrigger?.focus())
}

async function confirmDisconnect(): Promise<void> {
  const target = disconnectTarget.value
  if (!target || disconnectBusy.value) return
  disconnectBusy.value = true
  disconnectError.value = null
  try {
    if (target.kind === 'mcp') {
      await api.del(`/companion/mcp/connections/${encodeURIComponent(target.id)}`)
      if (mcp.value) mcp.value = mcp.value.filter((row) => row.id !== target.id)
    } else {
      if (target.name === nameOf(timetableEntry)) timetableError.value = null
      await c.remove('connections', target.id)
      await c.sync()
      if (target.refresh === 'classroom') {
        classroomError.value = null
        await loadClassroom()
      }
    }
    toast.success(t('selfhosted.m4.integrations.disconnected', { name: target.name }))
    disconnectTarget.value = null
    nextTick(() => lastTrigger?.focus())
  } catch (raw) {
    const apiError = toApiError(raw)
    if (apiError.status === 401) return
    disconnectError.value = storageFailureText(raw) ?? `${t('selfhosted.m4.integrations.disconnectFailed', { name: target.name })} ${apiError.message}`.trim()
  } finally {
    disconnectBusy.value = false
  }
}

/* -- Overflow menus ---------------------------------------------------------- */

const timetableMenu = computed<MenuAction[]>(() => {
  const actions: MenuAction[] = [
    { label: t('integrations.hub.changeLink'), icon: 'link', run: () => openSheet('timetable') },
  ]
  const conn = timetableConn.value
  if (conn) {
    actions.push({
      label: t('selfhosted.m4.integrations.disconnect'),
      icon: 'x',
      destructive: true,
      run: () => askDisconnectConnection(conn, nameOf(timetableEntry)),
    })
  }
  return actions
})

const classroomMenu = computed<MenuAction[]>(() => {
  const conn = classroomConn.value
  if (!conn) return []
  return [
    {
      label: t('selfhosted.m4.integrations.disconnect'),
      icon: 'x',
      destructive: true,
      run: () => askDisconnectConnection(conn, nameOf(classroomEntry), 'classroom'),
    },
  ]
})
</script>

<template>
  <section>
    <h2 class="t-head text-[19px]">
      {{ t('settings.tabs.integrations') }}
    </h2>
    <p class="mt-1 max-w-[60ch] text-[14px] leading-relaxed text-text-muted">
      {{ t('integrations.hub.intro') }}
    </p>

    <div class="relative mt-4 flex items-center">
      <UiIcon
        name="search"
        :size="16"
        class="pointer-events-none absolute left-3.5 text-text-faint"
      />
      <input
        v-model="query"
        type="search"
        :aria-label="t('integrations.hub.findApp')"
        :placeholder="t('integrations.hub.searchPh')"
        class="h-11 w-full min-w-0 rounded-[14px] border border-border-field bg-surface pr-10 pl-10 text-[14px] text-text outline-none placeholder:text-text-faint focus:border-brand focus:ring-3 focus:ring-brand-line"
      >
      <button
        v-if="query"
        type="button"
        class="absolute right-2 grid size-8 cursor-pointer place-items-center rounded-full text-text-faint hover:text-text"
        :aria-label="t('ui.clearSearch')"
        @click="query = ''"
      >
        <UiIcon
          name="x"
          :size="15"
        />
      </button>
    </div>

    <div
      class="om-tabs -mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1"
      role="tablist"
      :aria-label="t('integrations.hub.kind')"
    >
      <button
        v-for="option in groupOptions"
        :key="option.value"
        type="button"
        role="tab"
        :aria-selected="group === option.value"
        :class="[
          'h-8 shrink-0 cursor-pointer rounded-full border px-3 text-[12.5px] font-semibold transition-colors',
          group === option.value ? 'border-ink bg-surface text-text' : 'border-border-rule text-text-muted hover:text-text',
        ]"
        @click="group = option.value"
      >
        {{ option.label }}
        <span class="num ml-0.5 text-[11px] font-medium opacity-70">{{ option.count }}</span>
      </button>
    </div>

    <p
      v-if="!grouped.length"
      class="py-6 text-center text-[13px] text-text-muted"
    >
      {{ t('integrations.hub.noMatch') }}
    </p>

    <template v-else>
      <section
        v-for="(section, index) in grouped"
        :key="section.group"
        :class="index === 0 ? 'mt-6' : 'mt-8'"
      >
        <h3 class="text-[12px] font-semibold tracking-[0.08em] text-text-muted uppercase">
          {{ t(groupLabelKey(section.group)) }}
        </h3>
        <ul class="mt-2 divide-y divide-border-rule border-y border-border-rule">
          <li
            v-for="entry in section.entries"
            :key="entry.key"
            :data-integration="entry.key"
            class="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-3 py-3.5 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-x-4"
          >
            <span class="grid size-9 shrink-0 place-items-center rounded-full bg-surface-sunken text-text-soft">
              <UiIcon
                :name="entry.icon"
                :size="17"
              />
            </span>

            <div class="min-w-0">
              <p class="text-[15px] font-semibold break-words text-text">
                {{ nameOf(entry) }}
              </p>
              <p class="mt-0.5 text-[13.5px] leading-relaxed break-words text-text-muted">
                {{ whatOf(entry) }}
              </p>
              <div class="mt-1.5">
                <UiSkeleton
                  v-if="!statusFor(entry)"
                  w="7rem"
                  h="1rem"
                  rounded="full"
                />
                <UiStatusLine
                  v-else
                  :tone="statusFor(entry)?.tone ?? 'muted'"
                  :text="statusFor(entry)?.text ?? ''"
                />
              </div>

              <div
                v-if="entry.key === 'classroom' && classroomError"
                role="alert"
                class="mt-2 flex flex-wrap items-center gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[12.5px] text-danger-text"
              >
                <UiIcon
                  name="alert"
                  :size="14"
                  class="mt-px shrink-0"
                />
                <span class="min-w-0 flex-1 break-words">{{ classroomError }}</span>
                <UiBtn
                  variant="danger"
                  size="sm"
                  :loading="classroomBusy !== null"
                  :disabled="classroomBusy !== null"
                  @click="classroomErrorScope === 'sync' ? syncClassroom() : connectClassroom()"
                >
                  {{ t('common.retry') }}
                </UiBtn>
              </div>
            </div>

            <div class="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1 sm:col-start-3 sm:row-start-1 sm:justify-self-end">
              <!-- Timetable link -->
              <template v-if="entry.action === 'timetable'">
                <template v-if="timetableConn">
                  <UiBtn
                    v-if="connState(timetableConn) === 'stopped'"
                    variant="secondary"
                    size="md"
                    icon="refresh"
                    :class="actionClass"
                    :disabled="syncing"
                    @click="openSheet('timetable', $event)"
                  >
                    {{ t('integrations.act.reconnect') }}
                  </UiBtn>
                  <UiBtn
                    v-else
                    variant="secondary"
                    size="md"
                    icon="refresh"
                    :class="actionClass"
                    :loading="syncing"
                    :disabled="syncing || !timetableConn.url"
                    @click="syncTimetable"
                  >
                    {{ t('integrations.syncNow') }}
                  </UiBtn>
                  <UiMenu
                    :actions="timetableMenu"
                    :title="nameOf(entry)"
                    :label="t('integrations.hub.show')"
                  />
                </template>
                <UiBtn
                  v-else
                  variant="secondary"
                  size="md"
                  icon="plus"
                  :class="actionClass"
                  @click="openSheet('timetable', $event)"
                >
                  {{ t('integrations.act.addLink') }}
                </UiBtn>
              </template>

              <!-- Google Classroom -->
              <template v-else-if="entry.action === 'classroom'">
                <template v-if="classroom?.connected">
                  <UiBtn
                    variant="secondary"
                    size="md"
                    icon="refresh"
                    :class="actionClass"
                    :loading="classroomBusy === 'sync'"
                    :disabled="classroomBusy !== null"
                    @click="syncClassroom"
                  >
                    {{ t('integrations.syncNow') }}
                  </UiBtn>
                  <UiMenu
                    v-if="classroomConn"
                    :actions="classroomMenu"
                    :title="nameOf(entry)"
                    :label="t('integrations.hub.show')"
                  />
                </template>
                <UiBtn
                  v-else
                  variant="secondary"
                  size="md"
                  icon="link"
                  :class="actionClass"
                  :loading="classroomBusy === 'connect'"
                  :disabled="classroomBusy !== null"
                  @click="connectClassroom"
                >
                  {{ t('integrations.act.connect') }}
                </UiBtn>
              </template>

              <!-- Google Calendar subscription -->
              <template v-else-if="entry.action === 'calendar'">
                <UiBtn
                  variant="secondary"
                  size="md"
                  icon="calendar"
                  :class="actionClass"
                  @click="openSheet('googlecalendar', $event)"
                >
                  {{ feedUrl ? t('integrations.act.manage') : t('integrations.act.setUp') }}
                </UiBtn>
              </template>

              <!-- OpenRouter / own key -->
              <UiBtn
                v-else-if="entry.action === 'openKeys'"
                variant="secondary"
                size="md"
                icon="key"
                :class="actionClass"
                @click="goToKeys"
              >
                {{ t('integrations.act.openKeys') }}
              </UiBtn>

              <!-- ChatGPT / Claude MCP connectors -->
              <template v-else-if="entry.action === 'mcp'">
                <UiBtn
                  v-if="mcpFor(entry.key)"
                  variant="secondary"
                  size="md"
                  icon="x"
                  :class="actionClass"
                  @click="askDisconnectMcpByEntry(entry, $event)"
                >
                  {{ t('selfhosted.m4.integrations.disconnect') }}
                </UiBtn>
                <UiBtn
                  v-else
                  variant="secondary"
                  size="md"
                  :class="actionClass"
                  @click="openSheet(entry.key, $event)"
                >
                  {{ t('integrations.act.howItWorks') }}
                </UiBtn>
              </template>

              <!-- Quizlet -->
              <UiBtn
                v-else-if="entry.action === 'pasteSet'"
                variant="secondary"
                size="md"
                icon="cards"
                :class="actionClass"
                @click="openSheet('quizlet', $event)"
              >
                {{ t('integrations.act.pasteSet') }}
              </UiBtn>

              <!-- YouTube -->
              <UiBtn
                v-else-if="entry.action === 'youtube'"
                variant="secondary"
                size="md"
                icon="video"
                :class="actionClass"
                @click="openSheet('youtube', $event)"
              >
                {{ t('integrations.act.addVideo') }}
              </UiBtn>

              <!-- Notion / Obsidian -->
              <UiBtn
                v-else-if="entry.action === 'bringPages'"
                variant="secondary"
                size="md"
                icon="workspace"
                :class="actionClass"
                @click="goTo('/app/notion')"
              >
                {{ t('integrations.act.bringPages') }}
              </UiBtn>

              <!-- Dropbox / Khan Academy / Coursera -->
              <UiBtn
                v-else-if="entry.action === 'addLink'"
                variant="secondary"
                size="md"
                icon="link"
                :class="actionClass"
                @click="goTo('/app/notes')"
              >
                {{ t('integrations.act.addLink') }}
              </UiBtn>

              <!-- Hosted services this instance doesn't run -->
              <UiBtn
                v-else
                variant="secondary"
                size="md"
                :class="actionClass"
                @click="openSheet(entry.key, $event)"
              >
                {{ t('integrations.act.howItWorks') }}
              </UiBtn>
            </div>
          </li>
        </ul>
      </section>
    </template>

    <!-- Sheets -->
    <template v-if="activeEntry">
      <LimitSheet
        v-if="activeEntry.action === 'howItWorks'"
        v-model:open="sheetOpen"
        :title="nameOf(activeEntry)"
        :description="whatOf(activeEntry)"
        :limit="activeEntry.limit ?? 'hosted'"
      />
      <McpSheet
        v-else-if="activeEntry.action === 'mcp'"
        v-model:open="sheetOpen"
        :title="nameOf(activeEntry)"
        :description="whatOf(activeEntry)"
        :connection="mcpFor(activeEntry.key)"
        @disconnect="onMcpDisconnect(activeEntry)"
      />
      <TimetableSheet
        v-else-if="activeEntry.action === 'timetable'"
        v-model:open="sheetOpen"
        :title="nameOf(activeEntry)"
        :description="whatOf(activeEntry)"
      />
      <CalendarSheet
        v-else-if="activeEntry.action === 'calendar'"
        v-model:open="sheetOpen"
        :title="nameOf(activeEntry)"
        :description="whatOf(activeEntry)"
      />
      <QuizletSheet
        v-else-if="activeEntry.action === 'pasteSet'"
        v-model:open="sheetOpen"
        :title="nameOf(activeEntry)"
        :description="whatOf(activeEntry)"
      />
      <YouTubeSheet
        v-else-if="activeEntry.action === 'youtube'"
        v-model:open="sheetOpen"
        :title="t('integrations.hub.youtubeTitle')"
        :description="whatOf(activeEntry)"
      />
    </template>

    <!-- Disconnect confirmation -->
    <UiModal
      v-model:open="disconnectOpen"
      persistent
      size="compact"
      :title="disconnectTitle"
      :description="disconnectBody"
    >
      <p
        v-if="disconnectError"
        role="alert"
        class="flex items-start gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[12.5px] text-danger-text"
      >
        <UiIcon
          name="alert"
          :size="14"
          class="mt-px shrink-0"
        />
        <span class="min-w-0 break-words">{{ disconnectError }}</span>
      </p>
      <template #footer>
        <UiBtn
          variant="primary"
          autofocus
          :disabled="disconnectBusy"
          @click="closeDisconnect"
        >
          {{ t('selfhosted.m4.integrations.disconnectKeep') }}
        </UiBtn>
        <UiBtn
          variant="danger"
          :loading="disconnectBusy"
          :disabled="disconnectBusy"
          @click="confirmDisconnect"
        >
          {{ t('selfhosted.m4.integrations.disconnect') }}
        </UiBtn>
      </template>
    </UiModal>
  </section>
</template>
