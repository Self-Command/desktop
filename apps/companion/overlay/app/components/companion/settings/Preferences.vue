<script setup lang="ts">
/**
 * The switches a learner reaches for mid-semester. Quiet AI first, because it is
 * the one people look for (see app/companion/quiet-ai.ts).
 *
 * The switches after Quiet AI follow the account, not the device
 * (`users.preferences.companion`, the design notes):
 *  - "Make me try first" in every course. It can only make the assistant
 *    stricter: there is deliberately no switch that loosens graded work.
 *  - "Share my results with my class", on unless turned off: anonymous
 *    counts that make the class numbers on a deadline possible.
 * A switch moves at once and goes back, with a toast, if the save fails.
 *
 * Overlay difference (DEV-58): the time zone and the date format are editable.
 * The time zone lives on the active goal (the host reads "today" on it), so
 * changing it PATCHes that goal and every screen converts at once; with no
 * active goal it is kept in the account preferences. The date format lives in
 * `preferences.companion.date_format` and is applied by app.vue.
 */
import type { Goal } from '~/companion/types'
import { useCompanion } from '~/companion/store'
import { useQuietAi } from '~/companion/quiet-ai'
import { browserZone, currentDateFormat, currentZone, dateFormatOf, setDateFormat, setZone, type DateFormat } from '~/companion/time'
import { activeGoalOf, isZone, refreshDisplay, zoneList } from '~/companion/display'

const { quiet, toggle } = useQuietAi()
const c = useCompanion()
const auth = useAuth()
const toast = useToast()
const { t } = useI18n()

type AccountCompanionPrefs = NonNullable<NonNullable<AuthUser['preferences']>['companion']>
type CompanionPrefs = AccountCompanionPrefs & { timezone?: string; date_format?: string }
type PrefKey = keyof AccountCompanionPrefs

const prefs = computed<CompanionPrefs>(() => auth.user.value?.preferences?.companion ?? {})
const saving = reactive<Partial<Record<PrefKey, boolean>>>({})

async function setPref(key: PrefKey, on: boolean): Promise<void> {
  const user = auth.user.value
  if (!user || saving[key]) return
  const before = user.preferences ?? null
  auth.user.value = { ...user, preferences: { ...before, companion: { ...before?.companion, [key]: on } } }
  saving[key] = true
  try {
    // The server merges `companion` key by key: send only this one.
    await auth.updateProfile({ preferences: { companion: { [key]: on } } })
  } catch {
    if (auth.user.value) auth.user.value = { ...auth.user.value, preferences: before }
    toast.error(t('settings.prefs.errSave'))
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
  {
    id: 'cp-share-label',
    label: t('settings.prefs.shareLabel'),
    sub: t('settings.prefs.shareSub'),
    on: prefs.value.share_results !== false,
    flip: () => setPref('share_results', prefs.value.share_results === false),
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
  } catch {
    zone.value = before
    el.value = before
    toast.error(t('selfhosted.settings.prefs.errZone'))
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
    .catch(() => {
      format.value = before
      el.value = before
      toast.error(t('selfhosted.settings.prefs.errFormat'))
    })
    .finally(() => {
      savingFormat.value = false
    })
}

/** Mac shows ⌘ and ⌥; everything else names the keys. */
const mac = ref(false)
onMounted(() => {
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
      class="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 py-3.5"
    >
      <div class="grid gap-1">
        <p
          :id="row.id"
          class="text-[16px] font-semibold"
        >
          {{ row.label }}
        </p>
        <p class="text-[14px] leading-relaxed text-text-muted">
          {{ row.sub }}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        :aria-checked="row.on"
        :aria-labelledby="row.id"
        class="relative mt-0.5 h-7 w-12 shrink-0 cursor-pointer rounded-full transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:outline-none"
        :class="row.on ? 'bg-leaf' : 'bg-[rgb(var(--wash-rgb)/0.12)]'"
        @click="row.flip"
      >
        <span
          class="absolute top-1 left-1 size-5 rounded-full bg-white shadow-[0_1px_3px_rgb(70_50_20/0.25)] transition-transform motion-reduce:transition-none"
          :class="row.on ? 'translate-x-5' : ''"
        />
      </button>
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
