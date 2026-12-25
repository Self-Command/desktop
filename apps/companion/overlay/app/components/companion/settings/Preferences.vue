<script setup lang="ts">
/**
 * The switches a learner reaches for mid-semester. Quiet AI first, because it is
 * the one people look for (see app/companion/quiet-ai.ts).
 *
 * The switches after Quiet AI follow the account, not the device
 * (`users.preferences.companion`, the design notes):
 *  - "Make me try first" in every course. It can only make the assistant
 *    stricter: there is deliberately no switch that loosens graded work.
 * `preferences.companion.share_results` is kept as a stored default, but the Share row
 * shows the single-user fact (no classes here) instead of a switch (DEV-88 §7.3).
 * A switch moves at once and goes back, with a toast, if the save fails.
 *
 * Overlay difference (DEV-58): the time zone and the date format are editable.
 * The time zone lives on the active goal (the host reads "today" on it), so
 * changing it PATCHes that goal and every screen converts at once; with no
 * active goal it is kept in the account preferences. The date format lives in
 * `preferences.companion.date_format` and is applied by app.vue.
 *
 * Reminders (DEV-63, docs/product/reminders-notifications.md §7) sit after
 * those three and before Language: three types and the browser channel. The
 * browser switch follows this browser's permission through §7.3 — it saves ON
 * only once permission is granted, and U1/U2 disable it while the channel is
 * unavailable.
 */
import type { Goal } from '~/companion/types'
import { useCompanion } from '~/companion/store'
import { useQuietAi } from '~/companion/quiet-ai'
import { browserZone, currentDateFormat, currentZone, dateFormatOf, setDateFormat, setZone, type DateFormat } from '~/companion/time'
import { activeGoalOf, isZone, refreshDisplay, zoneList } from '~/companion/display'
import { storageFailureText } from '~/companion/storage-error'
import {
  browserChannel,
  browserPermission,
  browserStatus,
  readReminders,
  remindersPatch,
  requestBrowserPermission,
  withReminders,
  type BrowserChannel,
  type BrowserStatus,
  type ReminderKey,
  type Reminders,
  type TypedReminderKey,
} from '~/companion/reminders'

const { quiet, toggle } = useQuietAi()
const c = useCompanion()
const auth = useAuth()
const toast = useToast()
const { t } = useI18n()

type AccountCompanionPrefs = NonNullable<NonNullable<AuthUser['preferences']>['companion']>
type CompanionPrefs = AccountCompanionPrefs & { timezone?: string; date_format?: string }
type PrefKey = keyof AccountCompanionPrefs

const prefs = computed<CompanionPrefs>(() => auth.user.value?.preferences?.companion ?? {})
const saving = reactive<Partial<Record<PrefKey | ReminderKey, boolean>>>({})

function saveFailed(error: unknown, fallback: string): void {
  const storage = storageFailureText(error)
  toast.error(storage ? { title: fallback, body: storage } : fallback)
}

async function setPref(key: PrefKey, on: boolean): Promise<void> {
  const user = auth.user.value
  if (!user || saving[key]) return
  const before = user.preferences ?? null
  auth.user.value = { ...user, preferences: { ...before, companion: { ...before?.companion, [key]: on } } }
  saving[key] = true
  try {
    // The server merges `companion` key by key: send only this one.
    await auth.updateProfile({ preferences: { companion: { [key]: on } } })
  } catch (error) {
    if (auth.user.value) auth.user.value = { ...auth.user.value, preferences: before }
    saveFailed(error, t('settings.prefs.errSave'))
  } finally {
    saving[key] = false
  }
}

const switches = computed(() => [
  {
    id: 'cp-quiet-label',
    label: t('settings.prefs.quietLabel'),
    sub: t('settings.prefs.quietSub'),
    on: quiet.value,
    flip: toggle,
  },
  {
    id: 'cp-try-first-label',
    label: t('settings.prefs.tryFirstLabel'),
    sub: t('settings.prefs.tryFirstSub'),
    on: prefs.value.try_first === true,
    flip: () => setPref('try_first', prefs.value.try_first !== true),
  },
])

/* -- Time zone and date format --------------------------------------------- */

const activeGoal = computed<Goal | null>(() => activeGoalOf(c.goals.value))
const zone = ref(currentZone())
const zones = computed(() => zoneList(zone.value))
const savingZone = ref(false)

/** Keep the picker on the same zone the screens use: the active goal's, else the saved fallback, else the device's. */
function syncZone(): void {
  const goal = activeGoal.value
  const next = goal && isZone(goal.timezone) ? goal.timezone : isZone(prefs.value.timezone) ? prefs.value.timezone : browserZone()
  if (next === zone.value) return
  zone.value = next
  const changed = next !== currentZone()
  setZone(next)
  if (changed) refreshDisplay()
}

watch([activeGoal, () => prefs.value.timezone, () => c.status.ready], syncZone, { immediate: true })

async function pickZone(event: Event): Promise<void> {
  const el = event.target as HTMLSelectElement
  const next = el.value
  const before = zone.value
  if (!isZone(next) || next === before || savingZone.value) {
    el.value = before
    return
  }
  savingZone.value = true
  try {
    const goal = activeGoal.value
    if (goal?.created_at) {
      // Narrow PATCH: a full-row upsert would resend legacy goal fields such as
      // finish_kind:"none" that the host's goal rule refuses (D-13).
      const saved = await c.repo().upsert<Goal>('goals', { id: goal.id, created_at: goal.created_at, timezone: next })
      ;(c.rows.goals as Record<string, Goal>)[goal.id] = { ...goal, ...saved }
    } else if (goal) {
      await c.upsert<Goal>('goals', { id: goal.id, timezone: next })
    } else {
      await auth.updateProfile({ preferences: { companion: { timezone: next } as CompanionPrefs } })
    }
    zone.value = next
    setZone(next)
    refreshDisplay()
    toast.success(t('selfhosted.settings.prefs.zoneSaved'))
    void c.loadToday()
  } catch (error) {
    zone.value = before
    el.value = before
    saveFailed(error, t('selfhosted.settings.prefs.errZone'))
  } finally {
    savingZone.value = false
  }
}

const FORMATS: readonly DateFormat[] = ['dmy', 'mdy', 'ymd']
const format = ref<DateFormat>(currentDateFormat())
const savingFormat = ref(false)

function pickFormat(event: Event): void {
  const el = event.target as HTMLSelectElement
  const next = dateFormatOf(el.value)
  const before = format.value
  if (!next || next === before || savingFormat.value) {
    el.value = before
    return
  }
  format.value = next
  savingFormat.value = true
  auth.updateProfile({ preferences: { companion: { date_format: next } as CompanionPrefs } })
    .then(() => {
      setDateFormat(next)
      refreshDisplay()
      toast.success(t('selfhosted.settings.prefs.formatSaved'))
    })
    .catch((error) => {
      format.value = before
      el.value = before
      saveFailed(error, t('selfhosted.settings.prefs.errFormat'))
    })
    .finally(() => {
      savingFormat.value = false
    })
}

/* -- Reminders ------------------------------------------------------------------------------- */

const reminders = computed<Reminders>(() => readReminders(auth.user.value))

const reminderRows = computed<{ key: TypedReminderKey; id: string; label: string; sub: string; on: boolean }[]>(() => [
  { key: 'plan', id: 'cp-rem-plan-label', label: t('selfhosted.reminders.planLabel'), sub: t('selfhosted.reminders.planSub'), on: reminders.value.plan },
  { key: 'deadlines', id: 'cp-rem-deadlines-label', label: t('selfhosted.reminders.deadlinesLabel'), sub: t('selfhosted.reminders.deadlinesSub'), on: reminders.value.deadlines },
  { key: 'reviews', id: 'cp-rem-reviews-label', label: t('selfhosted.reminders.reviewsLabel'), sub: t('selfhosted.reminders.reviewsSub'), on: reminders.value.reviews },
])

/** Optimistic, sends all four keys, rolls the one switch back and toasts if the save fails. */
async function setReminder(key: ReminderKey, on: boolean): Promise<void> {
  const user = auth.user.value
  if (!user) return
  const before = readReminders(user)
  const next: Reminders = { ...before, [key]: on }
  auth.user.value = withReminders(user, next)
  try {
    // The exported ProfilePayload predates `companion.reminders`; the host stores the object as sent.
    await auth.updateProfile(remindersPatch(next) as unknown as Parameters<typeof auth.updateProfile>[0])
  } catch (error) {
    if (auth.user.value) {
      const current = readReminders(auth.user.value)
      auth.user.value = withReminders(auth.user.value, { ...current, [key]: before[key] })
    }
    saveFailed(error, t('settings.prefs.errSave'))
  }
}

async function flipTyped(key: TypedReminderKey): Promise<void> {
  if (saving[key] || !auth.user.value) return
  saving[key] = true
  try {
    await setReminder(key, !reminders.value[key])
  } finally {
    saving[key] = false
  }
}

/* -- Browser notifications (§7.3) ------------------------------------------------------------ */

const channel = ref<BrowserChannel>(browserChannel())
const permission = ref<NotificationPermission | null>(browserPermission())
const refused = ref(false)
const dismissed = ref(false)
const asking = ref(false)

function refreshChannel(): void {
  channel.value = browserChannel()
  permission.value = browserPermission()
}

const status = computed<BrowserStatus>(() =>
  browserStatus({
    channel: channel.value,
    permission: permission.value,
    prefOn: reminders.value.browser,
    refused: refused.value,
    dismissed: dismissed.value,
  }),
)

const statusInfo = computed<{ tone: 'muted' | 'ok' | 'warn'; text: string; action: 'recheck' | 'allow' | null } | null>(() => {
  switch (status.value) {
    case 'OK':
      return { tone: 'ok', text: t('selfhosted.reminders.browserOn'), action: null }
    case 'D3':
      return { tone: 'warn', text: t('selfhosted.reminders.browserNeedsPermission'), action: 'allow' }
    case 'D1':
    case 'D1p':
      return { tone: 'warn', text: t('selfhosted.reminders.browserDenied'), action: 'recheck' }
    case 'D2':
      return { tone: 'warn', text: t('selfhosted.reminders.browserNotAllowed'), action: null }
    case 'U1':
      return { tone: 'muted', text: t('selfhosted.reminders.browserUnsupported'), action: null }
    case 'U2':
      return { tone: 'muted', text: t('selfhosted.reminders.browserInsecure'), action: null }
    default:
      return null
  }
})

/** Check again: re-read Notification.permission; changes no preference and raises no error. */
function checkAgain(): void {
  refreshChannel()
}

async function saveBrowser(on: boolean): Promise<void> {
  saving.browser = true
  try {
    await setReminder('browser', on)
  } finally {
    saving.browser = false
  }
}

async function toggleBrowser(): Promise<void> {
  if (asking.value || saving.browser || channel.value !== 'available') return
  refreshChannel()

  if (reminders.value.browser) {
    refused.value = false
    dismissed.value = false
    await saveBrowser(false)
    return
  }

  asking.value = true
  try {
    const current = permission.value
    if (current === 'granted') {
      refused.value = false
      dismissed.value = false
      await saveBrowser(true)
      return
    }
    if (current === 'default') {
      const result = await requestBrowserPermission()
      if (result === 'unavailable') {
        refreshChannel()
        return
      }
      permission.value = result
      if (result === 'granted') {
        refused.value = false
        dismissed.value = false
        await saveBrowser(true)
      } else if (result === 'denied') {
        refused.value = true
        dismissed.value = false
      } else {
        refused.value = false
        dismissed.value = true
      }
      return
    }
    // Already denied: the browser will not ask again, so say where to change it.
    refused.value = true
    dismissed.value = false
  } finally {
    asking.value = false
  }
}

async function allowNotifications(): Promise<void> {
  if (asking.value || channel.value !== 'available') return
  asking.value = true
  try {
    const result = await requestBrowserPermission()
    if (result === 'unavailable') {
      refreshChannel()
      return
    }
    permission.value = result
    if (result === 'granted') {
      refused.value = false
      dismissed.value = false
    } else if (result === 'denied') {
      refused.value = true
      dismissed.value = false
    }
  } finally {
    asking.value = false
  }
}

/** Mac shows ⌘ and ⌥; everything else names the keys. */
const mac = ref(false)
onMounted(() => {
  refreshChannel()
  mac.value = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
  syncZone()
})
const shortcuts = computed(() => [
  { keys: mac.value ? '⌥Space' : 'Alt Space', what: t('settings.prefs.kNewChat') },
  { keys: mac.value ? '⌘K' : 'Ctrl K', what: t('settings.prefs.kSearch') },
  { keys: mac.value ? '⌘J' : 'Ctrl J', what: t('settings.prefs.kAssistant') },
  { keys: '[', what: t('settings.prefs.kSidebar') },
  { keys: 'g t · g c · g n', what: t('settings.prefs.kGoto1') },
  { keys: 'g k · g a', what: t('settings.prefs.kGoto2') },
  // Tasks and grades.
  { keys: 'g d', what: t('settings.prefs.kGoto3') },
])
</script>

<template>
  <ul class="divide-y divide-border-rule border-y border-border-rule">
    <li
      v-for="row in switches"
      :key="row.id"
    >
      <UiSettingRow
        :id="row.id"
        :label="row.label"
        :sub="row.sub"
      >
        <UiSwitch
          :model-value="row.on"
          :labelledby="row.id"
          @update:model-value="row.flip()"
        />
      </UiSettingRow>
    </li>

    <!-- No classes exist on a self-hosted instance: shown as a fact, not as a switch that does nothing. -->
    <li>
      <UiSettingRow
        id="cp-share-label"
        :label="t('settings.prefs.shareLabel')"
        :sub="t('selfhosted.m4.prefs.shareSingle')"
      />
    </li>

    <!-- Reminders (DEV-63): after the three older switches, before Language. -->
    <li class="grid gap-1 py-3.5">
      <p class="text-[12px] font-semibold tracking-[0.08em] text-text-muted uppercase">
        {{ t('selfhosted.reminders.title') }}
      </p>
      <p class="text-[13.5px] leading-relaxed text-text-muted">
        {{ t('selfhosted.reminders.hint') }}
      </p>
    </li>
    <li
      v-for="row in reminderRows"
      :key="row.key"
    >
      <UiSettingRow
        :id="row.id"
        :label="row.label"
        :sub="row.sub"
      >
        <UiSwitch
          :model-value="row.on"
          :labelledby="row.id"
          @update:model-value="flipTyped(row.key)"
        />
      </UiSettingRow>
    </li>
    <li>
      <UiSettingRow
        id="cp-rem-browser-label"
        :label="t('selfhosted.reminders.browserLabel')"
        :sub="t('selfhosted.reminders.browserSub')"
      >
        <template #detail>
          <div
            v-if="statusInfo"
            class="grid gap-2"
          >
            <UiStatusLine
              :tone="statusInfo.tone"
              :text="statusInfo.text"
            />
            <UiBtn
              v-if="statusInfo.action === 'recheck'"
              variant="secondary"
              size="sm"
              class="justify-self-start"
              :disabled="asking"
              @click="checkAgain"
            >
              {{ t('selfhosted.reminders.recheck') }}
            </UiBtn>
            <UiBtn
              v-else-if="statusInfo.action === 'allow'"
              variant="secondary"
              size="sm"
              class="justify-self-start"
              :disabled="asking"
              @click="allowNotifications"
            >
              {{ t('selfhosted.reminders.allow') }}
            </UiBtn>
          </div>
        </template>
        <UiSwitch
          :model-value="reminders.browser"
          labelledby="cp-rem-browser-label"
          :disabled="channel !== 'available'"
          @update:model-value="toggleBrowser"
        />
      </UiSettingRow>
    </li>

    <li class="grid gap-3 py-3.5">
      <div class="grid gap-1">
        <p class="text-[16px] font-semibold">
          {{ t('common.language') }}
        </p>
        <p class="text-[14px] leading-relaxed text-text-muted">
          {{ t('common.languageHint') }}
        </p>
      </div>
      <UiLanguageSelect class="justify-self-start" />
    </li>
    <!-- Here, not under Account: it lives in a cookie on this device (see `useTheme`). -->
    <li class="grid gap-3 py-3.5">
      <div class="grid gap-1">
        <p class="text-[16px] font-semibold">
          {{ t('settings.prefs.theme') }}
        </p>
        <p class="text-[14px] leading-relaxed text-text-muted">
          {{ t('settings.prefs.themeHint') }}
        </p>
      </div>
      <ShellThemeSwitch class="justify-self-start" />
    </li>
    <!-- Connected apps, the calendar link and ChatGPT/Claude live in the Integrations tab. -->
    <li class="grid gap-2 py-3.5">
      <div class="grid gap-1">
        <label
          for="cp-timezone"
          class="text-[16px] font-semibold"
        >{{ t('settings.prefs.timezone') }}</label>
        <p class="text-[14px] leading-relaxed text-text-muted">
          {{ t('selfhosted.settings.prefs.timezoneSub') }}
        </p>
      </div>
      <select
        id="cp-timezone"
        :value="zone"
        :disabled="savingZone"
        class="h-9 max-w-full cursor-pointer justify-self-start rounded-[9px] border border-border-field bg-transparent px-2.5 text-[14px] text-inherit focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none disabled:cursor-progress disabled:opacity-60"
        @change="pickZone"
      >
        <option
          v-for="z in zones"
          :key="z"
          :value="z"
          :selected="z === zone"
        >
          {{ z.replace(/_/g, ' ') }}
        </option>
      </select>
    </li>
    <li class="grid gap-2 py-3.5">
      <div class="grid gap-1">
        <label
          for="cp-date-format"
          class="text-[16px] font-semibold"
        >{{ t('selfhosted.settings.prefs.dateFormat') }}</label>
        <p class="text-[14px] leading-relaxed text-text-muted">
          {{ t('selfhosted.settings.prefs.dateFormatHint') }}
        </p>
      </div>
      <select
        id="cp-date-format"
        :aria-label="t('selfhosted.settings.prefs.dateFormat')"
        :value="format"
        :disabled="savingFormat"
        class="h-9 cursor-pointer justify-self-start rounded-[9px] border border-border-field bg-transparent px-2.5 text-[14px] text-inherit focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none disabled:cursor-progress disabled:opacity-60"
        @change="pickFormat"
      >
        <option
          v-for="f in FORMATS"
          :key="f"
          :value="f"
          :selected="f === format"
        >
          {{ t(`selfhosted.settings.prefs.fmt.${f}`) }}
        </option>
      </select>
    </li>
    <li class="grid gap-2 py-3.5 max-[899px]:hidden">
      <p class="text-[15px] font-semibold">
        {{ t('settings.prefs.keyboard') }}
      </p>
      <dl class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-1.5 text-[13.5px]">
        <template
          v-for="k in shortcuts"
          :key="k.keys"
        >
          <dt>
            <kbd class="rounded-[6px] border border-border-field px-1.5 py-0.5 text-[12px] text-text-soft">{{ k.keys }}</kbd>
          </dt>
          <dd class="text-text-muted">
            {{ k.what }}
          </dd>
        </template>
      </dl>
    </li>
  </ul>
</template>
