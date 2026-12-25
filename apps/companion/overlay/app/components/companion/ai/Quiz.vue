<script setup lang="ts">
/**
 * "Quiz me", answered in the thread itself: one question at a time, the
 * answer behind a button so it is recalled before it is read, then the
 * learner's own verdict ("Got it" / "Missed it"). Recall first, then honest
 * self-marking: the two things that make practice stick, and nothing to
 * type on a phone.
 *
 * At the end it says the score in words and offers the one useful next
 * step: the questions that were missed, as cards, so they come back in
 * practice until they're held. Nothing is saved before that press.
 *
 * Overlay differences (DEV-47): the question block's key is a string so it
 * cannot collide with the compiler's auto key (1) on the v-else block at the
 * last question, which made Vue patch the two branches in place and crash
 * with `insertBefore` on null. The marks and the score live on the server
 * (`PUT /companion/ask/messages/:messageId/quiz`; the quiz action carries
 * them back), so a reload, the chat opened from history and another device
 * all show the same answers: a finished quiz opens on its score and an
 * unfinished one at its next question.
 */
import { useApi } from '~/composables/useApi'
import { runAction, type ActionDone } from '~/companion/ai/actions'
import { madeFor, rememberMade } from '~/companion/ai/made'
import { quizStateFrom, type QuizMark, type QuizScore, type QuizState } from '~/companion/ai/quiz-marks'
import { storageFailureText } from '~/companion/storage-error'

const props = defineProps<{
  questions: { q: string; a: string }[]
  subjectId?: string | null
  topicId?: string | null
  /** The card's key in made.ts, so the missed ones are never added twice. */
  madeKey?: string | null
  /** The answer's id and the quiz action's place in it: where the server keeps the marks. */
  messageId?: string | null
  actionIndex?: number
  /** The marks the server sent with the quiz action; an older message has none. */
  state?: QuizState | null
}>()

const toast = useToast()

const total = computed(() => props.questions.length)
const initial = props.state ?? quizStateFrom(null, total.value)
const marks = ref<QuizMark[]>([...initial.marks])
// What the server last confirmed, to return to if a save fails.
const confirmed = ref<QuizMark[]>([...initial.marks])
const score = ref<QuizScore>({ ...initial.score })
const index = ref(Math.min(marks.value.length, Math.max(0, total.value - 1)))
const shown = ref(false)
const saving = ref(false)
const missedKey = computed(() => (props.madeKey ? `${props.madeKey}:missed` : null))
const saved = ref<ActionDone | null>(madeFor(missedKey.value))
const root = ref<HTMLElement | null>(null)

const finished = computed(() => marks.value.length >= total.value)
const current = computed(() => props.questions[index.value] ?? null)
const missed = computed(() => props.questions.filter((_, i) => marks.value[i] === 'missed'))

const verdict = computed(() => {
  const share = score.value.got / Math.max(1, score.value.total || total.value)
  if (share === 1) return 'All of them. That one\'s held.'
  if (share >= 0.7) return 'Nearly there.'
  if (share >= 0.4) return 'Half held. The rest is worth another look.'
  return 'Early days for this one. That\'s what practice is for.'
})

let latest = 0
// Saving one list at a time, newest snapshot only: PUT replaces the whole list.
let queue: Promise<unknown> = Promise.resolve()

function sync(next: QuizMark[]): void {
  const messageId = props.messageId
  if (!messageId) return
  const run = ++latest
  queue = queue.then(async () => {
    if (run !== latest) return
    try {
      const payload = await useApi().put<unknown>(`/companion/ask/messages/${encodeURIComponent(messageId)}/quiz`, {
        marks: next,
        action_index: props.actionIndex ?? 0,
      })
      if (run !== latest) return
      const state = quizStateFrom(payload, total.value)
      marks.value = state.marks
      confirmed.value = [...state.marks]
      score.value = { ...state.score }
    } catch (error) {
      if (run !== latest) return
      marks.value = [...confirmed.value]
      score.value = { got: confirmed.value.filter((m) => m === 'got').length, total: total.value }
      index.value = Math.min(confirmed.value.length, Math.max(0, total.value - 1))
      shown.value = false
      toast.error({ title: 'Your answer wasn\'t saved', body: storageFailureText(error) ?? ((error as Error).message || 'Check the connection and try again.') })
    }
  })
}

function mark(value: QuizMark): void {
  marks.value = [...marks.value, value]
  score.value = { got: marks.value.filter((m) => m === 'got').length, total: total.value }
  shown.value = false
  if (index.value < total.value - 1) {
    index.value += 1
    nextTick(() => root.value?.querySelector<HTMLElement>('[data-reveal]')?.focus())
  }
  sync(marks.value)
}

function again(): void {
  index.value = 0
  shown.value = false
  marks.value = []
  score.value = { got: 0, total: total.value }
  // A second round's misses are new cards to offer; the first round's stay made.
  saved.value = null
  sync([])
}

async function keepMissed(): Promise<void> {
  if (saving.value || !missed.value.length) return
  saving.value = true
  try {
    saved.value = await runAction(
      {
        type: 'create_cards',
        subject_id: props.subjectId ?? null,
        topic_id: props.topicId ?? null,
        cards: missed.value.map((x) => ({ front: x.q, back: x.a })),
      },
      { subjectId: props.subjectId ?? null },
    )
    // Only the first round's: a later round offers its own misses again.
    if (!madeFor(missedKey.value)) rememberMade(missedKey.value, saved.value)
  } catch (error) {
    toast.error({ title: 'The cards weren\'t added', body: storageFailureText(error) ?? ((error as Error).message || 'Try again in a moment.') })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section
    ref="root"
    class="overflow-hidden rounded-[14px] bg-surface shadow-[0_0_0_1px_var(--border-strong),var(--shadow-card)]"
    aria-label="Quiz"
  >
    <header class="flex items-center gap-2 px-3.5 pt-3">
      <span class="grid size-7 place-items-center rounded-[8px] bg-lilac-soft text-lilac-ink">
        <UiIcon
          name="quiz"
          :size="13"
          :stroke="2"
        />
      </span>
      <span class="text-[13px] font-semibold text-text">Quiz</span>
      <span
        v-if="!finished"
        class="num text-[12px] text-text-faint"
      >{{ index + 1 }} of {{ total }}</span>
      <span class="flex-1" />
      <!-- One dot a question: how far, and how it's going. -->
      <span
        class="flex items-center gap-1"
        aria-hidden="true"
      >
        <span
          v-for="(_, i) in questions"
          :key="i"
          :class="[
            'block size-1.5 rounded-full transition-colors duration-200',
            marks[i] === 'got'
              ? 'bg-leaf'
              : marks[i] === 'missed'
                ? 'bg-rose'
                : i === index && !finished
                  ? 'bg-text-soft'
                  : 'bg-surface-track',
          ]"
        />
      </span>
    </header>

    <div
      v-if="!finished && current"
      :key="`q-${index}`"
      class="animate-fade px-3.5 pt-2.5 pb-3.5"
    >
      <p class="text-[14.5px] leading-[1.5] font-semibold text-text">
        {{ current.q }}
      </p>

      <div
        v-if="shown"
        class="animate-fade mt-2.5 rounded-[12px] bg-surface-sunken px-3 py-2.5 text-[13.5px] leading-[1.55] text-text-body"
        aria-live="polite"
      >
        {{ current.a }}
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-2">
        <UiBtn
          v-if="!shown"
          data-reveal
          size="sm"
          @click="shown = true"
        >
          Show the answer
        </UiBtn>
        <template v-else>
          <UiBtn
            size="sm"
            variant="primary"
            icon="check"
            @click="mark('got')"
          >
            Got it
          </UiBtn>
          <UiBtn
            size="sm"
            variant="ghost"
            @click="mark('missed')"
          >
            Missed it
          </UiBtn>
        </template>
        <span
          v-if="!shown"
          class="text-[12px] text-text-faint"
        >Answer it in your head first</span>
      </div>
    </div>

    <div
      v-else
      key="done"
      class="animate-fade px-3.5 pt-2 pb-3.5"
    >
      <p class="font-display text-[20px] font-semibold tracking-[-0.02em] text-text">
        {{ score.got }} of {{ score.total }}
      </p>
      <p class="mt-0.5 text-[13px] text-text-soft">
        {{ verdict }}
      </p>

      <ul
        v-if="missed.length"
        class="mt-3 grid gap-1.5"
      >
        <li
          v-for="(x, i) in missed"
          :key="i"
          class="rounded-[12px] bg-surface-sunken px-3 py-2 text-[12.5px] leading-[1.5]"
        >
          <span class="font-semibold text-text">{{ x.q }}</span>
          <span class="block text-text-soft">{{ x.a }}</span>
        </li>
      </ul>

      <div class="mt-3 flex flex-wrap items-center gap-2">
        <template v-if="missed.length">
          <UiBtn
            v-if="!saved"
            size="sm"
            variant="primary"
            icon="cards"
            :loading="saving"
            @click="keepMissed"
          >
            Make cards of the {{ missed.length === 1 ? 'one' : missed.length }} I missed
          </UiBtn>
          <span
            v-else
            class="inline-flex items-center gap-1.5 text-[13px] font-semibold text-success-text"
          >
            <UiIcon
              name="check-circle"
              :size="15"
            />
            {{ saved.label }}
            <NuxtLink
              v-if="saved.to"
              :to="saved.to"
              class="ml-1 text-brand underline-offset-4 hover:underline"
            >Practise</NuxtLink>
          </span>
        </template>
        <UiBtn
          size="sm"
          variant="ghost"
          icon="refresh"
          @click="again"
        >
          Again
        </UiBtn>
      </div>
    </div>
  </section>
</template>
