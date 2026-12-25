<script setup lang="ts">
/**
 * A recording's transcript, under its player in Notes.
 *
 * Desktop keeps its M1–M4 behaviour: transcripts are written on the computer that holds the
 * recording, through the local speech model, with agreement first, progress, Stop and carry-on.
 *
 * Self-hosted web (M5): transcripts come from the configured speech-to-text service via
 * `POST /api/speech/transcribe`. With no STT service the section says why and nothing pretends
 * to write it down; with one, writing shows an honest "working" state (the endpoint answers once
 * when done, so no invented percentage), a failure shows the server's reason and a retry, and a
 * finished transcript is saved on the item (`meta.transcript` + `preview`) so search and reopening
 * keep it.
 */
import type { Item, TranscriptLine } from '~/companion/types'
import { useCompanion } from '~/companion/store'
import { isDesktopApp, usePlatform } from '~/companion/platform'
import { agreed, checkSpeech, jobs, modelMb, speech, stopTranscript, transcribeItem } from '~/companion/transcribe'
import { transcriptPreview } from '~/companion/transcribe/lines'
import { fetchFileUrl, knownFileUrl } from '~/companion/files'
import { timecode } from '~/companion/time'
import { capabilityFailure, useCapabilities, type CapabilityFailure } from '~/companion/capabilities'
import CompanionCapabilityNotice from '~/components/companion/selfhosted/CapabilityNotice.vue'

const props = defineProps<{ item: Item }>()

const { t } = useI18n()
const store = useCompanion()
const platform = usePlatform()
const api = useApi()
const auth = useAuth()
const caps = useCapabilities()

const desktop = isDesktopApp()

/* -- Desktop: the local speech model (unchanged) ------------------------------ */

const job = computed(() => jobs[props.item.id] ?? null)
const lines = computed<TranscriptLine[]>(() => props.item.meta.transcript ?? [])
const total = computed(() => props.item.meta.duration_s ?? 0)
const reached = computed(() => props.item.meta.transcribed_s ?? 0)
const finished = computed(() => reached.value > 0 && reached.value >= total.value - 1)
/** Only the computer that holds the recording can write its transcript. */
const here = computed(() => platform.can.transcribe && Boolean(props.item.meta.on_device))

const mb = (bytes: number) => Math.round(bytes / 1_000_000)
const minutes = (s: number) => Math.max(0, Math.round(s / 60))

const progress = computed(() => {
  const j = job.value
  if (!j || j.error) return ''
  if (j.stage === 'waiting') return 'Waiting for another transcript to finish…'
  if (j.stage === 'model') {
    return j.total ? `Getting the speech model ready… ${mb(j.loaded)} of ${mb(j.total)} MB` : 'Getting the speech model ready…'
  }
  return `Writing the transcript on this computer… ${minutes(j.done_s)} of ${minutes(j.total_s)} min`
})
const share = computed(() => {
  const j = job.value
  if (!j) return 0
  if (j.stage === 'model') return j.total ? j.loaded / j.total : 0
  return j.total_s ? Math.min(1, j.done_s / j.total_s) : 0
})

function start(): void {
  void transcribeItem(store, props.item.id)
}

/* -- Web: the configured speech-to-text service ------------------------------- */

/** A web recording is an uploaded file (not `on_device`), so the server can read its bytes. */
const web = computed(() => !desktop && !props.item.meta.on_device)
const webBusy = ref(false)
const webFailure = ref<CapabilityFailure | null>(null)

const sttBlocked = computed(() => {
  const gate = caps.gate('stt')
  return gate.state === 'blocked' ? gate.capability : null
})

const notice = computed(() => {
  const view = sttBlocked.value
  if (!view) return null
  if (view.status === 'disabled') return { status: 'off' as const }
  return {
    status: 'blocked' as const,
    title: t('selfhosted.m5.voice.transcriptMissingTitle'),
    body: t('selfhosted.m5.voice.transcriptMissingBody'),
  }
})

/** A transcript already on the item and STT ready: writing it again is one press away (AC-AI-15). */
const canTranscribeAgain = computed(
  () => web.value && !sttBlocked.value && !webBusy.value && !webFailure.value && lines.value.length > 0,
)

async function audioUrl(): Promise<string | null> {
  const row = props.item as Item & { file_url?: string | null }
  if (row.file_url) return row.file_url
  const fresh = await fetchFileUrl(row)
  return fresh ?? knownFileUrl(row)
}

async function transcribeOnServer(): Promise<void> {
  if (webBusy.value) return
  webBusy.value = true
  webFailure.value = null
  try {
    const url = await audioUrl()
    if (!url) throw new Error('The recording has no file to read.')
    const token = auth.token.value
    const response = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })
    if (!response.ok) throw new Error('The recording file could not be read.')
    const blob = await response.blob()
    const form = new FormData()
    form.append('audio', blob, 'recording.webm')
    const out = await api.post<{ text?: string }>('/speech/transcribe', form)
    const text = String(out.text ?? '').trim()
    if (!text) {
      webFailure.value = {
        message: t('selfhosted.m5.voice.sttFailed'),
        retryable: true,
        capability: 'stt',
        code: null,
        status: 200,
        switch: null,
      }
      return
    }
    const written: TranscriptLine[] = [{ start: 0, end: total.value || null, text }]
    await store.upsert<Item>('items', {
      id: props.item.id,
      meta: {
        ...props.item.meta,
        transcript: written,
        transcribed_s: total.value || 1,
      },
      preview: transcriptPreview(written),
    })
  } catch (raw) {
    webFailure.value = capabilityFailure(raw, t('selfhosted.m5.voice.sttFailed'), {
      route: '/app/settings?section=keys',
      label: t('selfhosted.m5.voice.settingsLink'),
    })
  } finally {
    webBusy.value = false
  }
}

onMounted(() => {
  if (desktop) {
    if (here.value && !finished.value) void checkSpeech()
  } else if (web.value) {
    void caps.ensure()
  }
})
</script>

<template>
  <section
    v-if="lines.length || (desktop && here && !finished) || web"
    class="grid gap-3"
    aria-labelledby="rec-transcript"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2
        id="rec-transcript"
        class="t-head text-[20px]"
      >
        Transcript
      </h2>
      <UiBtn
        v-if="canTranscribeAgain"
        size="sm"
        variant="secondary"
        class="max-sm:min-h-11"
        @click="transcribeOnServer"
      >
        {{ t('selfhosted.m5.voice.transcribeAgain') }}
      </UiBtn>
    </div>

    <!-- Web: no STT service — say why, keep the recording playable. -->
    <CompanionCapabilityNotice
      v-if="web && notice"
      capability="stt"
      :status="notice.status"
      :title="notice.title"
      :body="notice.body"
    />

    <!-- Web: writing it on the server (one answer when done — no invented percentage). -->
    <div
      v-else-if="web && webBusy"
      class="grid gap-2"
      role="status"
      aria-live="polite"
    >
      <p class="flex items-center gap-2 text-[14.5px] text-text-muted">
        <UiIcon
          name="loader"
          :size="15"
          class="animate-spin-slow"
        />
        {{ t('selfhosted.m5.voice.transcribeWorking') }}
      </p>
      <div
        class="h-[3px] overflow-hidden rounded-full bg-surface-track"
        role="progressbar"
        :aria-label="t('selfhosted.m5.voice.transcribeAria')"
        :aria-valuetext="t('selfhosted.m5.voice.transcribeWorking')"
      >
        <div class="animate-shimmer h-full w-1/3 rounded-full bg-ink motion-reduce:animate-none" />
      </div>
    </div>

    <!-- Web: a real failure — reason, retry while it can help, and the way to Settings. -->
    <div
      v-else-if="web && webFailure"
      role="alert"
      class="grid justify-items-start gap-2"
    >
      <p class="text-[14.5px] leading-relaxed text-danger-text">
        {{ webFailure.message }}
      </p>
      <div class="flex flex-wrap gap-2">
        <UiBtn
          v-if="webFailure.retryable"
          size="sm"
          @click="transcribeOnServer"
        >
          {{ t('common.retry') }}
        </UiBtn>
        <UiBtn
          v-if="webFailure.switch"
          variant="ghost"
          size="sm"
          :to="webFailure.switch.route"
        >
          {{ webFailure.switch.label || t('selfhosted.m5.voice.settingsLink') }}
        </UiBtn>
      </div>
    </div>

    <!-- Web: ready to write it down. -->
    <div
      v-else-if="web && !sttBlocked && !lines.length"
      class="grid justify-items-start gap-2"
    >
      <UiBtn
        size="sm"
        variant="primary"
        :loading="webBusy"
        @click="transcribeOnServer"
      >
        Write the transcript
      </UiBtn>
    </div>

    <!-- Being written: one line, a thin bar, Stop. -->
    <div
      v-if="desktop && job && !job.error"
      class="grid gap-2"
      aria-live="polite"
    >
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p class="text-[14.5px] text-text-muted">
          {{ progress }}
        </p>
        <button
          type="button"
          class="text-[14px] font-medium text-text-muted underline-offset-4 hover:text-text hover:underline"
          @click="stopTranscript(item.id)"
        >
          Stop
        </button>
      </div>
      <div class="h-[3px] overflow-hidden rounded-full bg-surface-track">
        <div
          class="h-full bg-ink transition-[width] duration-500"
          :style="{ width: `${Math.round(share * 100)}%` }"
        />
      </div>
    </div>

    <!-- It stopped on its own. -->
    <div
      v-else-if="desktop && job?.error"
      role="alert"
      class="grid justify-items-start gap-2"
    >
      <p class="text-[14.5px] text-coral-text">
        The transcript stopped. {{ job.error }}
      </p>
      <UiBtn
        size="sm"
        @click="start"
      >
        Try again
      </UiBtn>
    </div>

    <!-- Not written yet, on the computer that can. -->
    <div
      v-else-if="desktop && here && !finished"
      class="grid justify-items-start gap-2.5"
    >
      <p
        v-if="!agreed()"
        class="max-w-[60ch] text-[14.5px] leading-relaxed text-text-body"
      >
        BiliMind can write down what was said, on this computer. It downloads a speech model
        once<template v-if="speech.known"> (about {{ modelMb() }} MB)</template> and keeps it here;
        the recording itself never leaves this computer.
      </p>
      <p
        v-else-if="reached > 0"
        class="text-[14.5px] text-text-muted"
      >
        It stopped at {{ timecode(reached) }}.
      </p>
      <UiBtn
        size="sm"
        :variant="agreed() ? 'secondary' : 'primary'"
        :disabled="!agreed() && !speech.known"
        @click="start"
      >
        {{ !agreed() ? 'Download and write it' : reached > 0 ? 'Carry on' : 'Write the transcript' }}
      </UiBtn>
    </div>

    <!-- What was said, by the minute it was said. -->
    <ol
      v-if="lines.length"
      class="grid gap-2.5"
    >
      <li
        v-for="(line, i) in lines"
        :key="i"
        class="grid grid-cols-[52px_1fr] gap-3 text-[15px] leading-relaxed"
      >
        <span class="pt-px text-[13px] text-text-muted tabular-nums">{{ timecode(line.start) }}</span>
        <span class="text-text-body">{{ line.text }}</span>
      </li>
    </ol>
  </section>
</template>
