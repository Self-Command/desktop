<script setup lang="ts">
/**
 * New or edit a deadline: what it is called, its kind, which course it
 * belongs to, the date and time, its weight and where it happens.
 *
 * The date and time are read in the zone the app shows (the active goal's, see
 * `companion/deadline-edit.ts`), so what the learner types is what Today, Due
 * and the calendar show. A date with no time is an all-day deadline (stored at
 * the end of that day); no date means the date is not set yet. Editing keeps
 * the row's id and history: the host records a `Changed by you.` source for
 * every tracked field that moved.
 */
import type { Deadline, DeadlineKind, Subject } from '~/companion/types'
import { useCompanion } from '~/companion/store'
import { clock, dayKey } from '~/companion/time'
import { kindWord } from '~/companion/words'
import { zonedDueIso } from '~/companion/deadline-edit'

const props = defineProps<{
  deadline?: Deadline | null
  subjectId?: string | null
}>()

const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [Deadline] }>()

const c = useCompanion()
const toast = useToast()
const { t } = useI18n()
const uid = useId()

const KINDS: readonly DeadlineKind[] = [
  'assignment', 'quiz', 'lab', 'midterm', 'final', 'exam', 'project', 'presentation', 'milestone', 'other',
]

const title = ref('')
const kind = ref<DeadlineKind>('assignment')
const subject_id = ref('')
const date = ref('')
const time = ref('')
const weight = ref('')
const location = ref('')
const error = ref('')
const saving = ref(false)

const subjects = computed<Subject[]>(() => {
  const list = [...c.shelf.value]
  const current = props.deadline ? c.get('subjects', props.deadline.subject_id) : null
  if (current && !list.some((s) => s.id === current.id)) list.push(current)
  return list
})

const heading = computed(() => t(props.deadline ? 'selfhosted.deadline.edit' : 'selfhosted.deadline.new'))
const canSubmit = computed(() => Boolean(title.value.trim() && subject_id.value))

function reset(): void {
  const d = props.deadline
  error.value = ''
  if (d) {
    title.value = d.title
    kind.value = d.kind
    subject_id.value = d.subject_id
    date.value = d.due_at ? dayKey(d.due_at) : ''
    time.value = d.due_at && !d.all_day ? clock(d.due_at) : ''
    weight.value = d.weight_pct != null ? String(d.weight_pct) : ''
    location.value = d.location ?? ''
  } else {
    title.value = ''
    kind.value = 'assignment'
    subject_id.value = props.subjectId ?? (subjects.value.length === 1 ? subjects.value[0]!.id : '')
    date.value = ''
    time.value = ''
    weight.value = ''
    location.value = ''
  }
}

watch(
  [open, () => props.deadline],
  ([isOpen]) => {
    if (isOpen) reset()
  },
  { immediate: true },
)

watch(date, (next) => {
  if (!next) time.value = ''
})

async function submit(): Promise<void> {
  if (saving.value) return
  error.value = ''
  const name = title.value.trim()
  if (!name || !subject_id.value) {
    error.value = t('selfhosted.deadline.errRequired')
    return
  }
  let weightPct: number | null = null
  const rawWeight = weight.value.trim()
  if (rawWeight !== '') {
    const n = Number(rawWeight)
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      error.value = t('selfhosted.deadline.errWeight')
      return
    }
    weightPct = n
  }
  const existing = props.deadline
  // Keep the stored instant when the date and time did not move: an all-day
  // deadline's 23:59 was saved in whatever zone was active then.
  const sameDay = Boolean(existing?.due_at && date.value && date.value === dayKey(existing.due_at))
  const sameTime = Boolean(existing?.due_at && sameDay && (existing.all_day ? !time.value : clock(existing.due_at) === time.value))
  const dueAt = !date.value ? null : existing?.due_at && sameTime ? existing.due_at : zonedDueIso(date.value, time.value || '23:59')
  const fields = {
    title: name,
    kind: kind.value,
    subject_id: subject_id.value,
    due_at: dueAt,
    all_day: Boolean(date.value && !time.value),
    weight_pct: weightPct,
    location: location.value.trim() || null,
  }
  saving.value = true
  try {
    const saved = existing
      ? await c.upsert<Deadline>('deadlines', { id: existing.id, ...fields })
      : await c.upsert<Deadline>('deadlines', { id: crypto.randomUUID(), ...fields })
    toast.success({ title: t(existing ? 'selfhosted.deadline.saved' : 'selfhosted.deadline.created', { title: saved.title }) })
    emit('saved', saved)
    open.value = false
  } catch {
    // The store has already said what went wrong; the dialog keeps what was typed.
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiModal
    v-model:open="open"
    :title="heading"
    size="md"
  >
    <form
      :id="`${uid}-form`"
      class="grid gap-4"
      @submit.prevent="submit"
    >
      <div class="grid gap-1.5">
        <label
          :for="`${uid}-title`"
          class="text-[13.5px] font-semibold text-text-soft"
        >{{ t('selfhosted.deadline.title') }}</label>
        <input
          :id="`${uid}-title`"
          v-model="title"
          type="text"
          maxlength="300"
          autocomplete="off"
          autofocus
          :placeholder="t('selfhosted.deadline.titlePlaceholder')"
          class="h-11 w-full rounded-[12px] border border-border-field bg-surface px-3.5 text-[15px] text-text outline-none focus:border-brand focus:ring-3 focus:ring-brand-line"
        >
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        <div class="grid gap-1.5">
          <label
            :for="`${uid}-kind`"
            class="text-[13.5px] font-semibold text-text-soft"
          >{{ t('selfhosted.deadline.kind') }}</label>
          <select
            :id="`${uid}-kind`"
            v-model="kind"
            class="h-11 w-full cursor-pointer rounded-[12px] border border-border-field bg-surface px-3 text-[15px] text-text outline-none focus:border-brand focus:ring-3 focus:ring-brand-line"
          >
            <option
              v-for="k in KINDS"
              :key="k"
              :value="k"
            >
              {{ kindWord(k) }}
            </option>
          </select>
        </div>
        <div class="grid gap-1.5">
          <label
            :for="`${uid}-subject`"
            class="text-[13.5px] font-semibold text-text-soft"
          >{{ t('selfhosted.deadline.course') }}</label>
          <select
            :id="`${uid}-subject`"
            v-model="subject_id"
            class="h-11 w-full cursor-pointer rounded-[12px] border border-border-field bg-surface px-3 text-[15px] text-text outline-none focus:border-brand focus:ring-3 focus:ring-brand-line"
          >
            <option
              value=""
              disabled
            >
              {{ t('selfhosted.deadline.pickCourse') }}
            </option>
            <option
              v-for="s in subjects"
              :key="s.id"
              :value="s.id"
            >
              {{ s.title }}
            </option>
          </select>
        </div>
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        <div class="grid gap-1.5">
          <label
            :for="`${uid}-date`"
            class="text-[13.5px] font-semibold text-text-soft"
          >{{ t('selfhosted.deadline.date') }}</label>
          <input
            :id="`${uid}-date`"
            v-model="date"
            type="date"
            class="h-11 w-full rounded-[12px] border border-border-field bg-surface px-3 text-[15px] text-text tabular-nums outline-none focus:border-brand focus:ring-3 focus:ring-brand-line"
          >
          <p class="text-[12.5px] text-text-muted">
            {{ t('selfhosted.deadline.dateHint') }}
          </p>
        </div>
        <div class="grid gap-1.5">
          <label
            :for="`${uid}-time`"
            class="text-[13.5px] font-semibold text-text-soft"
          >{{ t('selfhosted.deadline.time') }}</label>
          <input
            :id="`${uid}-time`"
            v-model="time"
            type="time"
            :disabled="!date"
            class="h-11 w-full rounded-[12px] border border-border-field bg-surface px-3 text-[15px] text-text tabular-nums outline-none focus:border-brand focus:ring-3 focus:ring-brand-line disabled:cursor-not-allowed disabled:opacity-50"
          >
          <p class="text-[12.5px] text-text-muted">
            {{ t('selfhosted.deadline.timeHint') }}
          </p>
        </div>
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        <div class="grid gap-1.5">
          <label
            :for="`${uid}-weight`"
            class="text-[13.5px] font-semibold text-text-soft"
          >{{ t('selfhosted.deadline.weight') }}</label>
          <input
            :id="`${uid}-weight`"
            :value="weight"
            type="number"
            inputmode="decimal"
            min="0"
            max="100"
            step="any"
            class="h-11 w-full rounded-[12px] border border-border-field bg-surface px-3.5 text-[15px] text-text tabular-nums outline-none focus:border-brand focus:ring-3 focus:ring-brand-line"
            @input="weight = ($event.target as HTMLInputElement).value"
          >
          <p class="text-[12.5px] text-text-muted">
            {{ t('selfhosted.deadline.weightHint') }}
          </p>
        </div>
        <div class="grid gap-1.5">
          <label
            :for="`${uid}-location`"
            class="text-[13.5px] font-semibold text-text-soft"
          >{{ t('selfhosted.deadline.location') }}</label>
          <input
            :id="`${uid}-location`"
            v-model="location"
            type="text"
            maxlength="200"
            :placeholder="t('selfhosted.deadline.locationPlaceholder')"
            class="h-11 w-full rounded-[12px] border border-border-field bg-surface px-3.5 text-[15px] text-text outline-none focus:border-brand focus:ring-3 focus:ring-brand-line"
          >
        </div>
      </div>

      <p
        v-if="error"
        role="alert"
        class="text-[13.5px] font-medium text-danger-text"
      >
        {{ error }}
      </p>
      <button
        type="submit"
        class="sr-only"
        tabindex="-1"
        aria-hidden="true"
      >
        {{ t('selfhosted.deadline.save') }}
      </button>
    </form>

    <template #footer>
      <UiBtn
        variant="ghost"
        :disabled="saving"
        @click="open = false"
      >
        {{ t('selfhosted.deadline.cancel') }}
      </UiBtn>
      <UiBtn
        variant="primary"
        :loading="saving"
        :disabled="!canSubmit"
        @click="submit"
      >
        {{ t(props.deadline ? 'selfhosted.deadline.save' : 'selfhosted.deadline.create') }}
      </UiBtn>
    </template>
  </UiModal>
</template>
