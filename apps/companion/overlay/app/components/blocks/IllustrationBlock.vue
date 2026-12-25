<script setup lang="ts">
import type { Hotspot, IllustrationBlock } from '~/types/api'
import type { IllustrationOutcome } from '~/composables/useIllustration'
import BlockShell from './BlockShell.vue'
import CompanionCapabilityNotice from '~/components/companion/selfhosted/CapabilityNotice.vue'
import { useCapabilities } from '~/companion/capabilities'

/**
 * IMAGERY — a picture drawn for this lesson, with its labels written by us.
 *
 * Labels are always real DOM text over an unlabelled drawing: selectable, searchable and
 * translatable. Every picture costs real money, so nothing is drawn until the block is near
 * the viewport and the owner is looking at it.
 *
 * Self-hosted difference (M5): drawing is an optional ability. When no image service is set up
 * the block never asks, and `alt_text` — written to teach on its own — is the lesson, with one
 * notice saying why there is no picture and where an image service is configured. A real
 * outage while drawing still shows the server's reason and a retry.
 */
const props = defineProps<{
  block: IllustrationBlock
  readonly?: boolean
}>()

const { t } = useI18n()
const { request, forget } = useIllustration()
const { isAuthenticated } = useAuth()
const caps = useCapabilities()

const payload = computed(() => props.block.payload ?? null)
const points = computed<Hotspot[]>(() => payload.value?.points ?? [])
const detailed = computed(() => points.value.filter((point) => Boolean(point.detail)))

/** What our own trigger found, if we ever got as far as asking. */
const drawn = ref<IllustrationOutcome | null>(null)
const asking = ref(false)
const broken = ref(false)

/** Read off the file once it decodes, so the frame never letterboxes. */
const natural = ref<{ width: number; height: number } | null>(null)

/**
 * The server hydrates `image` at read time for a picture that already exists, so
 * the common case — a lesson opened for the second time, or by anyone at all
 * after the first reader — costs no request. Falling back to our own trigger's
 * answer covers the first one.
 */
const picture = computed(() => {
  if (broken.value) return null

  const hydrated = payload.value?.image
  if (hydrated?.url) return hydrated

  const own = drawn.value
  if (own?.state === 'ready' && own.url) return own

  return null
})

/** null while drawing is available (or unknown — the server stays the authority). */
const blocked = computed(() => {
  const gate = caps.gate('image_generation')
  return gate.state === 'blocked' ? gate.capability : null
})

/** A server answer of "disabled" is the same honest state as the capability gate. */
const answeredUnavailable = computed(() => {
  const own = drawn.value
  if (!own || own.state !== 'unavailable') return null
  const reason = String(own.reason ?? '')
  return reason === 'disabled' || reason === 'not_configured' ? reason : null
})

const showNotice = computed(() => Boolean(blocked.value || answeredUnavailable.value))
const noticeStatus = computed<'off' | 'blocked'>(() =>
  blocked.value?.status === 'disabled' || answeredUnavailable.value ? 'off' : 'blocked',
)

const drawing = computed(() => !showNotice.value && (asking.value || drawn.value?.state === 'generating'))

/**
 * 1024x1024 is what the model returns, so a square is the right guess to hold
 * the space with — and holding it is the point: a lesson that reflows a screen's
 * worth of height when a picture lands loses the reader's place.
 */
const frameRatio = computed(() => {
  const measured = natural.value ?? picture.value
  return measured?.width && measured?.height ? `${measured.width} / ${measured.height}` : '1 / 1'
})

/* -------------------------------------------------------------------------- */
/* Labels, drawn over the picture as text                                     */
/* -------------------------------------------------------------------------- */

function pct(value: number): number {
  return Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0))
}

function dotStyle(point: Hotspot): Record<string, string> {
  return { left: `${pct(point.x_pct)}%`, top: `${pct(point.y_pct)}%` }
}

function labelStyle(point: Hotspot): Record<string, string> {
  const x = pct(point.x_pct)
  const base = { top: `${pct(point.y_pct)}%` }

  return x > 50
    ? { ...base, right: `calc(${100 - x}% + 11px)` }
    : { ...base, left: `calc(${x}% + 11px)` }
}

/* -------------------------------------------------------------------------- */
/* Asking for one                                                             */
/* -------------------------------------------------------------------------- */

const REASON_ICON: Record<string, string> = {
  course_cap: 'lock',
  plan_cap: 'lock',
  weekly_budget: 'lock',
  disabled: 'lock',
  provider_halted: 'clock',
  worker_stalled: 'alert',
  generation_failed: 'alert',
  no_subject: 'alert',
}

/** The outage cases, and the only ones where asking again could change anything. */
const RETRYABLE = new Set(['worker_stalled', 'generation_failed', 'provider_halted'])

const explanation = computed(() => {
  const own = drawn.value
  if (!own || own.state === 'ready' || own.reason === 'not_owner') return null
  // "Disabled" is a finished state with its own notice, not a failure with a retry.
  if (showNotice.value) return null
  if (!own.message) return null

  return {
    icon: own.reason ? (REASON_ICON[own.reason] ?? 'alert') : 'alert',
    message: own.message,
    retryable: own.reason !== null && RETRYABLE.has(own.reason),
  }
})

const allowance = computed(() => {
  const figures = drawn.value?.allowance
  if (!figures || !explanation.value) return null

  const parts: string[] = []

  if (figures.course_limit !== null) {
    parts.push(`${figures.course_used} of ${figures.course_limit} in this course`)
  }
  if (figures.month_limit !== null) {
    parts.push(`${figures.month_used} of ${figures.month_limit} this month`)
  }
  if (figures.week_budget_usd !== null && !figures.using_own_key) {
    parts.push(
      `$${figures.week_spend_usd.toFixed(2)} of $${figures.week_budget_usd.toFixed(2)} this week`,
    )
  }

  return parts.length > 0 ? parts.join(' · ') : null
})

const frame = ref<HTMLElement | null>(null)
let watcher: IntersectionObserver | null = null

function wanted(): boolean {
  return (
    import.meta.client &&
    !picture.value &&
    !asking.value &&
    drawn.value === null &&
    isAuthenticated.value &&
    !props.readonly &&
    !blocked.value &&
    Boolean(payload.value?.subject)
  )
}

async function draw(): Promise<void> {
  if (!wanted()) return

  asking.value = true
  try {
    drawn.value = await request(props.block.id)
  } finally {
    asking.value = false
  }
}

function stopWatching(): void {
  watcher?.disconnect()
  watcher = null
}

function arm(): void {
  stopWatching()
  if (!wanted()) return

  if (typeof IntersectionObserver === 'undefined') {
    void draw()
    return
  }

  watcher = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      stopWatching()
      void draw()
    },
    { rootMargin: '600px 0px' },
  )

  if (frame.value) watcher.observe(frame.value)
}

function retry(): void {
  forget(props.block.id)
  drawn.value = null
  broken.value = false
  void draw()
}

onMounted(async () => {
  // A read-only reader (the public share page) has no capabilities to read and must not ask.
  if (!props.readonly) await caps.ensure()
  arm()
})
onBeforeUnmount(stopWatching)

/* The notice's "Try again" re-reads the capability. Once the gate clears, ask again without a
   reload: a server "disabled" answer is dropped and the observer is re-armed so the picture draws. */
watch(blocked, (now, before) => {
  if (now || !before) return
  if (answeredUnavailable.value) drawn.value = null
  void nextTick(arm)
})

/* The renderer reuses this instance when one illustration follows another, so a
   new block id has to clear the last one's answer as well as its picture. */
watch(
  () => props.block.id,
  () => {
    drawn.value = null
    asking.value = false
    broken.value = false
    natural.value = null
    nextTick(arm)
  },
)

function measure(event: Event): void {
  const img = event.target as HTMLImageElement
  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
    natural.value = { width: img.naturalWidth, height: img.naturalHeight }
  }
}
</script>

<template>
  <BlockShell
    :type="block.type"
    :source-material-ids="block.source_material_ids"
  >
    <div ref="frame">
      <figure
        v-if="picture"
        class="m-0"
      >
        <div
          class="relative mx-auto w-full max-w-[480px] overflow-hidden rounded-[14px] bg-surface-track"
          :style="{ aspectRatio: frameRatio }"
        >
          <img
            :src="picture.url ?? ''"
            :alt="payload?.alt_text ?? ''"
            loading="lazy"
            decoding="async"
            class="block size-full object-contain"
            @load="measure"
            @error="broken = true"
          >

          <template
            v-for="(point, index) in points"
            :key="index"
          >
            <span
              class="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent shadow-[0_0_0_3px_rgb(var(--wash-rgb)/0.85)]"
              :style="dotStyle(point)"
              aria-hidden="true"
            />
            <span
              class="absolute max-w-[46%] -translate-y-1/2 truncate rounded-[9px] bg-ink/88 px-2 py-1 text-[11.5px] leading-tight font-semibold text-white shadow-[0_6px_14px_-6px_rgb(11_13_16/0.5)]"
              :style="labelStyle(point)"
              :title="point.label"
              >{{ point.label }}</span
            >
          </template>
        </div>

        <figcaption class="mx-auto mt-2.5 w-full max-w-[480px]">
          <p
            v-if="payload?.caption"
            class="text-[13.5px] leading-relaxed text-text-soft"
          >
            {{ payload.caption }}
          </p>
          <p class="mt-1 text-[11.5px] text-text-faint">
            Illustration · drawn for this lesson, not a photograph
          </p>
        </figcaption>
      </figure>

      <div
        v-else-if="drawing"
        role="status"
      >
        <div
          class="animate-shimmer mx-auto w-full max-w-[480px] rounded-[14px] bg-surface-track"
          :style="{ aspectRatio: frameRatio }"
        />
        <p
          class="mx-auto mt-2.5 flex w-full max-w-[480px] items-center gap-1.5 text-[12.5px] text-text-muted"
        >
          <UiIcon
            name="sparkles"
            :size="13"
          />
          Drawing this illustration. It is kept, so it is only drawn once.
        </p>
      </div>

      <!-- The degraded state, and it is a state rather than a failure: alt_text
           is written to teach on its own, so it is set as prose at reading size. -->
      <template v-else>
        <p
          v-if="payload?.alt_text"
          class="text-[15.5px] leading-[1.72] text-text-body"
        >
          {{ payload.alt_text }}
        </p>
        <p
          v-else
          class="text-[15.5px] leading-[1.72] text-text-body"
        >
          {{ t('selfhosted.m5.illustration.fallbackText') }}
        </p>

        <p
          v-if="payload?.caption"
          class="mt-2 text-[13px] leading-relaxed text-text-muted"
        >
          {{ payload.caption }}
        </p>

        <CompanionCapabilityNotice
          v-if="showNotice"
          class="mt-3"
          capability="image"
          :status="noticeStatus"
        />
      </template>

      <ul
        v-if="picture && detailed.length"
        class="mx-auto mt-3 flex w-full max-w-[480px] flex-col gap-1.5"
      >
        <li
          v-for="(point, index) in detailed"
          :key="index"
          class="text-[13px] leading-relaxed text-text-muted"
        >
          <span class="font-semibold text-text">{{ point.label }}</span>
          — {{ point.detail }}
        </li>
      </ul>

      <!-- Owner-only, and the whole reason the endpoint answers with a reason:
           a ceiling and an outage read identically from the learner's side. -->
      <p
        v-if="explanation"
        class="mt-3 flex items-start gap-1.5 border-t border-border-rule pt-2.5 text-[11.5px] leading-relaxed text-text-muted"
      >
        <UiIcon
          :name="explanation.icon"
          :size="12"
          class="mt-0.5 shrink-0"
        />
        <span>
          {{ explanation.message }}
          <span
            v-if="allowance"
            class="num"
            >&nbsp;({{ allowance }})</span
          >
          <button
            v-if="explanation.retryable"
            type="button"
            class="ml-1 cursor-pointer underline underline-offset-2 hover:text-text"
            @click="retry"
          >
            Try again
          </button>
        </span>
      </p>
    </div>
  </BlockShell>
</template>
