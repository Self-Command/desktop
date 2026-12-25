<script lang="ts">
/** Shared by every mounted bell — see the note above `notifications`. */
let bells = 0
let poll: ReturnType<typeof setInterval> | undefined
/** Ids returned by the last successful load. Null until the first: rows already there are never announced. */
let seen: Set<number> | null = null
</script>

<script setup lang="ts">
import type { Notification as ActivityNotification } from '~/types/api'
import { allRemindersOff, browserChannel, readReminders } from '~/companion/reminders'
import { storageFailureText } from '~/companion/storage-error'

const { t } = useI18n()

/**
 * The activity bell and its panel. Lives in the rail on desktop and in the top
 * bar on mobile, so it owns its own polling rather than having each layout
 * repeat it.
 *
 * Polling, not a stream: the daily digest lands once a day. A socket for this
 * would be a socket held open for months to deliver one message.
 *
 * A failed request is shown, never hidden (§8): before the first success the
 * panel says the channel is unavailable; after one, the list stays and a bar
 * offers Try again. New unread rows found by a later successful poll also go
 * out as browser notifications when the learner allowed them (§9).
 */
withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })

/* Two roots — the bell and its modal — so a `class` from the parent has to be
   aimed at the bell by hand rather than falling through. */
defineOptions({ inheritAttrs: false })

const api = useApi()
const auth = useAuth()
const toast = useToast()
const router = useRouter()

/*
 * One list and one poll, however many bells are mounted. The rail, the phone
 * top bar and Today's header each render one, and each used to fetch on its
 * own — three identical requests on every page, and three more every 45s.
 * The first bell to mount starts the poll; the last to leave stops it.
 */
const notifications = useState<ActivityNotification[]>('activity:notifications', () => [])
const loaded = useState<boolean>('activity:loaded', () => false)
const failed = useState<boolean>('activity:failed', () => false)
const open = ref(false)

const unread = computed(() => notifications.value.filter((n) => !n.read_at))
const allOff = computed(() => allRemindersOff(readReminders(auth.user.value)))

/** Show the rows that arrived since the last successful load, if the browser channel is on and allowed. */
function announce(rows: ActivityNotification[]): void {
  const known = seen
  if (known === null) {
    seen = new Set(rows.map((n) => n.id))
    return
  }
  const fresh = rows.filter((n) => !known.has(n.id))
  for (const row of rows) known.add(row.id)
  seen = known

  const unreadFresh = fresh.filter((n) => !n.read_at)
  if (unreadFresh.length === 0) return
  if (readReminders(auth.user.value).browser !== true) return
  if (browserChannel() !== 'available') return
  if (window.Notification.permission !== 'granted') return

  for (const item of unreadFresh) {
    try {
      const shown = new window.Notification(item.title, { body: item.body ?? undefined, tag: `bilimind:${item.id}` })
      shown.onclick = () => {
        window.focus()
        shown.close()
      }
    } catch {
      // Browser notifications are an extra channel; a failed popup never breaks the in-app list.
    }
  }
}

async function load(): Promise<void> {
  try {
    const rows = await api.get<ActivityNotification[]>('/notifications')
    announce(rows)
    notifications.value = rows
    loaded.value = true
    failed.value = false
  } catch {
    failed.value = true
  }
}

function retry(): void {
  failed.value = false
  void load()
}

type ReadResult = { ok: true } | { ok: false; error: unknown }

async function readOne(notification: ActivityNotification): Promise<ReadResult> {
  if (notification.read_at) return { ok: true }
  const before = notification.read_at
  notification.read_at = new Date().toISOString() // optimistic
  try {
    await api.post(`/notifications/${notification.id}/read`)
    return { ok: true }
  } catch (error) {
    notification.read_at = before
    return { ok: false, error }
  }
}

function notSaved(error: unknown): void {
  const storage = storageFailureText(error)
  const fallback = t('common.notSaved')
  toast.error(storage ? { title: fallback, body: storage } : fallback)
}

async function markRead(notification: ActivityNotification): Promise<void> {
  const result = await readOne(notification)
  if (!result.ok) notSaved(result.error)
}

async function markAllRead(): Promise<void> {
  const results = await Promise.all(unread.value.slice(0, 50).map((n) => readOne(n)))
  const failed = results.find((result): result is { ok: false; error: unknown } => !result.ok)
  if (failed) notSaved(failed.error)
}

function openReminderSettings(): void {
  open.value = false
  void router.push({ path: '/app/settings', query: { section: 'preferences' } })
}

onMounted(() => {
  bells += 1
  if (bells > 1) return
  void load()
  poll = setInterval(() => void load(), 45_000)
})

onBeforeUnmount(() => {
  bells -= 1
  if (bells > 0 || !poll) return
  clearInterval(poll)
  poll = undefined
})

const relative = fmtRelative
</script>

<template>
  <button
    type="button"
    v-bind="$attrs"
    :class="[
      'relative grid cursor-pointer place-items-center text-text-faint transition-colors hover:bg-[rgb(var(--wash-rgb)/0.065)] hover:text-text',
      compact ? 'size-9 rounded-[10px]' : 'size-[38px] rounded-[12px]',
      ($attrs.class as string) ?? '',
    ]"
    :aria-label="t('shell.activity')"
    @click="open = true"
  >
    <UiIcon
      name="bell"
      :size="compact ? 16 : 18"
      :stroke="1.9"
    />
    <span
      v-if="unread.length"
      :class="[
        'absolute size-2 rounded-full bg-rose ring-2 ring-bg',
        compact ? 'top-1.5 right-1.5' : 'top-2 right-2',
      ]"
    />
  </button>

  <UiModal
    v-model:open="open"
    :title="t('shell.activity')"
    :description="t('shell.activityHint')"
    size="md"
  >
    <ShellActivityPanel
      :notifications="notifications"
      :loaded="loaded"
      :failed="failed"
      :all-off="allOff"
      @retry="retry"
      @read="markRead"
      @open-settings="openReminderSettings"
    />

    <template
      v-if="loaded && unread.length"
      #footer
    >
      <UiBtn
        variant="ghost"
        size="sm"
        @click="markAllRead"
        >{{ t('shell.markAllRead') }}</UiBtn
      >
      <UiBtn
        variant="secondary"
        size="sm"
        @click="open = false"
        >{{ t('common.close') }}</UiBtn
      >
    </template>
  </UiModal>
</template>
