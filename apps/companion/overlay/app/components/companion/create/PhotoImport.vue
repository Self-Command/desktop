<script setup lang="ts">
/**
 * A photo (or PDF) of a timetable or an exam schedule, from any school.
 * BiliMind reads the classes and dates and puts what it found on Today; nothing is added until
 * the learner says yes.
 *
 * Self-hosted difference (M5): a photo needs an image-reading (vision) model, which is available
 * when the Operator's model service reads images. PDFs still work without one. A refusal or a
 * failure is said inline with a reason and the way to Settings — never a toast that disappears,
 * and never a fake "found".
 */
import { useCompanion } from '~/companion/store'
import { capabilityFailure, useCapabilities } from '~/companion/capabilities'
import CompanionCapabilityNotice from '~/components/companion/selfhosted/CapabilityNotice.vue'

const c = useCompanion()
const { t } = useI18n()
const caps = useCapabilities()

const input = ref<HTMLInputElement | null>(null)
const busy = ref(false)
const found = ref<number | null>(null)

interface InlineFailure {
  title: string
  body: string
  settings: boolean
}

const failure = ref<InlineFailure | null>(null)

const visionBlocked = computed(() => {
  const gate = caps.gate('vision')
  return gate.state === 'blocked' ? gate.capability : null
})

onMounted(() => void caps.ensure())

function notVision(message?: string): InlineFailure {
  return {
    title: t('selfhosted.m5.vision.notVision'),
    body: message?.trim() || t('selfhosted.m5.vision.notVisionBody'),
    settings: true,
  }
}

async function onPick(event: Event): Promise<void> {
  const el = event.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = ''
  if (!file) return

  found.value = null
  failure.value = null

  if (file.type.startsWith('image/') && visionBlocked.value) {
    failure.value = notVision()
    return
  }

  busy.value = true
  try {
    found.value = (await c.ingestFile(file)).length
  } catch (raw) {
    const fail = capabilityFailure(raw, t('selfhosted.m5.vision.readFailed'), {
      route: '/app/settings?section=keys',
      label: t('selfhosted.m5.vision.openSettings'),
    })
    const body = (raw as { data?: { code?: string; reason?: string } } | null)?.data
    const notVisionCode = fail.capability === 'vision' || body?.code === 'capability_not_configured'
    if (notVisionCode) {
      failure.value = notVision(fail.message)
    } else {
      failure.value = {
        title: t('selfhosted.m5.vision.readFailed'),
        body: fail.message,
        settings: false,
      }
    }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="grid gap-4">
    <div>
      <UiBtn
        variant="primary"
        size="lg"
        :loading="busy"
        class="max-sm:w-full"
        @click="input?.click()"
      >
        <CompanionIcon
          name="camera"
          :size="17"
        />
        {{ t('selfhosted.m5.vision.chooseFile') }}
      </UiBtn>
    </div>

    <CompanionCapabilityNotice
      v-if="visionBlocked && !failure"
      capability="vision"
    />

    <p
      v-if="busy"
      class="text-[15px] text-text-muted"
      role="status"
    >
      {{ t('selfhosted.m5.vision.reading') }}
    </p>
    <p
      v-else-if="found !== null"
      class="text-[15px] font-medium"
      role="status"
    >
      {{ found ? t('selfhosted.m5.vision.found', { n: found }, found) : t('selfhosted.m5.vision.nothingNew') }}
      <NuxtLink
        v-if="found"
        to="/app"
        class="ml-1 font-semibold text-brand hover:underline"
      >
        {{ t('selfhosted.m5.vision.viewFound') }}
      </NuxtLink>
    </p>

    <div
      v-if="failure"
      role="alert"
      class="grid gap-1.5 rounded-[14px] border border-danger-line bg-danger-soft px-3.5 py-3 text-danger-text"
    >
      <p class="text-[14px] font-semibold">
        {{ failure.title }}
      </p>
      <p class="text-[13px] leading-relaxed">
        {{ failure.body }}
      </p>
      <NuxtLink
        v-if="failure.settings"
        to="/app/settings?section=keys"
        class="justify-self-start text-[12.5px] font-semibold text-brand underline underline-offset-4 hover:no-underline"
      >
        {{ t('selfhosted.m5.vision.openSettings') }}
      </NuxtLink>
    </div>

    <input
      ref="input"
      type="file"
      accept="image/png,image/jpeg,image/webp,application/pdf"
      class="sr-only"
      :aria-label="t('selfhosted.m5.vision.chooseFile')"
      :disabled="busy"
      @change="onPick"
    >
  </section>
</template>
